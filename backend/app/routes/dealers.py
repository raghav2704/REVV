"""Dealership API (Sprint 2). Every endpoint authorises through app.dealers.permissions.

/api/v1/dealers/organisations                       POST create (you become owner; pending verification)
/api/v1/dealers/organisations/mine                  GET  your dealerships and roles
/api/v1/dealers/organisations/{org}                 GET  details · PATCH update (org.manage)
/api/v1/dealers/organisations/{org}/branches        GET · POST (branch.manage)
/api/v1/dealers/organisations/{org}/branches/{b}    PATCH · DELETE (branch.manage)
/api/v1/dealers/organisations/{org}/staff           GET (staff.view) · POST add by email (staff.manage)
/api/v1/dealers/organisations/{org}/staff/{user}    PATCH role/branch · DELETE (staff.manage)
/api/v1/dealers/organisations/{org}/inventory       GET (inventory.view, branch-scoped)
/api/v1/dealers/organisations/{org}/inventory/{car} PUT add/move a listing (inventory.manage)
/api/v1/dealers/organisations/{org}/audit           GET (audit.view)
/api/v1/dealers/admin/organisations                 GET  REVV admins: review queue
/api/v1/dealers/admin/organisations/{org}/review    POST REVV admins: verify / reject / suspend
"""

import re
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.dealers import audit
from app.dealers.permissions import ORG_WIDE, PERMISSIONS, ROLE_LABELS, membership, require
from app.models.user import User
from app.routes.auth import get_current_user, get_db
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(prefix="/api/v1/dealers", tags=["Dealerships"])
MAX_ORGS_PER_USER = 3
Role = Literal["owner", "admin", "branch_manager", "sales_manager", "salesperson", "inventory_manager"]


def clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = re.sub(r"\s+", " ", value).strip()
    if any(ord(char) < 32 for char in value):
        raise ValueError("Unsupported characters")
    return value or None


class OrgIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=120)
    nzbn: str | None = Field(default=None, pattern=r"^[0-9]{13}$")
    mvtr_number: str | None = Field(default=None, max_length=20)

    @field_validator("name", "mvtr_number")
    @classmethod
    def tidy(cls, value):
        return clean(value)


class OrgPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=120)
    nzbn: str | None = Field(default=None, pattern=r"^[0-9]{13}$")
    mvtr_number: str | None = Field(default=None, max_length=20)

    @field_validator("name", "mvtr_number")
    @classmethod
    def tidy(cls, value):
        return clean(value)


class BranchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=120)
    location: str = Field(min_length=2, max_length=100)
    phone: str | None = Field(default=None, max_length=30, pattern=r"^[0-9 +()-]{6,30}$")

    @field_validator("name", "location")
    @classmethod
    def tidy(cls, value):
        return clean(value)


class StaffIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    role: Role
    branch_id: int | None = None


class StaffPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Role
    branch_id: int | None = None


class InventoryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    branch_id: int | None = None


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["verified", "rejected", "suspended"]
    note: str | None = Field(default=None, max_length=300)


def write(request: Request, user: User, bucket: str = "dealer_write", limit: int = 60):
    verify_write_origin(request)
    auth_rate_limit(request, bucket, limit, 60, identity=str(user.id))


