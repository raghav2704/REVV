# Dealer Premium: AI listing analysis (beta)

Sellers with premium access get an **AI listing analysis** panel in Seller Studio. For one of their listings it shows:

- **Price check:** how the price compares with active REVV listings of the same make and model within two years (median and typical range). It needs at least 3 comparable listings and says so when there aren't enough.
- **Listing quality:** photos, description length, missing details, WOF.
- **Engagement:** views, watchers, offers, highest open offer.
- **AI advice** (Claude Haiku 5.5): headline, pricing comment, prioritised improvements, strengths, and questions buyers will ask.

All figures are computed by REVV from its own database. The AI only explains them, so it can't make up market prices.

## Beta access (no payments yet)

Access is stored in `premium_entitlements`:

| plan | meaning |
|---|---|
| `beta` | granted free by an admin during the invite-only beta |
| `premium` | reserved for paid subscriptions later; beta tools cannot change it |

Admins grant and remove beta access on the **Admin** page, under "Premium AI beta access", by the dealer's email. The dealer must register first. `REVV_PREMIUM_BETA_OPEN=true` gives every signed-in seller access (off by default).

## Setup

1. Apply the migration: `psql revv_db -f backend/migrations/007_premium_ai_beta.sql`
2. In `backend/.env` (never committed):
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   # optional
   REVV_DEALER_AI_MODEL=claude-haiku-5-5
   REVV_DEALER_AI_DAILY_LIMIT=20
   REVV_PREMIUM_BETA_OPEN=false
   ```
   Without a key, dealers still see the figures, with a note that AI advice is unavailable.

## Cost controls

- Results are cached for 24 hours per listing. Re-running with unchanged listing data doesn't call the AI again.
- Each dealer has a daily AI limit (default 20 per rolling 24 hours). After that they still get the figures, just without new AI advice.
- Burst limit: 10 analysis requests per minute per dealer.
- Failed AI calls don't count towards the limit.

## Security

- Every endpoint requires sign-in. Analysis requires an active entitlement (403) and ownership of the listing (404 for anyone else's listing, including for admins).
- Unsafe requests are origin-checked against CSRF.
- Only public listing fields, REVV-computed figures and the seller's own description are sent to the AI. VIN, plate, owner and buyer identities, emails and messages are never sent.
- The description is passed as data, and instructions inside it are ignored. AI output is length-limited and control characters are stripped. React renders it as plain text.
- Analyses are deleted along with the listing or the user.

All of this is covered by `backend/tests/test_dealer_premium.py`.

## Endpoints

- `GET  /api/v1/dealer/premium/status`
- `GET  /api/v1/dealer/listings/{id}/ai-analysis`: latest saved analysis
- `POST /api/v1/dealer/listings/{id}/ai-analysis`: run the analysis
- `GET  /api/v1/dealer/admin/beta-access`: admin only
- `PUT  /api/v1/dealer/admin/beta-access`: admin only, `{email, enabled, note}`
