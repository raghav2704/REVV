# AI-first dealer analytics and buyer AI

Status: built and tested locally on branch `ai-dealer-features` (3 Dec 2026), based on `dealer-analytics`.
No migration. No deploy. Builds on [SELLER_ANALYTICS.md](SELLER_ANALYTICS.md).

Every AI feature works with no API key: Claude (`claude-opus-5-5`, effort `low`, server-side refusal
fallback) is used only when `REVV_AI_PROVIDER=claude`. It runs inside the shared daily spend cap
(`REVV_AI_DAILY_BUDGET_USD`), records usage per feature, and every model answer goes through a
grounding check. On any failure (off, over budget, refusal, truncation, ungrounded, provider error)
the complete rules-based answer is used and the UI says so.

## Dealer analytics (`/seller-studio/performance`)

| Chart | What it shows | Interaction |
|---|---|---|
| Views over time | Daily views, all listings or one listing | Crosshair tooltip (hover/tap), arrow keys read each day, **range brush** below the chart (drag to zoom, drag inside to pan, or focus a handle and use arrows, Shift = a week, Home/End), "Reset zoom", table view. With one listing selected, orange diamonds mark **price changes** (tooltip + table column) |
| Buyer funnel | Views → watchlist adds → enquiries → offers in the window, with step rates | Each bar focusable/hoverable with rate detail; "Zoom past views" rescales to the later stages (views bar marked off-scale); table view |
| Days on market | Share of your active listings vs the rest of REVV in 0–7 … 90+ day bands, medians | Per-bar tooltips, arrow keys, table view |
| Price vs the market (per listing) | Comparable listings by km (x) and price (y), your car as an orange diamond, the estimated range as a band | Toggle *adjusted to your car* / *asking prices*; nearest-point hover (28 px), arrow keys step through points, click/Enter opens a comparable; hollow = demo; table view. Also in the Price guidance panel |

**Drill-down:** the "Show" selector above the views chart, the "Charts" button on each listing row,
or "See its charts" on an AI review card focuses one listing: its views (with price changes), its
funnel and its market scatter. "Back to all listings" returns.

Charts are hand-written SVG (no library), share `components/charts/chartKit.tsx`, and use a palette
validated with the dataviz validator against the card surface `#0d1626`: market blue `#3987e5`,
"yours" orange `#d95926` (always the seller's own listings and actions), band aqua `#199e70`, and a
4-step ordinal blue ramp for the funnel. Every chart has a table view and works with keyboard and touch.

### Definitions

- **Funnel**: each stage counted separately inside the window (NZ days). Watchlist adds only count
  watches still on a watchlist. It's a volume funnel, never a per-person path.
- **Days on market**: active listings only. "Rest of REVV" excludes demo listings and your own.
  Listings live before migration 010 have estimated start dates; when fewer than 5 market listings
  have real dates the median is flagged as loose and **never cited** by the inventory review.
- **Adjusted price**: the comparable's asking price moved to your car's year and km with the price
  guidance rules (~8% per model year, ~1.5% per 10,000 km, capped ×0.6–×1.6).

## Dealer AI

### Inventory review: which cars to reprice (`POST /api/v1/seller/inventory-review`)

Rules decide every recommendation from the seller's own figures. Each recommendation carries the
reasons and numbers that triggered it:

| Action | When |
|---|---|
| Respond to the open offer | An offer awaits the seller (shows the gap to asking price; never says accept/reject) |
| Review the price | Estimate puts it above the comparable range; or stale (≥21 days, or 1.5× a reliable market median) while above the range's middle. Suggests the top of the range, never below |
| Improve the listing first | Stale with < 4 photos or ≥ 3 missing details, and the price isn't above range |
| Hold your price | Already below comparable asking prices |
| Keep monitoring | Nothing stands out |

Claude (optional) only writes a 2–4 sentence briefing from those results. The briefing is rejected
if it contains any number not in the results, or banned claims (warranty, "will sell", "sell faster",
"guarantee", …). REVV never changes a price.

### Lead-reply drafts (`POST /api/v1/seller/conversations/{id}/reply-draft`)

In Messages, the seller sees "✦ Draft a reply with REVV AI". The draft fills the message box and
**nothing is sent**. It uses only the listing's recorded fields (no plate, VIN, price or seller
description), this buyer's offer status and the last 6 messages (untrusted, delimited). Anything not
recorded becomes a `[bracketed placeholder]`, and **Send stays disabled until every placeholder is
filled or removed**. It never states or negotiates a price or accepts/rejects an offer (`$`, NZD and
"accept your offer" are rejected in Claude output). Rules fallback detects topics (availability,
price, viewing, history, km, WOF/rego, finance, trade-in, inspection, location).

## Buyer AI

