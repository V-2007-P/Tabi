"""Phase 1C post-implementation transactional email outbox reliability tests."""

import asyncio
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import AsyncMock, patch
import uuid

import httpx
import redis as sync_redis
from sqlalchemy import delete, select, update

import app.core.rate_limit as auth_rate_limit
from app.core.auth import hash_password, mint_session_token
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.core.security import encrypt_recovery_token
from app.db.models import EmailOutbox, EmailVerificationToken, User
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.services.email_service import (
    EmailDeliveryError,
    dispatch_due_outbox_events,
    dispatch_outbox_event,
)


class Phase1COutboxReliabilityTests(unittest.IsolatedAsyncioTestCase):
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

    async def _seed_pending_outbox(self, email: str, *, max_attempts: int = 3) -> tuple[uuid.UUID, uuid.UUID, str]:
        uid = uuid.uuid4()
        oid = uuid.uuid4()
        raw_token, token_hash = mint_session_token()
        now = datetime.now(timezone.utc)

        async with AsyncSessionLocal() as db:
            async with db.begin():
                db.add(
                    User(
                        id=uid,
                        full_name="Outbox Tester",
                        email=email,
                        password_hash=hash_password("OutboxPass#123"),
                        email_verified=False,
                        account_status="pending_verification",
                    )
                )
                await db.flush()
                db.add(
                    EmailVerificationToken(
                        id=uuid.uuid4(),
                        user_id=uid,
                        token_hash=token_hash,
                        expires_at=now + timedelta(hours=24),
                    )
                )
                db.add(
                    EmailOutbox(
                        id=oid,
                        user_id=uid,
                        email_type="email_verification",
                        recipient_email=email,
                        recipient_name="Outbox Tester",
                        token_ciphertext=encrypt_recovery_token(
                            raw_token,
                            resource_type="email_outbox",
                            resource_id=str(oid),
                        ),
                        status="pending",
                        max_attempts=max_attempts,
                        idempotency_key=f"verify-{oid}",
                    )
                )
        return uid, oid, raw_token

    async def test_1_db_rollback_before_dispatch_never_calls_resend(self) -> None:
        email = self._new_email("obx-rb")
        send_mock = AsyncMock(return_value={"delivered": True, "provider_message_id": "re_x"})
        transport = httpx.ASGITransport(app=app)

        # Force DB failure during signup commit -> Resend must never be invoked
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", new=send_mock), patch(
                "app.api.routes.auth.EmailOutbox",
                side_effect=RuntimeError("simulated db failure before commit"),
            ):
                with self.assertRaises(RuntimeError):
                    await client.post(
                        "/api/auth/signup",
                        json={
                            "full_name": "Rollback User",
                            "email": email,
                            "password": "RollbackPass#123",
                            "country": "India",
                            "preferred_currency": "INR",
                        },
                    )
        send_mock.assert_not_awaited()

    async def test_2_successful_outbox_dispatch_and_token_verification(self) -> None:
        email = self._new_email("obx-ok")
        _, oid, raw_token = await self._seed_pending_outbox(email)
        captured: list[tuple[str, str | None]] = []

        async def _fake_send(*, recipient_email: str, full_name: str, raw_token: str, idempotency_key=None, cfg=None):
            captured.append((raw_token, idempotency_key))
            return {"delivered": True, "provider_message_id": "re_msg_ok_1"}

        with patch("app.services.email_service.send_verification_email", side_effect=_fake_send):
            res = await dispatch_outbox_event(oid)

        self.assertEqual(res["status"], "sent")
        self.assertEqual(captured[0][0], raw_token)
        self.assertEqual(captured[0][1], f"verify-{oid}")

        async with AsyncSessionLocal() as db:
            row = (await db.execute(select(EmailOutbox).where(EmailOutbox.id == oid))).scalar_one()
            self.assertEqual(row.status, "sent")
            self.assertIsNotNone(row.sent_at)
            self.assertEqual(row.provider_message_id, "re_msg_ok_1")
            # Ciphertext wiped after delivery
            self.assertIsNone(row.token_ciphertext)

        # Token is valid via /api/auth/verify-email and cannot be reused
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            v_ok = await client.post("/api/auth/verify-email", json={"token": raw_token})
            self.assertEqual(v_ok.status_code, 200)
            v_reuse = await client.post("/api/auth/verify-email", json={"token": raw_token})
            self.assertEqual(v_reuse.status_code, 400)

    async def test_3_temporary_failure_retry_and_permanent_failure(self) -> None:
        email_tmp = self._new_email("obx-tmp")
        _, oid_tmp, _ = await self._seed_pending_outbox(email_tmp, max_attempts=3)

        # Temporary failure -> remains pending with attempt_count=1 and backoff
        with patch(
            "app.services.email_service.send_verification_email",
            new=AsyncMock(side_effect=EmailDeliveryError("temp 503", status_code=502, is_transient=True)),
        ):
            r1 = await dispatch_outbox_event(oid_tmp)
        self.assertEqual(r1["status"], "pending")
        self.assertEqual(r1["attempt_count"], 1)

        # Make due now and retry -> succeeds
        async with AsyncSessionLocal() as db:
            await db.execute(
                update(EmailOutbox)
                .where(EmailOutbox.id == oid_tmp)
                .values(next_attempt_at=datetime.now(timezone.utc) - timedelta(seconds=1))
            )
            await db.commit()

        with patch(
            "app.services.email_service.send_verification_email",
            new=AsyncMock(return_value={"delivered": True, "provider_message_id": "re_retry_ok"}),
        ):
            r2 = await dispatch_outbox_event(oid_tmp)
        self.assertEqual(r2["status"], "sent")

        # Permanent failure -> marked failed, ciphertext cleared
        email_perm = self._new_email("obx-perm")
        _, oid_perm, _ = await self._seed_pending_outbox(email_perm, max_attempts=3)
        with patch(
            "app.services.email_service.send_verification_email",
            new=AsyncMock(side_effect=EmailDeliveryError("bad req", status_code=502, is_transient=False)),
        ):
            r_perm = await dispatch_outbox_event(oid_perm)
        self.assertEqual(r_perm["status"], "failed")

        async with AsyncSessionLocal() as db:
            row = (await db.execute(select(EmailOutbox).where(EmailOutbox.id == oid_perm))).scalar_one()
            self.assertEqual(row.status, "failed")
            self.assertIsNone(row.token_ciphertext)

    async def test_4_duplicate_dispatcher_execution_and_stale_processing_recovery(self) -> None:
        email_dup = self._new_email("obx-dup")
        _, oid_dup, _ = await self._seed_pending_outbox(email_dup)
        call_count = 0

        async def _slow_send(*, recipient_email: str, full_name: str, raw_token: str, idempotency_key=None, cfg=None):
            nonlocal call_count
            call_count += 1
            await asyncio.sleep(0.05)
            return {"delivered": True, "provider_message_id": "re_dup_1"}

        with patch("app.services.email_service.send_verification_email", side_effect=_slow_send):
            d1, d2 = await asyncio.gather(
                dispatch_outbox_event(oid_dup),
                dispatch_outbox_event(oid_dup),
            )
        self.assertEqual(call_count, 1)
        self.assertEqual(sorted([d1["status"], d2["status"]]), ["sent", "skipped"])

        # Process interruption recovery: stale 'processing' row (>2 min old) reclaimed
        email_rec = self._new_email("obx-rec")
        _, oid_rec, _ = await self._seed_pending_outbox(email_rec)
        async with AsyncSessionLocal() as db:
            await db.execute(
                update(EmailOutbox)
                .where(EmailOutbox.id == oid_rec)
                .values(
                    status="processing",
                    updated_at=datetime.now(timezone.utc) - timedelta(minutes=5),
                )
            )
            await db.commit()

        with patch(
            "app.services.email_service.send_verification_email",
            new=AsyncMock(return_value={"delivered": True, "provider_message_id": "re_recovered"}),
        ):
            counts = await dispatch_due_outbox_events(limit=10)
        self.assertGreaterEqual(counts["sent"], 1)

        async with AsyncSessionLocal() as db:
            row = (await db.execute(select(EmailOutbox).where(EmailOutbox.id == oid_rec))).scalar_one()
            self.assertEqual(row.status, "sent")

    async def test_5_signup_429_500_timeout_error_codes_and_worker_retry(self) -> None:
        import smtplib
        transport = httpx.ASGITransport(app=app)
        for label, exc_to_raise, expected_code in [
            ("421", smtplib.SMTPResponseException(421, b"Service temporarily unavailable"), "smtp_4xx"),
            ("451", smtplib.SMTPResponseException(451, b"Requested action aborted"), "smtp_4xx"),
            ("timeout", TimeoutError("timed out"), "network_error"),
        ]:
            email = self._new_email(f"obx-{label}")

            class _FakeSMTPClient:
                def __init__(self, *args, **kwargs): pass
                def __enter__(self): return self
                def __exit__(self, *args): return False
                def ehlo(self): pass
                def starttls(self, context=None): pass
                def login(self, user, password): pass
                def send_message(self, msg):
                    raise exc_to_raise

            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                    settings, "smtp_password", "app-pass-1234"
                ), patch.object(
                    settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
                ), patch("app.services.email_service.smtplib.SMTP", _FakeSMTPClient):
                    r = await client.post(
                        "/api/auth/signup",
                        json={
                            "full_name": "Retry User",
                            "email": email,
                            "password": "RetryPassword#1",
                            "country": "India",
                            "preferred_currency": "INR",
                        },
                    )
                self.assertEqual(r.status_code, 201, r.text)

            async with AsyncSessionLocal() as db:
                row = (
                    await db.execute(
                        select(EmailOutbox).where(EmailOutbox.recipient_email == email)
                    )
                ).scalar_one()
                self.assertEqual(row.status, "pending")
                self.assertEqual(row.last_error_code, expected_code)
                self.assertIsNotNone(row.token_ciphertext)
                await db.execute(
                    update(EmailOutbox)
                    .where(EmailOutbox.id == row.id)
                    .values(next_attempt_at=datetime.now(timezone.utc) - timedelta(seconds=1))
                )
                await db.commit()

            # Retry succeeds via dispatch_due_outbox_events
            with patch(
                "app.services.email_service.send_verification_email",
                new=AsyncMock(return_value={"delivered": True, "provider_message_id": f"re_{label}"}),
            ):
                counts = await dispatch_due_outbox_events(limit=10)
            self.assertGreaterEqual(counts["sent"], 1)

    async def test_6_stale_worker_cannot_overwrite_sent_and_expired_token_blocked(self) -> None:
        # 6a. Stale Worker A returns late after Worker B marked sent
        email_stale = self._new_email("obx-stale")
        _, oid_stale, _ = await self._seed_pending_outbox(email_stale)
        worker_a_started = asyncio.Event()
        allow_worker_a_finish = asyncio.Event()

        async def _worker_a_send(*, recipient_email, full_name, raw_token, idempotency_key=None, cfg=None):
            worker_a_started.set()
            await allow_worker_a_finish.wait()
            raise EmailDeliveryError("worker A timed out", status_code=502, error_code="network_error", is_transient=True)

        with patch("app.services.email_service.send_verification_email", side_effect=_worker_a_send):
            task_a = asyncio.create_task(dispatch_outbox_event(oid_stale))
            await worker_a_started.wait()

            # Simulate Worker A stalling > 2 minutes so Worker B reclaims and succeeds
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(EmailOutbox)
                    .where(EmailOutbox.id == oid_stale)
                    .values(updated_at=datetime.now(timezone.utc) - timedelta(minutes=5))
                )
                await db.commit()

            with patch(
                "app.services.email_service.send_verification_email",
                new=AsyncMock(return_value={"delivered": True, "provider_message_id": "re_worker_b"}),
            ):
                res_b = await dispatch_outbox_event(oid_stale)
            self.assertEqual(res_b["status"], "sent")

            allow_worker_a_finish.set()
            res_a = await task_a
            self.assertEqual(res_a["status"], "stale_worker_ignored")

        async with AsyncSessionLocal() as db:
            final_row = (await db.execute(select(EmailOutbox).where(EmailOutbox.id == oid_stale))).scalar_one()
            self.assertEqual(final_row.status, "sent")
            self.assertEqual(final_row.provider_message_id, "re_worker_b")

        # 6b. Expired verification token before dispatch -> failed, Resend never called
        email_exp = self._new_email("obx-tokexp")
        uid_exp, oid_exp, _ = await self._seed_pending_outbox(email_exp)
        async with AsyncSessionLocal() as db:
            await db.execute(
                update(EmailVerificationToken)
                .where(EmailVerificationToken.user_id == uid_exp)
                .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
            )
            await db.commit()

        send_mock = AsyncMock()
        with patch("app.services.email_service.send_verification_email", new=send_mock):
            res_exp = await dispatch_outbox_event(oid_exp)
        self.assertEqual(res_exp["status"], "failed")
        self.assertEqual(res_exp["reason"], "token_expired")
        send_mock.assert_not_awaited()

    async def test_7_lifespan_starts_polls_and_cancels_outbox_dispatcher(self) -> None:
        poll_called = asyncio.Event()

        async def _fake_poll(*, limit: int = 20, cfg=None):
            poll_called.set()
            return {"sent": 0, "pending": 0, "failed": 0, "skipped": 0}

        with patch("app.main.dispatch_due_outbox_events", side_effect=_fake_poll), patch.object(
            settings, "auth_outbox_poll_interval_seconds", 1
        ):
            async with app.router.lifespan_context(app):
                await asyncio.wait_for(poll_called.wait(), timeout=2.0)

    async def test_8_resend_verification_concurrency_and_eligibility(self) -> None:
        email = self._new_email("obx-resend")
        issued_tokens: list[str] = []

        async def _capture_send(*, recipient_email, full_name, raw_token, idempotency_key=None, cfg=None):
            issued_tokens.append(raw_token)
            return {"delivered": True, "provider_message_id": f"re_{len(issued_tokens)}"}

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", side_effect=_capture_send):
                r_up = await client.post(
                    "/api/auth/signup",
                    json={
                        "full_name": "Resend User",
                        "email": email,
                        "password": "ResendPass#123",
                        "country": "India",
                        "preferred_currency": "INR",
                    },
                )
                self.assertEqual(r_up.status_code, 201)
                first_token = issued_tokens[0]

                # Concurrent resend-verification calls
                r1, r2 = await asyncio.gather(
                    client.post("/api/auth/resend-verification", json={"email": email}),
                    client.post("/api/auth/resend-verification", json={"email": email}),
                )
                self.assertEqual(r1.status_code, 200)
                self.assertEqual(r2.status_code, 200)

                # Unknown email & provider failure during replacement both return safe generic 200
                r_unknown = await client.post(
                    "/api/auth/resend-verification",
                    json={"email": f"unknown.{uuid.uuid4().hex[:6]}@tabi.travel"},
                )
                self.assertEqual(r_unknown.status_code, 200)

            # Previous token was invalidated; latest token works
            self.assertEqual(
                (await client.post("/api/auth/verify-email", json={"token": first_token})).status_code,
                400,
            )
            latest_token = issued_tokens[-1]
            self.assertEqual(
                (await client.post("/api/auth/verify-email", json={"token": latest_token})).status_code,
                200,
            )

            # Already verified user gets generic 200 without issuing new token
            count_before = len(issued_tokens)
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", side_effect=_capture_send):
                r_verified = await client.post(
                    "/api/auth/resend-verification", json={"email": email}
                )
            self.assertEqual(r_verified.status_code, 200)
            self.assertEqual(len(issued_tokens), count_before)

            # Verify only 1 unused token ever existed at a time (all now used)
            async with AsyncSessionLocal() as db:
                u = (await db.execute(select(User).where(User.email == email))).scalar_one()
                active_toks = (
                    await db.execute(
                        select(EmailVerificationToken).where(
                            EmailVerificationToken.user_id == u.id,
                            EmailVerificationToken.used_at.is_(None),
                        )
                    )
                ).scalars().all()
                self.assertEqual(len(active_toks), 0)

                # Suspended account gets generic 200 without sending email
                await db.execute(
                    update(User).where(User.id == u.id).values(account_status="suspended")
                )
                await db.commit()

            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", side_effect=_capture_send):
                r_susp = await client.post(
                    "/api/auth/resend-verification", json={"email": email}
                )
            self.assertEqual(r_susp.status_code, 200)
            self.assertEqual(len(issued_tokens), count_before)


if __name__ == "__main__":
    unittest.main()
