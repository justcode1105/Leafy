import os
import secrets
import hmac
import base64
import hashlib
import asyncio
import time
from collections import OrderedDict, defaultdict, deque
from urllib.parse import quote, urlencode, urlparse
from fastapi import Depends, FastAPI, UploadFile, File, HTTPException, Request, Header
from fastapi.responses import JSONResponse, HTMLResponse, RedirectResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import json
import random
import httpx
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from pydantic import BaseModel
from pathlib import Path

# Import the logic from your other service files
from gemini_service import fetch_herb_info, generate_with_gemini
from ml_service import predict_herb_from_image
from price_scraper import scrape_prices
from herb_catalog import (
    all_herbs,
    find_herb_async,
    search_herbs as search_catalog_herbs,
)

# Load environment variables from the .env file
load_dotenv(Path(__file__).with_name('.env'))

GOOGLE_SCOPES = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/generative-language.retriever"

app = FastAPI(title="Leafy API")
weather_cache = OrderedDict()
weather_cache_updated = {}
WEATHER_CACHE_TTL_SECONDS = 15 * 60
WEATHER_MAX_STALE_SECONDS = 6 * 60 * 60
WEATHER_CACHE_MAX_ENTRIES = 500
ADMIN_CONFIG_PATH = Path(__file__).with_name("admin_config.json")
admin_config_subscribers = set()
DEFAULT_ADMIN_CONFIG = {
    "appName": "Leafy",
    "appDescription": "Smart plant guidance for everyday growing.",
    "maintenanceMessage": "Some features may be temporarily unavailable while Leafy is being updated.",
    "maintenanceUntil": "",
    "defaultTheme": "light",
    "defaultLanguage": "en",
    "maintenanceMode": False,
    "slides": [],
    "avatars": [],
}
ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60

# Must stay in sync with the locales defined in frontend/src/i18n.js.
# Previously the API accepted zu/xh/sn/fr/es while the app only ships
# en/nd/sh, so an admin-selected language silently fell back to English.
SUPPORTED_LANGUAGES = {"en", "nd", "sh"}

# ---- Abuse protection -------------------------------------------------
# Identify/chat/price endpoints are paid upstream calls (Gemini, PlantNet,
# Roboflow) or outbound scrapes, so they need an explicit budget.
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # matches the Node service's multer cap

RATE_LIMIT_RULES = {
    # path -> (max requests, window seconds)
    "/api/admin/auth": (5, 300),
    "/api/auth/google": (20, 300),
    "/api/chat": (30, 300),
    "/api/trivia": (60, 300),
    "/api/identify": (30, 300),
    "/herbs/identify": (30, 300),
    "/api/herb-prices": (20, 300),
}
DEFAULT_RATE_LIMIT = (120, 60)
RATE_LIMIT_MAX_TRACKED_CLIENTS = 5000

_rate_limit_hits: Dict[str, deque] = defaultdict(deque)
_rate_limit_lock = asyncio.Lock()

# ---- OAuth state store ------------------------------------------------
# Short-lived and single-use. Bounded in size and lifetime so a burst of
# logins cannot grow this without limit.
OAUTH_STATE_TTL_SECONDS = 600
OAUTH_STATE_MAX_ENTRIES = 1000
_oauth_states: "OrderedDict[str, float]" = OrderedDict()


def _prune_oauth_states(now: float) -> None:
    while _oauth_states:
        oldest_key = next(iter(_oauth_states))
        if _oauth_states[oldest_key] > now and len(_oauth_states) <= OAUTH_STATE_MAX_ENTRIES:
            break
        _oauth_states.pop(oldest_key, None)


async def store_oauth_state(state: str) -> None:
    now = time.time()
    _oauth_states[state] = now + OAUTH_STATE_TTL_SECONDS
    _oauth_states.move_to_end(state)
    _prune_oauth_states(now)


async def consume_oauth_state(state: str) -> bool:
    """Validate and single-use a previously issued OAuth state value."""
    async with _rate_limit_lock:
        _prune_oauth_states(time.time())
        expires_at = _oauth_states.pop(state, None)
    return bool(expires_at) and expires_at > time.time()


def _client_identifier(request: Request) -> str:
    """Best-effort client key for rate limiting."""
    forwarded_for = request.headers.get("x-forwarded-for", "")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _prune_rate_limit_clients() -> None:
    overflow = len(_rate_limit_hits) - RATE_LIMIT_MAX_TRACKED_CLIENTS
    if overflow <= 0:
        return
    oldest = sorted(_rate_limit_hits.items(), key=lambda item: item[1][0] if item[1] else 0)
    for key, _ in oldest[:overflow]:
        _rate_limit_hits.pop(key, None)


async def enforce_rate_limit(request: Request) -> Optional[JSONResponse]:
    """Return a 429 response when the caller exceeds its budget."""
    path = request.url.path
    limit, window = DEFAULT_RATE_LIMIT
    for prefix, rule in RATE_LIMIT_RULES.items():
        if path == prefix or path.startswith(f"{prefix}/"):
            limit, window = rule
            break

    now = time.monotonic()
    key = f"{_client_identifier(request)}:{path}"

    async with _rate_limit_lock:
        hits = _rate_limit_hits[key]
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            retry_after = max(1, int(window - (now - hits[0])))
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please slow down and try again shortly."},
                headers={"Retry-After": str(retry_after)},
            )
        hits.append(now)
        _prune_rate_limit_clients()

    return None


