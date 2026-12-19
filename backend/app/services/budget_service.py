"""Phase 4 Budget Intelligence & Price Negotiation helpers.

All monetary conversions, fee calculations, and rounding delegate to
``app.services.pricing_service`` so backend pricing remains the single source of truth.
"""

from __future__ import annotations

import re
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Literal

from app.services.pricing_service import (
    DEFAULT_DISPLAY_CURRENCY,
    SERVICE_FEE_DECIMAL,
    build_price_info,
    calculate_itinerary_local_spend,
    calculate_service_fee,
    convert_amount,
    format_currency_amount,
    normalize_currency,
    normalize_price_source,
    resolve_cleaning_fee,
)

BudgetScope = Literal[
    "total_trip",
    "accommodation_total",
    "per_night",
    "per_person",
    "group_total",
]
PerPersonPeriod = Literal["total", "per_night"]

_MONTH_PAT = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DATE_STRIP_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
NATURAL_DATE_STRIP_RE = re.compile(
    rf"\b{_MONTH_PAT}\s+\d{{1,2}}(?:st|nd|rd|th)?(?:\s*,?\s*\d{{4}})?\s*(?:to|-|–|through|until)\s*(?:{_MONTH_PAT}\s+)?\d{{1,2}}(?:st|nd|rd|th)?(?:\s*,?\s*\d{{4}})?\b",
    re.IGNORECASE,
)
DAY_FIRST_DATE_STRIP_RE = re.compile(
    rf"\b\d{{1,2}}(?:st|nd|rd|th)?\s*(?:{_MONTH_PAT})?(?:\s*,?\s*\d{{4}})?\s*(?:to|-|–|through|until)\s*\d{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?{_MONTH_PAT}(?:\s*,?\s*\d{{4}})?\b",
    re.IGNORECASE,
)
SINGLE_DATE_STRIP_RE = re.compile(
    rf"\b(?:{_MONTH_PAT}\s+\d{{1,2}}(?:st|nd|rd|th)?|\d{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?{_MONTH_PAT})(?:\s*,?\s*20\d{{2}})?\b",
    re.IGNORECASE,
)
GUESTS_RE = re.compile(r"\b(\d+)\s*(?:guests?|adults?|people|persons|pax)\b", re.IGNORECASE)
DAYS_RE = re.compile(r"\b(\d+)\s*(?:days?|nights?)\b", re.IGNORECASE)

SHORTER_STAY_PATTERNS = (
    r"\bshorter\s+stay\b",
    r"\bshorten\s+(?:the\s+)?(?:stay|trip)\b",
    r"\bshorter\s+trip\b",
    r"\bfewer\s+(?:days|nights)\b",
    r"\bless\s+(?:days|nights)\b",
    r"\bhow\s+many\s+(?:days|nights)\b",
    r"\bhow\s+long\s+can\s+(?:i|we)\s+stay\b",
    r"\bmax(?:imum)?\s+(?:days|nights)\b",
)


def detect_shorter_stay_intent(text: str) -> bool:
    """Return True if the user is asking for a shorter stay or max affordable duration."""
    lower = (text or "").lower()
    return any(re.search(pat, lower) for pat in SHORTER_STAY_PATTERNS)

NEGOTIATION_PATTERNS = (
    r"\bcheaper\b",
    r"\btoo\s+expensive\b",
    r"\bexpensive\b",
    r"\boverpriced\b",
    r"\bdiscount\b",
    r"\bnegotiate\b",
    r"\bnegotiation\b",
    r"\blower\s+(?:the\s+)?(?:price|rate|cost)\b",
    r"\breduce\s+(?:the\s+)?(?:price|rate|cost)\b",
    r"\bbring\s+(?:the\s+)?price\s+down\b",
    r"\bbetter\s+(?:price|rate|deal)\b",
    r"\bbest\s+(?:price|rate)\b",
    r"\bprice\s+match\b",
    r"\bmatch\s+(?:that|it|this|my\s+budget|the\s+price)\b",
    r"\bmore\s+affordable\b",
    r"\bless\s+expensive\b",
    r"\bwithin\s+my\s+budget\b",
    r"\bget\s+this\s+(?:stay\s+)?cheaper\b",
    r"\bcan\s+you\s+(?:do|give|offer)\b.*\b(?:cheaper|discount|less|off)\b",
)


