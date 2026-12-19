"""Automated tests for Phase 1 conversational trip intake and strict location filtering."""

import unittest
import uuid
from unittest.mock import AsyncMock, patch

import httpx
from sqlalchemy import text

from app.agent.nodes import (
    _merge_trip_intake,
    _parse_filters_deterministic,
    discover_node,
    inspect_node,
)
from app.db.session import AsyncSessionLocal, engine


class TripIntakeUnitAndIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        await engine.dispose()
    async def test_1_beach_trip_in_india_strict_filtering(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            res = await discover_node(
                {
                    "thread_id": "test-intake-1",
                    "user_input": "I want a beach trip in India.",
                    "messages": [],
                    "trip_intake": {},
                    "candidate_stays": [],
                }
            )
        intake = res["trip_intake"]
        self.assertEqual(intake.get("country"), "India")
        self.assertEqual(intake.get("category"), "Beach")
        stays = res["candidate_stays"]
        self.assertEqual(len(stays), 1)
        self.assertIn("India", stays[0]["location"])
        for stay in stays:
            self.assertNotIn("Bali", stay["location"])
            self.assertNotIn("Thailand", stay["location"])
            self.assertNotIn("Italy", stay["location"])

    def test_2_goa_natural_dates_and_guests_extraction(self) -> None:
        parsed = _parse_filters_deterministic(
            "I want to visit Goa from December 20 to December 23 with 2 guests."
        )
        self.assertEqual(parsed["destination"], "Goa")
        self.assertEqual(parsed["country"], "India")
        self.assertEqual(parsed["guests"], 2)
        self.assertEqual(parsed["duration_days"], 3)
        self.assertTrue(parsed["check_in"].endswith("-12-20"))
        self.assertTrue(parsed["check_out"].endswith("-12-23"))
        self.assertIsNone(parsed["date_error"])

    async def test_3_multi_turn_requirements_preserved(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await discover_node(
                {
                    "thread_id": "test-intake-3",
                    "user_input": "I want a beach trip in India.",
                    "messages": [],
                    "trip_intake": {},
                    "candidate_stays": [],
                }
            )
            t2 = await discover_node(
                {
                    "thread_id": "test-intake-3",
                    "user_input": "From 2026-12-20 to 2026-12-23",
                    "messages": t1["messages"],
                    "trip_intake": t1["trip_intake"],
                    "candidate_stays": t1["candidate_stays"],
                }
            )
            t3 = await discover_node(
                {
                    "thread_id": "test-intake-3",
                    "user_input": "For 2 guests",
                    "messages": t2["messages"],
                    "trip_intake": t2["trip_intake"],
                    "candidate_stays": t2["candidate_stays"],
                }
            )
        intake = t3["trip_intake"]
        self.assertEqual(intake.get("country"), "India")
        self.assertEqual(intake.get("category"), "Beach")
        self.assertEqual(intake.get("check_in"), "2026-12-20")
        self.assertEqual(intake.get("check_out"), "2026-12-23")
        self.assertEqual(intake.get("guests"), 2)

    def test_4_user_changes_destination_and_dates(self) -> None:
        initial = _merge_trip_intake(
            {},
            _parse_filters_deterministic(
                "Beach trip in Goa from 2026-12-20 to 2026-12-23 with 2 guests"
            ),
        )
        updated = _merge_trip_intake(
            initial,
            _parse_filters_deterministic(
                "Actually, let's visit Bali from 2027-01-10 to 2027-01-14"
            ),
        )
        self.assertEqual(updated["destination"], "Bali")
        self.assertEqual(updated["country"], "Indonesia")
        self.assertEqual(updated["check_in"], "2027-01-10")
        self.assertEqual(updated["check_out"], "2027-01-14")
        self.assertEqual(updated["guests"], 2)

    def test_5_total_budget_vs_nightly_budget(self) -> None:
        total_only = _parse_filters_deterministic(
            "I want an alpine trip with a total budget of $1500 for 5 days"
        )
        self.assertEqual(total_only["total_budget"], 1500)
        self.assertIsNone(total_only["max_price_per_night"])

        nightly_only = _parse_filters_deterministic(
            "Find a beachfront villa under $250/night"
        )
        self.assertEqual(nightly_only["max_price_per_night"], 250)
        self.assertIsNone(nightly_only["total_budget"])

    async def test_6_guests_exceeding_capacity_explains_limitation(self) -> None:
        res = await inspect_node(
            {
                "thread_id": "test-intake-6",
                "user_input": "Inspect south-goa-sunset-cove-sanctuary for 12 guests",
                "action": "select_stay",
                "action_payload": {
                    "stay_slug": "south-goa-sunset-cove-sanctuary",
                    "booking_params": {
                        "check_in": "2026-12-20",
                        "check_out": "2026-12-23",
                        "guests": 12,
                    },
                },
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            }
        )
        self.assertEqual(res["phase"], "inspect")
        self.assertFalse(res["booking_draft"]["available"])
        self.assertEqual(res["booking_draft"]["guests"], 12)
        self.assertIn("accommodates up to", res["assistant_reply"])

    async def test_7_zero_matching_properties_returns_empty_no_padding(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            res = await discover_node(
                {
                    "thread_id": "test-intake-7",
                    "user_input": "I want a beach trip in Spain",
                    "messages": [],
                    "trip_intake": {},
                    "candidate_stays": [],
                }
            )
        self.assertEqual(res["candidate_stays"], [])
        self.assertIn("Spain", res["assistant_reply"])

    async def test_8_existing_compare_inspect_plan_flows_work(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=25.0) as client:
            r1 = await client.post(
                "/api/agent/chat",
                json={"message": "Find an alpine cabin under $350 for 2 guests"},
            )
            self.assertEqual(r1.status_code, 200)
            d1 = r1.json()
            tid = d1["thread_id"]
            t_token = d1["thread_token"]
            hdrs = {"X-Tabi-Thread-Token": t_token}
            self.assertEqual(d1["phase"], "discover")
            self.assertGreaterEqual(len(d1["candidate_stays"]), 2)

            r2 = await client.post(
                "/api/agent/chat",
                json={"thread_id": tid, "message": "Compare the first two stays"},
                headers=hdrs,
            )
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r2.json()["phase"], "discover")

            slug = d1["candidate_stays"][0]["slug"]
            r3 = await client.post(
                "/api/agent/chat",
                json={
                    "thread_id": tid,
                    "message": f"Inspect {slug}",
                    "action": "select_stay",
                    "stay_slug": slug,
                    "booking_params": {
                        "check_in": "2026-12-20",
                        "check_out": "2026-12-23",
                        "guests": 2,
                    },
                },
                headers=hdrs,
            )
            self.assertEqual(r3.status_code, 200)
            self.assertEqual(r3.json()["phase"], "inspect")

            r4 = await client.post(
                "/api/agent/chat",
                json={"thread_id": tid, "message": "Plan a 3-day itinerary for this stay"},
                headers=hdrs,
            )
            self.assertEqual(r4.status_code, 200)
            self.assertEqual(r4.json()["phase"], "plan")
            self.assertEqual(len(r4.json()["itinerary"]["days"]), 3)

        async with AsyncSessionLocal() as session:
            await session.execute(
                text("DELETE FROM itineraries WHERE thread_id = :tid"), {"tid": tid}
            )
            await session.execute(
                text("DELETE FROM agent_threads WHERE thread_id = :tid"), {"tid": tid}
            )
            await session.commit()


if __name__ == "__main__":
    unittest.main()
