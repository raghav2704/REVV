from types import SimpleNamespace
import socket
import urllib.request
import pytest
from sqlalchemy import text
from app.models import Vehicle, VehicleImage
from app.recommendations.schemas import FinderRequest
from app.recommendations.engine import rank, sort_key
from app.recommendations.interpreter import RuleBasedPreferenceInterpreter
from conftest import headers

URL = "/api/v1/recommendations/cars"


def search(client, **values):
    return client.post(URL, headers=headers(), json={"max_budget": 30000, **values})


def car(**changes):
    values = dict(
        id=1,
        make="Toyota",
        model="Corolla",
        year=2022,
        price_nzd=25000,
        mileage_km=40000,
        location="Auckland",
        variant=None,
        description=None,
        body_type="Sedan",
        fuel_type="Hybrid",
        transmission="Automatic",
        drivetrain="FWD",
        seats=5,
    )
    return SimpleNamespace(**{**values, **changes})


def test_budget_and_public_active_only(client, db):
    db.get(Vehicle, 3).listing_status = "sold"
    db.get(Vehicle, 4).listing_status = "withdrawn"
    db.commit()
    response = search(client).json()
    assert [item["vehicle"]["id"] for item in response["matches"]] == [1]
    assert search(client, max_budget=24000).json()["matches"] == []
    assert all(
        "owner_id" not in item["vehicle"] and "vin" not in item["vehicle"]
        for item in response["matches"]
    )


def test_drafts_stay_excluded_even_for_admin(client):
    response = client.post(URL, headers=headers("admin"), json={"max_budget": 30000})
    assert response.status_code == 200
    assert 2 not in [item["vehicle"]["id"] for item in response.json()["matches"]]


def test_near_matches_separate_and_opt_in(client, db):
    db.get(Vehicle, 1).price_nzd = 31500
    db.get(Vehicle, 3).price_nzd = 33000
    db.get(Vehicle, 4).price_nzd = 33001
    db.commit()
    assert search(client).json()["matches"] == []
    response = search(client, include_near_matches=True).json()
    assert response["matches"] == []
    assert {item["vehicle"]["id"] for item in response["near_matches"]} == {1, 3}
    assert all(item["over_budget_nzd"] > 0 for item in response["near_matches"])


def test_near_never_relaxes_other_mandatory_filters(client, db):
    db.get(Vehicle, 1).price_nzd = 31500
    db.get(Vehicle, 1).body_type = "SUV"
    db.commit()
    response = search(
        client, include_near_matches=True, body_type="Sedan", mandatory=["body_type"]
    ).json()
    assert response["near_matches"] == []


def test_soft_vs_hard_brand_and_body(client, db):
    db.get(Vehicle, 1).body_type = "Sedan"
    db.get(Vehicle, 3).make = "BMW"
    db.get(Vehicle, 3).body_type = "SUV"
    db.commit()
    soft = search(client, makes=["BMW"], body_type="SUV").json()["matches"]
    assert soft[0]["vehicle"]["id"] == 3
    assert any(item["unmet_preferences"] for item in soft if item["vehicle"]["id"] == 1)
    hard = search(
        client, makes=["BMW"], body_type="SUV", mandatory=["makes", "body_type"]
    ).json()["matches"]
    assert [item["vehicle"]["id"] for item in hard] == [3]


@pytest.mark.parametrize(
    "options",
    [
        {"min_year": 2023, "mandatory": ["min_year"]},
        {"max_mileage": 30000, "mandatory": ["max_mileage"]},
        {"models": ["RAV4"], "mandatory": ["models"]},
        {"fuel_type": "Electric", "mandatory": ["fuel_type"]},
        {"transmission": "Manual", "mandatory": ["transmission"]},
        {"drivetrain": "AWD", "mandatory": ["drivetrain"]},
        {"location": "Wellington", "mandatory": ["location"]},
        {"min_budget": 26000},
    ],
)
def test_hard_constraints_are_enforced(client, options):
    response = search(client, **options)
    assert response.status_code == 200
    assert response.json()["matches"] == []


def test_unknown_specs_not_invented():
    priorities = {"reliability": 3, "sporty": 2, "efficiency": 2, "luxury": 1, "running_costs": 2, "family": 3}
    result = rank(car(seats=None), FinderRequest(max_budget=30000, priorities=priorities))
    # Reliability is never estimated; family needs seats, which this listing lacks.
    assert len(result.unknown) == 2
    assert any("Reliability" in item for item in result.unknown)
    assert not any("reliab" in reason.lower() for reason in result.reasons + result.unmet)
    # Efficiency, running costs, sportiness and luxury are estimates from listing facts, and say so.
    estimated = [row for row in result.breakdown if row["source"] == "listing_estimate"]
    assert {row["criterion"] for row in estimated} == {"efficiency", "running_costs", "sporty", "luxury"}
    assert all("(estimate)" in row["explanation"] for row in estimated)
    assert all(row["fit_percent"] <= 85 for row in estimated)  # never full confidence
    # Hybrid fuel is the evidence for efficiency.
    efficiency = next(row for row in estimated if row["criterion"] == "efficiency")
    assert "Hybrid" in efficiency["explanation"]
    # With no fuel, engine, body or drivetrain facts, nothing is estimated.
    bare = car(seats=None, fuel_type=None, body_type=None, drivetrain=None, make="Unknownmake", model="Thing")
    bare_result = rank(bare, FinderRequest(max_budget=30000, priorities={"efficiency": 2, "sporty": 2, "running_costs": 2}))
    assert len(bare_result.unknown) == 3
    assert not rank(car(), FinderRequest(max_budget=30000, priorities={"family": 2})).unknown


