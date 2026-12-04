"""Append-only audit log for sensitive dealer and admin actions. Never logs secrets."""

import json

from sqlalchemy import text
from sqlalchemy.orm import Session


def record(db: Session, actor_id: int | None, org_id: int | None, action: str,
           target_type: str | None = None, target_id: int | None = None, details: dict | None = None) -> None:
    db.execute(
        text(
            """INSERT INTO audit_log (actor_id, org_id, action, target_type, target_id, details)
               VALUES (:actor, :org, :action, :type, :target, CAST(:details AS jsonb))"""
        ),
        {"actor": actor_id, "org": org_id, "action": action, "type": target_type, "target": target_id,
         "details": json.dumps(details or {}, default=str)},
    )
