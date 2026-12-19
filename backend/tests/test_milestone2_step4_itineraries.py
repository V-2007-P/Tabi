"""Milestone 2 Step 4 tests: User-scoped Itineraries APIs, AI ownership stamping, and isolation."""

from datetime import date, timedelta
import unittest
import uuid
from unittest.mock import AsyncMock, patch

import httpx
import redis as sync_redis
from sqlalchemy import delete, select

import app.core.rate_limit as auth_rate_limit
from app.agent.nodes import plan_node
from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.db.models import AgentThread, Booking, Itinerary, RoomType, Stay, User
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class Milestone2Step4ItinerariesTests(unittest.IsolatedAsyncioTestCase):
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
        self.created_itinerary_ids: list[uuid.UUID] = []
        self.created_booking_ids: list[uuid.UUID] = []
        self.created_thread_ids: list[str] = []

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        async with AsyncSessionLocal() as db:
            if self.created_itinerary_ids:
                await db.execute(
                    delete(Itinerary).where(
                        Itinerary.id.in_(self.created_itinerary_ids)
                    )
                )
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
                        full_name="Itinerary Test User",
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

    def _sample_days(self, count: int = 2) -> list[dict]:
        return [
            {
                "day": i,
                "title": f"Day {i} Highlights",
                "morning": "Morning coffee walk",
                "afternoon": "Local sanctuary tour",
                "evening": "Sunset dinner",
            }
            for i in range(1, count + 1)
        ]

    async def test_unauthenticated_and_unverified_rejected(self) -> None:
        _, unverified_token = await self._create_user_with_session(
            f"unver-it-{uuid.uuid4().hex[:8]}@example.com", verified=False
        )
        stay, _ = await self._get_stay_and_room()
        random_id = str(uuid.uuid4())
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            for method, path, body in [
                ("GET", "/api/account/itineraries", None),
                ("GET", f"/api/account/itineraries/{random_id}", None),
                (
                    "POST",
                    "/api/account/itineraries",
                    {"stay_id": stay.id, "days": self._sample_days(1)},
                ),
                ("PATCH", f"/api/account/itineraries/{random_id}", {"title": "New"}),
                ("DELETE", f"/api/account/itineraries/{random_id}", None),
            ]:
                r_anon = await client.request(method, path, json=body)
                self.assertEqual(r_anon.status_code, 401, f"{method} {path}")

                r_unver = await client.request(
                    method,
                    path,
                    json=body,
                    cookies={settings.auth_cookie_name: unverified_token},
                )
                self.assertEqual(r_unver.status_code, 403, f"{method} {path}")

    async def test_crud_pagination_and_cross_user_isolation(self) -> None:
        user_a, token_a = await self._create_user_with_session(
            f"it-a-{uuid.uuid4().hex[:8]}@example.com"
        )
        _, token_b = await self._create_user_with_session(
            f"it-b-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, _ = await self._get_stay_and_room()

        # Seed a guest itinerary (user_id=NULL) to confirm it is excluded
        guest_it_id = uuid.uuid4()
        self.created_itinerary_ids.append(guest_it_id)
        async with AsyncSessionLocal() as db:
            db.add(
                Itinerary(
                    id=guest_it_id,
                    stay_id=stay.id,
                    user_id=None,
                    days=self._sample_days(1),
                    estimated_budget=250,
                    email_sent=False,
                )
            )
            await db.commit()

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            create1 = await client.post(
                "/api/account/itineraries",
                cookies={settings.auth_cookie_name: token_a},
                json={
                    "stay_id": stay.id,
                    "title": "Monsoon Sanctuary Plan",
                    "check_in": "2028-08-10",
                    "check_out": "2028-08-13",
                    "travellers": 2,
                    "summary": "Slow coastal mornings",
                    "days": self._sample_days(2),
                    "estimated_budget": 950,
                },
            )
            self.assertEqual(create1.status_code, 201, create1.text)
            it1 = create1.json()
            it1_id = uuid.UUID(it1["id"])
            self.created_itinerary_ids.append(it1_id)
            self.assertEqual(it1["title"], "Monsoon Sanctuary Plan")
            self.assertEqual(it1["stay"]["slug"], stay.slug)

            create2 = await client.post(
                "/api/account/itineraries",
                cookies={settings.auth_cookie_name: token_a},
                json={
                    "stay_id": stay.id,
                    "title": "Winter Retreat",
                    "days": self._sample_days(1),
                    "estimated_budget": 400,
                },
            )
            self.assertEqual(create2.status_code, 201, create2.text)
            it2_id = uuid.UUID(create2.json()["id"])
            self.created_itinerary_ids.append(it2_id)

            async with AsyncSessionLocal() as db:
                row = (
                    await db.execute(select(Itinerary).where(Itinerary.id == it1_id))
                ).scalar_one()
                self.assertEqual(row.user_id, user_a)

            # Pagination & guest exclusion
            page1 = await client.get(
                "/api/account/itineraries?limit=1&offset=0",
                cookies={settings.auth_cookie_name: token_a},
            )
            page2 = await client.get(
                "/api/account/itineraries?limit=1&offset=1",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(page1.status_code, 200)
            self.assertEqual(page1.json()["total"], 2)
            self.assertEqual(len(page1.json()["items"]), 1)
            self.assertEqual(len(page2.json()["items"]), 1)
            self.assertNotEqual(
                page1.json()["items"][0]["id"], page2.json()["items"][0]["id"]
            )

            # Guest itinerary returns 404 for User A
            self.assertEqual(
                (
                    await client.get(
                        f"/api/account/itineraries/{guest_it_id}",
                        cookies={settings.auth_cookie_name: token_a},
                    )
                ).status_code,
                404,
            )

            # User A updates itinerary
            patch_res = await client.patch(
                f"/api/account/itineraries/{it1_id}",
                cookies={settings.auth_cookie_name: token_a},
                json={
                    "title": "Updated Monsoon Plan",
                    "travellers": 4,
                    "summary": "Updated coastal summary",
                },
            )
            self.assertEqual(patch_res.status_code, 200, patch_res.text)
            self.assertEqual(patch_res.json()["title"], "Updated Monsoon Plan")
            self.assertEqual(patch_res.json()["travellers"], 4)

            # User B sees 0 itineraries and gets uniform 404 on User A's itinerary
            b_list = await client.get(
                "/api/account/itineraries",
                cookies={settings.auth_cookie_name: token_b},
            )
            self.assertEqual(b_list.status_code, 200)
            self.assertEqual(b_list.json()["total"], 0)
            self.assertEqual(b_list.json()["items"], [])

            for method, url, body in [
                ("GET", f"/api/account/itineraries/{it1_id}", None),
                ("PATCH", f"/api/account/itineraries/{it1_id}", {"title": "Hijacked"}),
                ("DELETE", f"/api/account/itineraries/{it1_id}", None),
            ]:
                resp = await client.request(
                    method,
                    url,
                    json=body,
                    cookies={settings.auth_cookie_name: token_b},
                )
                self.assertEqual(resp.status_code, 404, f"{method} {url}")

            # User A deletes itinerary
            del_res = await client.delete(
                f"/api/account/itineraries/{it1_id}",
                cookies={settings.auth_cookie_name: token_a},
            )
            self.assertEqual(del_res.status_code, 200)
            self.assertTrue(del_res.json()["deleted"])
            self.assertEqual(
                (
                    await client.get(
                        f"/api/account/itineraries/{it1_id}",
                        cookies={settings.auth_cookie_name: token_a},
                    )
                ).status_code,
                404,
            )

    async def test_validation_and_cross_user_attachment_blocked(self) -> None:
        _, token_a = await self._create_user_with_session(
            f"val-a-{uuid.uuid4().hex[:8]}@example.com"
        )
        _, token_b = await self._create_user_with_session(
            f"val-b-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, room = await self._get_stay_and_room()
        ci = (date.today() + timedelta(days=450)).isoformat()
        co = (date.today() + timedelta(days=452)).isoformat()

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # User A creates a booking and a thread
            b_res = await client.post(
                "/api/bookings",
                cookies={settings.auth_cookie_name: token_a},
                json={
                    "stay_id": stay.id,
                    "guest_name": "Alice",
                    "guest_email": "alice@example.com",
                    "check_in": ci,
                    "check_out": co,
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": room.id, "units": 1, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(b_res.status_code, 201)
            a_booking_id = b_res.json()["id"]
            self.created_booking_ids.append(uuid.UUID(a_booking_id))

            t_res = await client.post(
                "/api/agent/threads",
                cookies={settings.auth_cookie_name: token_a},
                json={},
            )
            self.assertEqual(t_res.status_code, 201)
            a_thread_id = t_res.json()["thread_id"]
            self.created_thread_ids.append(a_thread_id)

            # User B cannot attach User A's booking_id or thread_id
            bad_booking = await client.post(
                "/api/account/itineraries",
                cookies={settings.auth_cookie_name: token_b},
                json={
                    "stay_id": stay.id,
                    "booking_id": a_booking_id,
                    "days": self._sample_days(1),
                },
            )
            self.assertEqual(bad_booking.status_code, 404)

            bad_thread = await client.post(
                "/api/account/itineraries",
                cookies={settings.auth_cookie_name: token_b},
                json={
                    "stay_id": stay.id,
                    "thread_id": a_thread_id,
                    "days": self._sample_days(1),
                },
            )
            self.assertEqual(bad_thread.status_code, 404)

            # Reject oversized days, empty days, invalid dates, and extra ownership fields
            for invalid_payload in [
                {"stay_id": stay.id, "days": []},
                {"stay_id": stay.id, "days": self._sample_days(31)},
                {
                    "stay_id": stay.id,
                    "days": self._sample_days(1),
                    "check_in": "2028-09-10",
                    "check_out": "2028-09-10",
                },
                {
                    "stay_id": stay.id,
                    "days": self._sample_days(1),
                    "travellers": 25,
                },
                {
                    "stay_id": stay.id,
                    "days": self._sample_days(1),
                    "user_id": str(uuid.uuid4()),
                },
            ]:
                resp = await client.post(
                    "/api/account/itineraries",
                    cookies={settings.auth_cookie_name: token_a},
                    json=invalid_payload,
                )
                self.assertEqual(resp.status_code, 422, invalid_payload)

    async def test_ai_plan_node_stamps_user_id_and_keeps_guest_null(self) -> None:
        user_a, token_a = await self._create_user_with_session(
            f"ai-it-{uuid.uuid4().hex[:8]}@example.com"
        )
        stay, _ = await self._get_stay_and_room()

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            auth_thread = (
                await client.post(
                    "/api/agent/threads",
                    cookies={settings.auth_cookie_name: token_a},
                    json={},
                )
            ).json()["thread_id"]
            guest_thread = (
                await client.post("/api/agent/threads", json={})
            ).json()["thread_id"]
            self.created_thread_ids.extend([auth_thread, guest_thread])

        selected_dict = {
            "id": stay.id,
            "slug": stay.slug,
            "title": stay.title,
            "location": stay.location,
            "category": stay.category,
            "price_per_night": stay.price_per_night,
            "amenities": stay.amenities or ["Garden"],
            "suggested_activities": stay.suggested_activities or [],
            "check_in_out": stay.check_in_out or {"checkIn": "2:00 PM"},
        }

        with patch("app.agent.nodes.invoke_with_backoff", new=AsyncMock(return_value=None)):
            auth_draft = await plan_node(
                {
                    "thread_id": auth_thread,
                    "user_input": "Plan a 2 day trip",
                    "selected_stay": selected_dict,
                    "booking_draft": {
                        "check_in": "2028-10-01",
                        "check_out": "2028-10-03",
                        "guests": 2,
                    },
                }
            )
            await plan_node(
                {
                    **auth_draft,
                    "thread_id": auth_thread,
                    "user_input": "Approve",
                    "action": "approve_itinerary",
                    "booking_draft": {
                        "check_in": "2028-10-01",
                        "check_out": "2028-10-03",
                        "guests": 2,
                    },
                }
            )
            guest_draft = await plan_node(
                {
                    "thread_id": guest_thread,
                    "user_input": "Plan a 2 day trip",
                    "selected_stay": selected_dict,
                    "booking_draft": {"guests": 2},
                }
            )
            await plan_node(
                {
                    **guest_draft,
                    "thread_id": guest_thread,
                    "user_input": "Approve",
                    "action": "approve_itinerary",
                    "booking_draft": {"guests": 2},
                }
            )

        async with AsyncSessionLocal() as db:
            auth_it = (
                await db.execute(
                    select(Itinerary).where(Itinerary.thread_id == auth_thread)
                )
            ).scalar_one()
            guest_it = (
                await db.execute(
                    select(Itinerary).where(Itinerary.thread_id == guest_thread)
                )
            ).scalar_one()
            self.created_itinerary_ids.extend([auth_it.id, guest_it.id])
            self.assertEqual(auth_it.user_id, user_a)
            self.assertIsNone(guest_it.user_id)
            self.assertEqual(auth_it.check_in, date(2028, 10, 1))
            self.assertEqual(auth_it.check_out, date(2028, 10, 3))
            self.assertEqual(auth_it.travellers, 2)