async def enforce_upload_size(request: Request) -> Optional[JSONResponse]:
    """Reject oversized bodies before FastAPI buffers them."""
    declared = request.headers.get("content-length")
    if declared is None:
        return None
    try:
        size = int(declared)
    except (TypeError, ValueError):
        return None
    if size <= MAX_UPLOAD_BYTES:
        return None
    return JSONResponse(
        status_code=413,
        content={"detail": "Image must be smaller than 10 MB"},
    )


def get_configured_admin_password() -> str:
    password = os.getenv("ADMIN_PASSWORD", "")
    if not password.strip():
        raise HTTPException(
            status_code=503, detail="Admin password is not configured on the server.")
    return password


def create_admin_session_token(password: str) -> str:
    expires_at = int(datetime.now(timezone.utc).timestamp()) + \
        ADMIN_SESSION_TTL_SECONDS
    payload = f"{expires_at}.{secrets.token_urlsafe(24)}".encode("utf-8")
    signature = hmac.new(password.encode("utf-8"),
                         payload, hashlib.sha256).digest()
    encoded_payload = base64.urlsafe_b64encode(
        payload).rstrip(b"=").decode("ascii")
    encoded_signature = base64.urlsafe_b64encode(
        signature).rstrip(b"=").decode("ascii")
    return f"{encoded_payload}.{encoded_signature}"


def is_valid_admin_session_token(token: str, password: str) -> bool:
    try:
        encoded_payload, encoded_signature = token.split(".", 1)
        payload = base64.urlsafe_b64decode(
            encoded_payload + "=" * (-len(encoded_payload) % 4))
        supplied_signature = base64.urlsafe_b64decode(
            encoded_signature + "=" * (-len(encoded_signature) % 4))
        expected_signature = hmac.new(password.encode(
            "utf-8"), payload, hashlib.sha256).digest()
        expires_at = int(payload.split(b".", 1)[0])
        return hmac.compare_digest(supplied_signature, expected_signature) and expires_at > int(datetime.now(timezone.utc).timestamp())
    except (ValueError, TypeError):
        return False


def normalize_admin_config(config: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    safe_config = config if isinstance(config, dict) else {}
    return {
        "appName": str(safe_config.get("appName") or DEFAULT_ADMIN_CONFIG["appName"]),
        "appDescription": str(safe_config.get("appDescription") or DEFAULT_ADMIN_CONFIG["appDescription"]),
        "maintenanceMessage": str(safe_config.get("maintenanceMessage") or DEFAULT_ADMIN_CONFIG["maintenanceMessage"]),
        "maintenanceUntil": safe_config.get("maintenanceUntil") if isinstance(safe_config.get("maintenanceUntil"), str) else "",
        "defaultTheme": "dark" if safe_config.get("defaultTheme") == "dark" else "light",
        "defaultLanguage": safe_config.get("defaultLanguage") if safe_config.get("defaultLanguage") in SUPPORTED_LANGUAGES else "en",
        "maintenanceMode": bool(safe_config.get("maintenanceMode")),
        "slides": safe_config.get("slides") if isinstance(safe_config.get("slides"), list) else [],
        "avatars": safe_config.get("avatars") if isinstance(safe_config.get("avatars"), list) else [],
    }


def read_admin_config() -> Dict[str, Any]:
    try:
        if ADMIN_CONFIG_PATH.exists():
            return normalize_admin_config(json.loads(ADMIN_CONFIG_PATH.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError) as error:
        print(f"Could not read global admin config: {error}")
    return normalize_admin_config(DEFAULT_ADMIN_CONFIG)


def write_admin_config(config: Dict[str, Any]) -> Dict[str, Any]:
    normalized = normalize_admin_config(config)
    temporary_path = ADMIN_CONFIG_PATH.with_suffix(".tmp")
    temporary_path.write_text(json.dumps(
        normalized, indent=2), encoding="utf-8")
    temporary_path.replace(ADMIN_CONFIG_PATH)
    return normalized


def broadcast_admin_config(config: Dict[str, Any]) -> None:
    for subscriber in list(admin_config_subscribers):
        subscriber.put_nowait(config)


def get_google_oauth_config() -> Dict[str, str]:
    load_dotenv(Path(__file__).with_name('.env'))
    frontend_origin = os.getenv("FRONTEND_URL", "http://localhost:5174")
    return {
        "client_id": os.getenv("GOOGLE_CLIENT_ID", ""),
        "client_secret": os.getenv("GOOGLE_CLIENT_SECRET", ""),
        "redirect_uri": os.getenv(
            "GOOGLE_REDIRECT_URI",
            "https://leafy-4.onrender.com/api/auth/google/callback",
        ),
        "frontend_origin": frontend_origin,
    }


async def exchange_google_code_for_tokens(code: str, redirect_uri: str) -> Dict[str, Any]:
    config = get_google_oauth_config()
    google_client_id = config["client_id"]
    google_client_secret = config["client_secret"]

    if not google_client_id or not google_client_secret:
        raise HTTPException(
            status_code=500,
            detail="Google OAuth is not configured on the backend. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
        )

    async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=10.0)) as client:
        response = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": google_client_id,
                "client_secret": google_client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    if response.status_code >= 400:
        raise HTTPException(
            status_code=response.status_code, detail=response.text)

    payload = response.json()
    access_token = payload.get("access_token")
    refresh_token = payload.get("refresh_token")
    if not access_token:
        raise HTTPException(
            status_code=400, detail="Google token exchange did not return an access token.")

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "expires_in": payload.get("expires_in", 3600),
        "token_type": payload.get("token_type", "Bearer"),
        "scope": payload.get("scope", GOOGLE_SCOPES),
    }


