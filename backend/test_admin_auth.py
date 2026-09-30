import main
from fastapi.testclient import TestClient


def test_admin_login_uses_server_environment_password(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "test-only-admin-password")
    client = TestClient(main.app)

    accepted = client.post(
        "/api/admin/auth", json={"password": "test-only-admin-password"})
    rejected = client.post(
        "/api/admin/auth", json={"password": "wrong-password"})

    assert accepted.status_code == 200
    token = accepted.json()["token"]
    assert main.is_valid_admin_session_token(token, "test-only-admin-password")
    assert rejected.status_code == 401


def test_admin_login_fails_closed_when_environment_password_is_missing(monkeypatch):
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    client = TestClient(main.app)

    response = client.post("/api/admin/auth", json={"password": "anything"})

    assert response.status_code == 503


def test_global_config_update_requires_a_valid_admin_session(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "test-only-admin-password")
    monkeypatch.setattr(main, "write_admin_config",
                        lambda payload: {"saved": True})
    monkeypatch.setattr(main, "broadcast_admin_config", lambda config: None)
    client = TestClient(main.app)
    token = client.post(
        "/api/admin/auth", json={"password": "test-only-admin-password"}
    ).json()["token"]

    unauthorized = client.put("/api/admin/config", json={"appName": "No"})
    authorized = client.put(
        "/api/admin/config",
        json={"appName": "Yes"},
        headers={"x-admin-token": token},
    )

    assert unauthorized.status_code == 401
    assert authorized.status_code == 200
    assert authorized.json() == {"saved": True}

    monkeypatch.setenv("ADMIN_PASSWORD", "rotated-test-admin-password")
    rotated_session = client.put(
        "/api/admin/config",
        json={"appName": "No"},
        headers={"x-admin-token": token},
    )
    assert rotated_session.status_code == 401
