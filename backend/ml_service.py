import os
import io
import asyncio
import base64
import httpx
from PIL import Image
import json
from dotenv import load_dotenv
from pathlib import Path

from gemini_service import _get_gemini_model

load_dotenv(Path(__file__).with_name('.env'))

# ---------------------------------------------------------
# LOCAL TERRAHERB MODEL SETUP
# ---------------------------------------------------------
USE_LOCAL_MODEL = os.getenv("USE_LOCAL_MODEL", "False").lower() == "true"

if USE_LOCAL_MODEL:
    try:
        from terraherb import model_utils
        MODEL_PATH = "models/terraherb_weights.pt"
        herb_model = model_utils.load_model(MODEL_PATH)
        print("Local Terraherb model loaded")
    except Exception as e:
        print(f"Failed to load Terraherb model: {e}")
        USE_LOCAL_MODEL = False

# ---------------------------------------------------------
# PLANTNET API SETUP
# ---------------------------------------------------------
PLANTNET_API_KEY = os.getenv("PLANTNET_API_KEY")
PLANTNET_API_URL = "https://my-api.plantnet.org/v2/identify/all"

# Fallback herb list
# ---------------------------------------------------------
# PLANTNET IDENTIFICATION
# ---------------------------------------------------------


async def _predict_with_plantnet(image_bytes: bytes, filename: str = "image.jpg") -> dict:
    if not PLANTNET_API_KEY:
        raise RuntimeError("PlantNet API key is not configured")

    print(f"Using PlantNet API with key: {PLANTNET_API_KEY[:8]}...")

    params = {
        "api-key": PLANTNET_API_KEY,
        "include-related-images": "false"
    }

    files = {
        "images": (filename, image_bytes, "image/jpeg")
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(PLANTNET_API_URL, params=params, files=files)

        print(f"PlantNet response status: {response.status_code}")

        if response.status_code == 200:
            data = response.json()
            results = data.get("results", [])

            if results:
                top_match = results[0]
                score = top_match.get("score", 0.0)
                print(f"Top match score: {score}")

                if score >= 0.10:
                    species = top_match.get("species", {})
                    common_names = species.get("commonNames", [])
                    scientific_name = species.get(
                        "scientificNameWithoutAuthor", "")

                    if common_names:
                        clean_names = [
                            n for n in common_names if not n.endswith('.') and len(n) > 2]
                        if clean_names:
                            return {"name": clean_names[0].capitalize(), "confidence": score}
                        return {"name": common_names[0].capitalize(), "confidence": score}

                    if scientific_name:
                        return {"name": scientific_name.replace('_', ' ').strip(), "confidence": score}

                    raise RuntimeError(
                        "PlantNet returned a result without a plant name")

            print("No results from PlantNet")
            raise RuntimeError("No plant was detected in this image")

        elif response.status_code == 401:
            print("Invalid PlantNet API key")
            raise Exception(
                "Invalid PlantNet API key. Please check your configuration.")
        elif response.status_code == 429:
            print("PlantNet rate limit exceeded")
            raise Exception(
                "PlantNet API rate limit exceeded. Please try again later.")
        else:
            print(f"PlantNet error: {response.status_code}")
            raise Exception(f"PlantNet API error: {response.status_code}")

    except httpx.TimeoutException as error:
        raise RuntimeError("PlantNet timed out while analyzing the image")
    except httpx.RequestError as error:
        raise RuntimeError(
            "PlantNet could not be reached. Check the backend network connection.") from error
    except Exception as e:
        print(f"PlantNet error: {e}")
        raise

# ---------------------------------------------------------
# MOCK PREDICTION
# ---------------------------------------------------------


# ---------------------------------------------------------
# LOCAL MODEL PREDICTION
# ---------------------------------------------------------


async def _predict_with_terraherb(image_bytes: bytes) -> str:
    try:
        loop = asyncio.get_running_loop()
        image = Image.open(io.BytesIO(image_bytes))
        if image.size[0] > 1024:
            image.thumbnail((1024, 1024))
        predicted = await loop.run_in_executor(None, herb_model.predict, image)
        return predicted
    except Exception as e:
        print(f"Local model error: {e}")
        raise


async def _predict_with_gemini(image_bytes: bytes, access_token: str | None = None) -> dict:
    """Use the authenticated user's Google OAuth token for Gemini vision requests."""
    if not access_token:
        raise RuntimeError(
            "A valid Google OAuth access token is required for Gemini vision fallback.")

    prompt = (
        "Identify the plant in this image. Return only its most likely common name. "
        "If it is not a plant or cannot be identified, return UNKNOWN."
    )

    model_name = _get_gemini_model()
    image_b64 = base64.b64encode(image_bytes).decode("utf-8")

    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
        response = await client.post(
            f'https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent',
            headers={
                'Content-Type': 'application/json',
                'Authorization': f'Bearer {access_token}',
            },
            json={'contents': [{'parts': [
                {'text': prompt},
                {'inline_data': {'mime_type': 'image/jpeg', 'data': image_b64}}
            ]}]},
        )

    if response.status_code >= 400:
        raise RuntimeError(
            f"Gemini vision fallback failed ({response.status_code}): {response.text[:300]}")

    payload = response.json()
    text = ''.join(part.get('text', '') for part in (payload.get(
        'candidates') or [{}])[0].get('content', {}).get('parts', []))
    name = text.strip().splitlines()[0].strip("*# .")
    if not name or name.upper() == "UNKNOWN":
        raise RuntimeError("No plant could be identified from this image")
    return {"name": name, "confidence": None, "source": "Gemini vision"}

# ---------------------------------------------------------
# MAIN EXPORTED FUNCTION
# ---------------------------------------------------------


async def predict_herb_from_image(image_bytes: bytes, filename: str = "upload.jpg", access_token: str | None = None) -> str:
    print(f"Identifying: {filename}")
    print(f"Image size: {len(image_bytes)} bytes")

    try:
        if USE_LOCAL_MODEL:
            print("Using local model")
            return await _predict_with_terraherb(image_bytes)
        else:
            print("Using PlantNet API")
            try:
                result = await _predict_with_plantnet(image_bytes, filename)
            except Exception as plantnet_error:
                print(f"PlantNet unavailable: {plantnet_error}")
                print("Using Gemini vision fallback")
                result = await _predict_with_gemini(image_bytes, access_token=access_token)
            confidence = result.get("confidence")
            confidence_text = f" ({confidence:.1%})" if confidence is not None else ""
            print(f"Identified: {result['name']}{confidence_text}")
            return result

    except Exception as e:
        print(f"Identification failed: {e}")
        raise

# ---------------------------------------------------------
# TESTING
# ---------------------------------------------------------

if __name__ == "__main__":
    async def test():
        dummy = b"test"
        try:
            result = await predict_herb_from_image(dummy, "test.jpg")
            print(f"Test result: {result}")
        except Exception as e:
            print(f"Error: {e}")

    asyncio.run(test())
