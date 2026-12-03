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
