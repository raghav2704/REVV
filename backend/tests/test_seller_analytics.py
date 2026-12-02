"""Seller analytics and seller AI tools: view recording and de-duplication,
ownership/IDOR, metric accuracy, the comparables threshold, and the description
writer's Claude path (fake client, no network) and rules fallback."""

from datetime import date, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import text

from app.ai import listing_writer
from app.ai import usage as usage_module
from app.ai.client import ClaudeUnavailable
from app.analytics import pricing
from conftest import headers
from test_advisor import FakeClaude, ai_settings, response, text_block

BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"
ANALYTICS = "/api/v1/seller/analytics"


def browser(who=None, agent=BROWSER, **extra):
    return {**headers(who), "User-Agent": agent, **extra}


def view(client, car=1, who="buyer", agent=BROWSER):
    return client.post(f"/api/v1/deals/vehicles/{car}/view", headers=browser(who, agent))


def listing(client, car=1, who="seller"):
    data = client.get(ANALYTICS, headers=headers(who)).json()
    return data, next(item for item in data["listings"] if item["vehicle_id"] == car)


def add_car(db, car_id, owner=3, status="active", **fields):
    values = dict(make="Toyota", model="Corolla", year=2022, price_nzd=25000, mileage_km=40000, location="Auckland",
                  body_type="Hatchback", fuel_type="Hybrid")
    values.update(fields)
    db.execute(text("""
        INSERT INTO vehicles (id, owner_id, listing_status, make, model, variant, year, price_nzd, mileage_km, location,
                              body_type, fuel_type, description)
        VALUES (:id, :owner, :status, :make, :model, :variant, :year, :price_nzd, :mileage_km, :location,
                :body_type, :fuel_type, :description)
    """), {"id": car_id, "owner": owner, "status": status, "variant": None, "description": None, **values})
    db.commit()


# ---------------------------------------------------------------- views
def test_signed_in_view_counts_once_per_day(client, db):
    assert view(client).json() == {"ok": True, "counted": True}
    assert view(client).json()["counted"] is False
    assert db.execute(text("SELECT COUNT(*) FROM vehicle_view_events WHERE vehicle_id = 1")).scalar_one() == 1


def test_owner_and_bot_views_never_count(client, db):
    assert view(client, who="seller").json()["counted"] is False
    for agent in ("", "curl/8.4.0", "Mozilla/5.0 (compatible; Googlebot/2.1)", "Mozilla/5.0 HeadlessChrome/120.0"):
        assert view(client, who=None, agent=agent).json()["counted"] is False
    prefetch = client.post("/api/v1/deals/vehicles/1/view", headers=browser(None, **{"Sec-Purpose": "prefetch"}))
    assert prefetch.json()["counted"] is False
    assert db.execute(text("SELECT COUNT(*) FROM vehicle_view_events")).scalar_one() == 0
    assert db.execute(text("SELECT COUNT(*) FROM vehicle_anon_view_events")).scalar_one() == 0


def test_anonymous_view_is_deduplicated_and_stores_no_address(client, db):
    assert view(client, who=None).json()["counted"] is True
    assert view(client, who=None).json()["counted"] is False
    # A different browser on the same address is a different visitor.
    assert view(client, who=None, agent=BROWSER.replace("18.0", "17.0")).json()["counted"] is True
    rows = db.execute(text("SELECT * FROM vehicle_anon_view_events")).mappings().all()
    assert len(rows) == 2
    for row in rows:
        assert set(row.keys()) == {"vehicle_id", "visitor_hash", "viewed_on", "created_at"}
        assert len(row["visitor_hash"]) == 64 and "testclient" not in row["visitor_hash"]
    assert db.execute(text("SELECT COUNT(*) FROM analytics_daily_salts")).scalar_one() == 1


