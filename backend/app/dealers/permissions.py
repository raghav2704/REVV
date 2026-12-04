"""Who may do what in a dealership. The single source of truth: every dealer
endpoint calls require(); the UI only mirrors these rules.

Organisation-wide roles (owner, admin) reach every branch. Branch roles reach
their own branch, or every branch when their membership has no branch.
Non-members get 404 (not 403) so organisations can't be probed.
A suspended organisation is read-only; rejected ones only allow viewing.
"""

from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

ORG_WIDE = {"owner", "admin"}
ROLES = ("owner", "admin", "branch_manager", "sales_manager", "salesperson", "inventory_manager")
ROLE_LABELS = {
    "owner": "Owner", "admin": "Administrator", "branch_manager": "Branch manager",
    "sales_manager": "Sales manager", "salesperson": "Salesperson", "inventory_manager": "Inventory manager",
}

PERMISSIONS: dict[str, set[str]] = {
    "org.view": set(ROLES),
    "org.manage": {"owner", "admin"},
    "branch.manage": {"owner", "admin"},
    "staff.view": {"owner", "admin", "branch_manager"},
    "staff.manage": {"owner", "admin"},
    "inventory.view": set(ROLES),
    "inventory.manage": {"owner", "admin", "branch_manager", "inventory_manager"},
    "leads.view": {"owner", "admin", "branch_manager", "sales_manager", "salesperson"},
    "analytics.view": {"owner", "admin", "branch_manager", "sales_manager"},
    "audit.view": {"owner", "admin"},
}
READ_ONLY = {"org.view", "staff.view", "inventory.view", "leads.view", "analytics.view", "audit.view"}


@dataclass
class Membership:
    user_id: int
    org_id: int
    role: str
    branch_id: int | None
    org_status: str

    def reaches_branch(self, branch_id: int | None) -> bool:
        return self.role in ORG_WIDE or self.branch_id is None or self.branch_id == branch_id

    def can(self, permission: str, branch_id: int | None = None) -> bool:
        if self.role not in PERMISSIONS.get(permission, set()):
            return False
        if self.org_status in {"suspended", "rejected"} and permission not in READ_ONLY:
            return False
        if branch_id is not None and not self.reaches_branch(branch_id):
            return False
        return True


def membership(db: Session, user_id: int, org_id: int) -> Membership | None:
    row = db.execute(
        text(
            """SELECT m.user_id, m.org_id, m.role, m.branch_id, o.status AS org_status
               FROM dealer_memberships m JOIN dealer_organisations o ON o.id = m.org_id
               WHERE m.user_id = :user AND m.org_id = :org"""
        ),
        {"user": user_id, "org": org_id},
    ).mappings().first()
    return Membership(**row) if row else None


def require(db: Session, user_id: int, org_id: int, permission: str, branch_id: int | None = None) -> Membership:
    member = membership(db, user_id, org_id)
    if member is None:
        raise HTTPException(404, "Dealership not found")
    if not member.can(permission, branch_id):
        if member.org_status in {"suspended", "rejected"} and permission not in READ_ONLY:
            raise HTTPException(403, "This dealership is not active, so changes are paused.")
        raise HTTPException(403, "Your role doesn't allow this.")
    return member
