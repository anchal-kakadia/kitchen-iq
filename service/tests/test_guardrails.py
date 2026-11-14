import json
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import openai
import pytest
from fastapi.testclient import TestClient

from kitchen_iq import evaluation
from kitchen_iq.config import Settings
from kitchen_iq.gateway import Principal
from kitchen_iq.guardrails import ModelCallsPaused, ModelGuard, classify
from kitchen_iq.main import app, gateway

REQUEST = httpx.Request("POST", "https://api.openai.com/v1/responses")


def status_error(cls, status, code=None, message="provider said no"):
    response = httpx.Response(status, request=REQUEST, headers={"x-request-id": "req_123"})
    return cls(message, response=response, body={"code": code, "message": message})


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def ok_response():
    usage = SimpleNamespace(
        input_tokens=1500, output_tokens=400, output_tokens_details=SimpleNamespace(reasoning_tokens=100)
    )
    return SimpleNamespace(usage=usage, _request_id="req_ok", output_parsed="parsed")


def records(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


@pytest.mark.parametrize(
    "error,kind,cause",
    [
        (openai.APITimeoutError(REQUEST), "timeout", "network_or_provider"),
        (openai.APIConnectionError(request=REQUEST), "connection", "network"),
        (status_error(openai.AuthenticationError, 401), "authentication", "account"),
        (status_error(openai.RateLimitError, 429, "insufficient_quota"), "quota_exhausted", "account"),
        (status_error(openai.RateLimitError, 429, "rate_limit_exceeded"), "rate_limited", "provider"),
        (status_error(openai.NotFoundError, 404), "model_not_found", "configuration"),
        (status_error(openai.BadRequestError, 400), "bad_request", "our_request"),
        (status_error(openai.InternalServerError, 503), "provider_error", "provider"),
        (ValueError("no parsed output"), "invalid_output", "model_output"),
    ],
)
def test_failures_are_classified_by_where_to_look(error, kind, cause):
    assert classify(error) == (kind, cause)


async def test_one_failure_pauses_every_later_call_until_reset(tmp_path):
    log = tmp_path / "calls.jsonl"
    guard = ModelGuard(log_path=str(log))
    with pytest.raises(openai.APITimeoutError):
        await guard.call("scan", "test-model", AsyncMock(side_effect=openai.APITimeoutError(REQUEST)))
    second = AsyncMock(return_value=ok_response())
    with pytest.raises(ModelCallsPaused):
        await guard.call("assistant", "test-model", second)
    second.assert_not_called()
    assert guard.status()["state"] == "paused" and guard.status()["resume"] == "manual_reset"
    failed, blocked = records(log)
    assert failed["event"] == "failed" and failed["failure_kind"] == "timeout" and failed["paused"]
    assert blocked["event"] == "blocked" and blocked["paused_by"] == "timeout"

    guard.reset()
    assert (await guard.call("assistant", "test-model", second)).output_parsed == "parsed"
    ok = records(log)[-1]
    assert ok["event"] == "ok" and ok["request_id"] == "req_ok"
    assert (ok["input_tokens"], ok["output_tokens"], ok["reasoning_tokens"]) == (1500, 400, 100)


async def test_threshold_counts_consecutive_failures_and_success_resets_it():
    guard = ModelGuard(pause_after_failures=2)
    flaky = AsyncMock(side_effect=status_error(openai.InternalServerError, 500))
    with pytest.raises(openai.InternalServerError):
        await guard.call("scan", "m", flaky)
    await guard.call("scan", "m", AsyncMock(return_value=ok_response()))
    with pytest.raises(openai.InternalServerError):
        await guard.call("scan", "m", flaky)
    assert guard.status()["state"] == "ok"
    with pytest.raises(openai.InternalServerError):
        await guard.call("scan", "m", flaky)
    assert guard.status()["state"] == "paused"


async def test_account_failures_always_need_manual_reset_even_with_lenient_settings():
    clock = Clock()
    guard = ModelGuard(pause_after_failures=5, pause_seconds=60, clock=clock)
    with pytest.raises(openai.AuthenticationError):
        await guard.call("scan", "m", AsyncMock(side_effect=status_error(openai.AuthenticationError, 401)))
    clock.now += 3600
    assert guard.status()["resume"] == "manual_reset"
    with pytest.raises(ModelCallsPaused):
        guard.check()


async def test_timed_pause_resumes_on_its_own():
    clock = Clock()
    guard = ModelGuard(pause_seconds=60, clock=clock)
    with pytest.raises(openai.APIConnectionError):
        await guard.call("scan", "m", AsyncMock(side_effect=openai.APIConnectionError(request=REQUEST)))
    assert guard.status()["resumes_in_seconds"] == 60
    clock.now += 61
    guard.check()
    assert guard.status()["state"] == "ok"


async def test_log_keeps_cause_but_redacts_keys(tmp_path):
    log = tmp_path / "calls.jsonl"
    guard = ModelGuard(log_path=str(log))
    error = status_error(
        openai.AuthenticationError, 401, "invalid_api_key", "Incorrect API key sk-abcd1234secretvalue"
    )
    with pytest.raises(openai.AuthenticationError):
        await guard.call("scan", "m", AsyncMock(side_effect=error))
    record = records(log)[0]
    assert record["http_status"] == 401 and record["error_code"] == "invalid_api_key"
    assert record["request_id"] == "req_123" and record["likely_cause"] == "account"
    assert "secretvalue" not in log.read_text() and "sk-abcd" in record["provider_message"]


@pytest.fixture
def scan_api():
    db = AsyncMock()
    db.authenticate.return_value = Principal(str(uuid4()), "session")
    analyzer = AsyncMock()
    app.dependency_overrides[gateway] = lambda: db
    app.state.analyzer = analyzer
    app.state.guard = ModelGuard()
    yield TestClient(app), db, analyzer
    app.dependency_overrides.clear()


SCAN_BODY = {
    "scan_id": str(uuid4()),
    "household_id": str(uuid4()),
    "task_id": str(uuid4()),
    "attempt_number": 1,
}
AUTH = {"Authorization": "Bearer session"}


def pause(guard):
    guard.pause = {"failure_kind": "timeout", "likely_cause": "network_or_provider"}


def test_paused_scan_is_refused_without_using_a_photo_attempt(scan_api):
    client, db, analyzer = scan_api
    pause(app.state.guard)
    db.rpc.side_effect = [{"status": "pending"}]
    response = client.post("/v1/scans", headers=AUTH, json=SCAN_BODY)
    assert response.status_code == 503 and "paused" in response.text
    assert [call.args[0] for call in db.rpc.call_args_list] == ["start_grocery_scan"]
    analyzer.analyze.assert_not_called()


def test_daily_limit_refuses_scan_before_claiming_it(scan_api):
    client, db, analyzer = scan_api
    db.rpc.side_effect = [{"status": "pending"}, False]
    response = client.post("/v1/scans", headers=AUTH, json=SCAN_BODY)
    assert response.status_code == 429
    assert db.rpc.call_args_list[1].args[1] == {"p_operation": "scan", "p_daily_limit": 200}
    analyzer.analyze.assert_not_called()


def test_paused_assistant_records_failure_without_model_call(scan_api):
    client, db, _ = scan_api
    router = AsyncMock()
    app.state.assistant = router
    pause(app.state.guard)
    db.rpc.side_effect = [{"status": "processing"}, None]
    body = {"request_id": str(uuid4()), "message": "What can I cook?", "date": "2026-11-14"}
    response = client.post("/v1/assistant/messages", headers=AUTH, json=body)
    assert response.status_code == 503
    assert [call.args[0] for call in db.rpc.call_args_list] == [
        "start_assistant_request",
        "fail_assistant_request",
    ]
    router.route.assert_not_called()


def test_guard_admin_endpoints_require_token_and_reset(scan_api, monkeypatch):
    client, _, _ = scan_api
    assert client.post("/internal/model-guard/reset").status_code == 403
    monkeypatch.setattr("kitchen_iq.main.get_settings", lambda: Settings(admin_token="admin-secret"))
    assert client.get("/internal/model-guard", headers={"X-Admin-Token": "wrong"}).status_code == 403
    pause(app.state.guard)
    headers = {"X-Admin-Token": "admin-secret"}
    assert client.get("/internal/model-guard", headers=headers).json()["state"] == "paused"
    assert client.post("/internal/model-guard/reset", headers=headers).json()["state"] == "ok"


async def test_evaluation_resume_skips_finished_cases(tmp_path, monkeypatch):
    cases = [
        {"id": f"c{i}", "file": "photo.jpg", "quality": "acceptable", "items": ["milk"]} for i in range(30)
    ]
    manifest, output = tmp_path / "manifest.json", tmp_path / "report.json"
    manifest.write_text(json.dumps(cases))
    (tmp_path / "photo.jpg").write_bytes(b"x")
    done = [{"case_id": f"c{i}"} for i in range(28)]
    output.write_text(json.dumps({"model": "vision-test", "cases": done}))
    settings = Settings(
        supabase_url="u", supabase_publishable_key="p", supabase_service_role_key="s",
        openai_api_key="k", vision_model="vision-test", assistant_model="a", model_call_log_path="",
    )  # fmt: skip
    analyzer = AsyncMock()
    analyzer.analyze.return_value = SimpleNamespace(
        image_quality="acceptable", retake_recommended=False, items=[]
    )
    monkeypatch.setattr(evaluation, "get_settings", lambda: settings)
    monkeypatch.setattr(evaluation, "prepare_image", lambda raw, limit: raw)
    monkeypatch.setattr(evaluation, "VisionAnalyzer", lambda s, g: analyzer)
    await evaluation.evaluate(manifest, output, resume=True)
    assert analyzer.analyze.call_count == 2
    assert [case["case_id"] for case in json.loads(output.read_text())["cases"]][-2:] == ["c28", "c29"]
