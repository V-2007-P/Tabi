"""Phase 1D integration and security tests for forgot-password, reset-password, and outbox."""

import asyncio
from datetime import datetime, timedelta, timezone
import logging
import unittest
from unittest.mock import AsyncMock, patch
import uuid

import httpx
import redis as sync_redis
from sqlalchemy import delete, select, update

import app.core.rate_limit as auth_rate_limit
from app.core.auth import hash_password, hash_session_token, verify_password
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.db.models import EmailOutbox, PasswordResetToken, User, UserSession
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.services.email_service import (
    EmailDeliveryError,
    dispatch_due_outbox_events,
    dispatch_outbox_event,
)


class Phase1DPasswordResetTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        reset_local_auth_rate_limits()
        auth_rate_limit._auth_redis_client = None
        if settings.redis_url:
            sr = sync_redis.from_url(settings.redis_url, decode_responses=True)
            try:
                keys = sr.keys("tabi:auth:rl:*")
                if keys:
                    sr.delete(*keys)
            finally:
                sr.close()
        self.created_emails: list[str] = []

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        if self.created_emails:
            async with AsyncSessionLocal() as db:
                await db.execute(delete(User).where(User.email.in_(self.created_emails)))
                await db.commit()
        await engine.dispose()

    def _new_email(self, prefix: str) -> str:
        email = f"{prefix}.{uuid.uuid4().hex[:8]}@tabi.travel"
        self.created_emails.append(email)
        return email

    async def _create_user(
        self,
        email: str,
        password: str = "OldPass#2026",
        *,
        verified: bool = True,
        status: str = "active",
        deleted: bool = False,
    ) -> uuid.UUID:
        uid = uuid.uuid4()
        now = datetime.now(timezone.utc)
        async with AsyncSessionLocal() as db:
            db.add(
                User(
                    id=uid,
                    full_name="Reset Tester",
                    email=email,
                    password_hash=hash_password(password),
                    email_verified=verified,
                    email_verified_at=now if verified else None,
                    account_status=status,
                    deleted_at=now if deleted else None,
                )
            )
            await db.commit()
        return uid

    async def test_1_forgot_password_indistinguishable_and_ineligible_accounts(self) -> None:
        active_email = self._new_email("p1d-act")
        unver_email = self._new_email("p1d-unv")
        susp_email = self._new_email("p1d-susp")
        del_email = self._new_email("p1d-del")
        missing_email = self._new_email("p1d-none")

        uid_act = await self._create_user(active_email, verified=True, status="active")
        uid_unv = await self._create_user(unver_email, verified=False, status="pending_verification")
        uid_susp = await self._create_user(susp_email, verified=True, status="suspended")
        uid_del = await self._create_user(del_email, verified=True, status="deleted", deleted=True)

        captured: list[str] = []

        async def _fake_reset_send(*, recipient_email, full_name, raw_token, idempotency_key=None, cfg=None):
            captured.append(raw_token)
            return {"delivered": True, "provider_message_id": "re_rst_1"}

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_password_reset_email", side_effect=_fake_reset_send):
                r_act = await client.post("/api/auth/forgot-password", json={"email": active_email})
                r_none = await client.post("/api/auth/forgot-password", json={"email": missing_email})
                r_unv = await client.post("/api/auth/forgot-password", json={"email": unver_email})
                r_susp = await client.post("/api/auth/forgot-password", json={"email": susp_email})
                r_del = await client.post("/api/auth/forgot-password", json={"email": del_email})

        for resp in (r_act, r_none, r_unv, r_susp, r_del):
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.json(), r_none.json())

        # Only the active verified user received a token & outbox event
        self.assertEqual(len(captured), 1)
        raw_tok = captured[0]

        async with AsyncSessionLocal() as db:
            tok_act = (
                await db.execute(select(PasswordResetToken).where(PasswordResetToken.user_id == uid_act))
            ).scalar_one()
            self.assertEqual(tok_act.token_hash, hash_session_token(raw_tok))
            self.assertNotEqual(tok_act.token_hash, raw_tok)

            for inel_uid in (uid_unv, uid_susp, uid_del):
                none_tok = (
                    await db.execute(select(PasswordResetToken).where(PasswordResetToken.user_id == inel_uid))
                ).scalar_one_or_none()
                self.assertIsNone(none_tok)

            obx = (
                await db.execute(select(EmailOutbox).where(EmailOutbox.user_id == uid_act))
            ).scalar_one()
            self.assertEqual(obx.email_type, "password_reset")
            self.assertEqual(obx.status, "sent")
            self.assertIsNone(obx.token_ciphertext)

    async def test_2_reset_lifecycle_sessions_revoked_and_concurrent_reuse_blocked(self) -> None:
        email = self._new_email("p1d-flow")
        old_pw = "OldPass#2026"
        new_pw = "NewPass#2026!"
        uid = await self._create_user(email, password=old_pw, verified=True, status="active")
        captured: list[str] = []

        async def _fake_reset_send(*, recipient_email, full_name, raw_token, idempotency_key=None, cfg=None):
            captured.append(raw_token)
            return {"delivered": True, "provider_message_id": "re_rst_flow"}

        transport = httpx.ASGITransport(app=app)
        # Create two separate logged-in sessions
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client_a, \
                   httpx.AsyncClient(transport=transport, base_url="http://test") as client_b:
            self.assertEqual(
                (await client_a.post("/api/auth/login", json={"email": email, "password": old_pw})).status_code,
                200,
            )
            self.assertEqual(
                (await client_b.post("/api/auth/login", json={"email": email, "password": old_pw})).status_code,
                200,
            )
            self.assertEqual((await client_a.get("/api/auth/me")).status_code, 200)
            self.assertEqual((await client_b.get("/api/auth/me")).status_code, 200)

            captured_logs: list[str] = []

            class _CaptureHandler(logging.Handler):
                def emit(self, record: logging.LogRecord) -> None:
                    captured_logs.append(self.format(record))

            handler = _CaptureHandler()
            root_logger = logging.getLogger()
            root_logger.addHandler(handler)
            try:
                with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                    settings, "smtp_password", "app-pass-1234"
                ), patch.object(
                    settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
                ), patch("app.services.email_service.send_password_reset_email", side_effect=_fake_reset_send):
                    r_fg = await client_a.post("/api/auth/forgot-password", json={"email": email})
                    self.assertEqual(r_fg.status_code, 200)
            finally:
                root_logger.removeHandler(handler)

            raw_tok = captured[0]
            # Raw token and reset URL must never appear in logs
            joined_logs = "\n".join(captured_logs)
            self.assertNotIn(raw_tok, joined_logs)
            self.assertNotIn("/reset-password?token=", joined_logs)

            # Invalid token rejected
            self.assertEqual(
                (await client_a.post("/api/auth/reset-password", json={"token": "bad-token-1234567890", "new_password": new_pw})).status_code,
                400,
            )

            # Concurrent reset attempts with the same token: exactly 1 succeeds (200), 1 fails (400)
            res1, res2 = await asyncio.gather(
                client_a.post("/api/auth/reset-password", json={"token": raw_tok, "new_password": new_pw, "confirm_password": new_pw}),
                client_b.post("/api/auth/reset-password", json={"token": raw_tok, "new_password": new_pw, "confirm_password": new_pw}),
            )
            self.assertEqual(sorted([res1.status_code, res2.status_code]), [200, 400])
            # Never auto-login after reset
            self.assertNotIn(settings.auth_cookie_name, res1.cookies)
            self.assertNotIn(settings.auth_cookie_name, res2.cookies)

            # Reused token rejected
            self.assertEqual(
                (await client_a.post("/api/auth/reset-password", json={"token": raw_tok, "new_password": new_pw})).status_code,
                400,
            )

            # Both existing sessions were revoked
            self.assertEqual((await client_a.get("/api/auth/me")).status_code, 401)
            self.assertEqual((await client_b.get("/api/auth/me")).status_code, 401)

            # Old password fails; new password succeeds and uses Argon2id
            self.assertEqual(
                (await client_a.post("/api/auth/login", json={"email": email, "password": old_pw})).status_code,
                401,
            )
            self.assertEqual(
                (await client_a.post("/api/auth/login", json={"email": email, "password": new_pw})).status_code,
                200,
            )

        async with AsyncSessionLocal() as db:
            u = (await db.execute(select(User).where(User.id == uid))).scalar_one()
            self.assertTrue(u.password_hash.startswith("$argon2id$"))
            self.assertTrue(verify_password(new_pw, u.password_hash))
            self.assertFalse(verify_password(old_pw, u.password_hash))

    async def test_3_outbox_retry_and_expired_reset_token(self) -> None:
        email = self._new_email("p1d-retry")
        uid = await self._create_user(email, verified=True, status="active")

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Transient failure queues outbox as pending
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch(
                "app.services.email_service.send_password_reset_email",
                new=AsyncMock(side_effect=EmailDeliveryError("421", status_code=502, error_code="smtp_4xx", is_transient=True)),
            ):
                r_fg = await client.post("/api/auth/forgot-password", json={"email": email})
                self.assertEqual(r_fg.status_code, 200)

            async with AsyncSessionLocal() as db:
                obx = (await db.execute(select(EmailOutbox).where(EmailOutbox.user_id == uid))).scalar_one()
                self.assertEqual(obx.status, "pending")
                self.assertEqual(obx.last_error_code, "smtp_4xx")
                await db.execute(
                    update(EmailOutbox)
                    .where(EmailOutbox.id == obx.id)
                    .values(next_attempt_at=datetime.now(timezone.utc) - timedelta(seconds=1))
                )
                await db.commit()

            # Retry succeeds
            captured: list[str] = []

            async def _ok_send(*, recipient_email, full_name, raw_token, idempotency_key=None, cfg=None):
                captured.append(raw_token)
                return {"delivered": True, "provider_message_id": "re_rst_retry"}

            with patch("app.services.email_service.send_password_reset_email", side_effect=_ok_send):
                counts = await dispatch_due_outbox_events(limit=10)
            self.assertGreaterEqual(counts["sent"], 1)
            raw_tok = captured[0]

            # Expire token -> reset-password rejects 400
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(PasswordResetToken)
                    .where(PasswordResetToken.user_id == uid)
                    .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
                )
                await db.commit()

            r_exp = await client.post(
                "/api/auth/reset-password",
                json={"token": raw_tok, "new_password": "ExpiredTry#123"},
            )
            self.assertEqual(r_exp.status_code, 400)

    async def test_4_rate_limiting_on_forgot_and_reset_password(self) -> None:
        email = self._new_email("p1d-rl")
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(settings, "auth_rate_limit_max_attempts", 2), patch(
                "app.core.rate_limit._get_redis", return_value=None
            ):
                reset_local_auth_rate_limits()
                self.assertEqual(
                    (await client.post("/api/auth/forgot-password", json={"email": email})).status_code,
                    200,
                )
                self.assertEqual(
                    (await client.post("/api/auth/forgot-password", json={"email": email})).status_code,
                    200,
                )
                self.assertEqual(
                    (await client.post("/api/auth/forgot-password", json={"email": email})).status_code,
                    429,
                )

                self.assertEqual(
                    (await client.post("/api/auth/reset-password", json={"token": "x" * 20, "new_password": "NewPassword#1"})).status_code,
                    400,
                )
                self.assertEqual(
                    (await client.post("/api/auth/reset-password", json={"token": "x" * 20, "new_password": "NewPassword#1"})).status_code,
                    400,
                )
                self.assertEqual(
                    (await client.post("/api/auth/reset-password", json={"token": "x" * 20, "new_password": "NewPassword#1"})).status_code,
                    429,
                )


if __name__ == "__main__":
    unittest.main()
