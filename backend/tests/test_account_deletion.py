"""Delete my account: anonymised, signed out, listings withdrawn, others' history kept."""

from sqlalchemy import text

from app.models import Vehicle, VehicleImage
from conftest import PASSWORD, headers

URL = "/api/v1/account/delete"


def test_requires_sign_in_password_and_confirmation(client):
    assert client.post(URL, headers=headers(), json={"password": PASSWORD, "confirm": "DELETE"}).status_code == 401
    assert client.post(URL, headers=headers("seller"), json={"password": "wrong-pass-1", "confirm": "DELETE"}).status_code == 403
    assert client.post(URL, headers=headers("seller"), json={"password": PASSWORD, "confirm": "yes"}).status_code == 422
    assert client.post(URL, headers={"Origin": "https://evil.example"}, json={"password": PASSWORD, "confirm": "DELETE"}).status_code == 403


def test_deletion_anonymises_and_cleans_up(client, db, tmp_path):
    # Seller (user 1) owns vehicle 1 (active) and draft 2 with a photo; buyer has a conversation and offer on vehicle 1.
    db.execute(text("INSERT INTO saved_searches (user_id, name, query) VALUES (1, 'mine', 'max=30000')"))
    db.execute(text("UPDATE vehicles SET description = 'Call me on 021 000 0000' WHERE id = 1"))
    db.commit()
    before_photo = db.get(VehicleImage, 1)
    assert before_photo is not None
    response = client.post(URL, headers=headers("seller"), json={"password": PASSWORD, "confirm": "DELETE"})
    assert response.status_code == 200
    db.expire_all()
    user = db.execute(text("SELECT full_name, email, deleted_at FROM users WHERE id = 1")).mappings().one()
    assert user["full_name"] == "Deleted user" and user["email"].endswith("@deleted.invalid") and user["deleted_at"]
    # Signed out everywhere and can't sign in again.
    assert client.get("/api/v1/auth/me", headers=headers("seller")).status_code == 401
    assert client.post("/api/v1/auth/login", headers=headers(), json={"email": "seller@example.com", "password": PASSWORD}).status_code == 401
    # Listings withdrawn and stripped of personal fields; photos removed.
    car = db.get(Vehicle, 1)
    assert car.listing_status == "withdrawn" and car.description is None and car.vin is None and car.registration_plate is None
    assert db.get(VehicleImage, 1) is None
    assert db.execute(text("SELECT COUNT(*) FROM saved_searches WHERE user_id = 1")).scalar() == 0
    # The buyer's conversation and offer history survive.
    assert db.execute(text("SELECT COUNT(*) FROM conversations WHERE id = 1")).scalar() == 1
    assert db.execute(text("SELECT COUNT(*) FROM vehicle_offers WHERE id = 1")).scalar() == 1


def test_admins_cannot_delete_themselves_here(client):
    response = client.post(URL, headers=headers("admin"), json={"password": PASSWORD, "confirm": "DELETE"})
    assert response.status_code == 409
