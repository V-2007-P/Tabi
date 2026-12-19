"""Admin Management & Telemetry API (server-authorized, audit-logged)."""

from datetime import datetime, timezone
import os
import re
import time
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import require_admin_user
from app.core.config import get_admin_email_allowlist, settings
from app.core.observability import worker_registry
from app.db.models import (
    AdminAuditLog,
    AgentThread,
    Booking,
    EmailOutbox,
    Itinerary,
    RoomType,
    Stay,
    User,
    UserSession,
    Wishlist,
)
from app.db.session import get_db
from app.services.admin_audit_service import record_admin_audit
from app.services.email_service import dispatch_outbox_event
from app.services.llm_guard import _get_redis

router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_admin_user)],
)

_APP_STARTED_AT = time.monotonic()
_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class AdminUserStatusPatch(BaseModel):
    action: Literal["suspend", "reactivate", "soft_delete", "restore"]
    confirm: bool = False


class AdminBookingStatusPatch(BaseModel):
    status: Literal["confirmed", "completed", "cancelled"]
    confirm: bool = False


class AdminStayCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    slug: str = Field(..., min_length=2, max_length=160)
    location: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=64)
    price_per_night: int = Field(..., ge=1, le=1_000_000)
    currency: Literal["USD", "INR"] = "USD"
    max_guests: int = Field(default=2, ge=1, le=20)
    bedrooms: int = Field(default=1, ge=1, le=20)
    bathrooms: int = Field(default=1, ge=1, le=20)
    summary: str = Field(..., min_length=5, max_length=600)
    description: str = Field(..., min_length=5, max_length=4000)
    amenities: list[str] = Field(default_factory=list, max_length=30)
    availability_status: Literal["available", "unavailable"] = "available"
    listing_status: Literal["published", "draft"] = "published"


class AdminStayPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    location: str | None = Field(default=None, min_length=2, max_length=160)
    category: str | None = Field(default=None, min_length=2, max_length=64)
    price_per_night: int | None = Field(default=None, ge=1, le=1_000_000)
    currency: Literal["USD", "INR"] | None = None
    max_guests: int | None = Field(default=None, ge=1, le=20)
    bedrooms: int | None = Field(default=None, ge=1, le=20)
    bathrooms: int | None = Field(default=None, ge=1, le=20)
    summary: str | None = Field(default=None, min_length=5, max_length=600)
    description: str | None = Field(default=None, min_length=5, max_length=4000)
    amenities: list[str] | None = Field(default=None, max_length=30)
    availability_status: Literal["available", "unavailable"] | None = None
    listing_status: Literal["published", "draft"] | None = None
    archived: bool | None = None
    confirm: bool = False


class AdminItineraryArchivePatch(BaseModel):
    archived: bool
    confirm: bool = False


class AdminEmailRetryRequest(BaseModel):
    confirm: bool = False


