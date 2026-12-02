from conftest import headers

URL = "/api/v1/cars/{}/report"


def report(client, car=3, who="buyer", **body):
    return client.post(URL.format(car), headers=headers(who) if who else headers(), json={"reason": "misleading", **body})


def test_report_requires_login_and_active_public_listing(client):
    assert report(client, who=None).status_code == 401
    assert report(client, car=2).status_code == 404  # draft
    assert report(client, car=999).status_code == 404


def test_cannot_report_own_listing_or_twice(client):
    assert report(client, car=1, who="seller").status_code == 400  # seller owns vehicle 1
    assert report(client, details="Photos are of a different car").status_code == 201
    assert report(client).status_code == 409


def test_report_input_is_validated(client):
    assert report(client, reason="spam-everything").status_code == 422
    assert report(client, details="x" * 1001).status_code == 422
    assert report(client, extra=True).status_code == 422


def test_report_rejects_foreign_origin(client):
    response = client.post(URL.format(3), headers={**headers("buyer"), "Origin": "https://evil.example"}, json={"reason": "scam"})
    assert response.status_code == 403


def test_admin_queue_hides_reporter_and_reviews_once(client):
    report(client, reason="already_sold")
    assert client.get("/api/v1/admin/reports", headers=headers("buyer")).status_code == 403
    queue = client.get("/api/v1/admin/reports", headers=headers("admin")).json()["reports"]
    assert len(queue) == 1 and queue[0]["reason"] == "already_sold"
    assert "reporter_id" not in queue[0] and "buyer" not in str(queue[0])
    item = queue[0]["id"]
    assert client.patch(f"/api/v1/admin/reports/{item}", headers=headers("buyer"), json={"status": "dismissed"}).status_code == 403
    assert client.patch(f"/api/v1/admin/reports/{item}", headers=headers("admin"), json={"status": "reviewed"}).status_code == 200
    assert client.patch(f"/api/v1/admin/reports/{item}", headers=headers("admin"), json={"status": "reviewed"}).status_code == 404
    assert client.get("/api/v1/admin/reports", headers=headers("admin")).json()["reports"] == []
    # After review, the same person may report again if the problem returns.
    assert report(client).status_code == 201
