import json
from datetime import UTC, datetime

import httpx

from kitchen_iq.cleanup import cleanup_images
from kitchen_iq.config import Settings
from kitchen_iq.evaluation import measure
from kitchen_iq.gateway import SupabaseGateway


async def test_cleanup_keeps_recent_photos_and_deletes_expired_only_after_listing():
    events = []
    statuses = {"failed": "failed", "review": "ready", "old-review": "ready"}
    files = [
        {"id": "1", "name": "recent.jpg", "created_at": "2026-10-24T11:30:00Z"},
        {"id": "2", "name": "failed.jpg", "created_at": "2026-10-24T09:00:00Z"},
        {"id": "3", "name": "review.jpg", "created_at": "2026-10-24T09:00:00Z"},
        {"id": "4", "name": "old-review.jpg", "created_at": "2026-10-22T09:00:00Z"},
        {"id": "5", "name": "orphan.jpg", "created_at": "2026-10-24T09:00:00Z"},
    ]

    def respond(request):
        events.append((request.method, request.url.path))
        if request.url.path.endswith("/households"):
            return httpx.Response(
                200, json=[{"id": "household-a"}] if request.url.params["offset"] == "0" else []
            )
        if "/object/list/" in request.url.path:
            body = json.loads(request.content)
            return httpx.Response(200, json=files if body["offset"] == 0 else [])
        if request.url.path.endswith("/grocery_scans"):
            name = request.url.params["id"].removeprefix("eq.")
            return httpx.Response(200, json=[{"status": statuses[name]}] if name in statuses else [])
        assert request.method == "DELETE"
        assert json.loads(request.content)["prefixes"] == [
            "household-a/failed.jpg",
            "household-a/old-review.jpg",
            "household-a/orphan.jpg",
        ]
        assert events.count(("POST", "/storage/v1/object/list/grocery-images")) == 2
        return httpx.Response(200, json=[])

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        db = SupabaseGateway(
            Settings(supabase_url="https://example.test", supabase_service_role_key="secret"), client
        )
        assert await cleanup_images(db, datetime(2026, 10, 24, 12, tzinfo=UTC)) == 3


def test_evaluation_counts_false_positives_and_missing_items():
    assert measure(["Spinach", "Milk"], ["spinach", "Rice"]) == {
        "true_positives": 1,
        "false_positives": 1,
        "false_negatives": 1,
        "precision": 0.5,
        "recall": 0.5,
    }
