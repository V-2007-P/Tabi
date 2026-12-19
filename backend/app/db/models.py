from datetime import date, datetime
from typing import Any, Optional
import uuid

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Stay(Base):
    __tablename__ = "stays"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    slug: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    location: Mapped[str] = mapped_column(String, nullable=False)
    category: Mapped[str] = mapped_column(String, nullable=False, index=True)
    badge: Mapped[str] = mapped_column(String, nullable=False, default="")
    price_per_night: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    currency: Mapped[str] = mapped_column(
        String(8), nullable=False, default="USD", server_default=text("'USD'")
    )
    price_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="demo", server_default=text("'demo'")
    )
    cleaning_fee_override: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    cleaning_fee_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="demo", server_default=text("'demo'")
    )
    rating: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    review_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_guests: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    bedrooms: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    bathrooms: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    highlights: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, default=list)
    amenities: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, default=list)
    suggested_activities: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, default=list
    )
    images: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    coordinates: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict
    )
    vibe_tags: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, default=list)
    house_rules: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, default=list)
    check_in_out: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict
    )
    host: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    embedding: Mapped[Optional[list[float]]] = mapped_column(Vector(768), nullable=True)
    embedding_provider: Mapped[str] = mapped_column(
        String(32), nullable=False, default="local-deterministic"
    )
    availability_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="available", server_default=text("'available'")
    )
    listing_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="published", server_default=text("'published'")
    )
    archived_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    room_types: Mapped[list["RoomType"]] = relationship(
        back_populates="stay", cascade="all, delete-orphan"
    )


class RoomType(Base):
    __tablename__ = "room_types"
    __table_args__ = (
        UniqueConstraint("stay_id", "slug", name="uq_room_types_stay_slug"),
        CheckConstraint("max_guests >= 1", name="chk_room_types_max_guests"),
        CheckConstraint("total_units >= 1", name="chk_room_types_total_units"),
        CheckConstraint("price_per_night >= 0", name="chk_room_types_price"),
        Index(
            "uq_room_types_entire_property_per_stay",
            "stay_id",
            unique=True,
            postgresql_where=text("is_entire_property = TRUE"),
        ),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    stay_id: Mapped[str] = mapped_column(
        String, ForeignKey("stays.id", ondelete="CASCADE"), nullable=False, index=True
    )
    slug: Mapped[str] = mapped_column(String, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    max_guests: Mapped[int] = mapped_column(Integer, nullable=False)
    total_units: Mapped[int] = mapped_column(Integer, nullable=False)
    price_per_night: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(
        String(8), nullable=False, default="USD", server_default=text("'USD'")
    )
    price_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="demo", server_default=text("'demo'")
    )
    is_entire_property: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    amenities: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    stay: Mapped["Stay"] = relationship(back_populates="room_types")
    booking_rooms: Mapped[list["BookingRoom"]] = relationship(back_populates="room_type")


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint("check_out > check_in", name="chk_bookings_dates_valid"),
        CheckConstraint("guests >= 1", name="chk_bookings_guests"),
        CheckConstraint("nights >= 1", name="chk_bookings_nights"),
        Index(
            "idx_bookings_stay_dates_active",
            "stay_id",
            "check_in",
            "check_out",
            postgresql_where=text("status != 'cancelled'"),
        ),
        Index(
            "uq_bookings_idempotency_key",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    stay_id: Mapped[str] = mapped_column(
        String, ForeignKey("stays.id", ondelete="CASCADE"), nullable=False, index=True
    )
    guest_name: Mapped[str] = mapped_column(String, nullable=False)
    guest_email: Mapped[str] = mapped_column(String, nullable=False)
    check_in: Mapped[date] = mapped_column(Date, nullable=False)
    check_out: Mapped[date] = mapped_column(Date, nullable=False)
    guests: Mapped[int] = mapped_column(Integer, nullable=False)
    nights: Mapped[int] = mapped_column(Integer, nullable=False)
    cleaning_fee_snapshot: Mapped[int] = mapped_column(
        Integer, nullable=False, default=45, server_default=text("45")
    )
    service_fee_snapshot: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    total_price: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(
        String(8), nullable=False, default="USD", server_default=text("'USD'")
    )
    price_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="demo", server_default=text("'demo'")
    )
    subtotal_snapshot: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    cleaning_fee_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="demo", server_default=text("'demo'")
    )
    tax_amount_snapshot: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    display_currency: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    fx_rate_snapshot: Mapped[Optional[float]] = mapped_column(
        Numeric(12, 6), nullable=True
    )
    fx_provider: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    fx_as_of: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    display_total_snapshot: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False, default="confirmed")
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    idempotency_key_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    idempotency_request_hash: Mapped[Optional[str]] = mapped_column(
        String(64), nullable=True
    )
    access_token_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    recovery_secret_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    recovery_token_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    recovery_expires_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    token_expires_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    token_revoked_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    thread_id: Mapped[Optional[str]] = mapped_column(String, nullable=True, index=True)
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    rooms: Mapped[list["BookingRoom"]] = relationship(
        back_populates="booking", cascade="all, delete-orphan"
    )
    user: Mapped[Optional["User"]] = relationship(back_populates="bookings")


