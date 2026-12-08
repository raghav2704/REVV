"""Delete my account (NZ Privacy Act 2020: don't keep personal information longer than needed).

POST /api/v1/account/delete  {password, confirm: "DELETE"}

The user row is anonymised rather than deleted, so other people's conversations
and offer history stay intact and show "Deleted user". In one transaction:
- name and email are replaced, the password becomes unusable, deleted_at is set;
- sessions, watchlist, saved searches, AI chats and reset links are removed;
- the user's listings are withdrawn, their photos deleted (rows and files) and
  personal fields (plate, VIN, description) cleared.
"""

import logging
import secrets
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.user import User
from app.routes.auth import COOKIE_NAME, DUMMY_PASSWORD_HASH, get_current_user, get_db, password_hasher
from app.security import COOKIE_SECURE, auth_rate_limit, verify_write_origin

router = APIRouter(prefix="/api/v1/account", tags=["Account"])
log = logging.getLogger("revv.auth")


class DeleteAccount(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=128)
    confirm: Literal["DELETE"]


@router.post("/delete")
def delete_account(
    payload: DeleteAccount,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    auth_rate_limit(request, "account_delete", 5, 900, identity=str(user.id))
    if not password_hasher.verify(payload.password, user.password_hash or DUMMY_PASSWORD_HASH):
        raise HTTPException(403, "That password isn't right.")
    if user.role == "admin":
        raise HTTPException(409, "Admin accounts can't be deleted here. Remove admin access first.")

    # Lazy import keeps this module light; main owns the upload folder.
    from app.main import UPLOAD_DIR

    photos = db.execute(
        text(
            """SELECT i.id, i.filename FROM vehicle_images i
               JOIN vehicles v ON v.id = i.vehicle_id WHERE v.owner_id = :user"""
        ),
        {"user": user.id},
    ).all()
    db.execute(text("DELETE FROM vehicle_images WHERE id = ANY(:ids)"), {"ids": [row.id for row in photos]})
    db.execute(
        text(
            """UPDATE vehicles SET listing_status = CASE WHEN listing_status = 'sold' THEN 'sold' ELSE 'withdrawn' END,
                      registration_plate = NULL, vin = NULL, description = NULL
               WHERE owner_id = :user"""
        ),
        {"user": user.id},
    )
    for table, column in (
        ("user_sessions", "user_id"), ("vehicle_watchlists", "user_id"), ("saved_searches", "user_id"),
        ("advisor_conversations", "user_id"), ("password_reset_tokens", "user_id"),
        ("dealer_appraisals", "dealer_id"), ("dealer_profiles", "user_id"),
    ):
        db.execute(text(f"DELETE FROM {table} WHERE {column} = :user"), {"user": user.id})
    user.full_name = "Deleted user"
    user.email = f"deleted-{user.id}-{secrets.token_hex(6)}@deleted.invalid"
    user.password_hash = password_hasher.hash(secrets.token_urlsafe(48))
    user.deleted_at = datetime.now(timezone.utc)
    db.commit()

    for row in photos:  # after commit: a failed transaction never loses files
        if row.filename and "/" not in row.filename and ".." not in row.filename:
            (UPLOAD_DIR / row.filename).unlink(missing_ok=True)
    response.delete_cookie(COOKIE_NAME, path="/", secure=COOKIE_SECURE, httponly=True, samesite="lax")
    log.info("event=account_deleted")
    return {"detail": "Your account has been deleted."}
