# Dealer mode and photo valuation

## Photo valuation (all signed-in members), `/valuation`

1. The member uploads 1–6 photos (JPG/PNG/WEBP, 5 MB each) and optionally make, model, year and kilometres.
2. Photos are checked and re-encoded in memory, which strips GPS and other metadata. They're sent to Claude and then discarded. REVV never writes them to disk or the database.
3. Claude returns a fixed set of fields: whether it's a vehicle, its make/model/body/year range/colour, its visible condition, visible issues and photo tips. **Claude never gives a price.**
4. The price comes from `app/analytics/pricing.py`: comparable active REVV listings, adjusted for age and kilometres, then for condition (excellent +4%, fair −8%, poor −20%; a wider range when condition is unknown).
5. Details the member types in always override what the photos suggest. Makes are checked against REVV's make list.
6. If AI is off, over the daily budget or failing, the estimate is made from the typed details alone.

Limits: members get 5 valuations a day, dealers 60, and each IP gets 10 a minute. The shared `REVV_AI_DAILY_BUDGET_USD` cap still applies.

## Dealer accounts, `/dealer`

- A signed-in user applies with their business name, Motor Vehicle Traders Register number (format `M123456`), region and an optional phone number.
- An admin checks the number at <https://motortraders.mbie.govt.nz/search-the-register>, then approves or rejects it in **Admin → Dealer accounts**. Approved dealers can later be suspended and restored. Admins can't approve themselves.
- A trader number can only belong to one pending or approved account.

## Dealer-only features

- **Trade-in appraisal:** a photo valuation plus a suggested buy price, worked out as:
  `expected retail − target margin − reconditioning allowance`
  The reconditioning allowance is $150 per minor visible issue, $600 per moderate and $2,000 per major, capped at $8,000. The calculation is shown, along with an opening offer at 95% of the suggested price.
- **Saved appraisals:** up to 500 per dealer. Only the structured result is stored, never the photos. Dealers can see and delete only their own.
- **Verified dealer badge:** the business name and region appear on the dealer's listings. The trader number and phone number are never shown publicly.
- **Higher AI limits.**

Deleting an account removes its dealer profile and saved appraisals.

## Setup

Run `python scripts/setup_db.py` to apply `migrations/016_dealers_and_appraisals.sql`. Photo inspection uses the configured `REVV_AI_MODEL`. It defaults to Claude Haiku 5.5, which reads images.