async def _count_active_admins(db: AsyncSession) -> int:
    allowlist = get_admin_email_allowlist()
    if not allowlist:
        return 0
    rows = (
        await db.execute(
            select(User.email).where(
                User.email_verified.is_(True),
                User.account_status == "active",
                User.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return sum(1 for em in rows if (em or "").strip().lower() in allowlist)


def _serialize_audit_log(row: AdminAuditLog) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "admin_user_id": str(row.admin_user_id) if row.admin_user_id else None,
        "admin_email": row.admin_email,
        "action": row.action,
        "target_type": row.target_type,
        "target_id": row.target_id,
        "result": row.result,
        "detail": row.detail,
        "metadata": row.metadata_json or {},
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


@router.get("/snapshot")
async def get_admin_snapshot(
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return live aggregated PostgreSQL, LangGraph, Redis, audit, and system-health telemetry."""
    stays_rows = (
        await db.execute(select(Stay).order_by(Stay.title.asc()))
    ).scalars().all()

    stays_out: list[dict[str, Any]] = []
    stays_by_id: dict[str, Stay] = {}
    for s in stays_rows:
        stays_by_id[s.id] = s
        imgs = s.images if isinstance(s.images, dict) else {}
        stays_out.append(
            {
                "id": s.id,
                "slug": s.slug,
                "title": s.title,
                "location": s.location,
                "category": s.category,
                "nightly_rate_usd": s.price_per_night,
                "currency": s.currency,
                "price_source": s.price_source,
                "max_guests": s.max_guests,
                "bedrooms": s.bedrooms,
                "bathrooms": s.bathrooms,
                "summary": s.summary,
                "description": s.description,
                "amenities": s.amenities or [],
                "rating": s.rating,
                "review_count": s.review_count,
                "cover_image": imgs.get("hero") or "",
                "availability_status": s.availability_status,
                "listing_status": s.listing_status,
                "archived_at": s.archived_at.isoformat() if s.archived_at else None,
            }
        )

    bookings_rows = (
        await db.execute(
            select(Booking).order_by(desc(Booking.created_at)).limit(200)
        )
    ).scalars().all()
    bookings_out: list[dict[str, Any]] = []
    for b in bookings_rows:
        st = stays_by_id.get(b.stay_id)
        bookings_out.append(
            {
                "id": str(b.id),
                "user_id": str(b.user_id) if b.user_id else None,
                "guest_name": b.guest_name,
                "guest_email": b.guest_email,
                "stay_id": b.stay_id,
                "stay_slug": st.slug if st else b.stay_id,
                "stay_title": st.title if st else b.stay_id,
                "location": st.location if st else "",
                "check_in": b.check_in.isoformat(),
                "check_out": b.check_out.isoformat(),
                "guests": b.guests,
                "nights": b.nights,
                "total_price": b.total_price,
                "currency": b.currency,
                "status": b.status,
                "created_at": b.created_at.isoformat() if b.created_at else None,
            }
        )

    itin_rows = (
        await db.execute(
            select(Itinerary).order_by(desc(Itinerary.created_at)).limit(200)
        )
    ).scalars().all()
    itineraries_out: list[dict[str, Any]] = []
    for it in itin_rows:
        st = stays_by_id.get(it.stay_id)
        itineraries_out.append(
            {
                "id": str(it.id),
                "user_id": str(it.user_id) if it.user_id else None,
                "thread_id": it.thread_id,
                "stay_slug": st.slug if st else it.stay_id,
                "stay_title": st.title if st else it.stay_id,
                "destination": st.location if st else (it.title or "Curated Destination"),
                "check_in": it.check_in.isoformat() if it.check_in else None,
                "check_out": it.check_out.isoformat() if it.check_out else None,
                "travellers": it.travellers or 2,
                "days": it.days or [],
                "estimated_budget": it.estimated_budget,
                "currency": it.currency,
                "email_sent": bool(it.email_sent),
                "archived_at": it.archived_at.isoformat() if it.archived_at else None,
                "created_at": it.created_at.isoformat() if it.created_at else None,
            }
        )

    allowlist = get_admin_email_allowlist()
    user_rows = (
        await db.execute(select(User).order_by(desc(User.created_at)).limit(200))
    ).scalars().all()
    users_out: list[dict[str, Any]] = [
        {
            "id": str(u.id),
            "full_name": u.full_name,
            "email": u.email,
            "phone": u.phone or "",
            "country": u.country,
            "preferred_currency": u.preferred_currency,
            "email_verified": bool(u.email_verified),
            "account_status": u.account_status,
            "is_admin": bool(
                u.email_verified
                and u.account_status == "active"
                and u.deleted_at is None
                and (u.email or "").strip().lower() in allowlist
            ),
            "deleted_at": u.deleted_at.isoformat() if u.deleted_at else None,
            "created_at": u.created_at.isoformat() if u.created_at else None,
            "updated_at": u.updated_at.isoformat() if u.updated_at else None,
        }
        for u in user_rows
    ]

    wishlist_rows = (
        await db.execute(
            select(Wishlist).order_by(desc(Wishlist.created_at)).limit(200)
        )
    ).scalars().all()
    wishlists_out: list[dict[str, Any]] = []
    for w in wishlist_rows:
        st = stays_by_id.get(w.stay_id)
        wishlists_out.append(
            {
                "user_id": str(w.user_id),
                "stay_id": w.stay_id,
                "stay_slug": st.slug if st else w.stay_id,
                "stay_title": st.title if st else w.stay_id,
                "location": st.location if st else "",
                "price_per_night": st.price_per_night if st else 0,
                "currency": st.currency if st else "USD",
                "created_at": w.created_at.isoformat() if w.created_at else None,
            }
        )

    outbox_rows = (
        await db.execute(
            select(EmailOutbox).order_by(desc(EmailOutbox.created_at)).limit(200)
        )
    ).scalars().all()
    email_logs_out: list[dict[str, Any]] = [
        {
            "id": str(e.id),
            "email_type": e.email_type,
            "recipient_email": e.recipient_email,
            "recipient_name": e.recipient_name,
            "status": e.status,
            "attempt_count": e.attempt_count,
            "last_error_code": e.last_error_code,
            "sent_at": e.sent_at.isoformat() if e.sent_at else None,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in outbox_rows
    ]

    audit_rows = (
        await db.execute(
            select(AdminAuditLog).order_by(desc(AdminAuditLog.created_at)).limit(200)
        )
    ).scalars().all()
    audit_logs_out = [_serialize_audit_log(r) for r in audit_rows]

    total_threads = int(
        (await db.execute(select(func.count()).select_from(AgentThread))).scalar() or 0
    )
    recent_threads = (
        await db.execute(
            select(AgentThread).order_by(desc(AgentThread.created_at)).limit(25)
        )
    ).scalars().all()

    checkpoint_count = 0
    try:
        cp_res = await db.execute(text("SELECT COUNT(*) FROM checkpoints;"))
        checkpoint_count = int(cp_res.scalar() or 0)
    except Exception:
        checkpoint_count = 0

    pgvector_enabled = False
    try:
        ext_res = await db.execute(
            text("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector');")
        )
        pgvector_enabled = bool(ext_res.scalar())
    except Exception:
        pgvector_enabled = False

    redis_connected = False
    redis_latency_ms: float | None = None
    rpm_used = 0
    redis_client = await _get_redis()
    if redis_client is not None:
        try:
            t0 = time.perf_counter()
            await redis_client.ping()
            redis_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
            redis_connected = True
            current_minute = int(time.time() // 60)
            rpm_raw = await redis_client.get(f"tabi:llm:rpm:{current_minute}")
            rpm_used = int(rpm_raw) if rpm_raw else 0
        except Exception:
            redis_connected = False

    resend_key = getattr(settings, "resend_api_key", "") or os.getenv("RESEND_API_KEY", "")
    resend_from = getattr(settings, "resend_from_email", "") or os.getenv("RESEND_FROM_EMAIL", "")
    smtp_configured = bool(
        (resend_key or "").strip()
        and (resend_from or "").strip()
    )

    active_admin_count = await _count_active_admins(db)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "admin_identity": {
            "id": str(admin_user.id),
            "email": admin_user.email,
            "full_name": admin_user.full_name,
            "allowlist_count": len(allowlist),
            "active_admin_count": active_admin_count,
        },
        "stays": stays_out,
        "bookings": bookings_out,
        "itineraries": itineraries_out,
        "users": users_out,
        "wishlists": wishlists_out,
        "email_logs": email_logs_out,
        "audit_logs": audit_logs_out,
        "ai_stats": {
            "total_threads": total_threads,
            "checkpoint_count": checkpoint_count,
            "recent_threads": [
                {
                    "thread_id": t.thread_id,
                    "user_id": str(t.user_id) if t.user_id else None,
                    "created_at": t.created_at.isoformat() if t.created_at else None,
                }
                for t in recent_threads
            ],
            "rpm_used": rpm_used,
            "rpm_limit": settings.llm_max_requests_per_minute,
            "chat_model": settings.gemini_chat_model,
            "transcribe_model": settings.gemini_transcribe_model,
            "embedding_model": settings.gemini_embedding_model,
            "max_input_tokens": settings.llm_max_input_token_budget,
            "max_output_tokens": settings.llm_max_output_tokens,
        },
        "system_health": {
            "fastapi_status": "healthy",
            "uptime_seconds": round(time.monotonic() - _APP_STARTED_AT, 1),
            "postgres_connected": True,
            "pgvector_enabled": pgvector_enabled,
            "stays_count": len(stays_out),
            "bookings_count": len(bookings_out),
            "itineraries_count": len(itineraries_out),
            "users_count": len(users_out),
            "redis_connected": redis_connected,
            "redis_latency_ms": redis_latency_ms,
            "email_provider": "Resend",
            "email_configured": smtp_configured,
            "workers": worker_registry.snapshot_all(),
        },
    }


@router.get("/audit-logs")
async def list_admin_audit_logs(
    limit: int = Query(default=100, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return recent administrative audit log records (admin-only)."""
    rows = (
        await db.execute(
            select(AdminAuditLog).order_by(desc(AdminAuditLog.created_at)).limit(limit)
        )
    ).scalars().all()
    return {"items": [_serialize_audit_log(r) for r in rows]}


@router.patch("/users/{user_id}/status")
async def update_admin_user_status(
    user_id: str,
    payload: AdminUserStatusPatch,
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Suspend, reactivate, soft-delete, or restore a user account with last-admin protection."""
    actor_id = admin_user.id
    actor_email = admin_user.email
    action_name = f"user.{payload.action}"
    try:
        uid = UUID(user_id)
    except ValueError:
        await record_admin_audit(
            admin_user_id=actor_id,
            admin_email=actor_email,
            action=action_name,
            target_type="user",
            target_id=user_id,
            result="rejected",
            detail="Invalid user_id UUID",
        )
        raise HTTPException(status_code=400, detail="Invalid user_id")

    if payload.action in ("suspend", "soft_delete") and not payload.confirm:
        await record_admin_audit(
            admin_user_id=actor_id,
            admin_email=actor_email,
            action=action_name,
            target_type="user",
            target_id=str(uid),
            result="rejected",
            detail="Explicit confirmation required for destructive user action.",
        )
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation required for suspend or soft_delete.",
        )

    target = (
        await db.execute(select(User).where(User.id == uid).with_for_update())
    ).scalar_one_or_none()
    if target is None:
        await db.rollback()
        await record_admin_audit(
            admin_user_id=actor_id,
            admin_email=actor_email,
            action=action_name,
            target_type="user",
            target_id=str(uid),
            result="rejected",
            detail="User not found",
        )
        raise HTTPException(status_code=404, detail="User not found")

    allowlist = get_admin_email_allowlist()
    target_is_active_admin = bool(
        target.email_verified
        and target.account_status == "active"
        and target.deleted_at is None
        and (target.email or "").strip().lower() in allowlist
    )

    if payload.action in ("suspend", "soft_delete"):
        if target.id == actor_id:
            await db.rollback()
            await record_admin_audit(
                admin_user_id=actor_id,
                admin_email=actor_email,
                action=action_name,
                target_type="user",
                target_id=str(uid),
                result="rejected",
                detail="Administrator cannot suspend or delete their own active account.",
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Administrators cannot suspend or delete their own active account.",
            )
        if target_is_active_admin:
            active_admins = await _count_active_admins(db)
            if active_admins <= 1:
                await db.rollback()
                await record_admin_audit(
                    admin_user_id=actor_id,
                    admin_email=actor_email,
                    action=action_name,
                    target_type="user",
                    target_id=str(uid),
                    result="rejected",
                    detail="Cannot suspend or soft-delete the last active administrator.",
                )
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Cannot suspend or delete the last active administrator.",
                )

    now = datetime.now(timezone.utc)
    if payload.action == "suspend":
        if target.deleted_at is not None:
            await db.rollback()
            await record_admin_audit(
                admin_user_id=actor_id,
                admin_email=actor_email,
                action=action_name,
                target_type="user",
                target_id=str(uid),
                result="rejected",
                detail="Cannot suspend a soft-deleted account.",
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot suspend a soft-deleted account.",
            )
        target.account_status = "suspended"
        await db.execute(
            update(UserSession)
            .where(UserSession.user_id == target.id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
    elif payload.action == "reactivate":
        if target.deleted_at is not None:
            await record_admin_audit(
                admin_user_id=admin_user.id,
                admin_email=admin_user.email,
                action=action_name,
                target_type="user",
                target_id=str(uid),
                result="rejected",
                detail="Restore soft-deleted account before reactivating.",
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Restore soft-deleted account before reactivating.",
            )
        target.account_status = "active" if target.email_verified else "pending_verification"
    elif payload.action == "soft_delete":
        target.account_status = "deleted"
        target.deleted_at = now
        await db.execute(
            update(UserSession)
            .where(UserSession.user_id == target.id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
    elif payload.action == "restore":
        target.deleted_at = None
        target.account_status = "active" if target.email_verified else "pending_verification"

    await db.commit()
    await db.refresh(target)

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action=action_name,
        target_type="user",
        target_id=str(target.id),
        result="success",
        detail=f"Updated account_status={target.account_status}",
        metadata={"account_status": target.account_status, "target_email": target.email},
    )

    return {
        "id": str(target.id),
        "account_status": target.account_status,
        "deleted_at": target.deleted_at.isoformat() if target.deleted_at else None,
    }


@router.patch("/bookings/{booking_id}/status")
async def update_admin_booking_status(
    booking_id: str,
    payload: AdminBookingStatusPatch,
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update permitted booking statuses or cancel while preserving booking & financial history."""
    action_name = "booking.cancel" if payload.status == "cancelled" else "booking.status_update"
    try:
        bid = UUID(booking_id)
    except ValueError:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="booking",
            target_id=booking_id,
            result="rejected",
            detail="Invalid booking_id UUID",
        )
        raise HTTPException(status_code=400, detail="Invalid booking_id")

    if payload.status == "cancelled" and not payload.confirm:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="booking",
            target_id=str(bid),
            result="rejected",
            detail="Explicit confirmation required to cancel a booking.",
        )
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation required to cancel a booking.",
        )

    booking = (
        await db.execute(select(Booking).where(Booking.id == bid).with_for_update())
    ).scalar_one_or_none()
    if booking is None:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="booking",
            target_id=str(bid),
            result="rejected",
            detail="Booking not found",
        )
        raise HTTPException(status_code=404, detail="Booking not found")

    prev_status = booking.status
    booking.status = payload.status
    await db.commit()
    await db.refresh(booking)

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action=action_name,
        target_type="booking",
        target_id=str(booking.id),
        result="success",
        detail=f"Booking status {prev_status} -> {booking.status}",
        metadata={
            "previous_status": prev_status,
            "new_status": booking.status,
            "total_price": booking.total_price,
            "currency": booking.currency,
        },
    )

    return {"id": str(booking.id), "status": booking.status}


