"""Transactional email delivery service powered by Brevo API (production) and Gmail SMTP (local fallback)."""

import asyncio
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import make_msgid, parseaddr
import html
import logging
import smtplib
import ssl
from typing import Any
from urllib.parse import quote, urlsplit
from uuid import UUID

import httpx
from sqlalchemy import or_, select

from app.core.auth import hash_session_token
from app.core.config import Settings, settings
from app.services.pricing_service import (
    format_currency_amount,
    normalize_currency,
    normalize_price_source,
)
from app.core.security import decrypt_recovery_token
from app.db.models import (
    Booking,
    EmailOutbox,
    EmailVerificationToken,
    PasswordResetToken,
    User,
)
from app.db.session import AsyncSessionLocal

logger = logging.getLogger("tabi.email")


class EmailDeliveryError(Exception):
    """Raised when transactional email configuration is missing or SMTP delivery fails."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int = 502,
        error_code: str = "delivery_error",
        is_transient: bool = True,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code
        self.is_transient = is_transient


def _build_frontend_action_url(
    path: str,
    raw_token: str,
    *,
    cfg: Settings | None = None,
) -> str:
    """Validate frontend origin and construct an expiring action URL without logging tokens."""
    active_cfg = cfg or settings
    origin = (active_cfg.frontend_origin or "").strip().rstrip("/")
    parsed = urlsplit(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise EmailDeliveryError(
            "Invalid frontend origin configuration for action URL.",
            status_code=500,
            error_code="configuration_error",
            is_transient=False,
        )
    if (active_cfg.environment or "").strip().lower() == "production" and parsed.scheme != "https":
        raise EmailDeliveryError(
            "Production action URLs must use HTTPS.",
            status_code=500,
            error_code="configuration_error",
            is_transient=False,
        )
    return f"{origin}{path}?token={quote(raw_token, safe='')}"


def build_verification_url(raw_token: str, *, cfg: Settings | None = None) -> str:
    return _build_frontend_action_url("/verify-email", raw_token, cfg=cfg)


def build_password_reset_url(raw_token: str, *, cfg: Settings | None = None) -> str:
    return _build_frontend_action_url("/reset-password", raw_token, cfg=cfg)


def build_booking_details_url(
    *,
    is_authenticated: bool,
    stay_slug: str | None = None,
    cfg: Settings | None = None,
) -> str | None:
    """Build a safe non-secret URL for viewing the booking or stay."""
    active_cfg = cfg or settings
    origin = (active_cfg.frontend_origin or "").strip().rstrip("/")
    parsed = urlsplit(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    if (active_cfg.environment or "").strip().lower() == "production" and parsed.scheme != "https":
        return None
    if is_authenticated:
        return f"{origin}/dashboard?tab=bookings"
    cleaned_slug = (stay_slug or "").strip().strip("/")
    if cleaned_slug:
        return f"{origin}/stays/{quote(cleaned_slug, safe='-')}"
    return origin


def render_booking_confirmation_email_html(
    recipient_name: str,
    payload: dict[str, Any],
    *,
    booking_url: str | None = None,
) -> tuple[str, str]:
    """Render an editorial Tabi booking confirmation email without secrets or tokens."""
    stay_title = str(payload.get("stay_title") or "Curated Tabi Stay")
    stay_location = str(payload.get("stay_location") or "")
    booking_ref = str(payload.get("booking_ref") or "CONFIRMED")
    check_in = str(payload.get("check_in") or "")
    check_out = str(payload.get("check_out") or "")
    nights = int(payload.get("nights") or 1)
    guests = int(payload.get("guests") or 1)
    cleaning_fee = int(payload.get("cleaning_fee") or 0)
    service_fee = int(payload.get("service_fee") or 0)
    total_price = int(payload.get("total_price") or 0)
    currency = normalize_currency(str(payload.get("currency") or "USD"))
    price_source = normalize_price_source(str(payload.get("price_source") or "demo"))
    cleaning_fee_source = normalize_price_source(str(payload.get("cleaning_fee_source") or "demo"))
    display_currency = payload.get("display_currency")
    display_total_snapshot = payload.get("display_total_snapshot")
    fx_rate_snapshot = payload.get("fx_rate_snapshot")
    status_label = str(payload.get("status") or "confirmed").capitalize()

    rooms_list = payload.get("rooms") if isinstance(payload.get("rooms"), list) else []
    rooms_rows = "".join(
        f'<tr><td style="padding:4px 0;color:#4B5563;">{int(r.get("units", 1))}&times; {html.escape(str(r.get("name", "Sanctuary Room")))} ({int(r.get("guests", 1))} guests)</td>'
        f'<td align="right" style="padding:4px 0;font-weight:600;color:#1C1917;">{html.escape(format_currency_amount(int(r.get("nightly_rate", 0)), currency))}/night</td></tr>'
        for r in rooms_list
        if isinstance(r, dict)
    )
    if not rooms_rows:
        rooms_rows = '<tr><td colspan="2" style="padding:4px 0;color:#4B5563;">Sanctuary accommodation</td></tr>'

    cta_block = ""
    if booking_url:
        safe_url = html.escape(booking_url, quote=True)
        cta_label = "View in Dashboard" if payload.get("is_authenticated") else "View Property"
        cta_block = f"""
    <p style="margin:24px 0 8px;">
      <a href="{safe_url}" style="display:inline-block;background:#E84C3D;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:12px 24px;border-radius:999px;">
        {cta_label}
      </a>
    </p>"""

    subject = f"Booking Confirmed ({booking_ref}) — {stay_title}"
    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>{html.escape(subject)}</title></head>
<body style="margin:0;padding:32px 16px;background:#FAF8F5;font-family:Inter,Arial,sans-serif;color:#1C1917;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E0D8;border-radius:20px;padding:32px;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;color:#E84C3D;text-transform:uppercase;">TABI</div>
    <h1 style="margin:10px 0 8px;font-size:24px;line-height:1.25;color:#1C1917;">Your stay is confirmed</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4B5563;">
      Namaste {html.escape(recipient_name)}, thank you for reserving with Tabi. Here are your confirmed booking details.
    </p>

    <div style="background:#FAF8F5;border:1px solid #E5E0D8;border-radius:14px;padding:16px;margin-bottom:18px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;color:#E84C3D;text-transform:uppercase;">
        Reference {html.escape(booking_ref)} &middot; {html.escape(status_label)}
      </div>
      <div style="margin-top:6px;font-size:17px;font-weight:700;color:#1C1917;">{html.escape(stay_title)}</div>
      <div style="margin-top:2px;font-size:13px;color:#6B7280;">{html.escape(stay_location)}</div>
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;border-top:1px solid #E5E0D8;padding-top:10px;font-size:13px;">
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Dates</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#1C1917;">{html.escape(check_in)} &rarr; {html.escape(check_out)} ({nights} nights)</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#6B7280;">Guests</td>
          <td align="right" style="padding:4px 0;font-weight:600;color:#1C1917;">{guests}</td>
        </tr>
      </table>
    </div>

    <table width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;margin-bottom:14px;">
      {rooms_rows}
      <tr>
        <td style="padding:8px 0 4px;border-top:1px solid #E5E0D8;color:#6B7280;">Cleaning fee ({html.escape(cleaning_fee_source)})</td>
        <td align="right" style="padding:8px 0 4px;border-top:1px solid #E5E0D8;font-weight:600;">{html.escape(format_currency_amount(cleaning_fee, currency))} {html.escape(currency)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;color:#6B7280;">Tabi service fee</td>
        <td align="right" style="padding:4px 0;font-weight:600;">{html.escape(format_currency_amount(service_fee, currency))} {html.escape(currency)}</td>
      </tr>
      <tr>
        <td style="padding:10px 0 0;border-top:1px solid #E5E0D8;font-size:15px;font-weight:700;color:#1C1917;">Total Confirmed ({html.escape(currency)})</td>
        <td align="right" style="padding:10px 0 0;border-top:1px solid #E5E0D8;font-size:15px;font-weight:700;color:#E84C3D;">{html.escape(format_currency_amount(total_price, currency))} {html.escape(currency)}</td>
      </tr>
      {f'<tr><td style="padding:4px 0;font-size:11px;color:#6B7280;">Estimated display equivalent (fx {fx_rate_snapshot})</td><td align="right" style="padding:4px 0;font-size:11px;color:#6B7280;">Est. {html.escape(format_currency_amount(int(display_total_snapshot), str(display_currency)))} {html.escape(str(display_currency))}</td></tr>' if display_currency and display_total_snapshot is not None and str(display_currency).upper() != currency else ''}
      {f'<tr><td colspan="2" style="padding:6px 0 0;font-size:11px;color:#6B7280;">Pricing provenance: {html.escape(price_source)} nightly rate; {html.escape(cleaning_fee_source)} cleaning fee.</td></tr>' if price_source != 'actual' or cleaning_fee_source != 'actual' else ''}
    </table>
    {cta_block}
  </div>
</body>
</html>"""
    return subject, html_body


