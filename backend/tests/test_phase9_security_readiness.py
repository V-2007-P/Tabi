import asyncio
from datetime import date, timedelta
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.core.auth import create_user_session, hash_password
from app.core.config import Settings, settings, validate_production_config
from app.core.rate_limit import enforce_auth_rate_limit
from app.db.models import Booking, BookingRoom, RoomType, Stay, User, UserSession
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class Phase9SecurityReadinessTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()
        self.created_user_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            if self.created_user_ids:
                b_ids = list(
                    (await db.execute(select(Booking.id).where(Booking.user_id.in_(self.created_user_ids))))
                    .scalars()
                    .all()
                )
                if b_ids:
                    await db.execute(delete(BookingRoom).where(BookingRoom.booking_id.in_(b_ids)))
                    await db.execute(delete(Booking).where(Booking.id.in_(b_ids)))
                await db.execute(delete(UserSession).where(UserSession.user_id.in_(self.created_user_ids)))
                await db.execute(delete(User).where(User.id.in_(self.created_user_ids)))
            await db.commit()
        await engine.dispose()

    async def test_1_security_headers_and_voice_rate_limit(self) -> None:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            h_res = await client.get("/health/live")
            self.assertEqual(h_res.status_code, 200)
            self.assertEqual(h_res.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertEqual(h_res.headers.get("X-Frame-Options"), "DENY")
            self.assertEqual(h_res.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin")
            self.assertTrue(bool(h_res.headers.get("X-Request-ID")))

            me_res = await client.get("/api/auth/me")
            self.assertEqual(me_res.status_code, 401)
            self.assertEqual(me_res.headers.get("Cache-Control"), "no-store")

            # Voice transcribe rate limiting
            with patch("app.api.routes.voice.enforce_auth_rate_limit", new=AsyncMock()) as rl_mock:
                v_res = await client.post(
                    "/api/voice/transcribe",
                    files={"file": ("empty.webm", b"", "audio/webm")},
                )
                self.assertEqual(v_res.status_code, 200)
                rl_mock.assert_awaited_once()

    async def test_2_concurrent_booking_prevents_oversell_and_preserves_idempotency(self) -> None:
        uid = uuid.uuid4()
        async with AsyncSessionLocal() as db:
            u = User(
                id=uid,
                email=f"p9_{uid.hex[:8]}@example.com",
                password_hash=hash_password("Phase9Pass123!"),
                full_name="Phase9 Concurrent Tester",
                country="India",
                preferred_currency="INR",
                email_verified=True,
                account_status="active",
            )
            db.add(u)
            await db.flush()
            _, raw_token = await create_user_session(db, user_id=uid, remember_me=True)
            stay = (
                await db.execute(select(Stay).where(Stay.slug == "agonda-palolem-palm-cove-villa"))
            ).scalar_one()
            rt = (
                await db.execute(select(RoomType).where(RoomType.stay_id == stay.id).limit(1))
            ).scalar_one()
            await db.commit()
        self.created_user_ids.append(uid)

        ci = (date.today() + timedelta(days=95)).isoformat()
        co = (date.today() + timedelta(days=98)).isoformat()
        transport = ASGITransport(app=app)

        async with AsyncClient(
            transport=transport,
            base_url="http://testserver",
            cookies={settings.auth_cookie_name: raw_token},
        ) as client:
            base_payload = {
                "stay_slug": "agonda-palolem-palm-cove-villa",
                "check_in": ci,
                "check_out": co,
                "guests": 2,
                "guest_name": "Phase9 Concurrent Tester",
                "guest_email": f"p9_{uid.hex[:8]}@example.com",
                "room_selections": [{"room_type_id": rt.id, "units": 1, "guests_allocated": 2}],
            }

            # 2 concurrent requests with DIFFERENT idempotency keys -> exactly 1 wins (201), 1 gets 409
            r1, r2 = await asyncio.gather(
                client.post("/api/bookings", json={**base_payload, "idempotency_key": f"p9-a-{uuid.uuid4().hex}"}),
                client.post("/api/bookings", json={**base_payload, "idempotency_key": f"p9-b-{uuid.uuid4().hex}"}),
            )
            statuses = sorted([r1.status_code, r2.status_code])
            self.assertEqual(statuses, [201, 409])

            # 2 concurrent requests with SAME idempotency key on new dates -> both resolve to same booking_id
            ci2 = (date.today() + timedelta(days=105)).isoformat()
            co2 = (date.today() + timedelta(days=108)).isoformat()
            same_idem = f"p9-same-{uuid.uuid4().hex}"
            same_payload = {
                **base_payload,
                "check_in": ci2,
                "check_out": co2,
                "idempotency_key": same_idem,
            }
            s1, s2 = await asyncio.gather(
                client.post("/api/bookings", json=same_payload),
                client.post("/api/bookings", json=same_payload),
            )
            self.assertEqual(s1.status_code, 201)
            self.assertEqual(s2.status_code, 201)
            self.assertEqual(s1.json()["id"], s2.json()["id"])

    def test_3_production_config_validation(self) -> None:
        bad_cfg = Settings(
            environment="production",
            tabi_recovery_key="",
            database_url="postgresql+asyncpg://tabi:tabi_secret@db:5432/tabi",
            sync_database_url="postgresql://tabi:tabi_secret@db:5432/tabi",
        )
        with self.assertRaises(RuntimeError):
            validate_production_config(bad_cfg)

        good_cfg = Settings(
            environment="production",
            tabi_recovery_key="a" * 64,
            database_url="postgresql+asyncpg://prod_u:strong_pass@pg:5432/tabi",
            sync_database_url="postgresql://prod_u:strong_pass@pg:5432/tabi",
            redis_url="redis://redis:6379/0",
            smtp_host="smtp.gmail.com",
            smtp_port=587,
            smtp_username="tabi@gmail.com",
            smtp_password="dummy-app-password",
            smtp_from_email="Tabi <noreply@tabi.example.com>",
            smtp_use_tls=True,
            frontend_origin="https://tabi.example.com",
            frontend_allowed_origins="https://tabi.example.com",
        )
        validate_production_config(good_cfg)

    async def test_4_redis_unavailability_falls_back_gracefully(self) -> None:
        mock_req = MagicMock()
        mock_req.client = MagicMock(host="127.0.0.1")
        broken_redis = MagicMock()
        broken_redis.eval = AsyncMock(side_effect=ConnectionError("Redis down"))

        with patch("app.core.rate_limit._get_redis", return_value=broken_redis):
            # Must fall back to process-local limiter without raising 500
            await enforce_auth_rate_limit(mock_req, scope=f"p9_fallback_{uuid.uuid4().hex[:6]}")


if __name__ == "__main__":
    unittest.main()