class BookingRoom(Base):
    __tablename__ = "booking_rooms"
    __table_args__ = (
        UniqueConstraint(
            "booking_id", "room_type_id", name="uq_booking_rooms_booking_room_type"
        ),
        CheckConstraint("units_booked >= 1", name="chk_booking_rooms_units"),
        CheckConstraint("guests_allocated >= 1", name="chk_booking_rooms_guests"),
        CheckConstraint("nightly_rate_snapshot >= 0", name="chk_booking_rooms_rate"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    booking_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bookings.id", ondelete="CASCADE"),
        nullable=False,
    )
    room_type_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("room_types.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    units_booked: Mapped[int] = mapped_column(Integer, nullable=False)
    guests_allocated: Mapped[int] = mapped_column(Integer, nullable=False)
    nightly_rate_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(
        String(8), nullable=False, default="USD", server_default=text("'USD'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    booking: Mapped["Booking"] = relationship(back_populates="rooms")
    room_type: Mapped["RoomType"] = relationship(back_populates="booking_rooms")


class Itinerary(Base):
    __tablename__ = "itineraries"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    booking_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bookings.id", ondelete="SET NULL"),
        nullable=True,
    )
    stay_id: Mapped[str] = mapped_column(
        String, ForeignKey("stays.id", ondelete="CASCADE"), nullable=False, index=True
    )
    thread_id: Mapped[Optional[str]] = mapped_column(String, nullable=True, index=True)
    trip_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    approval_idempotency_key: Mapped[Optional[str]] = mapped_column(
        String(128), nullable=True
    )
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    check_in: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    check_out: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    travellers: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    summary: Mapped[Optional[str]] = mapped_column(String(600), nullable=True)
    days: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, default=list)
    estimated_budget: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(
        String(8), nullable=False, default="USD", server_default=text("'USD'")
    )
    accommodation_cost: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    accommodation_currency: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    accommodation_price_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="demo", server_default=text("'demo'")
    )
    local_spend_estimate: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    local_spend_currency: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    local_spend_price_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="indicative", server_default=text("'indicative'")
    )
    email_sent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    archived_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped[Optional["User"]] = relationship(back_populates="itineraries")


