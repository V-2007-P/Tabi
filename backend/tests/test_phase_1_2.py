"""Regression tests for Phase 1.2: Group capacity, Budget intelligence, Date reliability, and Optional Email."""

import unittest
import uuid
from unittest.mock import AsyncMock, patch

import httpx
from sqlalchemy import text

from app.agent.nodes import _parse_filters_deterministic, discover_node, plan_node
from app.db.session import AsyncSessionLocal, engine


class Phase12RegressionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        await engine.dispose()

    def test_1_day_first_natural_date_and_cross_year_and_past_rejection(self) -> None:
        # "20 December to 23 December" must resolve to 2026-12-20..2026-12-23 (NOT 2023)
        p1 = _parse_filters_deterministic("20 December to 23 December")
        self.assertEqual(p1["check_in"], "2026-12-20")
        self.assertEqual(p1["check_out"], "2026-12-23")
        self.assertEqual(p1["duration_days"], 3)
        self.assertIsNone(p1["date_error"])

        # Cross-year range: December 28 to January 3 -> 2026-12-28 to 2027-01-03
        p2 = _parse_filters_deterministic("December 28 to January 3")
        self.assertEqual(p2["check_in"], "2026-12-28")
        self.assertEqual(p2["check_out"], "2027-01-03")
        self.assertEqual(p2["duration_days"], 6)
        self.assertIsNone(p2["date_error"])

        # Past date rejection
        p3 = _parse_filters_deterministic("2023-12-20 to 2023-12-23")
        self.assertIsNone(p3["check_in"])
        self.assertIn("past", (p3["date_error"] or "").lower())

    async def test_2_group_capacity_intelligence(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # 2 guests -> Sunset Cove Sanctuary in Goa (max_guests=4)
            r2 = await discover_node({
                "thread_id": "cap-2",
                "user_input": "Beach trip in Goa for 2 guests",
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            })
            self.assertEqual(len(r2["candidate_stays"]), 1)

            # 5 guests in Goa (only 1 stay with max_guests=4) -> explains capacity limit & offers larger catalog options
            r5 = await discover_node({
                "thread_id": "cap-5",
                "user_input": "Beach trip in Goa for 5 guests",
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            })
            self.assertEqual(r5["candidate_stays"], [])
            self.assertIn("4", r5["assistant_reply"])
            self.assertEqual(r5["trip_intake"]["guests"], 5)

            # 6 guests in Italy (Ravello max 4 + Cortina max 4 = 8 combined) -> offers multi-property split
            r6 = await discover_node({
                "thread_id": "cap-6",
                "user_input": "Trip to Italy for 6 guests",
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            })
            self.assertEqual(r6["candidate_stays"], [])
            self.assertIn("splitting", r6["assistant_reply"].lower())

            # 10 guests in India (Goa 4 + Manali 4 = 8 < 10) -> explains limitation honestly
            r10 = await discover_node({
                "thread_id": "cap-10",
                "user_input": "Trip to India for 10 guests",
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            })
            self.assertEqual(r10["candidate_stays"], [])
            self.assertEqual(r10["trip_intake"]["guests"], 10)
            self.assertIn("10", r10["assistant_reply"])

    async def test_3_budget_ambiguous_and_shortfall_intelligence(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # Bare "50000" without India context asks INR vs USD clarification
            amb = await discover_node({
                "thread_id": "bud-1",
                "user_input": "50000",
                "messages": [],
                "trip_intake": {},
                "last_question_type": "budget",
                "candidate_stays": [],
            })
            self.assertIn("INR or USD", amb["assistant_reply"])

            # Budget lower than accommodation cost ($100 total for 3 nights in Goa)
            short = await discover_node({
                "thread_id": "bud-2",
                "user_input": "Beach trip in Goa from 2026-12-20 to 2026-12-23 for 2 guests with $100 total",
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            })
            self.assertEqual(short["candidate_stays"], [])
            self.assertIn("shorter stay", short["assistant_reply"].lower())

    async def test_4_itinerary_optional_email_and_thread_persistence(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=25.0) as client:
            r1 = await client.post("/api/agent/chat", json={
                "message": "Inspect south-goa-sunset-cove-sanctuary",
                "action": "select_stay",
                "stay_slug": "south-goa-sunset-cove-sanctuary",
                "booking_params": {"check_in": "2026-12-20", "check_out": "2026-12-23", "guests": 2},
            })
            self.assertEqual(r1.status_code, 200)
            tid = r1.json()["thread_id"]
            t_token = r1.json()["thread_token"]
            self.assertTrue(t_token)

            r2 = await client.post("/api/agent/chat", json={
                "thread_id": tid,
                "message": "Plan a 3-day itinerary for this stay",
                "days": 3,
            }, headers={"X-Tabi-Thread-Token": t_token})
            self.assertEqual(r2.status_code, 200)
            d2 = r2.json()
            self.assertEqual(d2["phase"], "plan")
            self.assertNotIn("Share your email address", d2["reply"])
            self.assertEqual(len(d2["itinerary"]["days"]), 3)

            # Reopening drawer hydrates persisted itinerary via GET /api/agent/threads/{tid}
            r3 = await client.get(f"/api/agent/threads/{tid}", headers={"X-Tabi-Thread-Token": t_token})
            self.assertEqual(r3.status_code, 200)
            self.assertEqual(len(r3.json()["itinerary"]["days"]), 3)

        async with AsyncSessionLocal() as session:
            await session.execute(text("DELETE FROM itineraries WHERE thread_id = :tid"), {"tid": tid})
            await session.execute(text("DELETE FROM agent_threads WHERE thread_id = :tid"), {"tid": tid})
            await session.commit()


if __name__ == "__main__":
    unittest.main()
