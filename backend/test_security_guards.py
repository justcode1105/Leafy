"""Tests for the request guards added to protect the paid upstream providers."""

import tempfile
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import garden_store
import main


@pytest.fixture(autouse=True)
def isolated_garden_db(monkeypatch):
    """Give every test its own garden database.

    The garden/profile routes are backed by a durable SQLite file rather than a
    process dict, so without this the per-user isolation tests would see rows
    left behind by earlier tests and the suite would depend on run order.
    """
    with tempfile.TemporaryDirectory() as directory:
        monkeypatch.setenv("GARDEN_DB_PATH", str(Path(directory) / "guards.db"))
        garden_store.reset_connection()
        yield
        garden_store.reset_connection()


@pytest.fixture(autouse=True)
def reset_guards():
    main._rate_limit_hits.clear()
    main._oauth_states.clear()
    main._google_subject_cache.clear()
    yield
    main._rate_limit_hits.clear()
    main._oauth_states.clear()
    main._google_subject_cache.clear()


@pytest.fixture(autouse=True)
def configured_admin_password(monkeypatch):
    """Pin a known admin password so the guards run against a configured server.

    `main` loads `backend/.env` at import time, so a developer checkout leaks
    `ADMIN_PASSWORD` into the environment and these tests pass locally while
    failing on CI, where the ignored `.env` does not exist. Setting the variable
    explicitly makes the module hermetic and keeps the rate-limit assertions
    meaningful: `/api/admin/auth` answers `503` until a password is configured,
    so without this the per-client assertions below would never see `401`.
    """
    monkeypatch.setenv("ADMIN_PASSWORD", "test-only-admin-password")


@pytest.fixture
def stub_subject(monkeypatch):
    """Resolve a deterministic Google subject per bearer token."""
    original = main._lookup_google_subject

    async def fake_lookup(token):
        return f"sub-for-{token}"

    monkeypatch.setattr(main, "_lookup_google_subject", fake_lookup)
    return fake_lookup


# ---- Rate limiting -------------------------------------------------


def test_admin_auth_is_rate_limited_to_prevent_password_brute_force():
    client = TestClient(main.app)
    statuses = [
        client.post("/api/admin/auth", json={"password": "wrong"}).status_code
        for _ in range(12)
    ]

    assert 429 in statuses, "unlimited admin password attempts must be throttled"
    # The limiter is keyed per client, so a different source address is
    # unaffected. Vary x-forwarded-for to simulate that.
    fresh = TestClient(main.app).post(
        "/api/admin/auth",
        json={"password": "wrong"},
        headers={"x-forwarded-for": "203.0.113.9"},
    )
    assert fresh.status_code == 401


def test_rate_limit_window_slides_forward():
    client = TestClient(main.app)
    forwarded = {"x-forwarded-for": "198.51.100.4"}
    for _ in range(6):
        client.post("/api/admin/auth", json={"password": "wrong"}, headers=forwarded)

    key = f"198.51.100.4:/api/admin/auth"
    main._rate_limit_hits[key][0] -= main.RATE_LIMIT_RULES["/api/admin/auth"][1] + 1

    after = client.post(
        "/api/admin/auth", json={"password": "wrong"}, headers=forwarded)
    assert after.status_code == 401


def test_oversized_upload_is_rejected_before_reaching_the_route():
    client = TestClient(main.app)
    payload = b"x" * (main.MAX_UPLOAD_BYTES + 1)

    response = client.post(
        "/api/identify",
        files={"file": ("huge.jpg", payload, "image/jpeg")},
    )

    assert response.status_code == 413
    assert "10 MB" in response.json()["detail"]


# ---- OAuth state ---------------------------------------------------


@pytest.mark.asyncio
async def test_oauth_state_is_single_use():
    await main.store_oauth_state("state-value")

    assert await main.consume_oauth_state("state-value") is True
    # A replayed callback must be rejected.
    assert await main.consume_oauth_state("state-value") is False


# ---- Per-user garden scoping ---------------------------------------


def test_gardens_are_not_shared_between_users(stub_subject):
    client = TestClient(main.app)
    alice = {"Authorization": "Bearer alice-token"}
    bob = {"Authorization": "Bearer bob-token"}

    client.post("/garden", json={"id": "alice-garden", "plants": []}, headers=alice)

    # Bob must not see Alice's garden.
    assert client.get("/garden", headers=bob).json() == []
    assert client.get("/garden", headers=alice).json() == [
        {"id": "alice-garden", "plants": []}
    ]
    assert client.get("/garden/alice-garden", headers=bob).status_code == 404