def test_scoring_consistent_normalized_and_prioritized():
    preferences = FinderRequest(
        max_budget=30000,
        makes=["BMW"],
        body_type="Sedan",
        min_year=2020,
        max_mileage=60000,
    )
    first = rank(car(make="BMW"), preferences)
    assert first == rank(car(make="BMW"), preferences)
    assert (
        first.score
        > rank(car(make="Toyota", year=2010, mileage_km=120000), preferences).score
    )
    assert 0 <= first.score <= 100 and 0 <= first.coverage <= 100
    ideal = car(seats=5)
    a = rank(ideal, FinderRequest(max_budget=30000, priorities={"family": 1}))
    b = rank(car(seats=2), FinderRequest(max_budget=30000, priorities={"family": 3}))
    assert a.score > b.score
    assert sort_key(first)[-1] == first.car.id


def test_text_interpretation_and_explicit_override(client):
    interpreter = RuleBasedPreferenceInterpreter()
    values = interpreter.interpret(
        "I have $35,000 and want a sporty European sedan with low kilometres."
    ).inferred
    assert values["max_budget"] == 35000 and "BMW" in values["makes"]
    assert values["body_type"] == "Sedan" and values["max_mileage"] == 60000
    assert values["priorities"]["sporty"] == 2
    response = search(
        client, max_budget=25000, text="I have $35,000 for a BMW sedan"
    ).json()
    assert response["preferences"]["max_budget"] == 25000
    assert response["interpreted"]["max_budget"] == 35000
    assert "text" not in response["preferences"]


@pytest.mark.parametrize(
    "sentence,expected",
    [
        (
            "Budget NZD 40000 for a Toyota RAV4 hybrid in Auckland",
            {
                "max_budget": 40000,
                "models": ["RAV4"],
                "fuel_type": "Hybrid",
                "location": "Auckland",
            },
        ),
        (
            "35k for a VW Golf automatic under 50k km from 2021",
            {
                "max_budget": 35000,
                "makes": ["Volkswagen"],
                "transmission": "Automatic",
                "max_mileage": 49999,
                "min_year": 2021,
            },
        ),
        (
            "A plug-in hybrid SUV with AWD",
            {"fuel_type": "Plug-in Hybrid", "body_type": "SUV", "drivetrain": "AWD"},
        ),
    ],
)
def test_supported_taxonomy(sentence, expected):
    values = RuleBasedPreferenceInterpreter().interpret(sentence).inferred
    for key, value in expected.items():
        assert values[key] == value


def test_ambiguous_and_negated_text_is_transparent():
    interpreter = RuleBasedPreferenceInterpreter()
    assert interpreter.interpret("Not a diesel; avoid BMW").inferred == {}
    assert interpreter.interpret("$20k to $35k").inferred.get("max_budget") is None
    assert interpreter.interpret("under 50k km").inferred.get("max_budget") is None
    assert interpreter.interpret("An automatic or manual sedan").notes


def test_text_only_budget_and_missing_budget(client):
    assert (
        client.post(URL, headers=headers(), json={"text": "I have $35,000"}).status_code
        == 200
    )
    assert (
        client.post(URL, headers=headers(), json={"text": "something nice"}).status_code
        == 422
    )


def test_demo_and_real_cover_label(client, db):
    db.get(Vehicle, 1).variant = "Hybrid — DEMO — NOT FOR SALE"
    db.add(
        VehicleImage(
            vehicle_id=1, filename="b" * 32 + ".jpg", position=0, is_cover=True
        )
    )
    db.commit()
    result = search(client).json()["matches"]
    item = next(item for item in result if item["vehicle"]["id"] == 1)
    assert (
        item["is_demo"]
        and item["photo_url"] == "/uploads/vehicles/" + "b" * 32 + ".jpg"
    )
    assert (
        next(item for item in result if item["vehicle"]["id"] == 3)["photo_url"] is None
    )
    assert all("a" * 32 not in str(item) for item in result)


def test_empty_inventory_returns_no_invented_records(client, db):
    db.execute(text("UPDATE vehicles SET listing_status='draft'"))
    db.commit()
    response = search(client).json()
    assert (
        response["matches"] == []
        and response["near_matches"] == []
        and response["empty_message"]
    )


