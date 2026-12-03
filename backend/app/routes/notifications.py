"""In-app notifications (created by database triggers; see migration 014).

GET  /api/v1/notifications            latest 30 + unread count
GET  /api/v1/notifications/unread     unread count only (cheap, for the nav badge)
POST /api/v1/notifications/read       {ids: [...]} or {all: true}
"""

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.user import User
from app.routes.auth import get_current_user, get_db
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(prefix="/api/v1/notifications", tags=["Notifications"])


def unread_count(db: Session, user_id: int) -> int:
    return db.execute(
        text("SELECT COUNT(*) FROM notifications WHERE user_id = :user AND read_at IS NULL"), {"user": user_id}
    ).scalar_one()


@router.get("")
def list_notifications(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.execute(
        text(
            """SELECT id, kind, title, body, link, created_at, read_at FROM notifications
               WHERE user_id = :user ORDER BY created_at DESC, id DESC LIMIT 30"""
        ),
        {"user": user.id},
    ).mappings().all()
    return {"data": [dict(row) for row in rows], "unread": unread_count(db, user.id)}


@router.get("/unread")
def unread(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return {"unread": unread_count(db, user.id)}


class MarkRead(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[int] = Field(default_factory=list, max_length=100)
    all: bool = False


@router.post("/read")
def mark_read(payload: MarkRead, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    verify_write_origin(request)
    auth_rate_limit(request, "notifications_read", 120, 60, identity=str(user.id))
    if payload.all:
        db.execute(text("UPDATE notifications SET read_at = NOW() WHERE user_id = :user AND read_at IS NULL"),
                   {"user": user.id})
    elif payload.ids:
        # Only the caller's own notifications can be touched.
        db.execute(
            text("UPDATE notifications SET read_at = NOW() WHERE user_id = :user AND id = ANY(:ids) AND read_at IS NULL"),
            {"user": user.id, "ids": payload.ids},
        )
    db.commit()
    return {"unread": unread_count(db, user.id)}
