"""Lifestyle language, listing-fact estimates and family practicality."""

from types import SimpleNamespace

import pytest

from app.recommendations.engine import model_key, rank
from app.recommendations.interpreter import EUROPEAN, RuleBasedPreferenceInterpreter
from app.recommendations.schemas import FinderRequest
from app.recommendations.traits import estimate, sporty
from conftest import headers


def interpret(text):
    return RuleBasedPreferenceInterpreter().interpret(text)


@pytest.mark.parametrize("text, expected", [
    ("family of five, around $35k", {"min_seats": 5}),
    ("3 kids, 45k", {"min_seats": 5}),
    ("farm ute under 55k", {"body_type": "Ute", "drivetrain": "4WD"}),
    ("ski trips, 40k", {"drivetrain": "AWD"}),
    ("japanese hatchback under 20k", {"body_type": "Hatchback"}),
])
def test_lifestyle_phrases_become_soft_filters(text, expected):
    inferred = interpret(text).inferred
    for key, value in expected.items():
        assert inferred[key] == value
    assert "mandatory" not in inferred  # lifestyle never creates hard limits


@pytest.mark.parametrize("text, priority", [
    ("mostly motorway driving, 30k", "efficiency"),
    ("first car for a new driver under 15k", "running_costs"),
    ("something fun for weekends under 40k", "sporty"),
    ("family of four under 40k", "family"),
])
def test_lifestyle_priorities(text, priority):
    assert priority in interpret(text).inferred["priorities"]


def test_nothing_european_is_an_exclusion_not_a_preference():
    result = interpret("family car under 35k, nothing European")
    assert set(result.suggestions["exclude_makes"]) == set(EUROPEAN)
    assert "makes" not in result.inferred


def car(**changes):
    values = dict(id=1, make="Toyota", model="Corolla", year=2020, price_nzd=20000, mileage_km=50000,
                  location="Auckland", variant=None, description=None, body_type="Hatchback",
                  fuel_type="Petrol", transmission="Automatic", drivetrain="FWD", seats=5, engine_cc=1798)
    return SimpleNamespace(**{**values, **changes})


def test_family_prefers_practical_shapes_but_never_invents_space():
    prefs = FinderRequest(max_budget=30000, priorities={"family": 3})
    wagon = rank(car(body_type="Wagon"), prefs)
    hatch = rank(car(body_type="Hatchback"), prefs)
    coupe = rank(car(body_type="Coupe", seats=4), prefs)
    assert wagon.score > hatch.score > coupe.score
    assert all("not verified" in " ".join(r.reasons + r.unmet) for r in (wagon, hatch))


def test_estimates_follow_listing_facts():
    assert estimate("efficiency", car(fuel_type="Electric"), model_key)[0] > estimate("efficiency", car(engine_cc=3500), model_key)[0]
    assert estimate("running_costs", car(make="BMW"), model_key)[0] < estimate("running_costs", car(), model_key)[0]
    assert estimate("reliability", car(), model_key) == (None, None)
    assert sporty(car(model="Jazz", variant="RS 1.5"), model_key)[0] < sporty(car(model="Golf", variant="GTI"), model_key)[0]


def test_advisor_remembers_needs_until_budget_arrives(client, monkeypatch):
    from app.ai import advisor as advisor_module
    from app.ai.client import ClaudeUnavailable

    def unavailable():
        raise ClaudeUnavailable("off")
    monkeypatch.setattr(advisor_module, "claude_client", unavailable)
    first = client.post("/api/v1/advisor/chat", headers=headers(), json={"message": "family of five, nothing European"}).json()
    assert "family of five" in first["reply"] and "no European makes" in first["reply"]
    second = client.post("/api/v1/advisor/chat", headers=headers(),
                         json={"message": "40k", "conversation_id": first["conversation_id"]}).json()
    assert second["filters"]["max_budget"] == 40000
    assert second["filters"]["min_seats"] == 5
    assert "BMW" in second["filters"]["exclude_makes"]
