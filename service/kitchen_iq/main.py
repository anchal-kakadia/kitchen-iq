import logging
import secrets
from contextlib import asynccontextmanager
from time import perf_counter
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from openai import OpenAIError
from starlette.concurrency import run_in_threadpool

from .assistant import AssistantRequest, AssistantRouter, dispatch
from .config import get_settings
from .evaluation import measure
from .gateway import Principal, SupabaseGateway
from .guardrails import ModelCallsPaused, ModelGuard
from .images import prepare_image
from .meals import RecommendationRequest, recommend
from .schemas import EvaluationRequest, ScanRequest, ScanResponse, VisionResult
from .stores import StoreFinder
from .telemetry import initialize_telemetry, report_failure
from .vision import VisionAnalyzer

logger = logging.getLogger("kitchen_iq")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.require_services()
    initialize_telemetry(settings)
    async with httpx.AsyncClient(timeout=20) as client:
        app.state.gateway = SupabaseGateway(settings, client)
        app.state.guard = ModelGuard.from_settings(settings)
        app.state.analyzer = VisionAnalyzer(settings, app.state.guard)
        app.state.assistant = AssistantRouter(settings, app.state.guard)
        app.state.stores = StoreFinder(settings, client)
        yield


app = FastAPI(title="KitchenIQ API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
security = HTTPBearer()


def gateway(request: Request) -> SupabaseGateway:
    return request.app.state.gateway


async def principal(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
) -> Principal:
    return await db.authenticate(credentials.credentials)


PAUSED_MESSAGE = "AI features are paused while a failure is reviewed. Nothing was charged or changed."
LIMIT_MESSAGE = "Today's AI usage limit has been reached. Try again tomorrow."


async def spend_model_call(request: Request, db: SupabaseGateway, operation: str):
    """Refuse before any paid call if the guard is paused or today's call budget is used up."""
    try:
        request.app.state.guard.check()
    except ModelCallsPaused:
        raise HTTPException(503, PAUSED_MESSAGE) from None
    allowed = await db.rpc(
        "claim_model_call",
        {"p_operation": operation, "p_daily_limit": get_settings().model_daily_call_limit},
    )
    if not allowed:
        raise HTTPException(429, LIMIT_MESSAGE)


def require_admin(token: str | None):
    configured = get_settings().admin_token
    if not configured or not secrets.compare_digest(token or "", configured):
        raise HTTPException(403, "Admin access required")


@app.get("/health")
def health():
    return {"status": "ok", "schema_version": "1"}


@app.get("/internal/model-guard")
def model_guard_status(
    request: Request, admin_token: Annotated[str | None, Header(alias="X-Admin-Token")] = None
):
    require_admin(admin_token)
    return request.app.state.guard.status()


@app.post("/internal/model-guard/reset")
def model_guard_reset(
    request: Request, admin_token: Annotated[str | None, Header(alias="X-Admin-Token")] = None
):
    require_admin(admin_token)
    return request.app.state.guard.reset()


@app.post("/v1/scans", response_model=ScanResponse)
async def scan(
    body: ScanRequest,
    request: Request,
    user: Annotated[Principal, Depends(principal)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
):
    row = await db.rpc(
        "start_grocery_scan",
        {
            "p_id": str(body.scan_id),
            "p_household_id": str(body.household_id),
            "p_task_id": str(body.task_id),
            "p_attempt": body.attempt_number,
        },
        user.token,
    )
    if row["status"] in ("ready", "confirmed"):
        return ScanResponse(
            scan_id=body.scan_id, status=row["status"], result=VisionResult.model_validate(row["result"])
        )
    # Checked before claiming so a paused or over-budget service does not use up a photo attempt.
    await spend_model_call(request, db, "scan")
    claimed = await db.rpc("claim_grocery_scan", {"p_id": str(body.scan_id)})
    if not claimed:
        raise HTTPException(409, "Analysis is in progress. Retry shortly.")
    try:
        raw = await db.download(body.household_id, body.scan_id, user)
        image = await run_in_threadpool(prepare_image, raw, get_settings().max_image_bytes)
        result = await request.app.state.analyzer.analyze(image)
        await db.rpc(
            "complete_grocery_scan",
            {
                "p_id": str(body.scan_id),
                "p_lease": claimed,
                "p_result": result.model_dump(mode="json"),
                "p_model": get_settings().vision_model,
            },
        )
        return ScanResponse(scan_id=body.scan_id, status="ready", result=result)
    except Exception as exc:
        if not isinstance(exc, ModelCallsPaused):
            report_failure("scan", exc)
        # Never log image bytes, model text, access tokens or health preferences.
        logger.error(
            "scan_analysis_failed", extra={"scan_id": str(body.scan_id), "error_type": type(exc).__name__}
        )
        try:
            await db.rpc("fail_grocery_scan", {"p_id": str(body.scan_id), "p_lease": claimed})
        except (httpx.HTTPError, HTTPException, ValueError):
            logger.error("scan_failure_record_failed", extra={"scan_id": str(body.scan_id)})
        if isinstance(exc, HTTPException):
            raise
        if isinstance(exc, ModelCallsPaused):
            raise HTTPException(503, PAUSED_MESSAGE) from None
        raise HTTPException(
            502, "Analysis failed. Your photo is saved; retry or enter items manually."
        ) from None


@app.get("/v1/scans/{scan_id}")
async def get_scan(
    scan_id: UUID,
    user: Annotated[Principal, Depends(principal)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
):
    row = await db.read_scan(scan_id, user)
    return {"scan_id": row["id"], "status": row["status"], "result": row["result"], "schema_version": "1"}


@app.delete("/v1/scans/{scan_id}/image", status_code=204)
async def delete_image(
    scan_id: UUID,
    user: Annotated[Principal, Depends(principal)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
):
    row = await db.read_scan(scan_id, user)
    await db.delete_image(row["household_id"], str(scan_id), user)


@app.post("/v1/evals/scans")
async def evaluate_scan(
    body: EvaluationRequest,
    request: Request,
    user: Annotated[Principal, Depends(principal)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
    evaluation_token: Annotated[str | None, Header(alias="X-Evaluation-Token")] = None,
):
    configured = get_settings().evaluation_token
    if not configured or not secrets.compare_digest(evaluation_token or "", configured):
        raise HTTPException(403, "Internal evaluation access required")
    await spend_model_call(request, db, "evaluation")
    start = perf_counter()
    raw = await db.download(body.household_id, body.scan_id, user)
    image = await run_in_threadpool(prepare_image, raw, get_settings().max_image_bytes)
    try:
        result = await request.app.state.analyzer.analyze(image)
    except ModelCallsPaused:
        raise HTTPException(503, PAUSED_MESSAGE) from None
    return {
        "schema_version": "1",
        "model": get_settings().vision_model,
        "latency_seconds": perf_counter() - start,
        "quality_correct": body.expected_quality == result.image_quality,
        **measure(body.expected_items, [item.name for item in result.items]),
        "result": result.model_dump(mode="json"),
    }


@app.post("/v1/recipes/recommendations")
async def recommendations(
    body: RecommendationRequest,
    user: Annotated[Principal, Depends(principal)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
):
    context = await db.meal_context(user, body.date)
    return recommend(*context, body)


@app.post("/v1/assistant/messages")
async def assistant_message(
    body: AssistantRequest,
    request: Request,
    user: Annotated[Principal, Depends(principal)],
    db: Annotated[SupabaseGateway, Depends(gateway)],
):
    row = await db.rpc(
        "start_assistant_request",
        {
            "p_id": str(body.request_id),
            "p_message": body.message,
            "p_context": body.model_dump(mode="json", exclude={"message", "request_id"}),
        },
        user.token,
    )
    if row["status"] == "complete":
        return row["response"]
    try:
        await spend_model_call(request, db, "assistant")
        intent = await request.app.state.assistant.route(body.message)
        recipes, pantry, profile, plans = await db.meal_context(user, body.date)
        result = dispatch(
            intent, body, {"recipes": recipes, "pantry": pantry, "profile": profile, "plans": plans}
        )
        if intent.tool == "find_nearby_stores" and body.location and body.location.strip():
            finder = request.app.state.stores
            if finder.configured:
                if await db.rpc("claim_store_lookup", {}):
                    try:
                        result.update(await finder.find(body.location.strip()))
                    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
                        report_failure("store_lookup", exc)
                        result["message"] = (
                            "Store search is temporarily unavailable. Please retry later; no availability or price information was verified."
                        )
                else:
                    result["message"] = "Store search has reached its request limit. Try again later."
        await db.rpc(
            "complete_assistant_request",
            {
                "p_id": str(body.request_id),
                "p_response": result,
                "p_proposal": result["proposal"],
            },
        )
        return result
    except (
        OpenAIError,
        ModelCallsPaused,
        httpx.HTTPError,
        HTTPException,
        ValueError,
        KeyError,
        TypeError,
    ) as exc:
        guarded = isinstance(exc, ModelCallsPaused) or (
            isinstance(exc, HTTPException) and exc.detail in (PAUSED_MESSAGE, LIMIT_MESSAGE)
        )
        if not guarded:
            report_failure("assistant", exc)
        logger.error("assistant_request_failed", extra={"error_type": type(exc).__name__})
        try:
            await db.rpc("fail_assistant_request", {"p_id": str(body.request_id)})
        except (httpx.HTTPError, HTTPException, ValueError):
            logger.error("assistant_failure_record_failed")
        if isinstance(exc, ModelCallsPaused):
            raise HTTPException(503, PAUSED_MESSAGE) from None
        if guarded:
            raise
        raise HTTPException(
            502, "Assistant unavailable. No pantry, shopping or meal-plan change was made. Try again."
        ) from None
