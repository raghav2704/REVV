"""Offers expire when the other side doesn't respond in time; expired ones can be reopened."""

from sqlalchemy import text

from conftest import headers


def make_overdue(db, offer_id=1):
    db.execute(text("UPDATE vehicle_offers SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = :id"), {"id": offer_id})
    db.commit()


def test_new_offers_get_a_deadline(client, db):
    response = client.post("/api/v1/deals/vehicles/3/offers", headers=headers("buyer"), json={"amount_nzd": 20000})
    assert response.status_code == 201
    hours = db.execute(text(
        "SELECT EXTRACT(EPOCH FROM expires_at - NOW()) / 3600 FROM vehicle_offers WHERE id = :id"
    ), {"id": response.json()["offer_id"]}).scalar_one()
    assert 71 < hours <= 72


def test_overdue_offer_cannot_be_accepted(client, db):
    make_overdue(db)
    response = client.post("/api/v1/deals/offers/1/respond", headers=headers("seller"), json={"action": "accept"})
    assert response.status_code == 409 and "expired" in response.json()["detail"]
    assert db.execute(text("SELECT status FROM vehicle_offers WHERE id = 1")).scalar_one() == "expired"


def test_inbox_shows_expired_and_deadline(client, db):
    make_overdue(db)
    offers = client.get("/api/v1/deals/offers", headers=headers("buyer")).json()["data"]
    assert offers[0]["status"] == "expired"
    assert "expires_at" in offers[0]


def test_counter_resets_the_window(client, db):
    db.execute(text("UPDATE vehicle_offers SET expires_at = NOW() + INTERVAL '1 hour' WHERE id = 1"))
    db.commit()
    response = client.post("/api/v1/deals/offers/1/respond", headers=headers("seller"), json={"action": "counter", "amount_nzd": 24000})
    assert response.status_code == 200
    hours = db.execute(text("SELECT EXTRACT(EPOCH FROM expires_at - NOW()) / 3600 FROM vehicle_offers WHERE id = 1")).scalar_one()
    assert hours > 70


def test_buyer_can_reopen_after_expiry_with_history_kept(client, db):
    make_overdue(db)
    client.get("/api/v1/deals/offers", headers=headers("buyer"))  # sweep marks it expired
    response = client.post("/api/v1/deals/vehicles/1/offers", headers=headers("buyer"), json={"amount_nzd": 21000})
    assert response.status_code == 201 and response.json()["reopened"] is True
    row = db.execute(text("SELECT status, current_amount_nzd FROM vehicle_offers WHERE id = 1")).mappings().one()
    assert row["status"] == "pending_seller" and row["current_amount_nzd"] == 21000
    events = db.execute(text("SELECT COUNT(*) FROM vehicle_offer_events WHERE offer_id = 1")).scalar_one()
    assert events == 2  # original offer + the reopening offer


def test_open_negotiations_still_block_duplicates(client):
    response = client.post("/api/v1/deals/vehicles/1/offers", headers=headers("buyer"), json={"amount_nzd": 21000})
    assert response.status_code == 409


def test_database_refuses_pending_offers_without_deadline(db):
    import pytest
    from sqlalchemy.exc import IntegrityError
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE vehicle_offers SET expires_at = NULL WHERE id = 1"))
        db.flush()
    db.rollback()
