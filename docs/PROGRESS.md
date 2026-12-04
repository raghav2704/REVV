# REVV development log

Two-week plan agreed 2 December 2026. Updated at the end of every working day.

| Days | Sprint | Goal |
| --- | --- | --- |
| 1–3 | 0 | Private-beta launch: Render deploy, beta gate, password reset, privacy/terms, account deletion, feature flags, merge dealer analytics |
| 4–6 | 1 | Offer expiry, notification centre, watchlist price alerts, message blocking and spam protection |
| 7–10 | 2 | Dealer accounts, organisations, branches, staff roles (backend-enforced), dealer verification, audit log |
| 11–13 | 3 | Leads, bulk/CSV inventory, branch and organisation analytics, admin two-factor login |
| 14 | — | Full regression, security pass, documentation |

Needs from the owner (batched): Render and GitHub sign-in in the browser pane, an email provider
account (Resend or Postmark), the Claude API key, and a review of the privacy policy and terms.

---

## Day 1 — 2 December 2026

**Done**
- AI: lifestyle understanding, listing-fact estimates, compare tool, suggested questions, profile row.
- Site refinement: body-type placeholders, consistent sign-in states, page titles, Sell page, mobile.
- Gap analysis of the master vision and a prioritised backlog.
- Dealer analytics session: seller dashboard, price guidance, description writer on branch
  `dealer-analytics` (pushed; PR waiting for GitHub sign-in).
- Deploy groundwork: configurable upload folder (`REVV_UPLOAD_DIR`) and trusted visitor IP for rate
  limits (`REVV_PROXY_SECRET`, required in production).

**In progress**
- Private-beta access gate, robots/no-indexing, configurable API address.

**Next**
- Database setup script, `render.yaml`, password reset, privacy/terms, account deletion, feature flags.

## Day 2 — 3 December 2026

**Done**
- **Moved the project out of iCloud** to `~/Developer/REVV` (your choice). Fresh clone from GitHub, your
  uncommitted work copied over (identical `git status`), dependencies reinstalled. Lint, type check, tests
  and production builds now take seconds instead of hanging. The old `~/Documents/REVV` is untouched.
- **Private-beta gate** (`frontend/src/proxy.ts`, `/beta`): access code → 30-day secure cookie; pages
  redirect, API returns 401 without it; no-index headers and `robots.txt`; open-redirect safe.
- **Deployment groundwork:** configurable API address and upload folder, trusted visitor IP for rate limits
  (shared secret), Render private-network database TLS, restricted `revv_app` database role,
  `backend/scripts/setup_db.py` (idempotent migrations with a ledger), `render.yaml` blueprint (Singapore).
- **Password reset:** hashed single-use 30-minute links, no account enumeration, rate limits, signs out all
  devices; Resend or Postmark in production (refuses to start without one); local outbox in development.
- **Privacy policy, terms of use** (NZ Privacy Act 2020, CGA/FTA, Motor Vehicle Sales Act) — drafts for
  your review, with a visible "draft" note until `REVV_LEGAL_REVIEWED=1`.
- **Account page and account deletion** (anonymises the account, withdraws listings, deletes photos and
  personal fields; the other party keeps message/offer history as "Deleted user").
- Production rehearsal on this Mac: backend in production mode as the restricted role, production build
  with the beta gate — all checks passed.
- Tests: all backend tests pass (new: password reset, account deletion, proxy IP trust, DB config).

**Needs you** (to finish Sprint 0)
1. OK to merge `dealer-analytics` into the release branch.
2. OK to commit today's work.
3. Sign in to Render in the browser pane (to create the services from `render.yaml`). Render shows the
   exact monthly cost of the two smallest paid services, the disk and the database before anything is
   created; I'll confirm the total with you first.
4. A Resend account (free tier) and the sender address for password-reset emails.
5. Review the privacy policy and terms (`/privacy`, `/terms`).

**Next**
- Merge dealer analytics, deploy the private beta, verify it live (including the real visitor IP).
- Then Sprint 1: offer expiry, notification centre, watchlist price alerts, message blocking.

## Day 3 — 4 December 2026

**Done**
- **Merged** `ai-dealer-features` (AI-first dealer analytics, buyer AI) and `3d-refinement` (3D car mark,
  site polish) into the release branch after resolving overlaps; all checks pass. `marketing` is still
  local to its session and not merged.
- **Sprint 1 — complete:**
  - **Offer expiry** (migration 013): offers and counter-offers lapse after 72 hours without a response
    (`REVV_OFFER_TTL_HOURS`); each counter resets the clock; acting on an expired offer is refused; the
    buyer can make a fresh offer afterwards with the full history kept. Deal Room shows "Expired" and
    "respond within 2 days 4 hours".
  - **Notification centre** (migration 014): a bell with an unread count in the nav. Database triggers
    create notifications for new messages (grouped per conversation, no message text), offers, counters,
    accept/decline/withdraw, expiries and **price drops on watched cars** — so nothing can be missed.
  - **Blocking and spam protection** (migration 015): block someone you've talked to (stops their
    messages and new offers to you; unblock any time); at most 15 new conversations per hour and
    5 messages in a row without a reply.
- All backend tests pass; lint, types and production build are clean.

**Not verified yet**
- The bell and Block button while signed in (I can't sign in as you); covered by API tests and will be
  checked on the live beta.

**Needs you**
- OK to push the release branch (the push needs your explicit yes each time).
- Render sign-in, Resend account, and a read of `/privacy` and `/terms` (unchanged from Day 2).

**Next**
- Sprint 2 (dealer accounts, organisations, branches, staff roles, verification, audit log) — starting
  with the data model and backend permissions.

## Day 3 (continued) — Sprint 2, first cut

**Done**
- **Dealerships** (migration 016): organisations (NZBN, MVTR number, verification status), branches,
  staff memberships with six roles, dealer listings (`org_id`/`branch_id`), and an append-only audit log.
- **Permissions enforced on the backend** in one place (`app/dealers/permissions.py`): branch roles reach
  only their branch; non-members get "not found"; suspended/rejected dealerships are read-only; only owners
  grant owner/admin; a dealership always keeps an owner; staff with inventory rights can manage their
  branch's listings through the normal listing endpoints.
- **REVV admin verification**: queue on the Admin page (verify / decline / suspend with a note); suspending
  withdraws the dealership's active listings; changing NZBN/MVTR sends a verified dealer back for review.
- **Dealer pages**: `/dealer` (your dealerships, set one up) and `/dealer/[id]` (Overview, Branches, Team,
  Inventory, Activity — tabs shown by role). Links in the account menu and footer.
- 15 new dealership tests; 399 backend tests pass; lint, types and build clean.
- The Render private-beta deploy is being done by the dealer session (you sign in to Render there).

**Next (Sprint 2 continued)**
- "Verified dealer" badge and dealer name on public listings; moving a listing into a dealership from
  My listings; dealer verification shown to the dealer in notifications.