@pytest.mark.parametrize(
    "options",
    [
        {"max_budget": -1},
        {"max_budget": 100000001},
        {"min_budget": 40000},
        {"max_mileage": -1},
        {"max_mileage": 2000001},
        {"text": "x" * 1001},
        {"priorities": {"sporty": 99}},
        {"priorities": {"made_up": 1}},
        {"body_type": "<script>"},
        {"owner_id": 1},
        {"limit": 100},
        {"makes": ["x"] * 13},
        {"mandatory": ["secret"]},
        {"mandatory": ["fuel_type"]},
    ],
)
def test_malformed_and_abusive_input_rejected(client, options):
    assert search(client, **options).status_code == 422


def test_no_external_ai_or_network_requests(client, monkeypatch):
    def blocked(*args, **kwargs):
        raise AssertionError("External request attempted")

    monkeypatch.setattr(socket, "create_connection", blocked)
    monkeypatch.setattr(urllib.request, "urlopen", blocked)
    assert search(client, text="BMW sedan with good reliability").status_code == 200
    monkeypatch.setenv("REVV_AI_PROVIDER", "openai")
    assert search(client).status_code == 503


def test_recommendation_rate_limit_and_csrf(client):
    for _ in range(30):
        assert search(client).status_code == 200
    assert search(client).status_code == 429
    assert (
        client.post(
            URL, headers={"Origin": "https://evil.example"}, json={"max_budget": 30000}
        ).status_code
        == 403
    )


def test_demo_suffix_does_not_break_model_matching(client, db):
    db.get(Vehicle, 1).model = "Corolla — DEMO — NOT FOR SALE"
    db.commit()
    response = search(client, models=["Corolla"], mandatory=["models"]).json()
    assert any(item["vehicle"]["id"] == 1 for item in response["matches"])
    item = next(item for item in response["matches"] if item["vehicle"]["id"] == 1)
    assert item["is_demo"] and item["vehicle"]["model"] == "Corolla"
    assert db.get(Vehicle, 1).model.endswith("NOT FOR SALE")


def test_deleted_listing_excluded(client, db):
    from sqlalchemy import delete

    db.execute(delete(Vehicle).where(Vehicle.id == 1))
    db.commit()
    assert all(item["vehicle"]["id"] != 1 for item in search(client).json()["matches"])


def test_candidate_search_is_bounded(client, monkeypatch):
    from app.routes import recommendations

    monkeypatch.setattr(recommendations, "CANDIDATE_LIMIT", 1)
    response = search(client).json()
    assert response["candidate_limit_reached"]
    assert response["candidates_considered"] == 1
    assert len(response["matches"]) == 1


@pytest.mark.parametrize(
    "options",
    [
        {"text": "hello\0world"},
        {"location": "Auckland\0", "mandatory": ["location"]},
        {"makes": ["BMW\0"]},
    ],
)
def test_control_characters_are_rejected(client, options):
    assert search(client, **options).status_code == 422


def test_common_model_punctuation_aliases(client, db):
    db.get(Vehicle, 1).model = "CX5"
    db.get(Vehicle, 1).make = "Mazda"
    db.commit()
    result = search(client, models=["CX-5"], mandatory=["models"]).json()
    assert [item["vehicle"]["id"] for item in result["matches"]] == [1]
    assert result["matches"][0]["score"] == 100
    assert RuleBasedPreferenceInterpreter().interpret("Mazda CX5").inferred[
        "models"
    ] == ["CX-5"]  # canonical spelling since scoring 2.1


def test_after_year_is_exclusive_and_european_group_bounded():
    interpreted = (
        RuleBasedPreferenceInterpreter().interpret("European sedan after 2020").inferred
    )
    assert interpreted["min_year"] == 2021
    assert len(interpreted["makes"]) <= 12 and "Alfa Romeo" in interpreted["makes"]


def test_unknown_criteria_cannot_inflate_supported_score():
    result = rank(
        car(seats=None),
        FinderRequest(max_budget=30000, priorities={"reliability": 3, "family": 3}),
    )
    assert result.known_fit == 100
    assert result.score < 100
    assert result.score == result.coverage
    assert all(
        item["score_points"] == 0
        for item in result.breakdown
        if item["status"] == "unknown"
    )
    assert sum(item["score_points"] for item in result.breakdown) == pytest.approx(
        result.score, abs=0.15
    )


def test_importance_changes_ranking_not_hard_eligibility(client, db):
    db.get(Vehicle, 1).make = "BMW"
    db.get(Vehicle, 1).body_type = "SUV"
    db.get(Vehicle, 3).make = "Toyota"
    db.get(Vehicle, 3).body_type = "Sedan"
    db.commit()
    brand = search(
        client,
        makes=["BMW"],
        body_type="Sedan",
        criterion_importance={"makes": 3, "body_type": 1},
    ).json()
    body = search(
        client,
        makes=["BMW"],
        body_type="Sedan",
        criterion_importance={"makes": 1, "body_type": 3},
    ).json()
    assert brand["matches"][0]["vehicle"]["id"] == 1
    assert body["matches"][0]["vehicle"]["id"] == 3
    mandatory = search(
        client,
        makes=["BMW"],
        body_type="Sedan",
        mandatory=["body_type"],
        criterion_importance={"body_type": 1},
    ).json()
    assert all(item["vehicle"]["body_type"] == "Sedan" for item in mandatory["matches"])