@router.post("/stays", status_code=status.HTTP_201_CREATED)
async def create_admin_stay(
    payload: AdminStayCreate,
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Create a new stay property and a matching default RoomType."""
    clean_slug = payload.slug.strip().lower()
    if not _SLUG_RE.match(clean_slug):
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="property.create",
            target_type="stay",
            target_id=clean_slug or "invalid",
            result="rejected",
            detail="Slug must contain lowercase letters, numbers, and hyphens only.",
        )
        raise HTTPException(
            status_code=400,
            detail="Slug must contain lowercase letters, numbers, and hyphens only.",
        )

    existing = (
        await db.execute(select(Stay).where(Stay.slug == clean_slug))
    ).scalar_one_or_none()
    if existing is not None:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="property.create",
            target_type="stay",
            target_id=clean_slug,
            result="rejected",
            detail="A property with this slug already exists.",
        )
        raise HTTPException(status_code=409, detail="A property with this slug already exists.")

    stay_id = f"stay-{uuid4().hex[:10]}"
    stay = Stay(
        id=stay_id,
        slug=clean_slug,
        title=payload.title.strip(),
        location=payload.location.strip(),
        category=payload.category.strip(),
        badge="Curated",
        price_per_night=payload.price_per_night,
        currency=payload.currency,
        price_source="demo",
        cleaning_fee_source="demo",
        rating=4.8,
        review_count=0,
        max_guests=payload.max_guests,
        bedrooms=payload.bedrooms,
        bathrooms=payload.bathrooms,
        summary=payload.summary.strip(),
        description=payload.description.strip(),
        highlights=[],
        amenities=[a.strip() for a in payload.amenities if a.strip()],
        suggested_activities=[],
        images={"hero": "", "gallery": []},
        coordinates={},
        vibe_tags=[],
        house_rules=[],
        check_in_out={"check_in": "14:00", "check_out": "11:00"},
        host={"name": "Tabi Curated Hosts"},
        availability_status=payload.availability_status,
        listing_status=payload.listing_status,
    )
    db.add(stay)
    db.add(
        RoomType(
            id=f"room-{uuid4().hex[:10]}",
            stay_id=stay_id,
            slug="standard-suite",
            name="Signature Suite",
            description=payload.summary.strip(),
            max_guests=payload.max_guests,
            total_units=3,
            price_per_night=payload.price_per_night,
            currency=payload.currency,
            price_source="demo",
            is_entire_property=False,
            amenities=[a.strip() for a in payload.amenities if a.strip()],
        )
    )
    await db.commit()
    await db.refresh(stay)

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action="property.create",
        target_type="stay",
        target_id=stay.id,
        result="success",
        detail=f"Created property {stay.title}",
        metadata={"slug": stay.slug, "currency": stay.currency, "price": stay.price_per_night},
    )

    return {
        "id": stay.id,
        "slug": stay.slug,
        "title": stay.title,
        "availability_status": stay.availability_status,
        "listing_status": stay.listing_status,
    }


@router.patch("/stays/{stay_id}")
async def update_admin_stay(
    stay_id: str,
    payload: AdminStayPatch,
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Edit property details, availability/listing status, or archive/restore a property."""
    action_name = (
        "property.archive"
        if payload.archived is True
        else "property.restore"
        if payload.archived is False
        else "property.update"
    )
    if payload.archived is True and not payload.confirm:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="stay",
            target_id=stay_id,
            result="rejected",
            detail="Explicit confirmation required to archive a property.",
        )
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation required to archive a property.",
        )

    stay = (
        await db.execute(select(Stay).where(Stay.id == stay_id).with_for_update())
    ).scalar_one_or_none()
    if stay is None:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="stay",
            target_id=stay_id,
            result="rejected",
            detail="Property not found",
        )
        raise HTTPException(status_code=404, detail="Property not found")

    if payload.title is not None:
        stay.title = payload.title.strip()
    if payload.location is not None:
        stay.location = payload.location.strip()
    if payload.category is not None:
        stay.category = payload.category.strip()
    if payload.price_per_night is not None:
        stay.price_per_night = payload.price_per_night
    if payload.currency is not None:
        stay.currency = payload.currency
    if payload.max_guests is not None:
        stay.max_guests = payload.max_guests
    if payload.bedrooms is not None:
        stay.bedrooms = payload.bedrooms
    if payload.bathrooms is not None:
        stay.bathrooms = payload.bathrooms
    if payload.summary is not None:
        stay.summary = payload.summary.strip()
    if payload.description is not None:
        stay.description = payload.description.strip()
    if payload.amenities is not None:
        stay.amenities = [a.strip() for a in payload.amenities if a.strip()]
    if payload.availability_status is not None:
        stay.availability_status = payload.availability_status
    if payload.listing_status is not None:
        stay.listing_status = payload.listing_status

    if payload.archived is True:
        stay.archived_at = datetime.now(timezone.utc)
        stay.listing_status = "draft"
    elif payload.archived is False:
        stay.archived_at = None

    await db.commit()
    await db.refresh(stay)

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action=action_name,
        target_type="stay",
        target_id=stay.id,
        result="success",
        detail=f"Updated property {stay.title}",
        metadata={
            "availability_status": stay.availability_status,
            "listing_status": stay.listing_status,
            "archived": stay.archived_at is not None,
        },
    )

    return {
        "id": stay.id,
        "title": stay.title,
        "availability_status": stay.availability_status,
        "listing_status": stay.listing_status,
        "archived_at": stay.archived_at.isoformat() if stay.archived_at else None,
    }


