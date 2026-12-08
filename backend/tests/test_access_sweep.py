"""Access-control sweep over EVERY route with an id in its path.

Each route is called against data owned by someone else (the seller's draft
listing, the seller/buyer conversation and offer, the seller's saved search, an
admin-only report), as an anonymous visitor and as an unrelated signed-in user.
None of those calls may succeed. A new route is covered automatically, so a
forgotten ownership check fails here instead of reaching production.
"""
import re

import pytest
from sqlalchemy import text

from app import main
from conftest import headers

# Routes that are scoped to the CALLER's own data, so a 2xx for the outsider is
# correct (it reads or clears the outsider's own watch flag / block entry).
SELF_SCOPED = {
    ("GET", "/api/v1/deals/vehicles/{vehicle_id}/watchlist"),
    ("DELETE", "/api/v1/deals/vehicles/{vehicle_id}/watchlist"),
    ("DELETE", "/api/v1/messages/blocks/{blocked_id}"),
}
# Needs a multipart file, so it is checked with a real photo in
# test_authorization.py::test_foreign_photo_upload_denied.
COVERED_ELSEWHERE = {("POST", "/api/v1/cars/{car_id}/images")}
# Public reference data with no owner.
PUBLIC = re.compile(r"^/api/v1/vehicle-(makes|models)/")

IDS = {
    "car_id": "2", "vehicle_id": "2",  # the seller's DRAFT listing
    "image_id": "1", "conversation_id": "1", "offer_id": "1",
    "search_id": "1", "report_id": "1", "blocked_id": "1", "user_id": "1", "appraisal_id": "1",
    "filename": "a" * 32 + ".jpg",
}
# Realistic bodies so the ownership check, not input validation, decides.
BODIES = {
    "/api/v1/cars/{car_id}": {"price_nzd": 1},
    "/api/v1/cars/{car_id}/images/order": {"image_ids": [1]},
    "/api/v1/cars/{car_id}/report": {"reason": "scam", "details": "test"},
    "/api/v1/cars/{vehicle_id}/ask": {"question": "Has it had a cambelt change?"},
    "/api/v1/deals/vehicles/{vehicle_id}/offers": {"amount_nzd": 20000},
    "/api/v1/deals/offers/{offer_id}/respond": {"action": "accept"},
    "/api/v1/messages/conversations/{conversation_id}/messages": {"message": "intrusion"},
    "/api/v1/admin/reports/{report_id}": {"status": "dismissed"},
    "/api/v1/admin/dealers/{user_id}": {"status": "approved"},
    "/api/v1/seller/conversations/{conversation_id}/reply-draft": {},
    "/api/v1/dealers/organisations/{org_id}": {"name": "Takeover Motors"},
    "/api/v1/dealers/organisations/{org_id}/branches": {"name": "Intruder Branch", "location": "Auckland"},
    "/api/v1/dealers/organisations/{org_id}/branches/{branch_id}": {"name": "Renamed", "location": "Auckland"},
    "/api/v1/dealers/organisations/{org_id}/staff": {"email": "outsider@example.com", "role": "owner"},
    "/api/v1/dealers/organisations/{org_id}/staff/{member_id}": {"role": "salesperson"},
    "/api/v1/dealers/admin/organisations/{org_id}/review": {"status": "verified"},
}
ADVISOR_ID = "00000000-0000-4000-8000-000000000001"


def templated_routes():
    paths = main.app.openapi()["paths"]
    return [(method.upper(), path) for path, operations in paths.items() if "{" in path for method in operations]


def fill(path):
    if path.startswith("/api/v1/advisor/"):
        return path.replace("{conversation_id}", ADVISOR_ID)
    return re.sub(r"\{(\w+)\}", lambda match: IDS.get(match.group(1), "1"), path)


@pytest.fixture
def others_data(db):
    db.execute(text("INSERT INTO saved_searches(id,user_id,name,query) VALUES (1,1,'seller search','suv')"))
    db.execute(text("INSERT INTO listing_reports(id,vehicle_id,reporter_id,reason) VALUES (1,3,2,'scam')"))
    db.execute(text(
        "INSERT INTO advisor_conversations(id,user_id,transcript,preferences,turns,provider) "
        "VALUES (:id,1,'[]'::jsonb,'{}'::jsonb,1,'rules')"
    ), {"id": ADVISOR_ID})
    # The seller's dealership (org 1, branch 1), so dealership routes are swept against real data.
    db.execute(text("INSERT INTO dealer_organisations(id,name,status,created_by) VALUES (1,'Seller Motors','pending',1)"))
    db.execute(text("INSERT INTO dealer_branches(id,org_id,name,location) VALUES (1,1,'Main','Auckland')"))
    db.execute(text("INSERT INTO dealer_memberships(user_id,org_id,role) VALUES (1,1,'owner')"))
    db.commit()


def snapshot(db):
    return db.execute(text(
        "SELECT (SELECT COUNT(*) FROM messages), (SELECT COUNT(*) FROM vehicle_offers),"
        " (SELECT status FROM vehicle_offers WHERE id=1), (SELECT price_nzd FROM vehicles WHERE id=2),"
        " (SELECT listing_status FROM vehicles WHERE id=2), (SELECT COUNT(*) FROM vehicle_images),"
        " (SELECT COUNT(*) FROM saved_searches), (SELECT status FROM listing_reports WHERE id=1),"
        " (SELECT COUNT(*) FROM listing_reports), (SELECT COUNT(*) FROM advisor_conversations),"
        " (SELECT COUNT(*) FROM messages WHERE read_at IS NOT NULL),"
        " (SELECT name || status FROM dealer_organisations WHERE id=1), (SELECT COUNT(*) FROM dealer_branches),"
        " (SELECT name FROM dealer_branches WHERE id=1), (SELECT COUNT(*) FROM dealer_memberships)"
    )).one()


def test_sweep_finds_the_known_routes():
    routes = templated_routes()
    assert len(routes) >= 30
    assert ("POST", "/api/v1/messages/conversations/{conversation_id}/messages") in routes


@pytest.mark.parametrize("who", [None, "outsider"])
def test_no_route_exposes_or_changes_someone_elses_data(client, db, others_data, who):
    before = snapshot(db)
    leaks = []
    for method, path in templated_routes():
        if PUBLIC.match(path) or (method, path) in COVERED_ELSEWHERE or (who and (method, path) in SELF_SCOPED):
            continue
        response = client.request(method, fill(path), headers=headers(who), json=BODIES.get(path, {}))
        if response.status_code < 400 or response.status_code == 422:
            leaks.append(f"{method} {path} -> {response.status_code}")
    assert leaks == [], "routes that did not refuse: " + "; ".join(leaks)
    assert snapshot(db) == before


def test_outsider_cannot_read_seller_advisor_conversation(client, others_data):
    assert client.get(f"/api/v1/advisor/{ADVISOR_ID}", headers=headers("outsider")).status_code == 404
    assert client.delete(f"/api/v1/advisor/{ADVISOR_ID}", headers=headers("outsider")).status_code == 404
