"""Notification centre: created by triggers, private to each user, merged while unread."""

from sqlalchemy import text

from conftest import headers

LIST = "/api/v1/notifications"


def notes(client, who):
    return client.get(LIST, headers=headers(who)).json()


def test_offer_flow_notifies_the_other_party(client):
    # Fixture: buyer (2) has offer 1 on seller's (1) vehicle 1, pending the seller.
    assert client.post("/api/v1/deals/offers/1/respond", headers=headers("seller"),
                       json={"action": "counter", "amount_nzd": 24000}).status_code == 200
    buyer = notes(client, "buyer")
    assert buyer["unread"] == 1
    first = buyer["data"][0]
    assert first["kind"] == "counter" and "$24,000" in first["title"] and first["link"] == "/offers?offer=1"
    # The actor isn't notified about their own counter-offer.
    assert not [n for n in notes(client, "seller")["data"] if n["kind"] == "counter"]
    client.post("/api/v1/deals/offers/1/respond", headers=headers("buyer"), json={"action": "accept"})
    assert notes(client, "seller")["data"][0]["kind"] == "accepted"


def test_messages_merge_per_conversation_and_hide_text(client):
    for body in ("First private note", "Second private note"):
        assert client.post("/api/v1/messages/conversations/1/messages", headers=headers("buyer"),
                           json={"message": body}).status_code in (200, 201)
    seller = notes(client, "seller")
    messages = [n for n in seller["data"] if n["kind"] == "message"]
    assert len(messages) == 1  # merged while unread
    assert "private note" not in (messages[0]["title"] + messages[0]["body"]).lower()
    assert messages[0]["link"] == "/messages?conversation=1"


def test_price_drop_notifies_watchers_not_owner(client, db):
    db.execute(text("UPDATE vehicles SET price_nzd = 22000 WHERE id = 1"))
    db.commit()
    buyer = notes(client, "buyer")  # fixture: buyer watches vehicle 1
    drop = [n for n in buyer["data"] if n["kind"] == "price_drop"]
    assert drop and "$22,000" in drop[0]["title"] and "$25,000" in drop[0]["body"]
    assert not [n for n in notes(client, "seller")["data"] if n["kind"] == "price_drop"]
    db.execute(text("UPDATE vehicles SET price_nzd = 30000 WHERE id = 1"))  # a rise doesn't notify
    db.commit()
    assert len([n for n in notes(client, "buyer")["data"] if n["kind"] == "price_drop"]) == 1


def test_expiry_notifies_both_sides(client, db):
    db.execute(text("UPDATE vehicle_offers SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = 1"))
    db.commit()
    client.get("/api/v1/deals/offers", headers=headers("buyer"))  # sweep
    assert notes(client, "buyer")["data"][0]["kind"] == "expired"
    assert notes(client, "seller")["data"][0]["kind"] == "expired"


def test_mark_read_only_touches_own_notifications(client, db):
    client.post("/api/v1/deals/offers/1/respond", headers=headers("seller"), json={"action": "counter", "amount_nzd": 24000})
    note_id = notes(client, "buyer")["data"][0]["id"]
    # Another user can't mark it read.
    client.post(f"{LIST}/read", headers=headers("outsider"), json={"ids": [note_id]})
    assert notes(client, "buyer")["unread"] == 1
    assert client.post(f"{LIST}/read", headers=headers("buyer"), json={"ids": [note_id]}).json()["unread"] == 0
    assert client.get(f"{LIST}/unread", headers=headers("buyer")).json() == {"unread": 0}


def test_requires_sign_in_and_origin(client):
    assert client.get(LIST, headers=headers()).status_code == 401
    assert client.post(f"{LIST}/read", headers={"Origin": "https://evil.example"}, json={"all": True}).status_code == 403
    assert client.post(f"{LIST}/read", headers=headers("buyer"), json={"all": True, "admin": 1}).status_code == 422
