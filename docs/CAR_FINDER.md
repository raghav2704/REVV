# REVV Smart Car Finder — implementation and verification

Date: 25 November 2026. Scoring version: 2.0.

## Delivered

The local `/ai-car-finder` page uses `POST /api/v1/recommendations/cars`. It ranks existing active public listings, uses existing uploaded listing photos, and links to existing vehicle details. No vehicle, account, message, offer or watchlist records are created or changed. Existing security work is preserved. No commit or push was made.

Advanced controls include adjustable criterion importance, manufacturer/fuel exclusions, minimum seating, explicit must-have filters, optional hiding of marked demo listings, sorting, budget ranges and up to three vehicles compared side by side. Empty results offer explicit preference adjustments; hard limits are never silently relaxed. Near matches are opt-in, separate and at most 10% over budget, with the exact excess shown.

## Evidence-based scoring

Supported fit = 100 × earned weighted points / all selected criterion weights. Unknown information earns no supported points but remains explicitly unknown, rather than being described as a defect. Evidence coverage is the proportion of selected weight with recorded data. Fit on recorded criteria is also available in the expanded explanation. Each criterion returns its weight, weight share, fit, status, explanation and score contribution.

Base weights: budget 3; manufacturer, model, body, fuel and seating 2; kilometres, transmission and drivetrain 1.5; minimum year and location 1. User criterion importance scales these by 0.5, 1 or 1.5. Personal preference weights are 2 × importance (1–3). Family practicality uses listed seating only; family and seating overlap is combined into one criterion. Reliability, performance, economy, luxury and ownership cost stay unknown because this database does not provide sufficient verified evidence. There are no brand-based quality assumptions.

Budget is fully matched within the ceiling; optional over-budget fit decreases linearly to zero at 10% excess. Year preference loses 10 percentage points per year below the selected minimum. Mileage preference decreases linearly with excess relative to max(preferred kilometres, 10,000). Categorical preferences match exactly, models normalize hyphens/spaces and the demo suffix, and location uses case-insensitive substring matching. Default ties resolve by evidence coverage, price, year, kilometres and ID. Alternative sorts use price/year/kilometres first, with deterministic matching ties.

## Free architecture and limitations

`REVV_AI_PROVIDER=rules` selects a deterministic interpreter through a provider interface. No AI SDK, paid API, external model or buyer-profile storage is used. Unsupported providers fail closed with 503. Tests block outbound socket/URL connections for recommendation execution.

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
