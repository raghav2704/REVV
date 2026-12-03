"""Password reset by email.

POST /api/v1/auth/password-reset/request  {email}            -> always 202, same body
POST /api/v1/auth/password-reset/confirm  {token, password}  -> 200 or 400

- The request response never reveals whether an account exists.
- Tokens: 32 random bytes, only the SHA-256 hash is stored, 30-minute expiry,
  single use; a new request cancels earlier unused tokens.
- A successful reset signs the account out everywhere (all sessions deleted).
- Rate limited per IP and per email.
"""

import logging
import os
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app import mailer
from app.models.user import User
from app.models.user_session import UserSession
from app.routes.auth import get_db, hash_token, password_hasher
from app.security import ALLOWED_ORIGINS, auth_rate_limit, verify_write_origin

router = APIRouter(prefix="/api/v1/auth/password-reset", tags=["Authentication"])
log = logging.getLogger("revv.auth")
TOKEN_LIFETIME = timedelta(minutes=30)
ACCEPTED = {"detail": "If an account uses that email, we've sent a link to reset the password. It expires in 30 minutes."}


def public_url() -> str:
    configured = os.getenv("REVV_PUBLIC_URL", "").rstrip("/")
    if configured:
        return configured
    https = sorted(origin for origin in ALLOWED_ORIGINS if origin.startswith("https://"))
    return https[0] if https else "http://127.0.0.1:3000"


class ResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr


class ResetConfirm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def strong_enough(cls, value: str) -> str:
        if not any(c.isalpha() for c in value):
            raise ValueError("Password must contain a letter")
        if not any(c.isdigit() for c in value):
            raise ValueError("Password must contain a number")
        return value


@router.post("/request", status_code=202)
def request_reset(payload: ResetRequest, request: Request, db: Session = Depends(get_db)):
    verify_write_origin(request)
    auth_rate_limit(request, "reset_request_ip", 5, 900)
    email = str(payload.email).strip().lower()
    auth_rate_limit(request, "reset_request_email", 3, 3600, identity=email)
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        return ACCEPTED
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    db.execute(
        text("UPDATE password_reset_tokens SET used_at = :now WHERE user_id = :user AND used_at IS NULL"),
        {"now": now, "user": user.id},
    )
    db.execute(
        text("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (:user, :hash, :expires)"),
        {"user": user.id, "hash": hash_token(token), "expires": now + TOKEN_LIFETIME},
    )
    db.commit()
    link = f"{public_url()}/reset-password?token={token}"
    try:
        mailer.send(
            to=email,
            subject="Reset your REVV password",
            text=(
                f"Hi {user.full_name},\n\nUse this link to choose a new REVV password. It expires in 30 minutes "
                f"and can be used once:\n\n{link}\n\nIf you didn't ask for this, ignore this email; your password "
                "stays the same.\n\nREVV"
            ),
            html=(
                f"<p>Hi {_escape(user.full_name)},</p><p>Use this link to choose a new REVV password. It expires in "
                f"30 minutes and can be used once:</p><p><a href=\"{link}\">Reset my password</a></p>"
                "<p>If you didn't ask for this, ignore this email; your password stays the same.</p><p>REVV</p>"
            ),
        )
    except (mailer.EmailError, KeyError):
        log.error("event=password_reset_email_failed")
        # Same response either way: no account enumeration through errors.
    return ACCEPTED


def _escape(value: str) -> str:
    return (value or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


@router.post("/confirm")
def confirm_reset(payload: ResetConfirm, request: Request, db: Session = Depends(get_db)):
    verify_write_origin(request)
    auth_rate_limit(request, "reset_confirm_ip", 10, 900)
    now = datetime.now(timezone.utc)
    row = db.execute(
        text(
            """SELECT id, user_id FROM password_reset_tokens
               WHERE token_hash = :hash AND used_at IS NULL AND expires_at > :now
               FOR UPDATE"""
        ),
        {"hash": hash_token(payload.token), "now": now},
    ).mappings().first()
    if row is None:
        raise HTTPException(400, "This reset link is invalid or has expired. Request a new one.")
    user = db.get(User, row["user_id"])
    if user is None:
        raise HTTPException(400, "This reset link is invalid or has expired. Request a new one.")
    user.password_hash = password_hasher.hash(payload.password)
    db.execute(text("UPDATE password_reset_tokens SET used_at = :now WHERE user_id = :user AND used_at IS NULL"),
               {"now": now, "user": user.id})
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    db.commit()
    log.info("event=password_reset_completed")
    return {"detail": "Your password has been changed. Sign in with your new password."}