def render_booking_confirmation_email_text(
    recipient_name: str,
    payload: dict[str, Any],
    *,
    booking_url: str | None = None,
) -> str:
    stay_title = str(payload.get("stay_title") or "Curated Tabi Stay")
    booking_ref = str(payload.get("booking_ref") or "CONFIRMED")
    check_in = str(payload.get("check_in") or "")
    check_out = str(payload.get("check_out") or "")
    guests = int(payload.get("guests") or 1)
    total_price = int(payload.get("total_price") or 0)
    currency = normalize_currency(str(payload.get("currency") or "USD"))
    status_label = str(payload.get("status") or "confirmed").upper()
    lines = [
        f"Namaste {recipient_name},",
        "",
        f"Your Tabi booking is {status_label}.",
        f"Reference: {booking_ref}",
        f"Property: {stay_title}",
        f"Dates: {check_in} -> {check_out}",
        f"Guests: {guests}",
        f"Total: {format_currency_amount(total_price, currency)} {currency}",
    ]
    if booking_url:
        lines.extend(["", f"Details: {booking_url}"])
    return "\n".join(lines)


def render_verification_email_html(full_name: str, verification_url: str, ttl_hours: int) -> str:
    """Render an editorial Tabi verification email body."""
    safe_name = html.escape(full_name)
    safe_url = html.escape(verification_url, quote=True)
    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Verify your Tabi account</title></head>
