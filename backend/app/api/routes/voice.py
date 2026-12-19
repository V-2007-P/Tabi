from typing import Any
import uuid

from fastapi import APIRouter, Depends, File, Form, Header, Request, UploadFile
from pydantic import BaseModel, Field

from app.agent.checkpointer import get_compiled_graph
from app.api.routes.agent import resolve_or_mint_thread
from app.core.auth import get_optional_user
from app.core.rate_limit import enforce_auth_rate_limit
from app.db.models import User
from app.services.pricing_service import DEFAULT_DISPLAY_CURRENCY, normalize_currency
from app.services.voice import (
    MAX_AUDIO_BYTES,
    synthesize_speech_payload,
    transcribe_audio_bytes,
)

router = APIRouter(prefix="/voice", tags=["voice"])


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    voice_style: str = Field(default="editorial")


@router.post("/transcribe")
async def transcribe_voice(
    request: Request,
    file: UploadFile = File(...),
    language: str = Form(default="en"),
    duration_ms: int | None = Form(default=None),
) -> dict[str, Any]:
    await enforce_auth_rate_limit(request, scope="voice_transcribe")
    audio_bytes = await file.read(MAX_AUDIO_BYTES + 1)
    mime_type = file.content_type or "audio/webm"
    return await transcribe_audio_bytes(
        audio_bytes=audio_bytes,
        mime_type=mime_type,
        language=language,
        duration_ms=duration_ms,
    )


@router.post("/synthesize")
async def synthesize_voice(payload: SynthesizeRequest) -> dict[str, Any]:
    return await synthesize_speech_payload(
        text=payload.text,
        voice_style=payload.voice_style,
    )


@router.post("/turn")
async def voice_turn(
    request: Request,
    file: UploadFile | None = File(default=None),
    transcript: str | None = Form(default=None),
    thread_id: str | None = Form(default=None),
    language: str = Form(default="en"),
    duration_ms: int | None = Form(default=None),
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
    current_user: User | None = Depends(get_optional_user),
) -> dict[str, Any]:
    await enforce_auth_rate_limit(request, scope="voice_turn")
    resolved_transcript = (transcript or "").strip()
    transcription_mode = "provided-transcript"

    stt_error: str | None = None
    stt_error_code: str | None = None

    if file is not None:
        audio_bytes = await file.read(MAX_AUDIO_BYTES + 1)
        stt = await transcribe_audio_bytes(
            audio_bytes=audio_bytes,
            mime_type=file.content_type or "audio/webm",
            language=language,
            duration_ms=duration_ms,
        )
        transcription_mode = stt["mode"]
        stt_error = stt.get("error")
        stt_error_code = stt.get("error_code")
        if stt["transcript"]:
            resolved_transcript = stt["transcript"]

    if not resolved_transcript:
        return {
            "thread_id": (thread_id or "").strip() or None,
            "transcript": "",
            "transcription_mode": transcription_mode,
            "error": stt_error or "No speech detected in audio. Please try again.",
            "error_code": stt_error_code or "empty_transcript",
            "phase": "discover",
            "reply": "",
            "tts": None,
            "candidate_stays": [],
            "selected_stay": None,
            "booking_draft": None,
            "itinerary": None,
            "email_status": None,
        }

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
    display_currency = (
        normalize_currency(current_user.preferred_currency)
        if verified_user_id and current_user and current_user.preferred_currency
        else DEFAULT_DISPLAY_CURRENCY
    )
    resolved_thread_id, minted_token = await resolve_or_mint_thread(
        thread_id, x_tabi_thread_token, user_id=verified_user_id
    )
    graph = get_compiled_graph()
    final_state = await graph.ainvoke(
        {
            "thread_id": resolved_thread_id,
            "user_input": resolved_transcript,
            "action": None,
            "action_payload": None,
            "display_currency": display_currency,
        },
        config={"configurable": {"thread_id": resolved_thread_id}},
    )

    reply = final_state.get("assistant_reply", "")
    tts = await synthesize_speech_payload(reply)

    return {
        "thread_id": resolved_thread_id,
        "thread_token": minted_token,
        "transcript": resolved_transcript,
        "transcription_mode": transcription_mode,
        "phase": final_state.get("phase", "discover"),
        "reply": reply,
        "tts": tts,
        "show_stay_cards": bool(final_state.get("show_stay_cards", False)),
        "trip_context": final_state.get("trip_context"),
        "last_question_type": final_state.get("last_question_type"),
        "pending_property_candidates": final_state.get("pending_property_candidates"),
        "candidate_stays": final_state.get("candidate_stays") or [],
        "selected_stay": final_state.get("selected_stay"),
        "booking_draft": final_state.get("booking_draft"),
        "itinerary": final_state.get("itinerary"),
        "email_status": final_state.get("email_status"),
    }
