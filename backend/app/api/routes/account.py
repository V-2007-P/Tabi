"""Authenticated user-scoped account routes (profile, preferences, account deletion)."""

from datetime import datetime, timezone
import uuid
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.auth import (
    clear_session_cookie,
    get_current_verified_user,
    revoke_all_user_sessions,
    verify_password,
)
from app.core.rate_limit import enforce_auth_rate_limit
from app.db.models import AgentThread, Booking, Itinerary, Stay, User, Wishlist
from app.db.session import get_db
from app.schemas.account import (
    DEFAULT_USER_PREFERENCES,
    AccountDeleteRequest,
    AccountDeleteResponse,
    PreferencesUpdateRequest,
    ProfileUpdateRequest,
    UserPreferencesOut,
    WishlistClearResponse,
    WishlistItemOut,
    WishlistListResponse,
    WishlistMutationResponse,
)
from app.api.routes.auth import _to_user_out as _auth_to_user_out
from app.schemas.auth import UserOut
from app.schemas.stay import PriceInfoOut
from app.schemas.booking import BookingListResponse, BookingOut
from app.schemas.itinerary import (
    ItineraryCreateRequest,
    ItineraryDeleteResponse,
    ItineraryListResponse,
    ItineraryOut,
    ItineraryStaySummary,
    ItineraryUpdateRequest,
)
from app.services.booking_service import to_booking_out
from app.services.pricing_service import build_price_info, normalize_currency, normalize_price_source

router = APIRouter(prefix="/account", tags=["account"])


def _to_user_out(user: User) -> UserOut:
    return _auth_to_user_out(user)


def _merge_preferences(raw_prefs: dict | None) -> UserPreferencesOut:
    merged = dict(DEFAULT_USER_PREFERENCES)
    if isinstance(raw_prefs, dict):
        for key in DEFAULT_USER_PREFERENCES:
            val = raw_prefs.get(key)
            if isinstance(val, bool):
                merged[key] = val
    return UserPreferencesOut(**merged)