async def get_google_user_profile(access_token: str) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=8.0)) as client:
        response = await client.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )

    if response.status_code >= 400:
        raise HTTPException(
            status_code=response.status_code, detail=response.text)

    payload = response.json()
    return {
        "email": payload.get("email"),
        "name": payload.get("name") or payload.get("given_name") or "Leafy Explorer",
        "picture": payload.get("picture") or "",
        "sub": payload.get("sub") or "",
    }


@app.get("/api/auth/google/login")
async def google_login():
    config = get_google_oauth_config()
    if not config["client_id"]:
        raise HTTPException(
            status_code=500,
            detail="GOOGLE_CLIENT_ID is not configured. Add it to your backend .env file.",
        )

    state = secrets.token_urlsafe(32)
    await store_oauth_state(state)
    params = urlencode({
        "client_id": config["client_id"],
        "redirect_uri": config["redirect_uri"],
        "response_type": "code",
        "scope": GOOGLE_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
    })
    return {"authUrl": f"https://accounts.google.com/o/oauth2/v2/auth?{params}"}


@app.get("/api/auth/google/callback")
async def google_callback(request: Request, code: Optional[str] = None, error: Optional[str] = None, state: Optional[str] = None):
    if error:
        raise HTTPException(
            status_code=400, detail=f"Google login failed: {error}")
    if not code:
        raise HTTPException(
            status_code=400, detail="Missing Google authorization code.")
    # OAuth state is single-use; rejecting an unknown/expired value blocks
    # login-CSRF, where an attacker starts a login they control and splices
    # the resulting code into a victim's browser.
    if not state or not await consume_oauth_state(state):
        raise HTTPException(
            status_code=400,
            detail="This Google sign-in link is invalid or has expired. Start the sign-in again.")

    config = get_google_oauth_config()
    tokens = await exchange_google_code_for_tokens(code, config["redirect_uri"])
    profile = await get_google_user_profile(tokens["access_token"])

    frontend_origin = get_google_oauth_config()["frontend_origin"]
    # The payload is embedded in a <script> block, so `</script>` inside any
    # value (e.g. a display name) would otherwise terminate the tag early.
    payload_json = json.dumps({
        "user": profile,
        "accessToken": tokens["access_token"],
        "refreshToken": tokens.get("refresh_token"),
        "expiresIn": tokens.get("expires_in", 3600),
        "tokenType": tokens.get("token_type", "Bearer")
    }).replace("</", "<\\/")
    origin_json = json.dumps(frontend_origin).replace("</", "<\\/")
    html = f"""
    <!doctype html>
    <html>
      <body>
        <script>
          const payload = {payload_json};
          const targetOrigin = {origin_json};
          if (window.opener) {{
            window.opener.postMessage({{ type: 'google-auth-success', payload }}, targetOrigin);
          }}
          window.close();
        </script>
      </body>
    </html>
    """
    return HTMLResponse(content=html)


@app.post("/api/auth/google/exchange")
async def google_exchange(payload: dict):
    code = (payload or {}).get("code")
    config = get_google_oauth_config()
    redirect_uri = (payload or {}).get("redirectUri") or config["redirect_uri"]
    if not code:
        raise HTTPException(
            status_code=400, detail="Authorization code is required.")

    tokens = await exchange_google_code_for_tokens(code, redirect_uri)
    profile = await get_google_user_profile(tokens["access_token"])
    return {
        "user": profile,
        "accessToken": tokens["access_token"],
        "refreshToken": tokens.get("refresh_token"),
        "expiresIn": tokens.get("expires_in", 3600),
        "tokenType": tokens.get("token_type", "Bearer"),
    }


@app.post("/api/auth/google/refresh")
async def google_refresh(payload: dict):
    refresh_token = (payload or {}).get("refreshToken")
    if not refresh_token:
        raise HTTPException(
            status_code=400, detail="Refresh token is required.")

    config = get_google_oauth_config()
    if not config["client_id"] or not config["client_secret"]:
        raise HTTPException(
            status_code=500, detail="Google OAuth is not configured on the backend.")

    async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=10.0)) as client:
        response = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    if response.status_code >= 400:
        raise HTTPException(
            status_code=response.status_code, detail=response.text)

    data = response.json()
    access_token = data.get("access_token")
    if not access_token:
        raise HTTPException(
            status_code=400, detail="Google refresh did not return a new access token.")

    return {
        "accessToken": access_token,
        "refreshToken": data.get("refresh_token") or refresh_token,
        "expiresIn": data.get("expires_in", 3600),
        "tokenType": data.get("token_type", "Bearer"),
    }


# ==================== DATA MODELS ====================


