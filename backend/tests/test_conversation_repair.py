import unittest
from unittest.mock import AsyncMock, patch
import uuid

from app.agent.checkpointer import close_agent_runtime, get_compiled_graph, init_agent_runtime
from app.agent.nodes import _parse_filters_deterministic, discover_node, inspect_node, plan_node
from app.db.session import engine
from app.services.budget_service import calculate_max_affordable_nights, evaluate_stay_budget, parse_budget_intent
from app.services.dossier_service import render_travel_dossier_html, render_travel_dossier_text


class ConversationRepairTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()
        await init_agent_runtime()

    async def asyncTearDown(self) -> None:
        await close_agent_runtime()
        await engine.dispose()

    def test_1_date_expressions_never_become_budget(self) -> None:
        for phrase in (
            "23 january to 30 january",
            "confirming date 23 january to 30 january",
            "confirming 23 january",
            "January 23 to January 27",
        ):
            b = parse_budget_intent(phrase, context_country="India")
            self.assertIsNone(b["budget_amount"], f"False budget_amount for {phrase!r}")
            self.assertIsNone(b["budget_ambiguous_amount"], f"False ambiguous amount for {phrase!r}")
            self.assertIsNone(b["max_price_per_night"], f"False nightly for {phrase!r}")
            self.assertIsNone(b["total_budget"], f"False total_budget for {phrase!r}")

        d1 = _parse_filters_deterministic("23 january to 30 january", context_country="India")
        self.assertTrue(str(d1["check_in"]).endswith("-01-23"))
        self.assertTrue(str(d1["check_out"]).endswith("-01-30"))
        self.assertEqual(d1["duration_days"], 7)

        d2 = _parse_filters_deterministic(
            "confirming 23 january",
            context_country="India",
            existing_context={"check_in": d1["check_in"], "check_out": d1["check_out"], "duration_days": 7},
        )
        self.assertEqual(d2["check_in"], d1["check_in"])
        self.assertIsNone(d2["budget_ambiguous_amount"])

    async def test_2_full_lake_pichola_transcript_end_to_end(self) -> None:
        graph = get_compiled_graph()
        thread_id = f"repair-e2e-{uuid.uuid4().hex[:10]}"
        cfg = {"configurable": {"thread_id": thread_id}}

        async def _turn(
            msg: str,
            action: str | None = None,
            payload: dict | None = None,
            expected_guests: int = 2,
        ) -> dict:
            out = await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": msg,
                    "action": action,
                    "action_payload": payload,
                    "display_currency": "INR",
                },
                config=cfg,
            )
            self.assertEqual((out.get("trip_context") or {}).get("guests"), expected_guests)
            self.assertEqual((out.get("trip_intake") or {}).get("guests"), expected_guests)
            self.assertEqual((out.get("search_filters") or {}).get("guests"), expected_guests)
            bd = out.get("booking_draft") or {}
            if bd and bd.get("check_in") and bd.get("check_out"):
                self.assertEqual(bd.get("guests"), expected_guests)
            return out

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # 1. Select Lake Pichola White Marble Haveli
            s1 = await _turn("Show me Lake Pichola White Marble Haveli for 2 guests")
            self.assertEqual(s1["trip_context"]["guests"], 2)
            self.assertEqual(s1["selected_stay"]["slug"], "udaipur-pichola-lake-haveli")

            # 2. Provide dates "23 january to 30 january" -> must extract dates, NOT ₹23
            s2 = await _turn("23 january to 30 january")
            self.assertTrue(str(s2["trip_context"]["check_in"]).endswith("-01-23"))
            self.assertTrue(str(s2["trip_context"]["check_out"]).endswith("-01-30"))
            self.assertEqual(s2["trip_context"]["duration_days"], 7)
            self.assertIsNone(s2["trip_context"].get("pending_budget_amount"))

            # 3. Confirm date -> must not trigger budget clarification
            s3 = await _turn("confirming date 23 january to 30 january")
            self.assertEqual(s3["trip_context"]["duration_days"], 7)
            self.assertIsNone(s3["trip_context"].get("pending_budget_amount"))

            # 4. Provide ₹43,000 -> ambiguous scope clarification, dates preserved
            s4 = await _turn("₹43,000")
            self.assertEqual(s4["last_question_type"], "budget")
            self.assertEqual(s4["trip_context"]["pending_budget_amount"], 43000)
            self.assertEqual(s4["trip_context"]["duration_days"], 7)

            # 5. Clarify "total trip budget" -> resolves scope, preserves dates
            s5 = await _turn("total trip budget")
            self.assertEqual(s5["trip_context"]["budget_scope"], "total_trip")
            self.assertEqual(s5["trip_context"]["total_budget"], 43000)
            self.assertEqual(s5["trip_context"]["duration_days"], 7)

            # 6. Ambiguous "yes" to multi-option budget question -> clarifies, does NOT start date intake
            if s5["trip_context"].get("pending_budget_options"):
                s6 = await _turn("yes")
                self.assertEqual(s6["last_question_type"], "budget")
                self.assertIn("shorter stay", s6["assistant_reply"].lower())

            # 7. Request "shorter stay" / "how many days are possible?" -> calculates affordable nights
            s7 = await _turn("shorter stay — how many nights are possible?")
            self.assertNotIn("23", s7["trip_context"].get("pending_budget_amount") or "")
            self.assertIn("43,000", s7["assistant_reply"])
            self.assertTrue(
                "night" in s7["assistant_reply"].lower()
                or "cheaper" in s7["assistant_reply"].lower()
            )

            # 8. Update budget to ₹1,00,000 total trip -> preserves dates & destination
            s8 = await _turn("Actually make my total trip budget ₹1,00,000")
            self.assertEqual(s8["trip_context"]["total_budget"], 100000)
            self.assertEqual(s8["trip_context"]["check_in"], s2["trip_context"]["check_in"])
            self.assertEqual(s8["trip_context"]["check_out"], s2["trip_context"]["check_out"])

            # 9. Correct dates to January 23 to January 27 (4 nights)
            s9 = await _turn("January 23 to January 27")
            self.assertTrue(str(s9["trip_context"]["check_in"]).endswith("-01-23"))
            self.assertTrue(str(s9["trip_context"]["check_out"]).endswith("-01-27"))
            self.assertEqual(s9["trip_context"]["duration_days"], 4)

            # 10. Inspect Lake Pichola White Marble Haveli -> preserves Jan 23–27 dates!
            s10 = await _turn(
                "Check availability for Lake Pichola White Marble Haveli",
                action="select_stay",
                payload={"stay_slug": "udaipur-pichola-lake-haveli"},
            )
            self.assertEqual(s10["phase"], "inspect")
            self.assertEqual(s10["selected_stay"]["slug"], "udaipur-pichola-lake-haveli")
            self.assertEqual(s10["booking_draft"]["check_in"], s9["trip_context"]["check_in"])
            self.assertEqual(s10["booking_draft"]["check_out"], s9["trip_context"]["check_out"])
            self.assertTrue(s10["booking_draft"]["available"])

            # 11. Request a three-day itinerary -> honors 3 days without overwriting 4-night booking dates!
            s11 = await _turn("Create a three-day itinerary")
            self.assertEqual(s11["phase"], "plan")
            self.assertEqual(len(s11["itinerary"]["days"]), 3)
            self.assertEqual(s11["itinerary"]["status"], "draft")
            self.assertIsNone(s11["itinerary"].get("saved_itinerary_id"))
            self.assertEqual(s11["booking_draft"]["check_out"], s9["trip_context"]["check_out"])
            # Explicit breakdown distinguishes 4-night booking accommodation from 3-day local spend
            reply_lower = s11["assistant_reply"].lower()
            self.assertIn("booking accommodation (4 nights):", reply_lower)
            self.assertIn("indicative local spend (3 days):", reply_lower)
            self.assertIn("combined estimate:", reply_lower)
            # Must not present Wi-Fi as a sightseeing activity
            self.assertNotIn("wi-fi", s11["itinerary"]["days"][0]["morning"].lower())

    async def test_3_alternative_does_not_silently_replace_selected_stay(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            sel = await inspect_node(
                {
                    "user_input": "Inspect Lake Pichola White Marble Haveli",
                    "action": "select_stay",
                    "action_payload": {
                        "stay_slug": "udaipur-pichola-lake-haveli",
                        "booking_params": {
                            "check_in": "2027-01-23",
                            "check_out": "2027-01-27",
                            "guests": 2,
                        },
                    },
                    "display_currency": "INR",
                }
            )
            # Negotiate with tight budget -> surfaces cheaper alternatives, keeps selected_stay intact!
            neg = await inspect_node(
                {
                    "user_input": "This is too expensive, can you find a cheaper alternative?",
                    "selected_stay": sel["selected_stay"],
                    "booking_draft": sel["booking_draft"],
                    "trip_context": sel["trip_context"],
                    "display_currency": "INR",
                }
            )
            self.assertEqual(neg["selected_stay"]["slug"], "udaipur-pichola-lake-haveli")
            self.assertTrue(neg["show_stay_cards"])
            self.assertTrue(
                all(c["slug"] != "udaipur-pichola-lake-haveli" for c in neg["candidate_stays"])
            )

    async def test_4_explicit_guest_correction_updates_all_fields(self) -> None:
        graph = get_compiled_graph()
        thread_id = f"guest-corr-{uuid.uuid4().hex[:10]}"
        cfg = {"configurable": {"thread_id": thread_id}}

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            s1 = await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": "Lake Pichola White Marble Haveli for 2 guests from January 23 to January 27",
                    "display_currency": "INR",
                },
                config=cfg,
            )
            self.assertEqual(s1["trip_context"]["guests"], 2)
            self.assertEqual(s1["trip_intake"]["guests"], 2)
            self.assertEqual(s1["search_filters"]["guests"], 2)

            s2 = await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": "Actually make it 3 guests instead of 2",
                    "display_currency": "INR",
                },
                config=cfg,
            )
            self.assertEqual(s2["trip_context"]["guests"], 3)
            self.assertEqual(s2["trip_intake"]["guests"], 3)
            self.assertEqual(s2["search_filters"]["guests"], 3)
            if (s2.get("booking_draft") or {}).get("check_in"):
                self.assertEqual(s2["booking_draft"]["guests"], 3)

    def test_5_shorter_stay_boundary_respects_max_nights(self) -> None:
        # Even with a large budget that could afford > 6 nights, max_nights=6 caps the shorter-stay search.
        res_capped = calculate_max_affordable_nights(
            nightly_rate=295,
            max_nights=6,
            guests=2,
            stay_currency="USD",
            stay_price_source="demo",
            cleaning_fee_override=None,
            stay_cleaning_fee_source="demo",
            budget_amount=500000,
            budget_currency="INR",
            budget_scope="total_trip",
            display_currency="INR",
        )
        self.assertEqual(res_capped["max_nights_overall"], 6)

        # When even 1 night exceeds the budget, max_nights_overall is 0 and min_night_eval is returned.
        res_over = calculate_max_affordable_nights(
            nightly_rate=295,
            max_nights=6,
            guests=2,
            stay_currency="USD",
            stay_price_source="demo",
            cleaning_fee_override=None,
            stay_cleaning_fee_source="demo",
            budget_amount=10000,
            budget_currency="INR",
            budget_scope="total_trip",
            display_currency="INR",
        )
        self.assertEqual(res_over["max_nights_overall"], 0)
        self.assertIsNotNone(res_over["min_night_eval"])

    async def test_6_deodar_budget_duration_conflict_staleness_and_dossier(self) -> None:
        """Covers all 12 transcript scenarios: proactive budget, 9-day preservation, ₹45k->₹54.7k, 20-24 Dec conflict, stale & over-budget approval gates, and dossier breakdown."""
        graph = get_compiled_graph()
        thread_id = f"deodar-e2e-{uuid.uuid4().hex[:10]}"
        cfg = {"configurable": {"thread_id": thread_id}}

        async def _turn(msg: str, action: str | None = None, payload: dict | None = None) -> dict:
            return await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": msg,
                    "action": action,
                    "action_payload": payload,
                    "display_currency": "INR",
                },
                config=cfg,
            )

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # 1. Select Deodar Forest Glass Chalet -> asks dates
            s1 = await _turn("Hi, want to travel — Deodar Forest Glass Chalet for 2 guests")
            self.assertEqual(s1["selected_stay"]["slug"], "manali-deodar-glass-chalet")
            self.assertEqual(s1["trip_context"]["guests"], 2)

            # 2. Provide Dec 20–30 dates -> availability confirmed + proactive budget question!
            s2 = await _turn("December 20 to December 30")
            self.assertEqual(s2["phase"], "inspect")
            self.assertEqual(s2["booking_draft"]["nights"], 10)
            self.assertEqual(s2["last_question_type"], "budget")
            self.assertIn("budget", s2["assistant_reply"].lower())

            # 3. Provide ₹45,000 -> scope clarification -> total trip
            s3 = await _turn("₹45,000")
            self.assertEqual(s3["last_question_type"], "budget")
            s4 = await _turn("total trip budget")
            self.assertEqual(s4["trip_context"]["total_budget"], 45000)
            self.assertEqual(s4["trip_context"]["budget_scope"], "total_trip")
            self.assertEqual(s4["trip_context"]["guests"], 2)

            # 4. Confirm 9-day itinerary -> even if Gemini returns only 5 days, backend preserves 9 days!
            truncated_5_day_json = '{"days": [' + ",".join(
                f'{{"day": {i}, "title": "Day {i}", "morning": "M{i}", "afternoon": "A{i}", "evening": "E{i}"}}'
                for i in range(1, 6)
            ) + "]}"
            with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=truncated_5_day_json)):
                s5 = await _turn("Build a 9-day itinerary")
            self.assertEqual(s5["phase"], "plan")
            self.assertEqual(len(s5["itinerary"]["days"]), 9)
            self.assertEqual(s5["trip_context"]["requested_itinerary_days"], 9)
            self.assertNotEqual(s5["last_question_type"], "budget")  # budget already known, not asked again

            # 5. Update budget to ₹54,700 total trip -> preserves dates, stay, guests, 9-day duration; marks 9-day itinerary stale!
            s6 = await _turn("Actually my total trip budget is ₹54,700")
            self.assertEqual(s6["trip_context"]["total_budget"], 54700)
            self.assertEqual(s6["trip_context"]["guests"], 2)
            self.assertEqual(s6["trip_context"]["requested_itinerary_days"], 9)
            self.assertEqual(s6["itinerary"]["status"], "stale")

            # 6. Stale itinerary cannot be approved (even via natural text while last_question_type == "budget") and must not regenerate!
            s7 = await _turn("Approve and save this itinerary")
            self.assertEqual(s7["itinerary"]["status"], "stale")
            self.assertIsNone(s7["itinerary"].get("saved_itinerary_id"))
            self.assertIn("outdated", s7["assistant_reply"].lower())

            # 7. Date/duration conflict: "I want for 3 days from 20 Dec to 24 Dec." -> asks clarification, keeps 10-night draft untouched until resolved
            s8 = await _turn("I want for 3 days from 20 Dec to 24 Dec")
            self.assertEqual(s8["last_question_type"], "conflict_confirm")
            self.assertEqual(s8["pending_conflict"]["field"], "date_duration")
            self.assertEqual(s8["booking_draft"]["nights"], 10)
            self.assertIn("4 nights", s8["assistant_reply"])

            # 8. Resolve conflict to 3 nights (20 to 23 Dec) -> invalidates old 10-night estimate and recalculates for 3 nights!
            s9 = await _turn("3 nights")
            self.assertEqual(s9["booking_draft"]["nights"], 3)
            self.assertEqual(s9["trip_context"]["duration_days"], 3)
            self.assertEqual(s9["trip_context"]["requested_itinerary_days"], 3)
            self.assertEqual(s9["trip_context"]["guests"], 2)
            self.assertLess(s9["booking_draft"]["total_price"], s2["booking_draft"]["total_price"])

            # 9. Draft 3-day itinerary -> uses 3-night booking price (not 10-night!), warns over budget (₹54,700)
            s10 = await _turn("Build a 3-day itinerary")
            self.assertEqual(len(s10["itinerary"]["days"]), 3)
            self.assertEqual(s10["itinerary"]["booking_nights"], 3)
            self.assertEqual(s10["itinerary"]["accommodation_cost"], s9["booking_draft"]["total_price"])
            self.assertFalse(s10["itinerary"]["budget_comparison"]["within_budget"])
            self.assertEqual(s10["last_question_type"], "itinerary_over_budget_confirm")

            # 10. Ambiguous reply must NOT save over-budget itinerary
            s10_amb = await _turn("looks good")
            self.assertEqual(s10_amb["last_question_type"], "itinerary_over_budget_confirm")
            self.assertIsNone(s10_amb["itinerary"].get("saved_itinerary_id"))

            # 11. Explicit override ("proceed over budget") routes to plan_node and saves with over_budget_accepted=True
            s12 = await _turn("proceed over budget")
            self.assertEqual(s12["itinerary"]["status"], "approved")
            self.assertIsNotNone(s12["itinerary"].get("saved_itinerary_id"))
            self.assertTrue(s12["itinerary"]["budget_comparison"].get("over_budget_accepted"))
            self.assertEqual(s12["trip_context"]["guests"], 2)
            self.assertEqual(s12["selected_stay"]["slug"], "manali-deodar-glass-chalet")

            # 12. Verify dossier HTML & text include nights, days, fees, provenance, and confirmed budget
            dossier_payload = {
                "stay": s12["selected_stay"],
                "booking": s12["booking_draft"],
                "itinerary": s12["itinerary"],
            }
            _, html_out = render_travel_dossier_html(dossier_payload, "guest@example.com", thread_id)
            text_out = render_travel_dossier_text(dossier_payload, "guest@example.com", thread_id)
            self.assertIn("3 nights", html_out)
            self.assertIn("3 days, indicative", html_out)
            self.assertIn("Confirmed budget", html_out)
            self.assertIn("3 nights", text_out)
            self.assertIn("3 days", text_out)
            self.assertIn("Confirmed budget", text_out)

    async def test_7_distinct_fallback_and_capped_gemini_retries(self) -> None:
        mock_call = AsyncMock(return_value=None)
        with patch("app.agent.nodes._call_gemini_text", new=mock_call):
            out = await plan_node(
                {
                    "user_input": "Build a 9-day itinerary",
                    "selected_stay": {
                        "id": "stay-1",
                        "slug": "manali-deodar-glass-chalet",
                        "title": "Deodar Forest Glass Chalet",
                        "location": "Manali, Himachal Pradesh, India",
                        "category": "Alpine",
                        "price_per_night": 185,
                        "currency": "USD",
                        "price_source": "demo",
                        "amenities": ["Wood-fired bukhari", "Fiber Wi-Fi", "Mountain Deck", "Artisan Breakfast"],
                        "highlights": ["Cedar forest views", "Apple orchard trail"],
                        "suggested_activities": [
                            {"title": "Hadimba Trail", "distance": "10 min walk", "duration": "1.5h"},
                            {"title": "Solang Valley", "distance": "25 min drive", "duration": "3h"},
                            {"title": "Old Manali Cafe Walk", "distance": "15 min walk", "duration": "2h"},
                        ],
                    },
                    "trip_context": {"check_in": "2026-12-20", "check_out": "2026-12-30", "guests": 2},
                    "display_currency": "INR",
                }
            )
            days = out["itinerary"]["days"]
            self.assertEqual(len(days), 9)
            all_titles = [d["title"] for d in days]
            all_afternoons = [d["afternoon"] for d in days]
            # Every day in a 9-day fallback itinerary must have a distinct title and afternoon activity
            self.assertEqual(len(set(all_titles)), 9)
            self.assertEqual(len(set(all_afternoons)), 9)
            # plan_node passes max_retries=1 to _call_gemini_text
            self.assertEqual(mock_call.call_args.kwargs.get("max_retries"), 1)

    async def test_8_budget_difference_exact_inr_arithmetic(self) -> None:
        """Verify ₹53,380 accommodation estimate vs ₹30k, ₹60k, ₹90k, and ₹53,380 budgets."""
        # 4 nights * $135 + $45 cleaning + $43 service = $628 USD * 85 = ₹53,380 INR
        cases = [
            (30000, 23380, "23,380 INR above your budget"),
            (60000, -6620, "6,620 INR remaining under your budget"),
            (90000, -36620, "36,620 INR remaining under your budget"),
            (53380, 0, "matches your budget"),
        ]
        for b_amt, expected_diff, expected_phrase in cases:
            ev = evaluate_stay_budget(
                nightly_rate=135,
                nights=4,
                guests=2,
                stay_currency="USD",
                stay_price_source="demo",
                cleaning_fee_override=None,
                stay_cleaning_fee_source="demo",
                budget_amount=b_amt,
                budget_currency="INR",
                budget_scope="total_trip",
                display_currency="INR",
            )
            self.assertEqual(ev["accommodation_total"], 628)
            self.assertEqual(ev["accommodation_price_info"]["display_amount"], 53380)
            self.assertEqual(ev["accommodation_difference_in_display_cur"], expected_diff)
            self.assertNotIn(abs(ev["accommodation_difference_in_display_cur"]), (52275, 22270))

        # Verify inspect_node displays the exact same INR amount and difference
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            for b_amt, _expected_diff, expected_phrase in cases:
                res = await inspect_node(
                    {
                        "user_input": f"My total trip budget is ₹{b_amt:,}",
                        "action": None,
                        "selected_stay": {
                            "id": "morni-test",
                            "slug": "morni-hills-pine-crest-retreat",
                        },
                        "trip_context": {
                            "check_in": "2026-12-20",
                            "check_out": "2026-12-24",
                            "guests": 2,
                        },
                        "display_currency": "INR",
                    }
                )
                # Ensure if morni slug exists in DB we check its reply, otherwise fallback unit check
                if res.get("selected_stay") and res["selected_stay"].get("price_per_night") == 135:
                    self.assertIn("53,380", res["assistant_reply"])
                    self.assertIn(expected_phrase, res["assistant_reply"])
                    self.assertNotIn("52,275", res["assistant_reply"])
                    self.assertNotIn("22,270", res["assistant_reply"])

    async def test_9_budget_update_persistence_and_itinerary_comparison(self) -> None:
        """Verify ₹60,000 -> Increase to ₹90,000 -> Total trip -> ordinary Q -> 4-day itinerary keeps ₹90,000 active."""
        graph = get_compiled_graph()
        thread_id = f"budget-upd-{uuid.uuid4().hex[:10]}"
        cfg = {"configurable": {"thread_id": thread_id}}

        async def _turn(msg: str) -> dict:
            return await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": msg,
                    "display_currency": "INR",
                },
                config=cfg,
            )

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # 1. Select Morni Hills Pine Crest Retreat for 2 guests on available 4-night dates
            s1 = await _turn("Morni Hills Pine Crest Retreat for 2 guests from January 23 to January 27, 2027")
            self.assertEqual(s1["trip_context"]["guests"], 2)

            # 2. Confirm ₹60,000 total trip budget
            s2 = await _turn("₹60,000 total trip budget")
            self.assertEqual(s2["trip_context"]["total_budget"], 60000)
            self.assertEqual(s2["trip_context"]["budget_scope"], "total_trip")

            # 3. Explicitly increase budget to ₹90,000 (scope unclear -> clarifies without losing 90,000)
            s3 = await _turn("Increase my budget to ₹90,000.")
            self.assertEqual(s3["trip_context"]["pending_budget_amount"], 90000)

            # 4. Confirm scope: "Total trip."
            s4 = await _turn("Total trip.")
            self.assertEqual(s4["trip_context"]["total_budget"], 90000)
            self.assertEqual(s4["trip_context"]["budget_scope"], "total_trip")
            self.assertIsNone(s4["trip_context"].get("pending_budget_amount"))
            self.assertEqual(s4["last_question_type"], "inspect")

            # 5. Ordinary non-budget question must not overwrite active ₹90,000 budget
            s5 = await _turn("What are the check-in times?")
            self.assertEqual(s5["trip_context"]["total_budget"], 90000)
            self.assertEqual(s5["trip_context"]["budget_scope"], "total_trip")

            # 6. Build 4-day itinerary -> must use ₹90,000 (combined ₹82,280 <= ₹90,000, ₹7,720 under budget)
            s6 = await _turn("Build a 4-day itinerary")
            b_cmp = s6["itinerary"]["budget_comparison"]
            self.assertEqual(s6["trip_context"]["total_budget"], 90000)
            self.assertEqual(b_cmp["budget_amount"], 90000)
            self.assertEqual(b_cmp["estimate_in_budget_currency"], 82280)
            self.assertTrue(b_cmp["within_budget"])
            self.assertEqual(b_cmp["budget_amount"] - b_cmp["estimate_in_budget_currency"], 7720)
            self.assertNotIn("exceeds your confirmed budget", s6["assistant_reply"].lower())

    async def test_10_accommodation_only_budget_scope_persistence_and_comparison(self) -> None:
        """Verify natural-language accommodation-only scope switches preserve ₹90,000 and compare ₹53,380 (₹36,620 remaining)."""
        for phrase in (
            "What if I only need booking accommodation (4 nights), no local spend?",
            "I only need booking accommodation, no local spend.",
        ):
            parsed = parse_budget_intent(
                phrase,
                existing_context={"total_budget": 90000, "budget_scope": "total_trip", "currency": "INR"},
            )
            self.assertEqual(parsed["budget_scope"], "accommodation_total")
            self.assertEqual(parsed["total_budget"], 90000)

        graph = get_compiled_graph()
        thread_id = f"accomm-only-{uuid.uuid4().hex[:10]}"
        cfg = {"configurable": {"thread_id": thread_id}}

        async def _turn(msg: str) -> dict:
            return await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": msg,
                    "display_currency": "INR",
                },
                config=cfg,
            )

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            await _turn("Morni Hills Pine Crest Retreat for 2 guests from January 23 to January 27, 2027")
            s2 = await _turn("₹90,000 total trip budget")
            self.assertEqual(s2["trip_context"]["total_budget"], 90000)
            self.assertEqual(s2["trip_context"]["budget_scope"], "total_trip")

            # Switch to accommodation-only without repeating ₹90,000
            s3 = await _turn("What if I only need booking accommodation (4 nights), no local spend?")
            self.assertEqual(s3["phase"], "inspect")
            self.assertEqual(s3["trip_context"]["total_budget"], 90000)
            self.assertEqual(s3["trip_context"]["budget_scope"], "accommodation_total")
            self.assertEqual(s3["trip_context"]["guests"], 2)
            self.assertIn("36,620 INR remaining", s3["assistant_reply"])
            self.assertIn("accommodation-only", s3["assistant_reply"].lower())

            # Ordinary question preserves accommodation_total scope and ₹90,000
            s4 = await _turn("What amenities are included?")
            self.assertEqual(s4["trip_context"]["total_budget"], 90000)
            self.assertEqual(s4["trip_context"]["budget_scope"], "accommodation_total")

            # 4-day itinerary uses accommodation_total (₹53,380 vs ₹90,000 -> ₹36,620 remaining), while keeping local_spend_estimate separate
            s5 = await _turn("Build a 4-day itinerary")
            b_cmp = s5["itinerary"]["budget_comparison"]
            self.assertEqual(b_cmp["budget_scope"], "accommodation_total")
            self.assertEqual(b_cmp["budget_amount"], 90000)
            self.assertEqual(b_cmp["estimate_in_budget_currency"], 53380)
            self.assertTrue(b_cmp["within_budget"])
            self.assertEqual(b_cmp["budget_amount"] - b_cmp["estimate_in_budget_currency"], 36620)
            self.assertEqual(s5["itinerary"]["local_spend_estimate"], 340)
            self.assertIn("36,620 INR remaining", s5["assistant_reply"])
            self.assertIn("excluded from this budget comparison", s5["assistant_reply"].lower())

    async def test_11_itinerary_approval_validation_and_safe_persistence(self) -> None:
        """Verify explicit approval, ambiguous non-save, unresolved scope block, staleness on budget/scope change, and idempotent save."""
        graph = get_compiled_graph()
        thread_id = f"issue4-save-{uuid.uuid4().hex[:10]}"
        cfg = {"configurable": {"thread_id": thread_id}}

        async def _turn(msg: str) -> dict:
            return await graph.ainvoke(
                {
                    "thread_id": thread_id,
                    "user_input": msg,
                    "display_currency": "INR",
                },
                config=cfg,
            )

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            await _turn("Morni Hills Pine Crest Retreat for 2 guests from January 23 to January 27, 2027")
            await _turn("₹90,000 total trip budget")

            # 1. Draft 4-day itinerary under total_trip (₹82,280 <= ₹90,000)
            s_draft1 = await _turn("Build a 4-day itinerary")
            self.assertEqual(s_draft1["itinerary"]["status"], "draft")
            self.assertEqual(s_draft1["itinerary"]["budget_comparison"]["estimate_in_budget_currency"], 82280)

            # 2. Ambiguous replies ("Looks good.", "Okay.", "Yes.") must NOT save
            for amb in ("Looks good.", "Okay.", "Yes."):
                s_amb = await _turn(amb)
                self.assertEqual(s_amb["itinerary"]["status"], "draft")
                self.assertIsNone(s_amb["itinerary"].get("saved_itinerary_id"))

            # 3. Changing budget scope to accommodation-only invalidates previous total_trip draft
            s_scope = await _turn("I only need booking accommodation, no local spend.")
            self.assertEqual(s_scope["trip_context"]["budget_scope"], "accommodation_total")
            self.assertEqual(s_scope["itinerary"]["status"], "stale")

            # 4. Stale draft cannot be approved
            s_stale_app = await _turn("Approve and save this itinerary")
            self.assertEqual(s_stale_app["itinerary"]["status"], "stale")
            self.assertIsNone(s_stale_app["itinerary"].get("saved_itinerary_id"))

            # 5. Regenerate under accommodation_total (₹53,380 <= ₹90,000)
            s_draft2 = await _turn("Build a 4-day itinerary")
            self.assertEqual(s_draft2["itinerary"]["status"], "draft")
            self.assertEqual(s_draft2["itinerary"]["budget_comparison"]["budget_scope"], "accommodation_total")
            self.assertEqual(s_draft2["itinerary"]["budget_comparison"]["estimate_in_budget_currency"], 53380)

            # 6. Pending unresolved budget blocks saving until clarified
            s_pend = await _turn("Actually make my budget ₹95,000")
            self.assertEqual(s_pend["trip_context"]["pending_budget_amount"], 95000)
            s_block = await _turn("save it")
            self.assertIsNone(s_block["itinerary"].get("saved_itinerary_id"))
            self.assertEqual(s_block["last_question_type"], "budget")

            # Clarify scope -> marks old ₹90,000 draft stale; regenerate fresh ₹95,000 draft
            s_clar = await _turn("accommodation only")
            self.assertEqual(s_clar["itinerary"]["status"], "stale")
            s_draft3 = await _turn("Build a 4-day itinerary")
            self.assertEqual(s_draft3["itinerary"]["budget_comparison"]["budget_amount"], 95000)

            # 7. Explicit "Approve and save this itinerary" persists once, and repeat approval is idempotent
            s_save1 = await _turn("Approve and save this itinerary")
            self.assertEqual(s_save1["itinerary"]["status"], "approved")
            saved_id = s_save1["itinerary"].get("saved_itinerary_id")
            self.assertIsNotNone(saved_id)

            s_save2 = await _turn("save it")
            self.assertEqual(s_save2["itinerary"]["status"], "approved")
            self.assertEqual(s_save2["itinerary"].get("saved_itinerary_id"), saved_id)


if __name__ == "__main__":
    unittest.main()
