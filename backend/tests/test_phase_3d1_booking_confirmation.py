"""Phase 3D.1 tests: Transactional booking confirmation email outbox, idempotency, and dispatch."""

from datetime import date, timedelta
import unittest
import uuid
from unittest.mock import AsyncMock, patch

import httpx
import redis as sync_redis
from sqlalchemy import delete, func, select

import app.core.rate_limit as auth_rate_limit
from app.core.auth import create_user_session, hash_password
from app.core.config import Settings, settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.db.models import Booking, EmailOutbox, RoomType, Stay, User
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.schemas.booking import BookingCreate, RoomSelectionIn
from app.services.booking_service import create_booking_transactional
from app.services.email_service import EmailDeliveryError, dispatch_outbox_event


class Phase3D1BookingConfirmationTests(unittest.IsolatedAsyncioTestCase):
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
        self.created_user_ids: list[uuid.UUID] = []
        self.created_booking_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        async with AsyncSessionLocal() as db:
            if self.created_booking_ids:
                await db.execute(
                    delete(Booking).where(Booking.id.in_(self.created_booking_ids))
                )
            if self.created_user_ids:
                await db.execute(
                    delete(User).where(User.id.in_(self.created_user_ids))
                )
            await db.commit()
        await engine.dispose()

    async def _create_verified_user(self, email: str) -> tuple[uuid.UUID, str]:
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        async with AsyncSessionLocal() as db:
            async with db.begin():
                db.add(
                    User(
                        id=uid,
                        email=email,
                        full_name="Confirm User",
                        country="India",
                        preferred_currency="INR",
                        password_hash=hash_password("StrongPass!2026"),
                        email_verified=True,
                        account_status="active",
                    )
                )
            _, raw_token = await create_user_session(db, user_id=uid, remember_me=False)
            await db.commit()
        return uid, raw_token

    async def _get_stay_and_room(self) -> tuple[Stay, RoomType]:
        async with AsyncSessionLocal() as db:
            stay = (
                await db.execute(select(Stay).order_by(Stay.id.asc()).limit(1))
            ).scalar_one()
            room = (
                await db.execute(
                    select(RoomType)
                    .where(RoomType.stay_id == stay.id)
                    .order_by(RoomType.id.asc())
                    .limit(1)
                )
            ).scalar_one()
        return stay, room

    async def test_authenticated_and_guest_booking_confirmations_and_idempotency(
        self,
    ) -> None:
        uid, token = await self._create_verified_user(
            f"bc-auth-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, room = await self._get_stay_and_room()
        ci1 = (date.today() + timedelta(days=500)).isoformat()
        co1 = (date.today() + timedelta(days=502)).isoformat()
        ci2 = (date.today() + timedelta(days=510)).isoformat()
        co2 = (date.today() + timedelta(days=512)).isoformat()
        idem_key = f"idem-{uuid.uuid4().hex}"
        rec_secret = "rec-" + uuid.uuid4().hex

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Authenticated booking + idempotent retry
            payload_auth = {
                "stay_id": stay.id,
                "guest_name": "Auth Guest",
                "guest_email": "authguest@example.com",
                "check_in": ci1,
                "check_out": co1,
                "guests": 1,
                "idempotency_key": idem_key,
                "room_selections": [
                    {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                ],
            }
            r1 = await client.post(
                "/api/bookings",
                cookies={settings.auth_cookie_name: token},
                headers={"X-Tabi-Recovery-Secret": rec_secret},
                json=payload_auth,
            )
            self.assertEqual(r1.status_code, 201, r1.text)
            auth_b = r1.json()
            auth_bid = uuid.UUID(auth_b["id"])
            self.created_booking_ids.append(auth_bid)

            # Retry with same idempotency_key must not create duplicate outbox rows
            r_retry = await client.post(
                "/api/bookings",
                cookies={settings.auth_cookie_name: token},
                headers={"X-Tabi-Recovery-Secret": rec_secret},
                json=payload_auth,
            )
            self.assertEqual(r_retry.status_code, 201)

            # 2. Guest booking
            r_guest = await client.post(
                "/api/bookings",
                headers={"X-Tabi-Recovery-Secret": "rec-" + uuid.uuid4().hex},
                json={
                    "stay_id": stay.id,
                    "guest_name": "Guest Only",
                    "guest_email": "guestonly@example.com",
                    "check_in": ci2,
                    "check_out": co2,
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(r_guest.status_code, 201, r_guest.text)
            guest_b = r_guest.json()
            guest_bid = uuid.UUID(guest_b["id"])
            self.created_booking_ids.append(guest_bid)

        async with AsyncSessionLocal() as db:
            auth_outbox = list(
                (
                    await db.execute(
                        select(EmailOutbox).where(EmailOutbox.booking_id == auth_bid)
                    )
                )
                .scalars()
                .all()
            )
            self.assertEqual(len(auth_outbox), 1)
            self.assertEqual(auth_outbox[0].user_id, uid)
            self.assertEqual(auth_outbox[0].email_type, "booking_confirmation")
            self.assertEqual(
                auth_outbox[0].idempotency_key, f"booking-confirm:{auth_bid}"
            )

            guest_outbox = (
                await db.execute(
                    select(EmailOutbox).where(EmailOutbox.booking_id == guest_bid)
                )
            ).scalar_one()
            self.assertIsNone(guest_outbox.user_id)
            self.assertEqual(guest_outbox.email_type, "booking_confirmation")

        # Dispatch both via mocked Resend and verify safe content & links
        captured: list[dict] = []

        async def fake_send(**kwargs):
            captured.append(kwargs)
            return {"delivered": True, "provider_message_id": f"re_{len(captured)}"}

        test_cfg = Settings(
            frontend_origin="https://tabi.example",
            environment="production",
            smtp_host="smtp.gmail.com",
            smtp_port=587,
            smtp_username="tabi@gmail.com",
            smtp_password="dummy-app-password",
            smtp_from_email="Tabi <no-reply@tabi.example>",
            smtp_use_tls=True,
            tabi_recovery_key="0" * 64,
            database_url="postgresql+asyncpg://u:p@db/d",
            sync_database_url="postgresql://u:p@db/d",
            gemini_api_key="dummy",
        )
        with patch("app.services.email_service._send_smtp_email", side_effect=fake_send):
            res_a = await dispatch_outbox_event(auth_outbox[0].id, cfg=test_cfg)
            res_g = await dispatch_outbox_event(guest_outbox.id, cfg=test_cfg)

        self.assertEqual(res_a["status"], "sent")
        self.assertEqual(res_g["status"], "sent")
        self.assertEqual(len(captured), 2)

        # Authenticated email links to /dashboard?tab=bookings and leaks zero tokens
        self.assertIn("https://tabi.example/dashboard?tab=bookings", captured[0]["html_body"])
        self.assertNotIn(auth_b["access_token"], captured[0]["html_body"])
        self.assertNotIn(rec_secret, captured[0]["html_body"])

        # Guest email links to /stays/<slug> (never /dashboard) and leaks zero tokens
        self.assertIn(f"https://tabi.example/stays/{stay.slug}", captured[1]["html_body"])
        self.assertNotIn("/dashboard", captured[1]["html_body"])
        self.assertNotIn(guest_b["access_token"], captured[1]["html_body"])

    async def test_conflict_rollback_skips_outbox_and_enqueue_failure_preserves_booking(
        self,
    ) -> None:
        stay, room = await self._get_stay_and_room()
        ci = date.today() + timedelta(days=530)
        co = ci + timedelta(days=2)

        # Occupy all units of room
        async with AsyncSessionLocal() as db:
            b1 = await create_booking_transactional(
                db,
                BookingCreate(
                    stay_id=stay.id,
                    guest_name="First Guest",
                    guest_email="first@example.com",
                    check_in=ci,
                    check_out=co,
                    guests=1,
                    room_selections=[
                        RoomSelectionIn(
                            room_type_id=room.id,
                            units=room.total_units,
                            guests_allocated=1,
                        )
                    ],
                ),
            )
            self.created_booking_ids.append(b1.id)

        # Conflicting booking -> 409 and 0 new outbox rows
        async with AsyncSessionLocal() as db:
            before_count = int(
                (await db.execute(select(func.count()).select_from(EmailOutbox))).scalar_one()
                or 0
            )
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            conflict = await client.post(
                "/api/bookings",
                json={
                    "stay_id": stay.id,
                    "guest_name": "Conflict Guest",
                    "guest_email": "conflict@example.com",
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(conflict.status_code, 409)
        async with AsyncSessionLocal() as db:
            after_count = int(
                (await db.execute(select(func.count()).select_from(EmailOutbox))).scalar_one()
                or 0
            )
            self.assertEqual(before_count, after_count)

        # Missing/invalid recipient email commits booking cleanly without outbox row
        ci_bad = date.today() + timedelta(days=540)
        co_bad = ci_bad + timedelta(days=2)
        async with AsyncSessionLocal() as db:
            b_no_email = await create_booking_transactional(
                db,
                BookingCreate.model_construct(
                    stay_id=stay.id,
                    stay_slug=None,
                    guest_name="No Email Guest",
                    guest_email="",
                    check_in=ci_bad,
                    check_out=co_bad,
                    guests=1,
                    idempotency_key=None,
                    room_selections=[
                        RoomSelectionIn(room_type_id=room.id, units=1, guests_allocated=1)
                    ],
                ),
            )
            self.created_booking_ids.append(b_no_email.id)
            outbox_none = (
                await db.execute(
                    select(EmailOutbox).where(EmailOutbox.booking_id == b_no_email.id)
                )
            ).scalar_one_or_none()
            self.assertIsNone(outbox_none)

        # Outbox enqueue DB failure does NOT roll back confirmed booking
        ci_fail = date.today() + timedelta(days=550)
        co_fail = ci_fail + timedelta(days=2)
        with patch(
            "app.services.booking_service.pg_insert",
            side_effect=RuntimeError("simulated outbox failure"),
        ):
            async with AsyncSessionLocal() as db:
                b_ok = await create_booking_transactional(
                    db,
                    BookingCreate(
                        stay_id=stay.id,
                        guest_name="Resilient Guest",
                        guest_email="resilient@example.com",
                        check_in=ci_fail,
                        check_out=co_fail,
                        guests=1,
                        room_selections=[
                            RoomSelectionIn(
                                room_type_id=room.id, units=1, guests_allocated=1
                            )
                        ],
                    ),
                )
                self.created_booking_ids.append(b_ok.id)

        async with AsyncSessionLocal() as db:
            persisted = (
                await db.execute(select(Booking).where(Booking.id == b_ok.id))
            ).scalar_one_or_none()
            self.assertIsNotNone(persisted)
            self.assertEqual(persisted.status, "confirmed")

    async def test_transient_retry_and_permanent_failure_on_booking_outbox(self) -> None:
        stay, room = await self._get_stay_and_room()
        ci = date.today() + timedelta(days=560)
        co = ci + timedelta(days=2)
        async with AsyncSessionLocal() as db:
            b = await create_booking_transactional(
                db,
                BookingCreate(
                    stay_id=stay.id,
                    guest_name="Retry Guest",
                    guest_email="retry@example.com",
                    check_in=ci,
                    check_out=co,
                    guests=1,
                    room_selections=[
                        RoomSelectionIn(room_type_id=room.id, units=1, guests_allocated=1)
                    ],
                ),
            )
            self.created_booking_ids.append(b.id)
            outbox = (
                await db.execute(
                    select(EmailOutbox).where(EmailOutbox.booking_id == b.id)
                )
            ).scalar_one()

        with patch(
            "app.services.email_service._send_smtp_email",
            new=AsyncMock(
                side_effect=EmailDeliveryError(
                    "Temporary failure", status_code=502, error_code="smtp_4xx", is_transient=True
                )
            ),
        ):
            r_retry = await dispatch_outbox_event(outbox.id)
            self.assertEqual(r_retry["status"], "pending")
            self.assertEqual(r_retry["attempt_count"], 1)

        # Force due now & simulate permanent 5xx failure
        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(select(EmailOutbox).where(EmailOutbox.id == outbox.id))
            ).scalar_one()
            row.next_attempt_at = row.created_at
            await db.commit()

        with patch(
            "app.services.email_service._send_smtp_email",
            new=AsyncMock(
                side_effect=EmailDeliveryError(
                    "Rejected", status_code=502, error_code="smtp_5xx", is_transient=False
                )
            ),
        ):
            r_fail = await dispatch_outbox_event(outbox.id)
            self.assertEqual(r_fail["status"], "failed")
            self.assertEqual(r_fail["error_code"], "smtp_5xx")
