"""REVV's AI service layer.

Everything that talks to a model goes through here: configuration, the shared
client, the daily spend cap and usage accounting. Features (the car advisor
today; seller price guidance later) build on it and always keep a rule-based
fallback, so REVV works with no API key, when the cap is reached, or when the
model provider is unavailable.
"""
