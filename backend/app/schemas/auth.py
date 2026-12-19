"""Pydantic schemas for email/password authentication and verification."""

from datetime import datetime
import re
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _normalize_and_validate_email(value: str) -> str:
    cleaned = (value or "").strip().lower()
    if not cleaned or len(cleaned) > 320 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Please provide a valid email address.")
    return cleaned


class SignupRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=3, max_length=320)
    password: str = Field(..., min_length=6, max_length=128)
    country: str = Field(default="India", min_length=2, max_length=120)
    preferred_currency: str = Field(default="INR", min_length=3, max_length=8)
    phone: str | None = Field(default=None, max_length=32)

    @field_validator("full_name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        return _normalize_and_validate_email(v)

    @field_validator("country")
    @classmethod
    def _clean_country(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Country is required.")
        return cleaned

    @field_validator("preferred_currency")
    @classmethod
    def _clean_currency(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if len(cleaned) < 3:
            raise ValueError("Preferred currency code is invalid.")
        return cleaned

    @field_validator("phone")
    @classmethod
    def _clean_phone(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class SignupResponse(BaseModel):
    message: str
    email_verification_required: bool = True


class VerifyEmailRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)

    @field_validator("token")
    @classmethod
    def _clean_token(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 16:
            raise ValueError("Invalid verification token.")
        return cleaned


class VerifyEmailResponse(BaseModel):
    verified: bool
    message: str


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = True

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        return _normalize_and_validate_email(v)


class UserOut(BaseModel):
    id: UUID
    full_name: str
    email: str
    phone: str | None = None
    country: str
    preferred_currency: str
    email_verified: bool
    account_status: str
    is_admin: bool = False
    created_at: datetime


class LogoutResponse(BaseModel):
    logged_out: bool = True


class ResendVerificationRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        return _normalize_and_validate_email(v)


class ResendVerificationResponse(BaseModel):
    message: str


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        return _normalize_and_validate_email(v)


class ForgotPasswordResponse(BaseModel):
    message: str


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    new_password: str = Field(..., min_length=6, max_length=128)
    confirm_password: str | None = Field(default=None, min_length=6, max_length=128)

    @field_validator("token")
    @classmethod
    def _clean_token(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 16:
            raise ValueError("Invalid reset token.")
        return cleaned

    @model_validator(mode="after")
    def _check_passwords_match(self) -> "ResetPasswordRequest":
        if self.confirm_password is not None and self.new_password != self.confirm_password:
            raise ValueError("Passwords do not match.")
        return self


class ResetPasswordResponse(BaseModel):
    reset: bool
    message: str