def test_seating_requirements_and_unknowns(client, db):
    db.get(Vehicle, 1).seats = 7
    db.get(Vehicle, 3).seats = 5
    db.commit()
    response = search(client, min_seats=7, mandatory=["min_seats"]).json()
    assert [item["vehicle"]["id"] for item in response["matches"]] == [1]
    result = rank(
        car(seats=7),
        FinderRequest(max_budget=30000, min_seats=7, priorities={"family": 3}),
    )
    assert (
        len(
            [
                item
                for item in result.breakdown
                if item["criterion"] in {"family", "min_seats"}
            ]
        )
        == 1
    )


def test_exclusions_are_hard_and_unknown_fuel_is_excluded(client, db):
    db.get(Vehicle, 1).make = "BMW"
    db.get(Vehicle, 1).fuel_type = "Diesel"
    db.get(Vehicle, 3).fuel_type = "Hybrid"
    db.get(Vehicle, 4).model = "Unreferenced"  # no model-reference proof
    db.commit()
    response = search(client, exclude_fuels=["Diesel"]).json()
    assert [item["vehicle"]["id"] for item in response["matches"]] == [3]
    response = search(client, exclude_makes=["BMW"]).json()
    assert all(item["vehicle"]["make"] != "BMW" for item in response["matches"])
    assert search(client, makes=["BMW"], exclude_makes=["BMW"]).status_code == 422
    assert (
        search(client, fuel_type="Diesel", exclude_fuels=["Diesel"]).status_code == 422
    )


def test_explicit_exclusions_override_text_preferences(client):
    response = search(
        client,
        text="European diesel sedan",
        exclude_makes=["BMW"],
        exclude_fuels=["Diesel"],
    )
    assert response.status_code == 200
    assert "BMW" not in response.json()["preferences"]["makes"]
    assert response.json()["preferences"]["fuel_type"] is None


@pytest.mark.parametrize(
    "sort_by,attribute,reverse",
    [
        ("price", "price_nzd", False),
        ("newest", "year", True),
        ("mileage", "mileage_km", False),
    ],
)
def test_explicit_sorting(client, db, sort_by, attribute, reverse):
    db.get(Vehicle, 1).price_nzd = 21000
    db.get(Vehicle, 1).year = 2024
    db.get(Vehicle, 1).mileage_km = 5000
    db.get(Vehicle, 3).price_nzd = 22000
    db.get(Vehicle, 3).year = 2020
    db.get(Vehicle, 3).mileage_km = 90000
    db.commit()
    result = search(client, sort_by=sort_by).json()["matches"]
    values = [item["vehicle"][attribute] for item in result]
    assert values == sorted(values, reverse=reverse)


def test_budget_range_required_seats_and_strict_mileage(client):
    result = (
        RuleBasedPreferenceInterpreter()
        .interpret("between $20k and $35k, need 7 seats, under 50k km, 2021 or newer")
        .inferred
    )
    assert result["min_budget"] == 20000 and result["max_budget"] == 35000
    # Both a required seat count and a stated year are strict.
    assert set(result["mandatory"]) == {"min_seats", "min_year"} and result["min_seats"] == 7
    assert result["max_mileage"] == 49999 and result["min_year"] == 2021
    response = client.post(
        URL, headers=headers(), json={"text": "I have $35k and need 7 seats"}
    )
    assert response.status_code == 200 and response.json()["matches"] == []
    options = response.json()["relaxation_options"]
    assert any(
        item["field"] == "min_seats" and item["action"] == "edit_text"
        for item in options
    )


def test_hide_demo_and_score_breakdown(client, db):
    db.get(Vehicle, 1).variant = "DEMO — NOT FOR SALE"
    db.commit()
    result = search(client, exclude_demo=True).json()
    assert all(not item["is_demo"] for item in result["matches"])
    for item in result["matches"]:
        assert item["score_breakdown"] and item["known_fit"] <= 100
        assert sum(
            part["score_points"] for part in item["score_breakdown"]
        ) == pytest.approx(item["score"], abs=0.15)
        assert "owner_id" not in item["vehicle"]


@pytest.mark.parametrize(
    "options",
    [
        {"min_seats": 0},
        {"min_seats": 101},
        {"criterion_importance": {"makes": 0}},
        {"criterion_importance": {"fake": 1}},
        {"sort_by": "SQL"},
        {"exclude_fuels": ["anything"]},
    ],
)
def test_advanced_input_validation(client, options):
    assert search(client, **options).status_code == 422


# ---------------------------------------------------------------------------
# Scoring 2.1: model reference, compatibility, normalization, interpretation
# ---------------------------------------------------------------------------

from app.recommendations.reference import location_matches, make_key


def unlisted(**changes):
    return car(body_type=None, fuel_type=None, transmission=None, drivetrain=None, seats=None, **changes)


