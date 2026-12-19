"""Pydantic schemas for authenticated user profile, preferences, account deletion, and wishlists."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

from app.schemas.stay import PriceInfoOut, PriceSource


class ProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    country: str | None = Field(default=None, min_length=2, max_length=120)
    preferred_currency: str | None = Field(default=None, min_length=3, max_length=8)

    @field_validator("full_name")
    @classmethod
    def _clean_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("phone")
    @classmethod
    def _clean_phone(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned

    @field_validator("country")
    @classmethod
    def _clean_country(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Country is required.")
        return cleaned

    @field_validator("preferred_currency")
    @classmethod
    def _clean_currency(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        if len(cleaned) < 3 or not cleaned.isalpha():
            raise ValueError("Preferred currency code is invalid.")
        return cleaned

    @model_validator(mode="after")
    def _require_at_least_one_field(self) -> "ProfileUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("At least one profile field must be provided.")
        return self


DEFAULT_USER_PREFERENCES: dict[str, bool] = {
    "booking_confirmations": True,
    "ai_itinerary_digests": True,
    "editorial_dispatches": False,
    "profile_visibility": True,
    "personalized_ai": True,
}


class UserPreferencesOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    booking_confirmations: bool = True
    ai_itinerary_digests: bool = True
    editorial_dispatches: bool = False
    profile_visibility: bool = True
    personalized_ai: bool = True


class PreferencesUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    booking_confirmations: StrictBool | None = None
    ai_itinerary_digests: StrictBool | None = None
    editorial_dispatches: StrictBool | None = None
    profile_visibility: StrictBool | None = None
    personalized_ai: StrictBool | None = None

    @model_validator(mode="after")
    def _require_at_least_one_field(self) -> "PreferencesUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("At least one preference field must be provided.")
        return self


class AccountDeleteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(..., min_length=1, max_length=128)
    confirmation: str = Field(..., min_length=1, max_length=32)

    @field_validator("confirmation")
    @classmethod
    def _check_confirmation(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if cleaned != "DELETE":
            raise ValueError('Type "DELETE" to confirm account deletion.')
        return cleaned


class AccountDeleteResponse(BaseModel):
    deleted: bool = True
    message: str


class WishlistItemOut(BaseModel):
    stay_id: str
    slug: str
    title: str
    location: str
    category: str
    badge: str
    price_per_night: int
    currency: str = "USD"
    price_source: PriceSource = "demo"
    price_info: PriceInfoOut | None = None
    rating: float
    review_count: int
    hero_image: str
    saved_at: datetime


class WishlistListResponse(BaseModel):
    items: list[WishlistItemOut]
    stay_ids: list[str]
    count: int


class WishlistMutationResponse(BaseModel):
    stay_id: str
    saved: bool
    count: int


class WishlistClearResponse(BaseModel):
    cleared: bool = True
    deleted_count: int