<body style="margin:0;padding:32px 16px;background:#FAF8F5;font-family:Inter,Arial,sans-serif;color:#1C1917;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E0D8;border-radius:20px;padding:32px;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;color:#E84C3D;text-transform:uppercase;">TABI</div>
    <h1 style="margin:10px 0 12px;font-size:24px;line-height:1.25;color:#1C1917;">Verify your email address</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4B5563;">
      Namaste {safe_name}, welcome to Tabi. Confirm your email address to activate your account and access your curated stays and dashboard.
    </p>
    <p style="margin:24px 0;">
      <a href="{safe_url}" style="display:inline-block;background:#E84C3D;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:12px 24px;border-radius:999px;">
        Verify Email
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#6B7280;">
      This verification link expires in {ttl_hours} hours and can only be used once. If you did not create a Tabi account, you can safely ignore this message.
    </p>
  </div>
</body>
</html>"""


def render_password_reset_email_html(full_name: str, reset_url: str, ttl_minutes: int) -> str:
    """Render an editorial Tabi password-reset email body."""
    safe_name = html.escape(full_name)
    safe_url = html.escape(reset_url, quote=True)
    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Reset your Tabi password</title></head>
<body style="margin:0;padding:32px 16px;background:#FAF8F5;font-family:Inter,Arial,sans-serif;color:#1C1917;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E0D8;border-radius:20px;padding:32px;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;color:#E84C3D;text-transform:uppercase;">TABI</div>
    <h1 style="margin:10px 0 12px;font-size:24px;line-height:1.25;color:#1C1917;">Reset your password</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4B5563;">
      Namaste {safe_name}, we received a request to reset the password for your Tabi account. Use the button below to choose a new password.
    </p>
    <p style="margin:24px 0;">
      <a href="{safe_url}" style="display:inline-block;background:#E84C3D;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:12px 24px;border-radius:999px;">
        Reset Password
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#6B7280;">
      This reset link expires in {ttl_minutes} minutes and can only be used once. If you did not request a password reset, you can safely ignore this email.
    </p>
  </div>
</body>
</html>"""