class Plant(BaseModel):
    id: str
    name: str
    variety: Optional[str] = None
    planting_date: str
    expected_harvest: Optional[str] = None
    status: str = "growing"
    notes: Optional[str] = None
    image_url: Optional[str] = None


class Garden(BaseModel):
    id: str
    name: str
    plotType: str = "ground"
    rows: int = 3
    cols: int = 3
    plants: List[Dict[str, Any]] = []


class GardenState(BaseModel):
    activeGardenIndex: int = 0
    gardens: List[Garden]


class ChatRequest(BaseModel):
    message: str
    language: str = "en"
    userName: Optional[str] = None


# ==================== IN-MEMORY STORAGE ====================
# This will reset on server restart - for production, use a database
GARDENS_BY_USER: Dict[str, List[dict]] = {}
USER_PROFILE_BY_USER: Dict[str, dict] = {}
MAX_GARDENS_PER_USER = 25
MAX_PLANTS_PER_GARDEN = 500

_google_subject_cache: "OrderedDict[str, tuple[str, float]]" = OrderedDict()
GOOGLE_SUBJECT_CACHE_TTL_SECONDS = 3600
GOOGLE_SUBJECT_CACHE_MAX_ENTRIES = 2000


async def _lookup_google_subject(token: str) -> str:
    """Return the stable Google `sub` for an access token, or ''."""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {token}"},
            )
        if response.status_code != 200:
            return ""
        subject = response.json().get("sub")
        return str(subject) if subject else ""
    except (httpx.HTTPError, ValueError):
        return ""


async def resolve_user_key(authorization: Optional[str] = Header(None)) -> str:
    """Identify the caller so gardens and profiles are never shared globally.

    An earlier version stored every garden in one module-level list with no
    auth, so any client could read or overwrite any other user's garden.

    The key is the Google `sub` when it can be resolved, so a user's gardens
    survive an access-token refresh. Otherwise it falls back to a salted
    digest of the token itself, which is still stable for that token and
    stores no recoverable credential.
    """
    token = (authorization or "").strip()
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Sign in to sync your garden across devices.")

    now = time.monotonic()
    cached = _google_subject_cache.get(token)
    subject = ""
    if cached and cached[1] > now:
        _google_subject_cache.move_to_end(token)
        subject = cached[0]
    else:
        subject = await _lookup_google_subject(token)
        if subject:
            _google_subject_cache[token] = (
                subject, now + GOOGLE_SUBJECT_CACHE_TTL_SECONDS)
            _google_subject_cache.move_to_end(token)
            while len(_google_subject_cache) > GOOGLE_SUBJECT_CACHE_MAX_ENTRIES:
                _google_subject_cache.popitem(last=False)

    if subject:
        return f"user:{subject}"
    return f"token:{hashlib.sha256(token.encode('utf-8')).hexdigest()}"

# ==================== CORS CONFIGURATION ====================

# Strict allowlist. An earlier `*.vercel.app` regex (combined with
# allow_credentials) let ANY Vercel deployment -- including unrelated forks
# and preview builds -- make credentialed cross-origin calls to this API.
# Add non-default frontends explicitly via ALLOWED_ORIGINS instead.
frontend_origins = {
    os.getenv("FRONTEND_URL", "http://localhost:5174").rstrip("/"),
    "https://leafyzw.vercel.app",
    "http://localhost:3000",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
    "http://localhost:4173",
}

def _parse_allowed_origins(raw: str) -> set:
    """Parse a comma-separated ALLOWED_ORIGINS value into an origin set.

    Each entry must be an absolute http(s) origin so a typo cannot silently
    widen (or break) the CORS policy at runtime.
    """
    origins = set()
    for entry in raw.split(","):
        origin = entry.strip().rstrip("/")
        if not origin:
            continue
        parsed = urlparse(origin)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError(
                f"ALLOWED_ORIGINS must list absolute http(s) origins; got {origin!r}")
        origins.add(origin)
    return origins


frontend_origins |= _parse_allowed_origins(os.getenv("ALLOWED_ORIGINS", ""))


app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(frontend_origins),
    allow_origin_regex=None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)


@app.middleware("http")
async def guard_expensive_endpoints(request: Request, call_next):
    """Rate-limit requests and reject oversized uploads before they reach a
    route handler, so a client cannot exhaust the paid upstream providers."""
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        upload_rejection = await enforce_upload_size(request)
        if upload_rejection is not None:
            return upload_rejection

    rate_rejection = await enforce_rate_limit(request)
    if rate_rejection is not None:
        return rate_rejection

    return await call_next(request)


@app.get("/api/admin/config")
async def get_global_admin_config():
    return read_admin_config()


@app.post("/api/admin/auth")
async def authenticate_admin(payload: Dict[str, Any]):
    expected_password = get_configured_admin_password()
    supplied_password = payload.get("password")
    if not isinstance(supplied_password, str) or not hmac.compare_digest(supplied_password, expected_password):
        raise HTTPException(status_code=401, detail="Invalid admin password.")
    return {"token": create_admin_session_token(expected_password)}


