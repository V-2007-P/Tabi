import unittest
from datetime import date, timedelta
from unittest.mock import AsyncMock, patch
import uuid

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.agent.checkpointer import close_agent_runtime, init_agent_runtime
from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.db.models import AgentThread, Booking, BookingRoom, Itinerary, User, UserSession
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class Phase7EndToEndIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()
        await init_agent_runtime()
        self.created_user_ids: list[uuid.UUID] = []
        self.created_thread_ids: list[str] = []
        self.created_booking_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        await close_agent_runtime()
        async with AsyncSessionLocal() as db:
            if self.created_user_ids:
                await db.execute(delete(Itinerary).where(Itinerary.user_id.in_(self.created_user_ids)))
                b_ids = list(
                    (
                        await db.execute(
                            select(Booking.id).where(Booking.user_id.in_(self.created_user_ids))
                        )
                    ).scalars().all()
                )
                all_b_ids = list(set(b_ids + self.created_booking_ids))
                if all_b_ids:
                    await db.execute(delete(BookingRoom).where(BookingRoom.booking_id.in_(all_b_ids)))
                    await db.execute(delete(Booking).where(Booking.id.in_(all_b_ids)))
                await db.execute(delete(AgentThread).where(AgentThread.user_id.in_(self.created_user_ids)))
                await db.execute(delete(UserSession).where(UserSession.user_id.in_(self.created_user_ids)))
                await db.execute(delete(User).where(User.id.in_(self.created_user_ids)))
            if self.created_thread_ids:
                await db.execute(delete(AgentThread).where(AgentThread.thread_id.in_(self.created_thread_ids)))
            await db.commit()
        await engine.dispose()

    async def _create_authenticated_user(self) -> tuple[User, str]:
        uid = uuid.uuid4()
        async with AsyncSessionLocal() as db:
            u = User(
                id=uid,
                email=f"p7_{uid.hex[:8]}@example.com",
                password_hash=hash_password("Phase7Pass123!"),
                full_name="Phase7 Traveler",
                country="India",
                preferred_currency="INR",
                email_verified=True,
                account_status="active",
            )
            db.add(u)
            await db.flush()
            _, raw_token = await create_user_session(db, user_id=uid, remember_me=True)
            await db.commit()
        self.created_user_ids.append(uid)
        return u, raw_token

    async def test_1_full_typed_journey_clarify_discover_inspect_book_plan_approve_account(self) -> None:
        user, session_cookie = await self._create_authenticated_user()
        ci = (date.today() + timedelta(days=50)).isoformat()
        co = (date.today() + timedelta(days=53)).isoformat()

        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://testserver",
            cookies={settings.auth_cookie_name: session_cookie},
        ) as client:
            with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
                # 1. Create thread
                t_res = await client.post(
                    "/api/agent/threads",
                    json={"client_request_id": f"p7-req-{uuid.uuid4().hex}"},
                )
                self.assertEqual(t_res.status_code, 201)
                t_data = t_res.json()
                thread_id = t_data["thread_id"]
                thread_token = t_data["thread_token"]
                self.created_thread_ids.append(thread_id)
                headers = {"X-Tabi-Thread-Token": thread_token}

                # 2. Ambiguous budget -> clarification
                r1 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={
                        "thread_id": thread_id,
                        "message": f"Find a beach stay in Goa for 2 guests from {ci} to {co}, my budget is ₹90,000",
                    },
                )
                self.assertEqual(r1.status_code, 200)
                d1 = r1.json()
                self.assertEqual(d1["last_question_type"], "budget")
                self.assertFalse(d1["show_stay_cards"])

                # 3. Clarify budget -> discover Goa stays
                r2 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={"thread_id": thread_id, "message": "total trip"},
                )
                self.assertEqual(r2.status_code, 200)
                d2 = r2.json()
                self.assertTrue(d2["show_stay_cards"])
                self.assertTrue(any(s["slug"] == "agonda-palolem-palm-cove-villa" for s in d2["candidate_stays"]))

                # 4. Inspect property -> authoritative pricing preview (unconfirmed)
                r3 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={
                        "thread_id": thread_id,
                        "message": "Inspect Agonda Palm Cove Beach Villa",
                        "action": "select_stay",
                        "stay_slug": "agonda-palolem-palm-cove-villa",
                        "booking_params": {"check_in": ci, "check_out": co, "guests": 2},
                    },
                )
                self.assertEqual(r3.status_code, 200)
                d3 = r3.json()
                self.assertEqual(d3["phase"], "inspect")
                self.assertFalse(d3["booking_draft"]["confirmed"])
                self.assertEqual(d3["booking_draft"]["total_price"], 758)
                self.assertEqual(d3["booking_draft"]["total_price_info"]["display_currency"], "INR")
                idem_key = d3["booking_draft"]["idempotency_key"]

                # 5. Confirm booking explicitly (and verify duplicate idempotent call)
                r4 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={
                        "thread_id": thread_id,
                        "message": "Confirm booking",
                        "action": "confirm_booking",
                        "stay_slug": "agonda-palolem-palm-cove-villa",
                        "booking_params": {
                            "check_in": ci,
                            "check_out": co,
                            "guests": 2,
                            "guest_name": user.full_name,
                            "guest_email": user.email,
                            "idempotency_key": idem_key,
                        },
                    },
                )
                self.assertEqual(r4.status_code, 200)
                d4 = r4.json()
                self.assertTrue(d4["booking_draft"]["confirmed"])
                booking_id = d4["booking_draft"]["booking_id"]
                self.assertIsNotNone(booking_id)
                self.created_booking_ids.append(uuid.UUID(booking_id))
                # Booking confirmation must NOT implicitly create or approve an itinerary
                self.assertIsNone(d4.get("itinerary"))

                # 6. Generate itinerary (draft only, not saved to DB yet)
                r5 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={"thread_id": thread_id, "message": "Plan a day-by-day itinerary"},
                )
                self.assertEqual(r5.status_code, 200)
                d5 = r5.json()
                self.assertEqual(d5["phase"], "plan")
                self.assertEqual(d5["itinerary"]["status"], "draft")
                self.assertIsNone(d5["itinerary"].get("saved_itinerary_id"))

                # 7. Modify itinerary (modified draft, still not saved to DB)
                r6 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={
                        "thread_id": thread_id,
                        "message": "Change Day 1 afternoon to sunset kayaking at Palolem",
                    },
                )
                self.assertEqual(r6.status_code, 200)
                d6 = r6.json()
                self.assertEqual(d6["itinerary"]["status"], "modified")
                self.assertIn("kayaking", d6["itinerary"]["days"][0]["afternoon"].lower())
                self.assertIsNone(d6["itinerary"].get("saved_itinerary_id"))

                # 8. Explicit approval -> persists itinerary linked to booking & user
                r7 = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={
                        "thread_id": thread_id,
                        "message": "Approve and save itinerary",
                        "action": "approve_itinerary",
                    },
                )
                self.assertEqual(r7.status_code, 200)
                d7 = r7.json()
                self.assertEqual(d7["itinerary"]["status"], "approved")
                saved_itin_id = d7["itinerary"]["saved_itinerary_id"]
                self.assertIsNotNone(saved_itin_id)

                # 9. Verify account bookings and itineraries reflect both records
                acc_b = await client.get("/api/account/bookings")
                self.assertEqual(acc_b.status_code, 200)
                b_items = acc_b.json()["items"]
                self.assertTrue(any(str(b["id"]) == booking_id for b in b_items))

                acc_i = await client.get("/api/account/itineraries")
                self.assertEqual(acc_i.status_code, 200)
                i_items = acc_i.json()["items"]
                matched_i = next((it for it in i_items if str(it["id"]) == saved_itin_id), None)
                self.assertIsNotNone(matched_i)
                self.assertEqual(str(matched_i["booking_id"]), booking_id)

    async def test_2_voice_turn_property_clarification_and_new_trip_isolation(self) -> None:
        _, session_cookie = await self._create_authenticated_user()
        ci = (date.today() + timedelta(days=60)).isoformat()
        co = (date.today() + timedelta(days=63)).isoformat()

        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://testserver",
            cookies={settings.auth_cookie_name: session_cookie},
        ) as client:
            with (
                patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)),
                patch(
                    "app.api.routes.voice.transcribe_audio_bytes",
                    new=AsyncMock(
                        return_value={
                            "transcript": f"Show me Stock Valley Mudbrik for 2 guests from {ci} to {co} with ₹100,000 total trip budget",
                            "mode": "gemini-3.5-transcribe",
                            "duration_ms": 120,
                        }
                    ),
                ),
            ):
                v_res = await client.post(
                    "/api/voice/turn",
                    files={"file": ("voice.webm", b"fake-audio-bytes", "audio/webm")},
                )
                self.assertEqual(v_res.status_code, 200)
                vd = v_res.json()
                thread_id = vd["thread_id"]
                thread_token = vd["thread_token"]
                self.created_thread_ids.append(thread_id)
                self.assertEqual(vd["last_question_type"], "property_clarify")
                self.assertEqual(vd["trip_context"]["guests"], 2)
                self.assertEqual(vd["trip_context"]["total_budget"], 100000)

                headers = {"X-Tabi-Thread-Token": thread_token}
                # Confirm property via typed chat on same thread -> context preserved
                c_res = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={"thread_id": thread_id, "message": "yes"},
                )
                self.assertEqual(c_res.status_code, 200)
                cd = c_res.json()
                self.assertEqual(cd["selected_stay"]["slug"], "leh-stok-mudbrick-sanctuary")
                self.assertEqual(cd["trip_context"]["total_budget"], 100000)

                # New trip resets trip-specific state including pending_property_candidates
                n_res = await client.post(
                    "/api/agent/chat",
                    headers=headers,
                    json={"thread_id": thread_id, "message": "start a new trip"},
                )
                self.assertEqual(n_res.status_code, 200)
                nd = n_res.json()
                self.assertIsNone(nd["selected_stay"])
                self.assertIsNone(nd["booking_draft"])
                self.assertIsNone(nd["itinerary"])
                self.assertEqual(nd["candidate_stays"], [])
                self.assertIsNone(nd["trip_context"].get("total_budget"))


if __name__ == "__main__":
    unittest.main()
