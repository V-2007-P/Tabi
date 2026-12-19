"""Phase 1B unit and PostgreSQL integration tests for password hashing & session infrastructure."""

import asyncio
from datetime import datetime, timedelta, timezone
import unittest
import uuid

from fastapi import HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from starlette.requests import Request

from app.core.auth import (
    clear_session_cookie,
    create_user_session,
    get_current_user,
    get_current_verified_user,
    get_optional_user,
    hash_password,
    hash_session_token,
    lookup_valid_session,
    mint_session_token,
    resolve_cookie_config,
    revoke_all_user_sessions,
    revoke_session_by_token,
    set_session_cookie,
    verify_password,
)
from app.core.config import Settings, settings
from app.core.security import redact_sensitive_text
from app.db.models import User, UserSession


def _make_test_sessionmaker():
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    return engine, async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


def _fake_request(*, cookies: dict[str, str] | None = None, headers: dict[str, str] | None = None) -> Request:
    raw_headers: list[tuple[bytes, bytes]] = []
    if cookies:
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items())
        raw_headers.append((b"cookie", cookie_str.encode("latin-1")))
    if headers:
        for k, v in headers.items():
            raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/auth/me",
        "headers": raw_headers,
    }
    return Request(scope)


class Phase1BUnitTests(unittest.TestCase):
    def test_1_argon2id_hash_and_verify(self) -> None:
        pw = "TabiLuxury#2026!"
        h1 = hash_password(pw)
        h2 = hash_password(pw)
        self.assertTrue(h1.startswith("$argon2id$"))
        self.assertNotEqual(h1, h2)
        self.assertNotIn(pw, h1)
        self.assertTrue(verify_password(pw, h1))
        self.assertFalse(verify_password("WrongPassword!", h1))
        self.assertFalse(verify_password("", h1))
        self.assertFalse(verify_password(pw, "not-a-valid-hash"))
        with self.assertRaises(ValueError):
            hash_password("")

    def test_2_unique_session_tokens_and_redaction(self) -> None:
        tokens = set()
        hashes = set()
        for _ in range(25):
            raw, digest = mint_session_token()
            self.assertGreaterEqual(len(raw), 32)
            self.assertEqual(len(digest), 64)
            self.assertEqual(digest, hash_session_token(raw))
            self.assertNotEqual(raw, digest)
            tokens.add(raw)
            hashes.add(digest)
        self.assertEqual(len(tokens), 25)
        self.assertEqual(len(hashes), 25)

        scrubbed = redact_sensitive_text(
            "password=Secret123 session_token=abc123xyz tabi_session=tok999"
        )
        self.assertNotIn("Secret123", scrubbed)
        self.assertNotIn("abc123xyz", scrubbed)
        self.assertNotIn("tok999", scrubbed)

    def test_3_cookie_flags_dev_and_prod(self) -> None:
        dev_cfg = Settings(environment="development")
        dev_flags = resolve_cookie_config(dev_cfg)
        self.assertTrue(dev_flags["httponly"])
        self.assertFalse(dev_flags["secure"])
        self.assertEqual(dev_flags["samesite"], "lax")
        self.assertEqual(dev_flags["path"], "/")
        self.assertIsNone(dev_flags["domain"])

        prod_cfg = Settings(environment="production")
        prod_flags = resolve_cookie_config(prod_cfg)
        self.assertTrue(prod_flags["httponly"])
        self.assertTrue(prod_flags["secure"])
        self.assertEqual(prod_flags["samesite"], "lax")

        with self.assertRaises(ValueError):
            resolve_cookie_config(Settings(environment="development", auth_cookie_samesite="none"))

        # remember_me=True includes Max-Age; remember_me=False omits Max-Age (session cookie)
        resp_remember = Response()
        set_session_cookie(resp_remember, "raw_tok_1234567890123456", remember_me=True, cfg=prod_cfg)
        header_remember = resp_remember.headers["set-cookie"]
        self.assertIn("HttpOnly", header_remember)
        self.assertIn("Secure", header_remember)
        self.assertIn("Max-Age=", header_remember)

        resp_short = Response()
        set_session_cookie(resp_short, "raw_tok_1234567890123456", remember_me=False, cfg=prod_cfg)
        header_short = resp_short.headers["set-cookie"]
        self.assertIn("HttpOnly", header_short)
        self.assertIn("Secure", header_short)
        self.assertNotIn("Max-Age=", header_short)

        resp_clear = Response()
        clear_session_cookie(resp_clear, cfg=prod_cfg)
        self.assertIn("Max-Age=0", resp_clear.headers["set-cookie"])


