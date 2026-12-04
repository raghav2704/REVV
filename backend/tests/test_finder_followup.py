"""Conversational follow-ups and result insights for the Smart Car Finder."""

from types import SimpleNamespace

import pytest

from app.recommendations.followup import apply_follow_up
from app.recommendations.insights import compare, highlights, summarise
from app.recommendations.schemas import FinderRequest
from conftest import headers

FOLLOW_UP = "/api/v1/recommendations/follow-up"


def labels(outcome):
    return [change["label"] for change in outcome.changes]


def base(**values):
    return FinderRequest(**{"max_budget": 40000, **values})


# ---------------------------------------------------------------- follow-ups
def test_cheaper_lowers_budget_by_about_15_percent_and_reports_it():
    outcome = apply_follow_up(base(), "cheaper please")
    assert outcome.preferences["max_budget"] == 34000
    assert labels(outcome) == ["Maximum budget lowered to $34,000 (was $40,000)"]


def test_explicit_amount_beats_relative_word():
    outcome = apply_follow_up(base(), "cheaper, under $28k")
    assert outcome.preferences["max_budget"] == 28000


def test_cheaper_to_run_is_running_costs_not_price():
    outcome = apply_follow_up(base(), "something cheaper to run")
    assert outcome.preferences["max_budget"] == 40000
    assert outcome.preferences["priorities"]["efficiency"] == 3


def test_newer_and_lower_km_use_the_cars_shown_when_unset():
    outcome = apply_follow_up(base(), "newer with lower km", [2019, 2021, 2022], [60000, 80000])
    assert outcome.preferences["min_year"] == 2022
    assert outcome.preferences["max_mileage"] == 52000


def test_newer_steps_an_existing_year_up():
    outcome = apply_follow_up(base(min_year=2020), "newer")
    assert outcome.preferences["min_year"] == 2021
    assert "(was 2020)" in labels(outcome)[0]


def test_negations_become_exclusions_and_drop_conflicts():
    outcome = apply_follow_up(base(makes=["BMW", "Audi"], fuel_type="Diesel"), "no BMW and no diesel")
    prefs = outcome.preferences
    assert prefs["exclude_makes"] == ["BMW"] and prefs["makes"] == ["Audi"]
    assert prefs["exclude_fuels"] == ["Diesel"] and prefs["fuel_type"] is None


def test_new_make_replaces_unless_additive():
    assert apply_follow_up(base(makes=["BMW"]), "show me Toyota instead").preferences["makes"] == ["Toyota"]
    assert apply_follow_up(base(makes=["BMW"]), "also Audi").preferences["makes"] == ["BMW", "Audi"]


def test_choosing_an_excluded_make_unexcludes_it():
    outcome = apply_follow_up(base(exclude_makes=["Toyota"]), "Toyota")
    assert outcome.preferences["makes"] == ["Toyota"]
    assert outcome.preferences["exclude_makes"] == []


def test_clearing_phrases_and_mandatory_cleanup():
    current = base(location="Auckland", body_type="SUV", makes=["Mazda"], mandatory=["location", "body_type"])
    outcome = apply_follow_up(current, "anywhere, any make")
    prefs = outcome.preferences
    assert prefs["location"] is None and prefs["makes"] == []
    assert prefs["mandatory"] == ["body_type"]


def test_reset_keeps_budget_only():
    outcome = apply_follow_up(base(makes=["BMW"], min_year=2020, priorities={"luxury": 3}), "start over")
    prefs = outcome.preferences
    assert prefs["max_budget"] == 40000
    assert prefs["makes"] == [] and prefs["min_year"] is None and prefs["priorities"] == {}


def test_unsupported_and_unrecognised_change_nothing():
    outcome = apply_follow_up(base(), "with a sunroof")
    assert outcome.changes == []
    assert any("Not applied" in note for note in outcome.notes)
    assert apply_follow_up(base(), "hmm").changes == []