def test_old_salts_are_deleted(client, db):
    db.execute(text("INSERT INTO analytics_daily_salts VALUES (CURRENT_DATE - 5, decode(repeat('ab', 32), 'hex'))"))
    db.commit()
    view(client, who=None)
    assert db.execute(text("SELECT COUNT(*) FROM analytics_daily_salts WHERE day < CURRENT_DATE - 3")).scalar_one() == 0


def test_view_requires_allowed_origin_and_public_listing(client):
    foreign = client.post("/api/v1/deals/vehicles/1/view", headers={**browser("buyer"), "Origin": "https://evil.example"})
    assert foreign.status_code == 403
    assert view(client, car=2).status_code == 404  # draft
    assert view(client, car=999).status_code == 404


# ---------------------------------------------------------------- metrics
def test_metrics_are_accurate(client, db):
    view(client)                      # signed-in buyer, today
    view(client, who=None)            # anonymous, today
    view(client, who="outsider")      # another signed-in viewer
    db.execute(text("INSERT INTO vehicle_view_events(vehicle_id, viewer_id, viewed_on) VALUES (1, 2, (NOW() AT TIME ZONE 'Pacific/Auckland')::date - 10)"))
    db.execute(text("INSERT INTO vehicle_anon_view_events(vehicle_id, visitor_hash, viewed_on) VALUES (1, repeat('a', 64), (NOW() AT TIME ZONE 'Pacific/Auckland')::date - 40)"))
    db.execute(text("INSERT INTO vehicle_offers(id, vehicle_id, buyer_id, seller_id, current_amount_nzd, status) VALUES (2, 1, 3, 1, 22000, 'pending_buyer')"))
    db.commit()
    assert client.patch("/api/v1/cars/1", headers=headers("seller"), json={"price_nzd": 24000}).status_code == 200

    data, item = listing(client)
    assert (item["views_7d"], item["views_30d"], item["views_total"]) == (3, 4, 5)
    assert item["views_prev_7d"] == 1  # the view 10 days ago
    assert item["watchers"] == 1 and item["enquiries"] == 1
    assert item["offers"] == 2 and item["offers_awaiting_you"] == 1
    assert item["best_open_offer_nzd"] == 22000
    assert item["offer_rate_pct"] == 40.0
    assert item["price_changes"] == 1 and item["original_price_nzd"] == 25000 and item["price_nzd"] == 24000
    assert item["days_listed"] == 0 and item["days_listed_estimated"] is False
    assert item["listing_status"] == "active"
    # Draft listing is reported but has no days listed.
    _, draft = listing(client, car=2)
    assert draft["days_listed"] is None and draft["photos"] == 1

    kpis = data["kpis"]
    assert kpis["listings"] == 2 and kpis["active_listings"] == 1
    assert kpis["views_7d"] == 3 and kpis["offers"] == 2 and kpis["best_open_offer_nzd"] == 22000
    series = data["series"]
    assert len(series) == 30 and sum(point["views"] for point in series) == 4
    assert series[-1]["date"] == data["today"] and series[-1]["views"] == 3
    assert len(client.get(ANALYTICS + "?days=7", headers=headers("seller")).json()["series"]) == 7


def test_metrics_never_identify_buyers(client):
    view(client)
    body = client.get(ANALYTICS, headers=headers("seller")).text
    assert "buyer@example.com" not in body and "Fictional buyer" not in body
    assert "viewer_id" not in body and "buyer_id" not in body


def test_days_range_is_validated(client):
    assert client.get(ANALYTICS + "?days=365", headers=headers("seller")).status_code == 422
    assert client.get(ANALYTICS + "?days=abc", headers=headers("seller")).status_code == 422


def test_insights_flag_slow_stock_photos_and_offers(client, db):
    db.execute(text("UPDATE vehicles SET listed_at = NOW() - INTERVAL '40 days', listed_at_estimated = TRUE WHERE id = 1"))
    db.execute(text("DELETE FROM vehicle_offers"))
    db.commit()
    kinds = {item["kind"]: item for item in client.get(ANALYTICS, headers=headers("seller")).json()["insights"]}
    assert kinds["slow_moving"]["message"].startswith("At least 40 days listed")
    assert "missing_photos" in kinds and "missing_specs" in kinds
    assert "offer_waiting" not in kinds
    assert "price_position" not in kinds  # only 2 comparables


