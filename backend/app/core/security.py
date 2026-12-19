"""Cryptographic capability tokens, AES-256-GCM recovery encryption, and log redaction."""

import base64
from datetime import datetime, timezone
import hashlib
import hmac
import logging
import os
import re
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings

logger = logging.getLogger("tabi.security")

_EPHEMERAL_DEV_KEY: bytes | None = None


def mint_capability_token() -> tuple[str, str]:
    """Return (raw_urlsafe_token, sha256_hex_digest)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_capability_token(raw)


def hash_capability_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def verify_capability_token(
    presented_token: str | None,
    stored_hash: str | None,
    *,
    expires_at: datetime | None = None,
    revoked_at: datetime | None = None,
) -> bool:
    """Constant-time verification of a capability token against its stored SHA-256 hash."""
    if not presented_token or not stored_hash:
        return False
    cleaned = presented_token.strip()
    if len(cleaned) < 16 or len(cleaned) > 256:
        return False
    if revoked_at is not None:
        return False
    if expires_at is not None:
        now = datetime.now(timezone.utc)
        exp = expires_at if expires_at.tzinfo is not None else expires_at.replace(tzinfo=timezone.utc)
        if now > exp:
            return False
    presented_hash = hash_capability_token(cleaned)
    return hmac.compare_digest(presented_hash, stored_hash)


def _decode_recovery_key(raw: str) -> bytes | None:
    cleaned = (raw or "").strip()
    if not cleaned:
        return None
    if len(cleaned) == 64:
        try:
            key = bytes.fromhex(cleaned)
            return key if len(key) == 32 else None
        except ValueError:
            pass
    for decoder in (base64.urlsafe_b64decode, base64.b64decode):
        try:
            padded = cleaned + "=" * (-len(cleaned) % 4)
            key = decoder(padded.encode("ascii"))
            if len(key) == 32:
                return key
        except Exception:
            continue
    return None


def _get_active_recovery_key() -> bytes:
    global _EPHEMERAL_DEV_KEY
    parsed = _decode_recovery_key(settings.tabi_recovery_key)
    if parsed is not None:
        return parsed
    if (settings.environment or "").strip().lower() == "production":
        raise RuntimeError(
            "TABI_RECOVERY_KEY must be a valid 32-byte key in production."
        )
    if _EPHEMERAL_DEV_KEY is None:
        logger.warning(
            "TABI_RECOVERY_KEY is unset; using ephemeral process-local recovery key (development only)."
        )
        _EPHEMERAL_DEV_KEY = os.urandom(32)
    return _EPHEMERAL_DEV_KEY


def validate_recovery_key_config() -> None:
    """Fail fast in production if TABI_RECOVERY_KEY is missing or malformed."""
    _get_active_recovery_key()


def _recovery_aad(resource_type: str, resource_id: str) -> bytes:
    return f"tabi:{resource_type}:{resource_id}:recovery".encode("utf-8")


def encrypt_recovery_token(
    raw_token: str,
    *,
    resource_type: str,
    resource_id: str,
) -> str:
    """Encrypt raw capability token using AES-256-GCM with fresh 96-bit nonce and record AAD."""
    key = _get_active_recovery_key()
    nonce = os.urandom(12)
    aad = _recovery_aad(resource_type, resource_id)
    ct = AESGCM(key).encrypt(nonce, raw_token.encode("utf-8"), aad)
    encoded = base64.urlsafe_b64encode(nonce + ct).decode("ascii")
    return f"v1:{encoded}"


def decrypt_recovery_token(
    envelope: str | None,
    *,
    resource_type: str,
    resource_id: str,
) -> str | None:
    """Decrypt recovery token envelope, verifying AAD and supporting TABI_RECOVERY_KEY_PREVIOUS."""
    if not envelope or not envelope.startswith("v1:"):
        return None
    try:
        payload = base64.urlsafe_b64decode(envelope[3:].encode("ascii"))
    except Exception:
        return None
    if len(payload) < 12 + 16 + 1:
        return None
    nonce, ct = payload[:12], payload[12:]
    aad = _recovery_aad(resource_type, resource_id)

    candidate_keys: list[bytes] = [_get_active_recovery_key()]
    prev_key = _decode_recovery_key(settings.tabi_recovery_key_previous)
    if prev_key is not None:
        candidate_keys.append(prev_key)

    for key in candidate_keys:
        try:
            plaintext = AESGCM(key).decrypt(nonce, ct, aad)
            return plaintext.decode("utf-8")
        except (InvalidTag, UnicodeDecodeError):
            continue
    return None


_KEY_NAMES = (
    r"x-tabi-booking-token|x-tabi-thread-token|x-tabi-recovery-secret|"
    r"access_token|thread_token|recovery_secret|idempotency_key|client_request_id|"
    r"authorization|tabi_session|session_token|password|password_hash|set-cookie|cookie|"
    r"smtp_password|resend_api_key|gemini_api_key|tabi_recovery_key_previous|tabi_recovery_key|"
    r"api_key|reset_token|verification_token|x-api-key|database_url|sync_database_url|redis_url"
)
_KV_SENSITIVE_PATTERN = re.compile(
    rf"(?i)\b({_KEY_NAMES})\b\s*[:=]\s*(['\"]?)(?:bearer\s+)?[^\s,;'\"]+\2"
)
_JSON_SENSITIVE_PATTERN = re.compile(
    rf"(?i)([\"'])({_KEY_NAMES})\1\s*:\s*([\"'])(?:bearer\s+)?[^\"']*\3"
)
_CREDENTIAL_URL_PATTERN = re.compile(
    r"(?i)\b((?:postgres(?:ql)?(?:\+\w+)?|redis(?:s)?)://[^:\s/@]+:)[^@\s]+(@)"
)
_PROVIDER_KEY_PATTERN = re.compile(r"\b(re_[A-Za-z0-9_]{10,}|AIza[A-Za-z0-9_-]{20,})\b")


def redact_sensitive_text(text: str) -> str:
    redacted = _JSON_SENSITIVE_PATTERN.sub(r'\1\2\1: \3[REDACTED]\3', text)
    redacted = _KV_SENSITIVE_PATTERN.sub(r"\1=[REDACTED]", redacted)
    redacted = _CREDENTIAL_URL_PATTERN.sub(r"\1[REDACTED]\2", redacted)
    return _PROVIDER_KEY_PATTERN.sub("[REDACTED_KEY]", redacted)


class TokenRedactionFilter(logging.Filter):
    """Scrub capability tokens, recovery secrets, idempotency keys, and auth headers from logs."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_sensitive_text(record.msg)
        if record.args:
            if isinstance(record.args, tuple):
                record.args = tuple(
                    redact_sensitive_text(a) if isinstance(a, str) else a
                    for a in record.args
                )
            elif isinstance(record.args, dict):
                record.args = {
                    k: (redact_sensitive_text(v) if isinstance(v, str) else v)
                    for k, v in record.args.items()
                }
        return True


