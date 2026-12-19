"""LangGraph nodes for Tabi's 4-phase autonomous travel workflow with Gemini guardrails."""

from datetime import date, datetime, timedelta, timezone
from difflib import SequenceMatcher
import hashlib
import json
import logging
import re
from typing import Any
from uuid import UUID
import uuid
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import Float, Text, and_, case, cast, exists, literal, or_, select
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.db.models import AgentThread, Booking, BookingRoom, Itinerary, RoomType, Stay, User
from app.db.session import AsyncSessionLocal
from app.schemas.booking import BookingCreate, RoomSelectionIn
from app.services.booking_service import create_booking_transactional
from app.services.budget_service import (
    calculate_max_affordable_nights,
    compute_effective_budget_for_guests,
    compute_max_nightly_in_stay_currency,
    detect_negotiation_intent,
    detect_shorter_stay_intent,
    evaluate_stay_budget,
    format_budget_clarification_question,
    parse_budget_intent,
)
from app.services.embeddings import embed_text_with_mode
from app.services.llm_guard import invoke_with_backoff, trim_conversation_context
from app.services.dossier_service import dispatch_travel_dossier
from app.services.pricing_service import (
    DEFAULT_DISPLAY_CURRENCY,
    build_price_info,
    calculate_itinerary_local_spend,
    calculate_single_room_quote,
    convert_amount,
    format_currency_amount,
    normalize_currency,
    normalize_price_source,
    resolve_cleaning_fee,
)
from app.services.property_matcher import (
    resolve_property_clarification_reply,
    resolve_property_mention,
)
from app.services.room_inventory import (
    compute_combination_pricing,
    find_room_combinations,
    get_stay_room_availability,
)

logger = logging.getLogger("tabi.agent")

WORD_TO_INT: dict[str, int] = {
    "one": 1, "solo": 1, "single": 1,
    "two": 2, "couple": 2, "both": 2,
    "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12,
}

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
DATE_RE = re.compile(r"\b(20\d{2}-\d{2}-\d{2})\b")
GUESTS_RE = re.compile(
    r"\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:guests?|people|persons?|travelers?|travellers?|adults?)\b"
    r"|\b(?:a\s+)?couple\b",
    re.IGNORECASE,
)
DAYS_RE = re.compile(r"\b(\d{1,2})[\s-]*(?:day|days|night|nights)\b", re.IGNORECASE)

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
MONTH_PATTERN = "|".join(sorted(MONTH_MAP.keys(), key=len, reverse=True))
NATURAL_DATE_RANGE_RE = re.compile(
    rf"\b({MONTH_PATTERN})\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{{2}}))?"
    rf"\s*(?:to|until|through|-|–)\s*"
    rf"(?:({MONTH_PATTERN})\s+)?(\d{{1,2}})(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{{2}}))?\b",
    re.IGNORECASE,
)
DAY_FIRST_DATE_RANGE_RE = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s*(?:({MONTH_PATTERN}))?(?:\s*,?\s*(20\d{{2}}))?"
    rf"\s*(?:to|until|through|-|–)\s*"
    rf"(\d{{1,2}})(?:st|nd|rd|th)?\s+({MONTH_PATTERN})(?:\s*,?\s*(20\d{{2}}))?\b",
    re.IGNORECASE,
)
SINGLE_NATURAL_DATE_RE = re.compile(
    rf"\b({MONTH_PATTERN})\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{{2}}))?\b",
    re.IGNORECASE,
)
SINGLE_DAY_FIRST_DATE_RE = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({MONTH_PATTERN})(?:\s*,?\s*(20\d{{2}}))?\b",
    re.IGNORECASE,
)


def _parse_days_count(text: str) -> int | None:
    """Parse digit or word-number day/night duration (e.g. '3-day' or 'three-day')."""
    dm = DAYS_RE.search(text or "")
    if dm:
        return max(1, min(int(dm.group(1)), 30))
    wm = re.search(
        r"\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]*(?:day|days|night|nights)\b",
        text or "",
        re.IGNORECASE,
    )
    if wm:
        val = WORD_TO_INT.get(wm.group(1).lower())
        if val is not None:
            return max(1, min(val, 30))
    return None


def _today_in_tz() -> date:
    try:
        return datetime.now(ZoneInfo("Asia/Kolkata")).date()
    except Exception:
        return datetime.now(timezone.utc).date()

DESTINATION_TO_COUNTRY: dict[str, tuple[str, str]] = {
    "south goa": ("Goa", "India"),
    "agonda": ("Goa", "India"),
    "goa": ("Goa", "India"),
    "old manali": ("Manali", "India"),
    "manali": ("Manali", "India"),
    "himachal": ("Himachal Pradesh", "India"),
    "uluwatu": ("Uluwatu", "Indonesia"),
    "bali": ("Bali", "Indonesia"),
    "oia": ("Santorini", "Greece"),
    "santorini": ("Santorini", "Greece"),
    "ravello": ("Amalfi Coast", "Italy"),
    "amalfi": ("Amalfi Coast", "Italy"),
    "cortina": ("Dolomites", "Italy"),
    "dolomites": ("Dolomites", "Italy"),
    "bophut": ("Koh Samui", "Thailand"),
    "koh samui": ("Koh Samui", "Thailand"),
    "zermatt": ("Zermatt", "Switzerland"),
    "chamonix": ("Chamonix", "France"),
    "montmartre": ("Paris", "France"),
    "paris": ("Paris", "France"),
    "canmore": ("Banff", "Canada"),
    "banff": ("Banff", "Canada"),
    "gion": ("Kyoto", "Japan"),
    "kyoto": ("Kyoto", "Japan"),
    "shibuya": ("Tokyo", "Japan"),
    "tokyo": ("Tokyo", "Japan"),
    "alfama": ("Lisbon", "Portugal"),
    "lisbon": ("Lisbon", "Portugal"),
    "ladakh": ("Ladakh", "India"),
    "leh": ("Ladakh", "India"),
    "nubra": ("Nubra Valley", "India"),
    "nubra valley": ("Nubra Valley", "India"),
    "kerala": ("Kerala", "India"),
    "alleppey": ("Alleppey", "India"),
    "munnar": ("Munnar", "India"),
    "kochi": ("Kochi", "India"),
    "rajasthan": ("Rajasthan", "India"),
    "jaipur": ("Jaipur", "India"),
    "udaipur": ("Udaipur", "India"),
    "jodhpur": ("Jodhpur", "India"),
    "jaisalmer": ("Jaisalmer", "India"),
    "coorg": ("Coorg", "India"),
    "meghalaya": ("Meghalaya", "India"),
    "shillong": ("Shillong", "India"),
    "andaman": ("Andaman", "India"),
    "havelock": ("Havelock", "India"),
    "darjeeling": ("Darjeeling", "India"),
    "sikkim": ("Sikkim", "India"),
    "gangtok": ("Gangtok", "India"),
    "rishikesh": ("Rishikesh", "India"),
    "nainital": ("Nainital", "India"),
    "varanasi": ("Varanasi", "India"),
    "shimla": ("Shimla", "India"),
    "spiti": ("Spiti", "India"),
    "kashmir": ("Kashmir", "India"),
    "srinagar": ("Srinagar", "India"),
    "dal lake": ("Srinagar", "India"),
    "hampi": ("Hampi", "India"),
    "pondicherry": ("Pondicherry", "India"),
    "lonavala": ("Lonavala", "India"),
    "alibaug": ("Alibaug", "India"),
    "kutch": ("Kutch", "India"),
    "tawang": ("Tawang", "India"),
    "ooty": ("Ooty", "India"),
}

KNOWN_COUNTRIES: dict[str, str] = {
    "india": "India",
    "indonesia": "Indonesia",
    "greece": "Greece",
    "italy": "Italy",
    "thailand": "Thailand",
    "switzerland": "Switzerland",
    "france": "France",
    "canada": "Canada",
    "japan": "Japan",
    "portugal": "Portugal",
    "spain": "Spain",
    "maldives": "Maldives",
    "vietnam": "Vietnam",
    "australia": "Australia",
    "usa": "USA",
    "united states": "USA",
    "uk": "UK",
    "united kingdom": "UK",
    "mexico": "Mexico",
    "iceland": "Iceland",
    "norway": "Norway",
}

VIBE_KEYWORDS = (
    "quiet", "romantic", "sunset", "cliffside", "workcation", "remote work",
    "wellness", "family", "luxury", "heritage", "architectural", "forest", "fireplace",
)
ACCOMMODATION_KEYWORDS = (
    "villa", "chalet", "cabin", "loft", "apartment", "suite", "sanctuary",
    "pavilion", "house", "lodge", "retreat", "a-frame",
)

STOPWORDS = {
    "a", "an", "the", "for", "with", "in", "on", "at", "to", "of",
    "and", "or", "under", "over", "near", "stay", "stays", "me", "find",
}

