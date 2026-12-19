from operator import add
from typing import Annotated, Any, Literal, TypedDict

AgentPhase = Literal["discover", "inspect", "plan", "email"]


class TabiAgentState(TypedDict):
    thread_id: str
    messages: Annotated[list[dict[str, Any]], add]
    phase: AgentPhase
    user_input: str
    action: str | None
    action_payload: dict[str, Any] | None
    display_currency: str | None
    search_filters: dict[str, Any]
    trip_intake: dict[str, Any]
    trip_context: dict[str, Any]
    pending_conflict: dict[str, Any] | None
    pending_property_candidates: list[dict[str, Any]] | None
    last_question_type: str | None
    show_stay_cards: bool
    candidate_stays: list[dict[str, Any]]
    selected_stay: dict[str, Any] | None
    booking_draft: dict[str, Any] | None
    itinerary: dict[str, Any] | None
    email_status: dict[str, Any] | None
    assistant_reply: str
