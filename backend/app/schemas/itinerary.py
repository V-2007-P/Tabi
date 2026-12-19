from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ItineraryDayIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: int = Field(ge=1, le=30)
    title: str = Field(min_length=1, max_length=160)
    morning: str = Field(default="", max_length=500)
    afternoon: str = Field(default="", max_length=500)
    evening: str = Field(default="", max_length=500)

    @field_validator("title", "morning", "afternoon", "evening", mode="before")
    @classmethod
    def _strip_text(cls, value: Any) -> str:
        if value is None:
            return ""
        if not isinstance(value, str):
            raise ValueError("Text field must be a string.")
        return value.strip()


class ItineraryStaySummary(BaseModel):
    id: str
    slug: str
    title: str
    location: str
    hero_image: str
    price_per_night: int


class ItineraryCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stay_id: str = Field(min_length=1, max_length=80)
    booking_id: UUID | None = None
    thread_id: str | None = Field(default=None, max_length=100)
    title: str | None = Field(default=None, max_length=160)
    check_in: date | None = None
    check_out: date | None = None
    travellers: int | None = Field(default=None, ge=1, le=20)
    summary: str | None = Field(default=None, max_length=600)
    days: list[ItineraryDayIn] = Field(min_length=1, max_length=30)
    estimated_budget: int = Field(default=0, ge=0, le=10_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=8)
    accommodation_cost: int | None = Field(default=None, ge=0, le=10_000_000)
    accommodation_currency: str | None = Field(default=None, min_length=3, max_length=8)
    accommodation_price_source: str = Field(default="demo", max_length=16)
    local_spend_estimate: int | None = Field(default=None, ge=0, le=10_000_000)
    local_spend_currency: str | None = Field(default=None, min_length=3, max_length=8)
    local_spend_price_source: str = Field(default="indicative", max_length=16)

    @field_validator("stay_id", "thread_id", "title", "summary", mode="before")
    @classmethod
    def _strip_optional(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Field must be a string.")
        cleaned = value.strip()
        return cleaned if cleaned else None

    @model_validator(mode="after")
    def _validate_dates(self) -> "ItineraryCreateRequest":
        if self.check_in is not None and self.check_out is not None:
            if self.check_out <= self.check_in:
                raise ValueError("check_out must be after check_in.")
        return self


class ItineraryUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stay_id: str | None = Field(default=None, min_length=1, max_length=80)
    title: str | None = Field(default=None, max_length=160)
    check_in: date | None = None
    check_out: date | None = None
    travellers: int | None = Field(default=None, ge=1, le=20)
    summary: str | None = Field(default=None, max_length=600)
    days: list[ItineraryDayIn] | None = Field(default=None, min_length=1, max_length=30)
    estimated_budget: int | None = Field(default=None, ge=0, le=10_000_000)

    @field_validator("stay_id", "title", "summary", mode="before")
    @classmethod
    def _strip_optional(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Field must be a string.")
        cleaned = value.strip()
        return cleaned if cleaned else None

    @model_validator(mode="after")
    def _validate_dates(self) -> "ItineraryUpdateRequest":
        if self.check_in is not None and self.check_out is not None:
            if self.check_out <= self.check_in:
                raise ValueError("check_out must be after check_in.")
        return self


class ItineraryOut(BaseModel):
    id: UUID
    stay_id: str
    booking_id: UUID | None = None
    thread_id: str | None = None
    title: str | None = None
    check_in: date | None = None
    check_out: date | None = None
    travellers: int | None = None
    summary: str | None = None
    days: list[dict[str, Any]]
    estimated_budget: int
    currency: str = "USD"
    accommodation_cost: int | None = None
    accommodation_currency: str | None = None
    accommodation_price_source: str = "demo"
    local_spend_estimate: int | None = None
    local_spend_currency: str | None = None
    local_spend_price_source: str = "indicative"
    accommodation_price_info: dict[str, Any] | None = None
    local_spend_price_info: dict[str, Any] | None = None
    total_price_info: dict[str, Any] | None = None
    email_sent: bool
    created_at: datetime
    updated_at: datetime
    stay: ItineraryStaySummary | None = None


class ItineraryListResponse(BaseModel):
    items: list[ItineraryOut]
    total: int


class ItineraryDeleteResponse(BaseModel):
    deleted: bool
    id: UUID
