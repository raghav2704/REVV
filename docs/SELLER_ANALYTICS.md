# Seller analytics and seller AI tools

Status: built and tested locally (2 Dec 2026). Applies to every seller account. REVV has no
dealership, organisation, branch or staff-role tables yet, so "portfolio" means *the listings
owned by the signed-in account*. Dealer organisations are future work (see Limitations).

Page: **`/seller-studio/performance`** (linked from Seller Studio as "Performance & pricing").

## What it shows

| Area | Contents |
|---|---|
| KPI tiles | Views in the last 7 days (with change vs the previous 7), watchers, enquiries, offers (and how many await you), offer rate, best open offer, average days listed |
| Views over time | Daily views for 7, 30 or 90 days. Lightweight SVG chart (no chart library), hover/touch tooltip, arrow-key reading, "Show as table" view |
| What to do next | Insights for active listings, most urgent first: offers awaiting a reply, no or few photos, slow-moving stock, missing key specs, price position (estimate) |
| Listing performance | Sortable table (cards with a sort menu below 768 px): views 7d/30d, watchers, enquiries, offers, best open offer, days listed, price, price changes, estimated price position |
| Listing tools | Per listing: **Price guidance** and **Description writer** |

Empty, loading, error and signed-out (`SignInRequired`) states are handled. Layout checked at
375 px and 1366 px.

### Metric definitions

- **Views**: de-duplicated daily views, one per viewer per listing per NZ calendar day, from
  signed-in and signed-out visitors. The owner's own views and obvious bots are never counted.
  "7 days" = today plus the previous 6 days.
- **Watchers**: number of watchlists containing the listing. Never who.
- **Enquiries**: buyer conversations about the listing.
- **Offers**: negotiations opened. **Best open offer** = highest current amount among offers
  awaiting either side (`pending_seller`, `pending_buyer`).
- **Offer rate**: offers ÷ all-time views × 100 (blank with no views).
- **Days listed**: whole days since the listing first went live (`vehicles.listed_at`).
- **Price changes**: count of recorded price edits, and the price before the first one.

## Migration 010 (`backend/migrations/010_seller_analytics.sql`)

Additive only; code on other branches ignores it safely.

1. `vehicles.listed_at` + `vehicles.listed_at_estimated`, with trigger `vehicles_stamp_listed_at`
   that stamps `listed_at` the first time a listing becomes active (any write path).
   Listings already active when the migration ran were backfilled with the migration time and
   flagged estimated: the dashboard shows "≥N days" for them (and "—" on day one).
2. `vehicle_price_changes` + trigger `vehicles_record_price_change`: append-only price history.
3. `vehicle_anon_view_events` + `analytics_daily_salts`: signed-out views (see Privacy).

Applied locally on 2 Dec 2026 after a backup:
`~/REVV-backups/revv_db_before_010_20261202-153814.dump`.

To apply elsewhere: back up first, then
`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/migrations/010_seller_analytics.sql`.
The runtime role needs SELECT/INSERT/DELETE on `analytics_daily_salts` and SELECT/INSERT on
`vehicle_anon_view_events` and `vehicle_price_changes` (plus USAGE on its id sequence): the
triggers run with the privileges of whoever updates `vehicles`.

## API

All routes need a session. Listing routes return 404 for unknown listings and 403 for listings
the caller doesn't own (admins may inspect any listing), matching the listing edit routes.

| Route | Purpose | Limits |
|---|---|---|
| `GET /api/v1/seller/analytics?days=7\|30\|90` | Caller's portfolio: KPIs, series, listings, insights | 120/min per user |
| `GET /api/v1/seller/listings/{id}/analytics?days=` | One listing (owner or admin) | 120/min per user |
| `GET /api/v1/seller/listings/{id}/pricing` | Price guidance (owner or admin) | 60/min per user |
| `POST /api/v1/seller/listings/{id}/description-draft` | Draft description, body `{"tone": "standard"\|"short"}`. Origin-checked | 20/min per IP, 30/hour per user |
| `POST /api/v1/deals/vehicles/{id}/view` | Record a view (now also signed-out). Origin-checked | 120/min per user or IP |

Code: `backend/app/analytics/` (views, metrics, pricing), `backend/app/ai/listing_writer.py`,
`backend/app/routes/seller_tools.py`. Frontend: `frontend/src/app/seller-studio/performance/`,
`frontend/src/components/seller/`.

## Privacy and view counting

- Signed-in views are keyed by user id (existing `vehicle_view_events`).
- Signed-out views are keyed by `SHA-256(daily salt ‖ listing ‖ client address ‖ user agent)`.
  The 32-byte salt is random per NZ day, stored only in `analytics_daily_salts`, and deleted
  after two days, so keys can't be recomputed or linked across days. **No IP address or user
  agent is stored.** Including the listing id stops keys linking one visitor's listings within a day.