def item(result, criterion):
    return next(row for row in result.breakdown if row["criterion"] == criterion)


def test_reference_match_gets_partial_credit_and_is_labelled():
    result = rank(unlisted(make="Tesla", model="Model 3 — DEMO — NOT FOR SALE", year=2023),
                  FinderRequest(max_budget=30000, fuel_type="Electric"))
    row = item(result, "fuel_type")
    assert row["source"] == "model_reference" and row["status"] == "matched"
    assert row["fit_percent"] == 80.0
    assert any("model reference" in reason for reason in result.reasons)
    assert result.coverage == 100


def test_reference_contradiction_is_confident_unmet():
    result = rank(unlisted(make="BMW", model="X5"), FinderRequest(max_budget=30000, body_type="Sedan"))
    row = item(result, "body_type")
    assert row["status"] == "unmet" and row["source"] == "model_reference"


def test_reference_with_several_possibilities_stays_unknown():
    result = rank(unlisted(make="Toyota", model="Prius"), FinderRequest(max_budget=30000, fuel_type="Hybrid"))
    row = item(result, "fuel_type")
    assert row["status"] == "unknown" and "can be" in row["explanation"]
    # ...but it can still rule out fuels no Prius has.
    assert item(rank(unlisted(make="Toyota", model="Prius"),
                     FinderRequest(max_budget=30000, fuel_type="Electric")), "fuel_type")["status"] == "unmet"


def test_reference_respects_model_years_and_unknown_models():
    old = rank(unlisted(make="Toyota", model="Supra", year=1995), FinderRequest(max_budget=30000, min_seats=4))
    assert item(old, "min_seats")["status"] == "unknown"
    new = rank(unlisted(make="Toyota", model="Supra", year=2023), FinderRequest(max_budget=30000, min_seats=4))
    assert item(new, "min_seats")["status"] == "unmet"
    other = rank(unlisted(make="Kia", model="Stinger"), FinderRequest(max_budget=30000, body_type="Sedan"))
    assert item(other, "body_type")["status"] == "unknown" and item(other, "body_type")["source"] is None


def test_seller_listing_beats_reference():
    result = rank(car(make="Tesla", model="Model 3", fuel_type="Petrol"), FinderRequest(max_budget=30000, fuel_type="Electric"))
    row = item(result, "fuel_type")
    assert row["source"] == "listing" and row["status"] == "unmet"


def test_reference_family_seating_uses_reduced_credit():
    result = rank(unlisted(make="Mazda", model="CX-5"), FinderRequest(max_budget=30000, priorities={"family": 2}))
    row = item(result, "family")
    assert row["status"] == "matched" and row["fit_percent"] == 80.0 and "not verified" in row["explanation"]


@pytest.mark.parametrize("wanted,actual,status", [
    ("Automatic", "CVT", "matched"),
    ("CVT", "Automatic", "partial"),
    ("Manual", "CVT", "unmet"),
])
def test_transmission_compatibility(wanted, actual, status):
    result = rank(car(transmission=actual), FinderRequest(max_budget=30000, transmission=wanted))
    assert item(result, "transmission")["status"] == status


def test_hybrid_and_drivetrain_compatibility_is_partial_not_full():
    assert item(rank(car(fuel_type="Plug-in Hybrid"), FinderRequest(max_budget=30000, fuel_type="Hybrid")), "fuel_type")["status"] == "partial"
    assert item(rank(car(drivetrain="4WD"), FinderRequest(max_budget=30000, drivetrain="AWD")), "drivetrain")["fit_percent"] == 50.0


def test_make_and_location_normalization():
    assert make_key("Mercedes Benz") == make_key("Mercedes-Benz") == make_key("merc")
    assert make_key("VW") == make_key("Volkswagen")
    assert location_matches("Auckland", "Takapuna, Auckland")
    assert location_matches("Auckland", "Takapuna")
    assert location_matches("Whangarei", "Whangārei")
    assert not location_matches("Auckland", "Hamilton")
    result = rank(car(make="Mercedes Benz"), FinderRequest(max_budget=30000, makes=["Mercedes-Benz"]))
    assert item(result, "makes")["status"] == "matched"


def test_mandatory_automatic_accepts_cvt_and_normalized_make_exclusion(client, db):
    db.get(Vehicle, 1).transmission = "CVT"
    db.get(Vehicle, 3).transmission = "Manual"
    db.get(Vehicle, 3).make = "Mercedes Benz"
    db.commit()
    ids = {m["vehicle"]["id"] for m in search(client, transmission="Automatic", mandatory=["transmission"]).json()["matches"]}
    assert ids == {1}
    ids = {m["vehicle"]["id"] for m in search(client, exclude_makes=["Mercedes-Benz"]).json()["matches"]}
    assert 3 not in ids and 1 in ids


def test_mandatory_location_includes_known_suburbs(client, db):
    db.get(Vehicle, 1).location = "Takapuna"
    db.get(Vehicle, 3).location = "Hamilton"
    db.commit()
    ids = {m["vehicle"]["id"] for m in search(client, location="Auckland", mandatory=["location"]).json()["matches"]}
    assert 1 in ids and 3 not in ids


