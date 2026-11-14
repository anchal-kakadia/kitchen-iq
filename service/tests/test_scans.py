from io import BytesIO
from unittest.mock import AsyncMock
from uuid import UUID

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from kitchen_iq.config import Settings
from kitchen_iq.gateway import Principal, SupabaseGateway
from kitchen_iq.guardrails import ModelGuard
from kitchen_iq.images import prepare_image
from kitchen_iq.main import app, gateway
from kitchen_iq.schemas import Candidate, VisionResult, apply_scan_policy

SCAN = "a4fb50bc-23d0-4a39-a8bd-78ce82ebf467"
HOUSEHOLD = "a4fb50bc-23d0-4a39-a8bd-78ce82ebf468"
TASK = "a4fb50bc-23d0-4a39-a8bd-78ce82ebf469"
USER = "a4fb50bc-23d0-4a39-a8bd-78ce82ebf470"
BODY = {"scan_id": SCAN, "household_id": HOUSEHOLD, "task_id": TASK, "attempt_number": 1}
HEADERS = {"Authorization": "Bearer test-session"}


def photo():
    buffer = BytesIO()
    Image.new("RGB", (40, 40), "green").save(buffer, "JPEG")
    return buffer.getvalue()


def candidate(**changes):
    return Candidate.model_validate(
        {
            "name": "Spinach",
            "category": "vegetables",
            "quantity": 1,
            "unit": "bag",
            "confidence": 0.9,
            "needs_review": False,
            "expiry_date": None,
            "expiry_source": None,
            "expiry_assumption": None,
            **changes,
        }
    )


def result(**changes):
    return VisionResult(
        image_quality="acceptable",
        retake_recommended=False,
        retake_reason=None,
        items=[candidate(), candidate(name="Rice", category="grains")],
        **changes,
    )


@pytest.fixture
def api():
    db = AsyncMock()
    db.authenticate.return_value = Principal(USER, "test-session")
    db.download.return_value = photo()
    db.rpc.side_effect = [{"status": "pending"}, True, "lease-1", None]
    analyzer = AsyncMock()
    analyzer.analyze.return_value = result()
    app.dependency_overrides[gateway] = lambda: db
    app.state.analyzer = analyzer
    app.state.guard = ModelGuard()
    yield TestClient(app), db, analyzer
    app.dependency_overrides.clear()


def test_scan_requires_authentication_before_model_call(api):
    client, db, analyzer = api
    assert client.post("/v1/scans", json=BODY).status_code in (401, 403)
    db.rpc.assert_not_called()
    analyzer.analyze.assert_not_called()


def test_valid_scan_returns_editable_candidates_without_confirming(api):
    client, db, analyzer = api
    response = client.post("/v1/scans", headers=HEADERS, json=BODY)
    assert response.status_code == 200
    assert len(response.json()["result"]["items"]) == 2
    assert response.json()["schema_version"] == "1"
    calls = [call.args[0] for call in db.rpc.call_args_list]
    assert calls == ["start_grocery_scan", "claim_model_call", "claim_grocery_scan", "complete_grocery_scan"]
    assert "confirm_grocery_scan" not in calls
    assert db.rpc.call_args_list[0].args[2] == "test-session"
    assert db.rpc.call_args_list[3].args[1]["p_lease"] == "lease-1"
    analyzer.analyze.assert_called_once()


def test_cached_response_avoids_second_model_call(api):
    client, db, analyzer = api
    db.rpc.side_effect = [{"status": "ready", "result": result().model_dump(mode="json")}]
    assert client.post("/v1/scans", headers=HEADERS, json=BODY).status_code == 200
    analyzer.analyze.assert_not_called()


def test_busy_scan_is_not_analyzed_again(api):
    client, db, analyzer = api
    db.rpc.side_effect = [{"status": "processing"}, True, None]
    assert client.post("/v1/scans", headers=HEADERS, json=BODY).status_code == 409
    analyzer.analyze.assert_not_called()