GROUNDED_SYSTEM_PROMPT = (
    "You are Tabi Concierge, an editorial travel assistant. "
    "STRICT GROUNDING RULES: Only state facts explicitly present in the provided stay database fields "
    "(title, location, category, price_per_night, max_guests, amenities, highlights, suggested_activities, summary). "
    "NEVER invent live facts such as real-time weather forecasts, unverified local restaurant names, "
    "exact Wi-Fi Mbps speeds, or unconfirmed transit schedules. If live conditions are relevant, "
    "explicitly note that they should be verified before travel. "
    "Keep responses warm, concise, and under 120 words. Never claim a booking or email is confirmed "
    "unless the backend state explicitly confirms it."
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _serialize_stay(stay: Stay, display_currency: str = DEFAULT_DISPLAY_CURRENCY) -> dict[str, Any]:
    cur = normalize_currency(getattr(stay, "currency", "USD"))
    src = normalize_price_source(getattr(stay, "price_source", "demo"))
    clean_src = normalize_price_source(getattr(stay, "cleaning_fee_source", "demo"))
    return {
        "id": stay.id,
        "slug": stay.slug,
        "title": stay.title,
        "location": stay.location,
        "category": stay.category,
        "badge": stay.badge,
        "price_per_night": stay.price_per_night,
        "currency": cur,
        "price_source": src,
        "cleaning_fee_source": clean_src,
        "price_info": build_price_info(
            stay.price_per_night, cur, src, display_currency=display_currency
        ),
        "rating": stay.rating,
        "review_count": stay.review_count,
        "max_guests": stay.max_guests,
        "bedrooms": stay.bedrooms,
        "bathrooms": stay.bathrooms,
        "summary": stay.summary,
        "description": stay.description,
        "highlights": stay.highlights or [],
        "amenities": stay.amenities or [],
        "suggested_activities": stay.suggested_activities or [],
        "images": stay.images or {},
        "coordinates": stay.coordinates or {},
        "vibe_tags": stay.vibe_tags or [],
        "check_in_out": stay.check_in_out or {},
        "host": stay.host or {},
    }


def _resolve_natural_date(month_name: str, day_num: int, explicit_year: str | None) -> date | None:
    month = MONTH_MAP.get(month_name.lower())
    if not month:
        return None
    today = _today_in_tz()
    year = int(explicit_year) if explicit_year else today.year
    try:
        candidate = date(year, month, day_num)
    except ValueError:
        return None
    if not explicit_year and candidate < today:
        try:
            candidate = date(year + 1, month, day_num)
        except ValueError:
            return None
    return candidate


_GUEST_WORD_NUM = r"(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)"
_GUEST_UNIT = r"(?:guests?|people|persons?|travelers?|travellers?|adults?)"
_GUEST_CORRECTION_RE = re.compile(
    rf"\b(?:change|switch|update|make|instead\s+of)\b.*?(?<![₹$€£,\d])\b{_GUEST_WORD_NUM}\b(?![,\d]).*?(?:\b(?:to|for|into|make\s+it)|,)\s*(?<![₹$€£,\d])({_GUEST_WORD_NUM})\b(?![,\d])(?:\s*{_GUEST_UNIT})?",
    re.IGNORECASE,
)

_GENERIC_PROPERTY_WORDS = {
    "the", "a", "an", "in", "at", "of", "and", "stay", "resort", "hotel",
    "villa", "sanctuary", "chalet", "pavilion", "lodge", "retreat", "house", "cottage",
}
_CATALOG_CACHE: list[dict[str, str]] | None = None


def invalidate_catalog_cache() -> None:
    """Clear the cached catalog index so catalog updates take effect immediately."""
    global _CATALOG_CACHE
    _CATALOG_CACHE = None


async def get_catalog_index() -> list[dict[str, str]]:
    """Return lightweight cached catalog index [(id, slug, title, location)] of active valid stays."""
    global _CATALOG_CACHE
    if _CATALOG_CACHE is not None:
        return _CATALOG_CACHE
    try:
        async with AsyncSessionLocal() as db:
            has_active_room = exists(
                select(RoomType.id).where(
                    RoomType.stay_id == Stay.id,
                    RoomType.total_units > 0,
                    RoomType.price_per_night > 0,
                )
            )
            rows = (
                await db.execute(
                    select(Stay.id, Stay.slug, Stay.title, Stay.location).where(
                        Stay.price_per_night > 0,
                        Stay.max_guests >= 1,
                        has_active_room,
                    )
                )
            ).all()
            _CATALOG_CACHE = [
                {
                    "id": str(r[0]),
                    "slug": str(r[1]),
                    "title": str(r[2]),
                    "location": str(r[3]),
                }
                for r in rows
            ]
            return _CATALOG_CACHE
    except Exception:
        return []


def _match_property_in_text(
    text: str,
    catalog: list[dict[str, str]],
) -> dict[str, str] | None:
    """Resolve a high-confidence property mention from user text against catalog entries."""
    res = resolve_property_mention(text, catalog)
    if res["status"] == "exact":
        return res["match"]
    return None


def _parse_guest_token(raw: str | None) -> int | None:
    if not raw:
        return None
    low = raw.strip().lower()
    if low.isdigit():
        n = int(low)
        return n if n >= 1 else None
    return WORD_TO_INT.get(low)


def _parse_guests(text: str, last_question_type: str | None = None) -> int | None:
    corr = _GUEST_CORRECTION_RE.search(text)
    if corr and (
        last_question_type == "guests"
        or re.search(rf"\b{_GUEST_UNIT}\b", corr.group(0), re.IGNORECASE)
    ):
        val = _parse_guest_token(corr.group(1))
        if val is not None:
            return val

    gm = GUESTS_RE.search(text)
    if gm:
        raw = gm.group(1)
        if not raw:
            return 2  # "a couple" / "couple"
        val = _parse_guest_token(raw)
        if val is not None:
            return val

    if last_question_type == "guests":
        stripped = re.sub(r"[^a-z0-9\s]", "", text.lower()).strip()
        if stripped.isdigit():
            return max(1, int(stripped))
        if stripped in WORD_TO_INT:
            return WORD_TO_INT[stripped]
        for word in stripped.split():
            if word in WORD_TO_INT:
                return WORD_TO_INT[word]
    return None


def _parse_budget(
    text: str,
    context_country: str | None = None,
    last_question_type: str | None = None,
    existing_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Parse budget amount, currency, and scope via budget_service."""
    return parse_budget_intent(
        text,
        context_country=context_country,
        last_question_type=last_question_type,
        existing_context=existing_context,
    )


def _parse_filters_deterministic(
    text: str,
    context_country: str | None = None,
    last_question_type: str | None = None,
    existing_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    lower = text.lower()
    category: str | None = None
    if any(w in lower for w in ("beach", "coastal", "ocean", "sea", "island")):
        category = "Beach"
    elif any(w in lower for w in ("alpine", "mountain", "cabin", "chalet", "ski", "himalayan")):
        category = "Alpine"
    elif any(w in lower for w in ("city", "urban", "loft", "heritage")):
        category = "City"

    destination: str | None = None
    country: str | None = None
    for key in sorted(DESTINATION_TO_COUNTRY.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(key)}\b", lower):
            destination, country = DESTINATION_TO_COUNTRY[key]
            break

    for c_key in sorted(KNOWN_COUNTRIES.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(c_key)}\b", lower):
            country = KNOWN_COUNTRIES[c_key]
            break

    budget_info = _parse_budget(
        text,
        context_country=country or context_country,
        last_question_type=last_question_type,
        existing_context=existing_context,
    )
    guests = _parse_guests(text, last_question_type=last_question_type)

    explicit_days_from_text = _parse_days_count(text)
    duration_days: int | None = explicit_days_from_text
    if duration_days is None:
        dm = DAYS_RE.search(text)
        if dm:
            duration_days = max(1, min(int(dm.group(1)), 30))

    check_in: str | None = None
    check_out: str | None = None
    date_error: str | None = None

    iso_dates = DATE_RE.findall(text)
    today = _today_in_tz()
    if len(iso_dates) >= 2:
        try:
            ci = date.fromisoformat(iso_dates[0])
            co = date.fromisoformat(iso_dates[1])
            if ci < today:
                date_error = "Those dates are in the past. Please choose upcoming travel dates."
            elif co <= ci:
                date_error = "Check-out date must be after check-in date. Please provide a valid range."
            else:
                check_in, check_out = ci.isoformat(), co.isoformat()
                duration_days = (co - ci).days
        except ValueError:
            date_error = "One of the dates you entered is invalid. Please use a valid calendar date."
    else:
        nat = NATURAL_DATE_RANGE_RE.search(text)
        day_first = DAY_FIRST_DATE_RANGE_RE.search(text) if not nat else None
        if nat:
            m1, d1, y1, m2, d2, y2 = nat.groups()
            ci = _resolve_natural_date(m1, int(d1), y1)
            co = _resolve_natural_date(m2 or m1, int(d2), y2 or y1)
            if ci and co and not (y2 or y1) and co < ci:
                co = _resolve_natural_date(m2 or m1, int(d2), str(ci.year + 1))
            if not ci or not co:
                date_error = "One of those dates is not a valid calendar date."
            elif ci < today:
                date_error = "Those dates are in the past. Please choose upcoming travel dates."
            elif co <= ci:
                date_error = "Check-out date must be after check-in date. Please provide a valid range."
            else:
                check_in, check_out = ci.isoformat(), co.isoformat()
                duration_days = (co - ci).days
        elif day_first:
            d1, m1, y1, d2, m2, y2 = day_first.groups()
            ci = _resolve_natural_date(m1 or m2, int(d1), y1 or y2)
            co = _resolve_natural_date(m2, int(d2), y2 or y1)
            if ci and co and not (y2 or y1) and co < ci:
                co = _resolve_natural_date(m2, int(d2), str(ci.year + 1))
            if not ci or not co:
                date_error = "One of those dates is not a valid calendar date."
            elif ci < today:
                date_error = "Those dates are in the past. Please choose upcoming travel dates."
            elif co <= ci:
                date_error = "Check-out date must be after check-in date. Please provide a valid range."
            else:
                check_in, check_out = ci.isoformat(), co.isoformat()
                duration_days = (co - ci).days
        else:
            # Handle single-date confirmation/correction like "confirming 23 january"
            s_nat = SINGLE_NATURAL_DATE_RE.search(text)
            s_day = SINGLE_DAY_FIRST_DATE_RE.search(text) if not s_nat else None
            single_ci: date | None = None
            if s_nat:
                single_ci = _resolve_natural_date(s_nat.group(1), int(s_nat.group(2)), s_nat.group(3))
            elif s_day:
                single_ci = _resolve_natural_date(s_day.group(2), int(s_day.group(1)), s_day.group(3))
            if single_ci is not None:
                if single_ci < today:
                    date_error = "Those dates are in the past. Please choose upcoming travel dates."
                else:
                    existing_ci = (existing_context or {}).get("check_in")
                    existing_co = (existing_context or {}).get("check_out")
                    existing_dur = (existing_context or {}).get("duration_days")
                    if existing_co:
                        try:
                            co_d = date.fromisoformat(str(existing_co))
                            if co_d > single_ci and existing_ci:
                                check_in = single_ci.isoformat()
                                check_out = co_d.isoformat()
                                duration_days = (co_d - single_ci).days
                        except ValueError:
                            pass
                    if check_in is None and existing_dur:
                        co_d = single_ci + timedelta(days=max(1, int(existing_dur)))
                        check_in = single_ci.isoformat()
                        check_out = co_d.isoformat()
                        duration_days = (co_d - single_ci).days

    vibe = [v for v in VIBE_KEYWORDS if v in lower]
    acc_prefs = [a for a in ACCOMMODATION_KEYWORDS if a in lower]
    dates_undecided = bool(
        re.search(
            r"\b(?:dates?\s+(?:are\s+)?(?:not\s+decided|undecided|flexible)|"
            r"undecided\s+(?:on\s+)?dates?|haven'?t\s+decided\s+(?:on\s+)?dates?|"
            r"no\s+dates?\s+(?:yet|decided)|not\s+sure\s+about\s+dates?)\b",
            lower,
        )
    )
    clear_guests = bool(
        re.search(r"\b(?:remove|clear|forget|reset)\s+(?:the\s+)?guests?\b|\bnot\s+\d+\s+guests?\b", lower)
    )
    clear_dates = bool(
        re.search(r"\b(?:remove|clear|forget|reset)\s+(?:the\s+)?dates?\b", lower)
    )
    clear_budget = bool(
        re.search(r"\b(?:remove|clear|forget|reset|never\s+mind)\s+(?:the\s+)?budget\b", lower)
    )

    date_duration_conflict: dict[str, Any] | None = None
    if check_in and check_out and explicit_days_from_text is not None and duration_days is not None:
        if int(explicit_days_from_text) != int(duration_days):
            date_duration_conflict = {
                "requested_days": int(explicit_days_from_text),
                "check_in": check_in,
                "check_out": check_out,
                "nights": int(duration_days),
            }

    return {
        "query": text.strip(),
        "destination": destination,
        "country": country,
        "category": category,
        "check_in": check_in,
        "check_out": check_out,
        "duration_days": duration_days,
        "requested_itinerary_days": (
            int(explicit_days_from_text)
            if explicit_days_from_text is not None and not date_duration_conflict and not check_in
            else None
        ),
        "date_duration_conflict": date_duration_conflict,
        "dates_undecided": dates_undecided if (dates_undecided and not check_in) else (False if check_in else None),
        "guests": None if clear_guests else guests,
        "clear_guests": clear_guests,
        "clear_dates": clear_dates,
        "clear_budget": clear_budget,
        "max_price_per_night": budget_info["max_price_per_night"],
        "total_budget": budget_info["total_budget"],
        "budget_amount": budget_info.get("budget_amount"),
        "budget_scope": budget_info.get("budget_scope"),
        "per_person_budget": budget_info.get("per_person_budget"),
        "per_person_period": budget_info.get("per_person_period"),
        "currency": budget_info["currency"],
        "budget_inferred_currency": budget_info["budget_inferred_currency"],
        "budget_ambiguous_amount": budget_info["budget_ambiguous_amount"],
        "budget_ambiguous_currency": budget_info.get("budget_ambiguous_currency", False),
        "resolved_pending_budget": budget_info.get("resolved_pending_budget", False),
        "vibe": vibe or None,
        "accommodation_preferences": acc_prefs or None,
        "date_error": date_error,
    }


def _get_canonical_trip_context(state: dict[str, Any]) -> dict[str, Any]:
    """Return canonical trip_context, falling back to legacy trip_intake/search_filters."""
    raw = state.get("trip_context") or state.get("trip_intake") or state.get("search_filters") or {}
    ctx = dict(raw)
    if not ctx.get("trip_id"):
        ctx["trip_id"] = str(uuid.uuid4())
    return ctx


def _sync_context_fields(ctx: dict[str, Any]) -> dict[str, Any]:
    """Synchronize legacy trip_intake and search_filters from canonical trip_context."""
    snapshot = dict(ctx)
    return {
        "trip_context": snapshot,
        "trip_intake": snapshot,
        "search_filters": snapshot,
    }


def _is_new_trip_request(text: str, action: str | None = None) -> bool:
    if (action or "").strip().lower() == "new_trip":
        return True
    lower = (text or "").strip().lower()
    return bool(
        re.search(
            r"\b(?:start\s+(?:a\s+)?new\s+trip|plan\s+(?:a\s+)?(?:new|another)\s+trip|"
            r"new\s+trip|clear\s+(?:the\s+)?(?:trip\s+)?context|reset\s+(?:the\s+)?trip|"
            r"start\s+over)\b",
            lower,
        )
    )


def _detect_intra_turn_contradictions(text: str) -> dict[str, Any] | None:
    """Detect genuine intra-turn ambiguity/contradiction so we clarify instead of silently guessing."""
    lower = (text or "").strip().lower()
    corr = _GUEST_CORRECTION_RE.search(lower)
    if corr and re.search(rf"\b{_GUEST_UNIT}\b", corr.group(0), re.IGNORECASE):
        return None

    # Conflicting guest counts in one message (e.g. "for 4 guests or 2 guests")
    guest_vals: list[int] = []
    for m in GUESTS_RE.finditer(lower):
        val = _parse_guest_token(m.group(1)) if m.group(1) else 2
        if val is not None and val not in guest_vals:
            guest_vals.append(val)
    if len(guest_vals) >= 2:
        opts = " or ".join(str(v) for v in guest_vals[:3])
        return {
            "field": "guests",
            "options": guest_vals,
            "prompt": f"I noticed multiple guest counts ({opts}). How many guests should I plan for?",
        }

    # Conflicting destinations joined by "or" / "vs" (e.g. "Ladakh or Goa")
    if re.search(r"\b(?:or|vs\.?)\b", lower):
        matched_dests: list[str] = []
        for key in sorted(DESTINATION_TO_COUNTRY.keys(), key=len, reverse=True):
            if re.search(rf"\b{re.escape(key)}\b", lower):
                dest_name = DESTINATION_TO_COUNTRY[key][0]
                if dest_name not in matched_dests:
                    matched_dests.append(dest_name)
        if len(matched_dests) >= 2:
            opts = " or ".join(matched_dests[:3])
            return {
                "field": "destination",
                "options": matched_dests,
                "prompt": f"You mentioned both {opts} — which destination would you like to focus on first?",
            }

    return None


def _merge_trip_intake(
    existing: dict[str, Any] | None,
    extracted: dict[str, Any],
) -> dict[str, Any]:
    """Merge newly extracted requirements into canonical trip_context without erasing valid context."""
    merged: dict[str, Any] = dict(existing or {})
    if not merged.get("trip_id"):
        merged["trip_id"] = str(uuid.uuid4())

    new_country = extracted.get("country")
    new_dest = extracted.get("destination")

    # If user explicitly switched to a different country without specifying a destination, clear old destination
    if new_country and merged.get("country") and new_country != merged.get("country") and not new_dest:
        merged["destination"] = None

    # If user explicitly switched destination within or across countries, update destination & country
    if new_dest:
        merged["destination"] = new_dest
        if new_country:
            merged["country"] = new_country

    if extracted.get("clear_guests"):
        merged["guests"] = None
    if extracted.get("clear_dates"):
        merged["check_in"] = None
        merged["check_out"] = None
        merged["duration_days"] = None
        merged["requested_itinerary_days"] = None
    if extracted.get("clear_budget"):
        merged["max_price_per_night"] = None
        merged["total_budget"] = None
        merged["budget_amount"] = None
        merged["budget_scope"] = None
        merged["per_person_budget"] = None
        merged["per_person_period"] = None
        merged["pending_budget_amount"] = None
        merged["pending_budget_currency"] = None
        merged["budget_flexible"] = True

    if extracted.get("max_price_per_night") is not None:
        merged["total_budget"] = None
        merged["pending_budget_amount"] = None
        merged["pending_budget_currency"] = None
        merged["budget_flexible"] = False
        if extracted.get("budget_scope") != "per_person":
            merged["per_person_budget"] = None
            merged["per_person_period"] = None
    elif extracted.get("total_budget") is not None:
        merged["max_price_per_night"] = None
        merged["pending_budget_amount"] = None
        merged["pending_budget_currency"] = None
        merged["budget_flexible"] = False
        if extracted.get("budget_scope") != "per_person":
            merged["per_person_budget"] = None
            merged["per_person_period"] = None

    fields = (
        "country",
        "category",
        "check_in",
        "check_out",
        "duration_days",
        "requested_itinerary_days",
        "dates_undecided",
        "guests",
        "max_price_per_night",
        "total_budget",
        "budget_amount",
        "budget_scope",
        "per_person_budget",
        "per_person_period",
        "currency",
    )
    for field in fields:
        val = extracted.get(field)
        if val is not None:
            merged[field] = val

    # Keep per_person derived totals synchronized when guests changes
    if merged.get("budget_scope") == "per_person" and merged.get("per_person_budget") is not None:
        eff_guests = max(1, int(merged.get("guests") or 1))
        pp_amt = int(merged["per_person_budget"])
        if merged.get("per_person_period") == "per_night":
            merged["max_price_per_night"] = pp_amt * eff_guests
            merged["total_budget"] = None
        else:
            merged["total_budget"] = pp_amt * eff_guests
            merged["max_price_per_night"] = None

    for list_field in ("vibe", "accommodation_preferences"):
        new_items = extracted.get(list_field)
        if new_items:
            prev_items = list(merged.get(list_field) or [])
            for item in new_items:
                if item not in prev_items:
                    prev_items.append(item)
            merged[list_field] = prev_items

    return merged


def _has_known_budget(ctx: dict[str, Any] | None) -> bool:
    """Return True if user has provided a budget constraint, pending budget, or marked it flexible."""
    if not isinstance(ctx, dict):
        return False
    return bool(
        ctx.get("max_price_per_night") is not None
        or ctx.get("total_budget") is not None
        or ctx.get("budget_flexible")
        or ctx.get("pending_budget_amount") is not None
    )


def _pick_next_intake_question_with_type(
    intake: dict[str, Any],
) -> tuple[str | None, str | None]:
    if not intake.get("destination") and not intake.get("country") and not intake.get("category"):
        return (
            "Where would you like to travel, or do you prefer a beach, alpine, or city setting?",
            "destination",
        )
    if (not intake.get("check_in") or not intake.get("check_out")) and not intake.get("dates_undecided"):
        return "What travel dates are you planning?", "dates"
    if not intake.get("guests"):
        return "How many guests will be travelling?", "guests"
    if (
        intake.get("max_price_per_night") is None
        and intake.get("total_budget") is None
        and not intake.get("budget_flexible")
    ):
        return "Do you have a total trip budget in mind?", "budget"
    return None, None


def _pick_next_intake_question(intake: dict[str, Any]) -> str | None:
    q, _q_type = _pick_next_intake_question_with_type(intake)
    return q


def _extract_json_object(raw: str) -> dict[str, Any] | None:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        m = re.search(r"\{[\s\S]*\}", cleaned)
        if m:
            try:
                parsed = json.loads(m.group(0))
                return parsed if isinstance(parsed, dict) else None
            except Exception:
                return None
    return None


async def _call_gemini_text(
    prompt: str,
    response_mime_type: str | None = None,
    max_retries: int = 2,
) -> str | None:
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        return None

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        is_json_mode = response_mime_type == "application/json"
        # Note: gemini-3.5-flash-lite disconnects when response_mime_type="application/json" is set;
        # prompt-enforced JSON with temperature=0.0 works reliably.
        effective_prompt = (
            f"{prompt}\nReturn ONLY a single valid raw JSON object with no markdown fences."
            if is_json_mode
            else prompt
        )
        config_kwargs: dict[str, Any] = {
            "system_instruction": (
                "Return only a single valid JSON object."
                if is_json_mode
                else GROUNDED_SYSTEM_PROMPT
            ),
            "max_output_tokens": settings.llm_max_output_tokens,
            "temperature": 0.0 if is_json_mode else 0.3,
        }

        async def _invoke() -> str | None:
            resp = await client.aio.models.generate_content(
                model=settings.gemini_chat_model,
                contents=effective_prompt,
                config=types.GenerateContentConfig(**config_kwargs),
            )
            text = (resp.text or "").strip()
            return text or None

        return await invoke_with_backoff(_invoke, max_retries=max_retries)
    except Exception as exc:
        logger.warning("Gemini invocation failed (err_type=%s)", type(exc).__name__)
        return None


def _resolve_pending_conflict(
    user_text: str,
    pending_conflict: dict[str, Any],
) -> tuple[str, dict[str, Any] | None, str | None]:
    """Resolve a pending intra-turn conflict against stored options.

    Returns (status, resolved_updates, clarification_prompt) where status is
    'resolved', 'rejected', or 'clarify'.
    """
    text = user_text.strip()
    lower = text.lower()
    if re.match(r"^(?:cancel|neither|never\s*mind|nevermind|none|skip)\b", lower):
        return "rejected", None, None

    field = pending_conflict.get("field")
    options = pending_conflict.get("options") or []

    if field == "guests":
        int_options = [int(o) for o in options if isinstance(o, (int, float)) or str(o).isdigit()]
        # Check if user explicitly mentions multiple stored options at once
        raw_nums = [int(n) for n in re.findall(r"\b(\d+)\b", lower)]
        matched_nums = [n for n in dict.fromkeys(raw_nums) if n in int_options]
        if len(matched_nums) > 1:
            opts_str = " or ".join(str(o) for o in int_options)
            return "clarify", None, f"Please pick just one guest count: {opts_str}."
        if len(matched_nums) == 1:
            return "resolved", {"guests": matched_nums[0]}, None

        parsed_guests = _parse_guests(text, last_question_type="guests")
        if parsed_guests is not None and parsed_guests in int_options:
            return "resolved", {"guests": parsed_guests}, None

        opts_str = " or ".join(str(o) for o in int_options)
        return "clarify", None, f"I didn't catch which guest count you prefer — please choose {opts_str}."

    if field == "destination":
        str_options = [str(o) for o in options if str(o).strip()]
        matched_dests: list[str] = []
        for opt in str_options:
            if re.search(rf"\b{re.escape(opt.lower())}\b", lower):
                matched_dests.append(opt)
        if len(matched_dests) == 1:
            chosen = matched_dests[0]
            updates: dict[str, Any] = {"destination": chosen}
            dest_info = DESTINATION_TO_COUNTRY.get(chosen.lower())
            if dest_info:
                updates["destination"] = dest_info[0]
                updates["country"] = dest_info[1]
            return "resolved", updates, None

        opts_str = " or ".join(str_options)
        return "clarify", None, f"Please choose one destination from {opts_str} so I can search the right stays."

    if field == "date_duration":
        ci_str = str(pending_conflict.get("check_in") or "")
        co_str = str(pending_conflict.get("check_out") or "")
        nights = int(pending_conflict.get("nights") or 1)
        req_days = int(pending_conflict.get("requested_days") or 1)
        alt_co_str = str(pending_conflict.get("alt_check_out") or "")
        if "itinerary" in lower:
            return (
                "resolved",
                {
                    "check_in": ci_str,
                    "check_out": co_str,
                    "duration_days": nights,
                    "requested_itinerary_days": req_days,
                },
                None,
            )
        if (
            re.search(rf"\b{req_days}\s*(?:nights?|days?)\b", lower)
            or (alt_co_str and alt_co_str in lower)
            or (alt_co_str and alt_co_str.split("-")[-1] in re.findall(r"\b\d{1,2}\b", lower) and str(co_str.split("-")[-1]) not in re.findall(r"\b\d{1,2}\b", lower))
            or "shorter" in lower
        ):
            return (
                "resolved",
                {
                    "check_in": ci_str,
                    "check_out": alt_co_str or co_str,
                    "duration_days": req_days,
                    "requested_itinerary_days": req_days,
                },
                None,
            )
        if re.search(rf"\b{nights}\s*(?:nights?|days?)\b", lower) or (
            co_str and co_str.split("-")[-1] in re.findall(r"\b\d{1,2}\b", lower)
        ):
            return (
                "resolved",
                {
                    "check_in": ci_str,
                    "check_out": co_str,
                    "duration_days": nights,
                    "requested_itinerary_days": None,
                },
                None,
            )
        return (
            "clarify",
            None,
            pending_conflict.get("prompt")
            or f"Please choose a {nights}-night stay ({ci_str} to {co_str}), a {req_days}-night stay ({ci_str} to {alt_co_str}), or a {nights}-night stay with a {req_days}-day itinerary.",
        )

    return "clarify", None, pending_conflict.get("prompt") or "Please clarify which option you prefer."


def _classify_itinerary_review_reply(user_text: str) -> str:
    """Classify a user reply during itinerary review without auto-approving ambiguous text."""
    text = user_text.strip()
    lower = text.lower()
    if not lower:
        return "ambiguous"

    # Explicit rejection / do-not-save must win over save keywords (e.g., "don't save")
    if re.match(
        r"^(?:no|nope|nah|don't\s+save|do\s+not\s+save|not\s+yet|reject|discard|cancel)\b",
        lower,
    ) or re.search(r"\b(?:don't|do\s+not)\s+(?:save|approve)\b", lower):
        return "reject"

    # Modification intent
    if re.search(
        r"\b(?:day\s*\d+|change|modify|swap|replace|rearrange|reorder|restaurant|dining|dinner|lunch|breakfast|morning|afternoon|evening|schedule|instead|add|remove|update)\b",
        lower,
    ):
        return "modify"

    # Strict explicit approval allowlist (including explicit over-budget override phrases)
    if re.match(
        r"^(?:(?:yes|yeah|yep|sure|ok|okay|looks\s+good|sounds\s+good),?\s*(?:please\s+)?)?(?:save(?:\s+(?:it|this|the\s+itinerary|this\s+itinerary|plan|this\s+plan|my\s+itinerary|anyway))?|approve(?:\s+(?:it|this|the\s+itinerary|plan|over\s+budget))?|confirm\s+(?:itinerary|plan|save|over\s+budget)|proceed\s+(?:over\s+budget|anyway)|lock\s+it\s+in)\b",
        lower,
    ) or re.search(
        r"\b(?:proceed\s+over\s+budget|save\s+anyway|proceed\s+anyway|confirm\s+over\s+budget|approve\s+over\s+budget)\b",
        lower,
    ):
        return "approve"

    # Ambiguous acknowledgements must NOT persist
    if re.match(
        r"^(?:ok|okay|nice|looks\s+good|sounds\s+good|cool|great|awesome|perfect|continue|yes|yeah|yep|sure|fine|alright)\b",
        lower,
    ):
        return "ambiguous"

    return "other"


def _mark_itinerary_stale_if_incompatible(
    itinerary: dict[str, Any] | None,
    *,
    stay_id: str | None = None,
    check_in: str | None = None,
    check_out: str | None = None,
    guests: int | None = None,
    requested_days: int | None = None,
    budget_amount: int | None = None,
    budget_scope: str | None = None,
) -> dict[str, Any] | None:
    """Mark an active itinerary stale in state if trip parameters changed incompatibly."""
    if not isinstance(itinerary, dict):
        return None
    stale = False
    if stay_id and itinerary.get("stay_id") and str(itinerary.get("stay_id")) != str(stay_id):
        stale = True
    if check_in and itinerary.get("check_in") and str(itinerary.get("check_in")) != str(check_in):
        stale = True
    if check_out and itinerary.get("check_out") and str(itinerary.get("check_out")) != str(check_out):
        stale = True
    if guests is not None and itinerary.get("guests") is not None:
        try:
            if int(itinerary["guests"]) != int(guests):
                stale = True
        except (TypeError, ValueError):
            pass
    if requested_days is not None and itinerary.get("days"):
        try:
            if len(itinerary["days"]) != int(requested_days):
                stale = True
        except (TypeError, ValueError):
            pass
    b_cmp = itinerary.get("budget_comparison")
    if budget_amount is not None:
        if not isinstance(b_cmp, dict):
            stale = True
        else:
            prev_amt = b_cmp.get("budget_amount")
            prev_scope = b_cmp.get("budget_scope")
            if prev_amt is not None and int(prev_amt) != int(budget_amount):
                stale = True
            if budget_scope and prev_scope and str(prev_scope) != str(budget_scope):
                stale = True

    if not stale:
        return itinerary
    updated = dict(itinerary)
    updated["status"] = "stale"
    if updated.get("saved_itinerary_id"):
        updated["needs_reapproval"] = True
    return updated


def _apply_deterministic_itinerary_modification(
    existing_days: list[dict[str, Any]],
    user_text: str,
) -> list[dict[str, Any]]:
    """Apply day/slot-specific or swap edits while preserving all unaffected days and slots."""
    days_plan = [dict(d) for d in existing_days]
    lower = user_text.lower()

    # Handle swapping / rearranging two days (e.g. "swap day 1 and day 3")
    swap_m = re.search(
        r"\b(?:swap|rearrange|switch)\s+day\s*(\d+)\s+(?:and|with|&)\s+day\s*(\d+)\b",
        lower,
    )
    if swap_m:
        d1_num, d2_num = int(swap_m.group(1)), int(swap_m.group(2))
        idx1 = next((i for i, d in enumerate(days_plan) if int(d.get("day", 0)) == d1_num), None)
        idx2 = next((i for i, d in enumerate(days_plan) if int(d.get("day", 0)) == d2_num), None)
        if idx1 is not None and idx2 is not None and idx1 != idx2:
            a, b = dict(days_plan[idx1]), dict(days_plan[idx2])
            for key in ("title", "morning", "afternoon", "evening"):
                a[key], b[key] = b.get(key, ""), a.get(key, "")
            days_plan[idx1] = a
            days_plan[idx2] = b
            return days_plan

    dm_day = re.search(r"\bday\s*(\d+)\b", lower)
    target_day = int(dm_day.group(1)) if dm_day else 1
    target_obj = next((d for d in days_plan if int(d.get("day", 0)) == target_day), None)
    if target_obj is None and days_plan:
        target_obj = days_plan[0]

    if target_obj is not None:
        if any(kw in lower for kw in ("morning", "breakfast", "sunrise", "coffee")):
            target_obj["morning"] = f"Updated morning: {user_text}"
        elif any(kw in lower for kw in ("afternoon", "lunch", "midday", "excursion", "tour")):
            target_obj["afternoon"] = f"Updated afternoon: {user_text}"
        elif any(kw in lower for kw in ("evening", "dinner", "restaurant", "dining", "sunset", "night")):
            target_obj["evening"] = f"Updated evening: {user_text}"
        elif any(kw in lower for kw in ("schedule", "rearrange", "reschedule")):
            target_obj["afternoon"] = f"Rescheduled: {user_text}"
        else:
            target_obj["afternoon"] = f"Updated activity: {user_text}"

    return days_plan


async def _persist_approved_itinerary(
    *,
    thread_id: str | None,
    trip_id: str,
    selected: dict[str, Any],
    itinerary_payload: dict[str, Any],
    trip_ctx: dict[str, Any],
    booking_draft: dict[str, Any],
    explicit_idempotency_key: str | None = None,
) -> uuid.UUID:
    """Persist an explicitly approved itinerary idempotently with trip & owner isolation."""
    saved_id_raw = itinerary_payload.get("saved_itinerary_id")
    days_plan = itinerary_payload.get("days") or []
    estimated_budget = int(itinerary_payload.get("estimated_budget") or 0)
    version = int(itinerary_payload.get("version") or 1)

    if explicit_idempotency_key:
        approval_key = explicit_idempotency_key[:128]
    else:
        canonical = json.dumps(
            {
                "thread_id": thread_id or "",
                "trip_id": trip_id,
                "stay_id": selected["id"],
                "version": version,
                "days": days_plan,
                "estimated_budget": estimated_budget,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        approval_key = f"itin:{hashlib.sha256(canonical.encode('utf-8')).hexdigest()[:48]}"

    async with AsyncSessionLocal() as db:
        thread_user_id: UUID | None = None
        if thread_id:
            thread_user_id = (
                await db.execute(
                    select(AgentThread.user_id).where(
                        AgentThread.thread_id == str(thread_id)
                    )
                )
            ).scalar_one_or_none()

        existing: Itinerary | None = None
        if saved_id_raw:
            try:
                saved_uuid = UUID(str(saved_id_raw))
                existing = (
                    await db.execute(
                        select(Itinerary).where(Itinerary.id == saved_uuid)
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    if existing.user_id is not None and existing.user_id != thread_user_id:
                        existing = None
            except ValueError:
                existing = None

        if existing is None:
            idem_query = select(Itinerary).where(
                Itinerary.approval_idempotency_key == approval_key
            )
            if thread_id:
                idem_query = idem_query.where(Itinerary.thread_id == str(thread_id))
            existing = (await db.execute(idem_query)).scalar_one_or_none()

        if existing is None and thread_id and trip_id:
            existing = (
                await db.execute(
                    select(Itinerary).where(
                        Itinerary.thread_id == str(thread_id),
                        Itinerary.trip_id == trip_id,
                    )
                )
            ).scalar_one_or_none()

        booking_uuid: UUID | None = None
        if booking_draft.get("booking_id"):
            try:
                candidate_bid = UUID(str(booking_draft["booking_id"]))
                b_owner = (
                    await db.execute(
                        select(Booking.user_id).where(Booking.id == candidate_bid)
                    )
                ).scalar_one_or_none()
                if b_owner is None or b_owner == thread_user_id:
                    booking_uuid = candidate_bid
            except ValueError:
                booking_uuid = None

        ci_str = itinerary_payload.get("check_in") or trip_ctx.get("check_in") or booking_draft.get("check_in")
        co_str = itinerary_payload.get("check_out") or trip_ctx.get("check_out") or booking_draft.get("check_out")
        parsed_ci: date | None = None
        parsed_co: date | None = None
        try:
            if ci_str and co_str:
                ci_cand = date.fromisoformat(str(ci_str))
                co_cand = date.fromisoformat(str(co_str))
                if co_cand > ci_cand:
                    parsed_ci = ci_cand
                    parsed_co = co_cand
        except ValueError:
            parsed_ci = None
            parsed_co = None

        draft_guests: int | None = None
        g_raw = itinerary_payload.get("guests") or trip_ctx.get("guests") or booking_draft.get("guests")
        if g_raw is not None:
            try:
                g_val = int(g_raw)
                if 1 <= g_val <= 20:
                    draft_guests = g_val
            except (TypeError, ValueError):
                draft_guests = None

        if existing is not None:
            if existing.user_id is not None and existing.user_id != thread_user_id:
                raise HTTPException(status_code=403, detail="Forbidden itinerary access")
            # Idempotent hit when already saved with same approval key and no pending edits
            if (
                existing.approval_idempotency_key == approval_key
                and not itinerary_payload.get("needs_reapproval")
            ):
                return existing.id

            existing.stay_id = selected["id"]
            existing.booking_id = booking_uuid
            existing.trip_id = trip_id
            existing.user_id = thread_user_id
            existing.title = selected["title"]
            existing.check_in = parsed_ci
            existing.check_out = parsed_co
            existing.travellers = draft_guests
            existing.days = days_plan
            existing.estimated_budget = estimated_budget
            existing.currency = normalize_currency(itinerary_payload.get("currency", "USD"))
            existing.accommodation_cost = itinerary_payload.get("accommodation_cost")
            existing.accommodation_currency = itinerary_payload.get("accommodation_currency")
            existing.accommodation_price_source = normalize_price_source(
                itinerary_payload.get("accommodation_price_source", "demo")
            )
            existing.local_spend_estimate = itinerary_payload.get("local_spend_estimate")
            existing.local_spend_currency = itinerary_payload.get("local_spend_currency")
            existing.local_spend_price_source = normalize_price_source(
                itinerary_payload.get("local_spend_price_source", "indicative"),
                default="indicative",
            )
            existing.approval_idempotency_key = approval_key
            await db.commit()
            return existing.id

        new_id = uuid.uuid4()
        db.add(
            Itinerary(
                id=new_id,
                booking_id=booking_uuid,
                stay_id=selected["id"],
                thread_id=str(thread_id) if thread_id else None,
                trip_id=trip_id,
                approval_idempotency_key=approval_key,
                user_id=thread_user_id,
                title=selected["title"],
                check_in=parsed_ci,
                check_out=parsed_co,
                travellers=draft_guests,
                days=days_plan,
                estimated_budget=estimated_budget,
                currency=normalize_currency(itinerary_payload.get("currency", "USD")),
                accommodation_cost=itinerary_payload.get("accommodation_cost"),
                accommodation_currency=itinerary_payload.get("accommodation_currency"),
                accommodation_price_source=normalize_price_source(
                    itinerary_payload.get("accommodation_price_source", "demo")
                ),
                local_spend_estimate=itinerary_payload.get("local_spend_estimate"),
                local_spend_currency=itinerary_payload.get("local_spend_currency"),
                local_spend_price_source=normalize_price_source(
                    itinerary_payload.get("local_spend_price_source", "indicative"),
                    default="indicative",
                ),
                email_sent=False,
            )
        )
        try:
            await db.commit()
            return new_id
        except IntegrityError:
            await db.rollback()
            winning: Itinerary | None = None
            if thread_id and trip_id:
                winning = (
                    await db.execute(
                        select(Itinerary).where(
                            Itinerary.thread_id == str(thread_id),
                            Itinerary.trip_id == trip_id,
                        )
                    )
                ).scalar_one_or_none()
            if winning is None:
                idem_q = select(Itinerary).where(
                    Itinerary.approval_idempotency_key == approval_key
                )
                if thread_id:
                    idem_q = idem_q.where(Itinerary.thread_id == str(thread_id))
                winning = (await db.execute(idem_q)).scalar_one_or_none()
            if winning is None:
                raise
            if winning.user_id is not None and winning.user_id != thread_user_id:
                raise HTTPException(status_code=403, detail="Forbidden itinerary access")
            return winning.id


async def _find_cheaper_alternatives(
    db: Any,
    *,
    trip_intake: dict[str, Any],
    disp_cur: str,
    exclude_stay_id: str | None = None,
    reference_total_disp: int | None = None,
    budget_amount: int | None = None,
    budget_currency: str | None = None,
    budget_scope: str | None = None,
    per_person_period: str = "total",
    nights: int = 3,
    guests: int = 1,
    ci_date: date | None = None,
    co_date: date | None = None,
    limit: int = 3,
) -> tuple[list[dict[str, Any]], bool]:
    """Find genuinely cheaper available stays comparing total accommodation cost (incl. fees).

    Returns (alternatives, widened_search).
    """
    nights = max(1, int(nights))
    guests = max(1, int(guests))

    async def _query_and_eval(
        *,
        country: str | None,
        destination: str | None,
        category: str | None,
    ) -> list[tuple[int, dict[str, Any]]]:
        filters = []
        if country:
            filters.append(Stay.location.ilike(f"%{str(country).strip()}%"))
        if destination:
            filters.append(Stay.location.ilike(f"%{str(destination).strip()}%"))
        if category:
            filters.append(Stay.category.ilike(str(category)))
        if exclude_stay_id:
            filters.append(Stay.id != exclude_stay_id)

        rows = (
            await db.execute(
                select(Stay)
                .where(and_(*filters) if filters else literal(True))
                .order_by(Stay.price_per_night.asc(), Stay.rating.desc())
                .limit(20)
            )
        ).scalars().all()

        results: list[tuple[int, dict[str, Any]]] = []
        for s in rows:
            s_cur = normalize_currency(getattr(s, "currency", "USD"))
            s_src = normalize_price_source(getattr(s, "price_source", "demo"))
            clean_ovr = getattr(s, "cleaning_fee_override", None)
            clean_src = getattr(s, "cleaning_fee_source", None)

            room_avail = await get_stay_room_availability(db, s.id, ci_date, co_date)
            if not room_avail:
                continue
            combos = find_room_combinations(
                room_avail,
                guests=guests,
                max_nightly_budget=None,
                limit=3,
            )
            if not combos:
                continue
            cheapest_combo = min(combos, key=lambda c: int(c["total_nightly_rate"]))
            nightly_rate = int(cheapest_combo["total_nightly_rate"])

            if budget_amount is not None and budget_scope is not None and budget_currency is not None:
                ev = evaluate_stay_budget(
                    nightly_rate=nightly_rate,
                    nights=nights,
                    guests=guests,
                    stay_currency=s_cur,
                    stay_price_source=s_src,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                    budget_amount=int(budget_amount),
                    budget_currency=budget_currency,
                    budget_scope=budget_scope,  # type: ignore[arg-type]
                    per_person_period=per_person_period,  # type: ignore[arg-type]
                    display_currency=disp_cur,
                )
                if not ev["fits_budget"]:
                    continue
                accomm_disp = int(ev["accommodation_price_info"]["display_amount"])
            else:
                q = calculate_single_room_quote(
                    nightly_rate=nightly_rate,
                    nights=nights,
                    stay_currency=s_cur,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                )
                accomm_disp, _ = convert_amount(q["total_price"], s_cur, disp_cur)
                ev = {
                    "nightly_rate": nightly_rate,
                    "nights": nights,
                    "accommodation_total": q["total_price"],
                    "cleaning_fee": q["cleaning_fee"],
                    "service_fee": q["service_fee"],
                    "stay_currency": s_cur,
                    "display_currency": disp_cur,
                    "accommodation_price_info": build_price_info(
                        q["total_price"], s_cur, s_src, display_currency=disp_cur
                    ),
                }

            if reference_total_disp is not None and accomm_disp >= reference_total_disp:
                continue

            serialized = _serialize_stay(s, display_currency=disp_cur)
            if combos:
                serialized["room_combinations"] = combos
                serialized["recommended_combination"] = combos[0]
            serialized["budget_evaluation"] = ev
            results.append((accomm_disp, serialized))

        results.sort(key=lambda pair: pair[0])
        return results

    # 1. Exact destination + category
    hits = await _query_and_eval(
        country=trip_intake.get("country"),
        destination=trip_intake.get("destination"),
        category=trip_intake.get("category"),
    )
    if hits:
        return [item for _, item in hits[:limit]], False

    # 2. Same destination, any category
    if trip_intake.get("category"):
        hits = await _query_and_eval(
            country=trip_intake.get("country"),
            destination=trip_intake.get("destination"),
            category=None,
        )
        if hits:
            return [item for _, item in hits[:limit]], True

    # 3. Same country, same category
    if trip_intake.get("destination"):
        hits = await _query_and_eval(
            country=trip_intake.get("country"),
            destination=None,
            category=trip_intake.get("category"),
        )
        if hits:
            return [item for _, item in hits[:limit]], True

    # 4. Same country, any category
    if trip_intake.get("country"):
        hits = await _query_and_eval(
            country=trip_intake.get("country"),
            destination=None,
            category=None,
        )
        if hits:
            return [item for _, item in hits[:limit]], True

    return [], True


def route_entry(state: dict[str, Any]) -> str:
    """Deterministic backend-controlled routing across discover, inspect, plan, and email."""
    action = (state.get("action") or "").strip().lower()
    if action in ("select_stay", "confirm_booking"):
        return "inspect"
    if action == "approve_itinerary":
        return "plan"
    if action == "send_email":
        return "email"

    text = (state.get("user_input") or "").strip()
    lower = text.lower()
    if _is_new_trip_request(text, action):
        return "discover"
    has_selected = state.get("selected_stay") is not None
    has_itinerary = state.get("itinerary") is not None
    candidates = state.get("candidate_stays") or []
    last_q_type = state.get("last_question_type")
    if last_q_type == "conflict_confirm":
        pending_c = state.get("pending_conflict") or {}
        if pending_c.get("field") == "date_duration" and has_selected:
            return "inspect"
        return "discover"
    if last_q_type == "property_clarify":
        return "inspect" if state.get("phase") == "inspect" else "discover"

    # Contextual short-reply routing
    is_short_no = bool(re.match(r"^(?:no|nope|nah|not really|flexible|no budget|none)\b", lower))
    is_short_yes = bool(re.match(r"^(?:yes|yeah|yep|sure|ok|okay|please|go ahead)\b", lower))

    if detect_shorter_stay_intent(text):
        return "inspect" if has_selected else "discover"
    if last_q_type == "budget" and (state.get("trip_context") or {}).get("pending_budget_options") and is_short_yes:
        return "inspect" if has_selected else "discover"
    if last_q_type in ("budget", "budget_scope") and is_short_no:
        return "inspect" if has_selected else "discover"
    if last_q_type == "itinerary_over_budget_confirm" and has_itinerary:
        _b_check = parse_budget_intent(text)
        if (
            _b_check.get("total_budget") is None
            and _b_check.get("max_price_per_night") is None
            and _b_check.get("budget_ambiguous_amount") is None
            and not (
                len(DATE_RE.findall(text)) >= 2
                or NATURAL_DATE_RANGE_RE.search(text)
                or DAY_FIRST_DATE_RANGE_RE.search(text)
            )
        ):
            return "plan"
    if has_itinerary and (
        _classify_itinerary_review_reply(text) == "approve"
        or re.search(
            r"\b(?:proceed\s+over\s+budget|save\s+anyway|proceed\s+anyway|confirm\s+over\s+budget|approve\s+over\s+budget)\b",
            lower,
        )
    ):
        return "plan"
    if last_q_type == "inspect" and is_short_yes and (has_selected or candidates):
        return "inspect"
    if last_q_type == "budget_scope" and not any(
        kw in lower for kw in ("book ", "reserve", "itinerary")
    ):
        return "discover"
    if detect_negotiation_intent(text):
        if has_selected:
            return "inspect"
        return "discover"
    if last_q_type == "compare" and is_short_yes and candidates:
        return "discover"
    if last_q_type == "booking_confirm" and is_short_no and has_selected:
        return "inspect"

    if any(
        kw in lower
        for kw in (
            "another option",
            "other option",
            "different option",
            "different stay",
            "show me suitable",
            "show stays",
            "show options",
            "other stays",
            "new search",
        )
    ):
        return "discover"

    if EMAIL_RE.search(text) or any(
        kw in lower for kw in ("send email", "email report", "send the final", "travel report")
    ):
        if has_selected or has_itinerary or candidates:
            return "email"

    if last_q_type == "itinerary_review" and has_itinerary:
        review_cls = _classify_itinerary_review_reply(text)
        if review_cls in ("approve", "reject", "ambiguous", "modify"):
            return "plan"

    if any(kw in lower for kw in ("itinerary", "day-by-day", "day by day", "plan a ", "plan trip", "schedule")) or (
        has_itinerary and any(kw in lower for kw in ("day ", "change ", "modify ", "swap ", "replace "))
    ):
        if has_selected or candidates:
            return "plan"

    # Allow comparing candidate stays in discover without prematurely jumping to inspect
    if "compare" in lower and candidates and not any(
        kw in lower for kw in ("book ", "reserve", "select ")
    ):
        return "discover"

    if any(kw in lower for kw in ("inspect", "book ", "reserve", "availability", "available", "select ")):
        if candidates or has_selected:
            return "inspect"

    for stay in candidates:
        title_lower = str(stay.get("title", "")).lower()
        slug_lower = str(stay.get("slug", "")).lower()
        if (title_lower and title_lower in lower) or (slug_lower and slug_lower in lower):
            return "inspect"

    if has_selected and state.get("phase") == "inspect":
        if not any(
            kw in lower
            for kw in ("find ", "search ", "show me other")
        ):
            return "inspect"

    if has_selected and (
        len(DATE_RE.findall(text)) >= 2
        or NATURAL_DATE_RANGE_RE.search(text)
        or DAY_FIRST_DATE_RANGE_RE.search(text)
        or "budget" in lower
        or "₹" in text
        or re.search(
            r"\b(?:no\s+local\s+spend|without\s+local\s+spend|exclude\s+local\s+spend|accommodation\s+only|only\s+(?:need\s+)?(?:booking\s+)?accommodation)\b",
            lower,
        )
    ):
        return "inspect"

    return "discover"


async def discover_node(state: dict[str, Any]) -> dict[str, Any]:
    """Phase 1/4: Flexible trip context extraction, budget intelligence, and concise replies."""
    user_text = (state.get("user_input") or "").strip()
    action = (state.get("action") or "").strip().lower()
    lower = user_text.lower()
    existing_candidates = state.get("candidate_stays") or []
    existing_intake = _get_canonical_trip_context(state)
    last_q_type = state.get("last_question_type")
    disp_cur = normalize_currency(state.get("display_currency") or DEFAULT_DISPLAY_CURRENCY)

    if _is_new_trip_request(user_text, action):
        fresh_ctx = {"trip_id": str(uuid.uuid4())}
        reply = (
            "Started a fresh trip plan. Where would you like to travel, "
            "or which property, dates, and guest count do you have in mind?"
        )
        return {
            "phase": "discover",
            **_sync_context_fields(fresh_ctx),
            "pending_conflict": None,
            "pending_property_candidates": None,
            "last_question_type": "destination",
            "show_stay_cards": False,
            "candidate_stays": [],
            "selected_stay": None,
            "booking_draft": None,
            "itinerary": None,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    # Handle contextual "yes" to compare or explicit "compare"
    is_short_yes = bool(re.match(r"^(?:yes|yeah|yep|sure|ok|okay|please)\b", lower))
    if (("compare" in lower) or (last_q_type == "compare" and is_short_yes)) and existing_candidates:
        trimmed_msgs, compact_stays = trim_conversation_context(
            state.get("messages") or [],
            existing_candidates,
            system_chars=len(GROUNDED_SYSTEM_PROMPT),
        )
        llm_cmp = await _call_gemini_text(
            f"Conversation history: {json.dumps(trimmed_msgs)}\n"
            f"User request: {user_text}\n"
            f"Candidate stays from DB: {json.dumps(compact_stays)}\n"
            "Compare the stays in 2-3 concise sentences (price, location, capacity, key amenities) "
            "using ONLY facts from Candidate stays from DB."
        )
        if llm_cmp:
            reply = llm_cmp
        else:
            top2 = existing_candidates[:2]
            if len(top2) >= 2:
                a, b = top2[0], top2[1]
                a_price = format_currency_amount(int(a["price_per_night"]), normalize_currency(a.get("currency") or "USD"))
                b_price = format_currency_amount(int(b["price_per_night"]), normalize_currency(b.get("currency") or "USD"))
                reply = (
                    f"{a['title']} ({a['location']}, {a_price}/night, max {a['max_guests']} guests) "
                    f"vs {b['title']} ({b['location']}, {b_price}/night, max {b['max_guests']} guests). "
                    "Which one would you like to inspect?"
                )
            else:
                t0 = top2[0]
                t0_price = format_currency_amount(int(t0["price_per_night"]), normalize_currency(t0.get("currency") or "USD"))
                reply = f"Currently viewing {t0['title']} ({t0_price}/night)."

        return {
            "phase": "discover",
            **_sync_context_fields(existing_intake),
            "last_question_type": None,
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    # Handle contextual "yes" when multiple budget options were offered
    if last_q_type == "budget" and existing_intake.get("pending_budget_options") and is_short_yes:
        reply = (
            "Which option would you prefer — calculating a shorter stay, "
            "exploring cheaper alternatives, or adjusting your budget?"
        )
        return {
            "phase": "discover",
            **_sync_context_fields(existing_intake),
            "last_question_type": "budget",
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    # Handle contextual "no" / "flexible" to budget question
    is_short_no = bool(re.match(r"^(?:no|nope|nah|not really|flexible|no budget|none)\b", lower))
    if last_q_type in ("budget", "budget_scope") and is_short_no:
        existing_intake["budget_flexible"] = True
        existing_intake["pending_budget_amount"] = None
        existing_intake["pending_budget_currency"] = None
        reply = (
            "Got it — keeping the budget flexible. "
            "Would you like me to check availability for the matching stay, or adjust any trip details?"
        )
        return {
            "phase": "discover",
            **_sync_context_fields(existing_intake),
            "last_question_type": None,
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    conflict = _detect_intra_turn_contradictions(user_text)
    if conflict:
        return {
            "phase": "discover",
            **_sync_context_fields(existing_intake),
            "pending_conflict": conflict,
            "last_question_type": "conflict_confirm",
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": conflict["prompt"],
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": conflict["prompt"], "timestamp": _now_iso()},
            ],
        }

    conflict_resolved_updates: dict[str, Any] | None = None
    active_conflict = state.get("pending_conflict")
    if last_q_type == "conflict_confirm" and isinstance(active_conflict, dict):
        c_status, c_updates, c_prompt = _resolve_pending_conflict(user_text, active_conflict)
        if c_status == "clarify":
            return {
                "phase": "discover",
                **_sync_context_fields(existing_intake),
                "pending_conflict": active_conflict,
                "last_question_type": "conflict_confirm",
                "show_stay_cards": False,
                "candidate_stays": existing_candidates,
                "assistant_reply": c_prompt or active_conflict.get("prompt") or "Please clarify your preference.",
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": c_prompt or active_conflict.get("prompt") or "Please clarify your preference.", "timestamp": _now_iso()},
                ],
            }
        if c_status == "rejected":
            reply = "No problem — let me know which option you'd like to go with."
            return {
                "phase": "discover",
                **_sync_context_fields(existing_intake),
                "pending_conflict": None,
                "last_question_type": None,
                "show_stay_cards": False,
                "candidate_stays": existing_candidates,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
        if c_status == "resolved" and c_updates:
            conflict_resolved_updates = c_updates

    catalog_index = await get_catalog_index()
    matched_prop: dict[str, str] | None = None
    pending_prop_candidates = state.get("pending_property_candidates") or []

    extracted = _parse_filters_deterministic(
        user_text,
        context_country=existing_intake.get("country"),
        last_question_type=last_q_type,
        existing_context=existing_intake,
    )
    if conflict_resolved_updates:
        extracted.update(conflict_resolved_updates)

    if last_q_type == "property_clarify" and pending_prop_candidates:
        clar_status, clar_match = resolve_property_clarification_reply(
            user_text, pending_prop_candidates
        )
        if clar_status == "resolved" and clar_match is not None:
            matched_prop = clar_match
        elif clar_status == "rejected":
            reply = "Got it — which property name or destination would you like me to look up?"
            return {
                "phase": "discover",
                **_sync_context_fields(existing_intake),
                "pending_property_candidates": None,
                "last_question_type": None,
                "show_stay_cards": False,
                "candidate_stays": existing_candidates,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
        else:
            # Allow user to supply a corrected property name directly
            retry_res = resolve_property_mention(user_text, catalog_index)
            if retry_res["status"] == "exact" and retry_res["match"] is not None:
                matched_prop = retry_res["match"]
            elif retry_res["status"] in ("confirm", "ambiguous"):
                cand_list = retry_res["candidates"]
                cand_ids = [c["id"] for c in cand_list]
                async with AsyncSessionLocal() as db:
                    c_rows = (
                        await db.execute(select(Stay).where(Stay.id.in_(cand_ids)))
                    ).scalars().all()
                by_id = {str(s.id): _serialize_stay(s, display_currency=disp_cur) for s in c_rows}
                ordered_cards = [by_id[cid] for cid in cand_ids if cid in by_id]
                if retry_res["status"] == "confirm" and ordered_cards:
                    c0 = ordered_cards[0]
                    reply = f"Did you mean {c0['title']} in {c0['location']}?"
                else:
                    titles = ", ".join(c["title"] for c in ordered_cards[:4])
                    reply = f"I found a few properties that could match: {titles}. Which one did you mean?"
                return {
                    "phase": "discover",
                    **_sync_context_fields(_merge_trip_intake(existing_intake, extracted)),
                    "pending_property_candidates": cand_list,
                    "last_question_type": "property_clarify",
                    "show_stay_cards": bool(ordered_cards),
                    "candidate_stays": ordered_cards or existing_candidates,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
            else:
                titles = ", ".join(c.get("title", "") for c in pending_prop_candidates[:4])
                reply = f"Could you clarify which property you meant ({titles}), or repeat the property name?"
                return {
                    "phase": "discover",
                    **_sync_context_fields(existing_intake),
                    "pending_property_candidates": pending_prop_candidates,
                    "last_question_type": "property_clarify",
                    "show_stay_cards": False,
                    "candidate_stays": existing_candidates,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
    else:
        prop_res = resolve_property_mention(user_text, catalog_index)
        if prop_res["status"] == "exact" and prop_res["match"] is not None:
            matched_prop = prop_res["match"]
        elif prop_res["status"] in ("confirm", "ambiguous"):
            cand_list = prop_res["candidates"]
            cand_ids = [c["id"] for c in cand_list]
            async with AsyncSessionLocal() as db:
                c_rows = (
                    await db.execute(select(Stay).where(Stay.id.in_(cand_ids)))
                ).scalars().all()
            by_id = {str(s.id): _serialize_stay(s, display_currency=disp_cur) for s in c_rows}
            ordered_cards = [by_id[cid] for cid in cand_ids if cid in by_id]
            if prop_res["status"] == "confirm" and ordered_cards:
                c0 = ordered_cards[0]
                reply = f"Did you mean {c0['title']} in {c0['location']}?"
            else:
                titles = ", ".join(c["title"] for c in ordered_cards[:4])
                reply = f"I found a few properties that could match: {titles}. Which one did you mean?"
            return {
                "phase": "discover",
                **_sync_context_fields(_merge_trip_intake(existing_intake, extracted)),
                "pending_property_candidates": cand_list,
                "last_question_type": "property_clarify",
                "show_stay_cards": bool(ordered_cards),
                "candidate_stays": ordered_cards or existing_candidates,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
        elif (
            prop_res["status"] == "none"
            and prop_res["looks_like_property_request"]
            and not extracted.get("destination")
            and not extracted.get("country")
            and not extracted.get("category")
        ):
            reply = "I couldn't find a matching property name in our catalog. Could you repeat or clarify the property name or destination?"
            return {
                "phase": "discover",
                **_sync_context_fields(_merge_trip_intake(existing_intake, extracted)),
                "pending_property_candidates": None,
                "last_question_type": "property_clarify",
                "show_stay_cards": False,
                "candidate_stays": existing_candidates,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
    if matched_prop:
        loc_parts = [p.strip() for p in matched_prop.get("location", "").split(",") if p.strip()]
        if extracted.get("country") is None and loc_parts:
            extracted["country"] = loc_parts[-1]
        if extracted.get("destination") is None and len(loc_parts) >= 2:
            extracted["destination"] = loc_parts[-2]
        extracted["property_id"] = matched_prop["id"]

    if extracted.get("date_error"):
        reply = str(extracted["date_error"])
        return {
            "phase": "discover",
            **_sync_context_fields(existing_intake),
            "last_question_type": "dates",
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    if extracted.get("budget_ambiguous_amount") is not None:
        amt = int(extracted["budget_ambiguous_amount"])
        amb_cur = bool(extracted.get("budget_ambiguous_currency"))
        cur = extracted.get("currency")
        merged_ambig = _merge_trip_intake(existing_intake, extracted)
        merged_ambig["pending_budget_amount"] = amt
        merged_ambig["pending_budget_currency"] = cur
        reply = format_budget_clarification_question(
            amt, cur, ambiguous_currency=amb_cur
        )
        return {
            "phase": "discover",
            **_sync_context_fields(merged_ambig),
            "last_question_type": "budget",
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    # Invoke Gemini structured extraction only when message is substantive and deterministic parser missed fields
    wants_another_option = any(
        kw in lower for kw in ("another option", "other option", "different option", "different stay")
    )
    needs_llm_extract = (
        len(user_text) > 10
        and not wants_another_option
        and (
            (extracted.get("country") is None and existing_intake.get("country") is None)
            or (extracted.get("check_in") is None and existing_intake.get("check_in") is None)
            or (extracted.get("guests") is None and existing_intake.get("guests") is None)
            or (
                extracted.get("max_price_per_night") is None
                and extracted.get("total_budget") is None
                and existing_intake.get("max_price_per_night") is None
                and existing_intake.get("total_budget") is None
            )
        )
    )
    if needs_llm_extract:
        today_iso = _today_in_tz().isoformat()
        intent_raw = await _call_gemini_text(
            f"Today's date is {today_iso}. Resolve yearless dates to upcoming dates >= {today_iso}.\n"
            "Extract travel requirements from the message as JSON with keys: "
            "destination (string|null), country (string|null), category (Beach|Alpine|City|null), "
            "check_in (YYYY-MM-DD|null), check_out (YYYY-MM-DD|null), duration_days (int|null), "
            "guests (int|null), max_price_per_night (int|null), total_budget (int|null), currency (string|null). "
            "Distinguish total trip budget from per-night budget. Do not invent values not implied by the user.\n"
            f"User message: {user_text}",
            response_mime_type="application/json",
        )
        if intent_raw:
            parsed = _extract_json_object(intent_raw)
            if parsed:
                for str_key in ("destination", "country", "currency"):
                    val = parsed.get(str_key)
                    if isinstance(val, str) and val.strip() and extracted.get(str_key) is None:
                        extracted[str_key] = val.strip()
                cat_val = parsed.get("category")
                if isinstance(cat_val, str) and cat_val.strip().capitalize() in ("Beach", "Alpine", "City"):
                    if extracted.get("category") is None:
                        extracted["category"] = cat_val.strip().capitalize()
                has_budget_tokens = bool(
                    re.search(
                        r"[$₹£€]|\b(?:inr|rs\.?|usd|eur|gbp|budget|lakh|lakhs|per\s+night|nightly|total|spend|price|cost)\b",
                        user_text,
                        re.IGNORECASE,
                    )
                )
                for int_key in ("duration_days", "guests", "max_price_per_night", "total_budget"):
                    if int_key in ("max_price_per_night", "total_budget") and not has_budget_tokens:
                        continue
                    val = parsed.get(int_key)
                    if isinstance(val, (int, float)) and val > 0 and extracted.get(int_key) is None:
                        extracted[int_key] = int(val)
                if (
                    parsed.get("check_in")
                    and parsed.get("check_out")
                    and extracted.get("check_in") is None
                ):
                    try:
                        ci = date.fromisoformat(str(parsed["check_in"]))
                        co = date.fromisoformat(str(parsed["check_out"]))
                        if ci >= _today_in_tz() and co > ci:
                            extracted["check_in"] = ci.isoformat()
                            extracted["check_out"] = co.isoformat()
                            if extracted.get("duration_days") is None:
                                extracted["duration_days"] = (co - ci).days
                    except ValueError:
                        pass

    trip_intake = _merge_trip_intake(existing_intake, extracted)

    # Detect destination/country changes and invalidate incompatible selected stay / draft / itinerary
    prev_dest = (existing_intake.get("destination") or "").strip().lower()
    prev_country = (existing_intake.get("country") or "").strip().lower()
    new_dest_l = (trip_intake.get("destination") or "").strip().lower()
    new_country_l = (trip_intake.get("country") or "").strip().lower()
    dest_changed = bool(
        (new_dest_l and prev_dest and new_dest_l != prev_dest)
        or (new_country_l and prev_country and new_country_l != prev_country)
    )

    next_selected = state.get("selected_stay")
    next_draft = dict(state.get("booking_draft")) if state.get("booking_draft") else None
    next_itinerary = state.get("itinerary")

    if dest_changed and not matched_prop:
        next_selected = None
        next_draft = None
        next_itinerary = None
        existing_candidates = []
    else:
        if next_draft is not None:
            draft_changed = (
                (trip_intake.get("check_in") and trip_intake.get("check_in") != next_draft.get("check_in"))
                or (trip_intake.get("check_out") and trip_intake.get("check_out") != next_draft.get("check_out"))
                or (trip_intake.get("guests") and int(trip_intake["guests"]) != int(next_draft.get("guests") or 0))
            )
            if draft_changed:
                if next_draft.get("confirmed"):
                    # Never mutate an existing confirmed booking; clear draft so next inspect creates a fresh one
                    next_draft = None
                else:
                    next_draft.update(
                        {
                            "check_in": trip_intake.get("check_in") or next_draft.get("check_in"),
                            "check_out": trip_intake.get("check_out") or next_draft.get("check_out"),
                            "guests": int(trip_intake.get("guests") or next_draft.get("guests") or 2),
                            "available": None,
                            "room_selections": [],
                            "available_combinations": [],
                            "total_price": None,
                            "service_fee": 0,
                            "nights": None,
                        }
                    )
        next_itinerary = _mark_itinerary_stale_if_incompatible(
            next_itinerary,
            stay_id=str(next_selected["id"]) if isinstance(next_selected, dict) and next_selected.get("id") else None,
            check_in=trip_intake.get("check_in"),
            check_out=trip_intake.get("check_out"),
            guests=trip_intake.get("guests"),
        )

    # If user has not provided any destination, country, category, dates, or budget yet, ask one intake question
    if (
        not trip_intake.get("destination")
        and not trip_intake.get("country")
        and not trip_intake.get("category")
        and not trip_intake.get("check_in")
        and trip_intake.get("max_price_per_night") is None
        and trip_intake.get("total_budget") is None
    ):
        reply, q_type = _pick_next_intake_question_with_type(trip_intake)
        out: dict[str, Any] = {
            "phase": "discover",
            **_sync_context_fields(trip_intake),
            "last_question_type": q_type,
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply or "Where would you like to travel?",
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply or "Where would you like to travel?", "timestamp": _now_iso()},
            ],
        }
        if conflict_resolved_updates:
            out["pending_conflict"] = None
        return out

    search_terms = " ".join(
        str(v)
        for v in (
            user_text,
            trip_intake.get("destination"),
            trip_intake.get("country"),
            trip_intake.get("category"),
        )
        if v
    )
    query_vec, mode = await embed_text_with_mode(search_terms or "curated travel stay")
    tokens = re.findall(r"[a-z0-9-]+", search_terms.lower())
    keywords = [t for t in dict.fromkeys(tokens) if len(t) >= 3 and t not in STOPWORDS][:8]

    eff_budget_amt, eff_budget_cur, eff_budget_scope, eff_pp_period = (
        compute_effective_budget_for_guests(trip_intake)
    )
    eff_nights = max(1, int(trip_intake.get("duration_days") or 3))
    negotiation_requested = detect_negotiation_intent(user_text)

    # Handle shorter-stay / max-affordable-nights calculation in discover_node
    if detect_shorter_stay_intent(user_text) and eff_budget_amt is not None and eff_budget_scope is not None:
        ref_stay_dict = next_selected or (existing_candidates[0] if existing_candidates else None)
        if ref_stay_dict is None and (trip_intake.get("destination") or trip_intake.get("country")):
            async with AsyncSessionLocal() as db_s:
                s_filters = []
                if trip_intake.get("country"):
                    s_filters.append(Stay.location.ilike(f"%{str(trip_intake['country']).strip()}%"))
                if trip_intake.get("destination"):
                    s_filters.append(Stay.location.ilike(f"%{str(trip_intake['destination']).strip()}%"))
                s_row = (
                    await db_s.execute(select(Stay).where(and_(*s_filters)).order_by(Stay.price_per_night.asc()).limit(1))
                ).scalar_one_or_none()
                if s_row is not None:
                    ref_stay_dict = _serialize_stay(s_row, display_currency=disp_cur)
        if ref_stay_dict is not None:
            s_cur = normalize_currency(ref_stay_dict.get("currency") or "USD")
            s_src = normalize_price_source(ref_stay_dict.get("price_source") or "demo")
            s_guests = max(1, int(trip_intake.get("guests") or 1))
            max_calc = calculate_max_affordable_nights(
                nightly_rate=int(ref_stay_dict["price_per_night"]),
                max_nights=eff_nights,
                min_nights=1,
                guests=s_guests,
                stay_currency=s_cur,
                stay_price_source=s_src,
                cleaning_fee_override=None,
                stay_cleaning_fee_source=ref_stay_dict.get("cleaning_fee_source"),
                budget_amount=eff_budget_amt,
                budget_currency=eff_budget_cur,
                budget_scope=eff_budget_scope,
                per_person_period=eff_pp_period,
                display_currency=disp_cur,
            )
            trip_intake["pending_budget_options"] = False
            b_disp_str = format_currency_amount(
                max_calc["min_night_eval"]["effective_budget_in_display_cur"], disp_cur
            )
            if max_calc["max_nights_overall"] >= 1 and max_calc["overall_eval"]:
                n_ok = max_calc["max_nights_overall"]
                ev_ok = max_calc["overall_eval"]
                ac_disp = format_currency_amount(ev_ok["accommodation_price_info"]["display_amount"], disp_cur)
                ac_nat = format_currency_amount(ev_ok["accommodation_total"], s_cur)
                loc_disp = format_currency_amount(ev_ok["local_spend_price_info"]["display_amount"], disp_cur)
                tot_disp = format_currency_amount(ev_ok["overall_trip_price_info"]["display_amount"], disp_cur)
                reply = (
                    f"Within your {b_disp_str} {disp_cur} budget, the maximum stay at {ref_stay_dict['title']} is "
                    f"{n_ok} night{'s' if n_ok != 1 else ''}: accommodation is Est. {ac_disp} {disp_cur} "
                    f"({ac_nat} {s_cur} incl. cleaning & service fees), plus ~{loc_disp} {disp_cur} indicative local spending "
                    f"(Est. {tot_disp} {disp_cur} total). Would you like to update your dates to {n_ok} night{'s' if n_ok != 1 else ''}?"
                )
            elif max_calc["max_nights_accomm_only"] >= 1 and max_calc["accomm_only_eval"]:
                n_ac = max_calc["max_nights_accomm_only"]
                ev_ac = max_calc["accomm_only_eval"]
                ac_disp = format_currency_amount(ev_ac["accommodation_price_info"]["display_amount"], disp_cur)
                ac_nat = format_currency_amount(ev_ac["accommodation_total"], s_cur)
                loc_disp = format_currency_amount(ev_ac["local_spend_price_info"]["display_amount"], disp_cur)
                reply = (
                    f"With your {b_disp_str} {disp_cur} total trip budget (assuming ~{loc_disp} {disp_cur} indicative local spending), "
                    f"an all-in stay at {ref_stay_dict['title']} exceeds the total budget. However, accommodation-only fits for "
                    f"{n_ac} night{'s' if n_ac != 1 else ''} at Est. {ac_disp} {disp_cur} ({ac_nat} {s_cur} incl. cleaning & service fees) "
                    "if local spending is kept minimal. Would you like to proceed or explore a cheaper stay?"
                )
            else:
                ev_min = max_calc["min_night_eval"]
                ac_disp = format_currency_amount(ev_min["accommodation_price_info"]["display_amount"], disp_cur)
                ac_nat = format_currency_amount(ev_min["accommodation_total"], s_cur)
                reply = (
                    f"Even a 1-night stay at {ref_stay_dict['title']} is Est. {ac_disp} {disp_cur} "
                    f"({ac_nat} {s_cur} incl. cleaning & service fees), which exceeds your {b_disp_str} {disp_cur} budget. "
                    "Would you like me to find a cheaper alternative or adjust your budget?"
                )
            return {
                "phase": "discover",
                **_sync_context_fields(trip_intake),
                "selected_stay": next_selected,
                "last_question_type": "budget",
                "show_stay_cards": False,
                "candidate_stays": existing_candidates,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

    excluded_ids: list[str] = []
    if wants_another_option and existing_candidates:
        excluded_ids = [str(s["id"]) for s in existing_candidates if s.get("id")]

    async with AsyncSessionLocal() as db:
        base_filters = []
        if trip_intake.get("country"):
            base_filters.append(Stay.location.ilike(f"%{str(trip_intake['country']).strip()}%"))
        if trip_intake.get("destination"):
            base_filters.append(Stay.location.ilike(f"%{str(trip_intake['destination']).strip()}%"))
        if trip_intake.get("category"):
            base_filters.append(Stay.category.ilike(str(trip_intake["category"])))
        if excluded_ids:
            base_filters.append(Stay.id.notin_(excluded_ids))

        ci_date: date | None = None
        co_date: date | None = None
        if trip_intake.get("check_in") and trip_intake.get("check_out"):
            ci_cand = date.fromisoformat(str(trip_intake["check_in"]))
            co_cand = date.fromisoformat(str(trip_intake["check_out"]))
            if co_cand > ci_cand:
                ci_date, co_date = ci_cand, co_cand

        vector_filters = [
            Stay.embedding.is_not(None),
            Stay.embedding_provider == mode,
            *base_filters,
        ]

        cosine_sim = literal(1.0) - Stay.embedding.cosine_distance(query_vec)
        lexical_terms = [
            case(
                (
                    or_(
                        Stay.title.ilike(f"%{kw}%"),
                        Stay.location.ilike(f"%{kw}%"),
                        Stay.badge.ilike(f"%{kw}%"),
                    ),
                    literal(0.12),
                ),
                (
                    or_(
                        Stay.summary.ilike(f"%{kw}%"),
                        cast(Stay.vibe_tags, Text).ilike(f"%{kw}%"),
                        cast(Stay.amenities, Text).ilike(f"%{kw}%"),
                    ),
                    literal(0.06),
                ),
                else_=literal(0.0),
            )
            for kw in keywords
        ]
        lexical_boost = (
            sum(lexical_terms, start=literal(0.0, type_=Float))
            if lexical_terms
            else literal(0.0, type_=Float)
        )
        hybrid_score = (cosine_sim + lexical_boost).label("hybrid_score")

        stmt = (
            select(Stay, hybrid_score)
            .where(and_(*vector_filters))
            .order_by(hybrid_score.desc(), Stay.rating.desc(), Stay.id.asc())
            .limit(14)
        )
        res = await db.execute(stmt)
        rows = res.all()

        # Fallback only within the same hard SQL filters if vector rows are absent for active provider
        if not rows:
            fb_stmt = (
                select(Stay, lexical_boost.label("hybrid_score"))
                .where(and_(*base_filters) if base_filters else literal(True))
                .order_by(lexical_boost.desc(), Stay.rating.desc(), Stay.id.asc())
                .limit(14)
            )
            res = await db.execute(fb_stmt)
            rows = res.all()

        if matched_prop:
            # Put explicitly named property first regardless of vector ranking
            rows_sorted = sorted(
                rows,
                key=lambda pair: (0 if str(pair[0].id) == matched_prop["id"] else 1),
            )
            if not any(str(pair[0].id) == matched_prop["id"] for pair in rows_sorted):
                prop_row = (
                    await db.execute(select(Stay).where(Stay.id == matched_prop["id"]))
                ).scalar_one_or_none()
                if prop_row is not None:
                    rows_sorted.insert(0, (prop_row, 1.0))
            rows = rows_sorted

        req_guests_for_search = int(trip_intake["guests"]) if trip_intake.get("guests") is not None else 1
        candidate_stays = []
        for stay, _score in rows:
            stay_cur = normalize_currency(getattr(stay, "currency", "USD"))
            stay_src = normalize_price_source(getattr(stay, "price_source", "demo"))
            clean_ovr = getattr(stay, "cleaning_fee_override", None)
            clean_src = getattr(stay, "cleaning_fee_source", None)

            stay_nightly_cap: int | None = None
            if eff_budget_amt is not None and eff_budget_scope is not None:
                stay_nightly_cap = compute_max_nightly_in_stay_currency(
                    budget_amount=eff_budget_amt,
                    budget_currency=eff_budget_cur,
                    budget_scope=eff_budget_scope,
                    per_person_period=eff_pp_period,
                    nights=eff_nights,
                    stay_currency=stay_cur,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                )

            if int(stay.price_per_night or 0) <= 0 or int(stay.max_guests or 0) < 1:
                continue
            room_avail = await get_stay_room_availability(db, stay.id, ci_date, co_date)
            if not room_avail:
                continue
            combos = find_room_combinations(
                room_avail,
                guests=req_guests_for_search,
                max_nightly_budget=stay_nightly_cap,
                limit=3,
            )
            if not combos:
                continue
            serialized = _serialize_stay(stay, display_currency=disp_cur)
            serialized["room_combinations"] = combos
            serialized["recommended_combination"] = combos[0]
            if eff_budget_amt is not None and eff_budget_scope is not None:
                serialized["budget_evaluation"] = evaluate_stay_budget(
                    nightly_rate=int(combos[0]["total_nightly_rate"]),
                    nights=eff_nights,
                    guests=req_guests_for_search,
                    stay_currency=stay_cur,
                    stay_price_source=stay_src,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                    budget_amount=eff_budget_amt,
                    budget_currency=eff_budget_cur,
                    budget_scope=eff_budget_scope,
                    per_person_period=eff_pp_period,
                    display_currency=disp_cur,
                )
            candidate_stays.append(serialized)
            if len(candidate_stays) >= 4:
                break
    next_q, next_q_type = _pick_next_intake_question_with_type(trip_intake)
    requested_place = trip_intake.get("destination") or trip_intake.get("country")

    explicit_show_stays = any(
        kw in lower
        for kw in ("show me suitable", "show stays", "show options", "recommend", "find ", "search ", "what stays")
    )
    prev_ids = [s.get("id") for s in existing_candidates]
    new_ids = [s.get("id") for s in candidate_stays]
    stays_changed = new_ids != prev_ids
    show_stay_cards = bool(candidate_stays and (not existing_candidates or explicit_show_stays or stays_changed))

    if wants_another_option and not candidate_stays:
        place_label = requested_place or "those criteria"
        reply = (
            f"There are no other matching stays in {place_label}"
            + (f" ({trip_intake['category']})" if trip_intake.get("category") else "")
            + " in our current 14-stay catalog. Would you like to explore another destination like Manali or Bali?"
        )
        out2: dict[str, Any] = {
            "phase": "discover",
            **_sync_context_fields(trip_intake),
            "last_question_type": "destination",
            "show_stay_cards": False,
            "candidate_stays": existing_candidates,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }
        if conflict_resolved_updates:
            out2["pending_conflict"] = None
        return out2

    if candidate_stays:
        # Build concise acknowledgement of newly provided fields
        acks: list[str] = []
        if extracted.get("destination") and existing_candidates:
            acks.append(f"Got it — focusing on {extracted['destination']}.")
        if extracted.get("check_in") and extracted.get("check_out"):
            acks.append(f"Noted {extracted['check_in']} to {extracted['check_out']} ({trip_intake.get('duration_days')} nights).")
        if extracted.get("guests"):
            acks.append(f"Got it — {extracted['guests']} guest{'s' if extracted['guests'] != 1 else ''}.")
        if extracted.get("budget_amount") is not None or extracted.get("resolved_pending_budget"):
            b_amt = eff_budget_amt or int(extracted.get("budget_amount") or 0)
            b_cur = normalize_currency(trip_intake.get("currency") or eff_budget_cur)
            b_disp, _ = convert_amount(b_amt, b_cur, disp_cur)
            scope_label = {
                "per_night": "per-night accommodation budget",
                "accommodation_total": "accommodation-only total budget",
                "total_trip": "total trip budget",
                "group_total": f"group total budget ({req_guests_for_search} guests)",
                "per_person": (
                    f"per-person nightly budget ({format_currency_amount(int(trip_intake.get('per_person_budget') or 0), b_cur)}/person/night)"
                    if trip_intake.get("per_person_period") == "per_night"
                    else f"per-person trip budget ({format_currency_amount(int(trip_intake.get('per_person_budget') or 0), b_cur)}/person)"
                ),
            }.get(eff_budget_scope or "total_trip", "budget")
            inferred_note = " (assuming INR)" if extracted.get("budget_inferred_currency") else ""
            disp_note = (
                f" (~{format_currency_amount(b_disp, disp_cur)} {disp_cur})"
                if b_cur != disp_cur
                else ""
            )
            acks.append(
                f"Noted a {format_currency_amount(b_amt, b_cur)} {b_cur}{disp_note} {scope_label}{inferred_note}."
            )
        elif extracted.get("total_budget"):
            cur = normalize_currency(trip_intake.get("currency") or "USD")
            inferred_note = " (assuming INR)" if extracted.get("budget_inferred_currency") else ""
            acks.append(f"Noted a {format_currency_amount(int(extracted['total_budget']), cur)} {cur} total trip budget{inferred_note}.")
        elif extracted.get("max_price_per_night"):
            cur = normalize_currency(trip_intake.get("currency") or "USD")
            acks.append(f"Noted a {format_currency_amount(int(extracted['max_price_per_night']), cur)} {cur}/night accommodation budget.")

        if not show_stay_cards and acks:
            # Concise follow-up response without repeating full stay card/description
            ack_text = " ".join(acks)
            if next_q:
                reply = f"{ack_text} {next_q}"
            else:
                top = candidate_stays[0]
                nights = eff_nights
                top_cur = normalize_currency(top.get("currency") or "USD")
                top_src = normalize_price_source(top.get("price_source") or "demo")
                top_combo = top.get("recommended_combination")
                top_nightly = int(top_combo["total_nightly_rate"]) if top_combo else int(top["price_per_night"])
                budget_note = ""
                if eff_budget_amt is not None and eff_budget_scope is not None:
                    ev = evaluate_stay_budget(
                        nightly_rate=top_nightly,
                        nights=nights,
                        guests=req_guests_for_search,
                        stay_currency=top_cur,
                        stay_price_source=top_src,
                        cleaning_fee_override=None,
                        stay_cleaning_fee_source=top.get("cleaning_fee_source"),
                        budget_amount=eff_budget_amt,
                        budget_currency=eff_budget_cur,
                        budget_scope=eff_budget_scope,
                        per_person_period=eff_pp_period,
                        display_currency=disp_cur,
                    )
                    accomm_disp_str = format_currency_amount(ev["accommodation_price_info"]["display_amount"], disp_cur)
                    accomm_nat_str = format_currency_amount(ev["accommodation_total"], top_cur)
                    local_disp_str = format_currency_amount(ev["local_spend_price_info"]["display_amount"], disp_cur)
                    overall_disp_str = format_currency_amount(ev["overall_trip_price_info"]["display_amount"], disp_cur)
                    clean_nat_str = format_currency_amount(ev["cleaning_fee"], top_cur)
                    svc_nat_str = format_currency_amount(ev["service_fee"], top_cur)

                    cost_summary = (
                        f" {top['title']} accommodation is Est. {accomm_disp_str} {disp_cur} "
                        f"({accomm_nat_str} {top_cur} for {nights} nights, incl. {clean_nat_str} {top_cur} cleaning & {svc_nat_str} {top_cur} service fee)"
                    )
                    if eff_budget_scope in ("total_trip", "group_total", "per_person"):
                        cost_summary += (
                            f", plus ~{local_disp_str} {disp_cur} indicative local spending "
                            f"(overall trip estimate: ~{overall_disp_str} {disp_cur})"
                        )
                    if ev["fits_budget"]:
                        budget_note = f"{cost_summary}, which fits within your budget."
                    elif ev["fits_accommodation_only"]:
                        budget_note = (
                            f"{cost_summary}. Accommodation fits on its own, though adding local spending exceeds your overall trip budget."
                        )
                    else:
                        diff_disp_str = format_currency_amount(abs(ev["difference_in_display_cur"]), disp_cur)
                        budget_note = (
                            f"{cost_summary}, which is {diff_disp_str} {disp_cur} above your budget. "
                            "Catalog prices are fixed, so we could shorten the stay or check a cheaper alternative."
                        )
                reply = f"{ack_text}{budget_note} Would you like me to check live availability for {top['title']}?"
                next_q_type = "inspect"
        else:
            trimmed_msgs, compact_stays = trim_conversation_context(
                state.get("messages") or [],
                candidate_stays,
                system_chars=len(GROUNDED_SYSTEM_PROMPT),
            )
            limited_note = (
                f"There is only {len(candidate_stays)} matching property in {requested_place} in our 14-stay catalog. "
                if requested_place and len(candidate_stays) == 1
                else ""
            )
            follow_up_instruction = (
                f"End with this exact question: '{next_q}'"
                if next_q
                else "Ask if they would like to check live availability or inspect a stay."
            )
            llm_reply = await _call_gemini_text(
                f"Conversation history: {json.dumps(trimmed_msgs)}\n"
                f"Trip requirements: {json.dumps(trip_intake)}\n"
                f"User query: {user_text}\n"
                f"Matched stays from DB: {json.dumps(compact_stays)}\n"
                f"{limited_note}"
                "Respond in 1-3 short, calm sentences (no marketing clichés like 'wonderful choice'). "
                "Mention ONLY stays from Matched stays from DB, and "
                f"{follow_up_instruction}"
            )
            if llm_reply:
                reply = llm_reply
            else:
                names = ", ".join(
                    f"{s['title']} in {s['location']} ({format_currency_amount(int(s['price_per_night']), normalize_currency(s.get('currency') or 'USD'))}/night)"
                    for s in candidate_stays[:3]
                )
                if requested_place and len(candidate_stays) == 1:
                    reply = (
                        f"We have 1 matching stay in {requested_place}: {names}. "
                        + (next_q or "Would you like me to check its availability?")
                    )
                else:
                    reply = (
                        f"I found {len(candidate_stays)} matching stays: {names}. "
                        + (next_q or "Which stay would you like to inspect?")
                    )
    else:
        place_label = requested_place or "your criteria"
        req_guests = trip_intake.get("guests")
        capacity_or_budget_reply: str | None = None

        async with AsyncSessionLocal() as db:
            # 1. Group capacity intelligence when guests constraint caused 0 matches
            if req_guests is not None:
                place_filters = []
                if trip_intake.get("country"):
                    place_filters.append(Stay.location.ilike(f"%{str(trip_intake['country']).strip()}%"))
                if trip_intake.get("destination"):
                    place_filters.append(Stay.location.ilike(f"%{str(trip_intake['destination']).strip()}%"))
                if trip_intake.get("category"):
                    place_filters.append(Stay.category.ilike(str(trip_intake["category"])))
                if trip_intake.get("check_in") and trip_intake.get("check_out"):
                    ci = date.fromisoformat(str(trip_intake["check_in"]))
                    co = date.fromisoformat(str(trip_intake["check_out"]))
                    if co > ci:
                        place_overlapping = exists(
                            select(Booking.id).where(
                                Booking.stay_id == Stay.id,
                                Booking.status != "cancelled",
                                Booking.check_in < co,
                                Booking.check_out > ci,
                            )
                        )
                        place_filters.append(~place_overlapping)

                place_rows = (
                    await db.execute(
                        select(Stay).where(and_(*place_filters) if place_filters else literal(True)).order_by(Stay.max_guests.desc())
                    )
                ).scalars().all()

                # Also check if a single larger stay exists anywhere in the catalog
                larger_global = (
                    await db.execute(
                        select(Stay).where(Stay.max_guests >= int(req_guests)).order_by(Stay.price_per_night.asc()).limit(2)
                    )
                ).scalars().all()

                if place_rows:
                    max_single = max(s.max_guests for s in place_rows)
                    combined_cap = sum(s.max_guests for s in place_rows)
                    if max_single < int(req_guests):
                        if len(place_rows) >= 2 and combined_cap >= int(req_guests):
                            names = ", ".join(f"{s.title} (max {s.max_guests})" for s in place_rows[:3])
                            capacity_or_budget_reply = (
                                f"No single property in {place_label} accommodates {req_guests} guests (largest fits {max_single}). "
                                f"However, combining {names} provides up to {combined_cap} guests total. "
                                "Would you be open to splitting your group across multiple properties?"
                            )
                        else:
                            alt_note = ""
                            if larger_global:
                                alt_names = ", ".join(f"{s.title} in {s.location} (max {s.max_guests})" for s in larger_global)
                                alt_note = f" Elsewhere in our catalog, {alt_names} can host {req_guests} guests."
                            capacity_or_budget_reply = (
                                f"Our matching property in {place_label} ({place_rows[0].title}) accommodates up to {max_single} guests, "
                                f"so it cannot host {req_guests} guests.{alt_note} "
                                "Would you like to reduce the group size or explore another destination?"
                            )
                elif larger_global:
                    alt_names = ", ".join(f"{s.title} in {s.location} (max {s.max_guests})" for s in larger_global)
                    capacity_or_budget_reply = (
                        f"No property in {place_label} matches {req_guests} guests. "
                        f"In other destinations, {alt_names} can accommodate {req_guests} guests. Would you like to check one of those?"
                    )

            # 2. Budget shortfall intelligence when price cap caused 0 matches
            if capacity_or_budget_reply is None and eff_budget_amt is not None and eff_budget_scope is not None:
                no_price_filters = []
                if trip_intake.get("country"):
                    no_price_filters.append(Stay.location.ilike(f"%{str(trip_intake['country']).strip()}%"))
                if trip_intake.get("destination"):
                    no_price_filters.append(Stay.location.ilike(f"%{str(trip_intake['destination']).strip()}%"))
                if trip_intake.get("category"):
                    no_price_filters.append(Stay.category.ilike(str(trip_intake["category"])))
                if req_guests is not None:
                    no_price_filters.append(Stay.max_guests >= int(req_guests))
                cheapest = (
                    await db.execute(
                        select(Stay).where(and_(*no_price_filters) if no_price_filters else literal(True)).order_by(Stay.price_per_night.asc()).limit(1)
                    )
                ).scalar_one_or_none()
                if cheapest:
                    nights = eff_nights
                    ch_cur = normalize_currency(getattr(cheapest, "currency", "USD"))
                    ch_src = normalize_price_source(getattr(cheapest, "price_source", "demo"))
                    ev = evaluate_stay_budget(
                        nightly_rate=cheapest.price_per_night,
                        nights=nights,
                        guests=req_guests_for_search,
                        stay_currency=ch_cur,
                        stay_price_source=ch_src,
                        cleaning_fee_override=getattr(cheapest, "cleaning_fee_override", None),
                        stay_cleaning_fee_source=getattr(cheapest, "cleaning_fee_source", None),
                        budget_amount=eff_budget_amt,
                        budget_currency=eff_budget_cur,
                        budget_scope=eff_budget_scope,
                        per_person_period=eff_pp_period,
                        display_currency=disp_cur,
                    )
                    accomm_disp_str = format_currency_amount(ev["accommodation_price_info"]["display_amount"], disp_cur)
                    accomm_nat_str = format_currency_amount(ev["accommodation_total"], ch_cur)
                    nightly_nat_str = format_currency_amount(cheapest.price_per_night, ch_cur)
                    budget_disp_str = format_currency_amount(ev["effective_budget_in_display_cur"], disp_cur)
                    fixed_note = (
                        " Catalog prices are fixed and cannot be discounted."
                        if negotiation_requested
                        else ""
                    )
                    trip_intake["pending_budget_options"] = True
                    capacity_or_budget_reply = (
                        f"No stay in {place_label} fits your {budget_disp_str} {disp_cur} budget.{fixed_note} "
                        f"The closest match is {cheapest.title} at {nightly_nat_str} {ch_cur}/night "
                        f"(Est. {accomm_disp_str} {disp_cur} / {accomm_nat_str} {ch_cur} for {nights} nights including cleaning & service fees), "
                        "Would you like to try a shorter stay, another destination, or adjust your budget?"
                    )

        cap_str_fallback = ""
        if eff_budget_amt is not None:
            b_disp_fb, _ = convert_amount(eff_budget_amt, eff_budget_cur, disp_cur)
            cap_str_fallback = f"{format_currency_amount(b_disp_fb, disp_cur)} {disp_cur}"

        reply = capacity_or_budget_reply or (
            f"Our curated catalog does not have a property matching {place_label}"
            + (f" ({trip_intake['category']})" if trip_intake.get("category") else "")
            + (f" for {req_guests} guests" if req_guests else "")
            + (f" within {cap_str_fallback}" if cap_str_fallback else "")
            + ". Would you like to adjust your destination, dates, or budget?"
        )
        next_q_type = "budget" if (capacity_or_budget_reply and eff_budget_amt is not None) else "destination"

    if matched_prop and candidate_stays:
        for cs in candidate_stays:
            if str(cs.get("id")) == matched_prop["id"]:
                next_selected = cs
                break

    return {
        "phase": "discover",
        **_sync_context_fields(trip_intake),
        "pending_conflict": None,
        "pending_property_candidates": None,
        "last_question_type": next_q_type,
        "show_stay_cards": show_stay_cards,
        "candidate_stays": candidate_stays,
        "selected_stay": next_selected,
        "booking_draft": next_draft,
        "itinerary": next_itinerary,
        "assistant_reply": reply,
        "messages": [
            {"role": "user", "content": user_text, "timestamp": _now_iso()},
            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
        ],
    }


async def inspect_node(state: dict[str, Any]) -> dict[str, Any]:
    """Phase 2: Deterministic availability + pricing check; selective Gemini Q&A."""
    user_text = (state.get("user_input") or "").strip()
    action = (state.get("action") or "").strip().lower()
    action_payload = state.get("action_payload") or {}
    booking_params = action_payload.get("booking_params") or {}

    stay_slug = action_payload.get("stay_slug")
    candidates = state.get("candidate_stays") or []
    selected = state.get("selected_stay")
    disp_cur = normalize_currency(state.get("display_currency") or DEFAULT_DISPLAY_CURRENCY)

    async with AsyncSessionLocal() as db:
        stay_obj: Stay | None = None

        if stay_slug:
            res = await db.execute(
                select(Stay).where(or_(Stay.slug == stay_slug, Stay.id == stay_slug))
            )
            stay_obj = res.scalar_one_or_none()
        else:
            catalog_index = await get_catalog_index()
            matched_prop = None
            pending_prop_cands = state.get("pending_property_candidates") or []
            if state.get("last_question_type") == "property_clarify" and pending_prop_cands:
                clar_status, clar_match = resolve_property_clarification_reply(
                    user_text, pending_prop_cands
                )
                if clar_status == "resolved" and clar_match is not None:
                    matched_prop = clar_match
                elif clar_status == "rejected":
                    reply = "Got it — which property would you like me to check instead?"
                    return {
                        "phase": "inspect",
                        "pending_property_candidates": None,
                        "last_question_type": None,
                        "show_stay_cards": False,
                        "assistant_reply": reply,
                        "messages": [
                            {"role": "user", "content": user_text, "timestamp": _now_iso()},
                            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                        ],
                    }

            if matched_prop is None:
                prop_res = resolve_property_mention(user_text, catalog_index)
                if prop_res["status"] == "exact" and prop_res["match"] is not None:
                    matched_prop = prop_res["match"]
                elif prop_res["status"] in ("confirm", "ambiguous"):
                    cand_list = prop_res["candidates"]
                    cand_ids = [c["id"] for c in cand_list]
                    c_rows = (
                        await db.execute(select(Stay).where(Stay.id.in_(cand_ids)))
                    ).scalars().all()
                    by_id = {str(s.id): _serialize_stay(s, display_currency=disp_cur) for s in c_rows}
                    ordered_cards = [by_id[cid] for cid in cand_ids if cid in by_id]
                    if prop_res["status"] == "confirm" and ordered_cards:
                        c0 = ordered_cards[0]
                        reply = f"Did you mean {c0['title']} in {c0['location']}?"
                    else:
                        titles = ", ".join(c["title"] for c in ordered_cards[:4])
                        reply = f"I found a few properties that could match: {titles}. Which one did you mean?"
                    return {
                        "phase": "inspect",
                        "pending_property_candidates": cand_list,
                        "last_question_type": "property_clarify",
                        "show_stay_cards": bool(ordered_cards),
                        "candidate_stays": ordered_cards or candidates,
                        "assistant_reply": reply,
                        "messages": [
                            {"role": "user", "content": user_text, "timestamp": _now_iso()},
                            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                        ],
                    }
                elif prop_res["status"] == "none" and prop_res["looks_like_property_request"]:
                    reply = "I couldn't find a matching property name in our catalog. Could you repeat or clarify which property you mean?"
                    return {
                        "phase": "inspect",
                        "pending_property_candidates": None,
                        "last_question_type": "property_clarify",
                        "show_stay_cards": False,
                        "assistant_reply": reply,
                        "messages": [
                            {"role": "user", "content": user_text, "timestamp": _now_iso()},
                            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                        ],
                    }

            if matched_prop:
                res = await db.execute(select(Stay).where(Stay.id == matched_prop["id"]))
                stay_obj = res.scalar_one_or_none()
            elif not selected and candidates:
                lower = user_text.lower()
                matched_slug = candidates[0]["slug"]
                for c in candidates:
                    if c["title"].lower() in lower or c["slug"].lower() in lower:
                        matched_slug = c["slug"]
                        break
                res = await db.execute(select(Stay).where(Stay.slug == matched_slug))
                stay_obj = res.scalar_one_or_none()
            elif selected:
                res = await db.execute(select(Stay).where(Stay.id == selected["id"]))
                stay_obj = res.scalar_one_or_none()

        if stay_obj is None:
            reply = "Please choose a stay first so I can check live availability and pricing."
            return {
                "phase": "inspect",
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        selected_dict = _serialize_stay(stay_obj, display_currency=disp_cur)

        # Handle contextual "no" to booking confirmation
        is_short_no = bool(re.match(r"^(?:no|nope|nah|not yet|cancel)\b", user_text.lower()))
        if state.get("last_question_type") == "booking_confirm" and is_short_no and not action:
            reply = (
                f"No problem — I haven't created a booking for {stay_obj.title}. "
                "Would you like to check different dates or explore another option?"
            )
            return {
                "phase": "inspect",
                "selected_stay": selected_dict,
                "last_question_type": None,
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        intake = _get_canonical_trip_context(state)
        is_budget_no = bool(
            re.match(r"^(?:no|nope|nah|not really|flexible|no budget|none)\b", user_text.lower())
        )
        if (
            state.get("last_question_type") in ("budget", "budget_scope")
            and is_budget_no
            and not action
        ):
            intake["budget_flexible"] = True
            intake["pending_budget_amount"] = None
            intake["pending_budget_currency"] = None
            reply = (
                f"Got it — keeping your budget flexible for {stay_obj.title}. "
                "Would you like me to plan a day-by-day itinerary or confirm this stay?"
            )
            return {
                "phase": "inspect",
                **_sync_context_fields(intake),
                "selected_stay": selected_dict,
                "last_question_type": "inspect",
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        det_parsed = _parse_filters_deterministic(
            user_text,
            context_country=intake.get("country"),
            last_question_type=state.get("last_question_type"),
            existing_context=intake,
        )
        active_conflict = state.get("pending_conflict")
        resolved_conflict_updates: dict[str, Any] = {}
        if (
            not action
            and state.get("last_question_type") == "conflict_confirm"
            and isinstance(active_conflict, dict)
            and active_conflict.get("field") == "date_duration"
        ):
            c_status, c_updates, c_prompt = _resolve_pending_conflict(user_text, active_conflict)
            if c_status == "clarify":
                reply = c_prompt or "Please clarify which dates and duration you prefer."
                return {
                    "phase": "inspect",
                    **_sync_context_fields(intake),
                    "selected_stay": selected_dict,
                    "pending_conflict": active_conflict,
                    "last_question_type": "conflict_confirm",
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
            if c_status == "rejected":
                reply = "Got it — keeping your existing dates. What would you like to do next?"
                return {
                    "phase": "inspect",
                    **_sync_context_fields(intake),
                    "selected_stay": selected_dict,
                    "pending_conflict": None,
                    "last_question_type": None,
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
            if c_status == "resolved" and c_updates:
                resolved_conflict_updates = c_updates

        dd_conflict = det_parsed.get("date_duration_conflict") if not action else None
        if isinstance(dd_conflict, dict) and not resolved_conflict_updates:
            ci_c = str(dd_conflict["check_in"])
            co_c = str(dd_conflict["check_out"])
            nights_c = int(dd_conflict["nights"])
            req_days_c = int(dd_conflict["requested_days"])
            alt_co_c = (date.fromisoformat(ci_c) + timedelta(days=req_days_c)).isoformat()
            conflict_obj = {
                "field": "date_duration",
                "check_in": ci_c,
                "check_out": co_c,
                "nights": nights_c,
                "requested_days": req_days_c,
                "alt_check_out": alt_co_c,
                "prompt": (
                    f"{ci_c} to {co_c} is {nights_c} nights, but you mentioned {req_days_c} days. "
                    f"Would you like a {nights_c}-night stay ({ci_c} to {co_c}), "
                    f"a {req_days_c}-night stay ({ci_c} to {alt_co_c}), "
                    f"or a {nights_c}-night stay with a {req_days_c}-day itinerary?"
                ),
            }
            return {
                "phase": "inspect",
                **_sync_context_fields(intake),
                "selected_stay": selected_dict,
                "pending_conflict": conflict_obj,
                "last_question_type": "conflict_confirm",
                "show_stay_cards": False,
                "assistant_reply": conflict_obj["prompt"],
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": conflict_obj["prompt"], "timestamp": _now_iso()},
                ],
            }
        if not action and det_parsed.get("budget_ambiguous_amount") is not None:
            amt = int(det_parsed["budget_ambiguous_amount"])
            amb_cur = bool(det_parsed.get("budget_ambiguous_currency"))
            cur = det_parsed.get("currency")
            intake["pending_budget_amount"] = amt
            intake["pending_budget_currency"] = cur
            reply = format_budget_clarification_question(
                amt, cur, ambiguous_currency=amb_cur
            )
            return {
                "phase": "inspect",
                **_sync_context_fields(intake),
                "selected_stay": selected_dict,
                "last_question_type": "budget",
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
        check_in_str = (
            booking_params.get("check_in")
            or resolved_conflict_updates.get("check_in")
            or det_parsed.get("check_in")
            or (state.get("booking_draft") or {}).get("check_in")
            or intake.get("check_in")
        )
        check_out_str = (
            booking_params.get("check_out")
            or resolved_conflict_updates.get("check_out")
            or det_parsed.get("check_out")
            or (state.get("booking_draft") or {}).get("check_out")
            or intake.get("check_out")
        )

        parsed_guests = det_parsed.get("guests")
        guests = int(
            booking_params.get("guests")
            or parsed_guests
            or intake.get("guests")
            or (state.get("booking_draft") or {}).get("guests")
            or min(2, stay_obj.max_guests)
        )
        guests = max(1, guests)

        ctx_updates: dict[str, Any] = {
            "guests": guests,
        }
        if resolved_conflict_updates.get("duration_days") is not None:
            ctx_updates["duration_days"] = resolved_conflict_updates["duration_days"]
        if "requested_itinerary_days" in resolved_conflict_updates:
            ctx_updates["requested_itinerary_days"] = resolved_conflict_updates["requested_itinerary_days"]
        elif det_parsed.get("requested_itinerary_days") is not None:
            ctx_updates["requested_itinerary_days"] = det_parsed["requested_itinerary_days"]
        for b_key in (
            "clear_budget",
            "max_price_per_night",
            "total_budget",
            "budget_amount",
            "budget_scope",
            "per_person_budget",
            "per_person_period",
            "currency",
        ):
            if det_parsed.get(b_key) is not None and det_parsed.get(b_key) is not False:
                ctx_updates[b_key] = det_parsed[b_key]
        if check_in_str and check_out_str:
            ctx_updates["check_in"] = check_in_str
            ctx_updates["check_out"] = check_out_str
            ctx_updates["dates_undecided"] = False
            try:
                ctx_updates["duration_days"] = (
                    date.fromisoformat(str(check_out_str))
                    - date.fromisoformat(str(check_in_str))
                ).days
            except ValueError:
                pass
        updated_ctx = _merge_trip_intake(intake, ctx_updates)

        guest_name = booking_params.get("guest_name") or (
            state.get("booking_draft") or {}
        ).get("guest_name")
        guest_email = booking_params.get("guest_email") or (
            state.get("booking_draft") or {}
        ).get("guest_email")
        if not guest_email:
            em = EMAIL_RE.search(user_text)
            if em:
                guest_email = em.group(0).lower()

        prev_draft = state.get("booking_draft") or {}
        same_intent = (
            prev_draft.get("stay_id") == stay_obj.id
            and prev_draft.get("check_in") == check_in_str
            and prev_draft.get("check_out") == check_out_str
            and prev_draft.get("guests") == guests
        )
        stable_idem_key = (
            booking_params.get("idempotency_key")
            or (prev_draft.get("idempotency_key") if same_intent else None)
            or f"lg-{uuid.uuid4().hex}"
        )

        stay_cur = normalize_currency(getattr(stay_obj, "currency", "USD"))
        stay_src = normalize_price_source(getattr(stay_obj, "price_source", "demo"))
        resolved_clean_fee, _, resolved_clean_src = resolve_cleaning_fee(
            stay_cur,
            getattr(stay_obj, "cleaning_fee_override", None),
            getattr(stay_obj, "cleaning_fee_source", None),
        )
        booking_draft: dict[str, Any] = {
            "stay_id": stay_obj.id,
            "stay_slug": stay_obj.slug,
            "check_in": check_in_str,
            "check_out": check_out_str,
            "guests": guests,
            "guest_name": guest_name,
            "guest_email": guest_email,
            "room_selections": list(prev_draft.get("room_selections") or []) if same_intent else [],
            "available_combinations": list(prev_draft.get("available_combinations") or []) if same_intent else [],
            "nights": prev_draft.get("nights") if same_intent else None,
            "currency": stay_cur,
            "price_source": stay_src,
            "cleaning_fee": resolved_clean_fee,
            "cleaning_fee_source": resolved_clean_src,
            "service_fee": prev_draft.get("service_fee", 0) if same_intent else 0,
            "tax_amount": 0,
            "total_price": prev_draft.get("total_price") if same_intent else None,
            "total_price_info": prev_draft.get("total_price_info") if same_intent else None,
            "available": prev_draft.get("available") if same_intent else None,
            "idempotency_key": stable_idem_key,
            "booking_id": prev_draft.get("booking_id") if same_intent else None,
            "confirmed": bool(prev_draft.get("confirmed", False)) if same_intent else False,
        }

        ci_parsed: date | None = None
        co_parsed: date | None = None
        if check_in_str and check_out_str:
            ci_parsed = date.fromisoformat(check_in_str)
            co_parsed = date.fromisoformat(check_out_str)
            if co_parsed <= ci_parsed:
                reply = "Check-out date must be after check-in date. Please provide a valid range."
                return {
                    "phase": "inspect",
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }

        # Handle contextual "yes" when multiple budget options were offered in inspect_node
        if (
            not action
            and state.get("last_question_type") == "budget"
            and intake.get("pending_budget_options")
            and re.match(r"^(?:yes|yeah|yep|sure|ok|okay|please)\b", user_text.lower())
        ):
            reply = (
                f"Which option would you prefer for {stay_obj.title} — calculating a shorter stay, "
                "exploring cheaper alternatives, or adjusting your budget?"
            )
            return {
                "phase": "inspect",
                **_sync_context_fields(intake),
                "selected_stay": selected_dict,
                "last_question_type": "budget",
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        # Phase 4: Price negotiation, shorter-stay math & cheaper alternatives (never modifies booking price)
        if not action and (
            detect_negotiation_intent(user_text)
            or detect_shorter_stay_intent(user_text)
            or det_parsed.get("budget_amount") is not None
            or det_parsed.get("resolved_pending_budget")
        ):
            neg_nights = (
                (co_parsed - ci_parsed).days
                if (ci_parsed and co_parsed and co_parsed > ci_parsed)
                else max(1, int(updated_ctx.get("duration_days") or 3))
            )
            stay_avail = await get_stay_room_availability(db, stay_obj.id, ci_parsed, co_parsed)
            stay_combos = (
                find_room_combinations(stay_avail, guests=guests, max_nightly_budget=None, limit=3)
                if stay_avail
                else []
            )
            ref_nightly = (
                int(stay_combos[0]["total_nightly_rate"])
                if stay_combos
                else int(stay_obj.price_per_night)
            )
            clean_ovr = getattr(stay_obj, "cleaning_fee_override", None)
            clean_src = getattr(stay_obj, "cleaning_fee_source", None)
            eff_b_amt, eff_b_cur, eff_b_scope, eff_pp_period = compute_effective_budget_for_guests(
                updated_ctx
            )
            if detect_shorter_stay_intent(user_text) and eff_b_amt is not None and eff_b_scope is not None:
                max_calc = calculate_max_affordable_nights(
                    nightly_rate=ref_nightly,
                    max_nights=neg_nights,
                    min_nights=1,
                    guests=guests,
                    stay_currency=stay_cur,
                    stay_price_source=stay_src,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                    budget_amount=eff_b_amt,
                    budget_currency=eff_b_cur,
                    budget_scope=eff_b_scope,
                    per_person_period=eff_pp_period,
                    display_currency=disp_cur,
                )
                updated_ctx["pending_budget_options"] = False
                b_disp_str = format_currency_amount(
                    max_calc["min_night_eval"]["effective_budget_in_display_cur"], disp_cur
                )
                if max_calc["max_nights_overall"] >= 1 and max_calc["overall_eval"]:
                    n_ok = max_calc["max_nights_overall"]
                    ev_ok = max_calc["overall_eval"]
                    ac_disp = format_currency_amount(ev_ok["accommodation_price_info"]["display_amount"], disp_cur)
                    ac_nat = format_currency_amount(ev_ok["accommodation_total"], stay_cur)
                    loc_disp = format_currency_amount(ev_ok["local_spend_price_info"]["display_amount"], disp_cur)
                    tot_disp = format_currency_amount(ev_ok["overall_trip_price_info"]["display_amount"], disp_cur)
                    reply = (
                        f"Within your {b_disp_str} {disp_cur} budget, the maximum stay at {stay_obj.title} is "
                        f"{n_ok} night{'s' if n_ok != 1 else ''}: accommodation is Est. {ac_disp} {disp_cur} "
                        f"({ac_nat} {stay_cur} incl. cleaning & service fees), plus ~{loc_disp} {disp_cur} indicative local spending "
                        f"(Est. {tot_disp} {disp_cur} total). Would you like to update your dates to {n_ok} night{'s' if n_ok != 1 else ''}?"
                    )
                elif max_calc["max_nights_accomm_only"] >= 1 and max_calc["accomm_only_eval"]:
                    n_ac = max_calc["max_nights_accomm_only"]
                    ev_ac = max_calc["accomm_only_eval"]
                    ac_disp = format_currency_amount(ev_ac["accommodation_price_info"]["display_amount"], disp_cur)
                    ac_nat = format_currency_amount(ev_ac["accommodation_total"], stay_cur)
                    loc_disp = format_currency_amount(ev_ac["local_spend_price_info"]["display_amount"], disp_cur)
                    reply = (
                        f"With your {b_disp_str} {disp_cur} total trip budget (assuming ~{loc_disp} {disp_cur} indicative local spending), "
                        f"an all-in stay at {stay_obj.title} exceeds the total budget. However, accommodation-only fits for "
                        f"{n_ac} night{'s' if n_ac != 1 else ''} at Est. {ac_disp} {disp_cur} ({ac_nat} {stay_cur} incl. cleaning & service fees) "
                        "if local spending is kept minimal. Would you like to proceed or explore a cheaper alternative?"
                    )
                else:
                    ev_min = max_calc["min_night_eval"]
                    ac_disp = format_currency_amount(ev_min["accommodation_price_info"]["display_amount"], disp_cur)
                    ac_nat = format_currency_amount(ev_min["accommodation_total"], stay_cur)
                    reply = (
                        f"Even a 1-night stay at {stay_obj.title} is Est. {ac_disp} {disp_cur} "
                        f"({ac_nat} {stay_cur} incl. cleaning & service fees), which exceeds your {b_disp_str} {disp_cur} budget. "
                        "Would you like me to find a cheaper alternative or adjust your budget?"
                    )
                early_stale_itin = _mark_itinerary_stale_if_incompatible(
                    state.get("itinerary"),
                    stay_id=str(selected_dict["id"]),
                    check_in=check_in_str,
                    check_out=check_out_str,
                    guests=guests,
                    requested_days=updated_ctx.get("requested_itinerary_days"),
                    budget_amount=(
                        int(updated_ctx["total_budget"])
                        if updated_ctx.get("total_budget") is not None
                        else (
                            int(updated_ctx["max_price_per_night"])
                            if updated_ctx.get("max_price_per_night") is not None
                            else None
                        )
                    ),
                    budget_scope=updated_ctx.get("budget_scope"),
                )
                return {
                    "phase": "inspect",
                    **_sync_context_fields(updated_ctx),
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "itinerary": early_stale_itin,
                    "last_question_type": "inspect",
                    "show_stay_cards": False,
                    "last_question_type": "budget",
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
            if eff_b_amt is not None and eff_b_scope is not None:
                ev = evaluate_stay_budget(
                    nightly_rate=ref_nightly,
                    nights=neg_nights,
                    guests=guests,
                    stay_currency=stay_cur,
                    stay_price_source=stay_src,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                    budget_amount=eff_b_amt,
                    budget_currency=eff_b_cur,
                    budget_scope=eff_b_scope,
                    per_person_period=eff_pp_period,
                    display_currency=disp_cur,
                )
                ref_accomm_disp = int(ev["accommodation_price_info"]["display_amount"])
                ref_accomm_nat = int(ev["accommodation_total"])
                ref_clean_nat = int(ev["cleaning_fee"])
                ref_svc_nat = int(ev["service_fee"])
                fits_budget = bool(ev["fits_budget"])
                accomm_diff_disp = int(ev["accommodation_difference_in_display_cur"])
                diff_disp = abs(int(ev["difference_in_display_cur"]))
            else:
                q_ref = calculate_single_room_quote(
                    nightly_rate=ref_nightly,
                    nights=neg_nights,
                    stay_currency=stay_cur,
                    cleaning_fee_override=clean_ovr,
                    stay_cleaning_fee_source=clean_src,
                )
                ref_accomm_nat = int(q_ref["total_price"])
                ref_clean_nat = int(q_ref["cleaning_fee"])
                ref_svc_nat = int(q_ref["service_fee"])
                ref_accomm_disp, _ = convert_amount(ref_accomm_nat, stay_cur, disp_cur)
                fits_budget = False
                accomm_diff_disp = 0
                diff_disp = 0

            accomm_disp_str = format_currency_amount(ref_accomm_disp, disp_cur)
            accomm_nat_str = format_currency_amount(ref_accomm_nat, stay_cur)
            clean_nat_str = format_currency_amount(ref_clean_nat, stay_cur)
            svc_nat_str = format_currency_amount(ref_svc_nat, stay_cur)

            if eff_b_amt is not None and fits_budget and "too expensive" not in user_text.lower() and "cheaper" not in user_text.lower():
                rem_note = ""
                if eff_b_scope not in ("per_night",) and not (eff_b_scope == "per_person" and eff_pp_period == "per_night"):
                    scope_label = "accommodation-only budget" if eff_b_scope == "accommodation_total" else "budget"
                    excl_note = "; indicative local spend is excluded" if eff_b_scope == "accommodation_total" else ""
                    if accomm_diff_disp == 0:
                        rem_note = f" (matches your {scope_label} exactly{excl_note})"
                    elif accomm_diff_disp < 0:
                        rem_note = f" ({format_currency_amount(abs(accomm_diff_disp), disp_cur)} {disp_cur} remaining under your {scope_label}{excl_note})"
                reply = (
                    f"{stay_obj.title}'s catalog rate is fixed ({stay_src} rate) and cannot be discounted, "
                    f"but it already fits your {'accommodation-only ' if eff_b_scope == 'accommodation_total' else ''}budget: Est. {accomm_disp_str} {disp_cur}{rem_note} "
                    f"({accomm_nat_str} {stay_cur} for {neg_nights} nights, incl. {clean_nat_str} {stay_cur} cleaning & "
                    f"{svc_nat_str} {stay_cur} service fee). Would you like to proceed with availability or booking?"
                )
                early_stale_itin = _mark_itinerary_stale_if_incompatible(
                    state.get("itinerary"),
                    stay_id=str(selected_dict["id"]),
                    check_in=check_in_str,
                    check_out=check_out_str,
                    guests=guests,
                    requested_days=updated_ctx.get("requested_itinerary_days"),
                    budget_amount=(
                        int(updated_ctx["total_budget"])
                        if updated_ctx.get("total_budget") is not None
                        else (
                            int(updated_ctx["max_price_per_night"])
                            if updated_ctx.get("max_price_per_night") is not None
                            else None
                        )
                    ),
                    budget_scope=updated_ctx.get("budget_scope"),
                )
                return {
                    "phase": "inspect",
                    **_sync_context_fields(updated_ctx),
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "itinerary": early_stale_itin,
                    "last_question_type": "inspect",
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }

            alternatives, widened = await _find_cheaper_alternatives(
                db,
                trip_intake=updated_ctx,
                disp_cur=disp_cur,
                exclude_stay_id=stay_obj.id,
                reference_total_disp=ref_accomm_disp,
                budget_amount=eff_b_amt,
                budget_currency=eff_b_cur if eff_b_amt is not None else None,
                budget_scope=eff_b_scope,
                per_person_period=eff_pp_period,
                nights=neg_nights,
                guests=guests,
                ci_date=ci_parsed,
                co_date=co_parsed,
                limit=3,
            )

            if eff_b_amt is not None:
                if eff_b_scope == "per_night" or (eff_b_scope == "per_person" and eff_pp_period == "per_night"):
                    cmp_diff = (int(ev["nightly_price_info"]["display_amount"]) - int(ev["effective_budget_in_display_cur"]))
                else:
                    # Use the exact accommodation difference against the displayed accommodation estimate
                    cmp_diff = accomm_diff_disp
                if cmp_diff > 0:
                    shortfall_note = f" — {format_currency_amount(cmp_diff, disp_cur)} {disp_cur} above your budget"
                elif cmp_diff == 0:
                    shortfall_note = " — matches your budget exactly"
                else:
                    shortfall_note = f" — {format_currency_amount(abs(cmp_diff), disp_cur)} {disp_cur} remaining under your budget"
            else:
                shortfall_note = ""
            fixed_header = (
                f"{stay_obj.title}'s listed rate is fixed ({stay_src} rate) and cannot be negotiated or discounted. "
                f"For {neg_nights} nights, its accommodation total is Est. {accomm_disp_str} {disp_cur} "
                f"({accomm_nat_str} {stay_cur}, incl. {clean_nat_str} {stay_cur} cleaning & {svc_nat_str} {stay_cur} service fee){shortfall_note}."
            )

            early_stale_itin = _mark_itinerary_stale_if_incompatible(
                state.get("itinerary"),
                stay_id=str(selected_dict["id"]),
                check_in=check_in_str,
                check_out=check_out_str,
                guests=guests,
                requested_days=updated_ctx.get("requested_itinerary_days"),
                budget_amount=(
                    int(updated_ctx["total_budget"])
                    if updated_ctx.get("total_budget") is not None
                    else (
                        int(updated_ctx["max_price_per_night"])
                        if updated_ctx.get("max_price_per_night") is not None
                        else None
                    )
                ),
                budget_scope=updated_ctx.get("budget_scope"),
            )
            if alternatives:
                alt_lines: list[str] = []
                for alt in alternatives:
                    alt_ev = alt.get("budget_evaluation") or {}
                    alt_disp = int(
                        (alt_ev.get("accommodation_price_info") or {}).get("display_amount")
                        or 0
                    )
                    alt_nat = int(alt_ev.get("accommodation_total") or 0)
                    alt_cur = str(alt_ev.get("stay_currency") or alt.get("currency") or "USD")
                    savings_disp = max(0, ref_accomm_disp - alt_disp)
                    alt_lines.append(
                        f"{alt['title']} in {alt['location']} (Est. {format_currency_amount(alt_disp, disp_cur)} {disp_cur} / "
                        f"{format_currency_amount(alt_nat, alt_cur)} {alt_cur} total incl. fees — saves ~{format_currency_amount(savings_disp, disp_cur)} {disp_cur})"
                    )
                tradeoff_note = (
                    " These alternatives broaden the search beyond your original location/category while staying available for your group:"
                    if widened
                    else " Here are genuinely cheaper available alternatives matching your preferences:"
                )
                reply = (
                    f"{fixed_header}{tradeoff_note} "
                    + "; ".join(alt_lines)
                    + ". Which one would you like to inspect?"
                )
                return {
                    "phase": "discover",
                    **_sync_context_fields(updated_ctx),
                    "candidate_stays": alternatives,
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "itinerary": early_stale_itin,
                    "show_stay_cards": True,
                    "last_question_type": "inspect",
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }

            reply = (
                f"{fixed_header} Unfortunately, there are no cheaper available alternatives in our catalog "
                "for those dates, guest count, and budget. Would you like to try a shorter stay or adjust your budget?"
            )
            return {
                "phase": "inspect",
                **_sync_context_fields(updated_ctx),
                "selected_stay": selected_dict,
                "booking_draft": booking_draft,
                "itinerary": early_stale_itin,
                "show_stay_cards": False,
                "last_question_type": "budget",
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        # Explicit booking confirmation path -> delegates exclusively to shared Phase 2.2 booking_service
        if action == "confirm_booking":
            if not ci_parsed or not co_parsed:
                reply = "Please provide valid check-in and check-out dates before confirming your booking."
                return {
                    "phase": "inspect",
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
            if not guest_name or not guest_email:
                reply = "Please provide your full name and a valid email address to confirm the booking."
                return {
                    "phase": "inspect",
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "last_question_type": "booking_confirm",
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }

            explicit_selections = booking_params.get("room_selections") or (
                prev_draft.get("room_selections") if same_intent else None
            )
            if not explicit_selections:
                room_avail = await get_stay_room_availability(db, stay_obj.id, ci_parsed, co_parsed)
                combos = find_room_combinations(room_avail, guests=guests, limit=1)
                if combos:
                    explicit_selections = combos[0]["room_selections"]

            try:
                room_sel_models = (
                    [
                        RoomSelectionIn(
                            room_type_id=str(item["room_type_id"]),
                            units=int(item["units"]),
                            guests_allocated=int(item["guests_allocated"]),
                        )
                        for item in explicit_selections
                    ]
                    if explicit_selections
                    else None
                )
                booking_payload = BookingCreate(
                    stay_id=stay_obj.id,
                    guest_name=str(guest_name),
                    guest_email=str(guest_email),
                    check_in=ci_parsed,
                    check_out=co_parsed,
                    guests=guests,
                    room_selections=room_sel_models,
                    idempotency_key=stable_idem_key,
                )
            except (ValidationError, KeyError, TypeError, ValueError):
                booking_draft["confirmed"] = False
                reply = "Please provide a valid guest name, email address, dates, and room selection to confirm."
                return {
                    "phase": "inspect",
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }

            expected_total = (
                int(prev_draft["total_price"])
                if same_intent and prev_draft.get("total_price") is not None and not booking_params.get("room_selections")
                else None
            )

            try:
                async with AsyncSessionLocal() as confirm_db:
                    booking_out = await create_booking_transactional(
                        confirm_db,
                        booking_payload,
                        expected_total_price=expected_total,
                        thread_id=str(state.get("thread_id") or "") or None,
                    )
            except HTTPException as exc:
                booking_draft["confirmed"] = False
                detail = str(exc.detail)
                if "pricing changed" in detail.lower():
                    # Refresh draft total_price for user review without confirming
                    room_avail = await get_stay_room_availability(db, stay_obj.id, ci_parsed, co_parsed)
                    avail_map = {r["room_type_id"]: r for r in room_avail}
                    if explicit_selections and all(s["room_type_id"] in avail_map for s in explicit_selections):
                        new_rate = sum(avail_map[s["room_type_id"]]["price_per_night"] * int(s["units"]) for s in explicit_selections)
                        new_pricing = compute_combination_pricing(
                            new_rate,
                            (co_parsed - ci_parsed).days,
                            stay_currency=stay_cur,
                            cleaning_fee_override=getattr(stay_obj, "cleaning_fee_override", None),
                            cleaning_fee_source=getattr(stay_obj, "cleaning_fee_source", None),
                        )
                        booking_draft["total_price"] = new_pricing["total_price"]
                        booking_draft["service_fee"] = new_pricing["service_fee"]
                        booking_draft["cleaning_fee"] = new_pricing["cleaning_fee"]
                        booking_draft["cleaning_fee_source"] = new_pricing["cleaning_fee_source"]
                        booking_draft["total_price_info"] = build_price_info(
                            new_pricing["total_price"],
                            stay_cur,
                            stay_src,
                            display_currency=disp_cur,
                        )
                    reply = detail
                else:
                    booking_draft["available"] = False
                    reply = f"Could not confirm booking: {detail} Please inspect updated options."
                return {
                    "phase": "inspect",
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "last_question_type": "booking_confirm",
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }
            except Exception as exc:
                logger.warning("Unexpected booking confirmation error (err_type=%s)", type(exc).__name__)
                booking_draft["confirmed"] = False
                reply = "Unable to complete booking confirmation right now. Please try again."
                return {
                    "phase": "inspect",
                    "selected_stay": selected_dict,
                    "booking_draft": booking_draft,
                    "show_stay_cards": False,
                    "assistant_reply": reply,
                    "messages": [
                        {"role": "user", "content": user_text, "timestamp": _now_iso()},
                        {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                    ],
                }

            booking_draft.update(
                {
                    "booking_id": str(booking_out.id),
                    "confirmed": True,
                    "available": True,
                    "nights": booking_out.nights,
                    "currency": booking_out.currency,
                    "price_source": booking_out.price_source,
                    "cleaning_fee": booking_out.cleaning_fee_snapshot,
                    "cleaning_fee_source": booking_out.cleaning_fee_source,
                    "service_fee": booking_out.service_fee_snapshot,
                    "tax_amount": booking_out.tax_amount_snapshot,
                    "total_price": booking_out.total_price,
                    "total_price_info": booking_out.total_price_info,
                    "room_selections": [
                        {
                            "room_type_id": r.room_type_id,
                            "units": r.units_booked,
                            "guests_allocated": r.guests_allocated,
                            "price_per_night": r.nightly_rate_snapshot,
                            "currency": r.currency,
                        }
                        for r in booking_out.rooms
                    ],
                }
            )
            reply = (
                f"Confirmed reservation for {stay_obj.title} ({check_in_str} → {check_out_str}, "
                f"{booking_out.nights} nights, {format_currency_amount(booking_out.total_price, booking_out.currency)} {booking_out.currency} total). "
                "Ready to build your day-by-day itinerary."
            )
            return {
                "phase": "inspect",
                "selected_stay": selected_dict,
                "booking_draft": booking_draft,
                "last_question_type": None,
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        room_avail = await get_stay_room_availability(db, stay_obj.id, ci_parsed, co_parsed)
        combos = find_room_combinations(room_avail, guests=guests, limit=3)

        if room_avail and not combos:
            booking_draft["available"] = False
            max_avail_cap = max(
                sum(r["max_guests"] * r["available_units"] for r in room_avail if not r["is_entire_property"]),
                max((r["max_guests"] for r in room_avail if r["is_entire_property"] and r["available_units"] >= 1), default=0),
            )
            if ci_parsed and co_parsed:
                reply = (
                    f"{stay_obj.title} accommodates up to {max_avail_cap} guests across available rooms "
                    f"from {check_in_str} to {check_out_str}, which is below your requested {guests} guests. "
                    "Try different dates, fewer guests, or another property."
                )
            else:
                reply = (
                    f"{stay_obj.title} accommodates up to {max_avail_cap} guests across its rooms, "
                    f"which is below your requested {guests} guests. "
                    "Please reduce the guest count or choose a larger property."
                )
            return {
                "phase": "inspect",
                "selected_stay": selected_dict,
                "booking_draft": booking_draft,
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        chosen_combo = combos[0] if combos else None
        if chosen_combo:
            booking_draft["room_selections"] = chosen_combo["room_selections"]
            booking_draft["available_combinations"] = combos
            nightly_rate = chosen_combo["total_nightly_rate"]
            combo_label = chosen_combo["label"]
        else:
            nightly_rate = stay_obj.price_per_night
            combo_label = "Entire Property"

        if ci_parsed and co_parsed:
            nights = (co_parsed - ci_parsed).days
            pricing = compute_combination_pricing(
                nightly_rate,
                nights,
                stay_currency=stay_cur,
                cleaning_fee_override=getattr(stay_obj, "cleaning_fee_override", None),
                cleaning_fee_source=getattr(stay_obj, "cleaning_fee_source", None),
            )
            service_fee = pricing["service_fee"]
            total_price = pricing["total_price"]

            booking_draft.update(
                {
                    "nights": nights,
                    "currency": stay_cur,
                    "price_source": stay_src,
                    "cleaning_fee": pricing["cleaning_fee"],
                    "cleaning_fee_source": pricing["cleaning_fee_source"],
                    "service_fee": service_fee,
                    "tax_amount": pricing["tax_amount"],
                    "total_price": total_price,
                    "total_price_info": build_price_info(
                        total_price,
                        stay_cur,
                        stay_src,
                        display_currency=disp_cur,
                    ),
                    "available": True,
                }
            )

            is_availability_query = any(
                kw in user_text.lower() for kw in ("available", "availability")
            )
            if not action and not DATE_RE.findall(user_text) and "?" in user_text and not is_availability_query:
                _, compact_stays = trim_conversation_context([], [selected_dict])
                llm_qa = await _call_gemini_text(
                    f"Stay record: {json.dumps(compact_stays[0])}\n"
                    f"User question: {user_text}\n"
                    "Answer concisely using ONLY facts from Stay record."
                )
                amenities_preview = ", ".join((stay_obj.amenities or [])[:6])
                reply = llm_qa or (
                    f"{stay_obj.title} includes {amenities_preview}. "
                    f"It is available ({combo_label}) from {check_in_str} to {check_out_str} ({format_currency_amount(total_price, stay_cur)} {stay_cur} total)."
                )
            else:
                alt_note = ""
                if len(combos) > 1:
                    alt_note = f" (alternative: {combos[1]['label']} at {format_currency_amount(combos[1]['total_nightly_rate'], stay_cur)}/night)"
                reply = (
                    f"{stay_obj.title} is available from {check_in_str} to {check_out_str} "
                    f"with {combo_label} ({format_currency_amount(nightly_rate, stay_cur)}/night, {nights} nights, {format_currency_amount(total_price, stay_cur)} {stay_cur} total including cleaning & service fees){alt_note}. "
                    "Would you like me to plan a day-by-day itinerary or confirm this stay?"
                )
        else:
            # Selective Gemini call only if user asked a conversational question about the stay
            if not action and "?" in user_text:
                _, compact_stays = trim_conversation_context([], [selected_dict])
                llm_qa = await _call_gemini_text(
                    f"Stay record: {json.dumps(compact_stays[0])}\n"
                    f"User question: {user_text}\n"
                    "Answer concisely using ONLY facts from Stay record, and invite them to share dates."
                )
                reply = llm_qa or (
                    f"Selected {stay_obj.title} in {stay_obj.location} ({format_currency_amount(stay_obj.price_per_night, stay_cur)}/night, "
                    f"up to {stay_obj.max_guests} guests). Share your check-in and check-out dates "
                    "(YYYY-MM-DD) to verify availability and total pricing."
                )
            else:
                reply = (
                    f"Selected {stay_obj.title} in {stay_obj.location} ({format_currency_amount(stay_obj.price_per_night, stay_cur)}/night, "
                    f"up to {stay_obj.max_guests} guests). Share your check-in and check-out dates "
                    "(YYYY-MM-DD) to verify availability and total pricing."
                )

    next_last_q: str | None = state.get("last_question_type")
    if booking_draft.get("available"):
        next_last_q = "inspect"
    if (
        booking_draft.get("available")
        and not _has_known_budget(updated_ctx)
    ):
        next_last_q = "budget"
        if "Would you like me to plan a day-by-day itinerary or confirm this stay?" in reply:
            reply = reply.replace(
                "Would you like me to plan a day-by-day itinerary or confirm this stay?",
                "Before I finalize an itinerary or trip estimate, do you have a total trip budget (or per-night / accommodation-only budget) in mind?",
            )
        else:
            reply = (
                f"{reply} Before I finalize an itinerary or trip estimate, do you have a total trip budget "
                "(or per-night / accommodation-only budget) in mind?"
            )

    next_itinerary = _mark_itinerary_stale_if_incompatible(
        state.get("itinerary"),
        stay_id=str(selected_dict["id"]),
        check_in=check_in_str,
        check_out=check_out_str,
        guests=guests,
        requested_days=updated_ctx.get("requested_itinerary_days"),
        budget_amount=(
            int(updated_ctx["total_budget"])
            if updated_ctx.get("total_budget") is not None
            else (
                int(updated_ctx["max_price_per_night"])
                if updated_ctx.get("max_price_per_night") is not None
                else None
            )
        ),
        budget_scope=updated_ctx.get("budget_scope"),
    )

    return {
        "phase": "inspect",
        **_sync_context_fields(updated_ctx),
        "selected_stay": selected_dict,
        "booking_draft": booking_draft,
        "itinerary": next_itinerary,
        "pending_conflict": None if (resolved_conflict_updates or det_parsed.get("check_in")) else state.get("pending_conflict"),
        "last_question_type": next_last_q,
        "assistant_reply": reply,
        "messages": [
            {"role": "user", "content": user_text, "timestamp": _now_iso()},
            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
        ],
    }


async def plan_node(state: dict[str, Any]) -> dict[str, Any]:
    """Phase 3: Draft/modify day-by-day itinerary in state and persist ONLY on explicit approval."""
    user_text = (state.get("user_input") or "").strip()
    action = (state.get("action") or "").strip().lower()
    action_payload = state.get("action_payload") or {}
    selected = state.get("selected_stay")
    candidates = state.get("candidate_stays") or []
    trip_ctx = _get_canonical_trip_context(state)
    trip_id = str(trip_ctx["trip_id"])
    booking_draft = state.get("booking_draft") or {}

    if not selected and candidates:
        selected = candidates[0]

    if not selected:
        reply = "Please discover and select a stay first so I can build a location-aware itinerary."
        return {
            "phase": "plan",
            **_sync_context_fields(trip_ctx),
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    existing_itinerary = state.get("itinerary")
    last_q_type = state.get("last_question_type")
    reply_class = (
        _classify_itinerary_review_reply(user_text)
        if isinstance(existing_itinerary, dict) and not action
        else "other"
    )
    is_explicit_approve = (action == "approve_itinerary") or (reply_class == "approve")

    active_ci = trip_ctx.get("check_in") or booking_draft.get("check_in")
    active_co = trip_ctx.get("check_out") or booking_draft.get("check_out")
    active_guests = trip_ctx.get("guests") or booking_draft.get("guests")
    active_budget_amt = (
        trip_ctx.get("total_budget")
        if trip_ctx.get("total_budget") is not None
        else trip_ctx.get("max_price_per_night")
    )
    active_budget_scope = trip_ctx.get("budget_scope")
    is_over_budget_confirm_reply = (
        last_q_type == "itinerary_over_budget_confirm"
        and not action
        and not re.match(r"^(?:no|nope|nah|cancel|revise|shorter|don't|do\s+not)\b", user_text.lower())
        and bool(re.search(r"\b(?:yes|yeah|yep|proceed|save|confirm|approve|anyway|go\s+ahead)\b", user_text.lower()))
    )
    if is_over_budget_confirm_reply:
        is_explicit_approve = True

    if is_explicit_approve:
        if trip_ctx.get("pending_budget_amount") is not None:
            pend_amt = int(trip_ctx["pending_budget_amount"])
            pend_cur = trip_ctx.get("pending_budget_currency") or trip_ctx.get("currency")
            reply = format_budget_clarification_question(pend_amt, pend_cur)
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": existing_itinerary,
                "last_question_type": "budget",
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        if not isinstance(existing_itinerary, dict) or not existing_itinerary.get("days"):
            reply = "There is no active itinerary draft yet. Ask me to plan an itinerary first."
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "last_question_type": None,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        checked = _mark_itinerary_stale_if_incompatible(
            existing_itinerary,
            stay_id=str(selected["id"]),
            check_in=active_ci,
            check_out=active_co,
            guests=active_guests,
            requested_days=trip_ctx.get("requested_itinerary_days"),
            budget_amount=int(active_budget_amt) if active_budget_amt is not None else None,
            budget_scope=str(active_budget_scope) if active_budget_scope else None,
        )
        itin_trip_id = existing_itinerary.get("trip_id")
        is_wrong_trip = bool(itin_trip_id and str(itin_trip_id) != trip_id)
        missing_budget_cmp = active_budget_amt is not None and not isinstance(
            existing_itinerary.get("budget_comparison"), dict
        )
        if (
            is_wrong_trip
            or existing_itinerary.get("status") == "stale"
            or missing_budget_cmp
            or (checked and checked.get("status") == "stale")
        ):
            stale_itin = dict(checked or existing_itinerary)
            stale_itin["status"] = "stale"
            reply = (
                "Your trip details (stay, dates, guests, duration, or budget) changed since this itinerary was drafted, "
                "so it is now outdated. Would you like me to regenerate an updated itinerary before saving?"
            )
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": stale_itin,
                "last_question_type": None,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        # Enforce over-budget confirmation before saving
        b_cmp = existing_itinerary.get("budget_comparison") or {}
        explicit_over_budget_override = bool(
            action_payload.get("confirm_over_budget")
            or is_over_budget_confirm_reply
            or re.search(r"\b(?:over\s*budget|proceed\s+anyway|save\s+anyway)\b", user_text.lower())
        )
        if b_cmp.get("within_budget") is False and not explicit_over_budget_override:
            disp_cur = normalize_currency(state.get("display_currency") or DEFAULT_DISPLAY_CURRENCY)
            est_disp = b_cmp.get("estimate_display_str") or ""
            bud_disp = b_cmp.get("budget_display_str") or ""
            reply = (
                f"This itinerary's combined estimate ({est_disp}) exceeds your confirmed budget ({bud_disp}). "
                "I haven't saved it yet — reply 'proceed over budget' to save anyway, or tell me how you'd like to revise it."
            )
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": existing_itinerary,
                "last_question_type": "itinerary_over_budget_confirm",
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        # Idempotent short-circuit if already approved with no pending edits
        if (
            existing_itinerary.get("status") == "approved"
            and existing_itinerary.get("saved_itinerary_id")
            and not existing_itinerary.get("needs_reapproval")
        ):
            existing_cur = normalize_currency(
                existing_itinerary.get("currency") or selected.get("currency") or "USD"
            )
            existing_budget_str = format_currency_amount(
                int(existing_itinerary.get("estimated_budget") or 0), existing_cur
            )
            reply = (
                f"Your {len(existing_itinerary.get('days') or [])}-day itinerary for "
                f"{selected['title']} is already saved (estimated budget: "
                f"{existing_budget_str} {existing_cur}). Share your email if you'd like the travel dossier."
            )
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": existing_itinerary,
                "last_question_type": None,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

        saved_itinerary_payload = dict(existing_itinerary)
        if explicit_over_budget_override and isinstance(b_cmp, dict) and b_cmp.get("within_budget") is False:
            saved_itinerary_payload["budget_comparison"] = {**b_cmp, "over_budget_accepted": True}

        saved_uuid = await _persist_approved_itinerary(
            thread_id=state.get("thread_id"),
            trip_id=trip_id,
            selected=selected,
            itinerary_payload=saved_itinerary_payload,
            trip_ctx=trip_ctx,
            booking_draft=booking_draft,
            explicit_idempotency_key=action_payload.get("idempotency_key"),
        )
        approved_itin = {
            **saved_itinerary_payload,
            "trip_id": trip_id,
            "stay_id": selected["id"],
            "stay_title": selected["title"],
            "location": selected["location"],
            "check_in": active_ci,
            "check_out": active_co,
            "guests": active_guests,
            "status": "approved",
            "saved_itinerary_id": str(saved_uuid),
            "approved_at": _now_iso(),
            "needs_reapproval": False,
        }
        approved_cur = normalize_currency(
            approved_itin.get("currency") or selected.get("currency") or "USD"
        )
        approved_budget_str = format_currency_amount(
            int(approved_itin.get("estimated_budget") or 0), approved_cur
        )
        reply = (
            f"Your {len(approved_itin.get('days') or [])}-day itinerary for "
            f"{selected['title']} is now approved and saved (estimated budget: "
            f"{approved_budget_str} {approved_cur}). Share your email if you'd like me to send the travel dossier."
        )
        return {
            "phase": "plan",
            **_sync_context_fields(trip_ctx),
            "selected_stay": selected,
            "itinerary": approved_itin,
            "last_question_type": None,
            "show_stay_cards": False,
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    if last_q_type in ("itinerary_review", "itinerary_over_budget_confirm") and isinstance(existing_itinerary, dict):
        if reply_class in ("ambiguous", "other") and last_q_type == "itinerary_over_budget_confirm":
            reply = (
                "Nothing has been saved yet — this itinerary exceeds your confirmed budget. "
                "Please reply 'proceed over budget' to save anyway, or tell me how you'd like to revise it."
            )
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": existing_itinerary,
                "last_question_type": "itinerary_over_budget_confirm",
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
        if reply_class == "ambiguous":
            reply = (
                "Glad you like it! Nothing has been saved yet — would you like me to save this itinerary, "
                "or modify any specific day or activity?"
            )
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": existing_itinerary,
                "last_question_type": "itinerary_review",
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }
        if reply_class == "reject":
            reply = (
                "No problem — I haven't saved this itinerary. "
                "Tell me which day, restaurant, or schedule detail you'd like to change."
            )
            return {
                "phase": "plan",
                **_sync_context_fields(trip_ctx),
                "selected_stay": selected,
                "itinerary": existing_itinerary,
                "last_question_type": None,
                "show_stay_cards": False,
                "assistant_reply": reply,
                "messages": [
                    {"role": "user", "content": user_text, "timestamp": _now_iso()},
                    {"role": "assistant", "content": reply, "timestamp": _now_iso()},
                ],
            }

    can_modify_existing = bool(
        isinstance(existing_itinerary, dict)
        and existing_itinerary.get("stay_id") == selected["id"]
        and existing_itinerary.get("days")
        and existing_itinerary.get("status") != "stale"
        and (not existing_itinerary.get("trip_id") or existing_itinerary.get("trip_id") == trip_id)
    )
    explicit_days_requested = action_payload.get("days") or _parse_days_count(user_text)
    if explicit_days_requested is not None:
        trip_ctx["requested_itinerary_days"] = max(1, min(int(explicit_days_requested), 14))
    if can_modify_existing and explicit_days_requested is None:
        day_count = len(existing_itinerary["days"])
    else:
        day_count = int(
            explicit_days_requested
            or trip_ctx.get("requested_itinerary_days")
            or trip_ctx.get("duration_days")
            or booking_draft.get("nights")
            or 3
        )
    day_count = max(1, min(day_count, 14))

    area = str(selected["location"]).split(",")[0].strip()
    activities = selected.get("suggested_activities") or []
    highlights = [str(h).strip() for h in (selected.get("highlights") or []) if str(h).strip()]
    amenities = [str(a).strip() for a in (selected.get("amenities") or []) if str(a).strip()] or ["curated comforts"]
    check_in_time = (selected.get("check_in_out") or {}).get("checkIn", "2:00 PM")

    def _act(idx: int, fallback: str) -> str:
        if idx < len(activities) and isinstance(activities[idx], dict):
            a = activities[idx]
            title = str(a.get("title") or fallback).strip()
            meta = ", ".join(p for p in (str(a.get("distance") or "").strip(), str(a.get("duration") or "").strip()) if p)
            return f"{title} ({meta})" if meta else title
        return fallback

    def _build_grounded_day(d_num: int) -> dict[str, Any]:
        if d_num == 1:
            return {
                "day": 1,
                "title": f"Arrival & Settling into {area}",
                "morning": f"Arrive and check in to {selected['title']} from {check_in_time} and settle in.",
                "afternoon": _act(0, f"Neighborhood orientation walk in {area}."),
                "evening": f"Golden hour unwind at {selected['title']} and dinner in {area}.",
            }
        if d_num == 2:
            return {
                "day": 2,
                "title": f"Signature {selected['category']} Highlights",
                "morning": f"Early coffee and regional breakfast before crowds in {area}.",
                "afternoon": _act(1, f"Scenic excursion across {area}."),
                "evening": _act(2, f"Curated local evening in {area}."),
            }
        act_idx = d_num
        if act_idx < len(activities) and isinstance(activities[act_idx], dict):
            act_text = _act(act_idx, f"Local exploration in {area}.")
            return {
                "day": d_num,
                "title": f"{area} Local Discovery (Day {d_num})",
                "morning": f"Relaxed morning at {selected['title']}.",
                "afternoon": act_text,
                "evening": f"Evening meal and quiet unwind in {area}.",
            }
        hl_idx = d_num - max(3, len(activities))
        if 0 <= hl_idx < len(highlights):
            hl_text = highlights[hl_idx].rstrip(".")
            hl_title = hl_text if len(hl_text) <= 44 else f"{hl_text[:41].rstrip()}..."
            am_item = amenities[(d_num - 3) % len(amenities)]
            hl_afternoons = (
                f"Flexible free time to wander nearby lanes and local cafés in {area} at your own pace.",
                f"Unscheduled afternoon — enjoy {am_item} on-site or a quiet walk around {area}.",
                f"Open afternoon for independent sightseeing, photography, or rest in {area}.",
            )
            hl_evenings = (
                f"Unhurried evening meal in {area} followed by quiet time at {selected['title']}.",
                f"Sunset views from {selected['title']} and a relaxed dinner.",
                f"Calm evening on the property with {am_item}.",
            )
            return {
                "day": d_num,
                "title": f"{hl_title} & {area} Pace",
                "morning": f"Begin the morning with {hl_text.lower()} at {selected['title']}.",
                "afternoon": hl_afternoons[hl_idx % len(hl_afternoons)],
                "evening": hl_evenings[hl_idx % len(hl_evenings)],
            }
        flex_offset = max(0, d_num - max(3, len(activities)) - len(highlights))
        am_item = amenities[(d_num - 3) % len(amenities)]
        flex_templates = (
            (
                f"Flexible Free Day in {area}",
                f"Slow morning at {selected['title']} with {am_item}.",
                f"Flexible free time in {area} — explore nearby markets or take an unhurried walk.",
                f"Quiet sunset and relaxed evening at {selected['title']}.",
            ),
            (
                f"Property & {am_item} Retreat",
                f"Leisurely breakfast and unhurried morning enjoying {am_item} at {selected['title']}.",
                f"Open afternoon on-site to read, rest, or take in the {area} surroundings.",
                f"Evening unwind and dinner in {area}.",
            ),
            (
                f"Independent {area} Stroll",
                f"Early tea or coffee on-site before heading out for a self-guided morning walk in {area}.",
                f"Flexible free time — revisit a favorite spot in {area} or enjoy a long local lunch.",
                f"Stargazing or calm night-in at {selected['title']}.",
            ),
            (
                f"Open-Pace {selected['category']} Day",
                f"Flexible morning schedule — sleep in or enjoy {am_item} at {selected['title']}.",
                f"Unstructured afternoon in {area} with time for local crafts, cafés, or scenic rest.",
                f"Golden hour on the property followed by a quiet evening.",
            ),
            (
                f"Slow Living & Local Rhythm in {area}",
                f"Calm morning routine at {selected['title']} overlooking {area}.",
                f"Flexible free time for photography, journaling, or a gentle neighborhood stroll.",
                f"Farewell-style relaxed dinner in {area} and early rest.",
            ),
        )
        t_title, t_morn, t_aft, t_eve = flex_templates[flex_offset % len(flex_templates)]
        return {
            "day": d_num,
            "title": t_title if flex_offset < len(flex_templates) else f"{t_title} (Day {d_num})",
            "morning": t_morn,
            "afternoon": t_aft,
            "evening": t_eve,
        }

    # Try Gemini structured JSON itinerary (supporting modification of existing_itinerary)
    _, compact_stays = trim_conversation_context([], [selected])
    days_plan: list[dict[str, Any]] | None = None
    existing_days_ctx = (
        f"Existing itinerary to modify: {json.dumps(existing_itinerary.get('days'))}\n"
        f"User modification request: {user_text}\n"
        "IMPORTANT: Preserve all unaffected days and unaffected time slots verbatim; apply ONLY the requested modification.\n"
        if can_modify_existing
        else ""
    )
    gemini_itin_raw = await _call_gemini_text(
        f"Stay DB record: {json.dumps(compact_stays[0])}\n"
        f"Trip context: check_in={active_ci}, check_out={active_co}, guests={active_guests}\n"
        f"{existing_days_ctx}"
        f"Create or update a {day_count}-day itinerary as strict JSON: "
        '{"days": [{"day": 1, "title": "...", "morning": "...", "afternoon": "...", "evening": "..."}]}. '
        "Ground every activity strictly in suggested_activities, amenities, highlights, and location from the Stay DB record. "
        "Ensure every day has a distinct title and non-repetitive morning, afternoon, and evening descriptions; "
        "label days beyond verified property activities as flexible/free time without inventing attractions.",
        response_mime_type="application/json",
        max_retries=1,
    )
    if gemini_itin_raw:
        parsed = _extract_json_object(gemini_itin_raw)
        if parsed:
            candidate_days = parsed.get("days")
            if isinstance(candidate_days, list) and len(candidate_days) >= 1:
                cleaned_days = []
                for idx, d in enumerate(candidate_days[:day_count], start=1):
                    if isinstance(d, dict):
                        cleaned_days.append(
                            {
                                "day": int(d.get("day") or idx),
                                "title": str(d.get("title") or f"Day {idx} in {area}"),
                                "morning": str(d.get("morning") or f"Morning in {area}"),
                                "afternoon": str(d.get("afternoon") or f"Explore {area}"),
                                "evening": str(d.get("evening") or f"Evening unwind at {selected['title']}"),
                            }
                        )
                if cleaned_days:
                    # Guarantee requested day_count is preserved even if LLM returns fewer days
                    while len(cleaned_days) < day_count:
                        cleaned_days.append(_build_grounded_day(len(cleaned_days) + 1))
                    days_plan = cleaned_days[:day_count]

    if not days_plan:
        if can_modify_existing:
            days_plan = _apply_deterministic_itinerary_modification(
                existing_itinerary["days"][:day_count], user_text
            )
        else:
            days_plan = [_build_grounded_day(d) for d in range(1, day_count + 1)]

    stay_cur = normalize_currency(selected.get("currency") or "USD")
    stay_src = normalize_price_source(selected.get("price_source") or "demo")
    booking_nights: int | None = None
    active_nights: int | None = None
    if active_ci and active_co:
        try:
            active_nights = max(
                1,
                (date.fromisoformat(str(active_co)) - date.fromisoformat(str(active_ci))).days,
            )
        except ValueError:
            active_nights = None

    draft_matches_active_dates = (
        booking_draft.get("total_price") is not None
        and (
            not active_ci
            or not active_co
            or (
                str(booking_draft.get("check_in") or "") == str(active_ci)
                and str(booking_draft.get("check_out") or "") == str(active_co)
            )
        )
    )
    if draft_matches_active_dates:
        accommodation_cost = int(booking_draft["total_price"])
        accommodation_currency = normalize_currency(booking_draft.get("currency") or stay_cur)
        accommodation_price_source = normalize_price_source(
            booking_draft.get("price_source") or stay_src
        )
        cleaning_fee_val = int(booking_draft.get("cleaning_fee") or 0)
        cleaning_fee_src = normalize_price_source(
            booking_draft.get("cleaning_fee_source") or selected.get("cleaning_fee_source") or "demo"
        )
        service_fee_val = int(booking_draft.get("service_fee") or 0)
        if booking_draft.get("nights") is not None:
            booking_nights = max(1, int(booking_draft["nights"]))
        else:
            booking_nights = active_nights
    else:
        quote_nights = active_nights or day_count
        stay_quote = calculate_single_room_quote(
            nightly_rate=int(selected["price_per_night"]),
            nights=quote_nights,
            stay_currency=stay_cur,
            stay_cleaning_fee_source=selected.get("cleaning_fee_source"),
        )
        accommodation_cost = stay_quote["total_price"]
        accommodation_currency = stay_cur
        accommodation_price_source = stay_src
        cleaning_fee_val = int(stay_quote.get("cleaning_fee") or 0)
        cleaning_fee_src = normalize_price_source(
            stay_quote.get("cleaning_fee_source") or selected.get("cleaning_fee_source") or "demo"
        )
        service_fee_val = int(stay_quote.get("service_fee") or 0)
        if active_nights is not None:
            booking_nights = active_nights

    disp_cur = normalize_currency(state.get("display_currency") or DEFAULT_DISPLAY_CURRENCY)
    local_spend_estimate, local_spend_currency, local_spend_price_source = calculate_itinerary_local_spend(
        day_count, accommodation_currency
    )
    estimated_budget = int(accommodation_cost + local_spend_estimate)

    budget_comparison: dict[str, Any] | None = None
    confirmed_budget_amt = (
        trip_ctx.get("total_budget")
        if trip_ctx.get("total_budget") is not None
        else trip_ctx.get("max_price_per_night")
    )
    if confirmed_budget_amt is not None:
        b_cur = normalize_currency(trip_ctx.get("currency") or disp_cur)
        b_scope = str(trip_ctx.get("budget_scope") or ("per_night" if trip_ctx.get("total_budget") is None else "total_trip"))
        est_in_b_cur, *_ = convert_amount(estimated_budget, accommodation_currency, b_cur)
        accom_in_b_cur, *_ = convert_amount(accommodation_cost, accommodation_currency, b_cur)
        if b_scope in ("accommodation_total", "accommodation_only"):
            compared_val = accom_in_b_cur
        elif b_scope == "per_night":
            compared_val = round(accom_in_b_cur / max(1, booking_nights or day_count))
        else:
            compared_val = est_in_b_cur
        within = compared_val <= int(confirmed_budget_amt)
        budget_comparison = {
            "budget_amount": int(confirmed_budget_amt),
            "budget_currency": b_cur,
            "budget_scope": b_scope,
            "within_budget": within,
            "estimate_in_budget_currency": compared_val,
            "estimate_display_str": f"{format_currency_amount(compared_val, b_cur)} {b_cur}",
            "budget_display_str": f"{format_currency_amount(int(confirmed_budget_amt), b_cur)} {b_cur}",
        }

    prev_saved_id = (
        existing_itinerary.get("saved_itinerary_id")
        if can_modify_existing
        else None
    )
    prev_version = int(existing_itinerary.get("version") or 1) if can_modify_existing else 0
    next_status = "modified" if can_modify_existing else "draft"

    itinerary_payload = {
        "trip_id": trip_id,
        "stay_id": selected["id"],
        "stay_title": selected["title"],
        "location": selected["location"],
        "check_in": active_ci,
        "check_out": active_co,
        "guests": active_guests,
        "days": days_plan,
        "currency": accommodation_currency,
        "booking_nights": booking_nights if booking_nights is not None else len(days_plan),
        "itinerary_days": len(days_plan),
        "cleaning_fee": cleaning_fee_val,
        "cleaning_fee_source": cleaning_fee_src,
        "service_fee": service_fee_val,
        "accommodation_cost": accommodation_cost,
        "accommodation_currency": accommodation_currency,
        "accommodation_price_source": accommodation_price_source,
        "local_spend_estimate": local_spend_estimate,
        "local_spend_currency": local_spend_currency,
        "local_spend_price_source": local_spend_price_source,
        "estimated_budget": estimated_budget,
        "budget_comparison": budget_comparison,
        "accommodation_price_info": build_price_info(
            accommodation_cost,
            accommodation_currency,
            accommodation_price_source,
            display_currency=disp_cur,
        ),
        "local_spend_price_info": build_price_info(
            local_spend_estimate,
            local_spend_currency,
            local_spend_price_source,
            display_currency=disp_cur,
        ),
        "total_price_info": build_price_info(
            estimated_budget,
            accommodation_currency,
            "indicative",
            display_currency=disp_cur,
        ),
        "status": next_status,
        "version": prev_version + 1,
        "saved_itinerary_id": prev_saved_id,
        "approved_at": existing_itinerary.get("approved_at") if prev_saved_id else None,
        "needs_reapproval": bool(prev_saved_id),
    }

    next_plan_q = "itinerary_review"
    if next_status == "modified":
        reapproval_note = (
            " (your previously saved copy is unchanged until you approve this update)"
            if prev_saved_id
            else ""
        )
        reply = (
            f"I've updated your {len(days_plan)}-day itinerary draft for {selected['title']}{reapproval_note}. "
            f"Would you like to make any other changes, or say 'save it' to approve and save?"
        )
    else:
        accom_str = f"{format_currency_amount(accommodation_cost, accommodation_currency)} {accommodation_currency}"
        local_str = f"{format_currency_amount(local_spend_estimate, local_spend_currency)} {local_spend_currency}"
        total_str = f"{format_currency_amount(estimated_budget, accommodation_currency)} {accommodation_currency}"
        accom_nights = booking_nights if booking_nights is not None else len(days_plan)
        accom_label = "booking accommodation" if booking_nights is not None else "estimated accommodation"
        estimate_breakdown = (
            f"{accom_label} ({accom_nights} night{'s' if accom_nights != 1 else ''}): {accom_str} + "
            f"indicative local spend ({len(days_plan)} day{'s' if len(days_plan) != 1 else ''}): {local_str} = "
            f"combined estimate: {total_str}"
        )
        if not _has_known_budget(trip_ctx):
            next_plan_q = "itinerary_review"
            closing_prompt = (
                "If you have a total trip budget in mind, let me know — otherwise, "
                "it isn't saved yet: would you like to modify any day, or say 'save it' to approve and save?"
            )
        elif budget_comparison and budget_comparison.get("within_budget") is False:
            next_plan_q = "itinerary_over_budget_confirm"
            closing_prompt = (
                f"Note: this combined estimate ({budget_comparison['estimate_display_str']}) exceeds your "
                f"confirmed budget ({budget_comparison['budget_display_str']}). "
                "It isn't saved yet — would you like to revise it, or reply 'proceed over budget' to save anyway?"
            )
        elif budget_comparison and budget_comparison.get("budget_scope") in ("accommodation_total", "accommodation_only"):
            next_plan_q = "itinerary_review"
            rem_amt = max(
                0,
                int(budget_comparison["budget_amount"]) - int(budget_comparison["estimate_in_budget_currency"]),
            )
            rem_str = f"{format_currency_amount(rem_amt, budget_comparison['budget_currency'])} {budget_comparison['budget_currency']}"
            closing_prompt = (
                f"Against your {budget_comparison['budget_display_str']} accommodation-only budget, "
                f"accommodation ({budget_comparison['estimate_display_str']}) fits with {rem_str} remaining "
                "(indicative local spend is excluded from this budget comparison). "
                "It isn't saved yet — would you like to modify any day, or say 'save it' to approve and save?"
            )
        else:
            next_plan_q = "itinerary_review"
            closing_prompt = (
                "It isn't saved yet — would you like to modify any day, or say 'save it' to approve and save?"
            )
        reply = (
            f"I've drafted a {len(days_plan)}-day itinerary for {selected['title']} in {selected['location']} "
            f"({estimate_breakdown}). "
            f"{closing_prompt}"
        )

    return {
        "phase": "plan",
        **_sync_context_fields(trip_ctx),
        "selected_stay": selected,
        "itinerary": itinerary_payload,
        "last_question_type": "itinerary_review" if next_status == "modified" else next_plan_q,
        "show_stay_cards": False,
        "assistant_reply": reply,
        "messages": [
            {"role": "user", "content": user_text, "timestamp": _now_iso()},
            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
        ],
    }


async def email_node(state: dict[str, Any]) -> dict[str, Any]:
    """Phase 4: Deterministic dossier rendering and SMTP email dispatch."""
    user_text = (state.get("user_input") or "").strip()
    action_payload = state.get("action_payload") or {}
    booking_draft = state.get("booking_draft") or {}
    selected = state.get("selected_stay")
    itinerary = state.get("itinerary")

    thread_id_str = str(state.get("thread_id", ""))
    thread_owner_id: UUID | None = None
    authenticated_email: str | None = None
    if thread_id_str:
        async with AsyncSessionLocal() as db:
            thread_owner_id = (
                await db.execute(
                    select(AgentThread.user_id).where(
                        AgentThread.thread_id == thread_id_str
                    )
                )
            ).scalar_one_or_none()
            if thread_owner_id is not None:
                authenticated_email = (
                    await db.execute(
                        select(User.email).where(
                            User.id == thread_owner_id,
                            User.deleted_at.is_(None),
                            User.email_verified.is_(True),
                            User.account_status == "active",
                        )
                    )
                ).scalar_one_or_none()

    if thread_owner_id is not None:
        recipient = authenticated_email.strip().lower() if authenticated_email else None
    else:
        em = EMAIL_RE.search(user_text)
        recipient = (
            action_payload.get("recipient_email")
            or (em.group(0).lower() if em else None)
            or booking_draft.get("guest_email")
        )

    if not recipient:
        reply = (
            "Your account does not have a verified email address on file for dossier delivery."
            if thread_owner_id is not None
            else "Please share the recipient email address so I can prepare your Tabi travel report."
        )
        return {
            "phase": "email",
            "email_status": {
                "ready_to_send": False,
                "recipient_email": None,
                "sent": False,
                "mode": "awaiting-recipient",
                "webhook_response": None,
            },
            "assistant_reply": reply,
            "messages": [
                {"role": "user", "content": user_text, "timestamp": _now_iso()},
                {"role": "assistant", "content": reply, "timestamp": _now_iso()},
            ],
        }

    dossier_payload = {
        "stay": selected,
        "booking": booking_draft,
        "itinerary": itinerary,
    }

    email_status = await dispatch_travel_dossier(
        dossier_payload=dossier_payload,
        recipient_email=str(recipient),
        thread_id=thread_id_str,
        itinerary_id=(itinerary or {}).get("saved_itinerary_id") if isinstance(itinerary, dict) else None,
        owner_user_id=thread_owner_id,
    )

    stay_title = selected["title"] if selected else "your stay"
    if email_status.get("sent"):
        reply = (
            f"Your Tabi travel dossier for {stay_title} has been delivered to "
            f"{recipient} via email."
        )
    else:
        reply = (
            f"Your Tabi travel dossier for {stay_title} is formatted and queued for "
            f"{recipient} (mode: {email_status.get('mode', 'queued-fallback')})."
        )

    return {
        "phase": "email",
        "email_status": email_status,
        "assistant_reply": reply,
        "messages": [
            {"role": "user", "content": user_text, "timestamp": _now_iso()},
            {"role": "assistant", "content": reply, "timestamp": _now_iso()},
        ],
    }