def test_response_exposes_versions_and_sources(client):
    response = search(client, body_type="Sedan").json()
    assert response["scoring_version"] == "2.1" and response["reference_version"]
    assert all("source" in row for m in response["matches"] for row in m["score_breakdown"])


R = RuleBasedPreferenceInterpreter()


def test_negations_become_suggestions_not_filters():
    result = R.interpret("Family SUV under $30k, no diesel and avoid BMW")
    assert result.inferred["body_type"] == "SUV" and result.inferred["max_budget"] == 30000
    assert "fuel_type" not in result.inferred and "makes" not in result.inferred
    assert result.suggestions == {"exclude_fuels": ["Diesel"], "exclude_makes": ["BMW"]}


def test_unsupported_negation_is_flagged_but_rest_still_interpreted():
    result = R.interpret("A Toyota under $20k, not too old")
    assert result.inferred["makes"] == ["Toyota"] and result.inferred["max_budget"] == 20000
    assert any("not too old" in note for note in result.notes)


@pytest.mark.parametrize("sentence,key,value", [
    ("no older than 2018", "min_year", 2018),
    ("newer than 2018", "min_year", 2019),
    ("no more than 80,000 km", "max_mileage", 80000),
    ("less than 80000 kms", "max_mileage", 79999),
    ("around 30 grand", "max_budget", 30000),
    ("budget 28000 for a hatch", "max_budget", 28000),
    ("a seven seater", "min_seats", 7),
    ("people mover", "body_type", "People Mover"),
    ("toyota supra", "models", ["Supra"]),
    ("lexus is350", "models", ["IS 350"]),
    ("mazda cx5", "models", ["CX-5"]),
])
def test_expanded_phrases(sentence, key, value):
    assert R.interpret(sentence).inferred[key] == value


@pytest.mark.parametrize("sentence,absent", [
    ("good on gas", "fuel_type"),
    ("with android auto", "transmission"),
    ("a mini suv", "makes"),
    ("2019 corolla", "max_budget"),
    ("under 50k km", "max_budget"),
])
def test_false_positive_guards(sentence, absent):
    assert absent not in R.interpret(sentence).inferred


def test_unsupported_concepts_and_multiple_locations_are_reported():
    result = R.interpret("Red car with a sunroof in Wellington or Hamilton")
    assert {u["concept"] for u in result.unsupported} == {"colour", "equipment"}
    assert "location" not in result.inferred
    assert any("Several locations" in note for note in result.notes)


def test_evidence_explains_each_inference():
    result = R.interpret("$35k automatic SUV")
    assert {(e["field"], e["phrase"]) for e in result.evidence} >= {("transmission", "automatic"), ("body_type", "suv")}


def test_interpret_endpoint_previews_without_database(client, monkeypatch):
    from app.routes import recommendations as route
    monkeypatch.setattr(route, "SessionLocal", None)
    response = client.post("/api/v1/recommendations/interpret", headers=headers(), json={"text": "no diesel, SUV under $30k"})
    data = response.json()
    assert response.status_code == 200 and data["interpreted"]["body_type"] == "SUV"
    assert data["suggestions"] == {"exclude_fuels": ["Diesel"]}
    assert client.post("/api/v1/recommendations/interpret", headers=headers(), json={"text": "x" * 1001}).status_code == 422
    assert client.post("/api/v1/recommendations/interpret", headers=headers(), json={"text": "a", "extra": 1}).status_code == 422


def test_interpret_endpoint_rejects_foreign_origin(client):
    response = client.post("/api/v1/recommendations/interpret",
                           headers={**headers(), "Origin": "https://evil.example"}, json={"text": "SUV"})
    assert response.status_code == 403


def test_fuel_exclusion_admits_unlisted_fuel_only_with_reference_proof(client, db):
    db.get(Vehicle, 1).model = "Prius"  # every Prius: Hybrid or Plug-in Hybrid
    db.get(Vehicle, 3).model = "RAV4"  # fuel varies; no reference proof
    db.get(Vehicle, 4).model = "Unreferenced"
    db.commit()
    ids = {m["vehicle"]["id"] for m in search(client, exclude_fuels=["Diesel"]).json()["matches"]}
    assert ids == {1}
    ids = {m["vehicle"]["id"] for m in search(client, exclude_fuels=["Plug-in Hybrid"]).json()["matches"]}
    assert ids == set()


# ---------------------------------------------------------------------------
# Typo tolerance and the optional Claude provider (no network in any test)
# ---------------------------------------------------------------------------

import sys
import types
from app.recommendations.interpreter import (
    ClaudePreferenceInterpreter,
    _claude_schema,
    get_interpreter,
)


