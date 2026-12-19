"""Argon2id password hashing, SHA-256 session lifecycle, HttpOnly cookie helpers, and FastAPI auth dependencies."""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import secrets
from typing import Any, Literal
from uuid import UUID, uuid4

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_admin_email_allowlist, settings
from app.db.models import User, UserSession
from app.db.session import get_db

_PASSWORD_HASHER = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    if not plain_password:
        raise ValueError("Password must not be empty.")
    return _PASSWORD_HASHER.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against an Argon2id hash without raising."""
    if not plain_password or not password_hash:
        return False
    try:
        return _PASSWORD_HASHER.verify(password_hash, plain_password)
    except (VerifyMismatchError, InvalidHashError, VerificationError):
        return False


def needs_password_rehash(password_hash: str) -> bool:
    """Return True when an existing password hash should be upgraded to current Argon2id parameters."""
    if not password_hash:
        return True
    try:
        return _PASSWORD_HASHER.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


def hash_session_token(raw_token: str) -> str:
    """Return lowercase SHA-256 hex digest of a raw session token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def mint_session_token() -> tuple[str, str]:
    """Generate a cryptographically random session token and its SHA-256 hex digest."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_session_token(raw)


def _is_valid_token_format(raw_token: str | None) -> str | None:
    if not raw_token:
        return None
    cleaned = raw_token.strip()
    if len(cleaned) < 16 or len(cleaned) > 256:
        return None
    return cleaned


def compute_session_expiry(
    remember_me: bool,
    *,
    now: datetime | None = None,
    cfg: Settings | None = None,
) -> datetime:
    """Compute UTC expiration timestamp based on remember_me preference."""
    active_cfg = cfg or settings
    base = now or datetime.now(timezone.utc)
    if remember_me:
        return base + timedelta(days=max(1, active_cfg.auth_session_ttl_days))
    return base + timedelta(hours=max(1, active_cfg.auth_session_short_hours))


async def create_user_session(
    db: AsyncSession,
    user_id: UUID,
    *,
    remember_me: bool = True,
    cfg: Settings | None = None,
) -> tuple[UserSession, str]:
    """Create and persist a hashed user_sessions row, returning (session_row, raw_token)."""
    raw_token, token_hash = mint_session_token()
    now = datetime.now(timezone.utc)
    expires_at = compute_session_expiry(remember_me, now=now, cfg=cfg)
    session_row = UserSession(
        id=uuid4(),
        user_id=user_id,
        session_token_hash=token_hash,
        expires_at=expires_at,
        revoked_at=None,
        remember_me=remember_me,
    )
    db.add(session_row)
    await db.flush()
    return session_row, raw_token


async def lookup_valid_session(
    db: AsyncSession,
    raw_token: str | None,
) -> tuple[UserSession, User] | None:
    """Look up a non-expired, non-revoked session and active/non-deleted user."""
    cleaned = _is_valid_token_format(raw_token)
    if not cleaned:
        return None

    token_hash = hash_session_token(cleaned)
    stmt = (
        select(UserSession, User)
        .join(User, UserSession.user_id == User.id)
        .where(UserSession.session_token_hash == token_hash)
    )
    row = (await db.execute(stmt)).first()
    if not row:
        return None

    session_row, user = row
    if not hmac.compare_digest(session_row.session_token_hash, token_hash):
        return None

    if session_row.revoked_at is not None:
        return None

    now = datetime.now(timezone.utc)
    exp = (
        session_row.expires_at
        if session_row.expires_at.tzinfo is not None
        else session_row.expires_at.replace(tzinfo=timezone.utc)
    )
    if now >= exp:
        return None

    if user.deleted_at is not None or user.account_status in ("deleted", "suspended"):
        return None

    return session_row, user


async def revoke_session_by_token(
    db: AsyncSession,
    raw_token: str | None,
) -> bool:
    """Revoke a session by its raw token. Idempotent; returns True if an active session was revoked."""
    cleaned = _is_valid_token_format(raw_token)
    if not cleaned:
        return False

    token_hash = hash_session_token(cleaned)
    now = datetime.now(timezone.utc)
    res = await db.execute(
        update(UserSession)
        .where(
            UserSession.session_token_hash == token_hash,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    await db.flush()
    return int(getattr(res, "rowcount", 0) or 0) > 0


async def revoke_all_user_sessions(
    db: AsyncSession,
    user_id: UUID,
    *,
    exclude_session_id: UUID | None = None,
) -> int:
    """Revoke all active sessions for a user, optionally keeping the current session."""
    now = datetime.now(timezone.utc)
    stmt = update(UserSession).where(
        UserSession.user_id == user_id,
        UserSession.revoked_at.is_(None),
    )
    if exclude_session_id is not None:
        stmt = stmt.where(UserSession.id != exclude_session_id)
    res = await db.execute(stmt.values(revoked_at=now))
    await db.flush()
    return int(getattr(res, "rowcount", 0) or 0)


def resolve_cookie_config(cfg: Settings | None = None) -> dict[str, Any]:
    """Resolve environment-aware HttpOnly session cookie parameters."""
    active_cfg = cfg or settings
    is_prod = (active_cfg.environment or "").strip().lower() == "production"
    secure = (
        active_cfg.auth_cookie_secure
        if active_cfg.auth_cookie_secure is not None
        else is_prod
    )
    raw_samesite = (active_cfg.auth_cookie_samesite or "lax").strip().lower()
    if raw_samesite not in ("lax", "strict", "none"):
        raise ValueError(f"Unsupported auth_cookie_samesite: {raw_samesite}")
    samesite: Literal["lax", "strict", "none"] = raw_samesite  # type: ignore[assignment]
    if samesite == "none" and not secure:
        raise ValueError("SameSite=None requires Secure=True.")

    domain = (active_cfg.auth_cookie_domain or "").strip() or None
    path = (active_cfg.auth_cookie_path or "/").strip() or "/"
    return {
        "key": active_cfg.auth_cookie_name,
        "path": path,
        "domain": domain,
        "secure": secure,
        "httponly": True,
        "samesite": samesite,
    }


def set_session_cookie(
    response: Response,
    raw_token: str,
    *,
    remember_me: bool,
    expires_at: datetime | None = None,
    cfg: Settings | None = None,
) -> None:
    """Attach the HttpOnly session cookie to an HTTP response."""
    active_cfg = cfg or settings
    cookie_cfg = resolve_cookie_config(active_cfg)
    kwargs: dict[str, Any] = {
        **cookie_cfg,
        "value": raw_token,
    }
    if remember_me:
        now = datetime.now(timezone.utc)
        target_exp = expires_at or compute_session_expiry(True, now=now, cfg=active_cfg)
        if target_exp.tzinfo is None:
            target_exp = target_exp.replace(tzinfo=timezone.utc)
        max_age = max(1, int((target_exp - now).total_seconds()))
        kwargs["max_age"] = max_age
        kwargs["expires"] = target_exp
    response.set_cookie(**kwargs)


def clear_session_cookie(
    response: Response,
    *,
    cfg: Settings | None = None,
) -> None:
    """Clear the HttpOnly session cookie using matching cookie attributes."""
    cookie_cfg = resolve_cookie_config(cfg)
    response.delete_cookie(**cookie_cfg)


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Return the authenticated User from the HttpOnly session cookie, or None."""
    raw_token = request.cookies.get(settings.auth_cookie_name)
    resolved = await lookup_valid_session(db, raw_token)
    if not resolved:
        return None
    return resolved[1]


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    """Require a valid authenticated session cookie; fail closed with HTTP 401."""
    user = await get_optional_user(request, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return user


async def get_current_verified_user(
    user: User = Depends(get_current_user),
) -> User:
    """Require an authenticated user whose email has been verified; fail closed with HTTP 403."""
    if not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email verification required.",
        )
    return user


async def require_admin_user(
    user: User = Depends(get_current_verified_user),
) -> User:
    """Require an authenticated, verified user whose email is in the configured admin allowlist."""
    allowlist = get_admin_email_allowlist()
    normalized_email = (user.email or "").strip().lower()
    if not allowlist or normalized_email not in allowlist:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required.",
        )
    return user
