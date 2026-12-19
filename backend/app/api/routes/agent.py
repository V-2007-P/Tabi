import asyncio
from datetime import datetime, timedelta, timezone
import json
from typing import Any, AsyncGenerator
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import HTMLResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.agent.checkpointer import get_compiled_graph
from app.core.auth import get_optional_user
from app.core.security import (
    decrypt_recovery_token,
    encrypt_recovery_token,
    hash_capability_token,
    mint_capability_token,
    verify_capability_token,
)
from app.db.models import AgentThread, User
from app.db.session import AsyncSessionLocal
from app.schemas.agent import (
    AgentChatRequest,
    AgentStateResponse,
    SendReportRequest,
    SendReportResponse,
    ThreadCreateRequest,
    ThreadCreateResponse,
)
from app.services.dossier_service import (
    dispatch_travel_dossier,
    render_travel_dossier_html,
)
from app.services.pricing_service import DEFAULT_DISPLAY_CURRENCY, normalize_currency

router = APIRouter(prefix="/agent", tags=["agent"])


def _build_turn_input(
    thread_id: str,
    payload: AgentChatRequest,
    *,
    display_currency: str = DEFAULT_DISPLAY_CURRENCY,
) -> dict[str, Any]:
    action_payload: dict[str, Any] = {}
    if payload.stay_slug:
        action_payload["stay_slug"] = payload.stay_slug
    if payload.booking_params:
        action_payload["booking_params"] = payload.booking_params
    if payload.recipient_email:
        action_payload["recipient_email"] = payload.recipient_email
    if payload.days is not None:
        action_payload["days"] = payload.days
    if payload.idempotency_key:
        action_payload["idempotency_key"] = payload.idempotency_key

    return {
        "thread_id": thread_id,
        "user_input": payload.message,
        "action": payload.action,
        "action_payload": action_payload or None,
        "display_currency": normalize_currency(display_currency),
    }


def _state_to_response(
    thread_id: str,
    state: dict[str, Any],
    *,
    thread_token: str | None = None,
) -> AgentStateResponse:
    return AgentStateResponse(
        thread_id=thread_id,
        thread_token=thread_token,
        phase=state.get("phase", "discover"),
        reply=state.get("assistant_reply", ""),
        show_stay_cards=bool(state.get("show_stay_cards", True)),
        candidate_stays=state.get("candidate_stays") or [],
        selected_stay=state.get("selected_stay"),
        booking_draft=state.get("booking_draft"),
        itinerary=state.get("itinerary"),
        email_status=state.get("email_status"),
        trip_context=state.get("trip_context"),
        last_question_type=state.get("last_question_type"),
        messages=state.get("messages") or [],
    )


def _format_sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


async def authorize_existing_thread(thread_id: str, thread_token: str | None) -> None:
    """Verify X-Tabi-Thread-Token against agent_threads; fail closed with uniform 404."""
    async with AsyncSessionLocal() as db:
        row = (
            await db.execute(select(AgentThread).where(AgentThread.thread_id == thread_id))
        ).scalar_one_or_none()
    if not row or not verify_capability_token(
        thread_token, row.owner_token_hash, expires_at=row.expires_at
    ):
        raise HTTPException(status_code=404, detail="Thread not found")


async def resolve_or_mint_thread(
    thread_id: str | None,
    thread_token: str | None,
    user_id: uuid.UUID | None = None,
) -> tuple[str, str | None]:
    """Authorize an existing thread or mint a new thread + one-time capability token."""
    cleaned_id = (thread_id or "").strip()
    if cleaned_id:
        await authorize_existing_thread(cleaned_id, thread_token)
        return cleaned_id, None

    new_id = str(uuid.uuid4())
    raw_token, token_hash = mint_capability_token()
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        async with db.begin():
            db.add(
                AgentThread(
                    thread_id=new_id,
                    owner_token_hash=token_hash,
                    user_id=user_id,
                    expires_at=now + timedelta(days=30),
                )
            )
    return new_id, raw_token


async def _recover_existing_thread(
    db: Any,
    existing: AgentThread,
    recovery_secret: str | None,
) -> ThreadCreateResponse:
    now = datetime.now(timezone.utc)
    exp = existing.client_request_expires_at
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp is None or now > exp:
        existing.recovery_token_enc = None
        existing.recovery_secret_hash = None
        await db.flush()
        raise HTTPException(
            status_code=409,
            detail="Thread recovery window expired.",
        )
    if not verify_capability_token(recovery_secret, existing.recovery_secret_hash):
        raise HTTPException(
            status_code=403,
            detail="Invalid recovery secret.",
        )
    decrypted = decrypt_recovery_token(
        existing.recovery_token_enc,
        resource_type="thread",
        resource_id=existing.thread_id,
    )
    if not decrypted:
        raise HTTPException(
            status_code=409,
            detail="Thread recovery token unavailable.",
        )
    return ThreadCreateResponse(
        thread_id=existing.thread_id,
        thread_token=decrypted,
    )


