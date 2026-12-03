"""REVV AI car advisor endpoints.

POST   /api/v1/advisor/chat        one buyer message in, one grounded reply out
GET    /api/v1/advisor/status      whether Claude is switched on (no secrets)
DELETE /api/v1/advisor/{id}        forget a conversation now

Anonymous use is allowed (the finder is public); a signed-in buyer's
conversations are bound to their account. Conversations expire after 24 hours.
"""

import json
import logging
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ai.advisor import AdvisorError, Turn, claude_turn, listing_cards, rules_turn, suggestions
from app.ai.client import ClaudeUnavailable
from app.ai.config import settings
from app.ai.usage import BudgetExceeded
from app.database import SessionLocal
from app.routes.auth import get_current_user
from app.security import auth_rate_limit

router = APIRouter(prefix="/api/v1/advisor", tags=["AI advisor"])
log = logging.getLogger("revv.ai")
EXPIRY = timedelta(hours=24)
MAX_TURNS = 30
MAX_TRANSCRIPT_BYTES = 600_000


def get_db():
    with SessionLocal() as db:
        yield db


def optional_user(revv_session: str | None = Cookie(default=None), db: Session = Depends(get_db)):
    if not revv_session:
        return None
    try:
        return get_current_user(revv_session=revv_session, db=db)
    except HTTPException:
        return None


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    conversation_id: uuid.UUID | None = None
    message: str = Field(min_length=1, max_length=1000)

    @field_validator("message")
    @classmethod
    def clean(cls, value):
        if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
            raise ValueError("Unsupported control character")
        value = value.strip()
        if not value:
            raise ValueError("Message is empty")
        return value


@router.get("/status")
def status():
    s = settings()
    return {"ai": s.claude_enabled, "provider": "claude" if s.claude_enabled else "rules"}


def _load(db, conversation_id, user):
    row = db.execute(
        text("SELECT id, user_id, transcript, preferences, turns, updated_at FROM advisor_conversations WHERE id = :id"),
        {"id": conversation_id},
    ).mappings().first()
    if row is None:
        return None
    if row["updated_at"] < datetime.now(timezone.utc) - EXPIRY:
        db.execute(text("DELETE FROM advisor_conversations WHERE id = :id"), {"id": conversation_id})
        db.commit()
        return None
    if row["user_id"] is not None and (user is None or user.id != row["user_id"]):
        raise HTTPException(404, "Conversation not found")
    return row


