import base64
from urllib.parse import urlsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _is_valid_32byte_key(raw: str) -> bool:
    cleaned = (raw or "").strip()
    if not cleaned:
        return False
    if len(cleaned) == 64:
        try:
            return len(bytes.fromhex(cleaned)) == 32
        except ValueError:
            pass
    for decoder in (base64.urlsafe_b64decode, base64.b64decode):
        try:
            padded = cleaned + "=" * (-len(cleaned) % 4)
            if len(decoder(padded.encode("ascii"))) == 32:
                return True
        except Exception:
            continue
    return False


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = (
        "postgresql+asyncpg://tabi:tabi_secret@localhost:5432/tabi_db"
    )
    sync_database_url: str = (
        "postgresql://tabi:tabi_secret@localhost:5432/tabi_db"
    )
    gemini_api_key: str = ""
    gemini_chat_model: str = "gemini-3.5-flash-lite"
    gemini_transcribe_model: str = "gemini-3.5-transcribe"
    gemini_embedding_model: str = "gemini-embedding-001"
    redis_url: str = "redis://redis:6379/0"
    llm_max_history_turns: int = 4  # 1 turn = 1 user + 1 assistant = max 8 messages
    llm_max_input_token_budget: int = 2400
    llm_max_output_tokens: int = 650
    llm_max_requests_per_minute: int = 12
    environment: str = "development"
    tabi_recovery_key: str = ""
    tabi_recovery_key_previous: str = ""
    recovery_cleanup_interval_seconds: int = 300
    auth_cleanup_interval_seconds: int = 900
    frontend_origin: str = "http://localhost:3000"
    frontend_allowed_origins: str = ""
    auth_cookie_name: str = "tabi_session"
    auth_cookie_domain: str | None = None
    auth_cookie_path: str = "/"
    auth_cookie_samesite: str = "lax"
    auth_cookie_secure: bool | None = None

    @field_validator("auth_cookie_secure", mode="before")
    @classmethod
    def _empty_str_to_none_bool(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value
    auth_session_ttl_days: int = 30
    auth_session_short_hours: int = 12
    auth_verification_ttl_hours: int = 24
    auth_password_reset_ttl_minutes: int = 60
    auth_outbox_poll_interval_seconds: int = 15
    auth_rate_limit_max_attempts: int = 10
    auth_rate_limit_window_seconds: int = 60
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_use_tls: bool = True

    brevo_api_key: str = ""
    brevo_from_email: str = ""
    brevo_api_url: str = "https://api.brevo.com/v3/smtp/email"
    default_daily_local_spend_usd: int = 85
    static_fx_as_of: str = "2026-12-01T00:00:00Z"
    admin_email: str = ""
    admin_emails: str = ""


def get_admin_email_allowlist(cfg: Settings | None = None) -> set[str]:
    """Return normalized lowercase admin emails configured via ADMIN_EMAIL / ADMIN_EMAILS."""
    active = cfg or settings
    raw_values = [active.admin_email or "", active.admin_emails or ""]
    allowlist: set[str] = set()
    for raw in raw_values:
        for item in raw.split(","):
            cleaned = item.strip().lower()
            if cleaned:
                allowlist.add(cleaned)
    return allowlist


def validate_production_config(cfg: Settings | None = None) -> None:
    """Fail fast on startup if mandatory production settings or secrets are missing/unsafe."""
    active = cfg or settings
    env = (active.environment or "").strip().lower()
    if env not in ("development", "test", "staging", "production"):
        raise RuntimeError(f"Unsupported ENVIRONMENT value: {env!r}")

    if env != "production":
        return

    if not _is_valid_32byte_key(active.tabi_recovery_key):
        raise RuntimeError(
            "TABI_RECOVERY_KEY must be a valid 32-byte base64url or 64-char hex key in production."
        )
    if (active.tabi_recovery_key_previous or "").strip() and not _is_valid_32byte_key(
        active.tabi_recovery_key_previous
    ):
        raise RuntimeError(
            "TABI_RECOVERY_KEY_PREVIOUS must be a valid 32-byte key when set."
        )

    for label, url in (
        ("DATABASE_URL", active.database_url),
        ("SYNC_DATABASE_URL", active.sync_database_url),
    ):
        cleaned = (url or "").strip()
        if not cleaned or "tabi_secret" in cleaned:
            raise RuntimeError(
                f"{label} must be configured without default development credentials in production."
            )

    redis_url = (active.redis_url or "").strip()
    if not redis_url or not redis_url.startswith(("redis://", "rediss://")):
        raise RuntimeError("REDIS_URL must be configured in production.")

    brevo_key = (active.brevo_api_key or "").strip()
    if brevo_key:
        from_email = (active.brevo_from_email or active.smtp_from_email or "").strip()
        if not from_email or "@" not in from_email:
            raise RuntimeError(
                "BREVO_FROM_EMAIL or SMTP_FROM_EMAIL must be a valid sender address in production."
            )
    else:
        if not (active.smtp_host or "").strip():
            raise RuntimeError("SMTP_HOST must be configured in production.")
        if active.smtp_port <= 0 or active.smtp_port > 65535:
            raise RuntimeError("SMTP_PORT must be a valid TCP port in production.")
        if not (active.smtp_username or "").strip():
            raise RuntimeError("SMTP_USERNAME must be configured in production.")
        if not (active.smtp_password or "").strip():
            raise RuntimeError("SMTP_PASSWORD must be configured in production.")
        from_email = (active.smtp_from_email or "").strip()
        if not from_email or "@" not in from_email:
            raise RuntimeError("SMTP_FROM_EMAIL must be a valid sender address in production.")

    gemini_key = (active.gemini_api_key or "").strip()
    if not gemini_key or gemini_key == "your_gemini_api_key_here":
        raise RuntimeError("GEMINI_API_KEY must be configured in production.")

    origin = (active.frontend_origin or "").strip().rstrip("/")
    parsed_origin = urlsplit(origin)
    if parsed_origin.scheme != "https" or not parsed_origin.netloc or origin == "*":
        raise RuntimeError("FRONTEND_ORIGIN must be an HTTPS origin in production.")

    allowed_raw = (active.frontend_allowed_origins or "").strip()
    if allowed_raw:
        for item in [o.strip().rstrip("/") for o in allowed_raw.split(",") if o.strip()]:
            p = urlsplit(item)
            if item == "*" or p.scheme != "https" or not p.netloc:
                raise RuntimeError(
                    "FRONTEND_ALLOWED_ORIGINS must contain only explicit HTTPS origins in production."
                )

    if active.auth_cookie_secure is False:
        raise RuntimeError("AUTH_COOKIE_SECURE cannot be false in production.")
    samesite = (active.auth_cookie_samesite or "lax").strip().lower()
    if samesite not in ("lax", "strict", "none"):
        raise RuntimeError(f"Unsupported AUTH_COOKIE_SAMESITE: {samesite}")


settings = Settings()