def test_cheaper_drops_a_minimum_above_the_new_maximum():
    outcome = apply_follow_up(base(min_budget=38000), "cheaper")
    assert outcome.preferences["min_budget"] is None


def test_follow_up_endpoint_folds_description_then_applies(client):
    response = client.post(
        FOLLOW_UP,
        headers=headers(),
        json={"text": "anywhere, no diesel", "current": {"max_budget": 30000, "text": "sedan in Auckland"}},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["understood"] is True
    prefs = data["preferences"]
    assert prefs["body_type"] == "Sedan"  # kept from the description
    assert prefs["location"] is None  # "anywhere" wins over the description
    assert prefs["exclude_fuels"] == ["Diesel"]


def test_follow_up_endpoint_validates_input(client):
    too_long = client.post(FOLLOW_UP, headers=headers(), json={"text": "x" * 301, "current": {"max_budget": 30000}})
    assert too_long.status_code == 422
    extra = client.post(FOLLOW_UP, headers=headers(), json={"text": "cheaper", "current": {"max_budget": 30000}, "admin": True})
    assert extra.status_code == 422
    empty = client.post(FOLLOW_UP, headers=headers(), json={"text": "", "current": {"max_budget": 30000}})
    assert empty.status_code == 422


def test_follow_up_requires_trusted_origin(client):
    response = client.post(
        FOLLOW_UP,
        headers={"Origin": "https://evil.example"},
        json={"text": "cheaper", "current": {"max_budget": 30000}},
    )
    assert response.status_code == 403


# ---------------------------------------------------------------- insights
def ranked(id, price, year, km, score=90.0):
    car = SimpleNamespace(id=id, make="Toyota", model=f"Model{id}", year=year, price_nzd=price, mileage_km=km)
    return SimpleNamespace(car=car, score=score)


def test_highlights_are_unique_and_skip_ties():
    best = [ranked(1, 30000, 2022, 40000, 95), ranked(2, 25000, 2022, 60000, 80), ranked(3, 28000, 2020, 20000, 70)]
    picks = highlights(best)
    assert picks[1] == ["Top match"]
    assert picks[2] == ["Lowest price"]
    assert picks[3] == ["Lowest km"]
    assert not any("Newest" in labels for labels in picks.values())  # 2022 is tied


def test_compare_sentence_reads_naturally():
    line = compare(ranked(1, 30000, 2022, 40000), ranked(2, 25000, 2020, 70000))
    assert line == (
        "Compared with the 2022 Toyota Model1, the 2020 Toyota Model2 costs $5,000 less, "
        "but is 2 years older and has 30,000 more km."
    )
    assert compare(ranked(1, 30000, 2022, 40000), ranked(2, 30500, 2022, 42000)) is None


def test_summary_admits_ties_instead_of_picking_a_winner():
    prefs = FinderRequest(max_budget=40000)
    tied = summarise([ranked(1, 30000, 2022, 40000, 100), ranked(2, 25000, 2021, 60000, 100)], prefs)
    assert "fit your criteria equally" in tied["headline"]
    short = summarise([ranked(1, 30000, 2022, 40000, 60), ranked(2, 25000, 2021, 60000, 60)], prefs)
    assert "none meets all your preferences (each is a 60% fit)" in short["headline"]
    clear = summarise([ranked(1, 30000, 2022, 40000, 95), ranked(2, 25000, 2021, 60000, 70)], prefs)
    assert "2022 Toyota Model1 fits your criteria best (95% fit)" in clear["headline"]
    assert summarise([], prefs)["headline"] is None
    single = summarise([ranked(1, 30000, 2022, 40000)], prefs)
    assert single["headline"].startswith("1 listing fits")


def test_search_response_includes_insights(client):
    data = client.post("/api/v1/recommendations/cars", headers=headers(), json={"max_budget": 30000}).json()
    assert set(data["insights"]) == {"headline", "highlights", "tradeoffs"}


@pytest.mark.parametrize("phrase", ["cheaper", "newer", "lower km", "no diesel", "SUV only", "any make", "under $30k"])
def test_every_advertised_example_is_understood(phrase):
    current = base(makes=["BMW"])
    assert apply_follow_up(current, phrase, [2020], [50000]).changes, phrase


# ---------------------------------------------------------------- stated years (beta tester report, 4 Dec 2026)
THIS_YEAR = __import__("datetime").date.today().year


@pytest.mark.parametrize(
    "phrase, year",
    [
        ("2024 and above", 2024),
        ("2024 or newer", 2024),
        ("2024 or above", 2024),
        ("2024 and newer", 2024),
        ("2024 onwards", 2024),
        ("2024+", 2024),
        ("from 2024", 2024),
        ("after 2023", 2024),
        ("Made in last 2 years", THIS_YEAR - 1),
        ("made in the last 2 years", THIS_YEAR - 1),
        ("in the past three years", THIS_YEAR - 2),
        ("less than 3 years old", THIS_YEAR - 2),
        ("under 5 years old", THIS_YEAR - 4),
        ("no older than 2 years", THIS_YEAR - 2),
    ],
)
def test_stated_year_is_understood_and_becomes_a_hard_filter(phrase, year):
    outcome = apply_follow_up(base(), phrase)
    assert outcome.preferences["min_year"] == year
    assert "min_year" in outcome.preferences["mandatory"]
    assert labels(outcome) == [f"Only {year} or newer"]


def test_stated_year_upgrades_an_earlier_soft_year_to_hard():
    outcome = apply_follow_up(base(min_year=2024), "2024 or newer")
    assert outcome.preferences["mandatory"] == ["min_year"]
    assert labels(outcome) == ["Only 2024 or newer"]


def test_relative_newer_stays_soft_and_any_year_clears_the_hard_filter():
    soft = apply_follow_up(base(min_year=2020), "newer")
    assert "min_year" not in soft.preferences["mandatory"]
    hard = apply_follow_up(base(), "2024 and above")
    cleared = apply_follow_up(FinderRequest(**hard.preferences), "any year")
    assert cleared.preferences["min_year"] is None and cleared.preferences["mandatory"] == []


def test_a_year_is_not_mistaken_for_a_budget():
    outcome = apply_follow_up(base(), "2024 and above")
    assert outcome.preferences["max_budget"] == 40000


def test_advisor_follow_up_shows_only_cars_from_the_stated_year(client, db, monkeypatch):
    from sqlalchemy import text as sql

    from app.ai import advisor as advisor_module
    from app.ai.client import ClaudeUnavailable

    def unavailable():
        raise ClaudeUnavailable("off")

    monkeypatch.setattr(advisor_module, "claude_client", unavailable)
    for vid, year in ((50, 2021), (51, 2023), (52, 2024), (53, 2025)):
        db.execute(sql(
            "INSERT INTO vehicles(id, owner_id, make, model, year, price_nzd, mileage_km, location, listing_status)"
            " VALUES (:id, 3, 'Mazda', 'CX-5', :year, 40000, 30000, 'Auckland', 'active')"
        ), {"id": vid, "year": year})
    db.commit()
    url = "/api/v1/advisor/chat"
    first = client.post(url, headers=headers(), json={"message": "SUV under $60k"}).json()
    second = client.post(url, headers=headers(), json={"message": "2024 and above", "conversation_id": first["conversation_id"]}).json()
    assert "didn't catch" not in second["reply"]
    assert second["filters"]["min_year"] == 2024
    ids = [item["id"] for item in second["listings"]]
    assert ids, second
    years = db.execute(sql("SELECT year FROM vehicles WHERE id = ANY(:ids)"), {"ids": ids}).scalars().all()
    assert years and min(years) >= 2024