@router.post("/threads", response_model=ThreadCreateResponse, status_code=status.HTTP_201_CREATED)
async def create_agent_thread(
    payload: ThreadCreateRequest | None = None,
    x_tabi_recovery_secret: str | None = Header(default=None, alias="X-Tabi-Recovery-Secret"),
    current_user: User | None = Depends(get_optional_user),
) -> ThreadCreateResponse:
    """Pre-flight thread initialization with 5-minute AES-GCM recovery and concurrent-safe creation."""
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
    client_req_id = (payload.client_request_id or "").strip() if payload else ""
    client_req_hash = hash_capability_token(client_req_id) if client_req_id else None
    cleaned_rec = (x_tabi_recovery_secret or "").strip()
    now = datetime.now(timezone.utc)

    async with AsyncSessionLocal() as db:
        try:
            async with db.begin():
                if client_req_hash:
                    existing = (
                        await db.execute(
                            select(AgentThread)
                            .where(AgentThread.client_request_id_hash == client_req_hash)
                            .with_for_update()
                        )
                    ).scalar_one_or_none()
                    if existing is not None:
                        return await _recover_existing_thread(
                            db, existing, x_tabi_recovery_secret
                        )

                new_id = str(uuid.uuid4())
                raw_token, token_hash = mint_capability_token()
                rec_hash: str | None = None
                rec_enc: str | None = None
                rec_exp: datetime | None = None
                if client_req_hash and len(cleaned_rec) >= 16:
                    rec_hash = hash_capability_token(cleaned_rec)
                    rec_enc = encrypt_recovery_token(
                        raw_token,
                        resource_type="thread",
                        resource_id=new_id,
                    )
                    rec_exp = now + timedelta(minutes=5)
                elif client_req_hash:
                    rec_exp = now + timedelta(minutes=5)

                db.add(
                    AgentThread(
                        thread_id=new_id,
                        owner_token_hash=token_hash,
                        user_id=verified_user_id,
                        client_request_id=None,
                        client_request_id_hash=client_req_hash,
                        recovery_secret_hash=rec_hash,
                        recovery_token_enc=rec_enc,
                        client_request_expires_at=rec_exp,
                        expires_at=now + timedelta(days=30),
                    )
                )
            return ThreadCreateResponse(thread_id=new_id, thread_token=raw_token)
        except IntegrityError as exc:
            if not client_req_hash:
                raise HTTPException(
                    status_code=409,
                    detail="Thread creation conflict.",
                ) from exc
            await db.rollback()
            async with db.begin():
                existing = (
                    await db.execute(
                        select(AgentThread)
                        .where(AgentThread.client_request_id_hash == client_req_hash)
                        .with_for_update()
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    return await _recover_existing_thread(
                        db, existing, x_tabi_recovery_secret
                    )
            raise HTTPException(
                status_code=409,
                detail="Thread creation conflict.",
            ) from exc


@router.post("/chat", response_model=AgentStateResponse)
async def agent_chat(
    payload: AgentChatRequest,
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
    current_user: User | None = Depends(get_optional_user),
) -> AgentStateResponse:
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
    thread_id, minted_token = await resolve_or_mint_thread(
        payload.thread_id, x_tabi_thread_token, user_id=verified_user_id
    )
    display_currency = (
        normalize_currency(current_user.preferred_currency)
        if verified_user_id and current_user and current_user.preferred_currency
        else DEFAULT_DISPLAY_CURRENCY
    )
    graph = get_compiled_graph()
    turn_input = _build_turn_input(thread_id, payload, display_currency=display_currency)
    config = {"configurable": {"thread_id": thread_id}}

    final_state = await graph.ainvoke(turn_input, config=config)
    return _state_to_response(thread_id, final_state, thread_token=minted_token)


@router.post("/stream")
async def agent_stream(
    payload: AgentChatRequest,
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
    current_user: User | None = Depends(get_optional_user),
) -> StreamingResponse:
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
    thread_id, minted_token = await resolve_or_mint_thread(
        payload.thread_id, x_tabi_thread_token, user_id=verified_user_id
    )
    display_currency = (
        normalize_currency(current_user.preferred_currency)
        if verified_user_id and current_user and current_user.preferred_currency
        else DEFAULT_DISPLAY_CURRENCY
    )
    graph = get_compiled_graph()
    turn_input = _build_turn_input(thread_id, payload, display_currency=display_currency)
    config = {"configurable": {"thread_id": thread_id}}

    async def event_generator() -> AsyncGenerator[str, None]:
        phase_payload: dict[str, Any] = {"thread_id": thread_id, "phase": "discover"}
        if minted_token:
            phase_payload["thread_token"] = minted_token
        yield _format_sse("phase", phase_payload)

        final_state = await graph.ainvoke(turn_input, config=config)
        resp = _state_to_response(thread_id, final_state, thread_token=minted_token)

        yield _format_sse("phase", {"thread_id": thread_id, "phase": resp.phase})

        if resp.candidate_stays and resp.show_stay_cards:
            yield _format_sse("stays", {"stays": resp.candidate_stays})

        if resp.booking_draft or resp.selected_stay:
            yield _format_sse(
                "booking",
                {
                    "selected_stay": resp.selected_stay,
                    "booking_draft": resp.booking_draft,
                },
            )

        if resp.itinerary:
            yield _format_sse("itinerary", resp.itinerary)

        # Stream reply in smooth word chunks
        words = resp.reply.split(" ")
        for idx in range(0, len(words), 4):
            chunk = " ".join(words[idx : idx + 4])
            if idx + 4 < len(words):
                chunk += " "
            yield _format_sse("token", {"text": chunk})
            await asyncio.sleep(0.015)

        yield _format_sse("done", resp.model_dump())

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/threads/{thread_id}", response_model=AgentStateResponse)
async def get_agent_thread(
    thread_id: str,
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
) -> AgentStateResponse:
    await authorize_existing_thread(thread_id, x_tabi_thread_token)
    graph = get_compiled_graph()
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await graph.aget_state(config=config)

    if not snapshot or not snapshot.values:
        raise HTTPException(
            status_code=404,
            detail="Thread not found",
        )

    return _state_to_response(thread_id, snapshot.values)


@router.post("/threads/{thread_id}/send-report", response_model=SendReportResponse)
async def send_thread_report(
    thread_id: str,
    payload: SendReportRequest,
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
) -> SendReportResponse:
    await authorize_existing_thread(thread_id, x_tabi_thread_token)
    graph = get_compiled_graph()
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await graph.aget_state(config=config)

    if not snapshot or not snapshot.values:
        raise HTTPException(
            status_code=404,
            detail="Thread not found",
        )

    state = snapshot.values
    dossier_payload = {
        "stay": state.get("selected_stay"),
        "booking": state.get("booking_draft"),
        "itinerary": state.get("itinerary"),
    }

    async with AsyncSessionLocal() as db:
        thread_owner_id = (
            await db.execute(
                select(AgentThread.user_id).where(AgentThread.thread_id == thread_id)
            )
        ).scalar_one_or_none()

    email_status = await dispatch_travel_dossier(
        dossier_payload=dossier_payload,
        recipient_email=payload.recipient_email,
        thread_id=thread_id,
        itinerary_id=(state.get("itinerary") or {}).get("saved_itinerary_id"),
        owner_user_id=thread_owner_id,
    )

    await graph.aupdate_state(
        config,
        {
            "phase": "email",
            "email_status": email_status,
        },
    )

    return SendReportResponse(
        thread_id=thread_id,
        phase="email",
        email_status=email_status,
    )


@router.get("/threads/{thread_id}/dossier-preview", response_class=HTMLResponse)
async def preview_thread_dossier(
    thread_id: str,
    x_tabi_thread_token: str | None = Header(default=None, alias="X-Tabi-Thread-Token"),
) -> HTMLResponse:
    await authorize_existing_thread(thread_id, x_tabi_thread_token)
    graph = get_compiled_graph()
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await graph.aget_state(config=config)

    if not snapshot or not snapshot.values:
        raise HTTPException(
            status_code=404,
            detail="Thread not found",
        )

    state = snapshot.values
    dossier_payload = {
        "stay": state.get("selected_stay"),
        "booking": state.get("booking_draft"),
        "itinerary": state.get("itinerary"),
    }
    recipient = (
        (state.get("email_status") or {}).get("recipient_email")
        or (state.get("booking_draft") or {}).get("guest_email")
        or "traveler@tabi.travel"
    )
    _subject, html_body = render_travel_dossier_html(
        dossier_payload=dossier_payload,
        recipient_email=str(recipient),
        thread_id=thread_id,
    )
    return HTMLResponse(content=html_body, status_code=200)