def test_garden_write_cannot_overwrite_another_users_garden(stub_subject):
    client = TestClient(main.app)
    alice = {"Authorization": "Bearer alice-token"}
    bob = {"Authorization": "Bearer bob-token"}

    client.post("/garden", json={"id": "shared-id", "plants": []}, headers=alice)

    response = client.put(
        "/garden/shared-id", json={"name": "hijacked"}, headers=bob)

    assert response.status_code == 404
    assert "name" not in client.get("/garden/shared-id", headers=alice).json()


def test_garden_access_requires_authentication():
    client = TestClient(main.app)

    assert client.get("/garden").status_code == 401
    assert client.get("/user/profile").status_code == 401


def test_garden_scope_survives_a_token_refresh(monkeypatch):
    """The same Google subject keeps its gardens when the access token changes."""
    async def stable_subject(_token):
        return "stable-subject"

    monkeypatch.setattr(main, "_lookup_google_subject", stable_subject)
    client = TestClient(main.app)

    client.post(
        "/garden", json={"id": "g1", "plants": []},
        headers={"Authorization": "Bearer token-1"})

    refreshed = client.get("/garden", headers={"Authorization": "Bearer token-2"})

    assert refreshed.json() == [{"id": "g1", "plants": []}]


def test_profiles_are_not_shared_between_users(stub_subject):
    client = TestClient(main.app)
    alice = {"Authorization": "Bearer alice-token"}
    bob = {"Authorization": "Bearer bob-token"}

    client.put("/user/profile", json={"name": "Alice"}, headers=alice)

    assert client.get("/user/profile", headers=bob).json()["profile"] == {}


def test_garden_count_is_capped_per_user(stub_subject):
    client = TestClient(main.app)
    headers = {"Authorization": "Bearer alice-token"}

    for index in range(main.MAX_GARDENS_PER_USER + 5):
        client.post(
            "/garden", json={"id": f"g{index}", "plants": []}, headers=headers)

    assert len(client.get("/garden", headers=headers).json()) == \
        main.MAX_GARDENS_PER_USER


# ---- CORS ---------------------------------------------------------


def test_unrelated_vercel_origin_is_not_allowed():
    client = TestClient(main.app)

    response = client.get(
        "/api/admin/config", headers={"Origin": "https://attacker.vercel.app"})

    assert "access-control-allow-origin" not in response.headers


def test_configured_frontend_origin_is_allowed():
    client = TestClient(main.app)

    response = client.get(
        "/api/admin/config", headers={"Origin": "https://leafyzw.vercel.app"})

    assert response.headers.get("access-control-allow-origin") == \
        "https://leafyzw.vercel.app"


# ---- Admin config language codes ----------------------------------


def test_admin_config_only_accepts_translated_languages():
    for language in ("en", "nd", "sh"):
        assert main.normalize_admin_config(
            {"defaultLanguage": language})["defaultLanguage"] == language

    # Languages with no translations must not be accepted.
    for language in ("zu", "xh", "sn", "fr", "es", "de"):
        assert main.normalize_admin_config(
            {"defaultLanguage": language})["defaultLanguage"] == "en"


def test_allowed_origins_rejects_malformed_entries():
    with pytest.raises(ValueError):
        main._parse_allowed_origins("not-a-url")


def test_allowed_origins_parses_a_comma_separated_list():
    parsed = main._parse_allowed_origins(
        "https://a.example.com, https://b.example.com/ ,")

    assert parsed == {"https://a.example.com", "https://b.example.com"}


@pytest.mark.asyncio
async def test_unknown_oauth_state_is_rejected():
    assert await main.consume_oauth_state("never-issued") is False


@pytest.mark.asyncio
async def test_expired_oauth_state_is_rejected():
    await main.store_oauth_state("stale-state")
    main._oauth_states["stale-state"] = time.time() - 1

    assert await main.consume_oauth_state("stale-state") is False


def test_google_callback_requires_a_valid_state():
    client = TestClient(main.app)

    response = client.get("/api/auth/google/callback", params={"code": "abc"})

    assert response.status_code == 400
    assert "invalid or has expired" in response.json()["detail"]