"""Phase 3C tests: Health/readiness, worker liveness, structured logging, outbox metrics, and auth cleanup."""

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import unittest
import uuid
from unittest.mock import AsyncMock, patch

import httpx
from sqlalchemy import delete, select

from app.core.auth import hash_password, hash_session_token
from app.core.observability import (
    StructuredJsonFormatter,
    request_id_ctx,
    worker_registry,
)
from app.core.security import cleanup_expired_auth_records, redact_sensitive_text
from app.db.models import EmailOutbox, EmailVerificationToken, PasswordResetToken, User, UserSession
from app.db.session import AsyncSessionLocal, engine
from app.main import app, lifespan


class Phase3CObservabilityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_user_ids: list[uuid.UUID] = []
        worker_registry.clear()

    async def asyncTearDown(self) -> None:
        worker_registry.clear()
        if self.created_user_ids:
            async with AsyncSessionLocal() as db:
                await db.execute(
                    delete(User).where(User.id.in_(self.created_user_ids))
                )
                await db.commit()
        await engine.dispose()

    def test_structured_json_logging_redacts_secrets_and_propagates_request_id(self) -> None:
        raw = (
            "smtp_password=MySmtpAppPassword123 "
            "resend_api_key=re_AbCdEf1234567890 "
            "gemini_api_key=AIzaSyDummyKeyValue1234567890 "
            "tabi_recovery_key=deadbeef "
            "password=MySecretPassword! "
            "Authorization: Bearer tok_secret_123 "
            "postgresql+asyncpg://tabi:SuperSecretDb@db:5432/tabi_db"
        )
        scrubbed = redact_sensitive_text(raw)
        for secret in (
            "MySmtpAppPassword123",
            "re_AbCdEf1234567890",
            "AIzaSyDummyKeyValue1234567890",
            "deadbeef",
            "MySecretPassword!",
            "tok_secret_123",
            "SuperSecretDb",
        ):
            self.assertNotIn(secret, scrubbed)

        tok = request_id_ctx.set("req-corr-999")
        try:
            rec = logging.LogRecord(
                name="tabi.test",
                level=logging.WARNING,
                pathname=__file__,
                lineno=1,
                msg="Booking failed password=Secret123",
                args=(),
                exc_info=None,
            )
            formatted = StructuredJsonFormatter().format(rec)
            parsed = json.loads(formatted)
            self.assertEqual(parsed["request_id"], "req-corr-999")
            self.assertNotIn("Secret123", parsed["message"])
            self.assertIn("[REDACTED]", parsed["message"])
        finally:
            request_id_ctx.reset(tok)

    async def test_liveness_readiness_and_degraded_scenarios(self) -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            live = await client.get("/health/live", headers={"X-Request-ID": "trace-abc-123"})
            self.assertEqual(live.status_code, 200)
            self.assertEqual(live.json(), {"status": "alive"})
            self.assertEqual(live.headers.get("X-Request-ID"), "trace-abc-123")

            # Healthy readiness with mocked Redis + active dummy worker
            dummy_task = asyncio.create_task(asyncio.sleep(10))
            try:
                worker_registry.register("email_outbox", 15, dummy_task)
                await worker_registry.record_success("email_outbox")

                with patch(
                    "app.api.routes.health.check_redis_health",
                    new=AsyncMock(return_value={"status": "ok", "connected": True}),
                ):
                    ready = await client.get("/health/ready")
                    self.assertEqual(ready.status_code, 200, ready.text)
                    body = ready.json()
                    self.assertEqual(body["status"], "ok")
                    self.assertTrue(body["pgvector"])
                    self.assertTrue(body["schema_ready"])
                    self.assertTrue(body["config_ready"])
                    self.assertEqual(
                        body["email_outbox"]["dossier_delivery_mode"], "direct_smtp"
                    )
                    self.assertIn("pending_count", body["email_outbox"])
                    self.assertIn("failed_count", body["email_outbox"])

                # Redis unavailable -> 503 degraded
                with patch(
                    "app.api.routes.health.check_redis_health",
                    new=AsyncMock(
                        return_value={
                            "status": "error",
                            "connected": False,
                            "error_type": "ConnectionError",
                        }
                    ),
                ):
                    bad_redis = await client.get("/health/ready")
                    self.assertEqual(bad_redis.status_code, 503)
                    self.assertEqual(bad_redis.json()["status"], "degraded")

                # Worker unexpectedly terminated -> 503 degraded
                dummy_task.cancel()
                await asyncio.gather(dummy_task, return_exceptions=True)
                with patch(
                    "app.api.routes.health.check_redis_health",
                    new=AsyncMock(return_value={"status": "ok", "connected": True}),
                ):
                    bad_worker = await client.get("/health/ready")
                    self.assertEqual(bad_worker.status_code, 503)
                    self.assertEqual(
                        bad_worker.json()["workers"]["email_outbox"]["status"],
                        "unhealthy",
                    )
            finally:
                dummy_task.cancel()
                await asyncio.gather(dummy_task, return_exceptions=True)

            # PostgreSQL unavailable -> 503 on /health/ready and /health
            with patch(
                "app.api.routes.health._collect_readiness",
                new=AsyncMock(
                    return_value=(
                        False,
                        {
                            "status": "degraded",
                            "database": "unavailable",
                            "pgvector": False,
                            "schema_ready": False,
                            "stays_count": 0,
                            "redis": {"status": "ok", "connected": True},
                            "config_ready": True,
                            "workers": {},
                            "email_outbox": {},
                        },
                    )
                ),
            ):
                bad_db_ready = await client.get("/health/ready")
                bad_db_health = await client.get("/health")
                self.assertEqual(bad_db_ready.status_code, 503)
                self.assertEqual(bad_db_health.status_code, 503)

    async def test_lifespan_starts_and_stops_all_three_workers(self) -> None:
        with patch("app.main.init_agent_runtime", new=AsyncMock()), \
             patch("app.main.close_agent_runtime", new=AsyncMock()), \
             patch("app.main.close_llm_guard", new=AsyncMock()), \
             patch("app.main.cleanup_expired_recovery_tokens", new=AsyncMock(return_value={"bookings_cleared": 0, "threads_cleared": 0})), \
             patch("app.main.dispatch_due_outbox_events", new=AsyncMock(return_value={"sent": 0, "pending": 0, "failed": 0})), \
             patch("app.main.cleanup_expired_auth_records", new=AsyncMock(return_value={"sessions_deleted": 0, "verification_tokens_deleted": 0, "password_reset_tokens_deleted": 0})):
            async with lifespan(app):
                await asyncio.sleep(0.05)
                snap = worker_registry.snapshot_all()
                self.assertIn("recovery_cleanup", snap)
                self.assertIn("email_outbox", snap)
                self.assertIn("auth_cleanup", snap)
                self.assertTrue(snap["recovery_cleanup"]["running"])
                self.assertTrue(snap["email_outbox"]["running"])
                self.assertTrue(snap["auth_cleanup"]["running"])

            snap_after = worker_registry.snapshot_all()
            self.assertFalse(snap_after["recovery_cleanup"]["running"])
            self.assertFalse(snap_after["email_outbox"]["running"])
            self.assertFalse(snap_after["auth_cleanup"]["running"])

    async def test_cleanup_expired_auth_records_deletes_only_expired_and_preserves_valid(
        self,
    ) -> None:
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        now = datetime.now(timezone.utc)

        exp_sess_id = uuid.uuid4()
        valid_sess_id = uuid.uuid4()
        exp_ver_id = uuid.uuid4()
        valid_ver_id = uuid.uuid4()
        exp_rst_id = uuid.uuid4()
        valid_rst_id = uuid.uuid4()

        async with AsyncSessionLocal() as db:
            db.add(
                User(
                    id=uid,
                    email=f"cleanup-{uuid.uuid4().hex[:8]}@example.com",
                    full_name="Cleanup User",
                    country="India",
                    preferred_currency="INR",
                    password_hash=hash_password("StrongPass!2026"),
                    email_verified=False,
                    account_status="pending_verification",
                )
            )
            await db.flush()
            db.add_all(
                [
                    UserSession(
                        id=exp_sess_id,
                        user_id=uid,
                        session_token_hash=hash_session_token("exp-s-" + uuid.uuid4().hex),
                        expires_at=now - timedelta(hours=1),
                    ),
                    UserSession(
                        id=valid_sess_id,
                        user_id=uid,
                        session_token_hash=hash_session_token("val-s-" + uuid.uuid4().hex),
                        expires_at=now + timedelta(days=5),
                    ),
                    EmailVerificationToken(
                        id=exp_ver_id,
                        user_id=uid,
                        token_hash=hash_session_token("exp-v-" + uuid.uuid4().hex),
                        expires_at=now - timedelta(hours=1),
                        used_at=now - timedelta(days=8),
                    ),
                    EmailVerificationToken(
                        id=valid_ver_id,
                        user_id=uid,
                        token_hash=hash_session_token("val-v-" + uuid.uuid4().hex),
                        expires_at=now + timedelta(hours=12),
                        used_at=None,
                    ),
                    PasswordResetToken(
                        id=exp_rst_id,
                        user_id=uid,
                        token_hash=hash_session_token("exp-r-" + uuid.uuid4().hex),
                        expires_at=now - timedelta(minutes=5),
                        used_at=now - timedelta(days=8),
                    ),
                    PasswordResetToken(
                        id=valid_rst_id,
                        user_id=uid,
                        token_hash=hash_session_token("val-r-" + uuid.uuid4().hex),
                        expires_at=now + timedelta(minutes=30),
                        used_at=None,
                    ),
                ]
            )
            await db.commit()

        async with AsyncSessionLocal() as db1, AsyncSessionLocal() as db2:
            res1, res2 = await asyncio.gather(
                cleanup_expired_auth_records(db1, batch_size=100),
                cleanup_expired_auth_records(db2, batch_size=100),
            )
            total_s = res1["sessions_deleted"] + res2["sessions_deleted"]
            total_v = res1["verification_tokens_deleted"] + res2["verification_tokens_deleted"]
            total_r = res1["password_reset_tokens_deleted"] + res2["password_reset_tokens_deleted"]
            self.assertGreaterEqual(total_s, 1)
            self.assertGreaterEqual(total_v, 1)
            self.assertGreaterEqual(total_r, 1)

        async with AsyncSessionLocal() as db:
            # Valid records and User preserved; expired records deleted
            self.assertIsNotNone(
                (await db.execute(select(User).where(User.id == uid))).scalar_one_or_none()
            )
            self.assertIsNone(
                (await db.execute(select(UserSession).where(UserSession.id == exp_sess_id))).scalar_one_or_none()
            )
            self.assertIsNotNone(
                (await db.execute(select(UserSession).where(UserSession.id == valid_sess_id))).scalar_one_or_none()
            )
            self.assertIsNone(
                (await db.execute(select(EmailVerificationToken).where(EmailVerificationToken.id == exp_ver_id))).scalar_one_or_none()
            )
            self.assertIsNotNone(
                (await db.execute(select(EmailVerificationToken).where(EmailVerificationToken.id == valid_ver_id))).scalar_one_or_none()
            )
            self.assertIsNone(
                (await db.execute(select(PasswordResetToken).where(PasswordResetToken.id == exp_rst_id))).scalar_one_or_none()
            )
            self.assertIsNotNone(
                (await db.execute(select(PasswordResetToken).where(PasswordResetToken.id == valid_rst_id))).scalar_one_or_none()
            )