def detect_negotiation_intent(text: str) -> bool:
    """Return True if the user is asking to negotiate, discount, or find a cheaper alternative."""
    lower = (text or "").lower()
    return any(re.search(pat, lower) for pat in NEGOTIATION_PATTERNS)


def _detect_budget_scope(lower: str) -> tuple[BudgetScope | None, PerPersonPeriod]:
    """Detect explicit budget scope without guessing on ambiguous phrasing."""
    is_per_night = bool(re.search(r"(?:/|\bper\b|\ba\b|\beach\b)\s*night\b|\bnightly\b", lower))
    is_per_person = bool(
        re.search(
            r"(?:/|\bper\b|\beach\b)\s*(?:person|guest|head)\b|\bpp\b",
            lower,
        )
    )
    is_group_total = bool(
        re.search(
            r"\b(?:group|family)\s+(?:total|budget)\b|\bfor\s+(?:the\s+)?(?:group|family|all\s+of\s+us|everyone)\b|\baltogether\b|\bcombined\s+budget\b",
            lower,
        )
    )
    is_accommodation_only = bool(
        re.search(
            r"\baccommodation\s*(?:only|budget)?\b|\bstay\s*(?:only|budget)\b|\b(?:entire|whole|for\s+the)\s+(?:stay|hotel|room|villa|property)\b|\blodging\b|\b(?:no|without|exclude)\s+local\s+spend\b|\bonly\s+(?:need\s+)?(?:booking\s+)?accommodation\b",
            lower,
        )
    )
    is_total_trip = bool(
        re.search(
            r"\b(?:total|whole|entire|overall|all-?in)\s+(?:trip|budget)\b|\bfor\s+the\s+(?:whole\s+|entire\s+)?trip\b|\btotal\b|\boverall\b",
            lower,
        )
    )

    if is_per_person:
        return "per_person", ("per_night" if is_per_night else "total")
    if is_group_total:
        return "group_total", "total"
    if is_accommodation_only:
        return "accommodation_total", "total"
    if is_per_night:
        return "per_night", "total"
    if is_total_trip:
        return "total_trip", "total"
    return None, "total"


def _detect_currency(text: str, lower: str) -> str | None:
    if "₹" in text or re.search(r"\b(?:inr|rs\.?|rupees?|lakh|lakhs)\b", lower):
        return "INR"
    if "$" in text or re.search(r"\busd\b|\bdollars?\b", lower):
        return "USD"
    if "€" in text or re.search(r"\beur\b|\beuros?\b", lower):
        return "EUR"
    if "£" in text or re.search(r"\bgbp\b|\bpounds?\b", lower):
        return "GBP"
    if re.search(r"\baed\b|\bdirhams?\b", lower):
        return "AED"
    return None


