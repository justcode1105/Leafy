from datetime import datetime, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

import herb_catalog
import main


@pytest.fixture(autouse=True)
def clear_service_caches():
    herb_catalog._remote_search_cache.clear()
    herb_catalog._remote_taxa_by_id.clear()
    main.weather_cache.clear()
    main.weather_cache_updated.clear()


def test_curated_african_and_western_plant_aliases_are_searchable():
    african = herb_catalog.search_local_herbs("fever tea")
    western = herb_catalog.search_local_herbs("rosemary")

    assert african[0]["scientific_name"] == "Lippia javanica"
    assert western[0]["scientific_name"] == "Salvia rosmarinus"
    assert len(herb_catalog.all_herbs()) >= 25


@pytest.mark.asyncio
async def test_global_taxonomy_search_is_cached_and_normalized(monkeypatch):
    captured = {}
    payload = {
        "results": [{
            "id": 123,
            "rank": "species",
            "name": "Artemisia afra",
            "preferred_common_name": "African wormwood",
            "default_photo": {
                "medium_url": "https://inaturalist-open-data.s3.amazonaws.com/photos/example.jpg",
                "attribution": "Open data photographer",
            },
        }]
    }

    def handler(request):
        captured["url"] = str(request.url)
        return httpx.Response(200, json=payload, request=request)

    client_factory = httpx.AsyncClient
    monkeypatch.setattr(
        herb_catalog.httpx,
        "AsyncClient",
        lambda *args, **kwargs: client_factory(
            *args, transport=httpx.MockTransport(handler), **kwargs
        ),
    )

    first = await herb_catalog.search_herbs("African wormwood", 5)
    second = await herb_catalog.search_herbs("African wormwood", 5)

    assert first[0]["scientific_name"] == "Artemisia afra"
    assert first[0]["name"] == "African Wormwood"
    remote_record = herb_catalog._normalize_inaturalist_taxon(
        payload["results"][0])
    assert remote_record["name"] == "African wormwood"
    assert remote_record["source_url"] == "https://www.inaturalist.org/taxa/123"
    assert first == second
    assert captured["url"].startswith("https://api.inaturalist.org/v1/taxa?")


def test_met_norway_fallback_normalizes_weather_and_keeps_cors(monkeypatch):
    met_payload = {
        "geometry": {"coordinates": [31.03, -17.82, 1484]},
        "properties": {
            "timeseries": [{
                "time": "2026-09-27T14:00:00Z",
                "data": {
                    "instant": {"details": {
                        "air_temperature": 28.7,
                        "relative_humidity": 21,
                        "wind_speed": 3,
                    }},
                    "next_1_hours": {
                        "summary": {"symbol_code": "clearsky_day"},
                        "details": {"precipitation_amount": 0.2},
                    },
                },
            }],
        },
    }

    def handler(request):
        if "api.open-meteo.com" in request.url.host:
            return httpx.Response(503, json={"error": True}, request=request)
        return httpx.Response(200, json=met_payload, request=request)

    client_factory = httpx.AsyncClient
    monkeypatch.setattr(
        main.httpx,
        "AsyncClient",
        lambda *args, **kwargs: client_factory(
            *args, transport=httpx.MockTransport(handler), **kwargs
        ),
    )

    client = TestClient(main.app)
    response = client.get(
        "/api/weather?latitude=-17.8252&longitude=31.0335",
        headers={"Origin": "https://leafyzw.vercel.app"},
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://leafyzw.vercel.app"
    assert response.json()["source"] == "MET Norway"
    assert response.json()["cached"] is False
    assert response.json()["current"]["temperature_2m"] == 28.7
    assert response.json()["current"]["wind_speed_10m"] == 10.8
    assert response.json()["current"]["weather_code"] == 0
    assert response.json()["fetched_at"]


def test_weather_uses_only_recent_provider_cache(monkeypatch):
    def handler(request):
        return httpx.Response(503, json={"error": "provider unavailable"}, request=request)

    client_factory = httpx.AsyncClient
    monkeypatch.setattr(
        main.httpx,
        "AsyncClient",
        lambda *args, **kwargs: client_factory(
            *args, transport=httpx.MockTransport(handler), **kwargs
        ),
    )

    cache_key = f"{-17.8252:.3f}:{31.0335:.3f}"
    main.weather_cache[cache_key] = {
        "source": "Open-Meteo",
        "current": {"temperature_2m": 22},
        "daily": {},
        "fetched_at": "2026-09-27T12:00:00+00:00",
        "cached": False,
    }
    main.weather_cache_updated[cache_key] = (
        datetime.now(timezone.utc).timestamp()
        - main.WEATHER_CACHE_TTL_SECONDS
        - 10
    )

    client = TestClient(main.app)
    response = client.get("/api/weather?latitude=-17.8252&longitude=31.0335")
    assert response.status_code == 200
    assert response.json()["cached"] is True
    assert response.json()["current"]["temperature_2m"] == 22

    main.weather_cache_updated[cache_key] -= main.WEATHER_MAX_STALE_SECONDS
    expired = client.get("/api/weather?latitude=-17.8252&longitude=31.0335")
    assert expired.status_code == 200
    assert expired.json()["available"] is False
