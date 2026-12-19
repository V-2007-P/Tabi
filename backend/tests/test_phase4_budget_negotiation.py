import unittest
from datetime import date, timedelta
from unittest.mock import AsyncMock, patch

from app.agent.nodes import discover_node, inspect_node, route_entry
from app.db.session import engine
from app.services.budget_service import (
    compute_effective_budget_for_guests,
    compute_max_nightly_in_stay_currency,
    detect_negotiation_intent,
    evaluate_stay_budget,
    parse_budget_intent,
)


class Phase4BudgetNegotiationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()

    async def asyncTearDown(self) -> None:
        await engine.dispose()

    async def test_1_ambiguous_budget_clarification_and_multi_turn_resolution(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # Turn 1: Ambiguous budget in Goa — must ask clarification BEFORE filtering/recommending
            r1 = await discover_node(
                {
                    "user_input": "Find a stay in Goa, my budget is ₹15,000",
                    "display_currency": "INR",
                }
            )
            self.assertEqual(r1["last_question_type"], "budget")
            self.assertFalse(r1["show_stay_cards"])
            self.assertEqual(r1["candidate_stays"], [])
            self.assertEqual(r1["trip_context"]["pending_budget_amount"], 15000)
            self.assertEqual(r1["trip_context"]["pending_budget_currency"], "INR")
            self.assertIsNone(r1["trip_context"].get("total_budget"))
            self.assertIsNone(r1["trip_context"].get("max_price_per_night"))
            self.assertIn("per-night", r1["assistant_reply"].lower())

            # Turn 2: User clarifies scope without repeating 15000
            r2 = await discover_node(
                {
                    "user_input": "for the entire stay",
                    "last_question_type": r1["last_question_type"],
                    "trip_context": r1["trip_context"],
                    "display_currency": "INR",
                }
            )
            self.assertEqual(r2["trip_context"]["budget_scope"], "accommodation_total")
            self.assertEqual(r2["trip_context"]["budget_amount"], 15000)
            self.assertEqual(r2["trip_context"]["total_budget"], 15000)
            self.assertIsNone(r2["trip_context"].get("pending_budget_amount"))

    def test_2_total_vs_accommodation_vs_per_night_budget_math(self) -> None:
        # $185/night USD stay for 3 nights:
        # subtotal = 555, cleaning = 45, service = 44 (round(555*0.08)=44), accomm_total = 644 USD (54,740 INR)
        # local spend = 85 * 3 = 255 USD, overall_trip = 899 USD (76,415 INR)
        ev_accomm = evaluate_stay_budget(
            nightly_rate=185,
            nights=3,
            guests=2,
            stay_currency="USD",
            stay_price_source="demo",
            cleaning_fee_override=None,
            stay_cleaning_fee_source="demo",
            budget_amount=60000,
            budget_currency="INR",
            budget_scope="accommodation_total",
            display_currency="INR",
        )
        self.assertEqual(ev_accomm["accommodation_total"], 644)
        self.assertEqual(ev_accomm["cleaning_fee"], 45)
        self.assertEqual(ev_accomm["service_fee"], 44)
        self.assertTrue(ev_accomm["fits_budget"])  # 54,740 <= 60,000

        # Same 60,000 INR budget as total_trip (incl. local spend 255 USD = 21,675 INR -> 76,415 INR total)
        ev_trip = evaluate_stay_budget(
            nightly_rate=185,
            nights=3,
            guests=2,
            stay_currency="USD",
            stay_price_source="demo",
            cleaning_fee_override=None,
            stay_cleaning_fee_source="demo",
            budget_amount=60000,
            budget_currency="INR",
            budget_scope="total_trip",
            display_currency="INR",
        )
        self.assertEqual(ev_trip["overall_trip_estimate"], 899)
        self.assertFalse(ev_trip["fits_budget"])  # 76,415 > 60,000
        self.assertTrue(ev_trip["fits_accommodation_only"])

        # Per-night budget 16,000 INR (~188 USD) fits $185/night
        ev_nightly = evaluate_stay_budget(
            nightly_rate=185,
            nights=3,
            guests=2,
            stay_currency="USD",
            stay_price_source="demo",
            cleaning_fee_override=None,
            stay_cleaning_fee_source="demo",
            budget_amount=16000,
            budget_currency="INR",
            budget_scope="per_night",
            display_currency="INR",
        )
        self.assertTrue(ev_nightly["fits_budget"])

        # Max nightly cap for accommodation_total must deduct cleaning + 8% service fee
        cap = compute_max_nightly_in_stay_currency(
            budget_amount=644,
            budget_currency="USD",
            budget_scope="accommodation_total",
            per_person_period="total",
            nights=3,
            stay_currency="USD",
        )
        self.assertEqual(cap, 185)

    async def test_3_per_person_vs_group_total_and_multi_turn_guest_update(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            ci = (date.today() + timedelta(days=30)).isoformat()
            co = (date.today() + timedelta(days=33)).isoformat()

            # Per-person budget for 2 guests: ₹25,000 per person = ₹50,000 group
            r1 = await discover_node(
                {
                    "user_input": f"Find a beach stay in Goa for 2 guests from {ci} to {co} with ₹25,000 per person for the trip",
                    "display_currency": "INR",
                }
            )
            ctx1 = r1["trip_context"]
            self.assertEqual(ctx1["budget_scope"], "per_person")
            self.assertEqual(ctx1["per_person_budget"], 25000)
            self.assertEqual(ctx1["total_budget"], 50000)

            # Update guests to 4 in next turn -> per_person total auto-updates to 100,000
            r2 = await discover_node(
                {
                    "user_input": "Actually make it 4 guests",
                    "trip_context": ctx1,
                    "candidate_stays": r1["candidate_stays"],
                    "display_currency": "INR",
                }
            )
            ctx2 = r2["trip_context"]
            self.assertEqual(ctx2["guests"], 4)
            self.assertEqual(ctx2["per_person_budget"], 25000)
            self.assertEqual(ctx2["total_budget"], 100000)

            # Group total stays fixed regardless of guest count
            p_group = parse_budget_intent(
                "₹60,000 group total for the family",
                context_country="India",
                existing_context={"guests": 4},
            )
            self.assertEqual(p_group["budget_scope"], "group_total")
            self.assertEqual(p_group["total_budget"], 60000)
            amt, cur, scope, _ = compute_effective_budget_for_guests(
                {"budget_scope": "group_total", "budget_amount": 60000, "currency": "INR", "guests": 4}
            )
            self.assertEqual((amt, cur, scope), (60000, "INR", "group_total"))

    def test_4_currency_preference_and_multi_room_calculations(self) -> None:
        # Multi-room: 2 rooms at $110/night each = $220/night for 2 nights
        ev_gbp = evaluate_stay_budget(
            nightly_rate=220,
            nights=2,
            guests=4,
            stay_currency="USD",
            stay_price_source="demo",
            cleaning_fee_override=None,
            stay_cleaning_fee_source="demo",
            budget_amount=500,
            budget_currency="GBP",
            budget_scope="accommodation_total",
            display_currency="GBP",
        )
        # subtotal=440, cleaning=45, service=35 -> accomm_total=520 USD
        self.assertEqual(ev_gbp["subtotal"], 440)
        self.assertEqual(ev_gbp["cleaning_fee"], 45)
        self.assertEqual(ev_gbp["service_fee"], 35)
        self.assertEqual(ev_gbp["accommodation_total"], 520)
        self.assertEqual(ev_gbp["accommodation_price_info"]["display_currency"], "GBP")
        self.assertTrue(ev_gbp["accommodation_price_info"]["is_converted"])
        self.assertTrue(ev_gbp["fits_budget"])

    async def test_5_fixed_price_negotiation_no_fabricated_discounts_and_cheaper_alternatives(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            ci = (date.today() + timedelta(days=40)).isoformat()
            co = (date.today() + timedelta(days=43)).isoformat()

            # Inspect an expensive stay (Agonda Palm Cove Beach Villa in Goa = $220/night)
            sel = await inspect_node(
                {
                    "user_input": "Inspect Agonda Palm Cove Beach Villa",
                    "action": "select_stay",
                    "action_payload": {
                        "stay_slug": "agonda-palolem-palm-cove-villa",
                        "booking_params": {"check_in": ci, "check_out": co, "guests": 2},
                    },
                    "display_currency": "INR",
                }
            )
            orig_draft_total = sel["booking_draft"]["total_price"]
            self.assertGreater(orig_draft_total, 0)

            # Verify route_entry routes negotiation to inspect when a stay is selected
            self.assertTrue(detect_negotiation_intent("Can you get this stay cheaper?"))
            self.assertEqual(
                route_entry(
                    {
                        "user_input": "Can you get this stay cheaper?",
                        "selected_stay": sel["selected_stay"],
                        "candidate_stays": [],
                    }
                ),
                "inspect",
            )

            # Ask to negotiate / complain it's too expensive
            neg = await inspect_node(
                {
                    "user_input": "This property is too expensive. Can you get this stay cheaper?",
                    "selected_stay": sel["selected_stay"],
                    "booking_draft": sel["booking_draft"],
                    "trip_context": sel["trip_context"],
                    "display_currency": "INR",
                }
            )
            reply_l = neg["assistant_reply"].lower()
            self.assertIn("fixed", reply_l)
            self.assertNotIn("promo code", reply_l)
            self.assertNotIn("discount applied", reply_l)
            # Booking draft price must NEVER be modified by negotiation
            self.assertEqual(neg["booking_draft"]["total_price"], orig_draft_total)
            # Should surface genuinely cheaper available alternatives
            self.assertTrue(neg["show_stay_cards"])
            self.assertGreater(len(neg["candidate_stays"]), 0)
            for alt in neg["candidate_stays"]:
                self.assertLess(
                    alt["budget_evaluation"]["accommodation_price_info"]["display_amount"],
                    sel["booking_draft"]["total_price_info"]["display_amount"],
                )

            # Impossible budget (₹1,000 for entire stay) -> honest refusal, no fabricated discount
            impossible = await inspect_node(
                {
                    "user_input": "My budget is ₹1,000 for the entire stay. Can you match it?",
                    "selected_stay": sel["selected_stay"],
                    "booking_draft": sel["booking_draft"],
                    "trip_context": sel["trip_context"],
                    "display_currency": "INR",
                }
            )
            self.assertIn("fixed", impossible["assistant_reply"].lower())
            self.assertEqual(impossible["candidate_stays"] if "candidate_stays" in impossible else [], [])
            self.assertFalse(impossible["show_stay_cards"])
            self.assertEqual(impossible["booking_draft"]["total_price"], orig_draft_total)


if __name__ == "__main__":
    unittest.main()
