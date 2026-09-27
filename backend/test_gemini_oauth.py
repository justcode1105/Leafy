import io

import httpx
import pytest
from PIL import Image

from gemini_service import fetch_herb_info, generate_with_gemini
from ml_service import predict_herb_from_image


@pytest.mark.asyncio
async def test_fetch_herb_info_passes_user_oauth_token(monkeypatch):
    captured = {}

    async def fake_generate(prompt, access_token=None):
        captured["prompt"] = prompt
        captured["access_token"] = access_token
        return "ok"

    monkeypatch.setattr("gemini_service.generate_with_gemini", fake_generate)

    result = await fetch_herb_info("Aloe vera", "en", "user-google-oauth-token")

    assert result == "ok"
    assert captured["access_token"] == "user-google-oauth-token"


@pytest.mark.asyncio
async def test_generate_with_gemini_requires_oauth_token(monkeypatch):
    captured = {"called": False}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "Aloe vera"}]}}]}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, params=None, json=None):
            captured["called"] = True
            captured["url"] = url
            captured["headers"] = headers
            captured["params"] = params
            captured["json"] = json
            return FakeResponse()

    monkeypatch.setenv("GEMINI_API_KEY", "fake-api-key")
    monkeypatch.setattr(httpx, "AsyncClient", lambda *args,
                        **kwargs: FakeAsyncClient())

    result = await generate_with_gemini("Identify this plant")

    assert result == "AI guidance is unavailable right now because no Gemini credentials are configured. Please sign in or try again later."
    assert captured["called"] is False


@pytest.mark.asyncio
async def test_generate_with_gemini_uses_supported_default_model(monkeypatch):
    captured = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "candidates": [{
                    "content": {"parts": [{"text": "Aloe vera"}]}
                }]
            }

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return FakeResponse()

    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.setattr(httpx, "AsyncClient", lambda *args,
                        **kwargs: FakeAsyncClient())

    result = await generate_with_gemini("Identify this plant", "user-google-oauth-token")

    assert result == "Aloe vera"
    assert captured["url"].endswith("/models/gemini-3.6-flash:generateContent")
    assert captured["headers"]["Authorization"] == "Bearer user-google-oauth-token"


@pytest.mark.asyncio
async def test_predict_herb_from_image_uses_gemini_fallback_without_name_error(monkeypatch):
    async def fake_plantnet(image_bytes, filename="image.jpg"):
        raise RuntimeError("PlantNet timed out while analyzing the image")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "candidates": [{
                    "content": {"parts": [{"text": "Aloe vera"}]}
                }]
            }

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            return FakeResponse()

    image = Image.new("RGB", (32, 32), "green")
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG")
    image_bytes = buffer.getvalue()

    monkeypatch.setattr("ml_service._predict_with_plantnet", fake_plantnet)
    monkeypatch.setattr(httpx, "AsyncClient", lambda *args,
                        **kwargs: FakeAsyncClient())

    result = await predict_herb_from_image(image_bytes, "test.jpg", access_token="user-google-oauth-token")

    assert result["name"] == "Aloe vera"
    assert result["source"] == "Gemini vision"


@pytest.mark.asyncio
async def test_predict_herb_from_image_sends_base64_inline_data_to_gemini(monkeypatch):
    captured = {}

    async def fake_plantnet(image_bytes, filename="image.jpg"):
        raise RuntimeError("PlantNet timed out while analyzing the image")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "Aloe vera"}]}}]}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            captured["json"] = json
            return FakeResponse()

    image = Image.new("RGB", (32, 32), "green")
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG")
    image_bytes = buffer.getvalue()

    monkeypatch.setattr("ml_service._predict_with_plantnet", fake_plantnet)
    monkeypatch.setattr(httpx, "AsyncClient", lambda *args,
                        **kwargs: FakeAsyncClient())

    result = await predict_herb_from_image(image_bytes, "test.jpg", access_token="user-google-oauth-token")

    assert result["name"] == "Aloe vera"
    payload = captured["json"]["contents"][0]["parts"][1]["inline_data"]
    assert payload["mime_type"] == "image/jpeg"
    assert payload["data"]
    assert payload["data"] != image_bytes.hex()
    assert payload["data"] == __import__(
        "base64").b64encode(image_bytes).decode("utf-8")
