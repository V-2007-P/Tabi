"""Phase 1 tests: Flexible trip_context, arbitrary input order, corrections, conflicts, and isolation."""

from datetime import date, timedelta
import unittest
import uuid
from unittest.mock import AsyncMock, patch

from sqlalchemy import delete, select, text

from app.agent.checkpointer import close_agent_runtime, get_compiled_graph, init_agent_runtime
from app.agent.nodes import (
    _get_canonical_trip_context,
    discover_node,
    inspect_node,
    route_entry,
)
from app.db.models import Booking, RoomType, Stay
from app.db.session import AsyncSessionLocal, engine
from app.schemas.booking import BookingCreate, RoomSelectionIn
from app.services.booking_service import create_booking_transactional


class Phase1FlexibleContextTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_booking_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        if self.created_booking_ids:
            async with AsyncSessionLocal() as db:
                await db.execute(
                    delete(Booking).where(Booking.id.in_(self.created_booking_ids))
                )
                await db.commit()
        await engine.dispose()

    async def test_arbitrary_order_examples_a_through_e_and_sync(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # A. Destination only
            res_a = await discover_node({"user_input": "I want to travel to Ladakh."})
            self.assertEqual(res_a["trip_context"]["destination"], "Ladakh")
            self.assertEqual(res_a["trip_context"]["country"], "India")
            self.assertEqual(res_a["trip_intake"], res_a["trip_context"])
            self.assertEqual(res_a["search_filters"], res_a["trip_context"])
            self.assertTrue(
                any("Ladakh" in s["location"] for s in res_a["candidate_stays"])
            )

            # B. Named property on Turn 1 when candidate_stays is empty
            res_b = await discover_node(
                {
                    "user_input": "I want to stay at Stok Valley Mudbrick Sanctuary in Ladakh.",
                    "candidate_stays": [],
                }
            )
            self.assertIsNotNone(res_b["selected_stay"])
            self.assertEqual(
                res_b["selected_stay"]["slug"], "leh-stok-mudbrick-sanctuary"
            )
            self.assertEqual(
                res_b["candidate_stays"][0]["slug"], "leh-stok-mudbrick-sanctuary"
            )

            # C. Guests + natural-language dates without destination
            res_c = await discover_node(
                {"user_input": "I need accommodation for four people from 22 to 26 December."}
            )
            self.assertEqual(res_c["trip_context"]["guests"], 4)
            self.assertEqual(res_c["trip_context"]["duration_days"], 4)
            self.assertTrue(str(res_c["trip_context"]["check_in"]).endswith("-12-22"))
            self.assertTrue(str(res_c["trip_context"]["check_out"]).endswith("-12-26"))

            # D. All 5 fields in one turn
            res_d = await discover_node(
                {
                    "user_input": "Find me a stay in Ladakh from 22 to 26 December for four people under ₹20,000."
                }
            )
            ctx_d = res_d["trip_context"]
            self.assertEqual(ctx_d["destination"], "Ladakh")
            self.assertEqual(ctx_d["country"], "India")
            self.assertEqual(ctx_d["guests"], 4)
            self.assertEqual(ctx_d["total_budget"], 20000)
            self.assertEqual(ctx_d["currency"], "INR")

            # E. Property + guests + undecided dates
            res_e = await discover_node(
                {
                    "user_input": "I want Stok Valley for four guests, but my dates are not decided yet.",
                    "candidate_stays": [],
                }
            )
            self.assertIsNotNone(res_e["selected_stay"])
            self.assertEqual(
                res_e["selected_stay"]["slug"], "leh-stok-mudbrick-sanctuary"
            )
            self.assertEqual(res_e["trip_context"]["guests"], 4)
            self.assertTrue(res_e["trip_context"]["dates_undecided"])
            self.assertNotEqual(res_e["last_question_type"], "dates")

    async def test_corrections_contradictions_destination_change_and_reset(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            s1 = await discover_node(
                {
                    "user_input": "I want Stok Valley Mudbrick Sanctuary for four guests from 22 to 26 December."
                }
            )
            self.assertEqual(s1["trip_context"]["guests"], 4)
            orig_trip_id = s1["trip_context"]["trip_id"]

            # Correction: change 4 guests to 2 while retaining dates and destination
            s2 = await discover_node(
                {
                    **s1,
                    "user_input": "Actually change four guests to two.",
                }
            )
            self.assertEqual(s2["trip_context"]["guests"], 2)
            self.assertEqual(s2["trip_context"]["destination"], "Ladakh")
            self.assertEqual(s2["trip_context"]["check_in"], s1["trip_context"]["check_in"])

            # Intra-turn contradiction: do NOT silently overwrite
            s_conflict = await discover_node(
                {
                    **s2,
                    "user_input": "Should we go to Ladakh or Goa?",
                }
            )
            self.assertIsNotNone(s_conflict["pending_conflict"])
            self.assertEqual(s_conflict["pending_conflict"]["field"], "destination")
            self.assertEqual(s_conflict["last_question_type"], "conflict_confirm")
            self.assertEqual(s_conflict["trip_context"]["destination"], "Ladakh")

            # Destination change invalidates incompatible selected_stay
            s_goa = await discover_node(
                {
                    **s2,
                    "user_input": "Let's switch to Goa instead.",
                }
            )
            self.assertEqual(s_goa["trip_context"]["destination"], "Goa")
            self.assertIsNone(s_goa["selected_stay"])
            self.assertIsNone(s_goa["booking_draft"])

            # Explicit new trip resets trip context while keeping same thread_id
            s_reset = await discover_node(
                {
                    **s_goa,
                    "thread_id": "thread-keep-1",
                    "user_input": "Start a new trip",
                }
            )
            self.assertNotEqual(s_reset["trip_context"]["trip_id"], orig_trip_id)
            self.assertIsNone(s_reset["trip_context"].get("destination"))
            self.assertEqual(s_reset["candidate_stays"], [])
            self.assertIsNone(s_reset["selected_stay"])
            self.assertIsNone(s_reset["booking_draft"])

    async def test_inspect_natural_dates_stale_invalidation_and_confirmed_booking_isolation(
        self,
    ) -> None:
        async with AsyncSessionLocal() as db:
            stay = (
                await db.execute(
                    select(Stay).where(Stay.slug == "leh-stok-mudbrick-sanctuary")
                )
            ).scalar_one()
            room = (
                await db.execute(
                    select(RoomType).where(RoomType.stay_id == stay.id).limit(1)
                )
            ).scalar_one()

            ci = date.today() + timedelta(days=580)
            co = ci + timedelta(days=2)
            confirmed = await create_booking_transactional(
                db,
                BookingCreate(
                    stay_id=stay.id,
                    guest_name="Confirmed User",
                    guest_email="confirmed-p1@example.com",
                    check_in=ci,
                    check_out=co,
                    guests=2,
                    room_selections=[
                        RoomSelectionIn(room_type_id=room.id, units=1, guests_allocated=2)
                    ],
                ),
            )
            self.created_booking_ids.append(confirmed.id)

        # Natural-language dates in inspect_node update booking_draft & trip_context
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            insp = await inspect_node(
                {
                    "user_input": "Check 22 to 26 December for 2 guests",
                    "selected_stay": {"id": stay.id, "slug": stay.slug, "title": stay.title},
                    "trip_context": {"trip_id": "t-1", "destination": "Ladakh", "country": "India"},
                }
            )
            self.assertTrue(str(insp["booking_draft"]["check_in"]).endswith("-12-22"))
            self.assertTrue(str(insp["booking_draft"]["check_out"]).endswith("-12-26"))
            self.assertEqual(insp["trip_context"]["guests"], 2)
            self.assertTrue(insp["booking_draft"]["available"])

            # Changing guests in discover_node invalidates stale availability
            upd = await discover_node(
                {
                    **insp,
                    "user_input": "Make it 3 guests",
                }
            )
            self.assertIsNone(upd["booking_draft"]["available"])
            self.assertIsNone(upd["booking_draft"]["total_price"])
            self.assertEqual(upd["booking_draft"]["guests"], 3)

            # Confirmed booking draft is never mutated when dates change -> creates fresh draft
            confirmed_state = {
                "selected_stay": {"id": stay.id, "slug": stay.slug, "title": stay.title},
                "trip_context": {"trip_id": "t-1", "destination": "Ladakh", "country": "India"},
                "booking_draft": {
                    "stay_id": stay.id,
                    "stay_slug": stay.slug,
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "guests": 2,
                    "confirmed": True,
                    "booking_id": str(confirmed.id),
                    "idempotency_key": "lg-original-confirmed",
                },
            }
            next_ci = (ci + timedelta(days=10)).isoformat()
            next_co = (ci + timedelta(days=13)).isoformat()
            insp_new = await inspect_node(
                {
                    **confirmed_state,
                    "user_input": f"Check {next_ci} to {next_co}",
                }
            )
            self.assertFalse(insp_new["booking_draft"]["confirmed"])
            self.assertIsNone(insp_new["booking_draft"]["booking_id"])
            self.assertNotEqual(
                insp_new["booking_draft"]["idempotency_key"], "lg-original-confirmed"
            )

        # DB Booking record remains untouched
        async with AsyncSessionLocal() as db:
            db_row = (
                await db.execute(select(Booking).where(Booking.id == confirmed.id))
            ).scalar_one()
            self.assertEqual(db_row.check_in, ci)
            self.assertEqual(db_row.status, "confirmed")

    def test_backward_compatible_checkpoint_and_routing(self) -> None:
        legacy_state = {"trip_intake": {"destination": "Goa", "country": "India"}}
        ctx = _get_canonical_trip_context(legacy_state)
        self.assertEqual(ctx["destination"], "Goa")
        self.assertTrue(ctx["trip_id"])
        self.assertEqual(route_entry({"user_input": "Start a new trip"}), "discover")
        self.assertEqual(
            route_entry(
                {
                    "user_input": "22 to 26 December",
                    "selected_stay": {"id": "stay-07"},
                }
            ),
            "inspect",
        )

    async def test_guest_conflict_multiturn_resolution(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await discover_node(
                {
                    "user_input": "Plan a trip to Goa for 4 guests or 2 guests",
                    "trip_context": {"trip_id": "t-guest-conflict", "destination": "Goa", "country": "India"},
                }
            )
            self.assertEqual(t1["last_question_type"], "conflict_confirm")
            self.assertEqual(t1["pending_conflict"]["field"], "guests")
            self.assertEqual(t1["pending_conflict"]["options"], [4, 2])
            self.assertEqual(t1["trip_context"], t1["trip_intake"])
            self.assertEqual(t1["trip_context"], t1["search_filters"])

            self.assertEqual(route_entry({**t1, "user_input": "2"}), "discover")
            t2 = await discover_node({**t1, "user_input": "2"})
            self.assertIsNone(t2.get("pending_conflict"))
            self.assertEqual(t2["trip_context"]["guests"], 2)
            self.assertEqual(t2["trip_context"]["destination"], "Goa")
            self.assertEqual(t2["trip_context"], t2["trip_intake"])
            self.assertEqual(t2["trip_context"], t2["search_filters"])

    async def test_destination_conflict_multiturn_resolution(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await discover_node(
                {
                    "user_input": "Ladakh or Goa",
                    "trip_context": {"trip_id": "t-dest-conflict", "guests": 2},
                }
            )
            self.assertEqual(t1["last_question_type"], "conflict_confirm")
            self.assertEqual(t1["pending_conflict"]["field"], "destination")
            self.assertEqual(t1["pending_conflict"]["options"], ["Ladakh", "Goa"])

            t2 = await discover_node({**t1, "user_input": "Goa"})
            self.assertIsNone(t2.get("pending_conflict"))
            self.assertEqual(t2["trip_context"]["destination"], "Goa")
            self.assertEqual(t2["trip_context"]["country"], "India")
            self.assertEqual(t2["trip_context"]["guests"], 2)
            self.assertEqual(t2["trip_context"], t2["trip_intake"])
            self.assertEqual(t2["trip_context"], t2["search_filters"])

    async def test_invalid_conflict_response_preserves_pending_conflict(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await discover_node(
                {
                    "user_input": "4 guests or 2 guests",
                    "trip_context": {"trip_id": "t-invalid-conflict", "destination": "Goa", "country": "India"},
                }
            )
            t2 = await discover_node({**t1, "user_input": "99"})
            self.assertEqual(t2["last_question_type"], "conflict_confirm")
            self.assertEqual(t2["pending_conflict"], t1["pending_conflict"])
            self.assertEqual(t2["trip_context"], t2["trip_intake"])
            self.assertEqual(t2["trip_context"], t2["search_filters"])

            # Explicit rejection clears pending_conflict
            t3 = await discover_node({**t2, "user_input": "cancel"})
            self.assertIsNone(t3["pending_conflict"])

    async def test_early_return_paths_keep_canonical_state_synchronized(self) -> None:
        base_ctx = {"trip_id": "t-early", "destination": "Goa", "country": "India"}
        conflict = {"field": "guests", "options": [4, 2], "prompt": "4 or 2?"}
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # 1. budget + "no"
            r1 = await discover_node(
                {
                    "user_input": "no",
                    "last_question_type": "budget",
                    "trip_context": dict(base_ctx),
                    "pending_conflict": conflict,
                }
            )
            self.assertEqual(r1["trip_context"], r1["trip_intake"])
            self.assertEqual(r1["trip_context"], r1["search_filters"])
            self.assertTrue(r1["trip_context"]["budget_flexible"])
            self.assertNotIn("pending_conflict", r1)

            # 2. date_error
            r2 = await discover_node(
                {
                    "user_input": "2020-01-10 to 2020-01-05",
                    "trip_context": dict(base_ctx),
                }
            )
            self.assertEqual(r2["last_question_type"], "dates")
            self.assertEqual(r2["trip_context"], r2["trip_intake"])
            self.assertEqual(r2["trip_context"], r2["search_filters"])

            # 3. budget_ambiguous_amount
            r3 = await discover_node(
                {
                    "user_input": "165",
                    "last_question_type": "budget",
                    "trip_context": dict(base_ctx),
                }
            )
            self.assertEqual(r3["last_question_type"], "budget")
            self.assertEqual(r3["trip_context"], r3["trip_intake"])
            self.assertEqual(r3["trip_context"], r3["search_filters"])

            # 4. not has_enough_for_search
            r4 = await discover_node(
                {
                    "user_input": "2 guests",
                    "trip_context": {"trip_id": "t-early-2"},
                }
            )
            self.assertEqual(r4["trip_context"]["guests"], 2)
            self.assertEqual(r4["trip_context"], r4["trip_intake"])
            self.assertEqual(r4["trip_context"], r4["search_filters"])

            # 5. wants_another_option with no candidates
            r5 = await discover_node(
                {
                    "user_input": "Show me another option in Atlantis",
                    "trip_context": dict(base_ctx),
                }
            )
            self.assertEqual(r5["trip_context"], r5["trip_intake"])
            self.assertEqual(r5["trip_context"], r5["search_filters"])

    async def test_postgres_checkpointer_roundtrip_preserves_context_and_conflict(self) -> None:
        thread_id = f"test-phase1-{uuid.uuid4()}"
        config = {"configurable": {"thread_id": thread_id}}
        await init_agent_runtime()
        try:
            graph = get_compiled_graph()
            with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
                await graph.ainvoke(
                    {"user_input": "I want a trip to Goa for 3 guests"},
                    config=config,
                )
                s1 = (await graph.aget_state(config)).values
                self.assertEqual(s1["trip_context"]["destination"], "Goa")
                self.assertEqual(s1["trip_context"]["guests"], 3)

                await graph.ainvoke(
                    {"user_input": "Ladakh or Goa"},
                    config=config,
                )
                s2 = (await graph.aget_state(config)).values
                self.assertEqual(s2["pending_conflict"]["field"], "destination")
                self.assertEqual(s2["last_question_type"], "conflict_confirm")
                self.assertEqual(s2["trip_context"]["guests"], 3)

                await graph.ainvoke(
                    {"user_input": "Goa"},
                    config=config,
                )
                s3 = (await graph.aget_state(config)).values
                self.assertIsNone(s3.get("pending_conflict"))
                self.assertEqual(s3["trip_context"]["destination"], "Goa")
                self.assertEqual(s3["trip_context"]["guests"], 3)
                self.assertEqual(s3["trip_context"], s3["trip_intake"])
                self.assertEqual(s3["trip_context"], s3["search_filters"])
        finally:
            await close_agent_runtime()
            async with AsyncSessionLocal() as db:
                for table in ("checkpoint_writes", "checkpoint_blobs", "checkpoints"):
                    await db.execute(
                        text(f"DELETE FROM {table} WHERE thread_id = :tid"),
                        {"tid": thread_id},
                    )
                await db.commit()