- Bot filtering: requests need an allowed `Origin` (the existing CSRF check, so plain crawlers
  never reach it), a browser-like user agent (no bot/crawler/headless/HTTP-library agents), and
  no `Sec-Purpose: prefetch`.
- Sellers see counts only: never who viewed, watched or enquired.

## Price guidance (estimate)

Comparables are other **active** REVV listings, found in widening tiers until at least 3 exist:
same make and model (±4 years), then same make and body (±3 years), then same body and fuel
(±3 years). Each comparable's asking price is adjusted to the subject's age (~8% per model year)
and kilometres (~1.5% per 10,000 km), capped at ×0.6–×1.6; extreme outliers are dropped. The
suggested range is the interquartile range (at least ±4% around the median), rounded to $250.

- **Hidden with fewer than 3 comparables**, which says how many were found.
- Always labelled an estimate, with the comparable count, the basis and the reasons.
- Real listings are never compared with demo ("DEMO — NOT FOR SALE") listings. Demo listings
  may be, and the result says "Includes demo listings".
- It uses asking prices, not sale prices, and knows nothing about condition, history or options.

## Description writer

- Uses **only the listing's own recorded fields** (year, make, model, variant, body, colour, km,
  fuel, transmission, drivetrain, engine, seats, condition, origin, location, and WOF/rego dates
  only if still current). Never the plate, VIN, price, owner, or the existing description.
- **Claude path** (`REVV_AI_PROVIDER=claude`): `claude-opus-5-5` through the shared AI layer
  (`app/ai/client.py`), effort `low`, server-side refusal fallback, daily spend cap enforced and
  usage recorded (`feature=listing_writer`). The draft is rejected (rules template used instead)
  on refusal or truncation, if it's empty or over 1,500 characters, or if it **fails the
  grounding check**: any number not derivable from the facts, or banned claims ($, NZD, warranty,
  finance, accident-free, one owner, full service history, email/URLs).
- **Rules path** (default, and every fallback): deterministic template where each phrase maps to
  one field. Lists missing fields so the seller can add them, and warns about expired WOF/rego.
- Demo listings: every draft starts with "DEMO — NOT FOR SALE. This is a fictional REVV showcase listing."
- **Seller review is required**: the draft appears in an editable box, and "Save to listing"
  (the normal `PATCH /api/v1/cars/{id}`) stays disabled until the seller confirms they've
  checked it against the car. Generating a draft never saves anything.

## Tests

`backend/tests/test_seller_analytics.py` (26 tests; run the whole suite with
`backend/.venv/bin/python backend/tests/run_security.py`): view de-duplication (signed-in and
signed-out), owner and bot exclusion, no stored address, salt deletion, origin checks,
ownership/IDOR on every route, metric accuracy (7/30-day windows, offers, best open offer,
offer rate, price history, days listed), insights, `listed_at` stamping, the comparables
threshold (including demo and inactive exclusion), age/km adjustment and tier widening, and the
description writer with a fake Claude client (grounded draft, ungrounded/refused/error/budget
fallbacks, no plate/VIN/price/description sent, demo notice).

## Limitations and follow-ups

- **No dealer organisations yet.** Analytics are per account. Organisations, branches, staff
  roles and per-branch rollups need their own tables and permission model.
- **Signed-out de-duplication is best-effort.** A visitor who changes network or browser counts
  again; people sharing an address and browser build count once. The client address must be
  the real one: uvicorn trusts `X-Forwarded-For` from 127.0.0.1 (the Next.js proxy), and the
  production proxy must append the real client address (see `SECURITY-OPERATIONS.txt`). Locally,
  with no outer proxy, a script could spoof the header to inflate a listing's view count within
  the rate limit. Counts are only shown to that listing's owner, so the impact is limited.
- Views before 2 Dec 2026 exist only for signed-in viewers. Signed-out views start from migration 010.
- `listed_at` is backfilled for listings that were already live, and a relisted car keeps its
  first listed date.
- Price guidance compares asking prices on REVV only. With today's mostly-demo local data, most
  real listings have fewer than 3 comparables, so no guidance is shown.
- The comparable pool is read per request (capped at 20,000 active listings). Precompute or
  cache it if the marketplace grows large.
- The older `GET /api/v1/deals/seller/overview` (Seller Studio) still counts signed-in views only.

## Follow-on work

Interactive charts (brush zoom, funnel, days on market, market scatter), the AI inventory review,
lead-reply drafts and buyer AI are documented in [AI_DEALER_FEATURES.md](AI_DEALER_FEATURES.md).
