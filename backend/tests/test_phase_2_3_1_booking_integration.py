"""Phase 2.3.1 real PostgreSQL integration & concurrency tests for shared booking engine in LangGraph."""

import asyncio
from datetime import date
import unittest
import uuid

import httpx
from sqlalchemy import select, text

from app.agent.nodes import inspect_node
from app.core.security import hash_capability_token
from app.db.models import Booking, BookingRoom, RoomType
from app.db.session import AsyncSessionLocal, engine


class Phase231BookingIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.test_rt_ids = ["rt-test-p231-deluxe", "rt-test-p231-family"]
        self.stay_id = "stay-03"
        self.stay_slug = "rishikesh-ganga-cliff-pavilion"

        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM bookings WHERE guest_email LIKE 'p231%@example.com'")
            )
            await db.execute(
                text("DELETE FROM booking_rooms WHERE room_type_id = ANY(:ids)"),
                {"ids": self.test_rt_ids},
            )
            await db.execute(
                text("DELETE FROM room_types WHERE id = ANY(:ids)"),
                {"ids": self.test_rt_ids},
            )
            await db.commit()

            db.add_all(
                [
                    RoomType(
                        id="rt-test-p231-deluxe",
                        stay_id=self.stay_id,
                        slug="p231-deluxe-room",
                        name="Deluxe Room",
                        description="Test deluxe",
                        max_guests=2,
                        total_units=3,
                        price_per_night=120,
                        is_entire_property=False,
                    ),
                    RoomType(
                        id="rt-test-p231-family",
                        stay_id=self.stay_id,
                        slug="p231-family-room",
                        name="Family Room",
                        description="Test family",
                        max_guests=4,
                        total_units=1,
                        price_per_night=210,
                        is_entire_property=False,
                    ),
                ]
            )
            await db.commit()

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM bookings WHERE guest_email LIKE 'p231%@example.com'")
            )
            await db.execute(
                text("DELETE FROM room_types WHERE id = ANY(:ids)"),
                {"ids": self.test_rt_ids},
            )
            await db.commit()
        await engine.dispose()

    async def test_1_and_2_and_6_langgraph_confirmation_and_idempotency(self) -> None:
        # Step 1: Inspect for 5 guests -> 1x Family Room + 1x Deluxe Room ($330/night * 2 + 45 + 53 = $758)
        insp = await inspect_node(
            {
                "thread_id": "p231-ok",
                "user_input": f"Inspect {self.stay_slug}",
                "action": "select_stay",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "check_in": "2027-08-10",
                        "check_out": "2027-08-12",
                        "guests": 5,
                    },
                },
                "messages": [],
            }
        )
        draft = insp["booking_draft"]
        self.assertFalse(draft["confirmed"])
        self.assertEqual(draft["total_price"], 758)
        self.assertTrue(draft["idempotency_key"].startswith("lg-"))

        # Step 2: Confirm via LangGraph inspect_node -> creates 1 Booking + 2 BookingRoom rows
        conf = await inspect_node(
            {
                "thread_id": "p231-ok",
                "user_input": "Confirm booking",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "guest_name": "Alice Rao",
                        "guest_email": "p231-alice@example.com",
                    },
                },
                "selected_stay": insp["selected_stay"],
                "booking_draft": draft,
                "messages": [],
            }
        )
        bd = conf["booking_draft"]
        self.assertTrue(bd["confirmed"])
        self.assertIsNotNone(bd["booking_id"])
        self.assertEqual(bd["total_price"], 758)

        # Verify DB rows
        async with AsyncSessionLocal() as db:
            b = (
                await db.execute(select(Booking).where(Booking.id == uuid.UUID(bd["booking_id"])))
            ).scalar_one()
            brs = (
                await db.execute(select(BookingRoom).where(BookingRoom.booking_id == b.id))
            ).scalars().all()
            self.assertEqual(
                b.idempotency_key_hash,
                hash_capability_token(draft["idempotency_key"]),
            )
            self.assertEqual(len(brs), 2)

        # Step 3: Retry with same idempotency_key and payload -> returns exact same booking_id
        retry = await inspect_node(
            {
                "thread_id": "p231-ok",
                "user_input": "Confirm booking again",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "guest_name": "Alice Rao",
                        "guest_email": "p231-alice@example.com",
                        "idempotency_key": draft["idempotency_key"],
                    },
                },
                "selected_stay": insp["selected_stay"],
                "booking_draft": draft,
                "messages": [],
            }
        )
        self.assertEqual(retry["booking_draft"]["booking_id"], bd["booking_id"])

        # Step 4: Same idempotency_key with changed payload -> conflict, no second booking
        mismatch = await inspect_node(
            {
                "thread_id": "p231-ok",
                "user_input": "Confirm with changed email",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "guest_name": "Alice Rao",
                        "guest_email": "p231-different@example.com",
                        "idempotency_key": draft["idempotency_key"],
                    },
                },
                "selected_stay": insp["selected_stay"],
                "booking_draft": draft,
                "messages": [],
            }
        )
        self.assertFalse(mismatch["booking_draft"]["confirmed"])
        self.assertIn("different booking payload", mismatch["assistant_reply"])

    async def test_3_and_4_and_11_stale_room_selection_no_silent_substitution(self) -> None:
        insp = await inspect_node(
            {
                "thread_id": "p231-stale",
                "user_input": f"Inspect {self.stay_slug}",
                "action": "select_stay",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "check_in": "2027-09-10",
                        "check_out": "2027-09-12",
                        "guests": 5,
                    },
                },
                "messages": [],
            }
        )
        draft = insp["booking_draft"]
        self.assertEqual(
            {r["room_type_id"] for r in draft["room_selections"]},
            {"rt-test-p231-family", "rt-test-p231-deluxe"},
        )

        # Another guest books the only Family Room via REST API before user confirms
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            r_take = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": self.stay_slug,
                    "guest_name": "Snatcher",
                    "guest_email": "p231-snatch@example.com",
                    "check_in": "2027-09-10",
                    "check_out": "2027-09-12",
                    "guests": 4,
                    "room_selections": [
                        {"room_type_id": "rt-test-p231-family", "units": 1, "guests_allocated": 4}
                    ],
                },
            )
            self.assertEqual(r_take.status_code, 201)

        # User confirms stale draft -> MUST fail with conflict, NOT silently substitute 3x Deluxe Room!
        conf = await inspect_node(
            {
                "thread_id": "p231-stale",
                "user_input": "Confirm booking",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "guest_name": "Bob",
                        "guest_email": "p231-bob@example.com",
                    },
                },
                "selected_stay": insp["selected_stay"],
                "booking_draft": draft,
                "messages": [],
            }
        )
        self.assertFalse(conf["booking_draft"]["confirmed"])
        self.assertFalse(conf["booking_draft"]["available"])
        self.assertIn("Insufficient availability", conf["assistant_reply"])

    async def test_5_price_change_requires_renewed_confirmation(self) -> None:
        insp = await inspect_node(
            {
                "thread_id": "p231-price",
                "user_input": f"Inspect {self.stay_slug}",
                "action": "select_stay",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "check_in": "2027-10-10",
                        "check_out": "2027-10-12",
                        "guests": 2,
                    },
                },
                "messages": [],
            }
        )
        draft = insp["booking_draft"]
        old_total = draft["total_price"]

        # Admin raises Deluxe Room price from 120 -> 150 after inspection
        async with AsyncSessionLocal() as db:
            await db.execute(
                text("UPDATE room_types SET price_per_night = 150 WHERE id = 'rt-test-p231-deluxe'")
            )
            await db.commit()

        # First confirm attempt rejects with updated price and leaves confirmed=False
        conf1 = await inspect_node(
            {
                "thread_id": "p231-price",
                "user_input": "Confirm booking",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "guest_name": "Cara",
                        "guest_email": "p231-cara@example.com",
                    },
                },
                "selected_stay": insp["selected_stay"],
                "booking_draft": draft,
                "messages": [],
            }
        )
        self.assertFalse(conf1["booking_draft"]["confirmed"])
        self.assertIn("pricing changed", conf1["assistant_reply"].lower())
        self.assertNotEqual(conf1["booking_draft"]["total_price"], old_total)

        # User explicitly confirms at the updated price -> succeeds!
        conf2 = await inspect_node(
            {
                "thread_id": "p231-price",
                "user_input": "Confirm updated price",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "guest_name": "Cara",
                        "guest_email": "p231-cara@example.com",
                    },
                },
                "selected_stay": insp["selected_stay"],
                "booking_draft": conf1["booking_draft"],
                "messages": [],
            }
        )
        self.assertTrue(conf2["booking_draft"]["confirmed"])
        self.assertEqual(conf2["booking_draft"]["total_price"], conf1["booking_draft"]["total_price"])

    async def test_8_and_9_concurrent_duplicate_confirmations_and_last_unit(self) -> None:
        # 8. Concurrent duplicate confirmations with same idempotency_key create only 1 booking
        idem_key = f"lg-conc-{uuid.uuid4().hex[:8]}"
        base_state = {
            "thread_id": "p231-conc",
            "user_input": "Confirm booking",
            "action": "confirm_booking",
            "action_payload": {
                "stay_slug": self.stay_slug,
                "booking_params": {
                    "check_in": "2027-11-20",
                    "check_out": "2027-11-22",
                    "guests": 4,
                    "guest_name": "Dan",
                    "guest_email": "p231-dan@example.com",
                    "idempotency_key": idem_key,
                    "room_selections": [
                        {"room_type_id": "rt-test-p231-family", "units": 1, "guests_allocated": 4}
                    ],
                },
            },
            "messages": [],
        }
        r1, r2 = await asyncio.gather(inspect_node(base_state), inspect_node(base_state))
        self.assertTrue(r1["booking_draft"]["confirmed"])
        self.assertTrue(r2["booking_draft"]["confirmed"])
        self.assertEqual(r1["booking_draft"]["booking_id"], r2["booking_draft"]["booking_id"])

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(
                    select(Booking).where(
                        Booking.idempotency_key_hash == hash_capability_token(idem_key)
                    )
                )
            ).scalars().all()
            self.assertEqual(len(rows), 1)

        # 9. Concurrent last-unit attempt via LangGraph vs REST API on fresh dates
        lg_last = {
            "thread_id": "p231-last",
            "user_input": "Confirm last family room",
            "action": "confirm_booking",
            "action_payload": {
                "stay_slug": self.stay_slug,
                "booking_params": {
                    "check_in": "2027-12-05",
                    "check_out": "2027-12-07",
                    "guests": 4,
                    "guest_name": "Eve LG",
                    "guest_email": "p231-eve@example.com",
                    "room_selections": [
                        {"room_type_id": "rt-test-p231-family", "units": 1, "guests_allocated": 4}
                    ],
                },
            },
            "messages": [],
        }
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            res_lg, res_api = await asyncio.gather(
                inspect_node(lg_last),
                client.post(
                    "/api/bookings",
                    json={
                        "stay_slug": self.stay_slug,
                        "guest_name": "Eve REST",
                        "guest_email": "p231-eve2@example.com",
                        "check_in": "2027-12-05",
                        "check_out": "2027-12-07",
                        "guests": 4,
                        "room_selections": [
                            {"room_type_id": "rt-test-p231-family", "units": 1, "guests_allocated": 4}
                        ],
                    },
                ),
            )
        lg_won = res_lg["booking_draft"]["confirmed"]
        api_won = res_api.status_code == 201
        self.assertNotEqual(lg_won, api_won)

    async def test_10_invalid_guest_name_or_email_cannot_book(self) -> None:
        bad = await inspect_node(
            {
                "thread_id": "p231-bad",
                "user_input": "Confirm booking",
                "action": "confirm_booking",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "check_in": "2027-12-10",
                        "check_out": "2027-12-12",
                        "guests": 2,
                        "guest_name": "   ",
                        "guest_email": "not-an-email",
                    },
                },
                "messages": [],
            }
        )
        self.assertFalse(bad["booking_draft"]["confirmed"])
        self.assertIsNone(bad["booking_draft"]["booking_id"])


if __name__ == "__main__":
    unittest.main()