def parse_budget_intent(
    text: str,
    *,
    context_country: str | None = None,
    last_question_type: str | None = None,
    existing_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Parse budget amount, currency, and meaning (scope) with strict ambiguity detection."""
    cleaned = DATE_STRIP_RE.sub(" ", text or "")
    cleaned = NATURAL_DATE_STRIP_RE.sub(" ", cleaned)
    cleaned = DAY_FIRST_DATE_STRIP_RE.sub(" ", cleaned)
    cleaned = SINGLE_DATE_STRIP_RE.sub(" ", cleaned)
    lower = cleaned.lower()

    result: dict[str, Any] = {
        "max_price_per_night": None,
        "total_budget": None,
        "budget_amount": None,
        "budget_scope": None,
        "per_person_budget": None,
        "per_person_period": None,
        "currency": None,
        "budget_inferred_currency": False,
        "budget_ambiguous_amount": None,
        "budget_ambiguous_currency": False,
        "resolved_pending_budget": False,
    }

    # Skip if message is purely dates (including day-first ranges and single dates)
    has_date_expr = bool(
        NATURAL_DATE_STRIP_RE.search(text or "")
        or DAY_FIRST_DATE_STRIP_RE.search(text or "")
        or SINGLE_DATE_STRIP_RE.search(text or "")
    )
    if has_date_expr and not any(
        tok in lower
        for tok in (
            "$",
            "₹",
            "£",
            "€",
            "rs",
            "inr",
            "rupee",
            "eur",
            "usd",
            "gbp",
            "aed",
            "budget",
            "lakh",
            "night",
            "total",
            "person",
            "stay",
            "trip",
            "group",
            "family",
            "under",
            "below",
            "within",
        )
    ):
        return result

    explicit_currency = _detect_currency(text or "", lower)
    currency = explicit_currency
    scope, per_person_period = _detect_budget_scope(lower)

    amount: int | None = None
    lakh_m = re.search(r"(?:₹|inr|rs\.?)?\s*(\d+(?:\.\d+)?)\s*lakhs?\b", lower)
    if lakh_m:
        amount = int(round(float(lakh_m.group(1)) * 100_000))
        currency = currency or "INR"

    if amount is None:
        k_m = re.search(r"(?:₹|\$|usd|inr|rs\.?|€|eur|£|gbp)?\s*(\d+(?:\.\d+)?)\s*k\b", lower)
        if k_m:
            amount = int(round(float(k_m.group(1)) * 1_000))

    if amount is None:
        num_m = re.search(
            r"(?:₹|\$|€|£|inr|rs\.?|usd|eur|gbp|aed)?\s*(\d{1,3}(?:,\d{2,3})+|\d{2,7})\s*(?:inr|rs\.?|rupees?|usd|eur|gbp|aed)?",
            lower,
        )
        if num_m:
            raw_num = num_m.group(1).replace(",", "")
            candidate_val = int(raw_num)
            is_iso_year = bool(DATE_STRIP_RE.search(text or "")) and candidate_val in (
                2025,
                2026,
                2027,
                2028,
            )
            has_explicit_cur = explicit_currency is not None
            is_guest_num = bool(GUESTS_RE.search(text or "")) and candidate_val < 20 and not has_explicit_cur
            is_day_num = bool(DAYS_RE.search(text or "")) and candidate_val <= 30 and not has_explicit_cur
            has_budget_kw = bool(
                re.search(r"\b(?:budget|price|cost|spend|under|below|within|max|rate|night|total|per\s+person)\b", lower)
            )
            is_stray_small = (
                candidate_val < 100
                and not has_explicit_cur
                and not has_budget_kw
                and last_question_type not in ("budget", "budget_scope")
            )
            if not is_iso_year and not is_guest_num and not is_day_num and not is_stray_small:
                amount = candidate_val

    # Multi-turn resolution: user answered clarification without repeating the number
    pending_amt = (existing_context or {}).get("pending_budget_amount")
    pending_cur = (existing_context or {}).get("pending_budget_currency")
    if amount is None and pending_amt is not None and (scope is not None or explicit_currency is not None):
        amount = int(pending_amt)
        currency = explicit_currency or pending_cur
        result["resolved_pending_budget"] = True
        if scope is None:
            # User only clarified currency (e.g. "INR"), still need scope
            result["budget_ambiguous_amount"] = amount
            result["currency"] = currency
            return result

    # Multi-turn scope-only switch when user already has a confirmed budget (e.g. "I only need booking accommodation, no local spend.")
    existing_confirmed_amt = (existing_context or {}).get("total_budget") or (existing_context or {}).get("budget_amount")
    if (
        amount is None
        and pending_amt is None
        and scope == "accommodation_total"
        and existing_confirmed_amt is not None
    ):
        existing_cur = explicit_currency or (existing_context or {}).get("currency") or (
            "INR" if context_country == "India" else "USD"
        )
        amt_int = int(existing_confirmed_amt)
        result["total_budget"] = amt_int
        result["budget_amount"] = amt_int
        result["budget_scope"] = "accommodation_total"
        result["currency"] = existing_cur
        return result

    if amount is None:
        return result

    # Determine currency if not explicitly given
    if currency is None:
        if context_country == "India" and amount >= 2000:
            currency = "INR"
            result["budget_inferred_currency"] = True
        elif explicit_currency is None and amount < 2000 and scope == "per_night":
            currency = "USD"
        elif last_question_type in ("budget", "budget_scope") and context_country == "India" and amount >= 1000:
            currency = "INR"
            result["budget_inferred_currency"] = True
        elif amount >= 2000:
            result["budget_ambiguous_amount"] = amount
            result["budget_ambiguous_currency"] = True
            return result

    final_currency = currency or ("INR" if context_country == "India" else "USD")

    # Preserve Phase 1 compatibility for explicit "under/below/max ₹20,000+" bounds
    if scope is None and re.search(r"\b(?:under|below|max|<=)\b", lower) and amount >= 20000 and final_currency == "INR":
        scope = "total_trip"

    # Never assume an ambiguous budget means per-night or total trip budget
    if scope is None:
        result["budget_ambiguous_amount"] = amount
        result["currency"] = final_currency
        return result

    result["budget_amount"] = amount
    result["budget_scope"] = scope
    result["currency"] = final_currency

    if scope == "per_night":
        result["max_price_per_night"] = amount
    elif scope == "per_person":
        result["per_person_budget"] = amount
        result["per_person_period"] = per_person_period
        guests = int((existing_context or {}).get("guests") or 1)
        if per_person_period == "per_night":
            result["max_price_per_night"] = amount * guests
        else:
            result["total_budget"] = amount * guests
    else:
        # total_trip, accommodation_total, group_total
        result["total_budget"] = amount

    return result


def format_budget_clarification_question(
    amount: int,
    currency: str | None,
    *,
    ambiguous_currency: bool = False,
) -> str:
    """Build a single concise clarification question for an ambiguous budget."""
    if ambiguous_currency or not currency:
        return (
            f"Got it — is {amount:,} in INR or USD, and is it your per-night budget, "
            "accommodation-only total, total trip budget, or per-person budget?"
        )
    formatted = format_currency_amount(amount, currency)
    return (
        f"Got it — is {formatted} {currency} your per-night budget, "
        "accommodation-only total, total trip budget, or per-person budget?"
    )


def compute_effective_budget_for_guests(
    trip_context: dict[str, Any],
) -> tuple[int | None, str, BudgetScope | None, PerPersonPeriod]:
    """Return (budget_amount, currency, scope, per_person_period) synced to current guests."""
    scope = trip_context.get("budget_scope")
    cur = normalize_currency(trip_context.get("currency") or DEFAULT_DISPLAY_CURRENCY)
    guests = max(1, int(trip_context.get("guests") or 1))
    pp_period: PerPersonPeriod = trip_context.get("per_person_period") or "total"

    if scope == "per_person" and trip_context.get("per_person_budget") is not None:
        pp_amt = int(trip_context["per_person_budget"])
        return pp_amt * guests, cur, "per_person", pp_period

    if scope == "per_night" and trip_context.get("max_price_per_night") is not None:
        return int(trip_context["max_price_per_night"]), cur, "per_night", "total"

    if trip_context.get("budget_amount") is not None and scope in (
        "total_trip",
        "accommodation_total",
        "group_total",
    ):
        return int(trip_context["budget_amount"]), cur, scope, "total"

    if trip_context.get("max_price_per_night") is not None:
        return int(trip_context["max_price_per_night"]), cur, "per_night", "total"

    if trip_context.get("total_budget") is not None:
        return int(trip_context["total_budget"]), cur, scope or "total_trip", "total"

    return None, cur, None, "total"


def compute_max_nightly_in_stay_currency(
    *,
    budget_amount: int,
    budget_currency: str,
    budget_scope: BudgetScope,
    per_person_period: PerPersonPeriod,
    nights: int,
    stay_currency: str,
    cleaning_fee_override: int | None = None,
    stay_cleaning_fee_source: str | None = None,
) -> int:
    """Convert any budget scope into the maximum affordable nightly room rate in stay_currency."""
    nights = max(1, int(nights))
    stay_cur = normalize_currency(stay_currency)
    budget_in_stay, _ = convert_amount(int(budget_amount), normalize_currency(budget_currency), stay_cur)

    if budget_scope == "per_night" or (budget_scope == "per_person" and per_person_period == "per_night"):
        return max(0, int(budget_in_stay))

    cleaning_fee, _, _ = resolve_cleaning_fee(
        stay_cur, cleaning_fee_override, stay_cleaning_fee_source
    )
    available_for_accommodation = int(budget_in_stay)

    if budget_scope in ("total_trip", "group_total", "per_person"):
        local_spend, _, _ = calculate_itinerary_local_spend(nights, stay_cur)
        # Do not return 0 just because local spend leaves little; allow checking accommodation-only separately,
        # but for strict total-trip cap deduct local spend first.
        available_for_accommodation = max(0, available_for_accommodation - local_spend)

    after_cleaning = max(0, available_for_accommodation - cleaning_fee)
    # total = subtotal * (1 + 0.08) + cleaning_fee -> max_subtotal = after_cleaning / 1.08
    max_subtotal = (Decimal(after_cleaning) / (Decimal("1") + SERVICE_FEE_DECIMAL)).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    return max(0, int(max_subtotal // Decimal(nights)))


def evaluate_stay_budget(
    *,
    nightly_rate: int,
    nights: int,
    guests: int,
    stay_currency: str,
    stay_price_source: str,
    cleaning_fee_override: int | None,
    stay_cleaning_fee_source: str | None,
    budget_amount: int,
    budget_currency: str,
    budget_scope: BudgetScope,
    per_person_period: PerPersonPeriod = "total",
    display_currency: str | None = None,
) -> dict[str, Any]:
    """Evaluate a stay/room combo against the user's budget using authoritative pricing_service math."""
    nights = max(1, int(nights))
    guests = max(1, int(guests))
    stay_cur = normalize_currency(stay_currency)
    stay_src = normalize_price_source(stay_price_source)
    disp_cur = normalize_currency(display_currency or DEFAULT_DISPLAY_CURRENCY, default=stay_cur)

    subtotal = int(nightly_rate) * nights
    cleaning_fee, _, cleaning_fee_source = resolve_cleaning_fee(
        stay_cur, cleaning_fee_override, stay_cleaning_fee_source
    )
    service_fee = calculate_service_fee(subtotal)
    accommodation_total = subtotal + cleaning_fee + service_fee

    local_spend_estimate, _, local_spend_source = calculate_itinerary_local_spend(nights, stay_cur)
    overall_trip_estimate = accommodation_total + local_spend_estimate

    budget_cur = normalize_currency(budget_currency)
    effective_budget_stay, _ = convert_amount(int(budget_amount), budget_cur, stay_cur)
    effective_budget_disp, _ = convert_amount(int(budget_amount), budget_cur, disp_cur)

    accomm_price_info = build_price_info(
        accommodation_total, stay_cur, stay_src, display_currency=disp_cur
    )
    nightly_price_info = build_price_info(
        int(nightly_rate), stay_cur, stay_src, display_currency=disp_cur
    )
    local_spend_price_info = build_price_info(
        local_spend_estimate, stay_cur, local_spend_source, display_currency=disp_cur
    )
    overall_trip_price_info = build_price_info(
        overall_trip_estimate, stay_cur, stay_src, display_currency=disp_cur
    )

    if budget_scope == "per_night" or (budget_scope == "per_person" and per_person_period == "per_night"):
        compared_cost = int(nightly_rate)
        compared_cost_disp = int(nightly_price_info["display_amount"])
    elif budget_scope == "accommodation_total":
        compared_cost = accommodation_total
        compared_cost_disp = int(accomm_price_info["display_amount"])
    else:
        # total_trip, group_total, per_person (total)
        compared_cost = overall_trip_estimate
        compared_cost_disp = int(overall_trip_price_info["display_amount"])

    fits_budget = compared_cost <= effective_budget_stay
    fits_accommodation_only = (
        int(nightly_rate) <= effective_budget_stay
        if (budget_scope == "per_night" or (budget_scope == "per_person" and per_person_period == "per_night"))
        else accommodation_total <= effective_budget_stay
    )
    diff_stay = compared_cost - effective_budget_stay
    # Compute display-currency difference directly from authoritative display amounts (no INR->USD->INR rounding drift)
    diff_disp = int(compared_cost_disp) - int(effective_budget_disp)
    accomm_disp_amt = int(accomm_price_info["display_amount"])
    accomm_diff_disp = accomm_disp_amt - int(effective_budget_disp)

    return {
        "nightly_rate": int(nightly_rate),
        "nights": nights,
        "guests": guests,
        "stay_currency": stay_cur,
        "display_currency": disp_cur,
        "subtotal": subtotal,
        "cleaning_fee": cleaning_fee,
        "cleaning_fee_source": cleaning_fee_source,
        "service_fee": service_fee,
        "accommodation_total": accommodation_total,
        "local_spend_estimate": local_spend_estimate,
        "local_spend_source": local_spend_source,
        "overall_trip_estimate": overall_trip_estimate,
        "budget_scope": budget_scope,
        "effective_budget_in_stay_cur": int(effective_budget_stay),
        "effective_budget_in_display_cur": int(effective_budget_disp),
        "compared_cost_in_stay_cur": int(compared_cost),
        "fits_budget": fits_budget,
        "fits_accommodation_only": fits_accommodation_only,
        "difference_in_stay_cur": int(diff_stay),
        "difference_in_display_cur": int(diff_disp),
        "accommodation_difference_in_display_cur": int(accomm_diff_disp),
        "nightly_price_info": nightly_price_info,
        "accommodation_price_info": accomm_price_info,
        "local_spend_price_info": local_spend_price_info,
        "overall_trip_price_info": overall_trip_price_info,
    }


def calculate_max_affordable_nights(
    *,
    nightly_rate: int,
    max_nights: int,
    min_nights: int = 1,
    guests: int,
    stay_currency: str,
    stay_price_source: str,
    cleaning_fee_override: int | None,
    stay_cleaning_fee_source: str | None,
    budget_amount: int,
    budget_currency: str,
    budget_scope: BudgetScope,
    per_person_period: PerPersonPeriod = "total",
    display_currency: str | None = None,
) -> dict[str, Any]:
    """Find the longest stay (between min_nights and max_nights) that fits the user's budget."""
    upper = max(min_nights, min(int(max_nights), 14))
    lower_bound = max(1, int(min_nights))

    best_overall_nights = 0
    best_overall_eval: dict[str, Any] | None = None
    best_accomm_nights = 0
    best_accomm_eval: dict[str, Any] | None = None
    min_night_eval: dict[str, Any] | None = None

    for n in range(upper, lower_bound - 1, -1):
        ev = evaluate_stay_budget(
            nightly_rate=nightly_rate,
            nights=n,
            guests=guests,
            stay_currency=stay_currency,
            stay_price_source=stay_price_source,
            cleaning_fee_override=cleaning_fee_override,
            stay_cleaning_fee_source=stay_cleaning_fee_source,
            budget_amount=budget_amount,
            budget_currency=budget_currency,
            budget_scope=budget_scope,
            per_person_period=per_person_period,
            display_currency=display_currency,
        )
        if n == lower_bound:
            min_night_eval = ev
        if ev["fits_budget"] and best_overall_nights == 0:
            best_overall_nights = n
            best_overall_eval = ev
        if ev["fits_accommodation_only"] and best_accomm_nights == 0:
            best_accomm_nights = n
            best_accomm_eval = ev

    if min_night_eval is None:
        min_night_eval = evaluate_stay_budget(
            nightly_rate=nightly_rate,
            nights=lower_bound,
            guests=guests,
            stay_currency=stay_currency,
            stay_price_source=stay_price_source,
            cleaning_fee_override=cleaning_fee_override,
            stay_cleaning_fee_source=stay_cleaning_fee_source,
            budget_amount=budget_amount,
            budget_currency=budget_currency,
            budget_scope=budget_scope,
            per_person_period=per_person_period,
            display_currency=display_currency,
        )

    return {
        "max_nights_overall": best_overall_nights,
        "overall_eval": best_overall_eval,
        "max_nights_accomm_only": best_accomm_nights,
        "accomm_only_eval": best_accomm_eval,
        "min_night_eval": min_night_eval,
        "min_nights": lower_bound,
    }