async def cleanup_expired_recovery_tokens(db: object, *, batch_size: int = 500) -> dict[str, int]:
    """Safely clear expired recovery ciphertext in bounded batches using DB NOW() and SKIP LOCKED."""
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession

    session: AsyncSession = db  # type: ignore[assignment]
    limit = max(1, min(batch_size, 5000))

    b_res = await session.execute(
        text(
            """
            WITH expired_bookings AS (
                SELECT id FROM bookings
                WHERE (recovery_token_enc IS NOT NULL OR recovery_secret_hash IS NOT NULL)
                  AND recovery_expires_at IS NOT NULL
                  AND recovery_expires_at < NOW()
                LIMIT :limit
                FOR UPDATE SKIP LOCKED
            )
            UPDATE bookings b
            SET recovery_token_enc = NULL,
                recovery_secret_hash = NULL,
                recovery_expires_at = NULL
            FROM expired_bookings eb
            WHERE b.id = eb.id
            """
        ),
        {"limit": limit},
    )
    t_res = await session.execute(
        text(
            """
            WITH expired_threads AS (
                SELECT thread_id FROM agent_threads
                WHERE (recovery_token_enc IS NOT NULL OR recovery_secret_hash IS NOT NULL)
                  AND client_request_expires_at IS NOT NULL
                  AND client_request_expires_at < NOW()
                LIMIT :limit
                FOR UPDATE SKIP LOCKED
            )
            UPDATE agent_threads t
            SET recovery_token_enc = NULL,
                recovery_secret_hash = NULL
            FROM expired_threads et
            WHERE t.thread_id = et.thread_id
            """
        ),
        {"limit": limit},
    )
    await session.commit()
    return {
        "bookings_cleared": int(getattr(b_res, "rowcount", 0) or 0),
        "threads_cleared": int(getattr(t_res, "rowcount", 0) or 0),
    }


async def cleanup_expired_auth_records(
    db: object,
    *,
    batch_size: int = 500,
) -> dict[str, int]:
    """Delete expired or long-revoked/used auth sessions and tokens in bounded batches."""
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession

    session: AsyncSession = db  # type: ignore[assignment]
    limit = max(1, min(batch_size, 5000))

    s_res = await session.execute(
        text(
            """
            WITH stale_sessions AS (
                SELECT id FROM user_sessions
                WHERE expires_at < NOW()
                   OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days')
                LIMIT :limit
                FOR UPDATE SKIP LOCKED
            )
            DELETE FROM user_sessions s
            USING stale_sessions ss
            WHERE s.id = ss.id
            """
        ),
        {"limit": limit},
    )
    v_res = await session.execute(
        text(
            """
            WITH stale_verifications AS (
                SELECT id FROM email_verification_tokens
                WHERE expires_at < NOW()
                   OR (used_at IS NOT NULL AND used_at < NOW() - INTERVAL '7 days')
                LIMIT :limit
                FOR UPDATE SKIP LOCKED
            )
            DELETE FROM email_verification_tokens v
            USING stale_verifications sv
            WHERE v.id = sv.id
            """
        ),
        {"limit": limit},
    )
    p_res = await session.execute(
        text(
            """
            WITH stale_resets AS (
                SELECT id FROM password_reset_tokens
                WHERE expires_at < NOW()
                   OR (used_at IS NOT NULL AND used_at < NOW() - INTERVAL '7 days')
                LIMIT :limit
                FOR UPDATE SKIP LOCKED
            )
            DELETE FROM password_reset_tokens p
            USING stale_resets sr
            WHERE p.id = sr.id
            """
        ),
        {"limit": limit},
    )
    await session.commit()
    return {
        "sessions_deleted": int(getattr(s_res, "rowcount", 0) or 0),
        "verification_tokens_deleted": int(getattr(v_res, "rowcount", 0) or 0),
        "password_reset_tokens_deleted": int(getattr(p_res, "rowcount", 0) or 0),
    }
