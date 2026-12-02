"""Plain-language insights across a set of finder results.

Everything here is computed from the listings' own asking price, year and
kilometres, and from the fit score. It never claims anything about quality,
reliability or value for money beyond those facts.
"""

from app.recommendations.engine import public_label

MIN_PRICE_GAP = 1000
MIN_KM_GAP = 5000


def car_name(car) -> str:
    return f"{car.year} {car.make} {public_label(car.model)}"


def money(value: int) -> str:
    return f"${value:,.0f}"


def _unique_best(items, key):
    """The single item with the lowest key, or None on a tie (no misleading pick)."""
    ordered = sorted(items, key=key)
    if len(ordered) < 2 or key(ordered[0]) == key(ordered[1]):
        return None
    return ordered[0]


def highlights(best) -> dict[int, list[str]]:
    labels: dict[int, list[str]] = {}
    if len(best) < 2:
        return labels

    def add(item, label):
        if item is not None:
            labels.setdefault(item.car.id, []).append(label)

    top = max(best, key=lambda item: item.score)
    if sum(item.score == top.score for item in best) == 1:
        add(top, "Top match")
    add(_unique_best(best, lambda item: item.car.price_nzd), "Lowest price")
    add(_unique_best(best, lambda item: -item.car.year), "Newest")
    add(_unique_best(best, lambda item: item.car.mileage_km), "Lowest km")
    return labels


def compare(a, b) -> str | None:
    """One sentence on what choosing b instead of a gains and gives up."""
    gains, costs = [], []
    price = a.car.price_nzd - b.car.price_nzd
    if price >= MIN_PRICE_GAP:
        gains.append(f"costs {money(price)} less")
    elif -price >= MIN_PRICE_GAP:
        costs.append(f"costs {money(-price)} more")
    years = b.car.year - a.car.year
    plural = "s" if abs(years) > 1 else ""
    if years > 0:
        gains.append(f"is {years} year{plural} newer")
    elif years < 0:
        costs.append(f"is {-years} year{plural} older")
    km = a.car.mileage_km - b.car.mileage_km
    if km >= MIN_KM_GAP:
        gains.append(f"has {km:,} fewer km")
    elif -km >= MIN_KM_GAP:
        costs.append(f"has {-km:,} more km")
    if not (gains or costs):
        return None
    joined = lambda parts: ", ".join(parts[:-1]) + (" and " if len(parts) > 1 else "") + parts[-1]
    if gains and costs:
        body = f"{joined(gains)}, but {joined(costs)}"
    else:
        body = joined(gains or costs)
    return f"Compared with the {car_name(a.car)}, the {car_name(b.car)} {body}."


# How tied results are ordered, matching engine.sorted_key.
TIE_ORDER = {
    "match": "with the best-documented and lowest-priced listings first",
    "price": "by price, lowest first",
    "newest": "by year, newest first",
    "mileage": "by kilometres, lowest first",
}


def summarise(best, preferences) -> dict:
    if not best:
        return {"headline": None, "highlights": {}, "tradeoffs": []}
    prices = [item.car.price_nzd for item in best]
    count = (
        f"{len(best)} listing{'s fit' if len(best) != 1 else ' fits'} your {money(preferences.max_budget)} budget"
    )
    if len(best) > 1:
        count += f", from {money(min(prices))} to {money(max(prices))}"
    # The first result in the order shown anchors the comparison.
    anchor = best[0]
    tied = len(best) > 1 and max(i.score for i in best) - min(i.score for i in best) < 0.5
    if len(best) == 1:
        headline = f"{count}: the {car_name(anchor.car)}."
    elif tied and anchor.score < 99.5:
        headline = (
            f"{count}, but none meets all your preferences (each is a {round(anchor.score)}% fit). "
            "Check what each one misses below, or widen the search."
        )
    elif tied:
        headline = (
            f"{count}. They fit your criteria equally, so they’re shown "
            f"{TIE_ORDER.get(preferences.sort_by, TIE_ORDER['match'])}. Add preferences to separate them."
        )
    else:
        top = max(best, key=lambda item: item.score)
        headline = f"{count}. The {car_name(top.car)} fits your criteria best ({round(top.score)}% fit)."
    tradeoffs = [line for line in (compare(anchor, item) for item in best[1:3]) if line]
    return {
        "headline": headline,
        "highlights": {str(car_id): labels for car_id, labels in highlights(best).items()},
        "tradeoffs": tradeoffs,
    }