@pytest.mark.parametrize("sentence,key,value", [
    ("toyta corola", "makes", ["Toyota"]),
    ("toyta corola", "models", ["Corolla"]),
    ("volkswagon golf", "makes", ["Volkswagen"]),
    ("hyundia tucson", "makes", ["Hyundai"]),
    ("porshe 911", "makes", ["Porsche"]),
    ("cheap crossover", "body_type", "SUV"),
    ("people carrier with dsg", "transmission", "Automatic"),
])
def test_spelling_and_synonyms(sentence, key, value):
    assert R.interpret(sentence).inferred[key] == value


def test_corrections_are_labelled_and_common_words_untouched():
    result = R.interpret("toyta with a good audio system for the family")
    assert result.inferred["makes"] == ["Toyota"]
    assert [e["phrase"] for e in result.evidence if e.get("corrected")] == ["toyta"]
    assert any("misspelt" in note for note in result.notes)
    plain = R.interpret("reliable runabout with heated seats, cruise control and a tidy boot")
    assert not [e for e in plain.evidence if e.get("corrected")]


def fake_anthropic(monkeypatch):
    module = types.ModuleType("anthropic")

    class APIStatusError(Exception):
        status_code = 500

    for name in ("AuthenticationError", "RateLimitError"):
        setattr(module, name, type(name, (APIStatusError,), {}))
    module.APIStatusError = APIStatusError
    module.APIConnectionError = type("APIConnectionError", (Exception,), {})
    module.APITimeoutError = type("APITimeoutError", (module.APIConnectionError,), {})
    module.Anthropic = lambda **kwargs: (_ for _ in ()).throw(AssertionError("real client built"))
    monkeypatch.setitem(sys.modules, "anthropic", module)
    return module


class FakeClient:
    def __init__(self, parsed=None, error=None, stop_reason="end_turn"):
        self.calls = []
        outer = self

        class Messages:
            def parse(self, **kwargs):
                outer.calls.append(kwargs)
                if error:
                    raise error
                return SimpleNamespace(parsed_output=parsed, stop_reason=stop_reason)

        self.messages = Messages()


def test_provider_selection_fails_closed():
    assert isinstance(get_interpreter(), RuleBasedPreferenceInterpreter)


def test_claude_provider_falls_back_without_sdk(monkeypatch):
    monkeypatch.setitem(sys.modules, "anthropic", None)  # import raises ImportError
    result = ClaudePreferenceInterpreter().interpret("toyota suv under $30k")
    assert result.provider == "rules" and result.inferred["body_type"] == "SUV"
    assert "not installed" in result.notes[0]


def claude_filters(**values):
    """Build Claude's parsed output; every schema field is required, so fill the blanks."""
    Schema = _claude_schema()
    blanks = {name: ([] if "list" in str(field.annotation) else (False if field.annotation is bool else None))
              for name, field in Schema.model_fields.items()}
    return Schema(**{**blanks, **values})


def test_claude_schema_has_no_optional_properties():
    # Optional properties made the API reject the schema as "too complex".
    schema = _claude_schema().model_json_schema()
    assert set(schema["required"]) == set(schema["properties"])
    for nested in schema.get("$defs", {}).values():
        if "properties" in nested:
            assert set(nested["required"]) == set(nested["properties"])


def test_claude_output_is_validated_and_bounded(monkeypatch):
    fake_anthropic(monkeypatch)
    parsed = claude_filters(
        max_budget=30000, min_budget=90000, makes=["toyota", "Ferrari Fake Co"], models=["RAV4"],
        body_type="SUV", min_year=1800, min_seats=7, seats_required=True, priorities=["family"],
        exclude_makes=["BMW", "Toyota"], exclude_fuels=["Diesel"], unsupported=["colour"],
        evidence=[{"phrase": "suv", "field": "body_type"}, {"phrase": "invented", "field": "makes"}],
        corrections=[{"written": "toyta", "meant": "Toyota"}],
    )
    client = FakeClient(parsed)
    text = "family toyta RAV4 SUV, seven seats needed, no diesel, avoid BMW, red, $30k"
    result = ClaudePreferenceInterpreter(client=client).interpret(text)
    call = client.calls[0]
    assert call["model"] == "claude-haiku-5-5" and "<description>" in call["messages"][0]["content"]
    assert call["output_config"] == {"effort": "low"} and "untrusted" in call["system"]
    values = result.inferred
    assert result.provider == "claude"
    assert values["makes"] == ["Toyota"] and "min_budget" not in values and "min_year" not in values
    assert values["mandatory"] == ["min_seats"] and values["priorities"] == {"family": 2}
    assert result.suggestions == {"exclude_makes": ["BMW"], "exclude_fuels": ["Diesel"]}
    assert [e["field"] for e in result.evidence if not e.get("corrected")] == ["body_type"]
    assert any("Ferrari Fake Co" in note for note in result.notes)
    assert FinderRequest.model_validate({**values, "priorities": values["priorities"]})


@pytest.mark.parametrize("failure,reason", [
    ("AuthenticationError", "no valid API key"),
    ("RateLimitError", "rate limited"),
    ("APIConnectionError", "could not be reached"),
])
def test_claude_failures_fall_back_to_rules(monkeypatch, failure, reason):
    module = fake_anthropic(monkeypatch)
    client = FakeClient(error=getattr(module, failure)())
    result = ClaudePreferenceInterpreter(client=client).interpret("hybrid hatchback under $25k")
    assert result.provider == "rules" and reason in result.notes[0]
    assert result.inferred["fuel_type"] == "Hybrid"


