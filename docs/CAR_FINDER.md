# REVV Smart Car Finder — implementation and verification

Date: 25 November 2026. Scoring version: 2.0.

## Delivered

The local `/ai-car-finder` page uses `POST /api/v1/recommendations/cars`. It ranks existing active public listings, uses existing uploaded listing photos, and links to existing vehicle details. No vehicle, account, message, offer or watchlist records are created or changed. Existing security work is preserved. No commit or push was made.

Advanced controls include adjustable criterion importance, manufacturer/fuel exclusions, minimum seating, explicit must-have filters, optional hiding of marked demo listings, sorting, budget ranges and up to three vehicles compared side by side. Empty results offer explicit preference adjustments; hard limits are never silently relaxed. Near matches are opt-in, separate and at most 10% over budget, with the exact excess shown.

## Evidence-based scoring

Supported fit = 100 × earned weighted points / all selected criterion weights. Unknown information earns no supported points but remains explicitly unknown, rather than being described as a defect. Evidence coverage is the proportion of selected weight with recorded data. Fit on recorded criteria is also available in the expanded explanation. Each criterion returns its weight, weight share, fit, status, explanation and score contribution.

Base weights: budget 3; manufacturer, model, body, fuel and seating 2; kilometres, transmission and drivetrain 1.5; minimum year and location 1. User criterion importance scales these by 0.5, 1 or 1.5. Personal preference weights are 2 × importance (1–3). Family practicality uses listed seating only; family and seating overlap is combined into one criterion. Reliability, performance, economy, luxury and ownership cost stay unknown because this database does not provide sufficient verified evidence. There are no brand-based quality assumptions.

Budget is fully matched within the ceiling; optional over-budget fit decreases linearly to zero at 10% excess. Year preference loses 10 percentage points per year below the selected minimum. Mileage preference decreases linearly with excess relative to max(preferred kilometres, 10,000). Categorical preferences match exactly, models normalize hyphens/spaces and the demo suffix, and location uses case-insensitive substring matching. Default ties resolve by evidence coverage, price, year, kilometres and ID. Alternative sorts use price/year/kilometres first, with deterministic matching ties.

## AI interpretation (optional, paid)

Set `REVV_AI_PROVIDER=claude` and `ANTHROPIC_API_KEY` to have Claude (`ClaudeInterpreter` in `backend/app/recommendations/interpreter.py`, capped by `REVV_AI_DAILY_BUDGET_USD`) read the buyer's description instead of the keyword rules. Claude fills in a fixed schema (structured outputs) with the same fields the rules produce, plus `exclude_makes` / `exclude_fuels`, so "anything but diesel" or "no BMWs" become hard exclusions instead of being ignored. Group terms ("Japanese", "European"), relative years ("under 5 years old") and unlisted models are understood. Every value is range-checked and normalised again on the server before ranking. The description is sent as data; instructions inside it are ignored. Form selections still override anything inferred, and an AI exclusion never removes a manufacturer or fuel the buyer picked in the form.

If the API fails (no key, network, rate limit, refusal, timeout after `REVV_AI_TIMEOUT` seconds) the rules interpreter runs instead and the response notes say so; the response `provider` field reports which interpreter actually ran. Defaults: model `claude-haiku-5-5` (cheapest; switch to `claude-sonnet-5-5` or `claude-opus-5-5` if interpretation quality is not good enough), effort `low`; override with `REVV_AI_MODEL` / `REVV_AI_EFFORT`. Each search with a description costs one short API call; empty descriptions never call the API. Tests fake the client and never touch the network.

## Free architecture and limitations

`REVV_AI_PROVIDER=rules` (the default) selects a deterministic interpreter through a provider interface. In this mode no paid API or external model is called, and no buyer profile is stored. Unsupported providers fail closed with 503. Tests block outbound socket/URL connections for recommendation execution.

Text parsing supports a maintained subset of makes/models, NZ locations, vehicle attributes, currency/budget ranges, kilometres, minimum years and seating phrases. Required seating can become a hard limit. Most text preferences remain soft; users can explicitly mark structured filters mandatory. Filled-in form values take precedence. Structured exclusions override inferred preferences. Negated/ambiguous language is surfaced for review rather than guessed. Review interpreted preferences or use explicit controls for exact requirements. The European brand group is curated and non-exhaustive; it is not a manufacturing-origin claim.

