"""Phase 2 tests: Itinerary draft/modify lifecycle, explicit approval, idempotency, and trip isolation."""

import asyncio
from datetime import date, datetime, timedelta, timezone
import unittest
import uuid
from unittest.mock import AsyncMock, patch

from sqlalchemy import delete, select, text

from app.agent.checkpointer import close_agent_runtime, get_compiled_graph, init_agent_runtime
from app.agent.nodes import (
    _classify_itinerary_review_reply,
    discover_node,
    email_node,
    inspect_node,
    plan_node,
    route_entry,
)
from app.core.security import hash_capability_token
from app.db.models import AgentThread, Booking, Itinerary, Stay, User
from app.db.session import AsyncSessionLocal, engine


class Phase2ItineraryLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_thread_ids: list[str] = []
        self.created_booking_ids: list[uuid.UUID] = []
        self.created_user_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            if self.created_thread_ids:
                await db.execute(
                    delete(Itinerary).where(Itinerary.thread_id.in_(self.created_thread_ids))
                )
                await db.execute(
                    delete(AgentThread).where(AgentThread.thread_id.in_(self.created_thread_ids))
                )
                for tid in self.created_thread_ids:
                    for table in ("checkpoint_writes", "checkpoint_blobs", "checkpoints"):
                        await db.execute(
                            text(f"DELETE FROM {table} WHERE thread_id = :tid"),
                            {"tid": tid},
                        )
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

    async def _load_two_stays(self) -> tuple[dict, dict]:
        async with AsyncSessionLocal() as db:
            stays = (await db.execute(select(Stay).limit(2))).scalars().all()
            self.assertGreaterEqual(len(stays), 2)
            return (
                {
                    "id": stays[0].id,
                    "slug": stays[0].slug,
                    "title": stays[0].title,
                    "location": stays[0].location,
                    "category": stays[0].category,
                    "price_per_night": stays[0].price_per_night,
                    "max_guests": stays[0].max_guests,
                    "amenities": stays[0].amenities,
                    "suggested_activities": stays[0].suggested_activities,
                    "check_in_out": stays[0].check_in_out,
                },
                {
                    "id": stays[1].id,
                    "slug": stays[1].slug,
                    "title": stays[1].title,
                    "location": stays[1].location,
                    "category": stays[1].category,
                    "price_per_night": stays[1].price_per_night,
                    "max_guests": stays[1].max_guests,
                    "amenities": stays[1].amenities,
                    "suggested_activities": stays[1].suggested_activities,
                    "check_in_out": stays[1].check_in_out,
                },
            )

    async def test_1_generation_writes_zero_db_rows_and_sets_draft(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-gen-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            res = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {
                        "trip_id": "trip-gen-1",
                        "destination": "Goa",
                        "check_in": "2027-01-10",
                        "check_out": "2027-01-13",
                        "guests": 2,
                        "duration_days": 3,
                    },
                }
            )

        itin = res["itinerary"]
        self.assertEqual(itin["status"], "draft")
        self.assertEqual(itin["trip_id"], "trip-gen-1")
        self.assertIsNone(itin["saved_itinerary_id"])
        self.assertEqual(len(itin["days"]), 3)
        self.assertEqual(res["last_question_type"], "itinerary_review")

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 0)

    async def test_2_ambiguous_replies_never_save(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-ambig-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            draft_res = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-ambig", "guests": 2},
                }
            )

            for reply_text in ("okay", "looks good", "nice", "continue", "yes"):
                self.assertEqual(
                    route_entry({**draft_res, "user_input": reply_text}),
                    "plan",
                )
                r = await plan_node({**draft_res, "user_input": reply_text})
                self.assertEqual(r["itinerary"]["status"], "draft")
                self.assertEqual(r["last_question_type"], "itinerary_review")

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 0)

    async def test_3_day_specific_modification_preserves_unaffected_days(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-mod-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-mod", "guests": 2},
                }
            )
            day1_before = dict(t1["itinerary"]["days"][0])
            day2_morning_before = t1["itinerary"]["days"][1]["morning"]
            day3_before = dict(t1["itinerary"]["days"][2])

            t2 = await plan_node(
                {
                    **t1,
                    "user_input": "Replace Day 2 dinner with a coastal seafood restaurant",
                }
            )
            self.assertEqual(t2["itinerary"]["status"], "modified")
            self.assertEqual(t2["itinerary"]["version"], 2)
            self.assertEqual(len(t2["itinerary"]["days"]), 3)
            self.assertEqual(t2["itinerary"]["days"][0], day1_before)
            self.assertEqual(t2["itinerary"]["days"][2], day3_before)
            self.assertEqual(t2["itinerary"]["days"][1]["morning"], day2_morning_before)
            self.assertIn("coastal seafood restaurant", t2["itinerary"]["days"][1]["evening"].lower())

            # Swap Day 1 and Day 3 preserves all 3 days without truncation
            t3 = await plan_node(
                {
                    **t2,
                    "user_input": "Swap day 1 and day 3",
                }
            )
            self.assertEqual(len(t3["itinerary"]["days"]), 3)
            self.assertEqual(t3["itinerary"]["days"][0]["title"], day3_before["title"])
            self.assertEqual(t3["itinerary"]["days"][2]["title"], day1_before["title"])

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 0)

    async def test_4_reject_then_modify_then_explicit_save(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-rej-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-rej", "guests": 2},
                }
            )
            t2 = await plan_node({**t1, "user_input": "don't save"})
            self.assertEqual(t2["itinerary"]["status"], "draft")
            self.assertIsNone(t2["last_question_type"])

            t3 = await plan_node({**t2, "user_input": "Change Day 2 morning to yoga"})
            self.assertEqual(t3["itinerary"]["status"], "modified")
            self.assertEqual(t3["last_question_type"], "itinerary_review")

            self.assertEqual(route_entry({**t3, "user_input": "save it"}), "plan")
            t4 = await plan_node({**t3, "thread_id": tid, "user_input": "save it"})
            self.assertEqual(t4["itinerary"]["status"], "approved")
            self.assertIsNotNone(t4["itinerary"]["saved_itinerary_id"])

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 1)
            self.assertEqual(str(rows[0].id), t4["itinerary"]["saved_itinerary_id"])

    async def test_5_duplicate_approval_is_idempotent(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-dup-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-dup", "guests": 2},
                }
            )
            idem_key = f"ui-dup-key-{uuid.uuid4()}"
            a1 = await plan_node(
                {
                    **t1,
                    "thread_id": tid,
                    "user_input": "Approve",
                    "action": "approve_itinerary",
                    "action_payload": {"idempotency_key": idem_key},
                }
            )
            a2 = await plan_node(
                {
                    **a1,
                    "thread_id": tid,
                    "user_input": "Approve",
                    "action": "approve_itinerary",
                    "action_payload": {"idempotency_key": idem_key},
                }
            )
            self.assertIsNotNone(a1["itinerary"]["saved_itinerary_id"])
            self.assertEqual(
                a1["itinerary"]["saved_itinerary_id"],
                a2["itinerary"]["saved_itinerary_id"],
            )

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 1)

    async def test_6_stale_detection_and_saved_reapproval_protection(self) -> None:
        stay1, stay2 = await self._load_two_stays()
        tid = f"test-p2-stale-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        ci1 = (date.today() + timedelta(days=30)).isoformat()
        co1 = (date.today() + timedelta(days=33)).isoformat()
        ci2 = (date.today() + timedelta(days=40)).isoformat()
        co2 = (date.today() + timedelta(days=44)).isoformat()

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1 = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {
                        "trip_id": "trip-stale",
                        "check_in": ci1,
                        "check_out": co1,
                        "guests": 2,
                    },
                }
            )
            saved = await plan_node({**t1, "user_input": "save it"})
            saved_id = saved["itinerary"]["saved_itinerary_id"]
            original_day2_ev = saved["itinerary"]["days"][1]["evening"]

            # Modify saved itinerary -> needs_reapproval=True, DB untouched
            mod = await plan_node(
                {**saved, "user_input": "Change Day 2 evening to sunset walk"}
            )
            self.assertEqual(mod["itinerary"]["status"], "modified")
            self.assertTrue(mod["itinerary"]["needs_reapproval"])
            async with AsyncSessionLocal() as db:
                db_row = (
                    await db.execute(select(Itinerary).where(Itinerary.id == uuid.UUID(saved_id)))
                ).scalar_one()
                self.assertEqual(db_row.days[1]["evening"], original_day2_ev)

            # Changing dates in inspect_node marks itinerary stale and blocks approval
            insp = await inspect_node(
                {
                    **saved,
                    "user_input": f"Check {ci2} to {co2}",
                    "action_payload": {"stay_slug": stay1["slug"], "booking_params": {"check_in": ci2, "check_out": co2, "guests": 2}},
                }
            )
            self.assertEqual(insp["itinerary"]["status"], "stale")

            blocked = await plan_node(
                {**insp, "user_input": "Approve", "action": "approve_itinerary"}
            )
            self.assertEqual(blocked["itinerary"]["status"], "stale")

            # Changing stay also marks itinerary stale
            stale_stay = await inspect_node(
                {
                    **saved,
                    "user_input": "Select other stay",
                    "action": "select_stay",
                    "action_payload": {"stay_slug": stay2["slug"]},
                }
            )
            self.assertEqual(stale_stay["itinerary"]["status"], "stale")

    async def test_7_two_trips_same_thread_remain_independent(self) -> None:
        stay1, stay2 = await self._load_two_stays()
        tid = f"test-p2-twotrips-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1_gen = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-A", "guests": 2},
                }
            )
            t1_save = await plan_node({**t1_gen, "thread_id": tid, "user_input": "save it"})

            reset_state = await discover_node(
                {**t1_save, "thread_id": tid, "user_input": "Start a new trip"}
            )
            self.assertIsNone(reset_state["itinerary"])
            self.assertNotEqual(reset_state["trip_context"]["trip_id"], "trip-A")

            t2_gen = await plan_node(
                {
                    **reset_state,
                    "thread_id": tid,
                    "user_input": "Plan a 2-day itinerary",
                    "selected_stay": stay2,
                }
            )
            t2_save = await plan_node({**t2_gen, "thread_id": tid, "user_input": "save it"})

            self.assertNotEqual(
                t1_save["itinerary"]["saved_itinerary_id"],
                t2_save["itinerary"]["saved_itinerary_id"],
            )

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 2)
            self.assertEqual({r.stay_id for r in rows}, {stay1["id"], stay2["id"]})

    async def test_8_postgres_checkpointer_roundtrip_pending_approval(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-pg-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)
        config = {"configurable": {"thread_id": tid}}

        await init_agent_runtime()
        try:
            graph = get_compiled_graph()
            with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
                await graph.ainvoke(
                    {
                        "thread_id": tid,
                        "user_input": "Plan a 3-day itinerary",
                        "selected_stay": stay1,
                        "trip_context": {"trip_id": "trip-pg-1", "guests": 2},
                    },
                    config=config,
                )
                s1 = (await graph.aget_state(config)).values
                self.assertEqual(s1["itinerary"]["status"], "draft")
                self.assertEqual(s1["last_question_type"], "itinerary_review")

                # Ambiguous reply from persisted checkpoint does NOT save
                await graph.ainvoke({"user_input": "looks good"}, config=config)
                s2 = (await graph.aget_state(config)).values
                self.assertEqual(s2["itinerary"]["status"], "draft")

                # Explicit save from persisted checkpoint persists once
                await graph.ainvoke({"user_input": "save it"}, config=config)
                s3 = (await graph.aget_state(config)).values
                self.assertEqual(s3["itinerary"]["status"], "approved")
                self.assertIsNotNone(s3["itinerary"]["saved_itinerary_id"])
        finally:
            await close_agent_runtime()

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 1)

    async def test_9_ownership_guest_security_and_legacy_checkpoint(self) -> None:
        stay1, _ = await self._load_two_stays()
        owner_id = uuid.uuid4()
        other_user_id = uuid.uuid4()
        self.created_user_ids.extend([owner_id, other_user_id])

        owner_tid = f"test-p2-own-{uuid.uuid4()}"
        guest_tid = f"test-p2-guest-{uuid.uuid4()}"
        self.created_thread_ids.extend([owner_tid, guest_tid])

        other_booking_id = uuid.uuid4()
        self.created_booking_ids.append(other_booking_id)

        async with AsyncSessionLocal() as db:
            db.add(
                User(
                    id=owner_id,
                    email=f"owner-{owner_id}@example.com",
                    password_hash="argon2-placeholder",
                    full_name="Owner User",
                    email_verified=True,
                )
            )
            db.add(
                User(
                    id=other_user_id,
                    email=f"other-{other_user_id}@example.com",
                    password_hash="argon2-placeholder",
                    full_name="Other User",
                    email_verified=True,
                )
            )
            await db.flush()
            db.add(
                Booking(
                    id=other_booking_id,
                    stay_id=stay1["id"],
                    user_id=other_user_id,
                    guest_name="Other",
                    guest_email="other@example.com",
                    check_in=date.today() + timedelta(days=20),
                    check_out=date.today() + timedelta(days=22),
                    guests=2,
                    nights=2,
                    total_price=300,
                    status="confirmed",
                    idempotency_key=f"idem-{other_booking_id}",
                )
            )
            db.add(
                AgentThread(
                    thread_id=owner_tid,
                    user_id=owner_id,
                    owner_token_hash=hash_capability_token("owner-token-123456"),
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                )
            )
            db.add(
                AgentThread(
                    thread_id=guest_tid,
                    user_id=None,
                    owner_token_hash=hash_capability_token("guest-token-123456"),
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                )
            )
            await db.commit()
        await engine.dispose()

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            # Authenticated thread binds Itinerary.user_id to owner_id
            own_res = await plan_node(
                {
                    "thread_id": owner_tid,
                    "user_input": "Approve",
                    "action": "approve_itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-own", "guests": 2},
                    "itinerary": {
                        "stay_id": stay1["id"],
                        "stay_title": stay1["title"],
                        "location": stay1["location"],
                        "days": [{"day": 1, "title": "D1", "morning": "M", "afternoon": "A", "evening": "E"}],
                        "estimated_budget": 300,
                    },
                }
            )
            # Legacy checkpoint without status/trip_id works and binds owner_id
            self.assertEqual(own_res["itinerary"]["status"], "approved")

            # Guest thread cannot link to another user's booking_id
            guest_res = await plan_node(
                {
                    "thread_id": guest_tid,
                    "user_input": "Approve",
                    "action": "approve_itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-guest", "guests": 2},
                    "booking_draft": {"booking_id": str(other_booking_id)},
                    "itinerary": {
                        "trip_id": "trip-guest",
                        "stay_id": stay1["id"],
                        "stay_title": stay1["title"],
                        "location": stay1["location"],
                        "days": [{"day": 1, "title": "D1", "morning": "M", "afternoon": "A", "evening": "E"}],
                        "estimated_budget": 300,
                        "status": "draft",
                    },
                }
            )
            self.assertEqual(guest_res["itinerary"]["status"], "approved")

        async with AsyncSessionLocal() as db:
            own_row = (
                await db.execute(
                    select(Itinerary).where(Itinerary.id == uuid.UUID(own_res["itinerary"]["saved_itinerary_id"]))
                )
            ).scalar_one()
            self.assertEqual(own_row.user_id, owner_id)

            guest_row = (
                await db.execute(
                    select(Itinerary).where(Itinerary.id == uuid.UUID(guest_res["itinerary"]["saved_itinerary_id"]))
                )
            ).scalar_one()
            self.assertIsNone(guest_row.user_id)
            self.assertIsNone(guest_row.booking_id)

        # Classifier sanity check
        self.assertEqual(_classify_itinerary_review_reply("okay"), "ambiguous")
        self.assertEqual(_classify_itinerary_review_reply("looks good"), "ambiguous")
        self.assertEqual(_classify_itinerary_review_reply("save it"), "approve")
        self.assertEqual(_classify_itinerary_review_reply("don't save"), "reject")

    async def test_10_concurrent_duplicate_approval_requests_resolve_safely(self) -> None:
        stay1, _ = await self._load_two_stays()
        tid = f"test-p2-conc-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            draft = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-conc-1", "guests": 2},
                }
            )
            idem_key = f"conc-key-{uuid.uuid4()}"
            req_state = {
                **draft,
                "thread_id": tid,
                "user_input": "Approve",
                "action": "approve_itinerary",
                "action_payload": {"idempotency_key": idem_key},
            }
            r1, r2 = await asyncio.gather(
                plan_node(dict(req_state)),
                plan_node(dict(req_state)),
            )

        self.assertEqual(r1["itinerary"]["status"], "approved")
        self.assertEqual(r2["itinerary"]["status"], "approved")
        self.assertIsNotNone(r1["itinerary"]["saved_itinerary_id"])
        self.assertEqual(
            r1["itinerary"]["saved_itinerary_id"],
            r2["itinerary"]["saved_itinerary_id"],
        )

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(select(Itinerary).where(Itinerary.thread_id == tid))
            ).scalars().all()
            self.assertEqual(len(rows), 1)

    async def test_11_emailing_unsaved_draft_does_not_mark_prior_saved_itinerary_emailed(self) -> None:
        stay1, stay2 = await self._load_two_stays()
        tid = f"test-p2-emailiso-{uuid.uuid4()}"
        self.created_thread_ids.append(tid)

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            t1_gen = await plan_node(
                {
                    "thread_id": tid,
                    "user_input": "Plan a 3-day itinerary",
                    "selected_stay": stay1,
                    "trip_context": {"trip_id": "trip-email-1", "guests": 2},
                }
            )
            t1_save = await plan_node({**t1_gen, "thread_id": tid, "user_input": "save it"})
            t1_id = uuid.UUID(t1_save["itinerary"]["saved_itinerary_id"])

            reset_state = await discover_node(
                {**t1_save, "thread_id": tid, "user_input": "Start a new trip"}
            )
            t2_draft = await plan_node(
                {
                    **reset_state,
                    "thread_id": tid,
                    "user_input": "Plan a 2-day itinerary",
                    "selected_stay": stay2,
                }
            )
            self.assertIsNone(t2_draft["itinerary"]["saved_itinerary_id"])

            with patch(
                "app.services.dossier_service.send_travel_dossier_email",
                new=AsyncMock(return_value={"delivered": True, "provider_message_id": "re_test"}),
            ):
                em_res = await email_node(
                    {
                        **t2_draft,
                        "thread_id": tid,
                        "user_input": "Send to guest@example.com",
                        "action_payload": {"recipient_email": "guest@example.com"},
                    }
                )
                self.assertTrue(em_res["email_status"]["sent"])

        async with AsyncSessionLocal() as db:
            t1_row = (
                await db.execute(select(Itinerary).where(Itinerary.id == t1_id))
            ).scalar_one()
            self.assertFalse(t1_row.email_sent)
