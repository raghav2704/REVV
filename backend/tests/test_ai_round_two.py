"""Round two: ask-your-dashboard, smarter comparisons, sparkline data and the
finder interpreter's spend metering. Fake Claude only, no network."""

from types import SimpleNamespace

import pytest
from sqlalchemy import text

from app.ai import metered
from app.ai import usage as usage_module
from app.ai.dashboard_qa import rules_answer
from app.recommendations.interpreter import ClaudePreferenceInterpreter, RuleBasedPreferenceInterpreter
from conftest import headers
from test_advisor import ai_settings
from test_ai_dealer_features import claude, claude_off_by_default, reply_text  # noqa: F401 (fixtures)
from test_seller_analytics import add_car, view

ASK = "/api/v1/seller/ask"
COMPARE = "/api/v1/cars/compare-insight"


# ------------------------------------------------------------ access control
def test_new_routes_need_session_and_origin(client):
    assert client.post(ASK, headers=headers(), json={"question": "most views?"}).status_code == 401
    assert client.post(COMPARE, headers=headers(), json={"vehicle_ids": [1, 3]}).status_code == 401
    bad = headers("seller", origin="https://evil.example")
    assert client.post(ASK, headers=bad, json={"question": "most views?"}).status_code == 403
    assert client.post(COMPARE, headers=bad, json={"vehicle_ids": [1, 3]}).status_code == 403


def test_dashboard_answers_only_from_own_listings(client, db):
    add_car(db, 50, owner=3, model="Hilux")  # someone else's car with lots of views
    for _ in range(3):
        db.execute(text("INSERT INTO vehicle_anon_view_events (vehicle_id, visitor_hash, viewed_on) VALUES (50, md5(random()::text) || md5(random()::text), CURRENT_DATE)"))
    db.commit()
    body = client.post(ASK, headers=headers("seller"), json={"question": "Which car has the most views this week?"}).json()
    assert {row["vehicle_id"] for row in body["rows"]} <= {1}
    assert "Hilux" not in body["answer"]


def test_compare_visibility_and_validation(client):
    assert client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 2]}).status_code == 404  # 2 is a draft
    assert client.post(COMPARE, headers=headers("seller"), json={"vehicle_ids": [1, 2]}).status_code == 200  # own draft
    assert client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1]}).status_code == 422
    assert client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 1]}).status_code == 422
    assert client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 3, 4, 1]}).status_code == 422
    assert client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 3], "years": 9}).status_code == 422


def test_dashboard_ask_rate_limit(client):
    codes = [client.post(ASK, headers=headers("seller"), json={"question": "most views?"}).status_code for _ in range(21)]
    assert codes[-1] == 429 and set(codes[:20]) == {200}


# ------------------------------------------------------------ dashboard rules
def _item(vid, **changes):
    base = dict(vehicle_id=vid, title=f"Car {vid}", is_demo=False, listing_status="active", price_nzd=20000 + vid,
                views_7d=0, views_30d=0, watchers=0, enquiries=0, offers=0, offers_awaiting_you=0, best_open_offer_nzd=None,
                days_listed=5, days_listed_estimated=False, photos=8, missing_specs=[], price_position=None)
    return {**base, **changes}


ITEMS = [
    _item(1, views_7d=40, watchers=3, enquiries=2, days_listed=50),
    _item(2, views_7d=12, watchers=0, enquiries=0, days_listed=9, photos=1),
    _item(3, views_7d=25, watchers=1, enquiries=1, offers_awaiting_you=2, best_open_offer_nzd=18000,
          price_position={"available": True, "position": "above", "difference_pct": 11.0, "comparable_count": 4}),
    _item(4, listing_status="draft", views_7d=999),
]


@pytest.mark.parametrize("question,intent,first", [
    ("Which car has the most views this week?", "rank", 1),
    ("Which listing has the fewest views?", "rank", 2),
    ("What's been listed the longest?", "rank", 1),
    ("Which cars are overpriced?", "above_market", 3),
    ("How many offers are waiting for me?", "offers_waiting", 3),
    ("Which cars have no enquiries?", "zero", 2),
    ("Which listings need fixing?", "thin_listings", 2),
])
def test_dashboard_rules_intents(question, intent, first):
    result = rules_answer(question, ITEMS, {})
    assert result.intent == intent
    assert result.rows[0]["vehicle_id"] == first
    assert all(row["vehicle_id"] != 4 for row in result.rows)  # drafts never counted


