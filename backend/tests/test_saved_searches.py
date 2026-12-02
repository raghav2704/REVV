from app.models import Vehicle
from conftest import headers

URL = "/api/v1/saved-searches"


def save(client, who="buyer", query="max=30000&body=Sedan", name="Sedans"):
    return client.post(URL, headers=headers(who) if who else headers(), json={"name": name, "query": query})


def test_requires_login_and_valid_structured_query(client):
    assert save(client, who=None).status_code == 401
    assert save(client, query="body=Sedan").status_code == 422  # no budget
    assert save(client, query="max=30000&must=body_type").status_code == 422  # mandatory without value
    assert save(client, query="max=30000&body=Spaceship").status_code == 422
    assert client.post(URL, headers=headers("buyer"), json={"name": "x", "query": "max=1", "extra": 1}).status_code == 422


def test_new_matches_count_only_later_listings_and_reset_on_seen(client, db):
    created = save(client)
    assert created.status_code == 201
    first = client.get(URL, headers=headers("buyer")).json()["searches"][0]
    assert first["new_matches"] == 0
    db.add(Vehicle(id=50, owner_id=1, make="Kia", model="K5", year=2023, price_nzd=28000,
                   mileage_km=1000, location="Auckland", listing_status="active", body_type="Sedan",
                   fuel_type="Petrol", transmission="Automatic"))
    db.add(Vehicle(id=51, owner_id=1, make="Kia", model="K5", year=2023, price_nzd=45000,
                   mileage_km=1000, location="Auckland", listing_status="active", body_type="Sedan",
                   fuel_type="Petrol", transmission="Automatic"))  # over budget
    db.add(Vehicle(id=52, owner_id=1, make="Kia", model="K5", year=2023, price_nzd=20000,
                   mileage_km=1000, location="Auckland", listing_status="draft", body_type="Sedan",
                   fuel_type="Petrol", transmission="Automatic"))  # not public
    db.commit()
    assert client.get(URL, headers=headers("buyer")).json()["searches"][0]["new_matches"] == 1
    search_id = created.json()["id"]
    assert client.post(f"{URL}/{search_id}/seen", headers=headers("buyer")).status_code == 200
    assert client.get(URL, headers=headers("buyer")).json()["searches"][0]["new_matches"] == 0


def test_saved_searches_are_private_to_their_owner(client):
    search_id = save(client).json()["id"]
    assert client.get(URL, headers=headers("outsider")).json()["searches"] == []
    assert client.post(f"{URL}/{search_id}/seen", headers=headers("outsider")).status_code == 404
    assert client.delete(f"{URL}/{search_id}", headers=headers("outsider")).status_code == 404
    assert client.delete(f"{URL}/{search_id}", headers=headers("buyer")).status_code == 200
    assert client.get(URL, headers=headers("buyer")).json()["searches"] == []


def test_foreign_origin_rejected(client):
    response = client.post(URL, headers={**headers("buyer"), "Origin": "https://evil.example"},
                           json={"name": "x", "query": "max=30000"})
    assert response.status_code == 403