def test_listed_at_is_stamped_when_published(client, db):
    created = client.post("/api/v1/cars", headers=headers("seller"), json={
        "make": "Mazda", "model": "CX-5", "year": 2020, "price_nzd": 30000, "mileage_km": 50000,
        "location": "Wellington", "listing_status": "draft",
    })
    assert created.status_code == 201, created.text
    car = created.json()["id"]
    assert db.execute(text("SELECT listed_at FROM vehicles WHERE id = :id"), {"id": car}).scalar_one() is None
    db.execute(text("UPDATE vehicles SET listing_status = 'active' WHERE id = :id"), {"id": car})
    row = db.execute(text("SELECT listed_at, listed_at_estimated FROM vehicles WHERE id = :id"), {"id": car}).one()
    assert row.listed_at is not None and row.listed_at_estimated is False


# ---------------------------------------------------------------- authorisation
@pytest.mark.parametrize("path", [
    "/api/v1/seller/listings/{}/analytics",
    "/api/v1/seller/listings/{}/pricing",
])
def test_listing_tools_require_owner_or_admin(client, path):
    assert client.get(path.format(1)).status_code == 401
    assert client.get(path.format(1), headers=headers("outsider")).status_code == 403
    assert client.get(path.format(1), headers=headers("buyer")).status_code == 403
    assert client.get(path.format(4), headers=headers("seller")).status_code == 403  # unowned demo car
    assert client.get(path.format(999), headers=headers("seller")).status_code == 404
    assert client.get(path.format(1), headers=headers("seller")).status_code == 200
    assert client.get(path.format(1), headers=headers("admin")).status_code == 200


def test_portfolio_only_contains_own_listings(client):
    assert client.get(ANALYTICS).status_code == 401
    assert {item["vehicle_id"] for item in client.get(ANALYTICS, headers=headers("outsider")).json()["listings"]} == {3}
    assert client.get(ANALYTICS, headers=headers("buyer")).json()["listings"] == []


def test_description_draft_access_and_origin(client):
    url = "/api/v1/seller/listings/{}/description-draft"
    assert client.post(url.format(1), headers=headers()).status_code == 401
    assert client.post(url.format(1), headers=headers("outsider")).status_code == 403
    assert client.post(url.format(999), headers=headers("seller")).status_code == 404
    assert client.post(url.format(1), headers=headers("seller", origin="https://evil.example")).status_code == 403
    assert client.post(url.format(1), headers=headers("seller"), json={"tone": "poem"}).status_code == 422
    assert client.post(url.format(1), headers=headers("seller"), json={"extra": 1}).status_code == 422
    assert client.post(url.format(1), headers=headers("admin")).status_code == 200


# ---------------------------------------------------------------- pricing
def test_pricing_hidden_below_three_comparables(client, db):
    data = client.get("/api/v1/seller/listings/1/pricing", headers=headers("seller")).json()
    assert data["available"] is False and data["comparable_count"] == 2 and data["estimate"] is True
    assert "low_nzd" not in data and "at least 3" in data["reason"]
    # A demo listing never counts as a comparable for a real listing.
    add_car(db, 50, model="Corolla — DEMO — NOT FOR SALE", description="DEMO — NOT FOR SALE.")
    assert client.get("/api/v1/seller/listings/1/pricing", headers=headers("seller")).json()["available"] is False
    # Inactive listings don't count either.
    add_car(db, 51, status="sold")
    assert client.get("/api/v1/seller/listings/1/pricing", headers=headers("seller")).json()["available"] is False
    add_car(db, 52, price_nzd=27000)
    data = client.get("/api/v1/seller/listings/1/pricing", headers=headers("seller")).json()
    assert data["available"] is True and data["comparable_count"] == 3 and data["basis"] == "same make and model"
    assert data["low_nzd"] <= data["mid_nzd"] <= data["high_nzd"] and data["position"] == "within"
    assert data["uses_demo_listings"] is False and "not a valuation" in data["disclaimer"]
    assert {item["id"] for item in data["comparables"]} == {3, 4, 52}
    assert "owner_id" not in str(data)