def test_dashboard_rules_totals_and_unknown():
    total = rules_answer("How many views in total?", ITEMS, {})
    assert total.intent == "total" and "77 views" in total.text
    unknown = rules_answer("What's the weather like?", ITEMS, {})
    assert unknown.intent is None and "Try" in unknown.text and unknown.rows == []


def test_dashboard_claude_grounding(client, claude):
    claude(reply_text("Your 2022 Toyota Corolla had 500 views."))
    body = client.post(ASK, headers=headers("seller"), json={"question": "Which car has the most views?"}).json()
    assert body["provider"] == "rules" and body["notice"]
    fake = claude(reply_text("The 2022 Toyota Corolla is your only active listing, with 1 offer waiting for your reply."))
    body = client.post(ASK, headers=headers("seller"), json={"question": "How many offers are waiting?"}).json()
    assert body["provider"] == "claude"
    sent = fake.requests[0]["messages"][0]["content"][0]["text"]
    assert "PRIVATE" not in sent and "ABCDEFGH" not in sent and "<question>" in sent


# ------------------------------------------------------------ comparisons
def test_compare_rules(client, db):
    add_car(db, 51, owner=3, year=2019, price_nzd=18000, mileage_km=90000, fuel_type="Petrol", body_type="Sedan")
    body = client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 51], "km_per_year": 15000, "years": 2}).json()
    assert body["provider"] == "rules"
    cars = {car["vehicle_id"]: car for car in body["cars"]}
    leaders = {item["measure"]: item for item in body["leaders"]}
    assert leaders["price_nzd"]["vehicle_ids"] == [51]
    assert leaders["odometer_km"]["vehicle_ids"] == [1]
    assert leaders["year"]["vehicle_ids"] == [1]
    assert "seats" not in leaders  # unknown for both
    assert cars[1]["cost_per_year_nzd"] > 0 and body["years"] == 2
    assert "WOF expiry not recorded." in cars[1]["watch_outs"]
    assert "pre-purchase inspection" in body["summary"]
    assert "PRIVATE" not in str(body) and "ABCDEFGH" not in str(body)


def test_compare_demo_and_claude_grounding(client, db, claude):
    add_car(db, 52, owner=3, description="DEMO — NOT FOR SALE.")
    claude(reply_text("The 2022 Toyota Corolla is the better car and a great deal."))
    body = client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 52]}).json()
    assert body["provider"] == "rules" and "not for sale" in body["summary"]
    claude(reply_text("Both are 2022 Toyota Corollas with similar estimated costs; check the WOF and history of each."))
    body = client.post(COMPARE, headers=headers("buyer"), json={"vehicle_ids": [1, 52]}).json()
    assert body["provider"] == "claude" and body["summary"].lower().startswith("2022 toyota corolla is a demonstration")


# ------------------------------------------------------------ sparklines
def test_sparkline_series(client):
    view(client)
    item = next(i for i in client.get("/api/v1/seller/analytics?days=7", headers=headers("seller")).json()["listings"] if i["vehicle_id"] == 1)
    assert len(item["views_daily_14d"]) == 14 and item["views_daily_14d"][-1] == 1 and sum(item["views_daily_14d"]) == 1


# ------------------------------------------------------------ finder spend metering
def test_metered_interpreter_respects_cap_and_records(db, monkeypatch):
    configured = ai_settings(daily_budget_usd=1.0)
    monkeypatch.setattr(metered, "settings", lambda: configured)
    monkeypatch.setattr(usage_module, "settings", lambda: configured)
    interpreter, note = metered.metered_interpreter(db)
    assert isinstance(interpreter, ClaudePreferenceInterpreter) and note is None
    usage = SimpleNamespace(input_tokens=1000, output_tokens=100, cache_read_input_tokens=0, cache_creation_input_tokens=0)
    interpreter.usage_hook(usage)
    assert db.execute(text("SELECT requests FROM ai_usage_daily WHERE day = :d"), {"d": usage_module.today()}).scalar_one() == 1
    db.execute(text("UPDATE ai_usage_daily SET cost_usd = 5 WHERE day = :d"), {"d": usage_module.today()})
    db.commit()
    interpreter, note = metered.metered_interpreter(db)
    assert isinstance(interpreter, RuleBasedPreferenceInterpreter) and "limit" in note


def test_metered_interpreter_off_by_default(db):
    interpreter, note = metered.metered_interpreter(db)
    assert isinstance(interpreter, RuleBasedPreferenceInterpreter) and note is None
