"""Dealerships: roles enforced server-side, branch scoping, isolation, verification, audit."""

import pytest
from sqlalchemy import text

from conftest import headers

BASE = "/api/v1/dealers/organisations"


def create_org(client, who="seller", name="Auckland Motors", **extra):
    response = client.post(BASE, headers=headers(who), json={"name": name, **extra})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def add(client, org, email, role, branch_id=None, who="seller"):
    return client.post(f"{BASE}/{org}/staff", headers=headers(who),
                       json={"email": email, "role": role, "branch_id": branch_id})


def branch(client, org, name="North Shore", who="seller"):
    response = client.post(f"{BASE}/{org}/branches", headers=headers(who), json={"name": name, "location": "Auckland"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def verify(client, org):
    assert client.post(f"/api/v1/dealers/admin/organisations/{org}/review", headers=headers("admin"),
                       json={"status": "verified"}).status_code == 200


def test_creator_becomes_owner_and_org_starts_pending(client):
    org = create_org(client, nzbn="9429041234567")
    detail = client.get(f"{BASE}/{org}", headers=headers("seller")).json()
    assert detail["role"] == "owner" and detail["status"] == "pending"
    assert "staff.manage" in detail["permissions"]
    assert client.get(f"{BASE}/mine", headers=headers("seller")).json()["data"][0]["id"] == org


def test_outsiders_cannot_see_or_probe_a_dealership(client):
    org = create_org(client)
    for path in ("", "/branches", "/staff", "/inventory", "/audit"):
        assert client.get(f"{BASE}/{org}{path}", headers=headers("outsider")).status_code == 404
    assert client.get(f"{BASE}/99999", headers=headers("outsider")).status_code == 404
    assert client.get(f"{BASE}/{org}", headers=headers()).status_code == 401


def test_duplicate_nzbn_and_invalid_input_rejected(client):
    create_org(client, nzbn="9429041234567")
    assert client.post(BASE, headers=headers("buyer"), json={"name": "Copy", "nzbn": "9429041234567"}).status_code == 409
    assert client.post(BASE, headers=headers("buyer"), json={"name": "Bad", "nzbn": "123"}).status_code == 422
    assert client.post(BASE, headers=headers("buyer"), json={"name": "X", "role": "owner"}).status_code == 422
    assert client.post(BASE, headers={"Origin": "https://evil.example"}, json={"name": "Nope"}).status_code == 403


def test_staff_roles_are_enforced_on_the_server(client):
    org = create_org(client)
    north = branch(client, org)
    assert add(client, org, "buyer@example.com", "salesperson", north).status_code == 201
    # A salesperson can view inventory but can't manage staff or branches.
    assert client.get(f"{BASE}/{org}/inventory", headers=headers("buyer")).status_code == 200
    assert add(client, org, "outsider@example.com", "salesperson", who="buyer").status_code == 403
    assert client.post(f"{BASE}/{org}/branches", headers=headers("buyer"), json={"name": "South", "location": "Auckland"}).status_code == 403
    assert client.get(f"{BASE}/{org}/audit", headers=headers("buyer")).status_code == 403


def test_only_owners_grant_top_roles_and_last_owner_is_kept(client):
    org = create_org(client)
    assert add(client, org, "buyer@example.com", "admin").status_code == 201
    # An admin can't create owners or admins, or demote the owner.
    assert add(client, org, "outsider@example.com", "admin", who="buyer").status_code == 403
    assert client.patch(f"{BASE}/{org}/staff/1", headers=headers("buyer"), json={"role": "salesperson"}).status_code == 403
    # The only owner can't leave or be demoted.
    assert client.delete(f"{BASE}/{org}/staff/1", headers=headers("seller")).status_code == 409
    assert client.patch(f"{BASE}/{org}/staff/1", headers=headers("seller"), json={"role": "admin"}).status_code == 409
    # With a second owner, the first can step down.
    assert client.patch(f"{BASE}/{org}/staff/2", headers=headers("seller"), json={"role": "owner"}).status_code == 200
    assert client.patch(f"{BASE}/{org}/staff/1", headers=headers("seller"), json={"role": "admin"}).status_code == 200


def test_unknown_email_and_cross_org_branch_rejected(client):
    org = create_org(client)
    other = create_org(client, who="outsider", name="Other Cars")
    other_branch = branch(client, other, who="outsider")
    assert add(client, org, "nobody@example.com", "salesperson").status_code == 404
    assert add(client, org, "buyer@example.com", "salesperson", other_branch).status_code == 422


def test_branch_scoped_inventory_and_listing_management(client, db):
    org = create_org(client)
    verify(client, org)
    north, south = branch(client, org), branch(client, org, "South")
    # Seller moves their own active listing 1 into the North branch.
    assert client.put(f"{BASE}/{org}/inventory/1", headers=headers("seller"), json={"branch_id": north}).status_code == 200
    # The buyer joins as South's inventory manager: can't see or edit North stock.
    assert add(client, org, "buyer@example.com", "inventory_manager", south).status_code == 201
    assert client.get(f"{BASE}/{org}/inventory", headers=headers("buyer")).json()["data"] == []
    assert client.patch("/api/v1/cars/1", headers=headers("buyer"), json={"price_nzd": 21000}).status_code == 403
    # Moved to South, they can manage it through the normal listing endpoint.
    client.put(f"{BASE}/{org}/inventory/1", headers=headers("seller"), json={"branch_id": south})
    assert client.patch("/api/v1/cars/1", headers=headers("buyer"), json={"price_nzd": 21000}).status_code == 200
    # Nobody can pull another person's or another dealership's listing in.
    assert client.put(f"{BASE}/{org}/inventory/3", headers=headers("seller"), json={"branch_id": north}).status_code == 403


def test_unverified_dealership_cannot_hold_active_listings(client):
    org = create_org(client)
    response = client.put(f"{BASE}/{org}/inventory/1", headers=headers("seller"), json={})
    assert response.status_code == 409 and "verified" in response.json()["detail"]


def test_suspension_withdraws_listings_and_freezes_changes(client, db):
    org = create_org(client)
    verify(client, org)
    client.put(f"{BASE}/{org}/inventory/1", headers=headers("seller"), json={})
    assert client.post(f"/api/v1/dealers/admin/organisations/{org}/review", headers=headers("admin"),
                       json={"status": "suspended", "note": "Licence check"}).status_code == 200
    assert db.execute(text("SELECT listing_status FROM vehicles WHERE id = 1")).scalar_one() == "withdrawn"
    assert client.post(f"{BASE}/{org}/branches", headers=headers("seller"), json={"name": "New", "location": "Auckland"}).status_code == 403
    assert client.get(f"{BASE}/{org}", headers=headers("seller")).status_code == 200  # still viewable


def test_only_revv_admins_review(client):
    org = create_org(client)
    assert client.get("/api/v1/dealers/admin/organisations", headers=headers("seller")).status_code == 403
    assert client.post(f"/api/v1/dealers/admin/organisations/{org}/review", headers=headers("seller"),
                       json={"status": "verified"}).status_code == 403
    queue = client.get("/api/v1/dealers/admin/organisations", headers=headers("admin")).json()["data"]
    assert [row["id"] for row in queue] == [org]


def test_changing_legal_details_sends_verified_dealer_back_to_review(client):
    org = create_org(client, nzbn="9429041234567")
    verify(client, org)
    response = client.patch(f"{BASE}/{org}", headers=headers("seller"), json={"nzbn": "9429047654321"})
    assert response.json()["status"] == "pending"
    assert client.patch(f"{BASE}/{org}", headers=headers("seller"), json={"name": "Auckland Motors Ltd"}).json()["status"] == "pending"


def test_audit_log_records_sensitive_actions(client):
    org = create_org(client)
    north = branch(client, org)
    add(client, org, "buyer@example.com", "branch_manager", north)
    client.patch(f"{BASE}/{org}/staff/2", headers=headers("seller"), json={"role": "salesperson", "branch_id": north})
    actions = [row["action"] for row in client.get(f"{BASE}/{org}/audit", headers=headers("seller")).json()["data"]]
    assert actions[:4] == ["staff.role_changed", "staff.added", "branch.created", "org.created"]


def test_branch_managers_see_only_their_team_without_emails(client):
    org = create_org(client)
    north, south = branch(client, org), branch(client, org, "South")
    add(client, org, "buyer@example.com", "branch_manager", north)
    add(client, org, "outsider@example.com", "salesperson", south)
    staff = client.get(f"{BASE}/{org}/staff", headers=headers("buyer")).json()["data"]
    assert [s["user_id"] for s in staff] == [2] and "email" not in staff[0]


@pytest.mark.parametrize("role", ["owner", "admin"])
def test_org_wide_roles_never_tied_to_a_branch(client, role):
    org = create_org(client)
    north = branch(client, org)
    response = add(client, org, "buyer@example.com", role, north)
    assert response.status_code == 201 and response.json()["branch_id"] is None
