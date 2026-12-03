"""Password reset: no enumeration, single-use expiring hashed tokens, sessions revoked."""

import re

import pytest
from sqlalchemy import text

from app import mailer
from conftest import PASSWORD, TOKENS, headers

REQUEST = "/api/v1/auth/password-reset/request"
CONFIRM = "/api/v1/auth/password-reset/confirm"
NEW_PASSWORD = "Brand-new-pass-42"


@pytest.fixture
def outbox(monkeypatch):
    sent = []
    monkeypatch.setattr(mailer, "send", lambda **email: sent.append(email))
    return sent


def token_from(email):
    return re.search(r"token=([A-Za-z0-9_\-]+)", email["text"]).group(1)


def test_request_does_not_reveal_whether_an_account_exists(client, outbox):
    known = client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    unknown = client.post(REQUEST, headers=headers(), json={"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert len(outbox) == 1 and outbox[0]["to"] == "buyer@example.com"


def test_only_a_hash_is_stored(client, db, outbox):
    client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    token = token_from(outbox[0])
    stored = db.execute(text("SELECT token_hash FROM password_reset_tokens")).scalars().all()
    assert stored and token not in stored and all(len(value) == 64 for value in stored)


def test_reset_changes_password_signs_out_everywhere_and_is_single_use(client, db, outbox):
    client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    token = token_from(outbox[0])
    assert client.get("/api/v1/auth/me", headers=headers("buyer")).status_code == 200
    done = client.post(CONFIRM, headers=headers(), json={"token": token, "password": NEW_PASSWORD})
    assert done.status_code == 200
    # Every existing session is revoked.
    assert client.get("/api/v1/auth/me", headers=headers("buyer")).status_code == 401
    # New password works, old one doesn't.
    assert client.post("/api/v1/auth/login", headers=headers(), json={"email": "buyer@example.com", "password": NEW_PASSWORD}).status_code == 200
    assert client.post("/api/v1/auth/login", headers=headers(), json={"email": "buyer@example.com", "password": PASSWORD}).status_code == 401
    # The link can't be used twice.
    again = client.post(CONFIRM, headers=headers(), json={"token": token, "password": "Another-pass-77"})
    assert again.status_code == 400


def test_new_request_cancels_older_links(client, outbox):
    client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    first, second = token_from(outbox[0]), token_from(outbox[1])
    assert client.post(CONFIRM, headers=headers(), json={"token": first, "password": NEW_PASSWORD}).status_code == 400
    assert client.post(CONFIRM, headers=headers(), json={"token": second, "password": NEW_PASSWORD}).status_code == 200


def test_expired_link_is_rejected(client, db, outbox):
    client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    db.execute(text("UPDATE password_reset_tokens SET expires_at = NOW() - INTERVAL '1 minute'"))
    db.commit()
    response = client.post(CONFIRM, headers=headers(), json={"token": token_from(outbox[0]), "password": NEW_PASSWORD})
    assert response.status_code == 400


@pytest.mark.parametrize("password", ["short1", "onlyletters", "1234567890"])
def test_weak_passwords_rejected(client, outbox, password):
    client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"})
    response = client.post(CONFIRM, headers=headers(), json={"token": token_from(outbox[0]), "password": password})
    assert response.status_code == 422


def test_rate_limited_and_origin_checked(client, outbox):
    statuses = [client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com"}).status_code for _ in range(5)]
    assert statuses.count(202) == 3 and statuses.count(429) == 2  # 3 per email per hour
    assert client.post(REQUEST, headers={"Origin": "https://evil.example"}, json={"email": "seller@example.com"}).status_code == 403
    assert client.post(CONFIRM, headers={"Origin": "https://evil.example"}, json={"token": "x" * 30, "password": NEW_PASSWORD}).status_code == 403


def test_garbage_tokens_and_extra_fields(client):
    assert client.post(CONFIRM, headers=headers(), json={"token": "x" * 40, "password": NEW_PASSWORD}).status_code == 400
    assert client.post(REQUEST, headers=headers(), json={"email": "buyer@example.com", "admin": True}).status_code == 422
    assert TOKENS  # fixtures loaded


def test_production_refuses_the_outbox_provider():
    import os, subprocess, sys
    env = dict(os.environ, REVV_ENV="production", REVV_ALLOWED_ORIGINS="https://revv.example", REVV_ALLOWED_HOSTS="api.revv.example",
               REVV_RATE_LIMIT_PATH="/tmp/revv-test-limits.sqlite3", REVV_PROXY_SECRET="p" * 40, REVV_EMAIL_PROVIDER="outbox",
               REVV_COOKIE_SECURE="true")
    result = subprocess.run([sys.executable, "-c", "import app.mailer"], env=env, capture_output=True)
    assert result.returncode != 0 and b"real email provider" in result.stderr