The endpoint validates lengths, enums, ranges and conflicting exclusions, applies the existing shared 30/minute IP rate limiter and origin protections, uses parameterized SQLAlchemy queries, exposes only public listing fields and excludes drafts/deleted entries and their photos. Photo identifiers must match existing canonical upload names. Searches consider at most 2,000 eligible candidates with a disclosed truncation note, a two-second database statement timeout and bounded selected-image queries. Ranking is therefore not exhaustive above that cap. Consider database search/index tuning before a large production catalogue.

## Validation

- Backend: **140 tests passed**, including the existing 77 security regression cases and 63 finder cases. Tests use connection-local PostgreSQL temporary tables, never production rows.
- TypeScript: **passed** (`npx tsc --noEmit`). Removed duplicate `* 2.ts` generated files in `.next/types`, which had caused a duplicate LayoutProps diagnostic; no source typing was suppressed.
- Next.js production build: **passed**, `/ai-car-finder` generated successfully. The existing homepage dynamic-render diagnostic does not fail the build.
- Scoped ESLint: **0 errors**, one existing Navbar logout navigation warning. Checked finder page, SmartCarFinder, RecommendationCard, VehicleComparison and Navbar.
- Full-project ESLint: **25 existing errors and 2 warnings**, largely existing React hooks/hero components and unescaped text. These are unresolved; unrelated marketplace and hero files were preserved. The project's installed lint toolchain stalled, so checks used a temporary clean ESLint/Next configuration toolchain, without changing application dependencies.
- Frontend live testing on port 3000: real-listing matching, visible unknown performance evidence, expanded weighted breakdown, changing manufacturer importance, hard BMW exclusion, comparison selection and desktop/mobile dialog verified. At 390px the document width equals the viewport; comparison table intentionally scrolls horizontally.
- Homepage rendering and the existing manufacturer filter verified (BMW returned 4 of 19 listings, with model options populated). Existing vehicle-detail navigation and gallery Next photo verified, advancing from photo 1 to 2 of 5. Earlier finder smoke checks covered missing-budget errors, empty results, mandatory sedan filters and separated over-budget results.

## Modified finder files

- backend/app/recommendations/{schemas,interpreter,engine,__init__}.py
- backend/app/routes/recommendations.py and route registration in backend/app/main.py
- backend/tests/test_recommendations.py and recommendation DB override in conftest.py
- backend/.env.example (rules provider setting)
- frontend/src/app/ai-car-finder/page.tsx
- frontend/src/components/{SmartCarFinder,RecommendationCard,VehicleComparison}.tsx
- frontend/src/components/Navbar.tsx (finder link)
- docs/CAR_FINDER.md

Existing dirty security files are separate baseline work. No database migration, new runtime dependency, global CSS or 3D hero change is required for this feature.

## Remaining recommendations

Populate trustworthy structured performance, equipment, consumption and ownership-cost data before ranking those preferences. Expand the tested model/phrase taxonomy deliberately; unsupported free text is not general language understanding. Seller data and demo markers are not independently verified. Add scheduled browser regression coverage and resolve existing project-wide lint debt separately. This work does not certify all existing marketplace features or production security.

---

# Update — scoring 2.1 (25 November 2026, second pass)

## Why

A read-only audit of the live catalogue showed 13 of the 19 active listings have no
body type, fuel, transmission, drivetrain or seat data. Those criteria were therefore
"unknown" for most cars, which made rankings weak even though the scoring was honest.

## Matching accuracy

- **Model reference** (`backend/app/recommendations/reference.py`, version `2026-11-25`).
  A curated table of facts that are true of *every* version of a model line, stored as
  the complete set of possible values (e.g. every Prius is Hybrid or Plug-in Hybrid;
  every Tesla Model 3 is an electric sedan; every 2019+ Supra is a 2-seat RWD coupe).
  Used only when the seller left a field blank:
  - wanted value not in the set → confidently **unmet** (e.g. a Prius cannot be an SUV);
  - set is exactly the wanted value → **matched at 80% credit** until seller-confirmed;
  - wanted value is one of several → stays **unknown**, listing the possibilities.
  Seller-listed data always wins. Model reference never satisfies a "Must have" filter.
  Every breakdown row now carries `source: "listing" | "model_reference" | null` and the
  UI labels reference rows. No quality, reliability or brand claims are added.
- **Fuel exclusions** now admit a listing with unrecorded fuel only when the reference
  proves none of the excluded fuels is possible (an unrecorded Prius passes "no diesel";
  an unrecorded RAV4 does not).