@router.delete("/stays/{stay_id}")
async def delete_admin_stay(
    stay_id: str,
    confirm: bool = Query(default=False),
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Delete a property only if it has zero dependent bookings, itineraries, or wishlists."""
    if not confirm:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="property.delete",
            target_type="stay",
            target_id=stay_id,
            result="rejected",
            detail="Explicit confirmation required to delete a property.",
        )
        raise HTTPException(status_code=400, detail="Explicit confirmation required.")

    stay = (
        await db.execute(select(Stay).where(Stay.id == stay_id).with_for_update())
    ).scalar_one_or_none()
    if stay is None:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="property.delete",
            target_type="stay",
            target_id=stay_id,
            result="rejected",
            detail="Property not found",
        )
        raise HTTPException(status_code=404, detail="Property not found")

    booking_cnt = int(
        (await db.execute(select(func.count()).select_from(Booking).where(Booking.stay_id == stay_id))).scalar() or 0
    )
    itin_cnt = int(
        (await db.execute(select(func.count()).select_from(Itinerary).where(Itinerary.stay_id == stay_id))).scalar() or 0
    )
    wish_cnt = int(
        (await db.execute(select(func.count()).select_from(Wishlist).where(Wishlist.stay_id == stay_id))).scalar() or 0
    )

    if booking_cnt > 0 or itin_cnt > 0 or wish_cnt > 0:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="property.delete",
            target_type="stay",
            target_id=stay_id,
            result="rejected",
            detail="Blocked deletion due to dependent bookings, itineraries, or wishlists.",
            metadata={"bookings": booking_cnt, "itineraries": itin_cnt, "wishlists": wish_cnt},
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete property with dependent records; archive it instead.",
        )

    await db.delete(stay)
    await db.commit()

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action="property.delete",
        target_type="stay",
        target_id=stay_id,
        result="success",
        detail=f"Deleted property {stay.title}",
    )
    return {"deleted": True, "id": stay_id}


@router.patch("/itineraries/{itinerary_id}/archive")
async def archive_admin_itinerary(
    itinerary_id: str,
    payload: AdminItineraryArchivePatch,
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Soft-archive or restore a saved itinerary without altering user content."""
    action_name = "itinerary.archive" if payload.archived else "itinerary.restore"
    try:
        iid = UUID(itinerary_id)
    except ValueError:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="itinerary",
            target_id=itinerary_id,
            result="rejected",
            detail="Invalid itinerary_id UUID",
        )
        raise HTTPException(status_code=400, detail="Invalid itinerary_id")

    if not payload.confirm:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="itinerary",
            target_id=str(iid),
            result="rejected",
            detail="Explicit confirmation required to archive or restore an itinerary.",
        )
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation required for itinerary archive/restore.",
        )

    itinerary = (
        await db.execute(select(Itinerary).where(Itinerary.id == iid).with_for_update())
    ).scalar_one_or_none()
    if itinerary is None:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action=action_name,
            target_type="itinerary",
            target_id=str(iid),
            result="rejected",
            detail="Itinerary not found",
        )
        raise HTTPException(status_code=404, detail="Itinerary not found")

    itinerary.archived_at = datetime.now(timezone.utc) if payload.archived else None
    await db.commit()
    await db.refresh(itinerary)

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action=action_name,
        target_type="itinerary",
        target_id=str(itinerary.id),
        result="success",
        detail=f"Itinerary archived={payload.archived}",
    )

    return {
        "id": str(itinerary.id),
        "archived_at": itinerary.archived_at.isoformat() if itinerary.archived_at else None,
    }


