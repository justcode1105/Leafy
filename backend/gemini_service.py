import os
import httpx
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv()


def _get_gemini_model() -> str:
    model = os.getenv('GEMINI_MODEL', '').strip()
    return model or 'gemini-3.6-flash'


async def generate_with_gemini(prompt: str, access_token: str | None = None) -> str:
    """Use the authenticated user's Google OAuth access token for Gemini requests.

    The app is intentionally limited to the Google OAuth first-auth path. A server-side
    Gemini API key is not used, and unauthenticated requests return a clear offline
    fallback instead of making a second attempt with a different credential source.
    """
    model_name = _get_gemini_model()

    if not access_token:
        raise HTTPException(
            status_code=401,
            detail="Sign in with Google to use the garden assistant.",
        )

    headers = {'Content-Type': 'application/json',
               'Authorization': f'Bearer {access_token}'}

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
            response = await client.post(
                f'https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent',
                headers=headers,
                json={
                    'contents': [
                        {'parts': [{'text': prompt}]}
                    ]
                },
            )
    except httpx.TimeoutException as error:
        raise HTTPException(
            status_code=504,
            detail="The garden assistant timed out. Please try again.",
        ) from error
    except httpx.RequestError as error:
        raise HTTPException(
            status_code=503,
            detail="The garden assistant is temporarily unreachable. Please try again.",
        ) from error

    if response.status_code in (401, 403):
        raise HTTPException(
            status_code=401,
            detail="Your Google AI session expired. Refresh your sign-in and try again.",
        )
    if response.status_code == 429:
        raise HTTPException(
            status_code=503,
            detail="The garden assistant is busy. Please try again shortly.",
        )
    if response.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail="The garden assistant could not complete that request. Please try again.",
        )

    try:
        payload = response.json()
    except ValueError as error:
        raise HTTPException(
            status_code=502,
            detail="The garden assistant returned an unreadable response. Please try again.",
        ) from error

    candidates = payload.get('candidates') or []
    if not candidates:
        raise HTTPException(
            status_code=502,
            detail="The garden assistant did not return a reply. Please try again.",
        )

    text = ''
    for part in candidates[0].get('content', {}).get('parts', []):
        if 'text' in part:
            text += part['text']
    if not text:
        raise HTTPException(
            status_code=502,
            detail="The garden assistant returned an empty reply. Please try again.",
        )
    return text


async def fetch_herb_info(herb_name: str, language: str = "en", access_token: str | None = None) -> str:
    normalized = str(language or "en").lower()
    if normalized == "nd":
        target_language = "Ndebele"
    elif normalized == "sh":
        target_language = "Shona"
    else:
        target_language = "English"
    prompt = (
        f"Provide a structured summary of the culinary and medicinal uses of {herb_name}. "
        f"Write the answer entirely in {target_language}. "
        "Include its common names in English, Shona, and Ndebele. "
        "Focus on traditional Southern African herbal preparation methods, such as boiling leaves for teas, "
        "steam inhalation, or local poultices. "
        "Do not include text like 'As an AI language model' or any disclaimers. "
        "Do not include markdown headings, bold text, bullet markers, or any other formatting characters. "
        "Keep the response clear, practical, and easy for everyday users to understand."
    )
    return await generate_with_gemini(prompt, access_token=access_token)