class Phase1BSessionDBTests(unittest.IsolatedAsyncioTestCase):
    async def test_4_session_lifecycle_expiry_revocation_and_dependencies(self) -> None:
        uid = uuid.uuid4()
        email = f"phase1b.{uid.hex[:8]}@tabi.travel"
        pw_hash = hash_password("StrongPass#123")
        engine, SessionMaker = _make_test_sessionmaker()

        try:
            async with SessionMaker() as db:
                user = User(
                    id=uid,
                    full_name="Phase 1B Tester",
                    email=email,
                    password_hash=pw_hash,
                    email_verified=False,
                    account_status="pending_verification",
                )
                db.add(user)
                await db.commit()

            # Create remember_me=True and remember_me=False sessions
            async with SessionMaker() as db:
                s_long, tok_long = await create_user_session(db, uid, remember_me=True)
                s_short, tok_short = await create_user_session(db, uid, remember_me=False)
                await db.commit()

                # DB stores only hash, never raw token
                self.assertEqual(s_long.session_token_hash, hash_session_token(tok_long))
                self.assertNotEqual(s_long.session_token_hash, tok_long)
                self.assertGreater(
                    s_long.expires_at - s_short.expires_at, timedelta(days=20)
                )

            # Valid session lookup & FastAPI dependency checks
            async with SessionMaker() as db:
                found = await lookup_valid_session(db, tok_long)
                self.assertIsNotNone(found)
                assert found is not None
                self.assertEqual(found[1].id, uid)

                # Spoofed header without valid cookie must fail closed (401)
                spoof_req = _fake_request(headers={"X-User-Id": str(uid)})
                self.assertIsNone(await get_optional_user(spoof_req, db))
                with self.assertRaises(HTTPException) as ctx401:
                    await get_current_user(spoof_req, db)
                self.assertEqual(ctx401.exception.status_code, 401)

                # Valid cookie authenticates user, but unverified fails 403 on verified dependency
                valid_req = _fake_request(cookies={"tabi_session": tok_long})
                authed_user = await get_current_user(valid_req, db)
                self.assertEqual(authed_user.id, uid)
                with self.assertRaises(HTTPException) as ctx403:
                    await get_current_verified_user(authed_user)
                self.assertEqual(ctx403.exception.status_code, 403)

            # Logout revocation & idempotency
            async with SessionMaker() as db:
                revoked = await revoke_session_by_token(db, tok_long)
                self.assertTrue(revoked)
                revoked_again = await revoke_session_by_token(db, tok_long)
                self.assertFalse(revoked_again)
                await db.commit()

            async with SessionMaker() as db:
                self.assertIsNone(await lookup_valid_session(db, tok_long))
                # Short session still valid
                self.assertIsNotNone(await lookup_valid_session(db, tok_short))

                # Force-expire short session and verify rejection without silent renewal
                row_short = (
                    await db.execute(
                        select(UserSession).where(
                            UserSession.session_token_hash == hash_session_token(tok_short)
                        )
                    )
                ).scalar_one()
                past_exp = datetime.now(timezone.utc) - timedelta(minutes=5)
                row_short.expires_at = past_exp
                await db.commit()

            async with SessionMaker() as db:
                self.assertIsNone(await lookup_valid_session(db, tok_short))
                reloaded = (
                    await db.execute(
                        select(UserSession).where(
                            UserSession.session_token_hash == hash_session_token(tok_short)
                        )
                    )
                ).scalar_one()
                self.assertLess(reloaded.expires_at, datetime.now(timezone.utc))
        finally:
            async with SessionMaker() as db:
                await db.execute(delete(User).where(User.id == uid))
                await db.commit()
            await engine.dispose()

    async def test_5_concurrent_session_creation_and_bulk_revocation(self) -> None:
        uid = uuid.uuid4()
        email = f"conc1b.{uid.hex[:8]}@tabi.travel"
        engine, SessionMaker = _make_test_sessionmaker()

        try:
            async with SessionMaker() as db:
                db.add(
                    User(
                        id=uid,
                        full_name="Concurrent Tester",
                        email=email,
                        password_hash=hash_password("ConcurrentPass#1"),
                        email_verified=True,
                        account_status="active",
                    )
                )
                await db.commit()

            async def _spawn_session() -> tuple[uuid.UUID, str]:
                async with SessionMaker() as db:
                    s_row, raw_tok = await create_user_session(db, uid, remember_me=True)
                    await db.commit()
                    return s_row.id, raw_tok

            created = await asyncio.gather(*[_spawn_session() for _ in range(5)])
            tokens = [tok for _, tok in created]
            self.assertEqual(len(set(tokens)), 5)

            keep_id, keep_tok = created[0]
            async with SessionMaker() as db:
                revoked_count = await revoke_all_user_sessions(
                    db, uid, exclude_session_id=keep_id
                )
                self.assertEqual(revoked_count, 4)
                await db.commit()

            async with SessionMaker() as db:
                self.assertIsNotNone(await lookup_valid_session(db, keep_tok))
                for _, tok in created[1:]:
                    self.assertIsNone(await lookup_valid_session(db, tok))
        finally:
            async with SessionMaker() as db:
                await db.execute(delete(User).where(User.id == uid))
                await db.commit()
            await engine.dispose()


if __name__ == "__main__":
    unittest.main()
