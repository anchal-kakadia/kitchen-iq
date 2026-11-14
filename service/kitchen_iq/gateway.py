from dataclasses import dataclass
from uuid import UUID

import httpx
from fastapi import HTTPException

from .config import Settings


@dataclass(frozen=True)
class Principal:
    user_id: str
    token: str


class SupabaseGateway:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.settings = settings
        self.client = client

    def headers(self, token: str | None = None) -> dict[str, str]:
        key = self.settings.supabase_publishable_key if token else self.settings.supabase_service_role_key
        return {"apikey": key, "Authorization": f"Bearer {token or key}"}

    async def authenticate(self, token: str) -> Principal:
        response = await self.client.get(
            f"{self.settings.supabase_url}/auth/v1/user", headers=self.headers(token)
        )
        if response.status_code != 200:
            raise HTTPException(401, "Sign in again to continue")
        user_id = response.json().get("id")
        try:
            UUID(user_id)
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(401, "Invalid user session") from None
        return Principal(user_id, token)

    async def rpc(self, name: str, data: dict, token: str | None = None):
        response = await self.client.post(
            f"{self.settings.supabase_url}/rest/v1/rpc/{name}", headers=self.headers(token), json=data
        )
        if response.is_error:
            # Do not return raw database details, tokens, or storage paths to callers.
            if response.status_code in (401, 403):
                raise HTTPException(403, "Access denied")
            if response.status_code in (400, 409):
                raise HTTPException(409, "Request unavailable, already processing, or limit reached")
            raise HTTPException(502, "Data service unavailable")
        return response.json() if response.content else None

    async def read_scan(self, scan_id: UUID, principal: Principal):
        response = await self.client.get(
            f"{self.settings.supabase_url}/rest/v1/grocery_scans",
            headers=self.headers(principal.token),
            params={"id": f"eq.{scan_id}", "select": "*"},
        )
        response.raise_for_status()
        rows = response.json()
        if not rows:
            raise HTTPException(404, "Scan not found")
        return rows[0]

    async def download(self, household_id: UUID, scan_id: UUID, principal: Principal) -> bytes:
        # Never accept caller-controlled URLs; storage RLS also checks household access.
        url = f"{self.settings.supabase_url}/storage/v1/object/authenticated/grocery-images/{household_id}/{scan_id}.jpg"
        async with self.client.stream("GET", url, headers=self.headers(principal.token)) as response:
            if response.status_code != 200:
                raise HTTPException(404, "Uploaded image is unavailable")
            chunks = bytearray()
            async for chunk in response.aiter_bytes():
                chunks.extend(chunk)
                if len(chunks) > self.settings.max_image_bytes:
                    raise HTTPException(413, "Image is too large")
            return bytes(chunks)

    async def delete_image(self, household_id: str, scan_id: str, principal: Principal):
        response = await self.client.request(
            "DELETE",
            f"{self.settings.supabase_url}/storage/v1/object/grocery-images",
            headers=self.headers(principal.token),
            json={"prefixes": [f"{household_id}/{scan_id}.jpg"]},
        )
        response.raise_for_status()

    async def meal_context(self, principal: Principal, on_date):
        from datetime import timedelta

        async def read(table, params):
            response = await self.client.get(
                f"{self.settings.supabase_url}/rest/v1/{table}",
                headers=self.headers(principal.token),
                params=params,
            )
            response.raise_for_status()
            return response.json()

        # All reads use the user's JWT; no household identifier supplied by the model/client.
        preferences = await read(
            "household_preferences", {"select": "profile", "onboarding_completed": "eq.true", "limit": "1"}
        )
        if not preferences:
            raise HTTPException(409, "Complete household preferences first")
        recipes = await read(
            "recipes", {"select": "*", "status": "eq.published", "order": "id", "limit": "200"}
        )
        pantry = await read(
            "pantry_items",
            {"select": "*", "status": "eq.active", "limit": "1000"},
        )
        plans = await read(
            "meal_plans",
            {"select": "*", "week_start": f"gte.{on_date - timedelta(days=28)}", "limit": "100"},
        )
        return recipes, pantry, preferences[0]["profile"], plans
