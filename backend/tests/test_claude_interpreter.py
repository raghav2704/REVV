"""Claude interpreter tests. The Anthropic client is always faked: no network, no cost."""

from types import SimpleNamespace

import anthropic
import httpx2
import pytest

from app.recommendations import claude_interpreter
from app.recommendations.claude_interpreter import (
    ClaudePreferenceInterpreter,
    ClaudePreferences,
    to_interpretation,
)
from app.recommendations.interpreter import RuleBasedPreferenceInterpreter, get_interpreter
from conftest import headers

URL = "/api/v1/recommendations/cars"


def prefs(**changes):
    values = dict(
        max_budget=None, min_budget=None, makes=[], models=[], exclude_makes=[],
        exclude_fuels=[], body_type=None, fuel_type=None, transmission=None,
        drivetrain=None, min_year=None, max_mileage=None, min_seats=None,
        seats_required=False, location=None, priorities=[], notes=[],
    )
    return ClaudePreferences(**{**values, **changes})


class FakeMessages:
    def __init__(self, outcome):
        self.outcome = outcome
        self.calls = []

    def parse(self, **request):
        self.calls.append(request)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def fake_client(monkeypatch, outcome):
    messages = FakeMessages(outcome)
    client = SimpleNamespace(beta=SimpleNamespace(messages=messages))
    monkeypatch.setattr(claude_interpreter, "_client", lambda: client)
    return messages


def answer(parsed, stop_reason="end_turn"):
    return SimpleNamespace(parsed_output=parsed, stop_reason=stop_reason, _request_id="req_test")


def test_negation_becomes_exclusions():
    result = to_interpretation(
        prefs(max_budget=30000, makes=["toyota", "BMW"], exclude_makes=["bmw"],
              exclude_fuels=["Diesel"], fuel_type="Diesel", body_type="SUV",
              priorities=["family", "family"])
    ).inferred
    assert result == {
        "max_budget": 30000,
        "makes": ["Toyota"],
        "exclude_makes": ["BMW"],
        "exclude_fuels": ["Diesel"],
        "body_type": "SUV",
        "priorities": {"family": 2},
    }


def test_out_of_range_values_dropped_and_seats_mandatory():
    result = to_interpretation(
        prefs(max_budget=5, min_budget=50000, min_year=1500, max_mileage=-1,
              min_seats=7, seats_required=True, location="auckland",
              makes=["x" * 101], notes=["a" * 500, "b", "c", "d"])
    )
    assert result.inferred == {
        "min_budget": 50000, "min_seats": 7, "mandatory": ["min_seats"], "location": "Auckland",
    }
    assert len(result.notes) == 5 and len(result.notes[2]) == 300


def test_successful_call_uses_structured_output(monkeypatch):
    messages = fake_client(monkeypatch, answer(prefs(max_budget=25000, exclude_fuels=["Diesel"])))
    result = ClaudePreferenceInterpreter(RuleBasedPreferenceInterpreter()).interpret(
        "anything but diesel, 25k max"
    )
    assert result.inferred == {"max_budget": 25000, "exclude_fuels": ["Diesel"]}
    request = messages.calls[0]
    assert request["output_format"] is ClaudePreferences
    assert request["model"] == "claude-haiku-5-5"
    assert "fallbacks" not in request  # Haiku has no server-side fallback
    assert "<description>\nanything but diesel, 25k max\n</description>" in request["messages"][0]["content"]


def test_empty_text_skips_api(monkeypatch):
    messages = fake_client(monkeypatch, AssertionError("should not be called"))
    assert ClaudePreferenceInterpreter(RuleBasedPreferenceInterpreter()).interpret("  ").inferred == {}
    assert messages.calls == []


REQUEST = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")


@pytest.mark.parametrize(
    "outcome",
    [
        anthropic.APIConnectionError(request=REQUEST),
        anthropic.AuthenticationError("bad key", response=httpx2.Response(401, request=REQUEST), body=None),
        anthropic.InternalServerError("down", response=httpx2.Response(500, request=REQUEST), body=None),
        TypeError("Could not resolve authentication method."),
        answer(None, stop_reason="refusal"),
        answer(None, stop_reason="max_tokens"),
    ],
)
def test_failures_fall_back_to_rules(monkeypatch, outcome):
    fake_client(monkeypatch, outcome)
    result = ClaudePreferenceInterpreter(RuleBasedPreferenceInterpreter()).interpret(
        "Toyota SUV under $30,000"
    )
    assert result.inferred["max_budget"] == 30000
    assert result.inferred["makes"] == ["Toyota"]
    assert result.notes[0].startswith("AI interpretation was unavailable")
    assert result.provider == "rules"


def test_provider_selection(monkeypatch):
    monkeypatch.setenv("REVV_AI_PROVIDER", "claude")
    assert isinstance(get_interpreter(), ClaudePreferenceInterpreter)
    monkeypatch.setenv("REVV_AI_PROVIDER", "rules")
    assert isinstance(get_interpreter(), RuleBasedPreferenceInterpreter)


def test_endpoint_applies_ai_exclusions(client, monkeypatch):
    monkeypatch.setenv("REVV_AI_PROVIDER", "claude")
    fake_client(monkeypatch, answer(prefs(max_budget=100000, exclude_makes=["BMW"])))
    response = client.post(URL, headers=headers(), json={"text": "anything except a BMW"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["interpreted"]["exclude_makes"] == ["BMW"]
    assert body["provider"] == "claude"
    makes = {item["vehicle"]["make"] for item in body["matches"] + body["near_matches"]}
    assert makes and "BMW" not in makes


def test_form_choice_beats_ai_exclusion(client, monkeypatch):
    monkeypatch.setenv("REVV_AI_PROVIDER", "claude")
    fake_client(monkeypatch, answer(prefs(exclude_makes=["BMW"], exclude_fuels=["Diesel"])))
    response = client.post(
        URL, headers=headers(),
        json={"text": "no BMW, no diesel", "max_budget": 100000, "makes": ["BMW"], "fuel_type": "Diesel"},
    )
    assert response.status_code == 200, response.text