class AgentThread(Base):
    __tablename__ = "agent_threads"

    thread_id: Mapped[str] = mapped_column(String, primary_key=True)
    owner_token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    client_request_id: Mapped[Optional[str]] = mapped_column(
        String(64), unique=True, nullable=True
    )
    client_request_id_hash: Mapped[Optional[str]] = mapped_column(
        String(64), unique=True, nullable=True
    )
    recovery_secret_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    recovery_token_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    client_request_expires_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    user: Mapped[Optional["User"]] = relationship(back_populates="agent_threads")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "email = LOWER(BTRIM(email))", name="chk_users_email_normalized"
        ),
        CheckConstraint(
            "account_status IN ('pending_verification', 'active', 'suspended', 'deleted')",
            name="chk_users_account_status",
        ),
        Index(
            "uq_users_email_normalized",
            text("LOWER(BTRIM(email))"),
            unique=True,
        ),
        Index(
            "idx_users_account_status",
            "account_status",
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    country: Mapped[str] = mapped_column(
        String(120), nullable=False, default="India", server_default=text("'India'")
    )
    preferred_currency: Mapped[str] = mapped_column(
        String(8), nullable=False, default="INR", server_default=text("'INR'")
    )
    email_verified: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("FALSE")
    )
    email_verified_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    account_status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pending_verification",
        server_default=text("'pending_verification'"),
    )
    preferences: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
    deleted_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    sessions: Mapped[list["UserSession"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    email_verification_tokens: Mapped[list["EmailVerificationToken"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    password_reset_tokens: Mapped[list["PasswordResetToken"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    wishlists: Mapped[list["Wishlist"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    bookings: Mapped[list["Booking"]] = relationship(back_populates="user")
    itineraries: Mapped[list["Itinerary"]] = relationship(back_populates="user")
    agent_threads: Mapped[list["AgentThread"]] = relationship(back_populates="user")


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    session_token_hash: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    revoked_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    remember_me: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("TRUE")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="sessions")


class EmailVerificationToken(Base):
    __tablename__ = "email_verification_tokens"
    __table_args__ = (
        Index(
            "uq_email_verification_active_per_user",
            "user_id",
            unique=True,
            postgresql_where=text("used_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    used_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="email_verification_tokens")


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"
    __table_args__ = (
        Index(
            "uq_password_reset_active_per_user",
            "user_id",
            unique=True,
            postgresql_where=text("used_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    used_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="password_reset_tokens")


class Wishlist(Base):
    __tablename__ = "wishlists"
    __table_args__ = (
        PrimaryKeyConstraint("user_id", "stay_id", name="wishlists_pkey"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    stay_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("stays.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="wishlists")
    stay: Mapped["Stay"] = relationship()


class EmailOutbox(Base):
    __tablename__ = "email_outbox"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'processing', 'sent', 'failed')",
            name="chk_email_outbox_status",
        ),
        CheckConstraint(
            "attempt_count >= 0 AND max_attempts >= 1",
            name="chk_email_outbox_attempts",
        ),
        Index(
            "idx_email_outbox_dispatch_due",
            "status",
            "next_attempt_at",
            postgresql_where=text("status IN ('pending', 'processing')"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    booking_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bookings.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    email_type: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="email_verification",
        server_default=text("'email_verification'"),
    )
    recipient_email: Mapped[str] = mapped_column(String(320), nullable=False)
    recipient_name: Mapped[str] = mapped_column(Text, nullable=False)
    token_ciphertext: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    payload_json: Mapped[Optional[dict[str, Any]]] = mapped_column(JSONB, nullable=True)
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pending",
        server_default=text("'pending'"),
    )
    attempt_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=3, server_default=text("3")
    )
    next_attempt_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_error_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    provider_message_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    idempotency_key: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )
    sent_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"
    __table_args__ = (
        CheckConstraint(
            "result IN ('success', 'rejected', 'error')",
            name="chk_admin_audit_logs_result",
        ),
        Index("idx_admin_audit_logs_created_at", text("created_at DESC")),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    admin_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    admin_email: Mapped[str] = mapped_column(String(320), nullable=False)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    target_type: Mapped[str] = mapped_column(String(40), nullable=False)
    target_id: Mapped[str] = mapped_column(String(128), nullable=False)
    result: Mapped[str] = mapped_column(String(24), nullable=False)
    detail: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