def test_price_position_insight_needs_comparables(client, db):
    add_car(db, 52)
    db.execute(text("UPDATE vehicles SET price_nzd = 40000 WHERE id = 1"))
    db.commit()
    insight = next(item for item in client.get(ANALYTICS, headers=headers("seller")).json()["insights"] if item["kind"] == "price_position")
    assert insight["comparable_count"] == 3 and insight["message"].startswith("Estimate: priced")
    assert "above" in insight["message"]


def make(id, **changes):
    values = dict(id=id, make="Toyota", model="Corolla", variant=None, year=2020, mileage_km=60000, price_nzd=20000,
                  body_type="Hatchback", fuel_type="Petrol", description=None)
    values.update(changes)
    return pricing.Listing(**values)


def test_age_and_km_adjustments_move_the_range():
    pool = [make(i) for i in range(2, 6)]
    same = pricing.guidance(make(1), pool)
    newer = pricing.guidance(make(1, year=2022), pool)
    higher_km = pricing.guidance(make(1, mileage_km=120000), pool)
    assert same["mid_nzd"] == 20000
    assert newer["mid_nzd"] > same["mid_nzd"] > higher_km["mid_nzd"]
    assert any("newer" in reason for reason in newer["reasons"])
    assert any("more than their average" in reason for reason in higher_km["reasons"])


def test_comparables_widen_by_tier_and_demo_subject_may_use_demos():
    pool = [make(2, model="Yaris"), make(3, model="Yaris"), make(4, make="Mazda", model="3"), make(5, make="Ford", model="Ranger", body_type="Ute")]
    result = pricing.guidance(make(1), pool)
    assert result["available"] is True and result["basis"] == "same body type and fuel type"
    assert result["comparable_count"] == 3
    demo_pool = [make(i, model="Corolla — DEMO — NOT FOR SALE", description="DEMO — NOT FOR SALE") for i in range(2, 5)]
    assert pricing.guidance(make(1), demo_pool)["available"] is False
    demo_subject = make(1, model="Corolla — DEMO — NOT FOR SALE", description="DEMO — NOT FOR SALE")
    assert pricing.guidance(demo_subject, demo_pool)["uses_demo_listings"] is True


# ---------------------------------------------------------------- description writer
@pytest.fixture
def writer(monkeypatch):
    def install(*responses, error=None, **setting_changes):
        fake = FakeClaude(*responses, error=error)
        configured = ai_settings(**setting_changes)
        monkeypatch.setattr(listing_writer, "settings", lambda: configured)
        monkeypatch.setattr(usage_module, "settings", lambda: configured)
        monkeypatch.setattr(listing_writer, "claude_client", lambda: fake)
        return fake
    return install


def draft(client, who="seller", **body):
    return client.post("/api/v1/seller/listings/1/description-draft", headers=headers(who), json=body or None)


def complete_listing(db):
    db.execute(text("""
        UPDATE vehicles SET variant = 'GX', body_type = 'Hatchback', fuel_type = 'Hybrid', transmission = 'CVT',
               engine_cc = 1800, seats = 5, exterior_colour = 'White', vehicle_origin = 'NZ New',
               wof_expiry = :future, description = 'Original seller text.'
        WHERE id = 1
    """), {"future": date.today() + timedelta(days=200)})
    db.commit()


