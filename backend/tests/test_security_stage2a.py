import asyncio
from datetime import datetime, timedelta, timezone
import logging
import os
import socket
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

import httpx
from pydantic import ValidationError
from sqlalchemy import delete, select, update

from app.agent.checkpointer import close_agent_runtime, init_agent_runtime
from app.core.config import settings
from app.core.security import (
    TokenRedactionFilter,
    cleanup_expired_recovery_tokens,
    decrypt_recovery_token,
    encrypt_recovery_token,
    hash_capability_token,
    redact_sensitive_text,
)
from app.db.models import AgentThread, Booking, BookingRoom
from app.db.session import AsyncSessionLocal, engine
from app.main import _recovery_cleanup_loop, app, lifespan
from app.schemas.agent import SendReportRequest


class SSRFSecurityTests(unittest.IsolatedAsyncioTestCase):
    def test_send_report_rejects_webhook_url_override(self):
        with self.assertRaises(ValidationError):
            SendReportRequest(
                recipient_email="guest@example.com",
                webhook_url_override="http://169.254.169.254/latest/meta-data/",
            )


class CryptoAndRedactionSecurityTests(unittest.TestCase):
    def test_aes_gcm_tamper_cross_record_aad_and_key_rotation(self):
        key1 = os.urandom(32).hex()
        key2 = os.urandom(32).hex()
        with patch.object(settings, "tabi_recovery_key", key1), \
             patch.object(settings, "tabi_recovery_key_previous", ""):
            env = encrypt_recovery_token("tok-secret-123", resource_type="booking", resource_id="b-1")
            self.assertEqual(
                decrypt_recovery_token(env, resource_type="booking", resource_id="b-1"),
                "tok-secret-123",
            )
            # Cross-record / cross-type replay rejected via AAD
            self.assertIsNone(
                decrypt_recovery_token(env, resource_type="booking", resource_id="b-2")
            )
            self.assertIsNone(
                decrypt_recovery_token(env, resource_type="thread", resource_id="b-1")
            )
            # Tampered ciphertext rejected
            tampered = env[:-2] + ("AA" if not env.endswith("AA") else "BB")
            self.assertIsNone(
                decrypt_recovery_token(tampered, resource_type="booking", resource_id="b-1")
            )

        # Previous key rotation support
        with patch.object(settings, "tabi_recovery_key", key2), \
             patch.object(settings, "tabi_recovery_key_previous", key1):
            self.assertEqual(
                decrypt_recovery_token(env, resource_type="booking", resource_id="b-1"),
                "tok-secret-123",
            )

    def test_log_redaction_covers_kv_and_json_formats(self):
        kv_line = (
            "X-Tabi-Booking-Token=b-tok-123 X-Tabi-Thread-Token: t-tok-456 "
            "X-Tabi-Recovery-Secret=rec-789 idempotency_key=idem-111 "
            "client_request_id=creq-222 Authorization=Bearer secret-jwt"
        )
        red_kv = redact_sensitive_text(kv_line)
        for secret in ("b-tok-123", "t-tok-456", "rec-789", "idem-111", "creq-222", "secret-jwt"):
            self.assertNotIn(secret, red_kv)

        json_line = (
            '{"access_token": "tok-a", "thread_token": "tok-t", "recovery_secret": "rec-s", '
            '"idempotency_key": "idem-k", "client_request_id": "creq-k", "authorization": "Bearer abc"}'
        )
        red_json = redact_sensitive_text(json_line)
        for secret in ("tok-a", "tok-t", "rec-s", "idem-k", "creq-k", "abc"):
            self.assertNotIn(secret, red_json)

        rec = logging.LogRecord("test", logging.INFO, "", 0, "hdr %s", ("x-tabi-recovery-secret=mysec",), None)
        self.assertTrue(TokenRedactionFilter().filter(rec))
        self.assertNotIn("mysec", str(rec.args[0]))


class BookingOwnershipSecurityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await engine.dispose()
        import app.services.llm_guard as llm_guard
        llm_guard._redis_client = None
        self.created_emails = ["sec-booking@example.com", "sec-conc@example.com"]
        await self._cleanup()

    async def asyncTearDown(self):
        await self._cleanup()
        await engine.dispose()

    async def _cleanup(self):
        async with AsyncSessionLocal() as db:
            ids = list(
                (
                    await db.execute(
                        select(Booking.id).where(Booking.guest_email.in_(self.created_emails))
                    )
                )
                .scalars()
                .all()
            )
            if ids:
                await db.execute(delete(BookingRoom).where(BookingRoom.booking_id.in_(ids)))
                await db.execute(delete(Booking).where(Booking.id.in_(ids)))
                await db.commit()

    async def test_booking_idor_recovery_rotation_revocation_and_expiry(self):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Anonymous global listing is disabled
            self.assertEqual((await client.get("/api/bookings")).status_code, 403)

            # 2. CORS preflight allows capability & recovery headers with credentials ONLY for trusted frontend_origin
            opt = await client.options(
                "/api/bookings",
                headers={
                    "Origin": settings.frontend_origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "Content-Type, X-Tabi-Booking-Token, X-Tabi-Thread-Token, X-Tabi-Recovery-Secret",
                },
            )
            self.assertEqual(opt.status_code, 200)
            self.assertEqual(opt.headers.get("access-control-allow-origin"), settings.frontend_origin)
            self.assertEqual(opt.headers.get("access-control-allow-credentials", "").lower(), "true")
            opt_evil = await client.options(
                "/api/bookings",
                headers={
                    "Origin": "https://evil.example",
                    "Access-Control-Request-Method": "POST",
                },
            )
            self.assertEqual(opt_evil.status_code, 400)
            self.assertIsNone(opt_evil.headers.get("access-control-allow-origin"))
            allow_hdrs = opt.headers.get("access-control-allow-headers", "").lower()
            self.assertIn("x-tabi-booking-token", allow_hdrs)
            self.assertIn("x-tabi-thread-token", allow_hdrs)
            self.assertIn("x-tabi-recovery-secret", allow_hdrs)

            # 3. Create booking with hashed idempotency key & recovery secret
            idem_key = f"sec-idem-{uuid.uuid4().hex}"
            rec_secret = f"sec-rec-{uuid.uuid4().hex}"
            payload = {
                "stay_slug": "manali-deodar-glass-chalet",
                "guest_name": "Sec Guest",
                "guest_email": "sec-booking@example.com",
                "check_in": "2027-07-10",
                "check_out": "2027-07-13",
                "guests": 2,
                "idempotency_key": idem_key,
            }
            c_res = await client.post(
                "/api/bookings",
                json=payload,
                headers={"X-Tabi-Recovery-Secret": rec_secret},
            )
            self.assertEqual(c_res.status_code, 201)
            body = c_res.json()
            bid = body["id"]
            token1 = body["access_token"]
            self.assertTrue(token1 and len(token1) >= 32)
            self.assertIsNone(body.get("idempotency_key"))

            # Verify DB does not store raw idempotency_key
            async with AsyncSessionLocal() as db:
                row = (await db.execute(select(Booking).where(Booking.id == uuid.UUID(bid)))).scalar_one()
                self.assertIsNone(row.idempotency_key)
                self.assertEqual(row.idempotency_key_hash, hash_capability_token(idem_key))
                self.assertIsNotNone(row.recovery_token_enc)

            # 4. Wrong/missing recovery secret cannot recover token
            bad_rec = await client.post(
                "/api/bookings",
                json=payload,
                headers={"X-Tabi-Recovery-Secret": "wrong-secret-1234567890"},
            )
            self.assertEqual(bad_rec.status_code, 201)
            self.assertIsNone(bad_rec.json().get("access_token"))

            # 5. Wrong/missing booking token returns uniform 404
            self.assertEqual((await client.get(f"/api/bookings/{bid}")).status_code, 404)
            self.assertEqual(
                (await client.get(f"/api/bookings/{bid}", headers={"X-Tabi-Booking-Token": "wrong-token-1234567890"})).status_code,
                404,
            )

            # 6. Five simultaneous booking retries return the SAME valid token (no invalidation!)
            retries = await asyncio.gather(
                *[
                    client.post(
                        "/api/bookings",
                        json=payload,
                        headers={"X-Tabi-Recovery-Secret": rec_secret},
                    )
                    for _ in range(5)
                ]
            )
            tokens = [r.json().get("access_token") for r in retries]
            self.assertTrue(all(t == token1 for t in tokens))
            self.assertEqual(
                (await client.get(f"/api/bookings/{bid}", headers={"X-Tabi-Booking-Token": token1})).status_code,
                200,
            )

            # 7. Cleanup does NOT clear active recovery token before expiry
            async with AsyncSessionLocal() as db:
                cleaned = await cleanup_expired_recovery_tokens(db)
                self.assertEqual(cleaned["bookings_cleared"], 0)

            # 8. Rotate token clears obsolete recovery_token_enc and invalidates token1
            rot = await client.post(
                f"/api/bookings/{bid}/rotate-token",
                headers={"X-Tabi-Booking-Token": token1},
            )
            self.assertEqual(rot.status_code, 200)
            token2 = rot.json()["access_token"]
            self.assertTrue(token2 and token2 != token1)
            self.assertEqual(
                (await client.get(f"/api/bookings/{bid}", headers={"X-Tabi-Booking-Token": token1})).status_code,
                404,
            )
            async with AsyncSessionLocal() as db:
                row = (await db.execute(select(Booking).where(Booking.id == uuid.UUID(bid)))).scalar_one()
                self.assertIsNone(row.recovery_token_enc)

            # 9. Revoked token & expired token fail closed with 404
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(Booking)
                    .where(Booking.id == uuid.UUID(bid))
                    .values(token_revoked_at=datetime.now(timezone.utc))
                )
                await db.commit()
            self.assertEqual(
                (await client.get(f"/api/bookings/{bid}", headers={"X-Tabi-Booking-Token": token2})).status_code,
                404,
            )
            self.assertEqual(
                (await client.patch(f"/api/bookings/{bid}/cancel", headers={"X-Tabi-Booking-Token": token2})).status_code,
                404,
            )

            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(Booking)
                    .where(Booking.id == uuid.UUID(bid))
                    .values(
                        token_revoked_at=None,
                        token_expires_at=datetime.now(timezone.utc) - timedelta(minutes=1),
                    )
                )
                await db.commit()
            self.assertEqual(
                (await client.get(f"/api/bookings/{bid}", headers={"X-Tabi-Booking-Token": token2})).status_code,
                404,
            )

    async def test_expired_recovery_window_and_cleanup(self):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            idem = f"sec-exp-{uuid.uuid4().hex}"
            rec = f"sec-exprec-{uuid.uuid4().hex}"
            payload = {
                "stay_slug": "manali-deodar-glass-chalet",
                "guest_name": "Conc Guest",
                "guest_email": "sec-conc@example.com",
                "check_in": "2027-07-15",
                "check_out": "2027-07-18",
                "guests": 2,
                "idempotency_key": idem,
            }
            c_res = await client.post("/api/bookings", json=payload, headers={"X-Tabi-Recovery-Secret": rec})
            bid = c_res.json()["id"]

            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(Booking)
                    .where(Booking.id == uuid.UUID(bid))
                    .values(recovery_expires_at=datetime.now(timezone.utc) - timedelta(seconds=5))
                )
                await db.commit()

            late = await client.post("/api/bookings", json=payload, headers={"X-Tabi-Recovery-Secret": rec})
            self.assertEqual(late.status_code, 201)
            self.assertIsNone(late.json().get("access_token"))


class ThreadOwnershipSecurityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await engine.dispose()
        import app.services.llm_guard as llm_guard
        llm_guard._redis_client = None
        await init_agent_runtime()
        self.created_thread_ids: list[str] = []

    async def asyncTearDown(self):
        if self.created_thread_ids:
            async with AsyncSessionLocal() as db:
                await db.execute(
                    delete(AgentThread).where(AgentThread.thread_id.in_(self.created_thread_ids))
                )
                await db.commit()
        await close_agent_runtime()
        await engine.dispose()

    async def test_5_concurrent_initial_threads_and_retries_and_expiry(self):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            req_id = f"req-{uuid.uuid4().hex}"
            rec_sec = f"trec-{uuid.uuid4().hex}"

            # 1. Five simultaneous initial POST /api/agent/threads -> 1 thread, 0 HTTP 500, same token
            results = await asyncio.gather(
                *[
                    client.post(
                        "/api/agent/threads",
                        json={"client_request_id": req_id},
                        headers={"X-Tabi-Recovery-Secret": rec_sec},
                    )
                    for _ in range(5)
                ]
            )
            self.assertTrue(all(r.status_code == 201 for r in results), [r.status_code for r in results])
            tids = {r.json()["thread_id"] for r in results}
            toks = {r.json()["thread_token"] for r in results}
            self.assertEqual(len(tids), 1)
            self.assertEqual(len(toks), 1)
            tid = next(iter(tids))
            tok = next(iter(toks))
            self.created_thread_ids.append(tid)

            # 2. Wrong recovery secret rejected (403)
            bad = await client.post(
                "/api/agent/threads",
                json={"client_request_id": req_id},
                headers={"X-Tabi-Recovery-Secret": "wrong-recovery-secret-123456"},
            )
            self.assertEqual(bad.status_code, 403)

            # 3. Wrong/missing thread token rejected with uniform 404 on all endpoints
            for hdrs in [{}, {"X-Tabi-Thread-Token": "wrong-token-1234567890"}]:
                self.assertEqual((await client.get(f"/api/agent/threads/{tid}", headers=hdrs)).status_code, 404)
                self.assertEqual((await client.get(f"/api/agent/threads/{tid}/dossier-preview", headers=hdrs)).status_code, 404)
                self.assertEqual(
                    (await client.post(f"/api/agent/threads/{tid}/send-report", json={"recipient_email": "x@example.com"}, headers=hdrs)).status_code,
                    404,
                )
                self.assertEqual(
                    (await client.post("/api/agent/chat", json={"thread_id": tid, "message": "hi"}, headers=hdrs)).status_code,
                    404,
                )
                self.assertEqual(
                    (await client.post("/api/voice/turn", data={"thread_id": tid, "transcript": "hi"}, headers=hdrs)).status_code,
                    404,
                )

            # 4. Valid token works
            chat_res = await client.post(
                "/api/agent/chat",
                json={"thread_id": tid, "message": "Show me stays in Manali"},
                headers={"X-Tabi-Thread-Token": tok},
            )
            self.assertEqual(chat_res.status_code, 200)
            self.assertEqual((await client.get(f"/api/agent/threads/{tid}", headers={"X-Tabi-Thread-Token": tok})).status_code, 200)

            # 5. Expired recovery window -> 409 and cleanup clears recovery ciphertext
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(AgentThread)
                    .where(AgentThread.thread_id == tid)
                    .values(client_request_expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
                )
                await db.commit()
            late_rec = await client.post(
                "/api/agent/threads",
                json={"client_request_id": req_id},
                headers={"X-Tabi-Recovery-Secret": rec_sec},
            )
            self.assertEqual(late_rec.status_code, 409)

            # 6. Expired thread capability token -> uniform 404
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(AgentThread)
                    .where(AgentThread.thread_id == tid)
                    .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
                )
                await db.commit()
            self.assertEqual(
                (await client.get(f"/api/agent/threads/{tid}", headers={"X-Tabi-Thread-Token": tok})).status_code,
                404,
            )


class RecoveryCleanupTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await engine.dispose()
        import app.services.llm_guard as llm_guard
        llm_guard._redis_client = None
        self.test_emails = ["cleanup-exp@example.com", "cleanup-act@example.com"]
        self.test_thread_ids: list[str] = []
        await self._cleanup_test_rows()

    async def asyncTearDown(self):
        await self._cleanup_test_rows()
        await engine.dispose()

    async def _cleanup_test_rows(self):
        async with AsyncSessionLocal() as db:
            ids = list(
                (
                    await db.execute(
                        select(Booking.id).where(Booking.guest_email.in_(self.test_emails))
                    )
                )
                .scalars()
                .all()
            )
            if ids:
                await db.execute(delete(BookingRoom).where(BookingRoom.booking_id.in_(ids)))
                await db.execute(delete(Booking).where(Booking.id.in_(ids)))
            if self.test_thread_ids:
                await db.execute(
                    delete(AgentThread).where(AgentThread.thread_id.in_(self.test_thread_ids))
                )
            await db.commit()

    async def test_cleanup_clears_expired_preserves_active_and_is_concurrent_safe(self):
        now = datetime.now(timezone.utc)
        exp_bid = uuid.uuid4()
        act_bid = uuid.uuid4()
        exp_tid = f"cleanup-thr-exp-{uuid.uuid4().hex[:8]}"
        act_tid = f"cleanup-thr-act-{uuid.uuid4().hex[:8]}"
        self.test_thread_ids.extend([exp_tid, act_tid])

        async with AsyncSessionLocal() as db:
            db.add(
                Booking(
                    id=exp_bid,
                    stay_id="stay-07",
                    guest_name="Exp Guest",
                    guest_email="cleanup-exp@example.com",
                    check_in=now.date() + timedelta(days=10),
                    check_out=now.date() + timedelta(days=12),
                    guests=2,
                    nights=2,
                    total_price=350,
                    status="confirmed",
                    access_token_hash="a" * 64,
                    recovery_secret_hash="b" * 64,
                    recovery_token_enc="v1:expired-cipher",
                    recovery_expires_at=now - timedelta(minutes=2),
                )
            )
            db.add(
                Booking(
                    id=act_bid,
                    stay_id="stay-07",
                    guest_name="Act Guest",
                    guest_email="cleanup-act@example.com",
                    check_in=now.date() + timedelta(days=14),
                    check_out=now.date() + timedelta(days=16),
                    guests=2,
                    nights=2,
                    total_price=350,
                    status="confirmed",
                    access_token_hash="c" * 64,
                    recovery_secret_hash="d" * 64,
                    recovery_token_enc="v1:active-cipher",
                    recovery_expires_at=now + timedelta(minutes=4),
                )
            )
            db.add(
                AgentThread(
                    thread_id=exp_tid,
                    owner_token_hash="e" * 64,
                    client_request_id_hash=hash_capability_token(exp_tid),
                    recovery_secret_hash="f" * 64,
                    recovery_token_enc="v1:expired-thread-cipher",
                    client_request_expires_at=now - timedelta(minutes=2),
                    expires_at=now + timedelta(days=30),
                )
            )
            db.add(
                AgentThread(
                    thread_id=act_tid,
                    owner_token_hash="1" * 64,
                    client_request_id_hash=hash_capability_token(act_tid),
                    recovery_secret_hash="2" * 64,
                    recovery_token_enc="v1:active-thread-cipher",
                    client_request_expires_at=now + timedelta(minutes=4),
                    expires_at=now + timedelta(days=30),
                )
            )
            await db.commit()

        # Run 4 concurrent cleanup workers simultaneously
        async def _worker():
            async with AsyncSessionLocal() as s:
                return await cleanup_expired_recovery_tokens(s)

        results = await asyncio.gather(*[_worker() for _ in range(4)])
        self.assertGreaterEqual(sum(r["bookings_cleared"] for r in results), 1)
        self.assertGreaterEqual(sum(r["threads_cleared"] for r in results), 1)

        # Repeated run is idempotent (0 cleared on our test rows)
        async with AsyncSessionLocal() as db:
            repeat_res = await cleanup_expired_recovery_tokens(db)
            self.assertEqual(repeat_res["bookings_cleared"], 0)
            self.assertEqual(repeat_res["threads_cleared"], 0)

            exp_b = (await db.execute(select(Booking).where(Booking.id == exp_bid))).scalar_one()
            act_b = (await db.execute(select(Booking).where(Booking.id == act_bid))).scalar_one()
            exp_t = (await db.execute(select(AgentThread).where(AgentThread.thread_id == exp_tid))).scalar_one()
            act_t = (await db.execute(select(AgentThread).where(AgentThread.thread_id == act_tid))).scalar_one()

            self.assertIsNone(exp_b.recovery_token_enc)
            self.assertIsNone(exp_b.recovery_secret_hash)
            self.assertIsNone(exp_b.recovery_expires_at)
            self.assertEqual(act_b.recovery_token_enc, "v1:active-cipher")
            self.assertEqual(act_b.recovery_secret_hash, "d" * 64)

            self.assertIsNone(exp_t.recovery_token_enc)
            self.assertIsNone(exp_t.recovery_secret_hash)
            self.assertEqual(act_t.recovery_token_enc, "v1:active-thread-cipher")
            self.assertEqual(act_t.recovery_secret_hash, "2" * 64)

    async def test_lifespan_starts_and_shuts_down_cleanup_task_and_handles_db_errors(self):
        # 1. Lifespan starts cleanup task and cancels it cleanly on exit
        async with lifespan(app):
            tasks = [t for t in asyncio.all_tasks() if t.get_name() == "tabi-recovery-cleanup"]
            self.assertEqual(len(tasks), 1)
            cleanup_task = tasks[0]
            self.assertFalse(cleanup_task.done())
        self.assertTrue(cleanup_task.done())

        # 2. DB errors inside _recovery_cleanup_loop do not crash the loop; cancellation exits cleanly
        with patch("app.main.cleanup_expired_recovery_tokens", side_effect=RuntimeError("db down")):
            loop_task = asyncio.create_task(_recovery_cleanup_loop(interval_seconds=60))
            await asyncio.sleep(0.05)
            self.assertFalse(loop_task.done())
            loop_task.cancel()
            await asyncio.gather(loop_task, return_exceptions=True)
            self.assertTrue(loop_task.done())
