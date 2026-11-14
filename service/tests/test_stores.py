import httpx
import pytest

from kitchen_iq.config import Settings
from kitchen_iq.stores import StoreFinder


@pytest.mark.asyncio
async def test_store_lookup_uses_fixed_origin_and_labels_unverified_inventory():
    calls = []

    def respond(request):
        calls.append(request)
        assert request.url.host == "api.geoapify.com"
        assert request.url.params["apiKey"] == "test-key"
        if request.url.path == "/v1/geocode/search":
            assert request.url.params["text"] == "London & surroundings"
            return httpx.Response(
                200,
                json={
                    "results": [{"lat": 51.5, "lon": -0.1, "formatted": "London", "rank": {"confidence": 1}}]
                },
            )
        assert request.url.params["categories"] == "commercial.supermarket"
        assert request.url.params["filter"] == "circle:-0.1,51.5,5000"
        return httpx.Response(
            200,
            json={
                "features": [
                    {"properties": {"name": "Grocery", "formatted": "1 Test Street"}},
                    {"properties": None},
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        result = await StoreFinder(Settings(geoapify_api_key="test-key"), client).find(
            "London & surroundings"
        )
    assert len(calls) == 2
    assert result["stores"] == [{"name": "Grocery", "address": "1 Test Street"}]
    assert "not confirmed suppliers" in result["message"]
    assert result["store_source"] == "Geoapify / OpenStreetMap"
    assert result["store_retrieved_at"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "matches",
    [
        [],
        [{"rank": {"confidence": 0.9}}],
        [{"rank": {"confidence": 1}}, {"rank": {"confidence": 0.99}}],
    ],
)
async def test_uncertain_location_never_calls_places(matches):
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(200, json={"results": matches})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        result = await StoreFinder(Settings(geoapify_api_key="test"), client).find("Springfield")
    assert len(calls) == 1
    assert result["stores"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        [],
        {"results": {}},
        {"results": [None]},
        {"results": [{"rank": {"confidence": "1"}}]},
        {"results": [{"rank": {"confidence": 1}, "lat": True, "lon": 1}]},
        {"results": [{"rank": {"confidence": 1}, "lat": 91, "lon": 1}]},
    ],
)
async def test_malformed_provider_data_is_rejected(payload):
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload))
    ) as client:
        with pytest.raises((ValueError, TypeError)):
            await StoreFinder(Settings(geoapify_api_key="test"), client).find("Place")
