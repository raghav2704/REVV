"""Blocking and message spam limits."""

from sqlalchemy import text

from conftest import headers

SEND = "/api/v1/messages/conversations/1/messages"
BLOCKS = "/api/v1/messages/blocks"


def send(client, who, body="Hello"):
    return client.post(SEND, headers=headers(who), json={"message": body})


def test_blocked_person_cannot_message_or_offer(client, db):
    # Fixture: conversation 1 is between buyer (2) and seller (1) about vehicle 1.
    assert client.post(BLOCKS, headers=headers("seller"), json={"user_id": 2}).status_code == 201
    response = send(client, "buyer")
    assert response.status_code == 403 and "can't message" in response.json()["detail"]
    # The blocker is told to unblock first.
    assert send(client, "seller").status_code == 409
    # No new offers on the blocker's listings either.
    db.execute(text("DELETE FROM vehicle_offers WHERE id = 1"))
    db.commit()
    assert client.post("/api/v1/deals/vehicles/1/offers", headers=headers("buyer"), json={"amount_nzd": 20000}).status_code == 403
    # Unblocking restores messaging.
    assert client.delete(f"{BLOCKS}/2", headers=headers("seller")).status_code == 200
    assert send(client, "buyer").status_code in (200, 201)


def test_conversation_view_reports_block_state(client):
    client.post(BLOCKS, headers=headers("seller"), json={"user_id": 2})
    seen_by_seller = client.get("/api/v1/messages/conversations/1", headers=headers("seller")).json()["conversation"]
    seen_by_buyer = client.get("/api/v1/messages/conversations/1", headers=headers("buyer")).json()["conversation"]
    assert seen_by_seller["block_state"] == "blocked_by_me"
    assert seen_by_buyer["block_state"] == "blocked_by_them"
    assert client.get(BLOCKS, headers=headers("seller")).json()["data"][0]["user_id"] == 2


def test_can_only_block_people_you_talked_to(client):
    # Outsider (3) shares no conversation with buyer (2): looks the same as a missing user.
    assert client.post(BLOCKS, headers=headers("outsider"), json={"user_id": 2}).status_code == 404
    assert client.post(BLOCKS, headers=headers("outsider"), json={"user_id": 99999}).status_code == 404
    assert client.post(BLOCKS, headers=headers("buyer"), json={"user_id": 2}).status_code == 404  # not yourself
    assert client.post(BLOCKS, headers={"Origin": "https://evil.example"}, json={"user_id": 2}).status_code == 403


def test_five_unanswered_messages_then_wait(client):
    statuses = [send(client, "buyer", f"msg {n}").status_code for n in range(6)]
    # The fixture already has one unanswered buyer message, so the 5th new one is refused.
    assert statuses.count(429) >= 1 and statuses[0] in (200, 201)
    assert send(client, "seller", "Reply").status_code in (200, 201)
    assert send(client, "buyer", "Thanks").status_code in (200, 201)