def org_row(db: Session, org_id: int) -> dict:
    row = db.execute(
        text("""SELECT id, name, nzbn, mvtr_number, status, status_note, created_at, reviewed_at
                FROM dealer_organisations WHERE id = :org"""),
        {"org": org_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(404, "Dealership not found")
    return dict(row)


def branch_in_org(db: Session, org_id: int, branch_id: int | None) -> None:
    if branch_id is None:
        return
    found = db.execute(text("SELECT 1 FROM dealer_branches WHERE id = :b AND org_id = :org"),
                       {"b": branch_id, "org": org_id}).first()
    if found is None:
        raise HTTPException(422, "That branch isn't part of this dealership.")


def owner_count(db: Session, org_id: int) -> int:
    return db.execute(text("SELECT COUNT(*) FROM dealer_memberships WHERE org_id = :org AND role = 'owner'"),
                      {"org": org_id}).scalar_one()


# ---------------------------------------------------------------- organisations
@router.post("/organisations", status_code=201)
def create_org(payload: OrgIn, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    write(request, user, "dealer_create", 5)
    owned = db.execute(text("SELECT COUNT(*) FROM dealer_memberships WHERE user_id = :u AND role = 'owner'"),
                       {"u": user.id}).scalar_one()
    if owned >= MAX_ORGS_PER_USER:
        raise HTTPException(409, f"You can own up to {MAX_ORGS_PER_USER} dealerships.")
    if payload.nzbn and db.execute(text("SELECT 1 FROM dealer_organisations WHERE nzbn = :n"), {"n": payload.nzbn}).first():
        raise HTTPException(409, "A dealership with that NZBN is already on REVV.")
    org_id = db.execute(
        text("""INSERT INTO dealer_organisations (name, nzbn, mvtr_number, created_by)
                VALUES (:name, :nzbn, :mvtr, :user) RETURNING id"""),
        {"name": payload.name, "nzbn": payload.nzbn, "mvtr": payload.mvtr_number, "user": user.id},
    ).scalar_one()
    db.execute(text("INSERT INTO dealer_memberships (user_id, org_id, role) VALUES (:u, :org, 'owner')"),
               {"u": user.id, "org": org_id})
    audit.record(db, user.id, org_id, "org.created", "organisation", org_id, {"name": payload.name})
    db.commit()
    return {**org_row(db, org_id), "role": "owner"}


@router.get("/organisations/mine")
def my_orgs(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.execute(
        text("""SELECT o.id, o.name, o.status, m.role, m.branch_id
                FROM dealer_memberships m JOIN dealer_organisations o ON o.id = m.org_id
                WHERE m.user_id = :u ORDER BY o.name"""),
        {"u": user.id},
    ).mappings().all()
    return {"data": [{**dict(row), "role_label": ROLE_LABELS[row["role"]]} for row in rows]}


@router.get("/organisations/{org_id}")
def get_org(org_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    member = require(db, user.id, org_id, "org.view")
    counts = db.execute(
        text("""SELECT (SELECT COUNT(*) FROM dealer_branches WHERE org_id = :org) AS branches,
                       (SELECT COUNT(*) FROM dealer_memberships WHERE org_id = :org) AS staff,
                       (SELECT COUNT(*) FROM vehicles WHERE org_id = :org AND listing_status = 'active') AS active_listings"""),
        {"org": org_id},
    ).mappings().one()
    permissions = sorted(p for p in PERMISSIONS if member.can(p))
    return {**org_row(db, org_id), **dict(counts), "role": member.role, "branch_id": member.branch_id,
            "permissions": permissions}


@router.patch("/organisations/{org_id}")
def update_org(org_id: int, payload: OrgPatch, request: Request, db: Session = Depends(get_db),
               user: User = Depends(get_current_user)):
    write(request, user)
    require(db, user.id, org_id, "org.manage")
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return org_row(db, org_id)
    current = org_row(db, org_id)
    # Changing legal identifiers sends a verified dealership back for review.
    reverify = current["status"] == "verified" and any(
        key in changes and changes[key] != current[key] for key in ("nzbn", "mvtr_number"))
    if changes.get("nzbn") and changes["nzbn"] != current["nzbn"] and db.execute(
            text("SELECT 1 FROM dealer_organisations WHERE nzbn = :n AND id <> :org"),
            {"n": changes["nzbn"], "org": org_id}).first():
        raise HTTPException(409, "A dealership with that NZBN is already on REVV.")
    sets = ", ".join(f"{key} = :{key}" for key in changes)
    if reverify:
        sets += ", status = 'pending', status_note = 'Business details changed; awaiting re-verification'"
    db.execute(text(f"UPDATE dealer_organisations SET {sets} WHERE id = :org"), {**changes, "org": org_id})
    audit.record(db, user.id, org_id, "org.updated", "organisation", org_id,
                 {"fields": sorted(changes), "reverification": reverify})
    db.commit()
    return org_row(db, org_id)


# ---------------------------------------------------------------- branches
@router.get("/organisations/{org_id}/branches")
def list_branches(org_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require(db, user.id, org_id, "org.view")
    rows = db.execute(
        text("""SELECT b.id, b.name, b.location, b.phone, b.created_at,
                       (SELECT COUNT(*) FROM vehicles v WHERE v.branch_id = b.id AND v.listing_status = 'active') AS active_listings
                FROM dealer_branches b WHERE b.org_id = :org ORDER BY b.name"""),
        {"org": org_id},
    ).mappings().all()
    return {"data": [dict(row) for row in rows]}


@router.post("/organisations/{org_id}/branches", status_code=201)
def create_branch(org_id: int, payload: BranchIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(get_current_user)):
    write(request, user)
    require(db, user.id, org_id, "branch.manage")
    if db.execute(text("SELECT COUNT(*) FROM dealer_branches WHERE org_id = :org"), {"org": org_id}).scalar_one() >= 50:
        raise HTTPException(409, "A dealership can have up to 50 branches.")
    if db.execute(text("SELECT 1 FROM dealer_branches WHERE org_id = :org AND name = :n"),
                  {"org": org_id, "n": payload.name}).first():
        raise HTTPException(409, "There's already a branch with that name.")
    branch_id = db.execute(
        text("""INSERT INTO dealer_branches (org_id, name, location, phone) VALUES (:org, :n, :l, :p) RETURNING id"""),
        {"org": org_id, "n": payload.name, "l": payload.location, "p": payload.phone},
    ).scalar_one()
    audit.record(db, user.id, org_id, "branch.created", "branch", branch_id, {"name": payload.name})
    db.commit()
    return {"id": branch_id, **payload.model_dump()}


@router.patch("/organisations/{org_id}/branches/{branch_id}")
def update_branch(org_id: int, branch_id: int, payload: BranchIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(get_current_user)):
    write(request, user)
    require(db, user.id, org_id, "branch.manage")
    branch_in_org(db, org_id, branch_id)
    if db.execute(text("SELECT 1 FROM dealer_branches WHERE org_id = :org AND name = :n AND id <> :b"),
                  {"org": org_id, "n": payload.name, "b": branch_id}).first():
        raise HTTPException(409, "There's already a branch with that name.")
    db.execute(text("UPDATE dealer_branches SET name = :n, location = :l, phone = :p WHERE id = :b"),
               {"n": payload.name, "l": payload.location, "p": payload.phone, "b": branch_id})
    audit.record(db, user.id, org_id, "branch.updated", "branch", branch_id, {"name": payload.name})
    db.commit()
    return {"id": branch_id, **payload.model_dump()}


@router.delete("/organisations/{org_id}/branches/{branch_id}")
def delete_branch(org_id: int, branch_id: int, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(get_current_user)):
    write(request, user)
    require(db, user.id, org_id, "branch.manage")
    branch_in_org(db, org_id, branch_id)
    active = db.execute(text("SELECT COUNT(*) FROM vehicles WHERE branch_id = :b AND listing_status = 'active'"),
                        {"b": branch_id}).scalar_one()
    if active:
        raise HTTPException(409, f"Move or withdraw this branch's {active} active listing(s) first.")
    db.execute(text("DELETE FROM dealer_branches WHERE id = :b"), {"b": branch_id})
    audit.record(db, user.id, org_id, "branch.deleted", "branch", branch_id)
    db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------- staff
@router.get("/organisations/{org_id}/staff")
def list_staff(org_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    member = require(db, user.id, org_id, "staff.view")
    rows = db.execute(
        text("""SELECT m.user_id, u.full_name, u.email, m.role, m.branch_id, b.name AS branch_name, m.created_at
                FROM dealer_memberships m JOIN users u ON u.id = m.user_id
                LEFT JOIN dealer_branches b ON b.id = m.branch_id
                WHERE m.org_id = :org ORDER BY m.created_at"""),
        {"org": org_id},
    ).mappings().all()
    staff = [dict(row) for row in rows]
    if member.role not in ORG_WIDE:
        # Branch managers see their own branch's team; emails only for org-wide roles.
        staff = [s for s in staff if member.reaches_branch(s["branch_id"]) and s["role"] not in ORG_WIDE]
        for s in staff:
            s.pop("email", None)
    for s in staff:
        s["role_label"] = ROLE_LABELS[s["role"]]
    return {"data": staff}


def guard_role_change(db: Session, actor_role: str, org_id: int, target_old: str | None, target_new: str | None):
    """Only owners grant or remove owner/admin; admins can't touch owners; keep one owner."""
    touches_top = {target_old, target_new} & ORG_WIDE
    if touches_top and actor_role != "owner":
        raise HTTPException(403, "Only an owner can give or change owner and administrator access.")
    if target_old == "owner" and target_new != "owner" and owner_count(db, org_id) <= 1:
        raise HTTPException(409, "A dealership needs at least one owner. Add another owner first.")


@router.post("/organisations/{org_id}/staff", status_code=201)
def add_staff(org_id: int, payload: StaffIn, request: Request, db: Session = Depends(get_db),
              user: User = Depends(get_current_user)):
    write(request, user, "dealer_staff_add", 20)
    actor = require(db, user.id, org_id, "staff.manage")
    guard_role_change(db, actor.role, org_id, None, payload.role)
    branch_id = None if payload.role in ORG_WIDE else payload.branch_id
    branch_in_org(db, org_id, branch_id)
    target = db.execute(text("SELECT id, full_name FROM users WHERE email = :e AND deleted_at IS NULL"),
                        {"e": str(payload.email).strip().lower()}).mappings().first()
    if target is None:
        raise HTTPException(404, "There's no REVV account with that email. Ask them to sign up first.")
    if membership(db, target["id"], org_id) is not None:
        raise HTTPException(409, "They're already on this dealership's team.")
    if db.execute(text("SELECT COUNT(*) FROM dealer_memberships WHERE org_id = :org"), {"org": org_id}).scalar_one() >= 200:
        raise HTTPException(409, "A dealership can have up to 200 staff accounts.")
    db.execute(text("INSERT INTO dealer_memberships (user_id, org_id, role, branch_id) VALUES (:u, :org, :r, :b)"),
               {"u": target["id"], "org": org_id, "r": payload.role, "b": branch_id})
    audit.record(db, user.id, org_id, "staff.added", "user", target["id"], {"role": payload.role, "branch_id": branch_id})
    db.commit()
    return {"user_id": target["id"], "full_name": target["full_name"], "role": payload.role, "branch_id": branch_id}


@router.patch("/organisations/{org_id}/staff/{member_id}")
def change_staff(org_id: int, member_id: int, payload: StaffPatch, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(get_current_user)):
    write(request, user)
    actor = require(db, user.id, org_id, "staff.manage")
    target = membership(db, member_id, org_id)
    if target is None:
        raise HTTPException(404, "Team member not found")
    guard_role_change(db, actor.role, org_id, target.role, payload.role)
    branch_id = None if payload.role in ORG_WIDE else payload.branch_id
    branch_in_org(db, org_id, branch_id)
    db.execute(text("UPDATE dealer_memberships SET role = :r, branch_id = :b WHERE user_id = :u AND org_id = :org"),
               {"r": payload.role, "b": branch_id, "u": member_id, "org": org_id})
    audit.record(db, user.id, org_id, "staff.role_changed", "user", member_id,
                 {"from": target.role, "to": payload.role, "branch_id": branch_id})
    db.commit()
    return {"user_id": member_id, "role": payload.role, "branch_id": branch_id}


@router.delete("/organisations/{org_id}/staff/{member_id}")
def remove_staff(org_id: int, member_id: int, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(get_current_user)):
    write(request, user)
    target = membership(db, member_id, org_id)
    if member_id == user.id and target is not None:
        # Anyone may leave, except the last owner.
        if target.role == "owner" and owner_count(db, org_id) <= 1:
            raise HTTPException(409, "A dealership needs at least one owner. Add another owner first.")
    else:
        actor = require(db, user.id, org_id, "staff.manage")
        if target is None:
            raise HTTPException(404, "Team member not found")
        guard_role_change(db, actor.role, org_id, target.role, None)
    db.execute(text("DELETE FROM dealer_memberships WHERE user_id = :u AND org_id = :org"),
               {"u": member_id, "org": org_id})
    audit.record(db, user.id, org_id, "staff.removed", "user", member_id, {"role": target.role if target else None})
    db.commit()
    return {"removed": True}


# ---------------------------------------------------------------- inventory
@router.get("/organisations/{org_id}/inventory")
def inventory(org_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    member = require(db, user.id, org_id, "inventory.view")
    rows = db.execute(
        text("""SELECT v.id, v.year, v.make, v.model, v.price_nzd, v.mileage_km, v.listing_status,
                       v.branch_id, b.name AS branch_name, v.owner_id
                FROM vehicles v LEFT JOIN dealer_branches b ON b.id = v.branch_id
                WHERE v.org_id = :org ORDER BY v.id DESC LIMIT 500"""),
        {"org": org_id},
    ).mappings().all()
    cars = [dict(row) for row in rows if member.reaches_branch(row["branch_id"])]
    return {"data": cars}


@router.put("/organisations/{org_id}/inventory/{car_id}")
def put_inventory(org_id: int, car_id: int, payload: InventoryIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(get_current_user)):
    """Add one of your own listings to the dealership, or move a dealership listing between branches."""
    write(request, user)
    member = require(db, user.id, org_id, "inventory.manage", payload.branch_id)
    branch_in_org(db, org_id, payload.branch_id)
    car = db.execute(text("SELECT id, owner_id, org_id, branch_id, listing_status FROM vehicles WHERE id = :c"),
                     {"c": car_id}).mappings().first()
    if car is None:
        raise HTTPException(404, "Vehicle not found")
    if car["org_id"] is None:
        if car["owner_id"] != user.id:
            raise HTTPException(403, "You can only add your own listings to a dealership.")
    elif car["org_id"] != org_id:
        raise HTTPException(403, "That listing belongs to another dealership.")
    elif not member.reaches_branch(car["branch_id"]):
        raise HTTPException(403, "That listing is in a branch you don't manage.")
    if car["listing_status"] == "active" and member.org_status != "verified":
        raise HTTPException(409, "Active listings can join once REVV has verified this dealership.")
    db.execute(text("UPDATE vehicles SET org_id = :org, branch_id = :b WHERE id = :c"),
               {"org": org_id, "b": payload.branch_id, "c": car_id})
    audit.record(db, user.id, org_id, "inventory.assigned", "vehicle", car_id,
                 {"from_branch": car["branch_id"], "to_branch": payload.branch_id})
    db.commit()
    return {"id": car_id, "org_id": org_id, "branch_id": payload.branch_id}


# ---------------------------------------------------------------- audit
@router.get("/organisations/{org_id}/audit")
def org_audit(org_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require(db, user.id, org_id, "audit.view")
    rows = db.execute(
        text("""SELECT a.id, a.action, a.target_type, a.target_id, a.details, a.created_at, u.full_name AS actor_name
                FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
                WHERE a.org_id = :org ORDER BY a.created_at DESC, a.id DESC LIMIT 100"""),
        {"org": org_id},
    ).mappings().all()
    return {"data": [dict(row) for row in rows]}


# ---------------------------------------------------------------- REVV admin
def require_revv_admin(user: User):
    if user.role != "admin":
        raise HTTPException(403, "Admins only")


@router.get("/admin/organisations")
def review_queue(status: Literal["pending", "verified", "rejected", "suspended"] = "pending",
                 db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require_revv_admin(user)
    rows = db.execute(
        text("""SELECT o.id, o.name, o.nzbn, o.mvtr_number, o.status, o.status_note, o.created_at,
                       u.full_name AS created_by_name, u.email AS created_by_email
                FROM dealer_organisations o LEFT JOIN users u ON u.id = o.created_by
                WHERE o.status = :s ORDER BY o.created_at LIMIT 200"""),
        {"s": status},
    ).mappings().all()
    return {"data": [dict(row) for row in rows]}


@router.post("/admin/organisations/{org_id}/review")
def review(org_id: int, payload: Review, request: Request, db: Session = Depends(get_db),
           user: User = Depends(get_current_user)):
    write(request, user)
    require_revv_admin(user)
    org_row(db, org_id)
    db.execute(
        text("""UPDATE dealer_organisations SET status = :s, status_note = :n, reviewed_by = :u, reviewed_at = NOW()
                WHERE id = :org"""),
        {"s": payload.status, "n": payload.note, "u": user.id, "org": org_id},
    )
    if payload.status in {"suspended", "rejected"}:
        # Suspended or rejected dealerships can't keep public listings up.
        db.execute(text("""UPDATE vehicles SET listing_status = 'withdrawn'
                           WHERE org_id = :org AND listing_status = 'active'"""), {"org": org_id})
    audit.record(db, user.id, org_id, f"org.{payload.status}", "organisation", org_id, {"note": payload.note})
    db.commit()
    return org_row(db, org_id)
