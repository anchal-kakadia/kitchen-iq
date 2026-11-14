"""Run hourly as a scheduled job. Storage deletion uses its API, not SQL."""

import asyncio
from datetime import UTC, datetime, timedelta

import httpx

from .config import get_settings
from .gateway import SupabaseGateway


async def cleanup_images(db: SupabaseGateway, now: datetime) -> int:
    removed = 0
    offset = 0
    while True:
        response = await db.client.get(
            f"{db.settings.supabase_url}/rest/v1/households",
            headers=db.headers(),
            params={"select": "id", "order": "id", "limit": 100, "offset": offset},
        )
        response.raise_for_status()
        households = response.json()
        if not households:
            return removed
        for household in households:
            folder = household["id"]
            file_offset = 0
            expired = []
            while True:
                listing = await db.client.post(
                    f"{db.settings.supabase_url}/storage/v1/object/list/grocery-images",
                    headers=db.headers(),
                    json={
                        "prefix": folder,
                        "limit": 100,
                        "offset": file_offset,
                        "sortBy": {"column": "name", "order": "asc"},
                    },
                )
                listing.raise_for_status()
                files = listing.json()
                if not files:
                    break
                for file in files:
                    if not file.get("created_at") or not file.get("id"):
                        continue
                    created = datetime.fromisoformat(file["created_at"])
                    if created > now - timedelta(hours=1):
                        continue
                    scan_id = file["name"].removesuffix(".jpg")
                    scan = await db.client.get(
                        f"{db.settings.supabase_url}/rest/v1/grocery_scans",
                        headers=db.headers(),
                        params={"select": "status", "id": f"eq.{scan_id}", "household_id": f"eq.{folder}"},
                    )
                    scan.raise_for_status()
                    rows = scan.json()
                    # Failed/orphan photos expire after one hour; review drafts have 24 hours.
                    if (
                        not rows
                        or rows[0]["status"] in ("failed", "confirmed")
                        or created <= now - timedelta(hours=24)
                    ):
                        expired.append(f"{folder}/{file['name']}")
                file_offset += len(files)
            # Delete after enumeration so offset pagination cannot skip files.
            for start in range(0, len(expired), 100):
                batch = expired[start : start + 100]
                deletion = await db.client.request(
                    "DELETE",
                    f"{db.settings.supabase_url}/storage/v1/object/grocery-images",
                    headers=db.headers(),
                    json={"prefixes": batch},
                )
                deletion.raise_for_status()
                removed += len(batch)
        offset += len(households)


async def main():
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise RuntimeError("Storage cleanup configuration is missing")
    async with httpx.AsyncClient(timeout=30) as client:
        count = await cleanup_images(SupabaseGateway(settings, client), datetime.now(UTC))
    print(f"Deleted {count} expired grocery images")


if __name__ == "__main__":
    asyncio.run(main())