def test_rules_draft_is_grounded_and_not_saved(client, db, monkeypatch):
    def unavailable():
        raise ClaudeUnavailable("off")
    monkeypatch.setattr(listing_writer, "claude_client", unavailable)
    complete_listing(db)
    data = draft(client).json()
    assert data["provider"] == "rules" and data["notice"] is None and data["review_required"] is True
    text_ = data["draft"]
    assert "2022 Toyota Corolla GX hatchback in white" in text_ and "40,000 km" in text_
    assert "1.8-litre hybrid engine" in text_ and "NZ New." in text_ and "WOF until" in text_
    assert "PRIVATE" not in text_ and "ABCDEFGH" not in text_ and "$" not in text_
    assert listing_writer.grounding_problems(text_, listing_writer.facts_for(SimpleNamespace(**dict(db.execute(text("SELECT * FROM vehicles WHERE id = 1")).mappings().one())))) == []
    assert "drivetrain" in data["missing_fields"]
    # Drafting never changes the listing.
    assert db.execute(text("SELECT description FROM vehicles WHERE id = 1")).scalar_one() == "Original seller text."


def test_claude_draft_used_when_grounded(client, db, writer):
    complete_listing(db)
    fake = writer(response("end_turn", text_block("A 2022 Toyota Corolla GX hatchback in white with 40,000 km. It has a 1.8-litre hybrid engine.")))
    data = draft(client, tone="short").json()
    assert data["provider"] == "claude" and data["draft"].startswith("A 2022 Toyota Corolla")
    request = fake.requests[0]
    sent = str(request["messages"])
    assert "ABCDEFGH123456789" not in sent and "PRIVATE" not in sent and "25000" not in sent
    assert "Original seller text" not in sent
    assert request["model"] == "claude-opus-5-5" and request["fallbacks"] == "default"
    assert db.execute(text("SELECT requests FROM ai_usage_daily")).scalar_one() == 1


@pytest.mark.parametrize("reply", [
    "A 2022 Toyota Corolla with 40,000 km and a full service history.",
    "A 2019 Toyota Corolla with 40,000 km.",
    "A 2022 Toyota Corolla with 40,000 km, yours for $25,000.",
])
def test_ungrounded_claude_draft_falls_back_to_rules(client, db, writer, reply):
    writer(response("end_turn", text_block(reply)))
    data = draft(client).json()
    assert data["provider"] == "rules" and "accuracy check" in data["notice"]
    assert reply not in data["draft"]


def test_refusal_error_and_budget_fall_back(client, db, writer):
    writer(SimpleNamespace(stop_reason="refusal", content=[], usage=response("end_turn").usage, _request_id="r"))
    assert draft(client).json()["provider"] == "rules"
    writer(error=RuntimeError("provider down"))
    assert "unavailable" in draft(client).json()["notice"]
    fake = writer(daily_budget_usd=0)
    data = draft(client).json()
    assert data["provider"] == "rules" and "limit" in data["notice"] and fake.requests == []


def test_expired_wof_is_left_out_with_a_warning(client, db, monkeypatch):
    monkeypatch.setattr(listing_writer, "claude_client", lambda: (_ for _ in ()).throw(ClaudeUnavailable("off")))
    db.execute(text("UPDATE vehicles SET wof_expiry = CURRENT_DATE - 3 WHERE id = 1"))
    db.commit()
    data = draft(client).json()
    assert "WOF" not in data["draft"] and any("WOF" in warning for warning in data["warnings"])


def test_demo_listing_draft_keeps_not_for_sale_notice(client, db, monkeypatch):
    monkeypatch.setattr(listing_writer, "claude_client", lambda: (_ for _ in ()).throw(ClaudeUnavailable("off")))
    db.execute(text("UPDATE vehicles SET model = 'Corolla — DEMO — NOT FOR SALE', drivetrain = 'RWD', description = 'DEMO — NOT FOR SALE.' WHERE id = 1"))
    db.commit()
    data = draft(client).json()
    assert data["draft"].startswith("DEMO — NOT FOR SALE.")
    assert "rear-wheel drive" in data["draft"] and "Corolla — DEMO" not in data["draft"]