def test_analysis_failure_preserves_photo_and_marks_retryable_state(api):
    client, db, analyzer = api
    analyzer.analyze.side_effect = ValueError("provider details should not escape")
    response = client.post("/v1/scans", headers=HEADERS, json=BODY)
    assert response.status_code == 502
    assert "provider details" not in response.text
    assert db.rpc.call_args_list[-1].args == ("fail_grocery_scan", {"p_id": SCAN, "p_lease": "lease-1"})
    db.delete_image.assert_not_called()


def test_no_cross_household_access_when_start_rpc_denies(api):
    client, db, analyzer = api
    db.rpc.side_effect = HTTPException(403, "Access denied")
    assert client.post("/v1/scans", headers=HEADERS, json=BODY).status_code == 403
    db.download.assert_not_called()
    analyzer.analyze.assert_not_called()


@pytest.mark.parametrize("attempt", [0, 4, -1])
def test_retake_boundary_validated_before_database(api, attempt):
    client, db, _ = api
    assert (
        client.post("/v1/scans", headers=HEADERS, json={**BODY, "attempt_number": attempt}).status_code == 422
    )
    db.rpc.assert_not_called()


def test_model_cannot_omit_estimate_assumption_or_date_provenance():
    with pytest.raises(ValidationError):
        candidate(expiry_date="2026-11-01", expiry_source="ai_inferred")
    with pytest.raises(ValidationError):
        candidate(expiry_date="2026-11-01")
    with pytest.raises(ValidationError):
        candidate(confidence=1.5)


def test_policy_overrides_optimistic_quality_and_marks_uncertainty():
    value = result().model_copy(update={"image_quality": "blurry", "items": [candidate(confidence=0.6)]})
    processed = apply_scan_policy(value)
    assert processed.retake_recommended
    assert processed.retake_reason
    assert processed.items[0].needs_review
    assert apply_scan_policy(result().model_copy(update={"items": []})).retake_recommended


def test_image_validation_rejects_bad_bytes_and_removes_metadata():
    with pytest.raises(ValueError):
        prepare_image(b"not an image", 1000)
    with pytest.raises(ValueError):
        prepare_image(photo(), 10)
    processed = prepare_image(photo(), 100000)
    with Image.open(BytesIO(processed)) as image:
        assert image.format == "JPEG"
        assert not image.getexif()


async def test_authentication_rejects_spoofed_or_expired_session():
    transport = httpx.MockTransport(lambda request: httpx.Response(401, json={"error": "expired"}))
    async with httpx.AsyncClient(transport=transport) as client:
        db = SupabaseGateway(
            Settings(supabase_url="https://example.test", supabase_publishable_key="public"), client
        )
        with pytest.raises(HTTPException) as failure:
            await db.authenticate("invalid")
        assert failure.value.status_code == 401


async def test_storage_download_uses_user_token_and_fixed_origin():
    def respond(request):
        assert request.headers["authorization"] == "Bearer test-session"
        assert request.url.host == "example.test"
        assert str(request.url).endswith(f"/grocery-images/{HOUSEHOLD}/{SCAN}.jpg")
        return httpx.Response(200, content=b"photo")

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        db = SupabaseGateway(
            Settings(supabase_url="https://example.test", supabase_publishable_key="public"), client
        )
        assert await db.download(UUID(HOUSEHOLD), UUID(SCAN), Principal(USER, "test-session")) == b"photo"


def test_internal_evaluation_is_disabled_without_admin_secret(api):
    client, db, analyzer = api
    response = client.post(
        "/v1/evals/scans",
        headers=HEADERS,
        json={
            "scan_id": SCAN,
            "household_id": HOUSEHOLD,
            "expected_items": ["Spinach"],
            "expected_quality": "acceptable",
        },
    )
    assert response.status_code == 403
    db.download.assert_not_called()
    analyzer.analyze.assert_not_called()
