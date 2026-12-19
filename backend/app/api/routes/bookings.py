from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.auth import get_optional_user
from app.core.security import mint_capability_token, verify_capability_token
from app.db.models import AgentThread, Booking, Stay, User
from app.db.session import get_db
from app.schemas.booking import (
    BookingCreate,
    BookingListResponse,
    BookingOut,
)
from app.services.booking_service import create_booking_transactional, to_booking_out

router = APIRouter(prefix="/bookings", tags=["bookings"])


async def _authorize_booking(
    db: AsyncSession,
    booking: Booking | None,
    booking_token: str | None,
    thread_token: str | None,
) -> Booking:
    """Verify booking capability token (or owning thread capability); fail closed with uniform 404."""
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found")

    if booking_token and verify_capability_token(
        booking_token,
        booking.access_token_hash,
        expires_at=booking.token_expires_at,
        revoked_at=booking.token_revoked_at,
    ):
        return booking

    if thread_token and booking.thread_id:
        thread_row = (
            await db.execute(
                select(AgentThread).where(AgentThread.thread_id == booking.thread_id)
            )
        ).scalar_one_or_none()
        if thread_row and verify_capability_token(
            thread_token,
            thread_row.owner_token_hash,
            expires_at=thread_row.expires_at,
        ):
            return booking

    raise HTTPException(status_code=404, detail="Booking not found")


@router.post("", response_model=BookingOut, status_code=status.HTTP_201_CREATED)
async def create_booking(
    payload: BookingCreate,
    x_tabi_recovery_secret: str | None = Header(default=None, alias="X-Tabi-Recovery-Secret"),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> BookingOut:
    verified_user_id = (
        current_user.id
        if (
            current_user is not None
            and current_user.email_verified
            and current_user.deleted_at is None
            and current_user.account_status == "active"
        )
        else None
    )
    if (
        payload.display_currency is None
        and verified_user_id is not None
        and current_user is not None
        and getattr(current_user, "preferred_currency", None)
    ):
        payload.display_currency = current_user.preferred_currency
    return await create_booking_transactional(
        db,
        payload,
        recovery_secret=x_tabi_recovery_secret,
        user_id=verified_user_id,
    )


@router.get("", response_model=BookingListResponse)
async def list_bookings(
    stay_id: str | None = Query(default=None),
    stay_slug: str | None = Query(default=None),
    guest_email: str | None = Query(default=None),
) -> BookingListResponse:
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Public booking listing is disabled.",
    )


@router.get("/{booking_id}", response_model=BookingOut)
async def get_booking(
    booking_id: UUID,
    x_tabi_booking_token: str | None = Header(default=None, alias="X-Tabi-Booking-Token"),
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
    db: AsyncSession = Depends(get_db),
) -> BookingOut:
    stmt = (
        select(Booking, Stay)
        .join(Stay, Booking.stay_id == Stay.id)
        .options(selectinload(Booking.rooms))
        .where(Booking.id == booking_id)
    )
    row = (await db.execute(stmt)).first()
    booking = row[0] if row else None
    stay = row[1] if row else None

    await _authorize_booking(db, booking, x_tabi_booking_token, x_tabi_thread_token)
    assert booking is not None
    return to_booking_out(booking, stay, booking.rooms)


@router.patch("/{booking_id}/cancel", response_model=BookingOut)
async def cancel_booking(
    booking_id: UUID,
    x_tabi_booking_token: str | None = Header(default=None, alias="X-Tabi-Booking-Token"),
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
    db: AsyncSession = Depends(get_db),
) -> BookingOut:
    async with db.begin():
        stmt = (
            select(Booking)
            .options(selectinload(Booking.rooms))
            .where(Booking.id == booking_id)
            .with_for_update()
        )
        booking = (await db.execute(stmt)).scalar_one_or_none()
        await _authorize_booking(db, booking, x_tabi_booking_token, x_tabi_thread_token)
        assert booking is not None

        stay = (
            await db.execute(select(Stay).where(Stay.id == booking.stay_id))
        ).scalar_one_or_none()

        # Idempotent cancellation: preserves historical snapshots and restores availability automatically
        if booking.status != "cancelled":
            booking.status = "cancelled"
        booking.recovery_token_enc = None
        booking.recovery_secret_hash = None
        booking.recovery_expires_at = None
        await db.flush()
        await db.refresh(booking)

    return to_booking_out(booking, stay, booking.rooms)


@router.post("/{booking_id}/rotate-token", response_model=BookingOut)
async def rotate_booking_token(
    booking_id: UUID,
    x_tabi_booking_token: str | None = Header(default=None, alias="X-Tabi-Booking-Token"),
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
    db: AsyncSession = Depends(get_db),
) -> BookingOut:
    async with db.begin():
        stmt = (
            select(Booking)
            .options(selectinload(Booking.rooms))
            .where(Booking.id == booking_id)
            .with_for_update()
        )
        booking = (await db.execute(stmt)).scalar_one_or_none()
        await _authorize_booking(db, booking, x_tabi_booking_token, x_tabi_thread_token)
        assert booking is not None

        raw_token, token_hash = mint_capability_token()
        booking.access_token_hash = token_hash
        booking.recovery_token_enc = None
        booking.recovery_secret_hash = None
        booking.recovery_expires_at = None
        await db.flush()
        await db.refresh(booking)

        stay = (
            await db.execute(select(Stay).where(Stay.id == booking.stay_id))
        ).scalar_one_or_none()

    return to_booking_out(booking, stay, booking.rooms, access_token=raw_token)