| Feature | Route | Notes |
|---|---|---|
| Ask about this car (listing page) | `POST /api/v1/cars/{id}/ask` `{question}` ≤300 chars | Grounded only in recorded fields (not the description). Says what the listing doesn't record and suggests questions for the seller. Demo listings always say "not for sale" |
| Cost to own (listing page) | `GET /api/v1/cars/{id}/ownership-cost?km_per_year=2000–60000&years=1–5` | Rules only: fuel/charging (estimated from body, engine, fuel), RUC (diesel, EV, half for PHEV), rego, WOF, servicing band, tyres, insurance band, depreciation. Every assumption listed; constants at the top of `analytics/ownership.py` (Dec 2026 figures, update there) |
| Natural-language alerts (Saved searches) | `POST /api/v1/saved-searches/interpret` `{text}` | Preview only: turns text into the existing saved-search filters (Claude interpreter if enabled and under the cap, else rules), shows chips and today's match count; the buyer saves with the existing `POST /api/v1/saved-searches`. Alerts exclude demo listings. The alert name is built from the filters, never the typed text |

## Security

Every new route needs a session and is rate limited per user (and per IP for writes); writes call
`verify_write_origin`.

| Route | Access | Limits |
|---|---|---|
| `POST /seller/inventory-review` | Caller's own listings only | 10/min IP, 30/h user |
| `POST /seller/conversations/{id}/reply-draft` | The conversation's **seller** only; buyer 403; non-participants (admins included, matching the messaging routes) 404 | 20/min IP, 60/h user |
| `POST /cars/{id}/ask` | Active listings; drafts only for owner or admin (others 404) | 30/min IP, 40/h user |
| `GET /cars/{id}/ownership-cost` | Same visibility as /ask | 120/min user |
| `POST /saved-searches/interpret` | Any signed-in user; saves nothing | 20/min IP, 60/h user |
| `GET /seller/analytics`, `/listings/{id}/analytics`, `/pricing` | Unchanged; responses gained `funnel`, `days_on_market`, `price_history`, `adjusted_price_nzd` | Unchanged |

Prompts treat questions, buyer messages and listing titles as untrusted data. No prompt or answer
content is logged; usage logs carry counts only.

## Code

- Backend: `app/ai/grounded.py` (shared Claude call + grounding), `app/ai/listing_qa.py`,
  `app/ai/inventory.py`, `app/ai/lead_reply.py`, `app/analytics/market.py`,
  `app/analytics/ownership.py`, `app/routes/buyer_ai.py`, additions to `app/routes/seller_tools.py`,
  `app/analytics/metrics.py`, `app/analytics/pricing.py`.
- Frontend: `components/charts/` (chartKit, FunnelChart, DaysOnMarketChart, MarketScatter),
  `components/seller/ViewsChart.tsx` (brush + markers), `components/seller/InventoryReview.tsx`,
  `components/ListingAI.tsx`, `components/AlertFromText.tsx`, `components/ReplyDraftButton.tsx`,
  `lib/api.ts`; pages `seller-studio/performance`, `cars/[id]`, `messages`, `saved-searches`.
- `next.config.ts` and `cars/[id]/page.tsx` read an optional `REVV_API_ORIGIN` (default
  `http://127.0.0.1:8000`) so a second checkout can run its own backend.

## Tests

`backend/tests/test_ai_dealer_features.py` (37 tests, fake Claude, no network): sessions on every
route, origin checks, rate limit, seller-only drafts and IDOR (buyer/outsider/admin/missing), inactive
listing visibility, input validation, rules answers and whole-word keyword matching, Claude accepted
when grounded, rejected for unsupported numbers/banned claims/refusal/errors, spend cap blocks calls,
usage recorded, demo notice, plate/VIN/price never sent, TCO arithmetic and RUC rules, alert preview
round-trips through `preferences_from_query` and saves nothing, reply drafts never send or negotiate,
reprice rules, briefing grounding, funnel window, days-on-market split/demo exclusion, unreliable
medians never cited, price history and scatter fields.

Run: `backend/.venv/bin/python backend/tests/run_security.py`. Result 3 Dec 2026: all pass except
`test_advisor.py::test_daily_budget_cap_stops_model_calls`, which already failed on `bc620d2`/`dealer-analytics`.

## Verified in the browser

Against an isolated copy of the local DB (`revv_ai_preview`, seeded with fictional "DEMO — NOT FOR
SALE" listings and fictional accounts), at 1366 px and 375 px: dashboard KPIs, AI review cards,
drill-down with price markers, brush zoom and tooltip, funnel scale toggle, days-on-market chart,
market scatter, listing Q&A and cost to own, reply draft (Send blocked until placeholders filled),
and alert preview and save. No horizontal overflow at 375 px. `revv_db` was not written.

## Limitations and follow-ups

- The existing `ClaudePreferenceInterpreter` (finder) doesn't record usage in `ai_usage_daily`; the
  alert route checks the cap before using it, but its spend isn't counted. Worth routing it through
  `app/ai/grounded.py`/`usage.record`.
- TCO uses broad NZ averages, not real economy data, insurance quotes or service history.
- Inventory review and funnel are per account (no dealer organisations yet).
- With today's mostly-demo local data, real listings rarely have 3 comparables, so the scatter and
  reprice suggestions often show "no estimate".
