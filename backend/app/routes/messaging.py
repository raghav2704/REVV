
"""
REVV Messaging V2

- Buyer and seller account names
- Secure vehicle-linked conversations
- Persistent message history
- Inbox and unread counts
- Message sending and read receipts
- Basic rate limiting
"""

from app.security import verify_write_origin as protect_write

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    status,
)
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Vehicle
from app.models.user import User
from app.routes.auth import get_current_user


router = APIRouter(
    prefix="/api/v1/messages",
    tags=["Messaging"],
)



MAX_MESSAGE_LENGTH = 2000
MAX_MESSAGES_PER_MINUTE = 10
MAX_NEW_CONVERSATIONS_PER_HOUR = 15
MAX_UNANSWERED_MESSAGES = 5


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()



class StartConversation(BaseModel):
    vehicle_id: int = Field(gt=0)
    message: str = Field(
        min_length=1,
        max_length=MAX_MESSAGE_LENGTH,
    )

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank")
        return value


class SendMessage(BaseModel):
    message: str = Field(
        min_length=1,
        max_length=MAX_MESSAGE_LENGTH,
    )

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank")
        return value


def require_participant(
    conversation_id: int,
    user: User,
    db: Session,
):
    row = db.execute(
        text("""
            SELECT
                c.id,
                c.vehicle_id,
                c.buyer_id,
                c.seller_id,
                c.created_at,
                c.updated_at,
                buyer.full_name AS buyer_name,
                seller.full_name AS seller_name
            FROM conversations c
            JOIN users buyer
                ON buyer.id = c.buyer_id
            JOIN users seller
                ON seller.id = c.seller_id
            WHERE c.id = :conversation_id
              AND (
                  c.buyer_id = :user_id
                  OR c.seller_id = :user_id
              )
        """),
        {
            "conversation_id": conversation_id,
            "user_id": user.id,
        },
    ).mappings().first()

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found",
        )

    return dict(row)


def enforce_rate_limit(db: Session, user_id: int):
    # Serialise sends for a user so concurrent requests
    # cannot easily bypass this database-backed limit.
    db.execute(
        text("SELECT pg_advisory_xact_lock(:user_id)"),
        {"user_id": int(user_id)},
    )

    count = db.execute(
        text("""
            SELECT COUNT(*)
            FROM messages
            WHERE sender_id = :user_id
              AND created_at > NOW() - INTERVAL '1 minute'
        """),
        {"user_id": user_id},
    ).scalar_one()

    if count >= MAX_MESSAGES_PER_MINUTE:
        raise HTTPException(
            status_code=429,
            detail="Too many messages. Please try again shortly.",
        )


def block_state(db: Session, sender_id: int, recipient_id: int) -> str | None:
    """'blocked_by_them', 'blocked_by_me' or None."""
    rows = db.execute(
        text("""SELECT blocker_id FROM user_blocks
                WHERE (blocker_id = :a AND blocked_id = :b) OR (blocker_id = :b AND blocked_id = :a)"""),
        {"a": sender_id, "b": recipient_id},
    ).scalars().all()
    if recipient_id in rows:
        return "blocked_by_them"
    if sender_id in rows:
        return "blocked_by_me"
    return None


def refuse_if_blocked(db: Session, sender_id: int, recipient_id: int):
    state = block_state(db, sender_id, recipient_id)
    if state == "blocked_by_them":
        raise HTTPException(status_code=403, detail="You can't message this person.")
    if state == "blocked_by_me":
        raise HTTPException(status_code=409, detail="You've blocked this person. Unblock them to send a message.")


def enforce_spam_limits(db: Session, conversation_id: int, sender_id: int):
    """Stops message blasts: no more than a few messages in a row without a reply."""
    recent = db.execute(
        text("""SELECT sender_id FROM messages WHERE conversation_id = :conversation
                ORDER BY created_at DESC, id DESC LIMIT :n"""),
        {"conversation": conversation_id, "n": MAX_UNANSWERED_MESSAGES},
    ).scalars().all()
    if len(recent) == MAX_UNANSWERED_MESSAGES and all(sender == sender_id for sender in recent):
        raise HTTPException(status_code=429, detail="Wait for a reply before sending more messages.")


