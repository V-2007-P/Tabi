"""Shared transactional booking engine (single source of truth for REST API and LangGraph)."""

from datetime import datetime, time, timedelta, timezone
import hashlib
import json
import logging
import re
import uuid
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.services.pricing_service import (
    CurrencyConsistencyError,
    DEFAULT_DISPLAY_CURRENCY,
    build_price_info,
    calculate_multi_room_breakdown,
    normalize_currency,
    normalize_price_source,
)
from app.core.security import (
    decrypt_recovery_token,
    encrypt_recovery_token,
    hash_capability_token,
    mint_capability_token,
    verify_capability_token,
)
from app.db.models import AgentThread, Booking, BookingRoom, EmailOutbox, RoomType, Stay, User
from app.schemas.booking import (
    BookingCreate,
    BookingOut,
    BookingRoomOut,
    BookingStaySummary,
)


logger = logging.getLogger("tabi.booking")
_CONFIRM_EMAIL_RE = re.compile(r"^[^@\s\r\n]+@[^@\s\r\n]+\.[^@\s\r\n]+$")


async def _enqueue_booking_confirmation_outbox(
    db: AsyncSession,
    *,
    booking: Booking,
    stay: Stay,
    resolved_selections: list[tuple[RoomType, int, int]],
    user_id: UUID | None,
) -> None:
    """Safely enqueue a booking confirmation email inside a savepoint without blocking booking commit."""
    cleaned_email = (booking.guest_email or "").strip().lower()
    if user_id is not None:
        verified_account_email = (
            await db.execute(
                select(User.email).where(
                    User.id == user_id,
                    User.deleted_at.is_(None),
                    User.email_verified.is_(True),
                    User.account_status == "active",
                )
            )
        ).scalar_one_or_none()
        if verified_account_email and _CONFIRM_EMAIL_RE.match(
            verified_account_email.strip().lower()
        ):
            cleaned_email = verified_account_email.strip().lower()

    if not cleaned_email or not _CONFIRM_EMAIL_RE.match(cleaned_email):
        logger.warning(
            "booking_confirmation_skipped_invalid_email booking_id=%s",
            str(booking.id),
        )
        return

    payload_json = {
        "booking_ref": f"TB-{str(booking.id).split('-')[0].upper()}",
        "stay_title": stay.title,
        "stay_slug": stay.slug,
        "stay_location": stay.location,
        "check_in": booking.check_in.isoformat(),
        "check_out": booking.check_out.isoformat(),
        "nights": booking.nights,
        "guests": booking.guests,
        "rooms": [
            {
                "name": rt.name,
                "units": units_req,
                "guests": guests_alloc,
                "nightly_rate": rt.price_per_night,
            }
            for rt, units_req, guests_alloc in resolved_selections
        ],
        "subtotal": booking.subtotal_snapshot,
        "cleaning_fee": booking.cleaning_fee_snapshot,
        "cleaning_fee_source": booking.cleaning_fee_source,
        "service_fee": booking.service_fee_snapshot,
        "tax_amount": booking.tax_amount_snapshot,
        "total_price": booking.total_price,
        "currency": booking.currency,
        "price_source": booking.price_source,
        "display_currency": booking.display_currency,
        "fx_rate_snapshot": float(booking.fx_rate_snapshot) if booking.fx_rate_snapshot is not None else None,
        "fx_provider": booking.fx_provider,
        "fx_as_of": booking.fx_as_of.isoformat() if booking.fx_as_of is not None else None,
        "display_total_snapshot": booking.display_total_snapshot,
        "status": booking.status,
        "is_authenticated": user_id is not None,
    }

    try:
        async with db.begin_nested():
            stmt = (
                pg_insert(EmailOutbox)
                .values(
                    id=uuid.uuid4(),
                    user_id=user_id,
                    booking_id=booking.id,
                    email_type="booking_confirmation",
                    recipient_email=cleaned_email,
                    recipient_name=(booking.guest_name or "Guest").strip() or "Guest",
                    token_ciphertext=None,
                    payload_json=payload_json,
                    status="pending",
                    idempotency_key=f"booking-confirm:{booking.id}",
                )
                .on_conflict_do_nothing()
            )
            await db.execute(stmt)
    except Exception as exc:
        logger.warning(
            "booking_confirmation_outbox_enqueue_failed booking_id=%s err_type=%s",
            str(booking.id),
            type(exc).__name__,
        )


