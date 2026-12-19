from datetime import date, datetime
import re
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class RoomSelectionIn(BaseModel):
    room_type_id: str = Field(..., min_length=1)
    units: int = Field(..., ge=1)
    guests_allocated: int = Field(..., ge=1)


class BookingCreate(BaseModel):
    stay_id: str | None = None
    stay_slug: str | None = None
    guest_name: str = Field(..., min_length=1, max_length=120)
    guest_email: str = Field(..., min_length=3, max_length=254)
    check_in: date
    check_out: date
    guests: int = Field(..., ge=1)
    room_selections: list[RoomSelectionIn] | None = None
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)
    display_currency: str | None = Field(default=None, min_length=3, max_length=8)

    @field_validator("idempotency_key")
    @classmethod
    def strip_idempotency_key(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("idempotency_key cannot be blank")
        return cleaned

    @field_validator("guest_name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("guest_name cannot be blank")
        return cleaned

    @field_validator("guest_email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Invalid guest_email format")
        return cleaned

    @model_validator(mode="after")
    def validate_stay_and_dates(self) -> "BookingCreate":
        if not self.stay_id and not self.stay_slug:
            raise ValueError("Either stay_id or stay_slug must be provided")
        if self.check_out <= self.check_in:
            raise ValueError("check_out must be after check_in")
        if self.room_selections is not None:
            if len(self.room_selections) == 0:
                raise ValueError("room_selections cannot be empty when provided")
            seen_ids: set[str] = set()
            for item in self.room_selections:
                if item.room_type_id in seen_ids:
                    raise ValueError(f"Duplicate room_type_id in room_selections: {item.room_type_id}")
                seen_ids.add(item.room_type_id)
        return self


class BookingStaySummary(BaseModel):
    id: str
    slug: str
    title: str
    location: str
    price_per_night: int
    currency: str = "USD"
    price_source: str = "demo"
    hero_image: str | None = None


class BookingRoomOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    room_type_id: str
    units_booked: int
    guests_allocated: int
    nightly_rate_snapshot: int
    currency: str = "USD"


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    stay_id: str
    guest_name: str
    guest_email: str
    check_in: date
    check_out: date
    guests: int
    nights: int
    subtotal_snapshot: int | None = None
    cleaning_fee_snapshot: int = 45
    cleaning_fee_source: str = "demo"
    service_fee_snapshot: int = 0
    tax_amount_snapshot: int = 0
    total_price: int
    currency: str = "USD"
    price_source: str = "demo"
    display_currency: str | None = None
    fx_rate_snapshot: float | None = None
    fx_provider: str | None = None
    fx_as_of: datetime | None = None
    display_total_snapshot: int | None = None
    total_price_info: dict | None = None
    status: str
    idempotency_key: str | None = None
    access_token: str | None = None
    created_at: datetime
    stay: BookingStaySummary | None = None
    rooms: list[BookingRoomOut] = []


class BookingListResponse(BaseModel):
    items: list[BookingOut]
    total: int
