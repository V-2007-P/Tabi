"""Milestone 2 Step 3 tests: User-scoped Bookings APIs, user_id stamping, and isolation."""

from datetime import date, timedelta
import unittest
import uuid

import httpx
import redis as sync_redis
from sqlalchemy import delete, select

import app.core.rate_limit as auth_rate_limit
from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.db.models import AgentThread, Booking, RoomType, Stay, User
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.schemas.booking import BookingCreate, RoomSelectionIn
from app.services.booking_service import create_booking_transactional


class Milestone2Step3BookingsTests(unittest.IsolatedAsyncioTestCase):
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
        self.created_thread_ids: list[str] = []

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        async with AsyncSessionLocal() as db:
            if self.created_booking_ids:
                await db.execute(
                    delete(Booking).where(Booking.id.in_(self.created_booking_ids))
                )
            if self.created_thread_ids:
                await db.execute(
                    delete(AgentThread).where(
                        AgentThread.thread_id.in_(self.created_thread_ids)
                    )
                )
            if self.created_user_ids:
                await db.execute(
                    delete(User).where(User.id.in_(self.created_user_ids))
                )
            await db.commit()
        await engine.dispose()

    async def _create_user_with_session(
        self,
        email: str,
        *,
        verified: bool = True,
    ) -> tuple[uuid.UUID, str]:
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        async with AsyncSessionLocal() as db:
            async with db.begin():
                db.add(
                    User(
                        id=uid,
                        email=email,
                        full_name="Booking Test User",
                        country="India",
                        preferred_currency="INR",
                        password_hash=hash_password("StrongPass!2026"),
                        email_verified=verified,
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

    def _future_dates(self, offset_days: int, nights: int = 2) -> tuple[str, str]:
        ci = date.today() + timedelta(days=offset_days)
        co = ci + timedelta(days=nights)
        return ci.isoformat(), co.isoformat()

    async def test_unauthenticated_and_unverified_rejected(self) -> None:
        _, unverified_token = await self._create_user_with_session(
            f"unverified-{uuid.uuid4().hex[:8]}@example.com", verified=False
        )
        random_id = str(uuid.uuid4())
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            for method, path in [
                ("GET", "/api/account/bookings"),
                ("GET", f"/api/account/bookings/{random_id}"),
                ("PATCH", f"/api/account/bookings/{random_id}/cancel"),
            ]:
                r_anon = await client.request(method, path)
                self.assertEqual(r_anon.status_code, 401, f"{method} {path}")

                r_unver = await client.request(
                    method,
                    path,
                    cookies={settings.auth_cookie_name: unverified_token},
                )
                self.assertEqual(r_unver.status_code, 403, f"{method} {path}")

    async def test_authenticated_booking_stamps_user_and_hides_secrets(self) -> None:
        user_a, token_a = await self._create_user_with_session(
            f"user-a-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, room = await self._get_stay_and_room()
        ci, co = self._future_dates(320, 2)
        idem_key = f"idem-{uuid.uuid4().hex}"
        rec_secret = "rec-" + uuid.uuid4().hex

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            create_res = await client.post(
                "/api/bookings",
                cookies={settings.auth_cookie_name: token_a},
                headers={"X-Tabi-Recovery-Secret": rec_secret},
                json={
                    "stay_id": stay.id,
                    "guest_name": "User A",
                    "guest_email": "usera@example.com",
                    "check_in": ci,
                    "check_out": co,
                    "guests": 1,
                    "idempotency_key": idem_key,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(create_res.status_code, 201, create_res.text)
            created = create_res.json()
            booking_id = uuid.UUID(created["id"])
            self.created_booking_ids.append(booking_id)
            self.assertTrue(created.get("access_token"))

            async with AsyncSessionLocal() as db:
                row = (
                    await db.execute(select(Booking).where(Booking.id == booking_id))
                ).scalar_one()
                self.assertEqual(row.user_id, user_a)

            list_res = await client.get(
                "/api/account/bookings",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(list_res.status_code, 200)
            list_body = list_res.json()
            self.assertEqual(list_body["total"], 1)
            self.assertEqual(len(list_body["items"]), 1)
            item = list_body["items"][0]
            self.assertEqual(item["id"], str(booking_id))
            self.assertIsNone(item["access_token"])
            self.assertIsNone(item["idempotency_key"])
            self.assertEqual(item["stay"]["slug"], stay.slug)
            self.assertEqual(len(item["rooms"]), 1)
            self.assertNotIn("recovery_secret_hash", item)
            self.assertNotIn("recovery_token_enc", item)

            detail_res = await client.get(
                f"/api/account/bookings/{booking_id}",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(detail_res.status_code, 200)
            detail_body = detail_res.json()
            self.assertEqual(detail_body["id"], str(booking_id))
            self.assertIsNone(detail_body["access_token"])
            self.assertIsNone(detail_body["idempotency_key"])

    async def test_guest_booking_never_auto_attached_by_email_and_cross_user_isolated(
        self,
    ) -> None:
        email_a = f"alice-{uuid.uuid4().hex[:8]}@example.com"
        _, token_a = await self._create_user_with_session(email_a)
        _, token_b = await self._create_user_with_session(
            f"bob-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, room = await self._get_stay_and_room()
        ci1, co1 = self._future_dates(340, 2)
        ci2, co2 = self._future_dates(350, 2)

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Guest books using User A's email
            guest_res = await client.post(
                "/api/bookings",
                json={
                    "stay_id": stay.id,
                    "guest_name": "Guest Alice",
                    "guest_email": email_a,
                    "check_in": ci1,
                    "check_out": co1,
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(guest_res.status_code, 201, guest_res.text)
            guest_data = guest_res.json()
            guest_booking_id = uuid.UUID(guest_data["id"])
            self.created_booking_ids.append(guest_booking_id)
            guest_token = guest_data["access_token"]

            # User A books their own stay
            a_res = await client.post(
                "/api/bookings",
                cookies={settings.auth_cookie_name: token_a},
                json={
                    "stay_id": stay.id,
                    "guest_name": "Alice Auth",
                    "guest_email": email_a,
                    "check_in": ci2,
                    "check_out": co2,
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(a_res.status_code, 201, a_res.text)
            a_booking_id = uuid.UUID(a_res.json()["id"])
            self.created_booking_ids.append(a_booking_id)

            # User A sees only their own booking, never the guest booking with matching email
            a_list = await client.get(
                "/api/account/bookings",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(a_list.status_code, 200)
            self.assertEqual(a_list.json()["total"], 1)
            self.assertEqual(a_list.json()["items"][0]["id"], str(a_booking_id))

            # User A cannot inspect or cancel guest booking via account routes
            self.assertEqual(
                (
                    await client.get(
                        f"/api/account/bookings/{guest_booking_id}",
                        cookies={settings.auth_cookie_name: token_a},
                    )
                ).status_code,
                404,
            )

            # User B sees 0 bookings and gets uniform 404 on User A's booking & unknown IDs
            b_list = await client.get(
                "/api/account/bookings",
                cookies={settings.auth_cookie_name: token_b},
            )
            self.assertEqual(b_list.status_code, 200)
            self.assertEqual(b_list.json()["total"], 0)
            self.assertEqual(b_list.json()["items"], [])

            for path_method, path_url in [
                ("GET", f"/api/account/bookings/{a_booking_id}"),
                ("PATCH", f"/api/account/bookings/{a_booking_id}/cancel"),
                ("GET", f"/api/account/bookings/{uuid.uuid4()}"),
                ("PATCH", f"/api/account/bookings/{uuid.uuid4()}/cancel"),
            ]:
                resp = await client.request(
                    path_method,
                    path_url,
                    cookies={settings.auth_cookie_name: token_b},
                )
                self.assertEqual(resp.status_code, 404, f"{path_method} {path_url}")

            # Legacy GET /api/bookings remains 403, guest token access & cancel still work
            self.assertEqual((await client.get("/api/bookings")).status_code, 403)
            guest_get = await client.get(
                f"/api/bookings/{guest_booking_id}",
                headers={"X-Tabi-Booking-Token": guest_token},
            )
            self.assertEqual(guest_get.status_code, 200)
            guest_cancel = await client.patch(
                f"/api/bookings/{guest_booking_id}/cancel",
                headers={"X-Tabi-Booking-Token": guest_token},
            )
            self.assertEqual(guest_cancel.status_code, 200)
            self.assertEqual(guest_cancel.json()["status"], "cancelled")

    async def test_pagination_and_cancel_preserves_snapshots_and_frees_availability(
        self,
    ) -> None:
        _, token_a = await self._create_user_with_session(
            f"pag-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, room = await self._get_stay_and_room()
        ci1, co1 = self._future_dates(370, 2)
        ci2, co2 = self._future_dates(380, 2)

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            ids: list[str] = []
            for ci, co in [(ci1, co1), (ci2, co2)]:
                res = await client.post(
                    "/api/bookings",
                    cookies={settings.auth_cookie_name: token_a},
                    json={
                        "stay_id": stay.id,
                        "guest_name": "Pag User",
                        "guest_email": "pag@example.com",
                        "check_in": ci,
                        "check_out": co,
                        "guests": 1,
                        "room_selections": [
                            {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                        ],
                    },
                )
                self.assertEqual(res.status_code, 201, res.text)
                bid = res.json()["id"]
                ids.append(bid)
                self.created_booking_ids.append(uuid.UUID(bid))

            page1 = await client.get(
                "/api/account/bookings?limit=1&offset=0",
                cookies={settings.auth_cookie_name: token_a},
            )
            page2 = await client.get(
                "/api/account/bookings?limit=1&offset=1",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(page1.status_code, 200)
            self.assertEqual(page2.status_code, 200)
            self.assertEqual(page1.json()["total"], 2)
            self.assertEqual(len(page1.json()["items"]), 1)
            self.assertEqual(len(page2.json()["items"]), 1)
            self.assertNotEqual(
                page1.json()["items"][0]["id"],
                page2.json()["items"][0]["id"],
            )

            bad_limit = await client.get(
                "/api/account/bookings?limit=51",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(bad_limit.status_code, 422)

            # Cancel booking 1 and verify snapshots preserved + idempotent second cancel
            target_id = ids[0]
            before = (
                await client.get(
                    f"/api/account/bookings/{target_id}",
                    cookies={settings.auth_cookie_name: token_a},
                )
            ).json()
            cancel1 = await client.patch(
                f"/api/account/bookings/{target_id}/cancel",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(cancel1.status_code, 200)
            c1_json = cancel1.json()
            self.assertEqual(c1_json["status"], "cancelled")
            self.assertEqual(c1_json["total_price"], before["total_price"])
            self.assertEqual(
                c1_json["cleaning_fee_snapshot"], before["cleaning_fee_snapshot"]
            )
            self.assertEqual(
                c1_json["service_fee_snapshot"], before["service_fee_snapshot"]
            )
            self.assertEqual(len(c1_json["rooms"]), len(before["rooms"]))

            cancel2 = await client.patch(
                f"/api/account/bookings/{target_id}/cancel",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(cancel2.status_code, 200)
            self.assertEqual(cancel2.json()["status"], "cancelled")

            async with AsyncSessionLocal() as db:
                row = (
                    await db.execute(
                        select(Booking).where(Booking.id == uuid.UUID(target_id))
                    )
                ).scalar_one()
                self.assertIsNone(row.recovery_token_enc)
                self.assertIsNone(row.recovery_secret_hash)
                self.assertIsNone(row.recovery_expires_at)

            # Re-booking the freed dates succeeds
            rebook = await client.post(
                "/api/bookings",
                cookies={settings.auth_cookie_name: token_a},
                json={
                    "stay_id": stay.id,
                    "guest_name": "Pag User",
                    "guest_email": "pag@example.com",
                    "check_in": ci1,
                    "check_out": co1,
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(rebook.status_code, 201, rebook.text)
            self.created_booking_ids.append(uuid.UUID(rebook.json()["id"]))

    async def test_agent_thread_stamps_user_id_and_propagates_to_booking(self) -> None:
        user_a, token_a = await self._create_user_with_session(
            f"thread-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, room = await self._get_stay_and_room()
        ci, co = self._future_dates(410, 2)

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            auth_thread = await client.post(
                "/api/agent/threads",
                cookies={settings.auth_cookie_name: token_a},
                json={},
            )
            self.assertEqual(auth_thread.status_code, 201)
            tid_auth = auth_thread.json()["thread_id"]
            self.created_thread_ids.append(tid_auth)

            guest_thread = await client.post("/api/agent/threads", json={})
            self.assertEqual(guest_thread.status_code, 201)
            tid_guest = guest_thread.json()["thread_id"]
            self.created_thread_ids.append(tid_guest)

        async with AsyncSessionLocal() as db:
            t_auth = (
                await db.execute(
                    select(AgentThread).where(AgentThread.thread_id == tid_auth)
                )
            ).scalar_one()
            t_guest = (
                await db.execute(
                    select(AgentThread).where(AgentThread.thread_id == tid_guest)
                )
            ).scalar_one()
            self.assertEqual(t_auth.user_id, user_a)
            self.assertIsNone(t_guest.user_id)

            booking_out = await create_booking_transactional(
                db,
                BookingCreate(
                    stay_id=stay.id,
                    guest_name="Thread User",
                    guest_email="thread@example.com",
                    check_in=date.fromisoformat(ci),
                    check_out=date.fromisoformat(co),
                    guests=1,
                    room_selections=[
                        RoomSelectionIn(
                            room_type_id=room.id, units=1, guests_allocated=1
                        )
                    ],
                ),
                thread_id=tid_auth,
            )
            self.created_booking_ids.append(booking_out.id)

            b_row = (
                await db.execute(select(Booking).where(Booking.id == booking_out.id))
            ).scalar_one()
            self.assertEqual(b_row.user_id, user_a)
            self.assertEqual(b_row.thread_id, tid_auth)
