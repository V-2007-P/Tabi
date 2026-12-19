"""Tamper-resistant administrative audit logging service."""

from typing import Any
from uuid import UUID

from app.db.models import AdminAuditLog
from app.db.session import AsyncSessionLocal

_REDACTED_KEYS = frozenset(
    {
        "password",
        "password_hash",
        "token",
        "token_hash",
        "token_ciphertext",
        "secret",
        "recovery_secret",
        "capability_token",
        "api_key",
        "session_token",
    }
)


def _sanitize_metadata(raw: dict[str, Any] | None) -> dict[str, Any]:
    if not raw:
        return {}
    cleaned: dict[str, Any] = {}
    for k, v in raw.items():
        key = str(k)[:64]
        if key.lower() in _REDACTED_KEYS or any(
            bad in key.lower() for bad in ("password", "secret", "token", "hash")
        ):
            cleaned[key] = "[REDACTED]"
        elif isinstance(v, (str, int, float, bool)) or v is None:
            cleaned[key] = v[:240] if isinstance(v, str) else v
        else:
            cleaned[key] = str(v)[:240]
    return cleaned


async def record_admin_audit(
    *,
    admin_user_id: UUID | None,
    admin_email: str,
    action: str,
    target_type: str,
    target_id: str,
    result: str,
    detail: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    """Persist an admin audit event in an isolated transaction so rejected actions are also recorded."""
    safe_result = result if result in ("success", "rejected", "error") else "error"
    try:
        async with AsyncSessionLocal() as audit_db:
            async with audit_db.begin():
                audit_db.add(
                    AdminAuditLog(
                        admin_user_id=admin_user_id,
                        admin_email=(admin_email or "unknown")[:320],
                        action=action[:80],
                        target_type=target_type[:40],
                        target_id=str(target_id)[:128],
                        result=safe_result,
                        detail=detail[:500] if detail else None,
                        metadata_json=_sanitize_metadata(metadata),
                    )
                )
    except Exception:
        # Audit logging must never leak secrets or crash the caller
        pass