def _has_brevo_config(cfg: Settings) -> bool:
    """Return True when Brevo API key and a valid sender address are configured."""
    api_key = (cfg.brevo_api_key or "").strip()
    from_email = (cfg.brevo_from_email or cfg.smtp_from_email or "").strip()
    return bool(api_key and from_email and "@" in from_email)


def _has_smtp_config(cfg: Settings) -> bool:
    """Return True when mandatory SMTP settings and sender address are configured."""
    host = (cfg.smtp_host or "").strip()
    username = (cfg.smtp_username or "").strip()
    password = (cfg.smtp_password or "").strip()
    from_email = (cfg.smtp_from_email or "").strip()
    port = int(cfg.smtp_port or 0)
    return bool(
        host
        and 0 < port <= 65535
        and username
        and password
        and from_email
        and "@" in from_email
    )


def is_email_configured(cfg: Settings | None = None) -> bool:
    """Return True when Brevo API (preferred/production) or SMTP fallback is configured."""
    active_cfg = cfg or settings
    if _has_brevo_config(active_cfg):
        return True
    if (active_cfg.environment or "").strip().lower() == "production":
        return False
    return _has_smtp_config(active_cfg)


def _parse_sender(from_email: str) -> dict[str, str]:
    """Parse an RFC 5322 sender string into Brevo's {name, email} payload."""
    name, addr = parseaddr(from_email.strip())
    email = addr.strip() or from_email.strip()
    return {"name": name.strip() or "Tabi", "email": email}