@router.patch("/profile", response_model=UserOut)
async def update_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> UserOut:
    user_row = (
        await db.execute(
            select(User)
            .where(User.id == current_user.id, User.deleted_at.is_(None))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if user_row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    fields = payload.model_fields_set
    if "full_name" in fields and payload.full_name is not None:
        user_row.full_name = payload.full_name
    if "phone" in fields:
        user_row.phone = payload.phone or None
    if "country" in fields and payload.country is not None:
        user_row.country = payload.country
    if "preferred_currency" in fields and payload.preferred_currency is not None:
        user_row.preferred_currency = payload.preferred_currency

    await db.commit()
    await db.refresh(user_row)
    return _to_user_out(user_row)


@router.get("/preferences", response_model=UserPreferencesOut)
async def get_preferences(
    current_user: User = Depends(get_current_verified_user),
) -> UserPreferencesOut:
    return _merge_preferences(current_user.preferences)


@router.patch("/preferences", response_model=UserPreferencesOut)
async def update_preferences(
    payload: PreferencesUpdateRequest,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> UserPreferencesOut:
    user_row = (
        await db.execute(
            select(User)
            .where(User.id == current_user.id, User.deleted_at.is_(None))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if user_row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    current_merged = _merge_preferences(user_row.preferences).model_dump()
    for key in payload.model_fields_set:
        val = getattr(payload, key)
        if isinstance(val, bool):
            current_merged[key] = val

    user_row.preferences = current_merged
    await db.commit()
    await db.refresh(user_row)
    return _merge_preferences(user_row.preferences)


@router.delete("", response_model=AccountDeleteResponse)
async def delete_account(
    payload: AccountDeleteRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> AccountDeleteResponse:
    await enforce_auth_rate_limit(
        request,
        scope="account_delete",
        identifier=str(current_user.id),
    )

    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Incorrect password. Account deletion cancelled.",
        )

    user_row = (
        await db.execute(
            select(User)
            .where(User.id == current_user.id, User.deleted_at.is_(None))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if user_row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    user_row.deleted_at = datetime.now(timezone.utc)
    user_row.account_status = "deleted"
    await revoke_all_user_sessions(db, user_row.id)
    await db.commit()

    clear_session_cookie(response)
    return AccountDeleteResponse(
        deleted=True,
        message="Your account has been deleted and all active sessions have been signed out.",
    )


def _to_wishlist_item_out(
    wishlist_row: Wishlist,
    stay: Stay,
    *,
    display_currency: str | None = None,
) -> WishlistItemOut:
    images = stay.images if isinstance(stay.images, dict) else {}
    hero = str(images.get("hero") or "")
    if not hero:
        gallery = images.get("gallery")
        if isinstance(gallery, list) and gallery:
            hero = str(gallery[0] or "")
    stay_currency = normalize_currency(getattr(stay, "currency", "USD"))
    stay_price_source = normalize_price_source(getattr(stay, "price_source", "demo"))
    disp_cur = display_currency or stay_currency
    return WishlistItemOut(
        stay_id=stay.id,
        slug=stay.slug,
        title=stay.title,
        location=stay.location,
        category=stay.category,
        badge=stay.badge,
        price_per_night=stay.price_per_night,
        currency=stay_currency,
        price_source=stay_price_source,
        price_info=PriceInfoOut(
            **build_price_info(
                stay.price_per_night,
                stay_currency,
                stay_price_source,
                display_currency=disp_cur,
            )
        ),
        rating=float(stay.rating),
        review_count=stay.review_count,
        hero_image=hero,
        saved_at=wishlist_row.created_at,
    )


async def _count_user_wishlist(db: AsyncSession, user_id) -> int:
    res = await db.execute(
        select(func.count()).select_from(Wishlist).where(Wishlist.user_id == user_id)
    )
    return int(res.scalar_one() or 0)


@router.get("/wishlist", response_model=WishlistListResponse)
async def list_wishlist(
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> WishlistListResponse:
    stmt = (
        select(Wishlist, Stay)
        .join(Stay, Wishlist.stay_id == Stay.id)
        .where(Wishlist.user_id == current_user.id)
        .order_by(Wishlist.created_at.desc())
    )
    rows = (await db.execute(stmt)).all()
    items = [
        _to_wishlist_item_out(
            w, s, display_currency=current_user.preferred_currency
        )
        for w, s in rows
    ]
    return WishlistListResponse(
        items=items,
        stay_ids=[item.stay_id for item in items],
        count=len(items),
    )


@router.post("/wishlist/{stay_id}", response_model=WishlistMutationResponse)
async def add_wishlist_item(
    stay_id: str,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> WishlistMutationResponse:
    stay = (
        await db.execute(select(Stay).where(Stay.id == stay_id))
    ).scalar_one_or_none()
    if stay is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stay not found.",
        )

    stmt = (
        pg_insert(Wishlist)
        .values(user_id=current_user.id, stay_id=stay.id)
        .on_conflict_do_nothing(index_elements=["user_id", "stay_id"])
    )
    await db.execute(stmt)
    await db.commit()
    count = await _count_user_wishlist(db, current_user.id)
    return WishlistMutationResponse(stay_id=stay.id, saved=True, count=count)


@router.delete("/wishlist/{stay_id}", response_model=WishlistMutationResponse)
async def remove_wishlist_item(
    stay_id: str,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> WishlistMutationResponse:
    stay = (
        await db.execute(select(Stay).where(Stay.id == stay_id))
    ).scalar_one_or_none()
    if stay is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stay not found.",
        )

    await db.execute(
        delete(Wishlist).where(
            Wishlist.user_id == current_user.id,
            Wishlist.stay_id == stay.id,
        )
    )
    await db.commit()
    count = await _count_user_wishlist(db, current_user.id)
    return WishlistMutationResponse(stay_id=stay.id, saved=False, count=count)


@router.delete("/wishlist", response_model=WishlistClearResponse)
async def clear_wishlist(
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> WishlistClearResponse:
    res = await db.execute(
        delete(Wishlist).where(Wishlist.user_id == current_user.id)
    )
    await db.commit()
    return WishlistClearResponse(
        cleared=True,
        deleted_count=int(getattr(res, "rowcount", 0) or 0),
    )


@router.get("/bookings", response_model=BookingListResponse)
async def list_account_bookings(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> BookingListResponse:
    total = int(
        (
            await db.execute(
                select(func.count())
                .select_from(Booking)
                .where(Booking.user_id == current_user.id)
            )
        ).scalar_one()
        or 0
    )
    rows = (
        await db.execute(
            select(Booking, Stay)
            .join(Stay, Stay.id == Booking.stay_id)
            .options(selectinload(Booking.rooms))
            .where(Booking.user_id == current_user.id)
            .order_by(Booking.created_at.desc(), Booking.id.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()
    items = [
        to_booking_out(
            booking,
            stay,
            booking.rooms,
            display_currency=current_user.preferred_currency,
        )
        for booking, stay in rows
    ]
    return BookingListResponse(items=items, total=total)


@router.get("/bookings/{booking_id}", response_model=BookingOut)
async def get_account_booking(
    booking_id: UUID,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> BookingOut:
    row = (
        await db.execute(
            select(Booking, Stay)
            .join(Stay, Stay.id == Booking.stay_id)
            .options(selectinload(Booking.rooms))
            .where(Booking.id == booking_id, Booking.user_id == current_user.id)
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )
    booking, stay = row
    return to_booking_out(
        booking,
        stay,
        booking.rooms,
        display_currency=current_user.preferred_currency,
    )


@router.patch("/bookings/{booking_id}/cancel", response_model=BookingOut)
async def cancel_account_booking(
    booking_id: UUID,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = (
        await db.execute(
            select(Booking)
            .options(selectinload(Booking.rooms))
            .where(Booking.id == booking_id, Booking.user_id == current_user.id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if booking is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking not found.",
        )

    stay = (
        await db.execute(select(Stay).where(Stay.id == booking.stay_id))
    ).scalar_one_or_none()

    if booking.status != "cancelled":
        booking.status = "cancelled"
    booking.recovery_token_enc = None
    booking.recovery_secret_hash = None
    booking.recovery_expires_at = None
    await db.commit()
    await db.refresh(booking)
    return to_booking_out(
        booking,
        stay,
        booking.rooms,
        display_currency=current_user.preferred_currency,
    )


def _to_itinerary_out(
    itinerary: Itinerary,
    stay: Stay | None,
    *,
    display_currency: str | None = None,
) -> ItineraryOut:
    stay_summary = (
        ItineraryStaySummary(
            id=stay.id,
            slug=stay.slug,
            title=stay.title,
            location=stay.location,
            hero_image=str((stay.images or {}).get("hero") or ""),
            price_per_night=stay.price_per_night,
        )
        if stay is not None
        else None
    )
    days_list = itinerary.days if isinstance(itinerary.days, list) else []
    it_cur = normalize_currency(getattr(itinerary, "currency", "USD"))
    acc_cost = getattr(itinerary, "accommodation_cost", None)
    acc_cur = normalize_currency(getattr(itinerary, "accommodation_currency", None) or it_cur)
    acc_src = normalize_price_source(getattr(itinerary, "accommodation_price_source", "demo"))
    loc_est = getattr(itinerary, "local_spend_estimate", None)
    loc_cur = normalize_currency(getattr(itinerary, "local_spend_currency", None) or it_cur)
    loc_src = normalize_price_source(getattr(itinerary, "local_spend_price_source", "indicative"), default="indicative")
    disp_cur = display_currency or it_cur
    return ItineraryOut(
        id=itinerary.id,
        stay_id=itinerary.stay_id,
        booking_id=itinerary.booking_id,
        thread_id=itinerary.thread_id,
        title=itinerary.title,
        check_in=itinerary.check_in,
        check_out=itinerary.check_out,
        travellers=itinerary.travellers,
        summary=itinerary.summary,
        days=days_list,
        estimated_budget=itinerary.estimated_budget,
        currency=it_cur,
        accommodation_cost=acc_cost,
        accommodation_currency=getattr(itinerary, "accommodation_currency", None),
        accommodation_price_source=acc_src,
        local_spend_estimate=loc_est,
        local_spend_currency=getattr(itinerary, "local_spend_currency", None),
        local_spend_price_source=loc_src,
        accommodation_price_info=(
            build_price_info(acc_cost, acc_cur, acc_src, display_currency=disp_cur)
            if acc_cost is not None
            else None
        ),
        local_spend_price_info=(
            build_price_info(loc_est, loc_cur, loc_src, display_currency=disp_cur)
            if loc_est is not None
            else None
        ),
        total_price_info=build_price_info(
            itinerary.estimated_budget,
            it_cur,
            acc_src if loc_est is None else "indicative",
            display_currency=disp_cur,
        ),
        email_sent=itinerary.email_sent,
        created_at=itinerary.created_at,
        updated_at=itinerary.updated_at,
        stay=stay_summary,
    )


@router.get("/itineraries", response_model=ItineraryListResponse)
async def list_account_itineraries(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> ItineraryListResponse:
    total = int(
        (
            await db.execute(
                select(func.count())
                .select_from(Itinerary)
                .where(
                    Itinerary.user_id == current_user.id,
                    Itinerary.archived_at.is_(None),
                )
            )
        ).scalar_one()
        or 0
    )
    rows = (
        await db.execute(
            select(Itinerary, Stay)
            .join(Stay, Stay.id == Itinerary.stay_id)
            .where(
                Itinerary.user_id == current_user.id,
                Itinerary.archived_at.is_(None),
            )
            .order_by(Itinerary.updated_at.desc(), Itinerary.id.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()
    return ItineraryListResponse(
        items=[
            _to_itinerary_out(
                it, st, display_currency=current_user.preferred_currency
            )
            for it, st in rows
        ],
        total=total,
    )


@router.get("/itineraries/{itinerary_id}", response_model=ItineraryOut)
async def get_account_itinerary(
    itinerary_id: UUID,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> ItineraryOut:
    row = (
        await db.execute(
            select(Itinerary, Stay)
            .join(Stay, Stay.id == Itinerary.stay_id)
            .where(
                Itinerary.id == itinerary_id,
                Itinerary.user_id == current_user.id,
            )
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Itinerary not found.",
        )
    return _to_itinerary_out(
        row[0], row[1], display_currency=current_user.preferred_currency
    )


@router.post(
    "/itineraries",
    response_model=ItineraryOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_account_itinerary(
    payload: ItineraryCreateRequest,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> ItineraryOut:
    stay = (
        await db.execute(select(Stay).where(Stay.id == payload.stay_id))
    ).scalar_one_or_none()
    if stay is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stay not found.",
        )

    if payload.booking_id is not None:
        owned_booking = (
            await db.execute(
                select(Booking.id).where(
                    Booking.id == payload.booking_id,
                    Booking.user_id == current_user.id,
                )
            )
        ).scalar_one_or_none()
        if owned_booking is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found.",
            )

    if payload.thread_id is not None:
        owned_thread = (
            await db.execute(
                select(AgentThread.thread_id).where(
                    AgentThread.thread_id == payload.thread_id,
                    AgentThread.user_id == current_user.id,
                )
            )
        ).scalar_one_or_none()
        if owned_thread is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Thread not found.",
            )

    itinerary = Itinerary(
        id=uuid.uuid4(),
        user_id=current_user.id,
        stay_id=stay.id,
        booking_id=payload.booking_id,
        thread_id=payload.thread_id,
        title=payload.title,
        check_in=payload.check_in,
        check_out=payload.check_out,
        travellers=payload.travellers,
        summary=payload.summary,
        days=[d.model_dump() for d in payload.days],
        estimated_budget=payload.estimated_budget,
        currency=normalize_currency(payload.currency),
        accommodation_cost=payload.accommodation_cost,
        accommodation_currency=(
            normalize_currency(payload.accommodation_currency)
            if payload.accommodation_currency
            else None
        ),
        accommodation_price_source=normalize_price_source(payload.accommodation_price_source),
        local_spend_estimate=payload.local_spend_estimate,
        local_spend_currency=(
            normalize_currency(payload.local_spend_currency)
            if payload.local_spend_currency
            else None
        ),
        local_spend_price_source=normalize_price_source(
            payload.local_spend_price_source, default="indicative"
        ),
        email_sent=False,
    )
    db.add(itinerary)
    await db.commit()
    await db.refresh(itinerary)
    return _to_itinerary_out(
        itinerary, stay, display_currency=current_user.preferred_currency
    )


@router.patch("/itineraries/{itinerary_id}", response_model=ItineraryOut)
async def update_account_itinerary(
    itinerary_id: UUID,
    payload: ItineraryUpdateRequest,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> ItineraryOut:
    itinerary = (
        await db.execute(
            select(Itinerary)
            .where(
                Itinerary.id == itinerary_id,
                Itinerary.user_id == current_user.id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if itinerary is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Itinerary not found.",
        )

    fields = payload.model_fields_set
    if "stay_id" in fields and payload.stay_id is not None:
        target_stay = (
            await db.execute(select(Stay).where(Stay.id == payload.stay_id))
        ).scalar_one_or_none()
        if target_stay is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stay not found.",
            )
        itinerary.stay_id = target_stay.id

    next_check_in = payload.check_in if "check_in" in fields else itinerary.check_in
    next_check_out = payload.check_out if "check_out" in fields else itinerary.check_out
    if (
        next_check_in is not None
        and next_check_out is not None
        and next_check_out <= next_check_in
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="check_out must be after check_in.",
        )

    if "title" in fields:
        itinerary.title = payload.title
    if "check_in" in fields:
        itinerary.check_in = payload.check_in
    if "check_out" in fields:
        itinerary.check_out = payload.check_out
    if "travellers" in fields:
        itinerary.travellers = payload.travellers
    if "summary" in fields:
        itinerary.summary = payload.summary
    if "days" in fields and payload.days is not None:
        itinerary.days = [d.model_dump() for d in payload.days]
    if "estimated_budget" in fields and payload.estimated_budget is not None:
        itinerary.estimated_budget = payload.estimated_budget

    await db.commit()
    await db.refresh(itinerary)
    stay = (
        await db.execute(select(Stay).where(Stay.id == itinerary.stay_id))
    ).scalar_one_or_none()
    return _to_itinerary_out(
        itinerary, stay, display_currency=current_user.preferred_currency
    )


@router.delete("/itineraries/{itinerary_id}", response_model=ItineraryDeleteResponse)
async def delete_account_itinerary(
    itinerary_id: UUID,
    current_user: User = Depends(get_current_verified_user),
    db: AsyncSession = Depends(get_db),
) -> ItineraryDeleteResponse:
    res = await db.execute(
        delete(Itinerary).where(
            Itinerary.id == itinerary_id,
            Itinerary.user_id == current_user.id,
        )
    )
    await db.commit()
    if int(getattr(res, "rowcount", 0) or 0) == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Itinerary not found.",
        )
    return ItineraryDeleteResponse(deleted=True, id=itinerary_id)
