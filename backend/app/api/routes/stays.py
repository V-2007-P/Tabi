from datetime import date
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import Float, Text, and_, case, cast, exists, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_optional_user
from app.db.models import Booking, BookingRoom, RoomType, Stay, User
from app.db.session import get_db
from app.schemas.stay import (
    AvailabilityResponse,
    ConflictingRange,
    PriceInfoOut,
    PricePreviewRequest,
    PricePreviewResponse,
    RoomPricePreviewItemOut,
    RoomTypeAvailabilityOut,
    SortOption,
    StayListResponse,
    StayOut,
    StaySearchRequest,
    StaySearchResponse,
    StaySearchResultItem,
)
from app.services.embeddings import embed_text_with_mode
from app.services.pricing_service import (
    CurrencyConsistencyError,
    DEFAULT_DISPLAY_CURRENCY,
    build_price_info,
    calculate_multi_room_breakdown,
    calculate_service_fee,
    calculate_single_room_quote,
    convert_amount,
    format_currency_amount,
    normalize_currency,
    normalize_price_source,
    validate_stay_room_currencies,
)

router = APIRouter(prefix="/stays", tags=["stays"])

CLEANING_FEE_USD = 45
SERVICE_FEE_RATE = 0.08


def _resolve_display_currency(
    requested_currency: str | None,
    current_user: User | None,
) -> str:
    if requested_currency and requested_currency.strip():
        return normalize_currency(requested_currency)
    if current_user is not None and getattr(current_user, "preferred_currency", None):
        return normalize_currency(current_user.preferred_currency, default=DEFAULT_DISPLAY_CURRENCY)
    return DEFAULT_DISPLAY_CURRENCY


def _serialize_stay_out(stay: Stay, display_currency: str) -> StayOut:
    out = StayOut.model_validate(stay)
    out.currency = normalize_currency(getattr(stay, "currency", "USD"))
    out.price_source = normalize_price_source(getattr(stay, "price_source", "demo"))
    out.cleaning_fee_source = normalize_price_source(getattr(stay, "cleaning_fee_source", "demo"))
    out.price_info = PriceInfoOut(
        **build_price_info(
            stay.price_per_night,
            out.currency,
            out.price_source,
            display_currency=display_currency,
        )
    )
    return out


async def _get_stay_by_slug_or_id(db: AsyncSession, slug_or_id: str) -> Stay | None:
    stmt = select(Stay).where(
        or_(Stay.slug == slug_or_id, Stay.id == slug_or_id),
        Stay.archived_at.is_(None),
        Stay.listing_status == "published",
    )
    res = await db.execute(stmt)
    return res.scalar_one_or_none()