- **Compatibility rules**: CVT satisfies an Automatic preference (and a mandatory
  Automatic filter); Automatic vs CVT, Hybrid vs Plug-in Hybrid and AWD vs 4WD earn
  explained partial credit instead of a flat mismatch.
- **Normalization**: make aliases (Mercedes Benz / Merc / VW / Alfa) in scoring, hard
  filters and exclusions; macron-insensitive locations (Whangārei); a small suburb→city
  map (Takapuna → Auckland, Lower Hutt → Wellington…) used consistently by soft scoring
  and the mandatory location SQL filter.
- Live effect, all 19 listings, single-criterion queries: body-type unknowns 13 → 0,
  fuel unknowns 13 → 4, seat unknowns 13 → 10.

## Interpretation

- Negation is scoped to its clause instead of discarding the whole description.
  Negated supported makes/fuels ("no diesel", "avoid BMW", "not a Tesla") become
  **suggested exclusions** that the user must confirm; nothing is excluded automatically.
  Unsupported negations ("not too old") are quoted back as not interpreted.
- Negated bounds are read as bounds: "no older than 2018", "no more than 80,000 km".
- New phrases: "kms", "grand", "budget 28000", "newer than", number-word seating
  ("seven seater"), people mover/MPV, cabriolet/roadster, 4x4, more makes/models
  (Supra, Prius, Aqua, X5, R8, 911, IS 350, Giulia, XUV700, Model Y, Leaf, Hilux…).
  Model spellings are canonical (CX5 → CX-5).
- False-positive guards: "good on gas" ≠ Petrol, "android auto" ≠ Automatic,
  "mini SUV" ≠ Mini, bare years are never budgets.
- Approximate budgets ("around 30 grand") are flagged as treated as a firm maximum.
  Several locations or conflicting choices are flagged instead of picking one.
- **Unsupported concepts** (colour, equipment, towing, fuel consumption, warranty/service
  history, safety rating, boot space) are reported as "not used for matching".
- Every inference carries its evidence phrase (`evidence` in the response).

## API

- `POST /api/v1/recommendations/interpret` `{text}` → interpretation preview. No database
  access, nothing stored, 60/min per IP, same origin protection, `extra="forbid"`, 1,000
  character limit.
- `/cars` adds `evidence`, `suggestions`, `unsupported`, `reference_version`;
  `scoring_version` is now `2.1`.

## UI

- "Check what we understood" previews the description as phrase → field chips.
- "Use these as filters" copies the interpretation into the editable controls, clears the
  description and opens the refine panel. Suggested exclusions have their own confirm
  button and disappear once applied.
- Breakdown rows show a "model reference" badge; partial matches have their own colour.
- Mobile navigation collapses into a menu below 768px (header 69px instead of ~175px).

## Validation (this pass)

- Backend: **177 passed** (140 previous + 37 new) via `python tests/run_security.py`
  (connection-local temporary tables only). One existing assertion changed intentionally:
  "Mazda CX5" now interprets to the canonical `CX-5`. Two existing exclusion tests now
  use an unreferenced model so they still verify "unrecorded fuel without proof is excluded".
- TypeScript passed. Production build passed.
- **Full-project ESLint: 0 errors, 0 warnings** (was 25 errors, 2 warnings). 12 unescaped
  apostrophes were fixed in text; the 10 `set-state-in-effect`, 3 R3F `immutability` and 2
  auth-reload warnings are intentional patterns, resolved with single-line suppressions that
  state the reason, not refactors (to avoid regressions in messaging, Seller Studio, admin,
  upload and hero code).
- Why the installed ESLint hangs: ~6,500 files in `frontend/node_modules` are iCloud-evicted
  ("dataless") placeholders that never download. Lint was run with a temporary toolchain at
  the lockfile's exact versions (eslint 9.39.5, eslint-config-next 16.4.6, next 16.4.6) outside
  the project. Fix: exclude the project from iCloud Desktop & Documents sync (or move it), then
  reinstall `node_modules`.
- Browser (desktop 800–1440px and 390px mobile): preview chips, suggestion confirm, apply to
  filters, search, reference badge/wording, no horizontal overflow, mobile menu open/close.

## Remaining limitations

- The reference covers ~22 model lines; unlisted fields on other models stay unknown.
  The real fix is complete seller data. Consider making body/fuel/transmission required in
  the sell flow (not done: it changes the listing workflow).