@router.post("/email-logs/{outbox_id}/retry")
async def retry_admin_email_outbox(
    outbox_id: str,
    payload: AdminEmailRetryRequest,
    admin_user: User = Depends(require_admin_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Retry an eligible failed outbox email using existing idempotent dispatcher."""
    try:
        eid = UUID(outbox_id)
    except ValueError:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="email.retry",
            target_type="email_outbox",
            target_id=outbox_id,
            result="rejected",
            detail="Invalid outbox_id UUID",
        )
        raise HTTPException(status_code=400, detail="Invalid outbox_id")

    if not payload.confirm:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="email.retry",
            target_type="email_outbox",
            target_id=str(eid),
            result="rejected",
            detail="Explicit confirmation required to retry email delivery.",
        )
        raise HTTPException(status_code=400, detail="Explicit confirmation required.")

    row = (
        await db.execute(select(EmailOutbox).where(EmailOutbox.id == eid).with_for_update())
    ).scalar_one_or_none()
    if row is None:
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="email.retry",
            target_type="email_outbox",
            target_id=str(eid),
            result="rejected",
            detail="Outbox email record not found",
        )
        raise HTTPException(status_code=404, detail="Email record not found")

    if row.status != "failed":
        await record_admin_audit(
            admin_user_id=admin_user.id,
            admin_email=admin_user.email,
            action="email.retry",
            target_type="email_outbox",
            target_id=str(row.id),
            result="rejected",
            detail=f"Blocked retry for non-failed email (status={row.status}) to prevent duplicates.",
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only failed emails can be retried (current status: {row.status}).",
        )

    row.status = "pending"
    row.last_error_code = None
    row.next_attempt_at = datetime.now(timezone.utc)
    if row.attempt_count >= row.max_attempts:
        row.max_attempts = row.attempt_count + 1
    await db.commit()

    dispatched = await dispatch_outbox_event(db, row.id)
    await db.refresh(row)

    await record_admin_audit(
        admin_user_id=admin_user.id,
        admin_email=admin_user.email,
        action="email.retry",
        target_type="email_outbox",
        target_id=str(row.id),
        result="success" if row.status in ("sent", "pending") else "error",
        detail=f"Retry dispatched={dispatched}, status={row.status}",
        metadata={"email_type": row.email_type, "attempt_count": row.attempt_count},
    )

    return {
        "id": str(row.id),
        "status": row.status,
        "attempt_count": row.attempt_count,
        "dispatched": dispatched,
    }