def write_message(
    db: Session,
    conversation_id: int,
    sender_id: int,
    body: str,
):
    row = db.execute(
        text("""
            INSERT INTO messages (
                conversation_id,
                sender_id,
                body
            )
            VALUES (
                :conversation_id,
                :sender_id,
                :body
            )
            RETURNING
                id,
                conversation_id,
                sender_id,
                body,
                created_at,
                read_at
        """),
        {
            "conversation_id": conversation_id,
            "sender_id": sender_id,
            "body": body,
        },
    ).mappings().one()

    db.execute(
        text("""
            UPDATE conversations
            SET updated_at = NOW()
            WHERE id = :conversation_id
        """),
        {"conversation_id": conversation_id},
    )

    return dict(row)


@router.post(
    "/conversations",
    status_code=status.HTTP_201_CREATED,
)
def start_conversation(
    payload: StartConversation,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    protect_write(request)

    vehicle = db.get(Vehicle, payload.vehicle_id)

    if vehicle is None or vehicle.listing_status != "active":
        raise HTTPException(
            status_code=404,
            detail="Active vehicle not found",
        )

    if vehicle.owner_id is None:
        raise HTTPException(
            status_code=409,
            detail="This vehicle cannot receive enquiries yet",
        )

    if vehicle.owner_id == user.id:
        raise HTTPException(
            status_code=400,
            detail="You cannot message your own listing",
        )

    try:
        enforce_rate_limit(db, user.id)
        refuse_if_blocked(db, user.id, vehicle.owner_id)
        started = db.execute(
            text("""SELECT COUNT(*) FROM conversations
                    WHERE buyer_id = :user AND created_at > NOW() - INTERVAL '1 hour'"""),
            {"user": user.id},
        ).scalar_one()
        existing = db.execute(
            text("SELECT id FROM conversations WHERE vehicle_id = :vehicle AND buyer_id = :user"),
            {"vehicle": vehicle.id, "user": user.id},
        ).scalar_one_or_none()
        if existing is None and started >= MAX_NEW_CONVERSATIONS_PER_HOUR:
            raise HTTPException(
                status_code=429,
                detail="You've started a lot of conversations recently. Please try again later.",
            )
        if existing is not None:
            enforce_spam_limits(db, existing, user.id)

        conversation_id = db.execute(
            text("""
                INSERT INTO conversations (
                    vehicle_id,
                    buyer_id,
                    seller_id
                )
                VALUES (
                    :vehicle_id,
                    :buyer_id,
                    :seller_id
                )
                ON CONFLICT (vehicle_id, buyer_id)
                DO UPDATE SET
                    updated_at = conversations.updated_at
                RETURNING id
            """),
            {
                "vehicle_id": vehicle.id,
                "buyer_id": user.id,
                "seller_id": vehicle.owner_id,
            },
        ).scalar_one()

        require_participant(conversation_id, user, db)

        message = write_message(
            db,
            conversation_id,
            user.id,
            payload.message,
        )

        db.commit()

        return {
            "conversation_id": conversation_id,
            "message": message,
        }
    except Exception:
        db.rollback()
        raise


@router.get("/conversations")
def list_conversations(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rows = db.execute(
        text("""
            SELECT
                c.id,
                c.vehicle_id,
                c.buyer_id,
                c.seller_id,
                c.created_at,
                c.updated_at,

                buyer.full_name AS buyer_name,
                seller.full_name AS seller_name,

                v.make,
                v.model,
                v.year,

                (
                    SELECT COUNT(*)
                    FROM messages m
                    WHERE m.conversation_id = c.id
                      AND m.sender_id <> :user_id
                      AND m.read_at IS NULL
                ) AS unread_count,

                (
                    SELECT m.body
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.id DESC
                    LIMIT 1
                ) AS last_message

            FROM conversations c

            JOIN vehicles v
                ON v.id = c.vehicle_id

            JOIN users buyer
                ON buyer.id = c.buyer_id

            JOIN users seller
                ON seller.id = c.seller_id

            WHERE c.buyer_id = :user_id
               OR c.seller_id = :user_id

            ORDER BY c.updated_at DESC, c.id DESC
            LIMIT 100
        """),
        {"user_id": user.id},
    ).mappings().all()

    return {
        "data": [dict(row) for row in rows],
        "total_returned": len(rows),
    }


@router.get("/conversations/{conversation_id}")
def conversation_messages(
    conversation_id: int,
    before_id: int | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conversation = require_participant(
        conversation_id,
        user,
        db,
    )

    if before_id is not None and before_id <= 0:
        raise HTTPException(
            status_code=422,
            detail="Invalid message cursor",
        )

    query = """
        SELECT
            id,
            conversation_id,
            sender_id,
            body,
            created_at,
            read_at
        FROM messages
        WHERE conversation_id = :conversation_id
    """

    parameters = {
        "conversation_id": conversation_id,
    }

    if before_id is not None:
        query += " AND id < :before_id"
        parameters["before_id"] = before_id

    query += """
        ORDER BY id DESC
        LIMIT 51
    """

    rows = db.execute(
        text(query),
        parameters,
    ).mappings().all()

    has_more = len(rows) > 50
    messages = [dict(row) for row in reversed(rows[:50])]

    other = conversation["seller_id"] if conversation["buyer_id"] == user.id else conversation["buyer_id"]
    conversation["block_state"] = block_state(db, user.id, other)
    conversation["other_user_id"] = other
    return {
        "conversation": conversation,
        "messages": messages,
        "has_more": has_more,
    }


@router.post(
    "/conversations/{conversation_id}/messages",
    status_code=status.HTTP_201_CREATED,
)
def send_message(
    conversation_id: int,
    payload: SendMessage,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    protect_write(request)
    conversation = require_participant(conversation_id, user, db)
    recipient = conversation["seller_id"] if conversation["buyer_id"] == user.id else conversation["buyer_id"]

    try:
        enforce_rate_limit(db, user.id)
        refuse_if_blocked(db, user.id, recipient)
        enforce_spam_limits(db, conversation_id, user.id)

        message = write_message(
            db,
            conversation_id,
            user.id,
            payload.message,
        )

        db.commit()
        return message
    except Exception:
        db.rollback()
        raise


@router.post("/conversations/{conversation_id}/read")
def mark_read(
    conversation_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    protect_write(request)
    require_participant(conversation_id, user, db)

    try:
        result = db.execute(
            text("""
                UPDATE messages
                SET read_at = NOW()
                WHERE conversation_id = :conversation_id
                  AND sender_id <> :user_id
                  AND read_at IS NULL
            """),
            {
                "conversation_id": conversation_id,
                "user_id": user.id,
            },
        )

        updated_count = result.rowcount
        db.commit()

        return {
            "ok": True,
            "marked_read": updated_count,
        }
    except Exception:
        db.rollback()
        raise


# -----------------------------------------
# BLOCKING
# -----------------------------------------

class BlockRequest(BaseModel):
    user_id: int = Field(gt=0)


@router.get("/blocks")
def list_blocks(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.execute(
        text("""SELECT b.blocked_id AS user_id, u.full_name, b.created_at
                FROM user_blocks b JOIN users u ON u.id = b.blocked_id
                WHERE b.blocker_id = :user ORDER BY b.created_at DESC"""),
        {"user": user.id},
    ).mappings().all()
    return {"data": [dict(row) for row in rows]}


@router.post("/blocks", status_code=status.HTTP_201_CREATED)
def block_user(payload: BlockRequest, request: Request, db: Session = Depends(get_db),
               user: User = Depends(get_current_user)):
    protect_write(request)
    # Only people you've actually talked to: no probing which accounts exist.
    shared = db.execute(
        text("""SELECT 1 FROM conversations
                WHERE (buyer_id = :me AND seller_id = :them) OR (buyer_id = :them AND seller_id = :me) LIMIT 1"""),
        {"me": user.id, "them": payload.user_id},
    ).first()
    if shared is None or payload.user_id == user.id:
        raise HTTPException(status_code=404, detail="Conversation partner not found")
    db.execute(
        text("""INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (:me, :them)
                ON CONFLICT DO NOTHING"""),
        {"me": user.id, "them": payload.user_id},
    )
    db.commit()
    return {"blocked": True}


@router.delete("/blocks/{blocked_id}")
def unblock_user(blocked_id: int, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(get_current_user)):
    protect_write(request)
    db.execute(text("DELETE FROM user_blocks WHERE blocker_id = :me AND blocked_id = :them"),
               {"me": user.id, "them": blocked_id})
    db.commit()
    return {"blocked": False}