@router.get("", response_model=StayListResponse)
async def list_stays(
    category: str | None = Query(default=None, description="All, Beach, Alpine, or City"),
    q: str | None = Query(default=None, description="Search title, location, summary, amenities, vibe_tags"),
    min_price: int | None = Query(default=None, ge=0),
    max_price: int | None = Query(default=None, ge=0),
    currency: str | None = Query(default=None, min_length=3, max_length=8),
    guests: int | None = Query(default=None, ge=1),
    sort: SortOption = Query(default="recommended"),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> StayListResponse:
    stmt = select(Stay)
    filters = [
        Stay.archived_at.is_(None),
        Stay.listing_status == "published",
    ]
    display_currency = _resolve_display_currency(currency, current_user)
    explicit_filter_currency = normalize_currency(currency) if currency else None

    if category and category.lower() != "all":
        filters.append(Stay.category.ilike(category.strip()))

    cleaned_q = q.strip() if q else ""
    if cleaned_q:
        pattern = f"%{cleaned_q}%"
        filters.append(
            or_(
                Stay.title.ilike(pattern),
                Stay.location.ilike(pattern),
                Stay.summary.ilike(pattern),
                Stay.badge.ilike(pattern),
                cast(Stay.amenities, Text).ilike(pattern),
                cast(Stay.vibe_tags, Text).ilike(pattern),
            )
        )

    if explicit_filter_currency is None:
        if min_price is not None:
            filters.append(Stay.price_per_night >= min_price)
        if max_price is not None:
            filters.append(Stay.price_per_night <= max_price)
    if guests is not None:
        filters.append(Stay.max_guests >= guests)

    if filters:
        stmt = stmt.where(and_(*filters))

    if sort == "price_asc":
        stmt = stmt.order_by(Stay.price_per_night.asc(), Stay.id.asc())
    elif sort == "price_desc":
        stmt = stmt.order_by(Stay.price_per_night.desc(), Stay.id.asc())
    elif sort == "rating_desc":
        stmt = stmt.order_by(Stay.rating.desc(), Stay.review_count.desc(), Stay.id.asc())
    else:
        stmt = stmt.order_by(Stay.id.asc())

    res = await db.execute(stmt)
    stays = list(res.scalars().all())

    if explicit_filter_currency is not None and (min_price is not None or max_price is not None):
        filtered_stays: list[Stay] = []
        for s in stays:
            disp_amt, _ = convert_amount(s.price_per_night, s.currency, explicit_filter_currency)
            if min_price is not None and disp_amt < min_price:
                continue
            if max_price is not None and disp_amt > max_price:
                continue
            filtered_stays.append(s)
        stays = filtered_stays

    return StayListResponse(
        items=[_serialize_stay_out(stay, display_currency) for stay in stays],
        total=len(stays),
        category=category,
        q=cleaned_q or None,
        sort=sort,
    )


STOPWORDS = {
    "a", "an", "the", "for", "with", "in", "on", "at", "to", "of",
    "and", "or", "under", "over", "near", "stay", "stays", "me", "find",
}


def _extract_query_keywords(query_text: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9-]+", query_text.lower())
    return [t for t in dict.fromkeys(tokens) if len(t) >= 3 and t not in STOPWORDS][:10]


@router.post("/search", response_model=StaySearchResponse)
async def hybrid_search_stays(
    payload: StaySearchRequest,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> StaySearchResponse:
    query_vec, mode = await embed_text_with_mode(payload.query)
    keywords = _extract_query_keywords(payload.query)
    display_currency = _resolve_display_currency(payload.currency, current_user)
    explicit_filter_currency = normalize_currency(payload.currency) if payload.currency else None

    filters = [
        Stay.embedding.is_not(None),
        Stay.embedding_provider == mode,
    ]

    if payload.category and payload.category.lower() != "all":
        filters.append(Stay.category.ilike(payload.category.strip()))
    if explicit_filter_currency is None:
        if payload.min_price is not None:
            filters.append(Stay.price_per_night >= payload.min_price)
        if payload.max_price is not None:
            filters.append(Stay.price_per_night <= payload.max_price)
    if payload.guests is not None:
        filters.append(Stay.max_guests >= payload.guests)

    if payload.check_in and payload.check_out:
        overlapping_booking = exists(
            select(Booking.id).where(
                Booking.stay_id == Stay.id,
                Booking.status != "cancelled",
                Booking.check_in < payload.check_out,
                Booking.check_out > payload.check_in,
            )
        )
        filters.append(~overlapping_booking)

    cosine_sim = (literal(1.0) - Stay.embedding.cosine_distance(query_vec)).label(
        "cosine_sim"
    )

    # Lightweight SQL lexical keyword boost across title, location, badge, summary, vibe_tags, and amenities
    lexical_terms = []
    for kw in keywords:
        pattern = f"%{kw}%"
        lexical_terms.append(
            case(
                (
                    or_(
                        Stay.title.ilike(pattern),
                        Stay.location.ilike(pattern),
                        Stay.badge.ilike(pattern),
                    ),
                    literal(0.12),
                ),
                (
                    or_(
                        Stay.summary.ilike(pattern),
                        cast(Stay.vibe_tags, Text).ilike(pattern),
                        cast(Stay.amenities, Text).ilike(pattern),
                    ),
                    literal(0.06),
                ),
                else_=literal(0.0),
            )
        )

    lexical_boost = (
        sum(lexical_terms, start=literal(0.0, type_=Float))
        if lexical_terms
        else literal(0.0, type_=Float)
    ).label("lexical_boost")

    hybrid_score = (cosine_sim + lexical_boost).label("hybrid_score")

    stmt = (
        select(Stay, cosine_sim, lexical_boost, hybrid_score)
        .where(and_(*filters))
        .order_by(hybrid_score.desc(), Stay.rating.desc(), Stay.id.asc())
        .limit(payload.limit)
    )

    res = await db.execute(stmt)
    rows = res.all()

    # Fallback to SQL + lexical ranking if provider migration is partial (zero vector rows for active mode)
    if not rows:
        sql_only_filters = [f for f in filters if "embedding" not in str(f)]
        fallback_stmt = (
            select(
                Stay,
                literal(0.0, type_=Float).label("cosine_sim"),
                lexical_boost,
                lexical_boost.label("hybrid_score"),
            )
            .where(and_(*sql_only_filters) if sql_only_filters else literal(True))
            .order_by(lexical_boost.desc(), Stay.rating.desc(), Stay.id.asc())
            .limit(payload.limit)
        )
        res = await db.execute(fallback_stmt)
        rows = res.all()

    results: list[StaySearchResultItem] = []
    for stay, cos_val, _lex_val, hyb_val in rows:
        if explicit_filter_currency is not None and (payload.min_price is not None or payload.max_price is not None):
            disp_amt, _ = convert_amount(stay.price_per_night, stay.currency, explicit_filter_currency)
            if payload.min_price is not None and disp_amt < payload.min_price:
                continue
            if payload.max_price is not None and disp_amt > payload.max_price:
                continue

        clamped_score = round(max(0.0, min(1.0, float(hyb_val))), 4)
        reasons: list[str] = []

        if payload.category and payload.category.lower() != "all":
            reasons.append(f"Category: {stay.category}")
        if payload.max_price is not None:
            budget_cur = explicit_filter_currency or stay.currency
            reasons.append(
                f"Within budget ({format_currency_amount(stay.price_per_night, stay.currency)}/night <= {format_currency_amount(payload.max_price, budget_cur)})"
            )
        if payload.check_in and payload.check_out:
            reasons.append("Available for selected dates")

        searchable_blob = " ".join(
            [
                stay.title,
                stay.location,
                " ".join(str(t) for t in (stay.vibe_tags or [])),
                " ".join(str(a) for a in (stay.amenities or [])),
            ]
        ).lower()
        matched_kws = [kw for kw in keywords if kw in searchable_blob]
        if matched_kws:
            reasons.append(f"Keyword match: {', '.join(matched_kws[:4])}")

        reasons.append(f"Semantic similarity: {round(float(cos_val), 3)}")

        results.append(
            StaySearchResultItem(
                stay=_serialize_stay_out(stay, display_currency),
                similarity_score=clamped_score,
                match_reasons=reasons,
            )
        )

    return StaySearchResponse(
        query=payload.query,
        mode=mode,
        total=len(results),
        results=results,
    )


@router.get("/{slug}", response_model=StayOut)
async def get_stay(
    slug: str,
    currency: str | None = Query(default=None, min_length=3, max_length=8),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> StayOut:
    stay = await _get_stay_by_slug_or_id(db, slug)
    if not stay:
        raise HTTPException(status_code=404, detail=f"Stay '{slug}' not found")
    display_currency = _resolve_display_currency(currency, current_user)
    return _serialize_stay_out(stay, display_currency)


@router.get("/{slug}/availability", response_model=AvailabilityResponse)
async def check_stay_availability(
    slug: str,
    check_in: date = Query(..., description="Check-in date (YYYY-MM-DD)"),
    check_out: date = Query(..., description="Check-out date (YYYY-MM-DD)"),
    currency: str | None = Query(default=None, min_length=3, max_length=8),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> AvailabilityResponse:
    if check_out <= check_in:
        raise HTTPException(
            status_code=400,
            detail="check_out must be after check_in",
        )

    stay = await _get_stay_by_slug_or_id(db, slug)
    if not stay:
        raise HTTPException(status_code=404, detail=f"Stay '{slug}' not found")

    overlap_stmt = (
        select(Booking)
        .where(
            Booking.stay_id == stay.id,
            Booking.status != "cancelled",
            Booking.check_in < check_out,
            Booking.check_out > check_in,
        )
        .order_by(Booking.check_in.asc())
    )
    overlap_res = await db.execute(overlap_stmt)
    conflicts = list(overlap_res.scalars().all())

    nights = (check_out - check_in).days

    rt_stmt = (
        select(RoomType)
        .where(RoomType.stay_id == stay.id)
        .order_by(RoomType.is_entire_property.desc(), RoomType.price_per_night.asc(), RoomType.id.asc())
    )
    room_types = list((await db.execute(rt_stmt)).scalars().all())
    stay_currency = normalize_currency(getattr(stay, "currency", "USD"))
    stay_price_source = normalize_price_source(getattr(stay, "price_source", "demo"))
    try:
        validate_stay_room_currencies(
            stay_currency,
            [getattr(rt, "currency", stay_currency) for rt in room_types],
            stay_id=stay.id,
        )
    except CurrencyConsistencyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    display_currency = _resolve_display_currency(currency, current_user)

    booked_rows = (
        await db.execute(
            select(BookingRoom.room_type_id, func.coalesce(func.sum(BookingRoom.units_booked), 0))
            .join(Booking, BookingRoom.booking_id == Booking.id)
            .where(
                Booking.stay_id == stay.id,
                Booking.status != "cancelled",
                Booking.check_in < check_out,
                Booking.check_out > check_in,
            )
            .group_by(BookingRoom.room_type_id)
        )
    ).all()
    booked_by_rt: dict[str, int] = {str(rt_id): int(total) for rt_id, total in booked_rows}

    has_entire_booked = any(
        booked_by_rt.get(rt.id, 0) > 0 for rt in room_types if rt.is_entire_property
    )
    has_individual_booked = any(
        booked_by_rt.get(rt.id, 0) > 0 for rt in room_types if not rt.is_entire_property
    )

    room_type_items: list[RoomTypeAvailabilityOut] = []
    for rt in room_types:
        booked_units = booked_by_rt.get(rt.id, 0)
        if has_entire_booked or (rt.is_entire_property and has_individual_booked):
            avail_units = 0
        else:
            avail_units = max(0, rt.total_units - booked_units)

        rt_quote = calculate_single_room_quote(
            nightly_rate=rt.price_per_night,
            nights=nights,
            stay_currency=stay_currency,
            cleaning_fee_override=getattr(stay, "cleaning_fee_override", None),
            stay_cleaning_fee_source=getattr(stay, "cleaning_fee_source", None),
        )
        rt_source = normalize_price_source(getattr(rt, "price_source", stay_price_source))
        room_type_items.append(
            RoomTypeAvailabilityOut(
                room_type_id=rt.id,
                slug=rt.slug,
                name=rt.name,
                description=rt.description,
                is_entire_property=rt.is_entire_property,
                max_guests=rt.max_guests,
                total_units=rt.total_units,
                booked_units=booked_units,
                available_units=avail_units,
                price_per_night=rt.price_per_night,
                currency=stay_currency,
                price_source=rt_source,
                price_info=PriceInfoOut(
                    **build_price_info(
                        rt.price_per_night,
                        stay_currency,
                        rt_source,
                        display_currency=display_currency,
                    )
                ),
                subtotal=rt_quote["subtotal"],
                cleaning_fee=rt_quote["cleaning_fee"],
                cleaning_fee_source=rt_quote["cleaning_fee_source"],
                service_fee=rt_quote["service_fee"],
                tax_amount=rt_quote["tax_amount"],
                total_price=rt_quote["total_price"],
                total_price_info=PriceInfoOut(
                    **build_price_info(
                        rt_quote["total_price"],
                        stay_currency,
                        rt_source,
                        display_currency=display_currency,
                    )
                ),
                amenities=list(rt.amenities or []),
            )
        )

    if room_type_items:
        overall_available = any(item.available_units >= 1 for item in room_type_items)
        avail_items = [item for item in room_type_items if item.available_units >= 1]
        chosen_item = min(
            avail_items if avail_items else room_type_items,
            key=lambda i: i.price_per_night,
        )
        base_rate = chosen_item.price_per_night
        headline_source = chosen_item.price_source
    else:
        overall_available = len(conflicts) == 0
        base_rate = stay.price_per_night
        headline_source = stay_price_source

    base_quote = calculate_single_room_quote(
        nightly_rate=base_rate,
        nights=nights,
        stay_currency=stay_currency,
        cleaning_fee_override=getattr(stay, "cleaning_fee_override", None),
        stay_cleaning_fee_source=getattr(stay, "cleaning_fee_source", None),
    )

    return AvailabilityResponse(
        available=overall_available,
        stay_slug=stay.slug,
        check_in=check_in,
        check_out=check_out,
        nights=nights,
        nightly_rate=base_rate,
        currency=stay_currency,
        price_source=headline_source,
        cleaning_fee=base_quote["cleaning_fee"],
        cleaning_fee_source=base_quote["cleaning_fee_source"],
        service_fee=base_quote["service_fee"],
        tax_amount=base_quote["tax_amount"],
        total_price=base_quote["total_price"],
        nightly_rate_info=PriceInfoOut(
            **build_price_info(
                base_rate,
                stay_currency,
                headline_source,
                display_currency=display_currency,
            )
        ),
        total_price_info=PriceInfoOut(
            **build_price_info(
                base_quote["total_price"],
                stay_currency,
                headline_source,
                display_currency=display_currency,
            )
        ),
        conflicting_ranges=[
            ConflictingRange(
                check_in=b.check_in,
                check_out=b.check_out,
                status=b.status,
            )
            for b in conflicts
        ],
        room_types=room_type_items,
    )


@router.post("/{slug}/price-preview", response_model=PricePreviewResponse)
async def preview_stay_price(
    slug: str,
    payload: PricePreviewRequest,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> PricePreviewResponse:
    stay = await _get_stay_by_slug_or_id(db, slug)
    if not stay:
        raise HTTPException(status_code=404, detail=f"Stay '{slug}' not found")

    rt_ids = [item.room_type_id for item in payload.room_selections]
    if len(rt_ids) != len(set(rt_ids)):
        raise HTTPException(status_code=400, detail="Duplicate room_type_id in room_selections")

    rt_rows = (
        await db.execute(
            select(RoomType).where(
                RoomType.stay_id == stay.id,
                RoomType.id.in_(rt_ids),
            )
        )
    ).scalars().all()
    rt_map = {str(rt.id): rt for rt in rt_rows}
    if len(rt_map) != len(rt_ids):
        missing = [rid for rid in rt_ids if rid not in rt_map]
        raise HTTPException(
            status_code=404,
            detail=f"Room type(s) not found for stay '{stay.slug}': {', '.join(missing)}",
        )

    nights = (payload.check_out - payload.check_in).days
    display_currency = _resolve_display_currency(payload.currency, current_user)
    resolved = [
        (rt_map[item.room_type_id], item.units, item.guests_allocated)
        for item in payload.room_selections
    ]
    try:
        breakdown = calculate_multi_room_breakdown(
            stay=stay,
            room_selections=resolved,
            nights=nights,
            display_currency=display_currency,
        )
    except CurrencyConsistencyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    return PricePreviewResponse(
        stay_slug=breakdown["stay_slug"],
        nights=breakdown["nights"],
        currency=breakdown["currency"],
        price_source=breakdown["price_source"],
        rooms=[RoomPricePreviewItemOut(**r) for r in breakdown["rooms"]],
        subtotal=breakdown["subtotal"],
        cleaning_fee=breakdown["cleaning_fee"],
        cleaning_fee_source=breakdown["cleaning_fee_source"],
        service_fee=breakdown["service_fee"],
        tax_amount=breakdown["tax_amount"],
        total_price=breakdown["total_price"],
        subtotal_price_info=PriceInfoOut(**breakdown["subtotal_price_info"]),
        cleaning_fee_price_info=PriceInfoOut(**breakdown["cleaning_fee_price_info"]),
        service_fee_price_info=PriceInfoOut(**breakdown["service_fee_price_info"]),
        total_price_info=PriceInfoOut(**breakdown["total_price_info"]),
    )