@app.get("/api/admin/config/stream")
async def stream_global_admin_config():
    subscriber = asyncio.Queue()
    admin_config_subscribers.add(subscriber)

    async def event_generator():
        try:
            yield f"data: {json.dumps(read_admin_config())}\n\n"
            while True:
                config = await subscriber.get()
                yield f"data: {json.dumps(config)}\n\n"
        except asyncio.CancelledError:
            raise
        finally:
            admin_config_subscribers.discard(subscriber)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.put("/api/admin/config")
async def update_global_admin_config(payload: Dict[str, Any], x_admin_token: Optional[str] = Header(default=None)):
    expected_password = get_configured_admin_password()
    if not x_admin_token or not is_valid_admin_session_token(x_admin_token, expected_password):
        raise HTTPException(
            status_code=401, detail="Admin session is invalid or expired.")

    try:
        updated_config = write_admin_config(payload)
        broadcast_admin_config(updated_config)
        return updated_config
    except OSError as error:
        print(f"Could not write global admin config: {error}")
        raise HTTPException(
            status_code=500, detail="Could not save global admin configuration.") from error

# ==================== WEATHER ENDPOINT ====================


@app.get("/api/weather")
async def get_weather(latitude: float = -17.8252, longitude: float = 31.0335):
    """Get global weather, falling back to MET Norway if Open-Meteo is unavailable."""
    cache_key = f"{latitude:.3f}:{longitude:.3f}"
    now = datetime.now(timezone.utc).timestamp()
    cached_weather = weather_cache.get(cache_key)
    cache_age = now - weather_cache_updated.get(cache_key, 0)
    if cached_weather and cache_age < WEATHER_CACHE_TTL_SECONDS:
        weather_cache.move_to_end(cache_key)
        return {**cached_weather, "cached": True}

    def cache_result(weather_data: Dict[str, Any]) -> Dict[str, Any]:
        weather_data["cached"] = False
        weather_data["fetched_at"] = datetime.now(timezone.utc).isoformat()
        # Evict least-recently-used entries so the cache cannot grow without
        # bound when many distinct coordinates are requested.
        weather_cache[cache_key] = weather_data
        weather_cache.move_to_end(cache_key)
        while len(weather_cache) > WEATHER_CACHE_MAX_ENTRIES:
            evicted_key, _ = weather_cache.popitem(last=False)
            weather_cache_updated.pop(evicted_key, None)
        weather_cache_updated[cache_key] = datetime.now(
            timezone.utc).timestamp()
        return weather_data

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "timezone": "auto",
        "forecast_days": 3,
    }
    timeout = httpx.Timeout(10.0, connect=5.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        try:
            response = await client.get(
                "https://api.open-meteo.com/v1/forecast", params=params)
            response.raise_for_status()
            weather_data = response.json()
            if not weather_data.get("current") or not weather_data.get("daily"):
                raise ValueError(
                    "Open-Meteo response did not include current and daily weather")
            weather_data["source"] = "Open-Meteo"
            return cache_result(weather_data)
        except (httpx.HTTPError, ValueError, AttributeError) as error:
            print(f"Open-Meteo request failed: {error}")

        try:
            response = await client.get(
                "https://api.met.no/weatherapi/locationforecast/2.0/compact",
                params={"lat": latitude, "lon": longitude},
                headers={
                    "User-Agent": "LeafyGardenApp/1.0 (https://leafyzw.vercel.app)"},
            )
            response.raise_for_status()
            weather_data = _normalize_metno_weather(response.json())
            return cache_result(weather_data)
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
            print(f"MET Norway request failed: {error}")

    if cached_weather and cache_age < WEATHER_MAX_STALE_SECONDS:
        return {**cached_weather, "cached": True}
    return {"available": False, "message": "Live weather is temporarily unavailable"}


def _metno_weather_code(symbol: str) -> int:
    normalized = symbol.lower().replace("_", "")
    for marker, code in (
        ("thunder", 95), ("heavysnow", 75), ("snow", 73),
        ("sleet", 66), ("heavyrainshowers", 82), ("rainshowers", 81),
        ("lightrainshowers", 80), ("heavyrain", 65), ("rain", 63),
        ("fog", 45), ("partlycloudy", 2), ("cloudy", 3),
        ("fair", 1), ("clearsky", 0),
    ):
        if marker in normalized:
            return code
    return 3


def _normalize_metno_weather(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Adapt MET Norway's global forecast into the Open-Meteo shape the PWA uses."""
    timeseries = payload["properties"]["timeseries"]
    if not timeseries:
        raise ValueError("MET Norway returned an empty forecast")

    def interval_data(entry: Dict[str, Any]) -> Dict[str, Any]:
        data = entry.get("data", {})
        return data.get("next_1_hours") or data.get("next_6_hours") or data.get("next_12_hours") or {}

    current_entry = timeseries[0]
    instant = current_entry["data"]["instant"]["details"]
    current_summary = interval_data(current_entry).get("summary", {})
    current_details = interval_data(current_entry).get("details", {})

    days: Dict[str, list[Dict[str, Any]]] = {}
    for entry in timeseries:
        day = entry["time"][:10]
        days.setdefault(day, []).append(entry)
    daily_entries = list(days.items())[:3]
    daily_codes: list[int] = []
    daily_highs: list[float | None] = []
    daily_lows: list[float | None] = []
    for _, entries in daily_entries:
        temperatures = [
            item["data"]["instant"]["details"].get("air_temperature")
            for item in entries
        ]
        temperatures = [value for value in temperatures if value is not None]
        daily_highs.append(max(temperatures) if temperatures else None)
        daily_lows.append(min(temperatures) if temperatures else None)
        first_summary = interval_data(entries[0]).get("summary", {})
        daily_codes.append(_metno_weather_code(
            first_summary.get("symbol_code", "")))

    symbol = current_summary.get("symbol_code", "")
    return {
        "latitude": payload["geometry"]["coordinates"][1],
        "longitude": payload["geometry"]["coordinates"][0],
        "timezone": "UTC",
        "source": "MET Norway",
        "current": {
            "temperature_2m": instant["air_temperature"],
            "relative_humidity_2m": instant.get("relative_humidity", 0),
            "precipitation": current_details.get("precipitation_amount", 0),
            "weather_code": _metno_weather_code(symbol),
            "wind_speed_10m": round(instant.get("wind_speed", 0) * 3.6, 1),
            "is_day": 0 if "night" in symbol else 1,
        },
        "daily": {
            "weather_code": daily_codes,
            "temperature_2m_max": daily_highs,
            "temperature_2m_min": daily_lows,
            "precipitation_probability_max": [None] * len(daily_entries),
        },
    }


@app.post("/api/chat")
async def chat_with_ai(payload: ChatRequest, request: Request):
    """Generate a practical gardening and herb-care answer using the authenticated user's Google token when available."""
    user_message = (payload.message or "").strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message is required.")

    normalized_language = str(payload.language or "en").lower()
    if normalized_language == "nd":
        language_name = "Ndebele"
    elif normalized_language == "sh":
        language_name = "Shona"
    else:
        language_name = "English"

    user_name = payload.userName or "friend"
    auth_header = request.headers.get(
        "authorization") or request.headers.get("Authorization") or ""
    access_token = None
    if auth_header.lower().startswith("bearer "):
        access_token = auth_header.split(" ", 1)[1].strip()

    prompt = (
        "You are Leafy AI, a helpful gardening and medicinal herb assistant for Southern Africa, especially for Zimbabwe. "
        f"Respond to the user in {language_name}. "
        "Give practical, local advice focused on artificial fertilisers and organic manure commonly used in Zimbabwe. "
        "Reference useful local options such as NPK, ammonium nitrate, urea, CAN, D compound, compost, cattle manure, poultry litter, goat manure, kraal manure, and well-rotted farmyard manure. "
        "Explain when to use each, how much to apply, how to apply without burning plants, how to combine organic and inorganic inputs, and how to match the feed to soil, crop stage, and weather conditions. "
        "Keep the answer friendly, practical, and concise. "
        "Use everyday language, mention local plant-care tips where helpful, and avoid saying you are an AI. "
        "Focus on herb care, growing, use, plant health, soil improvement, and manure/fertiliser recommendations relevant to Zimbabwean gardens and small farms. "
        f"The user's name is {user_name}. "
        f"User question: {user_message}"
    )

    try:
        reply = await generate_with_gemini(prompt, access_token=access_token)
        return {"success": True, "reply": reply}
    except HTTPException:
        raise
    except Exception as exc:
        print(f"Garden assistant request failed: {exc}")
        raise HTTPException(
            status_code=503,
            detail="The garden assistant is temporarily unavailable. Please try again.",
        ) from exc

# ==================== HERB ENDPOINTS ====================


@app.get("/api/herbs/search")
async def search_herbs(q: str = "", limit: int = 8):
    """Search the bundled gardening profiles and global plant taxonomy."""
    return {"success": True, "data": await search_catalog_herbs(q, limit)}


@app.get("/api/herbs/{scientific_name:path}")
async def get_herb_details(scientific_name: str):
    herb = await find_herb_async(scientific_name)
    if not herb:
        raise HTTPException(status_code=404, detail="Herb not found")
    return {"success": True, "data": herb}


@app.get("/api/herb-prices")
async def get_herb_prices(query: str = ""):
    """Scrape configured Zimbabwean retailer pages for a herb's live price."""
    return await scrape_prices(query)

# ==================== GARDEN ENDPOINTS ====================


@app.get("/garden")
async def get_gardens(user_key: str = Depends(resolve_user_key)):
    """Return the gardens belonging to the authenticated caller."""
    return GARDENS_BY_USER.get(user_key, [])


@app.post("/garden")
async def save_gardens(garden_data: dict, user_key: str = Depends(resolve_user_key)):
    """Create or replace gardens from either a garden or garden state payload."""
    gardens = garden_data.get("gardens") if isinstance(
        garden_data, dict) else None
    if gardens is None:
        gardens = [garden_data]

    valid_gardens = [garden for garden in gardens if isinstance(
        garden, dict) and garden.get("id")]
    if not valid_gardens:
        return GARDENS_BY_USER.get(user_key, [])

    owned = GARDENS_BY_USER.setdefault(user_key, [])
    for garden in valid_gardens:
        existing_index = next((i for i, item in enumerate(
            owned) if item["id"] == garden["id"]), None)
        if existing_index is None:
            if len(owned) >= MAX_GARDENS_PER_USER:
                raise HTTPException(
                    status_code=400,
                    detail=f"You can keep at most {MAX_GARDENS_PER_USER} gardens.")
            owned.append(garden)
        else:
            owned[existing_index] = {**owned[existing_index], **garden}

    return owned


@app.get("/garden/{garden_id}")
async def get_garden(garden_id: str, user_key: str = Depends(resolve_user_key)):
    owned = GARDENS_BY_USER.get(user_key, [])
    garden = next((item for item in owned if item["id"] == garden_id), None)
    if garden is None:
        raise HTTPException(status_code=404, detail="Garden not found")
    return garden


@app.put("/garden/{garden_id}")
async def update_garden(garden_id: str, garden_data: dict, user_key: str = Depends(resolve_user_key)):
    """Update an entire garden"""
    owned = GARDENS_BY_USER.get(user_key, [])

    garden_index = next((i for i, g in enumerate(
        owned) if g["id"] == garden_id), None)
    if garden_index is None:
        raise HTTPException(status_code=404, detail="Garden not found")

    owned[garden_index] = {
        **owned[garden_index],
        **garden_data,
        "id": garden_id  # Preserve the ID
    }

    return {"message": "Garden updated successfully", "garden": owned[garden_index]}


@app.post("/garden/{garden_id}/plants")
async def add_plant(garden_id: str, plant_data: dict, user_key: str = Depends(resolve_user_key)):
    """Add a plant to a garden"""
    owned = GARDENS_BY_USER.get(user_key, [])
    garden = next((g for g in owned if g["id"] == garden_id), None)
    if not garden:
        raise HTTPException(status_code=404, detail="Garden not found")

    # Ensure plant has an ID
    if "id" not in plant_data or not plant_data["id"]:
        plant_data["id"] = f"plant-{len(garden['plants']) + 1}-{int(datetime.now().timestamp())}"

    plants = garden.setdefault("plants", [])
    if len(plants) >= MAX_PLANTS_PER_GARDEN:
        raise HTTPException(
            status_code=400,
            detail=f"A garden can hold at most {MAX_PLANTS_PER_GARDEN} plants.")

    plants.append(plant_data)
    return {"message": "Plant added successfully", "plant": plant_data}


@app.get("/user/profile")
async def get_profile(user_key: str = Depends(resolve_user_key)):
    return {"success": True, "profile": USER_PROFILE_BY_USER.get(user_key, {})}


@app.put("/user/profile")
async def update_profile(profile_data: dict, user_key: str = Depends(resolve_user_key)):
    profile = USER_PROFILE_BY_USER.setdefault(user_key, {})
    profile.update(profile_data)
    return {"success": True, "profile": profile}

# ==================== GROWING CONDITIONS ENDPOINTS ====================


@app.get("/growing-conditions/herb/{herb_id}")
async def get_growing_conditions(herb_id: int):
    """Return general growing conditions when no plant catalog is configured."""
    return {
        "herb_id": herb_id,
        "soil_type": "Well-drained soil",
        "ph_min": 6.0,
        "ph_max": 7.5,
        "temperature_min": 15,
        "temperature_max": 30,
        "watering_frequency": "Moderate"
    }

# ==================== TRIVIA ENDPOINT ====================


@app.get("/api/trivia")
async def get_trivia_question(request: Request):
    categories = [
        "an indigenous Zimbabwean medicinal tree used for bark remedies",
        "a common wild herb brewed for herbal teas in Southern Africa",
        "a traditional fruit-bearing savanna plant native to Zimbabwe",
        "a wild succulent or leafy vegetable foraged during the rainy season",
        "a traditional plant used for steam inhalation or cold relief"
    ]

    random_category = random.choice(categories)
    seed_val = random.randint(1, 1000000)
    auth_header = request.headers.get(
        "authorization") or request.headers.get("Authorization") or ""
    access_token = None
    if auth_header.lower().startswith("bearer "):
        access_token = auth_header.split(" ", 1)[1].strip()

    prompt = (
        f"Task ID {seed_val}: Choose a random and unique Southern African or Zimbabwean plant belonging to this category: '{random_category}'. "
        "Generate a simple, beginner-friendly multiple-choice trivia question about it. "
        "Return ONLY a valid JSON object using this exact structure, with no markdown code blocks: "
        '{"question": "...", "options": ["A", "B", "C", "D"], "answer": "The correct option string"}'
    )

    try:
        raw_text = await generate_with_gemini(prompt, access_token=access_token)
        cleaned_text = raw_text.strip()

        if "```json" in cleaned_text:
            cleaned_text = cleaned_text.split(
                "```json")[1].split("```")[0].strip()
        elif "```" in cleaned_text:
            cleaned_text = cleaned_text.split("```")[1].split("```")[0].strip()

        if not cleaned_text:
            raise ValueError("Empty AI response")

        trivia_data = json.loads(cleaned_text)
        if not isinstance(trivia_data, dict):
            raise ValueError("AI response was not a JSON object")
        return {"success": True, "data": trivia_data}

    except Exception as e:
        print(f"Trivia fallback: {str(e)}")
        fallback_question = {
            "question": "Which of these is a widely used medicinal herb in Southern Africa?",
            "options": ["Aloe vera", "Blue gum", "Cactus", "Pine tree"],
            "answer": "Aloe vera",
        }
        return {"success": True, "data": fallback_question}

# ==================== IDENTIFICATION ENDPOINT ====================


@app.post("/api/identify")
async def identify_herb(request: Request, file: UploadFile = File(...), language: str = "en"):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400, detail="Invalid file type. Must be an image.")

    target_language = str(language or "en").lower()
    auth_header = request.headers.get(
        "authorization") or request.headers.get("Authorization") or ""
    access_token = None
    if auth_header.lower().startswith("bearer "):
        access_token = auth_header.split(" ", 1)[1].strip()

    try:
        image_data = await file.read()
        prediction = await predict_herb_from_image(image_data, file.filename, access_token=access_token)
        if isinstance(prediction, dict):
            herb_name = prediction["name"]
            confidence = prediction.get("confidence")
        else:
            herb_name = prediction
            confidence = None

        try:
            benefits_info = await fetch_herb_info(herb_name, target_language, access_token=access_token)
        except Exception as ai_error:
            if "429" in str(ai_error) or "ResourceExhausted" in str(ai_error):
                if target_language == "nd":
                    benefits_info = f"Kutholwe njenge-{herb_name}. (Kugcinekelwe: ulwazi olunzulu lwe-AI luyaphumula ngenxa yemikhawulo yesikhathi esikhulu)."
                elif target_language == "sh":
                    benefits_info = f"Zivikanwe se{herb_name}. (Cherechedzo: Ruzivo rwakadzama rwe-AI rwuri kupumira nekuda kwehuwandu hwemazuva)."
                else:
                    benefits_info = f"Identified as {herb_name}. (Note: Detailed AI descriptions are temporarily resting due to high daily usage limits)."
            else:
                if target_language == "nd":
                    benefits_info = f"Kutholwe njenge-{herb_name}. Ulwazi olunzulu alutholakali okwamanje."
                elif target_language == "sh":
                    benefits_info = f"Zivikanwe se{herb_name}. Ruzivo rwakadzama haruzowanikwi parizvino."
                else:
                    benefits_info = f"Identified as {herb_name}. Detailed information is temporarily unavailable."

        return {
            "success": True,
            "data": {
                "herb": herb_name,
                "info": benefits_info,
                "image_url": f"https://commons.wikimedia.org/wiki/Special:FilePath/{quote(herb_name)}.jpg?width=800",
                "scientific_name": None,
                "confidence": confidence,
            }
        }

    except Exception as e:
        error_str = str(e) or f"{type(e).__name__}: detection failed"
        if "429" in error_str or "ResourceExhausted" in error_str:
            raise HTTPException(
                status_code=429,
                detail="Our plant AI is resting right now due to high community traffic. Please try again in a little bit!"
            )
        if "PlantNet" in error_str or "Plant identification service" in error_str or isinstance(e, (httpx.TimeoutException, httpx.RequestError)):
            return JSONResponse(
                status_code=200,
                content={"success": False, "detail": error_str},
            )
        return JSONResponse(
            status_code=200,
            content={
                "success": False,
                "detail": "Plant identification is temporarily unavailable. Please try again later.",
            },
        )

# ==================== ROOT AND HEALTH ENDPOINTS ====================


@app.get("/")
async def root():
    return {
        "message": "Leafy Herb API",
        "status": "running",
        "version": "1.0.0",
        "endpoints": {
            "herbs": "/api/herbs/search",
            "identify": "/api/identify",
            "weather": "/api/weather",
            "trivia": "/api/trivia",
            "garden": "/garden"
        }
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.now().isoformat()}

# ==================== HERB DATABASE COMPATIBILITY ====================
# These endpoints maintain compatibility with the frontend expectations


@app.get("/herbs")
async def get_all_herbs():
    """Return the deployable starter herb catalog."""
    return all_herbs()


@app.get("/herbs/search")
async def search_herbs_by_name(q: str = ""):
    results = await search_catalog_herbs(q)
    return {"results": results, "count": len(results)}


@app.get("/herbs/{herb_id}")
async def get_herb_by_id(herb_id: str):
    herb = await find_herb_async(herb_id)
    if not herb:
        raise HTTPException(status_code=404, detail="Herb not found")
    return herb


@app.post("/herbs/identify")
async def identify_herb_endpoint(file: UploadFile = File(...)):
    """Identify herb from image - wrapper for /api/identify"""
    return await identify_herb(file)


@app.get("/herbs/{herb_id}/details")
async def get_herb_details_by_id(herb_id: str):
    herb = await find_herb_async(herb_id)
    if not herb:
        raise HTTPException(status_code=404, detail="Herb not found")
    return {
        **herb,
        "growing_conditions": {
            "sunlight": herb["sunlight"],
            "watering": herb["watering"],
            "soil": herb["soil"],
        },
    }

# ==================== STARTUP ====================

if __name__ == "__main__":
    import uvicorn
    import socket

    def get_local_ip():
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except Exception:
            return "127.0.0.1"

    local_ip = get_local_ip()
    print("=" * 60)
    print("Leafy Herb API Server")
    print("=" * 60)
    print(f"Local:     http://localhost:8000")
    print(f"Network:   http://{local_ip}:8000")
    print(f"Access from phone using Network URL")
    print(f"API Docs:  http://localhost:8000/docs")
    print("=" * 60)

    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        log_level="info"
    )
