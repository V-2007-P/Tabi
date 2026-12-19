"""Comprehensive regression tests for Phase 1.1 conversational assistant."""

import sys
import types
import unittest
from unittest.mock import AsyncMock, patch

from app.agent.nodes import (
    _call_gemini_text,
    _extract_json_object,
    _merge_trip_intake,
    _parse_budget,
    _parse_filters_deterministic,
    _parse_guests,
    discover_node,
    inspect_node,
    route_entry,
)
from app.core.config import settings
from app.db.session import engine


class _HttpError(Exception):
    def __init__(self, message: str, status_code: int, retry_after: str | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.response = types.SimpleNamespace(
            status_code=status_code,
            headers={"Retry-After": retry_after} if retry_after else {},
        )


class ConversationalAssistantTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        await engine.dispose()

    def test_guest_extraction_variants(self) -> None:
        self.assertEqual(_parse_guests("Two adults"), 2)
        self.assertEqual(_parse_guests("two guests"), 2)
        self.assertEqual(_parse_guests("4 guests"), 4)
        self.assertEqual(_parse_guests("four guests"), 4)
        self.assertEqual(_parse_guests("a couple"), 2)
        self.assertEqual(_parse_guests("two", last_question_type="guests"), 2)

    def test_budget_extraction_variants(self) -> None:
        b1 = _parse_budget("₹50,000", context_country="India")
        self.assertEqual(b1["total_budget"], 50000)
        self.assertEqual(b1["currency"], "INR")

        b2 = _parse_budget("1 lakh", context_country="India")
        self.assertEqual(b2["total_budget"], 100000)
        self.assertEqual(b2["currency"], "INR")

        b3 = _parse_budget("INR 50000", context_country="India")
        self.assertEqual(b3["total_budget"], 50000)
        self.assertEqual(b3["currency"], "INR")

        b4 = _parse_budget("$165 per night")
        self.assertEqual(b4["max_price_per_night"], 165)
        self.assertEqual(b4["currency"], "USD")

        b5 = _parse_budget("$1,000 total")
        self.assertEqual(b5["total_budget"], 1000)
        self.assertEqual(b5["currency"], "USD")

        b6 = _parse_budget("50k INR")
        self.assertEqual(b6["total_budget"], 50000)
        self.assertEqual(b6["currency"], "INR")

        b7 = _parse_budget("165", last_question_type="budget")
        self.assertEqual(b7["budget_ambiguous_amount"], 165)

    def test_state_persistence_and_country_change(self) -> None:
        s1 = _merge_trip_intake({}, _parse_filters_deterministic("I want a beach trip in India"))
        s2 = _merge_trip_intake(s1, _parse_filters_deterministic("Goa"))
        s3 = _merge_trip_intake(s2, _parse_filters_deterministic("December 20 to December 23"))
        s4 = _merge_trip_intake(s3, _parse_filters_deterministic("Two adults", last_question_type="guests"))
        s5 = _merge_trip_intake(s4, _parse_filters_deterministic("₹50,000 total", context_country="India"))
        self.assertEqual(s5["country"], "India")
        self.assertEqual(s5["destination"], "Goa")
        self.assertEqual(s5["category"], "Beach")
        self.assertEqual(s5["guests"], 2)
        self.assertEqual(s5["total_budget"], 50000)
        self.assertEqual(s5["currency"], "INR")

        # Country change clears incompatible destination
        s6 = _merge_trip_intake(s5, _parse_filters_deterministic("Actually let's do Spain"))
        self.assertEqual(s6["country"], "Spain")
        self.assertIsNone(s6["destination"])

    async def test_contextual_yes_no_and_no_repeated_cards(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # Turn 1: initial discovery shows card
            t1 = await discover_node({
                "thread_id": "ctx-1",
                "user_input": "I want a beach trip in India.",
                "messages": [],
                "trip_intake": {},
                "candidate_stays": [],
            })
            self.assertTrue(t1["show_stay_cards"])
            self.assertEqual(t1["last_question_type"], "dates")

            # Turn 2: ordinary intake answer ("Two adults.") does NOT repeat stay card and stays short
            t2 = await discover_node({
                "thread_id": "ctx-1",
                "user_input": "Two adults.",
                "messages": t1["messages"],
                "trip_intake": t1["trip_intake"],
                "last_question_type": "guests",
                "candidate_stays": t1["candidate_stays"],
            })
            self.assertFalse(t2["show_stay_cards"])
            self.assertLess(len(t2["assistant_reply"]), 160)
            self.assertEqual(t2["trip_intake"]["guests"], 2)

            # Turn 3: "no" after budget question records budget_flexible
            t3 = await discover_node({
                "thread_id": "ctx-1",
                "user_input": "No",
                "messages": t2["messages"],
                "trip_intake": t2["trip_intake"],
                "last_question_type": "budget",
                "candidate_stays": t2["candidate_stays"],
            })
            self.assertTrue(t3["trip_intake"].get("budget_flexible"))
            self.assertFalse(t3["show_stay_cards"])

        # "yes" after compare routes to discover
        self.assertEqual(
            route_entry({
                "user_input": "yes",
                "last_question_type": "compare",
                "candidate_stays": [{"id": "1", "title": "A", "slug": "a"}],
            }),
            "discover",
        )

        # "no" after booking_confirm cancels without creating booking
        no_book = await inspect_node({
            "thread_id": "ctx-2",
            "user_input": "no",
            "last_question_type": "booking_confirm",
            "action_payload": {"stay_slug": "south-goa-sunset-cove-sanctuary"},
            "messages": [],
        })
        self.assertIn("haven't created a booking", no_book["assistant_reply"])

        # Casual "yes" never confirms a booking
        casual_yes = await inspect_node({
            "thread_id": "ctx-3",
            "user_input": "yes",
            "action_payload": {"stay_slug": "south-goa-sunset-cove-sanctuary"},
            "booking_draft": {"check_in": "2026-12-20", "check_out": "2026-12-23", "guests": 2},
            "messages": [],
        })
        self.assertFalse(casual_yes["booking_draft"]["confirmed"])

    def test_malformed_json_extraction_safe_fallback(self) -> None:
        self.assertIsNone(_extract_json_object("not valid json at all"))
        self.assertEqual(
            _extract_json_object("```json\n{\"guests\": 2}\n```"),
            {"guests": 2},
        )

    async def test_gemini_error_paths_and_safe_fallback(self) -> None:
        orig_key = settings.gemini_api_key
        settings.gemini_api_key = "test-key"
        try:
            for err in (
                _HttpError("404 model not found", 404),
                _HttpError("401 invalid api key", 401),
                _HttpError("429 rate limit", 429, retry_after="0.01"),
                _HttpError("503 unavailable", 503, retry_after="0.01"),
                TimeoutError("request timeout"),
            ):
                gen = AsyncMock(side_effect=err)
                fake_client = types.SimpleNamespace(
                    aio=types.SimpleNamespace(models=types.SimpleNamespace(generate_content=gen))
                )
                fake_genai = types.SimpleNamespace(
                    Client=lambda api_key: fake_client,
                    types=types.SimpleNamespace(GenerateContentConfig=lambda **kw: kw),
                )
                fake_google = types.SimpleNamespace(genai=fake_genai)
                with patch.dict(sys.modules, {"google": fake_google, "google.genai": fake_genai, "google.genai.types": fake_genai.types}), patch(
                    "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=True)
                ):
                    out = await _call_gemini_text("Hello")
                self.assertIsNone(out)
        finally:
            settings.gemini_api_key = orig_key

    async def test_real_gemini_invocation_if_configured(self) -> None:
        key = (settings.gemini_api_key or "").strip()
        if not key or key == "your_gemini_api_key_here":
            self.skipTest("GEMINI_API_KEY not configured")
        out = await _call_gemini_text(
            'Extract {"guests": int} from "Two adults."',
            response_mime_type="application/json",
        )
        self.assertIsNotNone(out)
        parsed = _extract_json_object(out or "")
        self.assertIsInstance(parsed, dict)
        self.assertEqual(parsed.get("guests"), 2)


if __name__ == "__main__":
    unittest.main()
