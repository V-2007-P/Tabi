import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

AgentAction = Literal[
    "select_stay",
    "confirm_booking",
    "approve_itinerary",
    "send_email",
]


class AgentChatRequest(BaseModel):
    thread_id: str | None = None
    message: str = Field(..., min_length=1, max_length=1000)
    action: AgentAction | None = None
    stay_slug: str | None = None
    booking_params: dict[str, Any] | None = None
    recipient_email: str | None = None
    days: int | None = Field(default=None, ge=2, le=5)
    idempotency_key: str | None = Field(default=None, max_length=128)


class ThreadCreateRequest(BaseModel):
    client_request_id: str | None = Field(default=None, min_length=16, max_length=64)


class ThreadCreateResponse(BaseModel):
    thread_id: str
    thread_token: str


class AgentStateResponse(BaseModel):
    thread_id: str
    thread_token: str | None = None
    phase: str
    reply: str
    show_stay_cards: bool = True
    candidate_stays: list[dict[str, Any]] = []
    selected_stay: dict[str, Any] | None = None
    booking_draft: dict[str, Any] | None = None
    itinerary: dict[str, Any] | None = None
    email_status: dict[str, Any] | None = None
    trip_context: dict[str, Any] | None = None
    last_question_type: str | None = None
    messages: list[dict[str, Any]] = []


class SendReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recipient_email: str = Field(..., min_length=3, max_length=254)

    @field_validator("recipient_email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not EMAIL_REGEX.match(cleaned):
            raise ValueError("Invalid recipient_email format")
        return cleaned


class SendReportResponse(BaseModel):
    thread_id: str
    phase: str
    email_status: dict[str, Any]
