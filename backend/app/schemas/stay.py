from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


SortOption = Literal["recommended", "price_asc", "price_desc", "rating_desc"]
PriceSource = Literal["demo", "indicative", "actual"]


class PriceInfoOut(BaseModel):
    native_amount: int
    native_currency: str
    price_source: PriceSource
    display_amount: int
    display_currency: str
    is_converted: bool
    is_estimate: bool
    fx_rate_used: float | None = None
    fx_direction: str | None = None
    fx_provider: str | None = None
    fx_as_of: str | None = None


class StayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    slug: str
    title: str
    location: str
    category: str
    badge: str
    price_per_night: int
    currency: str = "USD"
    price_source: PriceSource = "demo"
    cleaning_fee_source: PriceSource = "demo"
    price_info: PriceInfoOut | None = None
    rating: float
    review_count: int
    max_guests: int
    bedrooms: int
    bathrooms: int
    summary: str
    description: str
    highlights: list[str]
    amenities: list[str]
    suggested_activities: list[dict[str, Any]]
    images: dict[str, Any]
    coordinates: dict[str, Any]
    vibe_tags: list[str]
    house_rules: list[str]
    check_in_out: dict[str, Any]
    host: dict[str, Any]
    created_at: datetime


class StayListResponse(BaseModel):
    items: list[StayOut]
    total: int
    category: str | None = None
    q: str | None = None
    sort: SortOption = "recommended"


class ConflictingRange(BaseModel):
    check_in: date
    check_out: date
    status: str


class RoomTypeAvailabilityOut(BaseModel):
    room_type_id: str
    slug: str
    name: str
    description: str
    is_entire_property: bool
    max_guests: int
    total_units: int
    booked_units: int
    available_units: int
    price_per_night: int
    currency: str = "USD"
    price_source: PriceSource = "demo"
    price_info: PriceInfoOut | None = None
    subtotal: int
    cleaning_fee: int
    cleaning_fee_source: PriceSource = "demo"
    service_fee: int
    tax_amount: int = 0
    total_price: int
    total_price_info: PriceInfoOut | None = None
    amenities: list[str] = []


class AvailabilityResponse(BaseModel):
    available: bool
    stay_slug: str
    check_in: date
    check_out: date
    nights: int
    nightly_rate: int
    currency: str = "USD"
    price_source: PriceSource = "demo"
    cleaning_fee: int
    cleaning_fee_source: PriceSource = "demo"
    service_fee: int
    tax_amount: int = 0
    total_price: int
    nightly_rate_info: PriceInfoOut | None = None
    total_price_info: PriceInfoOut | None = None
    conflicting_ranges: list[ConflictingRange]
    room_types: list[RoomTypeAvailabilityOut] = []


class RoomSelectionPreviewIn(BaseModel):
    room_type_id: str = Field(..., min_length=1)
    units: int = Field(..., ge=1)
    guests_allocated: int = Field(..., ge=1)


class PricePreviewRequest(BaseModel):
    check_in: date
    check_out: date
    room_selections: list[RoomSelectionPreviewIn] = Field(..., min_length=1)
    currency: str | None = Field(default=None, min_length=3, max_length=8)

    @model_validator(mode="after")
    def validate_dates(self) -> "PricePreviewRequest":
        if self.check_out <= self.check_in:
            raise ValueError("check_out must be after check_in")
        return self


class RoomPricePreviewItemOut(BaseModel):
    room_type_id: str
    name: str
    units: int
    guests_allocated: int
    nightly_rate: int
    currency: str
    price_source: PriceSource
    price_info: PriceInfoOut


class PricePreviewResponse(BaseModel):
    stay_slug: str
    nights: int
    currency: str
    price_source: PriceSource
    rooms: list[RoomPricePreviewItemOut]
    subtotal: int
    cleaning_fee: int
    cleaning_fee_source: PriceSource
    service_fee: int
    tax_amount: int = 0
    total_price: int
    subtotal_price_info: PriceInfoOut
    cleaning_fee_price_info: PriceInfoOut
    service_fee_price_info: PriceInfoOut
    total_price_info: PriceInfoOut


class StaySearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=500)
    category: str | None = None
    min_price: int | None = Field(default=None, ge=0)
    max_price: int | None = Field(default=None, ge=0)
    guests: int | None = Field(default=None, ge=1)
    check_in: date | None = None
    check_out: date | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=8)
    limit: int = Field(default=5, ge=1, le=14)

    @model_validator(mode="after")
    def validate_dates(self) -> "StaySearchRequest":
        if (self.check_in is None) != (self.check_out is None):
            raise ValueError("Both check_in and check_out must be provided together")
        if self.check_in and self.check_out and self.check_out <= self.check_in:
            raise ValueError("check_out must be after check_in")
        return self


class StaySearchResultItem(BaseModel):
    stay: StayOut
    similarity_score: float
    match_reasons: list[str]


class StaySearchResponse(BaseModel):
    query: str
    mode: str
    total: int
    results: list[StaySearchResultItem]
