from copy import deepcopy
from datetime import date
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from kitchen_iq.assistant import AssistantRequest, Intent, dispatch
from kitchen_iq.gateway import Principal
from kitchen_iq.guardrails import ModelGuard
from kitchen_iq.main import app, gateway


def body(**kwargs):
    return AssistantRequest(
        request_id=uuid4(), message="Mark rice consumed", date=date(2026, 10, 26), **kwargs
    )


def intent(tool, **kwargs):
    return Intent(tool=tool, query="rice", quantity=None, unit=None, **kwargs)


def context():
    return {
        "recipes": [],
        "plans": [],
        "profile": {
            "members": [{"allergens": [], "dietaryPatterns": [], "notes": ""}],
            "dietaryPatterns": [],
            "cuisines": [],
            "prepTime": {"maximumMinutes": 30},
        },
        "pantry": [
            {
                "id": str(uuid4()),
                "name": "rice",
                "status": "active",
                "quantity": 2,
                "unit": "bag",
                "expiry_date": None,
            }
        ],
    }


def test_allowlist_rejects_unknown_tools_and_arbitrary_write_arguments():
    with pytest.raises(ValidationError):
        intent("execute_sql")
    with pytest.raises(ValidationError):
        intent("propose_pantry_change", sql="delete pantry")


def test_consumption_is_only_a_proposal_and_ambiguous_items_require_clarification():
    ctx = context()
    before = deepcopy(ctx)
    result = dispatch(intent("propose_pantry_change"), body(), ctx)
    assert result["proposal"]["kind"] == "pantry_status"
    assert ctx == before
    ctx["pantry"].append(dict(ctx["pantry"][0], id=str(uuid4())))
    assert dispatch(intent("propose_pantry_change"), body(), ctx)["proposal"] is None


def test_shopping_requires_measured_quantity_and_never_changes_context():
    ctx = context()
    assert dispatch(intent("propose_shopping_list_change"), body(), ctx)["proposal"] is None
    value = Intent(tool="propose_shopping_list_change", query="rice", quantity=1, unit="kg")
    result = dispatch(value, body(), ctx)
    assert result["proposal"]["payload"]["items"] == [{"name": "rice", "quantity": 1, "unit": "kg"}]
    assert "shopping" not in ctx


def test_refusal_and_unknown_restriction_never_return_recipe_or_write():
    ctx = context()
    result = dispatch(intent("refuse"), body(), ctx)
    assert result["proposal"] is None and not result["recipes"]
    ctx["profile"]["members"][0]["notes"] = "a restriction needing review"
    result = dispatch(intent("search_recipes"), body(), ctx)
    assert "Clarify" in result["message"] and not result["recipes"]


@pytest.fixture
def api():
    db = AsyncMock()
    db.authenticate.return_value = Principal(str(uuid4()), "session")
    db.rpc.side_effect = [{"status": "processing"}, True, None]
    ctx = context()
    db.meal_context.return_value = (ctx["recipes"], ctx["pantry"], ctx["profile"], ctx["plans"])
    app.dependency_overrides[gateway] = lambda: db
    router = AsyncMock()
    router.route.return_value = intent("propose_pantry_change")
    app.state.assistant = router
    app.state.guard = ModelGuard()
    yield TestClient(app), db, router
    app.dependency_overrides.clear()


def test_api_authentication_before_model_or_household_read(api):
    client, db, router = api
    assert client.post("/v1/assistant/messages", json=body().model_dump(mode="json")).status_code in (
        401,
        403,
    )
    db.rpc.assert_not_called()
    router.route.assert_not_called()


def test_api_saves_proposal_but_never_confirms_it(api):
    client, db, router = api
    response = client.post(
        "/v1/assistant/messages",
        headers={"Authorization": "Bearer session"},
        json=body().model_dump(mode="json"),
    )
    assert response.status_code == 200
    assert response.json()["proposal"]["kind"] == "pantry_status"
    assert [call.args[0] for call in db.rpc.call_args_list] == [
        "start_assistant_request",
        "claim_model_call",
        "complete_assistant_request",
    ]
    assert db.rpc.call_args_list[0].args[2] == "session"
    router.route.assert_called_once_with("Mark rice consumed")


def test_cached_request_does_not_repeat_model_or_create_new_proposal(api):
    client, db, router = api
    db.rpc.side_effect = [{"status": "complete", "response": {"schema_version": "1", "message": "saved"}}]
    response = client.post(
        "/v1/assistant/messages",
        headers={"Authorization": "Bearer session"},
        json=body().model_dump(mode="json"),
    )
    assert response.status_code == 200
    router.route.assert_not_called()
    db.meal_context.assert_not_called()


def test_provider_failure_is_redacted_and_does_not_commit(api):
    client, db, router = api
    router.route.side_effect = ValueError("private provider data")
    response = client.post(
        "/v1/assistant/messages",
        headers={"Authorization": "Bearer session"},
        json=body().model_dump(mode="json"),
    )
    assert response.status_code == 502 and "private provider data" not in response.text
    assert [call.args[0] for call in db.rpc.call_args_list] == [
        "start_assistant_request",
        "claim_model_call",
        "fail_assistant_request",
    ]


@pytest.mark.parametrize(
    "location,configured,quota,expected_calls",
    [
        (None, True, True, 0),
        ("London", False, True, 0),
        ("London", True, False, 0),
        ("London", True, True, 1),
    ],
)
def test_store_provider_requires_explicit_location_configuration_and_quota(
    api, location, configured, quota, expected_calls
):
    client, db, router = api
    router.route.return_value = intent("find_nearby_stores")
    finder = AsyncMock()
    finder.configured = configured
    finder.find.return_value = {"message": "Provider listings", "stores": []}
    app.state.stores = finder
    db.rpc.side_effect = (
        [{"status": "processing"}, True] + ([quota] if location and configured else []) + [None]
    )
    response = client.post(
        "/v1/assistant/messages",
        headers={"Authorization": "Bearer session"},
        json=body(location=location).model_dump(mode="json"),
    )
    assert response.status_code == 200
    assert finder.find.call_count == expected_calls
    assert response.json()["proposal"] is None