@router.post("/chat")
def chat(payload: ChatRequest, request: Request, db: Session = Depends(get_db), user=Depends(optional_user)):
    auth_rate_limit(request, "advisor_ip", 20, 60)
    if user is not None:
        auth_rate_limit(request, "advisor_user", 60, 3600, identity=str(user.id))

    row = _load(db, payload.conversation_id, user) if payload.conversation_id else None
    if row is None:
        # Opportunistic cleanup keeps expired conversations from lingering.
        db.execute(
            text("DELETE FROM advisor_conversations WHERE updated_at < :cutoff"),
            {"cutoff": datetime.now(timezone.utc) - EXPIRY},
        )
        conversation_id, transcript, meta, turns = uuid.uuid4(), [], {}, 0
        created = True
    else:
        conversation_id = row["id"]
        transcript, meta, turns = list(row["transcript"]), dict(row["preferences"]), row["turns"]
        created = False
    if turns >= MAX_TURNS or len(json.dumps(transcript)) > MAX_TRANSCRIPT_BYTES:
        return {
            "conversation_id": str(conversation_id),
            "reply": "This conversation has got long. Start a new one and tell me what you're looking for.",
            "listings": [],
            "filters": meta.get("filters"),
            "provider": "rules",
            "limit_reached": True,
        }

    seen_ids = set(meta.get("seen_ids", []))
    fallback_reason = None
    turn: Turn
    appended: list
    try:
        turn, appended = claude_turn(db, transcript, seen_ids, payload.message)
    except ClaudeUnavailable:
        fallback_reason = "off"
    except BudgetExceeded:
        fallback_reason = "budget"
    except AdvisorError:
        fallback_reason = "error"
    except HTTPException:
        fallback_reason = "error"
    except Exception as error:  # any provider/SDK failure: answer with rules instead
        log.warning("advisor_fallback error=%s", type(error).__name__)
        fallback_reason = "error"
    if fallback_reason:
        db.rollback()
        turn = rules_turn(db, payload.message, meta.get("filters"), meta.get("last_ids", []))
        turn.fallback_reason = fallback_reason
        # Keep the conversation continuous for Claude later: plain text, append-only.
        appended = [
            {"role": "user", "content": [{"type": "text", "text": payload.message}]},
            {"role": "assistant", "content": [{"type": "text", "text": turn.reply}]},
        ]
        seen_ids.update(turn.listing_ids)

    if turn.preferences is not None:
        meta["filters"] = turn.preferences
    if turn.listing_ids:
        meta["last_ids"] = turn.listing_ids
    turn.suggestions = suggestions(meta.get("filters"), len(turn.listing_ids))
    # What the buyer saw, for restoring the chat after a reload (last 60 entries).
    meta["display"] = (meta.get("display", []) + [
        {"role": "user", "text": payload.message},
        {"role": "advisor", "text": turn.reply, "listing_ids": turn.listing_ids, "provider": turn.provider},
    ])[-60:]
    meta["seen_ids"] = sorted(seen_ids)[-200:]
    params = {
        "id": conversation_id,
        "user_id": user.id if user else None,
        "provider": turn.provider,
        "transcript": json.dumps(transcript + appended),
        "meta": json.dumps(meta, default=str),
        "turns": turns,
    }
    if created:
        db.execute(
            text(
                """INSERT INTO advisor_conversations (id, user_id, provider, transcript, preferences, turns)
                   VALUES (:id, :user_id, :provider, CAST(:transcript AS jsonb), CAST(:meta AS jsonb), 1)"""
            ),
            params,
        )
    else:
        updated = db.execute(
            text(
                """UPDATE advisor_conversations
                   SET transcript = CAST(:transcript AS jsonb), preferences = CAST(:meta AS jsonb),
                       provider = :provider, turns = turns + 1, updated_at = NOW()
                   WHERE id = :id AND turns = :turns"""
            ),
            params,
        ).rowcount
        if updated != 1:
            db.rollback()
            raise HTTPException(409, "This conversation was updated in another tab. Send your message again.")
    db.commit()
    return {
        "conversation_id": str(conversation_id),
        "reply": turn.reply,
        "listings": listing_cards(db, turn.listing_ids),
        "filters": meta.get("filters"),
        "provider": turn.provider,
        "suggestions": turn.suggestions,
        "notice": {
            "budget": "REVV’s AI is resting for today, so the quick matcher answered instead.",
            "error": "The AI advisor couldn’t answer just now, so the quick matcher answered instead.",
        }.get(fallback_reason or ""),
    }


@router.get("/{conversation_id}")
def history(conversation_id: uuid.UUID, request: Request, db: Session = Depends(get_db), user=Depends(optional_user)):
    """The visible chat (no model internals), with listing cards re-checked as still active."""
    auth_rate_limit(request, "advisor_history_ip", 60, 60)
    row = _load(db, conversation_id, user)
    if row is None:
        raise HTTPException(404, "Conversation not found")
    meta = dict(row["preferences"])
    messages = []
    for entry in meta.get("display", []):
        item = {"role": entry["role"], "text": entry["text"]}
        if entry["role"] == "advisor":
            item["listings"] = listing_cards(db, entry.get("listing_ids", []))
            item["provider"] = entry.get("provider")
        messages.append(item)
    last = next((item for item in reversed(messages) if item["role"] == "advisor"), None)
    if last is not None:
        last["filters"] = meta.get("filters")
        last["suggestions"] = suggestions(meta.get("filters"), len(last.get("listings", [])))
    return {"conversation_id": str(conversation_id), "messages": messages, "filters": meta.get("filters")}


@router.delete("/{conversation_id}", status_code=204)
def forget(conversation_id: uuid.UUID, request: Request, db: Session = Depends(get_db), user=Depends(optional_user)):
    auth_rate_limit(request, "advisor_ip", 20, 60)
    if _load(db, conversation_id, user) is not None:
        db.execute(text("DELETE FROM advisor_conversations WHERE id = :id"), {"id": conversation_id})
        db.commit()
