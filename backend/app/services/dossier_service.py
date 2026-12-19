"""Travel dossier HTML/text formatter and SMTP email dispatcher."""

import asyncio
import hashlib
import html
import json
import logging
import re
from typing import Any
from uuid import UUID

from sqlalchemy import update

from app.core.config import Settings
from app.db.models import Itinerary
from app.db.session import AsyncSessionLocal
from app.services.email_service import EmailDeliveryError, send_travel_dossier_email
from app.services.pricing_service import (
    calculate_itinerary_local_spend,
    calculate_service_fee,
    format_currency_amount,
    normalize_currency,
    normalize_price_source,
    resolve_cleaning_fee,
)

logger = logging.getLogger("tabi.dossier")

_EMAIL_RE = re.compile(r"^[^@\s\r\n]+@[^@\s\r\n]+\.[^@\s\r\n]+$")


def render_travel_dossier_html(
    dossier_payload: dict[str, Any],
    recipient_email: str,
    thread_id: str,
) -> tuple[str, str]:
    """Render an editorial Tabi HTML travel dossier and return (subject, html_body)."""
    stay = dossier_payload.get("stay") or {}
    booking = dossier_payload.get("booking") or {}
    itinerary = dossier_payload.get("itinerary") or {}

    stay_title = str(
        stay.get("title") or itinerary.get("stay_title") or "Curated Tabi Stay"
    )
    stay_location = str(stay.get("location") or itinerary.get("location") or "")
    hero_image = ""
    images = stay.get("images")
    if isinstance(images, dict):
        hero_image = str(images.get("hero") or "")

    currency = normalize_currency(
        str(
            booking.get("currency")
            or itinerary.get("currency")
            or stay.get("currency")
            or "USD"
        )
    )
    price_source = normalize_price_source(
        str(
            booking.get("price_source")
            or itinerary.get("accommodation_price_source")
            or stay.get("price_source")
            or "demo"
        )
    )
    nightly_rate = int(stay.get("price_per_night") or 0)
    nights = int(booking.get("nights") or itinerary.get("booking_nights") or len(itinerary.get("days") or []) or 3)
    itinerary_days = int(itinerary.get("itinerary_days") or len(itinerary.get("days") or []) or nights)
    guests = int(booking.get("guests") or stay.get("max_guests") or 2)
    check_in = str(booking.get("check_in") or itinerary.get("check_in") or "Flexible Check-in")
    check_out = str(booking.get("check_out") or itinerary.get("check_out") or "Flexible Check-out")
    booking_id = str(booking.get("booking_id") or "Preview Draft")
    booking_status = "Confirmed" if booking.get("confirmed") else "Draft / Pending"

    subtotal = nightly_rate * nights
    default_clean_fee, _, default_clean_src = resolve_cleaning_fee(
        currency,
        stay.get("cleaning_fee_override"),
        stay.get("cleaning_fee_source"),
    )
    cleaning_fee = int(
        booking.get("cleaning_fee")
        if booking.get("cleaning_fee") is not None
        else (itinerary.get("cleaning_fee") if itinerary.get("cleaning_fee") is not None else default_clean_fee)
    )
    cleaning_fee_source = normalize_price_source(
        str(booking.get("cleaning_fee_source") or itinerary.get("cleaning_fee_source") or default_clean_src)
    )
    service_fee = int(
        booking.get("service_fee")
        if booking.get("service_fee") is not None
        else (itinerary.get("service_fee") if itinerary.get("service_fee") is not None else calculate_service_fee(subtotal))
    )
    stay_total = int(booking.get("total_price") or itinerary.get("accommodation_cost") or (subtotal + cleaning_fee + service_fee))
    default_local_spend, _, _ = calculate_itinerary_local_spend(itinerary_days, currency)
    activity_estimate = int(
        itinerary.get("local_spend_estimate")
        if itinerary.get("local_spend_estimate") is not None
        else default_local_spend
    )
    estimated_budget = int(itinerary.get("estimated_budget") or (stay_total + activity_estimate))
    budget_cmp = itinerary.get("budget_comparison") if isinstance(itinerary.get("budget_comparison"), dict) else None
    budget_row_html = ""
    if budget_cmp:
        b_disp = html.escape(str(budget_cmp.get("budget_display_str") or ""))
        b_scope = html.escape(str(budget_cmp.get("budget_scope") or "total_trip").replace("_", " "))
        b_status = "Within budget" if budget_cmp.get("within_budget") else "Exceeds budget (user confirmed)"
        budget_row_html = (
            f'<tr><td style="padding:4px 0;color:#6B7280;">Confirmed budget ({b_scope})</td>'
            f'<td align="right" style="padding:4px 0;font-weight:600;">{b_disp} &middot; {html.escape(b_status)}</td></tr>'
        )

    days: list[dict[str, Any]] = itinerary.get("days") or []
    days_html_blocks: list[str] = []
    for day in days:
        d_num = html.escape(str(day.get("day", "")))
        d_title = html.escape(str(day.get("title", "")))
        morning = html.escape(str(day.get("morning", "")))
        afternoon = html.escape(str(day.get("afternoon", "")))
        evening = html.escape(str(day.get("evening", "")))
        days_html_blocks.append(
            f"""
            <div style="background:#FFFFFF;border:1px solid #E5E0D8;border-radius:14px;padding:18px;margin-bottom:14px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#E84C3D;text-transform:uppercase;">
                Day {d_num} &middot; {d_title}
              </div>
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;font-size:13px;line-height:1.55;color:#1C1917;">
                <tr><td style="padding:4px 0;"><strong style="color:#E84C3D;">Morning:</strong> {morning}</td></tr>
                <tr><td style="padding:4px 0;"><strong style="color:#E84C3D;">Afternoon:</strong> {afternoon}</td></tr>
                <tr><td style="padding:4px 0;"><strong style="color:#E84C3D;">Evening:</strong> {evening}</td></tr>
              </table>
            </div>
            """
        )

    days_section = (
        "".join(days_html_blocks)
        if days_html_blocks
        else '<p style="font-size:13px;color:#6B7280;">No day-by-day itinerary attached yet.</p>'
    )

    subject = f"Your Tabi Trip Dossier — {stay_title}"
    hero_block = (
        f'<p style="margin:8px 0 0;font-size:12px;color:#6B7280;">Hero asset: {html.escape(hero_image)}</p>'
        if hero_image
        else ""
    )

    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>{html.escape(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF8F5;color:#1C1917;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:640px;margin:0 auto;background:#FAF8F5;">
    <div style="border-bottom:2px solid #E84C3D;padding-bottom:16px;margin-bottom:20px;">
      <span style="font-size:24px;font-weight:800;letter-spacing:0.06em;color:#1C1917;">Tabi</span>
      <span style="float:right;font-size:11px;font-weight:700;letter-spacing:0.12em;color:#E84C3D;text-transform:uppercase;padding-top:6px;">
        Travel Dossier
      </span>
    </div>

    <div style="background:#FFFFFF;border:1px solid #E5E0D8;border-radius:16px;padding:22px;margin-bottom:18px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#E84C3D;text-transform:uppercase;">
        Selected Stay &amp; Reservation
      </div>
      <h1 style="margin:6px 0 4px;font-size:22px;color:#1C1917;">{html.escape(stay_title)}</h1>
      <p style="margin:0;font-size:14px;color:#4B5563;">{html.escape(stay_location)}</p>
      {hero_block}
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;border-top:1px solid #E5E0D8;padding-top:12px;font-size:13px;">
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Check-in / Check-out</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#1C1917;">{html.escape(check_in)} &rarr; {html.escape(check_out)} ({nights} nights)</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Guests</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#1C1917;">{guests}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Reference &amp; Status</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#1C1917;">{html.escape(booking_id)} &middot; {html.escape(booking_status)}</td>
        </tr>
      </table>
    </div>

    <div style="background:#FFFFFF;border:1px solid #E5E0D8;border-radius:16px;padding:22px;margin-bottom:18px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#E84C3D;text-transform:uppercase;">
        Cost Breakdown
      </div>
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:13px;">
        <tr>
          <td style="padding:4px 0;color:#6B7280;">{html.escape(format_currency_amount(nightly_rate, currency))} &times; {nights} nights</td>
          <td align="right" style="padding:4px 0;font-weight:600;">{html.escape(format_currency_amount(subtotal, currency))} {html.escape(currency)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Cleaning fee ({html.escape(cleaning_fee_source)})</td>
          <td align="right" style="padding:4px 0;font-weight:600;">{html.escape(format_currency_amount(cleaning_fee, currency))} {html.escape(currency)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Tabi service fee</td>
          <td align="right" style="padding:4px 0;font-weight:600;">{html.escape(format_currency_amount(service_fee, currency))} {html.escape(currency)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Estimated local dining &amp; activities ({itinerary_days} days, indicative)</td>
          <td align="right" style="padding:4px 0;font-weight:600;">{html.escape(format_currency_amount(activity_estimate, currency))} {html.escape(currency)}</td>
        </tr>
        {budget_row_html}
        <tr>
          <td style="padding:10px 0 0;border-top:1px solid #E5E0D8;font-size:15px;font-weight:700;color:#1C1917;">Grand Total Estimate ({html.escape(currency)})</td>
          <td align="right" style="padding:10px 0 0;border-top:1px solid #E5E0D8;font-size:15px;font-weight:700;color:#E84C3D;">{html.escape(format_currency_amount(estimated_budget, currency))} {html.escape(currency)}</td>
        </tr>
        <tr>
          <td colspan="2" style="padding:6px 0 0;font-size:11px;color:#6B7280;">Accommodation source: {html.escape(price_source)} &middot; Cleaning fee: {html.escape(cleaning_fee_source)} &middot; Local spend: indicative</td>
        </tr>
      </table>
    </div>

    <div style="margin-bottom:18px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#E84C3D;text-transform:uppercase;margin-bottom:10px;">
        Day-by-Day Itinerary
      </div>
      {days_section}
    </div>

    <p style="font-size:11px;color:#6B7280;text-align:center;margin-top:20px;">
      Prepared for {html.escape(recipient_email)} &middot; Thread {html.escape(thread_id)} &middot; Tabi Travel
    </p>
  </div>
</body>
</html>"""

    return subject, html_body


def render_travel_dossier_text(
    dossier_payload: dict[str, Any],
    recipient_email: str,
    thread_id: str,
) -> str:
    """Render a clean plain-text fallback for the Tabi travel dossier email."""
    stay = dossier_payload.get("stay") or {}
    booking = dossier_payload.get("booking") or {}
    itinerary = dossier_payload.get("itinerary") or {}
    stay_title = str(
        stay.get("title") or itinerary.get("stay_title") or "Curated Tabi Stay"
    )
    stay_location = str(stay.get("location") or itinerary.get("location") or "")
    currency = normalize_currency(
        str(booking.get("currency") or itinerary.get("currency") or stay.get("currency") or "USD")
    )
    price_source = normalize_price_source(
        str(booking.get("price_source") or itinerary.get("accommodation_price_source") or stay.get("price_source") or "demo")
    )
    nights = int(booking.get("nights") or itinerary.get("booking_nights") or len(itinerary.get("days") or []) or 3)
    itinerary_days = int(itinerary.get("itinerary_days") or len(itinerary.get("days") or []) or nights)
    accom_cost = int(booking.get("total_price") or itinerary.get("accommodation_cost") or 0)
    cleaning_fee = int(booking.get("cleaning_fee") or itinerary.get("cleaning_fee") or 0)
    service_fee = int(booking.get("service_fee") or itinerary.get("service_fee") or 0)
    local_spend = int(itinerary.get("local_spend_estimate") or 0)
    est_total = int(itinerary.get("estimated_budget") or (accom_cost + local_spend))
    lines = [
        f"TABI TRAVEL DOSSIER — {stay_title}",
        stay_location,
        f"Dates: {booking.get('check_in') or itinerary.get('check_in') or 'Flexible'} -> {booking.get('check_out') or itinerary.get('check_out') or 'Flexible'} ({nights} nights)",
        f"Cost Breakdown ({currency}, accommodation source: {price_source}):",
        f"  Accommodation ({nights} nights, incl. cleaning {format_currency_amount(cleaning_fee, currency)} & service {format_currency_amount(service_fee, currency)}): {format_currency_amount(accom_cost, currency)} {currency}",
        f"  Indicative local spend ({itinerary_days} days): {format_currency_amount(local_spend, currency)} {currency}",
        f"  Combined estimate: {format_currency_amount(est_total, currency)} {currency}",
    ]
    budget_cmp = itinerary.get("budget_comparison") if isinstance(itinerary.get("budget_comparison"), dict) else None
    if budget_cmp:
        b_status = "within budget" if budget_cmp.get("within_budget") else "exceeds budget (user confirmed)"
        lines.append(f"  Confirmed budget ({budget_cmp.get('budget_scope', 'total_trip')}): {budget_cmp.get('budget_display_str', '')} ({b_status})")
    lines.append("")
    for day in itinerary.get("days") or []:
        lines.append(f"Day {day.get('day', '')}: {day.get('title', '')}")
        if day.get("morning"):
            lines.append(f"  Morning: {day['morning']}")
        if day.get("afternoon"):
            lines.append(f"  Afternoon: {day['afternoon']}")
        if day.get("evening"):
            lines.append(f"  Evening: {day['evening']}")
        lines.append("")
    lines.append(f"Prepared for {recipient_email} | Thread {thread_id}")
    return "\n".join(lines).strip()


def compute_dossier_idempotency_key(
    *,
    thread_id: str,
    itinerary_id: str | None,
    recipient_email: str,
    dossier_payload: dict[str, Any],
) -> str:
    """Compute a deterministic Resend Idempotency-Key for a dossier + recipient."""
    canonical = json.dumps(
        {
            "thread_id": thread_id,
            "itinerary_id": itinerary_id or "",
            "recipient_email": recipient_email.strip().lower(),
            "dossier": dossier_payload,
        },
        sort_keys=True,
        default=str,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:40]
    return f"dossier:{digest}"


async def _mark_itinerary_email_sent(
    thread_id: str,
    itinerary_id: str | None = None,
    owner_user_id: UUID | None = None,
) -> None:
    """Mark matching owned saved itinerary as emailed only after provider acceptance."""
    if not itinerary_id:
        return
    try:
        it_uuid = UUID(str(itinerary_id))
    except ValueError:
        return

    async with AsyncSessionLocal() as db:
        ownership_clause = (
            Itinerary.user_id == owner_user_id
            if owner_user_id is not None
            else Itinerary.user_id.is_(None)
        )
        await db.execute(
            update(Itinerary)
            .where(
                Itinerary.id == it_uuid,
                Itinerary.thread_id == thread_id,
                ownership_clause,
            )
            .values(email_sent=True)
        )
        await db.commit()


async def dispatch_travel_dossier(
    dossier_payload: dict[str, Any],
    recipient_email: str,
    thread_id: str,
    itinerary_id: str | None = None,
    *,
    owner_user_id: UUID | None = None,
    idempotency_key: str | None = None,
    cfg: Settings | None = None,
    max_transient_attempts: int = 2,
) -> dict[str, Any]:
    """Render travel dossier HTML and send via Gmail SMTP with idempotency & retry."""
    cleaned_recipient = (recipient_email or "").strip().lower()
    if not cleaned_recipient or not _EMAIL_RE.match(cleaned_recipient):
        return {
            "sent": False,
            "ready_to_send": False,
            "mode": "invalid-recipient",
            "error_code": "invalid_recipient",
            "recipient_email": cleaned_recipient or None,
            "subject": None,
            "error": "Invalid recipient email address.",
            "html_preview": None,
            "webhook_response": None,
        }

    subject, html_body = render_travel_dossier_html(
        dossier_payload=dossier_payload,
        recipient_email=cleaned_recipient,
        thread_id=thread_id,
    )
    text_body = render_travel_dossier_text(
        dossier_payload=dossier_payload,
        recipient_email=cleaned_recipient,
        thread_id=thread_id,
    )
    idem_key = idempotency_key or compute_dossier_idempotency_key(
        thread_id=thread_id,
        itinerary_id=itinerary_id,
        recipient_email=cleaned_recipient,
        dossier_payload=dossier_payload,
    )

    attempts = max(1, max_transient_attempts)
    last_exc: EmailDeliveryError | None = None
    for attempt in range(1, attempts + 1):
        try:
            res = await send_travel_dossier_email(
                recipient_email=cleaned_recipient,
                subject=subject,
                html_body=html_body,
                text_body=text_body,
                idempotency_key=idem_key,
                cfg=cfg,
            )
            await _mark_itinerary_email_sent(
                thread_id=thread_id,
                itinerary_id=itinerary_id,
                owner_user_id=owner_user_id,
            )
            return {
                "sent": True,
                "ready_to_send": True,
                "mode": "smtp",
                "provider_message_id": res.get("provider_message_id"),
                "idempotency_key": idem_key,
                "recipient_email": cleaned_recipient,
                "subject": subject,
                "html_preview": html_body,
                "webhook_response": None,
            }
        except EmailDeliveryError as exc:
            last_exc = exc
            if not exc.is_transient or attempt >= attempts:
                break
            await asyncio.sleep(0.25 * attempt)

    assert last_exc is not None
    logger.warning(
        "Travel dossier delivery failed (thread_id=%s error_code=%s)",
        thread_id,
        last_exc.error_code,
    )
    fallback_mode = (
        "queued-fallback"
        if last_exc.error_code == "configuration_error"
        else "delivery-failed"
    )
    return {
        "sent": False,
        "ready_to_send": True,
        "mode": fallback_mode,
        "error_code": last_exc.error_code,
        "idempotency_key": idem_key,
        "recipient_email": cleaned_recipient,
        "subject": subject,
        "error": last_exc.message,
        "html_preview": html_body,
        "webhook_response": None,
    }