def test_missing_api_key_reported_as_missing_key(monkeypatch):
    # anthropic 2.x raises TypeError at request time when no credentials exist.
    fake_anthropic(monkeypatch)
    client = FakeClient(error=TypeError('"Could not resolve authentication method. Expected one of api_key, auth_token, or credentials to be set."'))
    result = ClaudePreferenceInterpreter(client=client).interpret("hybrid hatchback under $25k")
    assert result.provider == "rules" and "no API key is configured" in result.notes[0]
    bad_output = FakeClient(error=TypeError("unexpected keyword"))
    assert "could not be validated" in ClaudePreferenceInterpreter(client=bad_output).interpret("SUV under $40k").notes[0]


def test_claude_refusal_falls_back(monkeypatch):
    fake_anthropic(monkeypatch)
    client = FakeClient(parsed=None, stop_reason="refusal")
    result = ClaudePreferenceInterpreter(client=client).interpret("SUV under $40k")
    assert result.provider == "rules" and "declined" in result.notes[0]


def test_claude_provider_end_to_end_without_network(client, monkeypatch):
    fake_anthropic(monkeypatch)
    parsed = claude_filters(max_budget=30000, body_type="Sedan",
                            evidence=[{"phrase": "sedan", "field": "body_type"}])
    from app.recommendations import interpreter
    monkeypatch.setattr(interpreter, "get_interpreter",
                        lambda: ClaudePreferenceInterpreter(client=FakeClient(parsed)))
    from app.routes import recommendations as route
    monkeypatch.setattr(route, "get_interpreter", interpreter.get_interpreter)
    data = client.post(URL, headers=headers(), json={"text": "a sedan please"}).json()
    assert data["provider"] == "claude" and data["preferences"]["body_type"] == "Sedan"


def test_similar_cars_are_public_active_and_exclude_self(client, db):
    db.get(Vehicle, 3).price_nzd = 26000
    db.get(Vehicle, 4).price_nzd = 90000  # outside the price band
    db.commit()
    data = client.get("/api/v1/recommendations/similar/1").json()
    ids = [item["id"] for item in data["similar"]]
    assert 1 not in ids and 2 not in ids and 4 not in ids and 3 in ids
    assert data["basis"]["price_band"] == [15000, 30000]
    assert client.get("/api/v1/recommendations/similar/2").status_code == 404  # draft
    assert client.get("/api/v1/recommendations/similar/999").status_code == 404


def test_repeat_reading_of_same_description_is_billed_once(monkeypatch):
    from app.recommendations import interpreter as interp
    module = fake_anthropic(monkeypatch)
    client = FakeClient(claude_filters(max_budget=25000, body_type="SUV"))
    module.Anthropic = lambda **kwargs: client
    interp._READ_CACHE.clear()
    try:
        first = ClaudePreferenceInterpreter().interpret("SUV under $25k")
        second = ClaudePreferenceInterpreter().interpret("  suv UNDER $25k ")
        assert len(client.calls) == 1
        assert first.provider == second.provider == "claude"
        assert second.inferred["max_budget"] == 25000
    finally:
        interp._READ_CACHE.clear()


def test_spend_cap_uses_the_configured_models_prices(monkeypatch):
    from app.ai import config
    try:
        monkeypatch.setenv("REVV_AI_MODEL", "claude-haiku-5-5")
        config.settings.cache_clear()
        assert (config.settings().input_per_mtok, config.settings().output_per_mtok) == (0.10, 0.50)
        monkeypatch.setenv("REVV_AI_MODEL", "some-future-model")
        config.settings.cache_clear()
        assert config.settings().input_per_mtok == max(p[0] for p in config.PRICES.values()) * 1.25
        monkeypatch.delenv("REVV_AI_MODEL")
        config.settings.cache_clear()
        assert config.settings().model == "claude-haiku-5-5"
    finally:
        config.settings.cache_clear()


def test_visitor_over_daily_ai_limit_gets_rules_not_an_error(monkeypatch):
    from fastapi import HTTPException
    from app.routes import recommendations as routes
    monkeypatch.setattr(routes, "ai_settings", lambda: SimpleNamespace(claude_enabled=True))

    def limited(request, bucket, limit, window, identity=None):
        assert bucket == "finder_ai_ip_day"
        raise HTTPException(429, "Too many attempts. Try again later.")

    monkeypatch.setattr(routes, "auth_rate_limit", limited)
    monkeypatch.setattr(routes, "metered_interpreter", lambda db: (_ for _ in ()).throw(AssertionError("Claude used")))
    interpreter, note = routes._interpreter(object(), request=object())
    assert isinstance(interpreter, RuleBasedPreferenceInterpreter)
    assert note == routes.AI_LIMIT_NOTE