def compute_idempotency_hash(payload: BookingCreate, stay_id: str) -> str:
    canonical_rooms = sorted(
        [
            {
                "room_type_id": item.room_type_id,
                "units": item.units,
                "guests_allocated": item.guests_allocated,
            }
            for item in (payload.room_selections or [])
        ],
        key=lambda x: x["room_type_id"],
    )
    canonical = {
        "stay_id": stay_id,
        "guest_name": payload.guest_name,
        "guest_email": payload.guest_email,
        "check_in": payload.check_in.isoformat(),
        "check_out": payload.check_out.isoformat(),
        "guests": payload.guests,
        "room_selections": canonical_rooms,
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def to_booking_out(
    booking: Booking,
    stay: Stay | None,
    rooms: list[BookingRoom] | None = None,
    *,
    access_token: str | None = None,
    display_currency: str | None = None,
) -> BookingOut:
    stay_summary = None
    if stay is not None:
        hero_image = stay.images.get("hero") if isinstance(stay.images, dict) else None
        stay_summary = BookingStaySummary(
            id=stay.id,
            slug=stay.slug,
            title=stay.title,
            location=stay.location,
            price_per_night=stay.price_per_night,
            currency=normalize_currency(getattr(stay, "currency", "USD")),
            price_source=normalize_price_source(getattr(stay, "price_source", "demo")),
            hero_image=hero_image,
        )
    room_list = rooms if rooms is not None else list(getattr(booking, "rooms", []) or [])
    b_currency = normalize_currency(getattr(booking, "currency", "USD"))
    b_source = normalize_price_source(getattr(booking, "price_source", "demo"))
    disp_cur = display_currency or getattr(booking, "display_currency", None) or b_currency
    return BookingOut(
        id=booking.id,
        stay_id=booking.stay_id,
        guest_name=booking.guest_name,
        guest_email=booking.guest_email,
        check_in=booking.check_in,
        check_out=booking.check_out,
        guests=booking.guests,
        nights=booking.nights,
        subtotal_snapshot=getattr(booking, "subtotal_snapshot", None),
        cleaning_fee_snapshot=booking.cleaning_fee_snapshot,
        cleaning_fee_source=normalize_price_source(getattr(booking, "cleaning_fee_source", "demo")),
        service_fee_snapshot=booking.service_fee_snapshot,
        tax_amount_snapshot=int(getattr(booking, "tax_amount_snapshot", 0) or 0),
        total_price=booking.total_price,
        currency=b_currency,
        price_source=b_source,
        display_currency=getattr(booking, "display_currency", None),
        fx_rate_snapshot=(
            float(booking.fx_rate_snapshot)
            if getattr(booking, "fx_rate_snapshot", None) is not None
            else None
        ),
        fx_provider=getattr(booking, "fx_provider", None),
        fx_as_of=getattr(booking, "fx_as_of", None),
        display_total_snapshot=getattr(booking, "display_total_snapshot", None),
        total_price_info=build_price_info(
            booking.total_price,
            b_currency,
            b_source,
            display_currency=disp_cur,
        ),
        status=booking.status,
        idempotency_key=None,
        access_token=access_token,
        created_at=booking.created_at,
        stay=stay_summary,
        rooms=[BookingRoomOut.model_validate(r) for r in room_list],
    )


async def _recover_booking_token_if_eligible(
    db: AsyncSession,
    existing: Booking,
    recovery_secret: str | None,
) -> str | None:
    """Decrypt and return the stable capability token within 5m if recovery_secret verifies."""
    if (
        existing.token_revoked_at is not None
        or existing.access_token_hash is None
        or existing.recovery_token_enc is None
        or existing.recovery_expires_at is None
    ):
        return None
    exp = (
        existing.recovery_expires_at
        if existing.recovery_expires_at.tzinfo is not None
        else existing.recovery_expires_at.replace(tzinfo=timezone.utc)
    )
    if datetime.now(timezone.utc) > exp:
        existing.recovery_token_enc = None
        existing.recovery_secret_hash = None
        await db.flush()
        return None
    if not verify_capability_token(recovery_secret, existing.recovery_secret_hash):
        return None
    return decrypt_recovery_token(
        existing.recovery_token_enc,
        resource_type="booking",
        resource_id=str(existing.id),
    )


async def create_booking_transactional(
    db: AsyncSession,
    payload: BookingCreate,
    expected_total_price: int | None = None,
    thread_id: str | None = None,
    recovery_secret: str | None = None,
    user_id: UUID | None = None,
) -> BookingOut:
    """Atomically validate, lock, price, and persist a Booking + BookingRoom rows."""
    stay_filters = []
    if payload.stay_id:
        stay_filters.append(Stay.id == payload.stay_id)
    if payload.stay_slug:
        stay_filters.append(Stay.slug == payload.stay_slug)

    resolved_stay_id: str | None = payload.stay_id

    if db.in_transaction():
        await db.rollback()

    try:
        async with db.begin():
            # 1. Lock parent Stay row first to serialize all bookings on this property
            stay_res = await db.execute(
                select(Stay).where(or_(*stay_filters)).with_for_update()
            )
            stay = stay_res.scalar_one_or_none()
            if not stay:
                raise HTTPException(status_code=404, detail="Stay not found")

            resolved_stay_id = stay.id
            req_hash = compute_idempotency_hash(payload, stay.id)
            idem_key_hash = (
                hash_capability_token(payload.idempotency_key)
                if payload.idempotency_key
                else None
            )

            # 2. Check idempotency key hash & canonical request hash
            if idem_key_hash:
                existing_res = await db.execute(
                    select(Booking)
                    .options(selectinload(Booking.rooms))
                    .where(Booking.idempotency_key_hash == idem_key_hash)
                    .with_for_update()
                )
                existing = existing_res.scalar_one_or_none()
                if existing is not None:
                    if existing.idempotency_request_hash != req_hash:
                        raise HTTPException(
                            status_code=409,
                            detail="Idempotency key was already used with a different booking payload.",
                        )
                    recovered = await _recover_booking_token_if_eligible(
                        db, existing, recovery_secret
                    )
                    return to_booking_out(
                        existing, stay, existing.rooms, access_token=recovered
                    )

            # 3. Lock property's room_types in deterministic id ASC order
            room_types = list(
                (
                    await db.execute(
                        select(RoomType)
                        .where(RoomType.stay_id == stay.id)
                        .order_by(RoomType.id.asc())
                        .with_for_update()
                    )
                )
                .scalars()
                .all()
            )
            rt_by_id = {rt.id: rt for rt in room_types}

            # 4. Resolve selections & validate guest allocation
            resolved_selections: list[tuple[RoomType, int, int]] = []
            if payload.room_selections is not None:
                has_entire_sel = False
                has_indiv_sel = False
                total_allocated = 0

                for sel in payload.room_selections:
                    rt = rt_by_id.get(sel.room_type_id)
                    if rt is None:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Room type '{sel.room_type_id}' does not belong to stay '{stay.slug}'.",
                        )
                    if rt.is_entire_property:
                        has_entire_sel = True
                    else:
                        has_indiv_sel = True

                    max_cap = rt.max_guests * sel.units
                    if sel.guests_allocated > max_cap:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                f"Allocated guests ({sel.guests_allocated}) exceed capacity ({max_cap}) "
                                f"for {sel.units}x {rt.name}."
                            ),
                        )
                    total_allocated += sel.guests_allocated
                    resolved_selections.append((rt, sel.units, sel.guests_allocated))

                if has_entire_sel and has_indiv_sel:
                    raise HTTPException(
                        status_code=400,
                        detail="Cannot mix entire-property and individual room selections in one booking.",
                    )
                if total_allocated != payload.guests:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Sum of guests_allocated ({total_allocated}) must equal total guests ({payload.guests})."
                        ),
                    )
            else:
                entire_rt = next((rt for rt in room_types if rt.is_entire_property), None)
                target_rt = entire_rt or (room_types[0] if len(room_types) == 1 else None)
                if target_rt is None:
                    raise HTTPException(
                        status_code=400,
                        detail="room_selections is required when booking a multi-room property.",
                    )
                if payload.guests > target_rt.max_guests:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Guest count ({payload.guests}) exceeds stay max_guests ({target_rt.max_guests})",
                    )
                resolved_selections.append((target_rt, 1, payload.guests))

            # 5. Compute overlapping booked units (half-open dates, excluding cancelled)
            booked_rows = (
                await db.execute(
                    select(
                        BookingRoom.room_type_id,
                        func.coalesce(func.sum(BookingRoom.units_booked), 0),
                    )
                    .join(Booking, BookingRoom.booking_id == Booking.id)
                    .where(
                        Booking.stay_id == stay.id,
                        Booking.status != "cancelled",
                        Booking.check_in < payload.check_out,
                        Booking.check_out > payload.check_in,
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

            for rt, units_req, _guests_alloc in resolved_selections:
                if has_entire_booked:
                    raise HTTPException(
                        status_code=409,
                        detail="Selected dates are unavailable because the entire property is booked.",
                    )
                if rt.is_entire_property and has_individual_booked:
                    raise HTTPException(
                        status_code=409,
                        detail="Entire property is unavailable because one or more individual rooms are booked.",
                    )
                avail_units = max(0, rt.total_units - booked_by_rt.get(rt.id, 0))
                if units_req > avail_units:
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            f"Insufficient availability for '{rt.name}': requested {units_req}, available {avail_units}."
                        ),
                    )

            # 6. Server-side pricing & price-change guard (shared with price-preview)
            nights = (payload.check_out - payload.check_in).days
            target_display_currency = (
                normalize_currency(payload.display_currency)
                if getattr(payload, "display_currency", None)
                else DEFAULT_DISPLAY_CURRENCY
            )
            try:
                breakdown = calculate_multi_room_breakdown(
                    stay=stay,
                    room_selections=resolved_selections,
                    nights=nights,
                    display_currency=target_display_currency,
                )
            except CurrencyConsistencyError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc

            subtotal = breakdown["subtotal"]
            cleaning_fee = breakdown["cleaning_fee"]
            cleaning_fee_source = breakdown["cleaning_fee_source"]
            service_fee = breakdown["service_fee"]
            tax_amount = breakdown["tax_amount"]
            total_price = breakdown["total_price"]
            booking_currency = breakdown["currency"]
            booking_price_source = breakdown["price_source"]
            fx_as_of_dt = (
                datetime.fromisoformat(breakdown["fx_as_of"])
                if breakdown["fx_as_of"]
                else None
            )

            if expected_total_price is not None and total_price != expected_total_price:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Room pricing changed from {expected_total_price} to {total_price} {booking_currency}. "
                        "Please review and confirm the updated price."
                    ),
                )

            booking_id = uuid.uuid4()
            raw_token, token_hash = mint_capability_token()
            now_utc = datetime.now(timezone.utc)
            token_expires = datetime.combine(
                payload.check_out, time.max, tzinfo=timezone.utc
            ) + timedelta(days=30)

            cleaned_rec = (recovery_secret or "").strip()
            rec_hash: str | None = None
            rec_enc: str | None = None
            rec_exp: datetime | None = None
            if len(cleaned_rec) >= 16:
                rec_hash = hash_capability_token(cleaned_rec)
                rec_enc = encrypt_recovery_token(
                    raw_token,
                    resource_type="booking",
                    resource_id=str(booking_id),
                )
                rec_exp = now_utc + timedelta(minutes=5)

            effective_user_id: UUID | None = user_id
            if effective_user_id is None and thread_id:
                effective_user_id = (
                    await db.execute(
                        select(AgentThread.user_id).where(AgentThread.thread_id == thread_id)
                    )
                ).scalar_one_or_none()

            booking = Booking(
                id=booking_id,
                stay_id=stay.id,
                user_id=effective_user_id,
                guest_name=payload.guest_name,
                guest_email=payload.guest_email,
                check_in=payload.check_in,
                check_out=payload.check_out,
                guests=payload.guests,
                nights=nights,
                subtotal_snapshot=subtotal,
                cleaning_fee_snapshot=cleaning_fee,
                cleaning_fee_source=cleaning_fee_source,
                service_fee_snapshot=service_fee,
                tax_amount_snapshot=tax_amount,
                total_price=total_price,
                currency=booking_currency,
                price_source=booking_price_source,
                display_currency=breakdown["display_currency"],
                fx_rate_snapshot=breakdown["fx_rate_snapshot"],
                fx_provider=breakdown["fx_provider"],
                fx_as_of=fx_as_of_dt,
                display_total_snapshot=breakdown["display_total_snapshot"],
                status="confirmed",
                idempotency_key=None,
                idempotency_key_hash=idem_key_hash,
                idempotency_request_hash=req_hash,
                access_token_hash=token_hash,
                recovery_secret_hash=rec_hash,
                recovery_token_enc=rec_enc,
                recovery_expires_at=rec_exp,
                token_expires_at=token_expires,
                thread_id=thread_id,
            )
            db.add(booking)
            await db.flush()

            created_rooms: list[BookingRoom] = []
            for rt, units_req, guests_alloc in resolved_selections:
                br = BookingRoom(
                    booking_id=booking.id,
                    room_type_id=rt.id,
                    units_booked=units_req,
                    guests_allocated=guests_alloc,
                    nightly_rate_snapshot=rt.price_per_night,
                    currency=booking_currency,
                )
                db.add(br)
                created_rooms.append(br)

            await db.flush()
            await db.refresh(booking)
            for br in created_rooms:
                await db.refresh(br)

            await _enqueue_booking_confirmation_outbox(
                db,
                booking=booking,
                stay=stay,
                resolved_selections=resolved_selections,
                user_id=effective_user_id,
            )

            return to_booking_out(booking, stay, created_rooms, access_token=raw_token)

    except IntegrityError as exc:
        if payload.idempotency_key:
            idem_key_hash = hash_capability_token(payload.idempotency_key)
            await db.rollback()
            async with db.begin():
                existing_res = await db.execute(
                    select(Booking)
                    .options(selectinload(Booking.rooms))
                    .where(Booking.idempotency_key_hash == idem_key_hash)
                    .with_for_update()
                )
                existing = existing_res.scalar_one_or_none()
                if existing is not None:
                    stay_obj = (
                        await db.execute(select(Stay).where(Stay.id == existing.stay_id))
                    ).scalar_one_or_none()
                    req_hash = compute_idempotency_hash(payload, resolved_stay_id or existing.stay_id)
                    if existing.idempotency_request_hash != req_hash:
                        raise HTTPException(
                            status_code=409,
                            detail="Idempotency key was already used with a different booking payload.",
                        ) from exc
                    recovered = await _recover_booking_token_if_eligible(
                        db, existing, recovery_secret
                    )
                    return to_booking_out(
                        existing, stay_obj, existing.rooms, access_token=recovered
                    )
        raise HTTPException(status_code=409, detail="Booking conflict detected.") from exc
