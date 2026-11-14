"""Fixed-origin Geoapify lookup; no model-supplied URLs or inferred location."""

import json
import math
from datetime import UTC, datetime

import httpx

from .config import Settings


class StoreFinder:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.key = settings.geoapify_api_key
        self.client = client

    @property
    def configured(self):
        return bool(self.key)

    async def _get(self, path: str, params: dict):
        async with self.client.stream(
            "GET",
            f"https://api.geoapify.com/{path}",
            params={**params, "apiKey": self.key},
            timeout=12,
            follow_redirects=False,
        ) as response:
            response.raise_for_status()
            content = bytearray()
            async for chunk in response.aiter_bytes():
                content.extend(chunk)
                if len(content) > 1024 * 1024:
                    raise ValueError("Store response exceeds limit")
            return json.loads(content)

    async def find(self, location: str) -> dict:
        result = {
            "stores": [],
            "store_source": "Geoapify / OpenStreetMap",
            "store_retrieved_at": datetime.now(UTC).isoformat(),
            "message": "",
        }
        locations = await self._get("v1/geocode/search", {"text": location, "format": "json", "limit": 2})
        if not isinstance(locations, dict):
            raise TypeError("Invalid geocoding response")
        matches = locations.get("results", [])
        if not isinstance(matches, list) or any(not isinstance(item, dict) for item in matches):
            raise ValueError("Invalid geocoding results")
        if not matches:
            result["message"] = (
                "That location was not found. Enter a city, region and country, or a full postal address."
            )
            return result
        first = matches[0]

        def confidence_of(item):
            rank = item.get("rank", {})
            value = rank.get("confidence", 0) if isinstance(rank, dict) else 0
            if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1:
                raise ValueError("Invalid geocoding confidence")
            return value

        confidence = confidence_of(first)
        if confidence < 0.95 or (len(matches) > 1 and confidence_of(matches[1]) >= confidence - 0.05):
            result["message"] = (
                "That location is ambiguous. Add the region and country or a more specific address before searching."
            )
            return result
        lat, lon = first["lat"], first["lon"]
        if not all(type(value) in (int, float) and math.isfinite(value) for value in (lat, lon)) or not (
            -90 <= lat <= 90 and -180 <= lon <= 180
        ):
            raise ValueError("Invalid location coordinates")
        places = await self._get(
            "v2/places",
            {
                "categories": "commercial.supermarket",
                "filter": f"circle:{lon},{lat},5000",
                "bias": f"proximity:{lon},{lat}",
                "limit": 5,
            },
        )
        if not isinstance(places, dict) or not isinstance(places.get("features"), list):
            raise TypeError("Invalid places response")
        for feature in places["features"][:5]:
            if not isinstance(feature, dict):
                continue
            properties = feature.get("properties", {})
            if not isinstance(properties, dict):
                continue
            name = properties.get("name")
            address = properties.get("formatted")
            if (
                not isinstance(name, str)
                or not isinstance(address, str)
                or not name.strip()
                or not address.strip()
            ):
                continue
            result["stores"].append({"name": name[:200], "address": address[:500]})
        area = str(first.get("formatted", location))[:250]
        result["message"] = (
            f"Supermarkets listed within 5 km of {area}. These are general grocery-store listings, not confirmed suppliers of the requested ingredient. Call the store to check stock, prices and opening hours."
            if result["stores"]
            else f"No supermarket listings were returned within 5 km of {area}. This does not establish that no stores exist there."
        )
        return result