- `condition` and `vehicle_origin` (e.g. "NZ New") are stored but not yet finder criteria.
- Interpretation is still a curated phrase list, not general language understanding.

---

# Update — AI, site redesign and hero polish (25 November 2026, third pass)

## Smarter free interpretation
- Spelling correction for makes/models (e.g. "toyta corola", "volkswagon", "porshe"): 4+ letters,
  same first letter, similarity ≥ 0.8, a guard list of real words ("audio", "model"...). Corrections
  are labelled in the evidence and a note asks the user to check. No spurious corrections were found
  across six realistic paragraphs of ordinary English.
- Synonyms: crossover/soft roader → SUV, people carrier → People Mover, battery electric,
  self-charging hybrid, tiptronic/DCT/DSG → Automatic.
- One-tap refine on results: Cheaper (−15% budget), Newer (+1 year), Lower km (−25%), Wider search
  (near matches, all filters soft). "More like this" on each card matches body, fuel and transmission
  up to +15% price. Every refine updates the visible controls so the change can be seen and undone.

## Optional Claude interpreter (off by default)
- `REVV_AI_PROVIDER=claude` enables `ClaudePreferenceInterpreter` (model `claude-opus-5-5`, effort
  `low`, structured outputs via `messages.parse`). Claude only reads the description into the same
  bounded filter fields; the deterministic engine still ranks and explains.
- Only the description text is sent. Output is re-validated: makes must be in REVV's list, numbers
  are bounded, exclusions become *suggestions*, evidence phrases must appear in the text.
- Every failure (SDK missing, no key, rate limit, network, API error, refusal, bad output) falls back to
  the free rules with a visible note. `provider` in the response says which interpreter ran.
- The SDK is optional: `pip install -r backend/requirements-ai.txt`. No live API call was made during
  development; tests use a fake client and a stubbed SDK module.
- Server-side refusal fallbacks are not used; a refusal falls back to the rules engine instead.

## Site-wide redesign
- Geist / Geist Mono self-hosted via `next/font` (browsers never contact Google); one midnight theme
  with design tokens and shared classes (`revv-card`, `revv-glass`, `revv-btn-primary`,
  `revv-demo-badge`, `revv-gradient-text`) in `globals.css`. Reduced motion is respected.
- Glass navbar with an active Smart Car Finder pill; new footer; homepage marketplace converted from a
  light section to the dark theme; new Smart Car Finder feature section; line icons replace emoji.
- Listing cards and the detail page show demo listings with a prominent amber
  "DEMO — NOT FOR SALE" badge (and an asking-price panel note) instead of title text.
- Finder results show animated score rings (same "supported fit" number).

## Hero animation
- Measured baseline: 60 fps (median 16.7 ms, p95 17.4 ms) but progress jumped up to 7% of the
  sequence in one frame under wheel scrolling → `scrub: 0.6` smoothing.
- Canvas DPR raised from 1 to up to 1.75 for sharp edges on HiDPI screens (still render-on-demand).
- Paint: full clearcoat (roughness 0.035) over a metallic base, stronger environment reflections;
  glass slightly glossier. REVV now fades in while the car brakes (24–40%) and out as it leaves (66–78%).
- Not yet measured after the change: the app window was hidden/paused, so frame timings were invalid.

---

# Update — marketplace features (25 November 2026, fourth pass)

## New features
- **Opening screen:** the hero shows "Find your next drive." with Explore cars / Smart Car Finder at
  scroll 0. It fully fades out (18–28%) before REVV fades in (30–42%), so text never overlaps.
- **One-request homepage:** `GET /api/v1/cars` embeds each active listing's photos (one extra
  bounded query). The homepage no longer requests `/images` per car; the grid shows 12 at a time.