async def _send_brevo_email(
    *,
    recipient_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    cfg: Settings,
) -> dict[str, Any]:
    """Dispatch a transactional email via the Brevo HTTPS API."""
    api_key = (cfg.brevo_api_key or "").strip()
    from_email = (cfg.brevo_from_email or cfg.smtp_from_email or "").strip()
    if not api_key or not from_email or "@" not in from_email:
        raise EmailDeliveryError(
            "Transactional email provider (Brevo) is not configured.",
            status_code=503,
            error_code="configuration_error",
            is_transient=False,
        )

    api_url = (cfg.brevo_api_url or "https://api.brevo.com/v3/smtp/email").strip()
    headers = {
        "api-key": api_key,
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    payload = {
        "sender": _parse_sender(from_email),
        "to": [{"email": recipient_email}],
        "subject": subject,
        "htmlContent": html_body,
        "textContent": text_body,
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(api_url, headers=headers, json=payload)
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        logger.warning("Brevo API network error (%s)", type(exc).__name__)
        raise EmailDeliveryError(
            "Email provider network error.",
            status_code=502,
            error_code="network_error",
            is_transient=True,
        ) from exc

    status_code = response.status_code
    if status_code in (401, 403):
        logger.warning("Brevo API authentication failed (status=%s)", status_code)
        raise EmailDeliveryError(
            "Email provider authentication failed.",
            status_code=502,
            error_code="brevo_auth_error",
            is_transient=False,
        )
    if status_code == 429:
        logger.warning("Brevo API rate limited (status=429)")
        raise EmailDeliveryError(
            "Email provider rate limit exceeded.",
            status_code=503,
            error_code="brevo_rate_limit",
            is_transient=True,
        )
    if 500 <= status_code < 600:
        logger.warning("Brevo API server error (status=%s)", status_code)
        raise EmailDeliveryError(
            f"Email provider transient error ({status_code}).",
            status_code=502,
            error_code="brevo_5xx",
            is_transient=True,
        )
    if status_code < 200 or status_code >= 300:
        logger.warning("Brevo API rejected email (status=%s)", status_code)
        raise EmailDeliveryError(
            f"Email delivery rejected ({status_code}).",
            status_code=502,
            error_code="brevo_4xx",
            is_transient=False,
        )

    message_id = ""
    try:
        data = response.json() if response.content else {}
        if isinstance(data, dict):
            message_id = str(data.get("messageId") or "").strip()
    except ValueError:
        message_id = ""
    if not message_id:
        message_id = make_msgid()

    logger.info("Email accepted by Brevo API (message_id=%s)", message_id)
    return {"delivered": True, "provider_message_id": message_id}


def _send_smtp_sync(
    *,
    host: str,
    port: int,
    username: str,
    password: str,
    from_email: str,
    use_tls: bool,
    recipient_email: str,
    subject: str,
    html_body: str,
    text_body: str,
) -> str:
    """Send a multipart/alternative email synchronously over SMTP."""
    _, sender_addr = parseaddr(from_email)
    domain = sender_addr.split("@", 1)[1] if "@" in sender_addr else None
    message_id = make_msgid(domain=domain)

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = from_email
    msg["To"] = recipient_email
    msg["Message-ID"] = message_id
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(host, port, timeout=15) as server:
        if use_tls:
            server.ehlo()
            server.starttls(context=ssl.create_default_context())
            server.ehlo()
        server.login(username, password)
        server.send_message(msg)

    return message_id


async def _send_smtp_email(
    *,
    recipient_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    idempotency_key: str | None = None,
    cfg: Settings | None = None,
) -> dict[str, Any]:
    """Dispatch an email via Brevo API (when configured/production) or Gmail SMTP fallback."""
    del idempotency_key  # Handled at the outbox/dossier persistence layer.
    active_cfg = cfg or settings
    if (active_cfg.brevo_api_key or "").strip():
        return await _send_brevo_email(
            recipient_email=recipient_email,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
            cfg=active_cfg,
        )
    if (active_cfg.environment or "").strip().lower() == "production":
        raise EmailDeliveryError(
            "Transactional email provider (Brevo) is not configured for production.",
            status_code=503,
            error_code="configuration_error",
            is_transient=False,
        )
    if not is_email_configured(active_cfg):
        raise EmailDeliveryError(
            "Transactional email provider (SMTP) is not configured.",
            status_code=503,
            error_code="configuration_error",
            is_transient=False,
        )

    host = (active_cfg.smtp_host or "").strip()
    port = int(active_cfg.smtp_port)
    username = (active_cfg.smtp_username or "").strip()
    password = (active_cfg.smtp_password or "").strip()
    from_email = (active_cfg.smtp_from_email or "").strip()
    use_tls = bool(active_cfg.smtp_use_tls)

    try:
        message_id = await asyncio.to_thread(
            _send_smtp_sync,
            host=host,
            port=port,
            username=username,
            password=password,
            from_email=from_email,
            use_tls=use_tls,
            recipient_email=recipient_email,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
        )
    except smtplib.SMTPAuthenticationError as exc:
        logger.warning("SMTP authentication failed (%s)", type(exc).__name__)
        raise EmailDeliveryError(
            "Email provider authentication failed.",
            status_code=502,
            error_code="smtp_auth_error",
            is_transient=False,
        ) from exc
    except smtplib.SMTPRecipientsRefused as exc:
        logger.warning("SMTP recipient refused (%s)", type(exc).__name__)
        raise EmailDeliveryError(
            "Email provider rejected the recipient address.",
            status_code=502,
            error_code="smtp_5xx",
            is_transient=False,
        ) from exc
    except smtplib.SMTPSenderRefused as exc:
        code = getattr(exc, "smtp_code", 550)
        transient = 400 <= int(code) < 500
        err_code = "smtp_4xx" if transient else "smtp_5xx"
        logger.warning("SMTP sender refused (code=%s)", code)
        raise EmailDeliveryError(
            "Email provider rejected the sender address.",
            status_code=502,
            error_code=err_code,
            is_transient=transient,
        ) from exc
    except smtplib.SMTPResponseException as exc:
        code = int(getattr(exc, "smtp_code", 500) or 500)
        transient = 400 <= code < 500
        err_code = "smtp_4xx" if transient else "smtp_5xx"
        logger.warning("SMTP error response (code=%d)", code)
        raise EmailDeliveryError(
            "Email provider rejected the delivery request.",
            status_code=502,
            error_code=err_code,
            is_transient=transient,
        ) from exc
    except (smtplib.SMTPException, OSError, TimeoutError) as exc:
        logger.warning("SMTP network error during email dispatch (%s)", type(exc).__name__)
        raise EmailDeliveryError(
            "Email delivery failed due to network error.",
            status_code=502,
            error_code="network_error",
            is_transient=True,
        ) from exc

    logger.info("Email accepted by SMTP server (message_id=%s)", message_id)
    return {"delivered": True, "provider_message_id": message_id}


async def send_verification_email(
    *,
    recipient_email: str,
    full_name: str,
    raw_token: str,
    idempotency_key: str | None = None,
    cfg: Settings | None = None,
) -> dict[str, Any]:
    """Send a single-use verification email via Gmail SMTP."""
    active_cfg = cfg or settings
    verification_url = build_verification_url(raw_token, cfg=active_cfg)
    ttl_hours = max(1, active_cfg.auth_verification_ttl_hours)
    html_body = render_verification_email_html(full_name, verification_url, ttl_hours)
    text_body = (
        f"Namaste {full_name},\n\n"
        f"Verify your Tabi account by opening this link (expires in {ttl_hours} hours):\n"
        f"{verification_url}\n"
    )
    return await _send_smtp_email(
        recipient_email=recipient_email,
        subject="Verify your Tabi account",
        html_body=html_body,
        text_body=text_body,
        idempotency_key=idempotency_key,
        cfg=active_cfg,
    )


async def send_password_reset_email(
    *,
    recipient_email: str,
    full_name: str,
    raw_token: str,
    idempotency_key: str | None = None,
    cfg: Settings | None = None,
) -> dict[str, Any]:
    """Send a single-use password-reset email via Gmail SMTP."""
    active_cfg = cfg or settings
    reset_url = build_password_reset_url(raw_token, cfg=active_cfg)
    ttl_minutes = max(1, active_cfg.auth_password_reset_ttl_minutes)
    html_body = render_password_reset_email_html(full_name, reset_url, ttl_minutes)
    text_body = (
        f"Namaste {full_name},\n\n"
        f"Reset your Tabi password by opening this link (expires in {ttl_minutes} minutes):\n"
        f"{reset_url}\n"
    )
    return await _send_smtp_email(
        recipient_email=recipient_email,
        subject="Reset your Tabi password",
        html_body=html_body,
        text_body=text_body,
        idempotency_key=idempotency_key,
        cfg=active_cfg,
    )


async def send_travel_dossier_email(
    *,
    recipient_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    idempotency_key: str | None = None,
    cfg: Settings | None = None,
) -> dict[str, Any]:
    """Send a rendered travel dossier email via Gmail SMTP."""
    return await _send_smtp_email(
        recipient_email=recipient_email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        idempotency_key=idempotency_key,
        cfg=cfg,
    )


async def dispatch_outbox_event(
    outbox_id: UUID,
    *,
    cfg: Settings | None = None,
) -> dict[str, Any]:
    """Claim one outbox event, call Resend outside the DB transaction, and persist final state."""
    now = datetime.now(timezone.utc)
    stale_processing_cutoff = now - timedelta(minutes=2)

    recipient_email = ""
    recipient_name = ""
    idem_key = ""
    raw_token: str | None = None
    booking_payload: dict[str, Any] | None = None
    email_type = ""
    attempt_count = 0
    max_attempts = 3

    # 1. Claim phase (short DB transaction)
    async with AsyncSessionLocal() as db:
        async with db.begin():
            row = (
                await db.execute(
                    select(EmailOutbox)
                    .where(
                        EmailOutbox.id == outbox_id,
                        or_(
                            (EmailOutbox.status == "pending")
                            & (EmailOutbox.next_attempt_at <= now),
                            (EmailOutbox.status == "processing")
                            & (EmailOutbox.updated_at <= stale_processing_cutoff),
                        ),
                    )
                    .with_for_update(skip_locked=True)
                )
            ).scalar_one_or_none()
            if row is None:
                return {"status": "skipped", "reason": "not_due_or_already_claimed"}

            if row.attempt_count >= row.max_attempts:
                row.status = "failed"
                row.token_ciphertext = None
                row.last_error_code = "max_attempts_exceeded"
                row.updated_at = now
                return {"status": "failed", "reason": "max_attempts_exceeded"}

            email_type = row.email_type

            if email_type == "booking_confirmation":
                if row.booking_id is None or not isinstance(row.payload_json, dict):
                    row.status = "failed"
                    row.last_error_code = "invalid_booking_payload"
                    row.updated_at = now
                    return {"status": "failed", "reason": "invalid_booking_payload"}
                booking_row = (
                    await db.execute(
                        select(Booking).where(Booking.id == row.booking_id)
                    )
                ).scalar_one_or_none()
                if booking_row is None or booking_row.status == "cancelled":
                    row.status = "failed"
                    row.last_error_code = "booking_missing_or_cancelled"
                    row.updated_at = now
                    return {"status": "failed", "reason": "booking_missing_or_cancelled"}
                booking_payload = dict(row.payload_json)
            else:
                raw_token = decrypt_recovery_token(
                    row.token_ciphertext,
                    resource_type="email_outbox",
                    resource_id=str(row.id),
                )
                if not raw_token:
                    row.status = "failed"
                    row.token_ciphertext = None
                    row.last_error_code = "encryption_error"
                    row.updated_at = now
                    return {"status": "failed", "reason": "encryption_error"}

                # Verify linked user and token by email_type before sending
                user_row = (
                    await db.execute(select(User).where(User.id == row.user_id))
                ).scalar_one_or_none()
                token_hash = hash_session_token(raw_token)

                if email_type == "email_verification":
                    if (
                        user_row is None
                        or user_row.deleted_at is not None
                        or user_row.email_verified
                        or user_row.account_status != "pending_verification"
                    ):
                        row.status = "failed"
                        row.token_ciphertext = None
                        row.last_error_code = "user_ineligible"
                        row.updated_at = now
                        return {"status": "failed", "reason": "user_ineligible"}

                    token_row = (
                        await db.execute(
                            select(EmailVerificationToken).where(
                                EmailVerificationToken.token_hash == token_hash,
                                EmailVerificationToken.user_id == row.user_id,
                            )
                        )
                    ).scalar_one_or_none()
                elif email_type == "password_reset":
                    if (
                        user_row is None
                        or user_row.deleted_at is not None
                        or not user_row.email_verified
                        or user_row.account_status != "active"
                    ):
                        row.status = "failed"
                        row.token_ciphertext = None
                        row.last_error_code = "user_ineligible"
                        row.updated_at = now
                        return {"status": "failed", "reason": "user_ineligible"}

                    token_row = (
                        await db.execute(
                            select(PasswordResetToken).where(
                                PasswordResetToken.token_hash == token_hash,
                                PasswordResetToken.user_id == row.user_id,
                            )
                        )
                    ).scalar_one_or_none()
                else:
                    row.status = "failed"
                    row.token_ciphertext = None
                    row.last_error_code = "unsupported_email_type"
                    row.updated_at = now
                    return {"status": "failed", "reason": "unsupported_email_type"}

                if token_row is None or token_row.used_at is not None:
                    row.status = "failed"
                    row.token_ciphertext = None
                    row.last_error_code = "token_superseded_or_consumed"
                    row.updated_at = now
                    return {"status": "failed", "reason": "token_superseded_or_consumed"}

                tok_exp = (
                    token_row.expires_at
                    if token_row.expires_at.tzinfo is not None
                    else token_row.expires_at.replace(tzinfo=timezone.utc)
                )
                if now >= tok_exp:
                    row.status = "failed"
                    row.token_ciphertext = None
                    row.last_error_code = "token_expired"
                    row.updated_at = now
                    return {"status": "failed", "reason": "token_expired"}

            row.status = "processing"
            row.attempt_count += 1
            row.updated_at = now
            attempt_count = row.attempt_count
            max_attempts = row.max_attempts
            recipient_email = row.recipient_email
            recipient_name = row.recipient_name
            idem_key = row.idempotency_key

    # 2. External Resend HTTP call (NO DB transaction held)
    delivery_ok = False
    provider_msg_id: str | None = None
    err_code: str | None = None
    is_transient = False
    try:
        if email_type == "booking_confirmation":
            assert booking_payload is not None
            details_url = build_booking_details_url(
                is_authenticated=bool(booking_payload.get("is_authenticated")),
                stay_slug=str(booking_payload.get("stay_slug") or "") or None,
                cfg=cfg,
            )
            subj, html_b = render_booking_confirmation_email_html(
                recipient_name, booking_payload, booking_url=details_url
            )
            txt_b = render_booking_confirmation_email_text(
                recipient_name, booking_payload, booking_url=details_url
            )
            res = await _send_smtp_email(
                recipient_email=recipient_email,
                subject=subj,
                html_body=html_b,
                text_body=txt_b,
                idempotency_key=idem_key,
                cfg=cfg,
            )
        elif email_type == "password_reset":
            assert raw_token is not None
            res = await send_password_reset_email(
                recipient_email=recipient_email,
                full_name=recipient_name,
                raw_token=raw_token,
                idempotency_key=idem_key,
                cfg=cfg,
            )
        else:
            assert raw_token is not None
            res = await send_verification_email(
                recipient_email=recipient_email,
                full_name=recipient_name,
                raw_token=raw_token,
                idempotency_key=idem_key,
                cfg=cfg,
            )
        delivery_ok = bool(res.get("delivered"))
        provider_msg_id = str(res.get("provider_message_id") or "") or None
    except EmailDeliveryError as exc:
        err_code = exc.error_code
        is_transient = exc.is_transient

    # 3. Finalize phase (short DB transaction; guarded against stale workers)
    done_at = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        async with db.begin():
            row = (
                await db.execute(
                    select(EmailOutbox)
                    .where(
                        EmailOutbox.id == outbox_id,
                        EmailOutbox.status == "processing",
                        EmailOutbox.attempt_count == attempt_count,
                    )
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if row is None:
                return {"status": "stale_worker_ignored"}

            if delivery_ok:
                row.status = "sent"
                row.sent_at = done_at
                row.provider_message_id = provider_msg_id
                row.token_ciphertext = None
                row.last_error_code = None
                row.updated_at = done_at
                return {"status": "sent", "provider_message_id": provider_msg_id}

            if is_transient and attempt_count < max_attempts:
                backoff_secs = 30 * attempt_count
                row.status = "pending"
                row.next_attempt_at = done_at + timedelta(seconds=backoff_secs)
                row.last_error_code = err_code
                row.updated_at = done_at
                return {"status": "pending", "attempt_count": attempt_count, "error_code": err_code}

            row.status = "failed"
            row.token_ciphertext = None
            row.last_error_code = err_code or "delivery_failed"
            row.updated_at = done_at
            return {"status": "failed", "attempt_count": attempt_count, "error_code": err_code}


async def dispatch_due_outbox_events(
    *,
    limit: int = 20,
    cfg: Settings | None = None,
) -> dict[str, int]:
    """Dispatch due pending or stale processing outbox events in bounded batches."""
    now = datetime.now(timezone.utc)
    stale_cutoff = now - timedelta(minutes=2)
    async with AsyncSessionLocal() as db:
        ids = list(
            (
                await db.execute(
                    select(EmailOutbox.id)
                    .where(
                        or_(
                            (EmailOutbox.status == "pending")
                            & (EmailOutbox.next_attempt_at <= now),
                            (EmailOutbox.status == "processing")
                            & (EmailOutbox.updated_at <= stale_cutoff),
                        )
                    )
                    .order_by(EmailOutbox.created_at.asc())
                    .limit(max(1, min(limit, 100)))
                )
            )
            .scalars()
            .all()
        )

    counts = {"sent": 0, "pending": 0, "failed": 0, "skipped": 0}
    for oid in ids:
        res = await dispatch_outbox_event(oid, cfg=cfg)
        st = res.get("status", "skipped")
        counts[st] = counts.get(st, 0) + 1
    return counts