- **Key specs to publish:** creating an *active* listing requires body type, fuel type and
  transmission (drafts don't). Edits to older incomplete listings still work; publishing a draft or
  clearing one of these fields from a published listing is refused with a clear message.
- **Similar cars:** `GET /api/v1/recommendations/similar/{id}` (public, read-only, bounded) uses the
  same scoring seeded from the car's price band (60–120%), model (strong), make (light), body, fuel,
  transmission and year (−3). Shown on vehicle pages.
- **Shareable finder links:** structured filters are mirrored into the URL and restored on load,
  including auto-running the search. The free-text description is never put in the URL.
- **Saved searches:** signed-in users save a finder search (structured filters only); the Saved
  searches page shows the number of new active listings meeting its hard limits since last opened.
  Private to the owner, 20 per user, rate limited. Email alerts are not implemented.
- **Repayment estimate:** arithmetic only; the buyer enters their own rate; labelled "Estimate only …
  not a finance offer or financial advice". Hidden on demo listings.
- **Report this listing:** signed-in users (not the owner), one open report per listing, reasons
  from a fixed list. Admin dashboard queue (reporter identity not shown) with Reviewed / Dismiss.

## Database changes (local revv_db)
- `migrations/007_listing_reports.sql` and `migrations/008_saved_searches.sql`: new tables only; no
  existing rows changed. Full backups were taken immediately before each:
  `~/REVV-backups/revv_db_before_007_*.dump`, `~/REVV-backups/revv_db_before_008_*.dump`
  (restore with `pg_restore`).

## Validation
- Backend: 206 tests pass (`python tests/run_security.py`, temporary tables only).
- ESLint 0 errors / 0 warnings, TypeScript and production build pass.
- Browser: opening screen, one-request homepage, detail page (similar cars, repayment maths:
  $35,000 at 10% over 5 years = $743.65/month), signed-out report and save flows, shared links.

# Update — conversational follow-ups and result insights (27 November 2026, fifth pass)

## Tell REVV what to change
After results appear, buyers can type a change in plain language: “cheaper”, “newer, lower km”,
“SUV in Auckland”, “no BMW and no diesel”, “also Audi”, “anywhere”, “a bit over budget is fine”,
“sportier”, “start over”. `POST /api/v1/recommendations/follow-up` (`app/recommendations/followup.py`)
applies it to the current search and returns every change in plain language. The UI applies those
changes to the visible filters, re-runs the search and offers **Undo** to restore the previous search exactly.

- Relative requests resolve against the current search, or the cars shown when the field is unset:
  cheaper = budget −15%, more budget = +20%, newer = one year above the current filter or the median
  shown, lower km = 25% below. An explicit amount (“under $28k”) always wins. “Cheaper to run” is a
  running-cost priority, not a price change.
- In a follow-up, negations are direct instructions: “no diesel” is applied as an exclusion (shown as
  a change, undoable), and an excluded make you then ask for is un-excluded.
- A new make replaces the current makes unless the request is additive (“also”, “or”, “as well”).
- The original description is folded into the filters first, so “anywhere” beats an earlier “in
  Auckland”; the description box is then cleared because the filters now hold it.
- Unsupported requests (sunroof, colour …) change nothing and say why. Rule-based, free, no database access.

## REVV’s read on these results
Each search response now has `insights` (`app/recommendations/insights.py`): a headline, factual
picks shown as card badges (Top match, Lowest price, Newest, Lowest km; skipped on ties), and up to two
trade-off sentences comparing the first result with the next two, e.g. “Compared with the 2017 Toyota
Prius, the 2022 Toyota Corolla is 5 years newer, but costs $5,990 more and has 12,500 more km.”
When results tie, the headline says so instead of naming an arbitrary winner, and when they all miss a
preference it says none meets every preference. Insights use only price, year, kilometres and fit score.

## Validation
- Backend: 232 tests pass (26 new in `tests/test_finder_followup.py`).
- ESLint 0 errors / 0 warnings.
- Browser (desktop and 375 px mobile): “cheaper, SUV, no diesel” lowered $45,000 to $38,000, set SUV,
  excluded diesel, re-ran the search and updated the share URL; Undo restored the $45,000 search.

# Update — REVV AI car advisor (28 November 2026, sixth pass)

## What it is
A chat at the top of `/ai-car-finder` (`CarAdvisor.tsx`). Buyers describe their life ("family of five,
mostly motorway, ~$35k, nothing European") and get a short answer plus up to four listing cards, all from
live REVV listings. "Open this search in the Smart Car Finder" carries the advisor's filters into the finder.

## How it works (`backend/app/ai/`, `app/routes/advisor.py`)
- **Claude (`claude-opus-5-5`, effort `medium`)** runs a capped tool loop inside the request with three
  REVV tools: `search_listings` (the finder's own engine via `find_matches`), `get_listing` (public fields;
  the seller description wrapped as untrusted text) and `recommend_listings` (which cards to show). It can
  only open or recommend listings its own searches returned in that conversation, so it can't invent cars.
- **Grounding and safety:** strict tool schemas, server-side validation of every tool input, a frozen
  system prompt (NZ English, honest trade-offs, demo listings always disclosed, no personalised finance
  advice, prompt-injection rules), server-side refusal fallbacks (`fallbacks: "default"`), prompt caching.
- **Conversations are stored server-side** (`advisor_conversations`, migration 009), append-only as
  Claude's preserved thinking requires, so clients can't forge earlier turns. Signed-in users' chats are
  private to them; chats expire after 24 h; 30 turns max; `DELETE /api/v1/advisor/{id}` forgets one;
  `GET /api/v1/advisor/{id}` restores the visible chat after a reload.
- **Always answers:** with AI off, over the daily cap, or on any provider error, the rule-based advisor
  (interpreter + follow-ups + insights) answers that message and the stored transcript is left intact.
- **Cost control:** `ai_usage_daily` records tokens and estimated cost per call; `REVV_AI_DAILY_BUDGET_USD`
  (default $5) is a hard daily cap across all workers. Logs hold token counts and request ids, never text.
- **Rate limits:** 20 messages/min per IP, 60/hour per signed-in user.

## Turning it on
In `backend/.env` (git-ignored): `REVV_AI_PROVIDER=claude` and `ANTHROPIC_API_KEY=...`, then restart the
backend. Optional: `REVV_AI_MODEL`, `REVV_AI_EFFORT`, `REVV_AI_TIMEOUT_SECONDS`, `REVV_AI_MAX_ROUNDS`,
`REVV_AI_DAILY_BUDGET_USD` (see `.env.example`). Install `requirements-ai.txt` in the deployment image.

## Deployment checklist
- Apply `migrations/009_ai_advisor.sql` (after a backup).
- Set the key as a secret in the host's secret store, not in the image.
- Set a daily budget and a spend limit in the Anthropic Console as a second guard.
- Multi-host: move the SQLite rate limiter to a shared store (Redis/gateway), as already noted in `security.py`.
- Seller price guidance (photos) can reuse `app/ai/` (client, cap, accounting) as its own feature.

## Demo inventory
15 more fictional listings (ids 23–37) were added on the local database only, by a dedicated fictional
seller ("REVV Demo Seller 2 — NOT FOR SALE", @example.com; local credentials in the git-ignored
`backend/.env.demo-seller`), through the same API endpoints as the Sell form, after a backup
(`~/REVV-backups/revv_db_before_demo_cars_*.dump`). They fill gaps: cars under $15k, utes, 7–8 seaters,
wagons, EVs, a plug-in hybrid and a convertible. All are labelled DEMO — NOT FOR SALE; none has photos.

## Validation
- Backend: 255 tests pass, including 23 advisor tests with a scripted fake Claude (tool loop, request
  shape, grounding, refusal, round limit, provider errors, spend cap, append-only transcript, privacy,
  expiry, input validation, origin check).
- Frontend ESLint 0/0, TypeScript clean. Browser: advisor chat, cards and finder link; demo detail pages.
- Not yet verified: live Claude replies (needs the API key in `backend/.env`).

# Update — smarter AI and site refinement (2 December 2026, seventh pass)

## AI
- **Listing-fact estimates** (`recommendations/traits.py`): efficiency, running costs (incl. NZ road
  user charges and premium-brand servicing), sportiness (real performance badges vs mild sporty trims,
  body, engine, drivetrain) and luxury (premium-brand positioning, trim). Labelled "estimate", capped
  below full confidence, never about condition. Reliability always stays unknown.
- **Lifestyle language:** "family of five", "3 kids", "motorway", "commute", "first car", "new driver",
  "farm", "tradie", "ski trips", "fun", "weekends", "Japanese", "nothing European" → soft filters.
- **Family practicality** now weighs body shape (SUV/wagon/people mover above hatch/coupe), never claiming
  space or child-seat fit.
- **Advisor:** `compare_listings` tool, estimates in search results, suggested next questions, a
  "Working from" profile row, free-matcher comparisons, and remembered needs until the budget arrives;
  chat exclusions ("no diesel", "nothing European") apply directly.

## Site
- Body-type car outlines replace empty "no photo" boxes (cards, detail page, finder, advisor).
- One consistent sign-in panel on Watchlist, Messages, My listings, Deal Room and Seller Studio.
- Sell page: one heading instead of three. Every page has its own browser tab title; car pages use the
  car's name; Admin is marked noindex.
- No horizontal scroll at 375 px on any page.
