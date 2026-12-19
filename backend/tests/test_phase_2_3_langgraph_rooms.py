"""Phase 2.3 real PostgreSQL integration tests for LangGraph room-aware discovery & inspection."""

from datetime import date
import unittest
import uuid
from unittest.mock import AsyncMock, patch

from sqlalchemy import text

from app.agent.nodes import discover_node, inspect_node
from app.db.models import Booking, BookingRoom, RoomType
from app.db.session import AsyncSessionLocal, engine
from app.services.room_inventory import find_room_combinations


class Phase23LangGraphRoomsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.test_rt_ids = ["rt-test-p23-deluxe", "rt-test-p23-family"]
        self.stay_id = "stay-03"
        self.stay_slug = "south-goa-sunset-cove-sanctuary"

        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM bookings WHERE guest_email LIKE 'p23%@example.com'")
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

            # Deluxe Room: cap 2, inv 3, $120; Family Room: cap 4, inv 2, $210
            db.add_all(
                [
                    RoomType(
                        id="rt-test-p23-deluxe",
                        stay_id=self.stay_id,
                        slug="p23-deluxe-room",
                        name="Deluxe Room",
                        description="Test deluxe",
                        max_guests=2,
                        total_units=3,
                        price_per_night=120,
                        is_entire_property=False,
                    ),
                    RoomType(
                        id="rt-test-p23-family",
                        stay_id=self.stay_id,
                        slug="p23-family-room",
                        name="Family Room",
                        description="Test family",
                        max_guests=4,
                        total_units=2,
                        price_per_night=210,
                        is_entire_property=False,
                    ),
                ]
            )
            await db.commit()

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM bookings WHERE guest_email LIKE 'p23%@example.com'")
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
        await engine.dispose()

    def test_1_combination_solver_deluxe_and_family_for_5_guests(self) -> None:
        avail = [
            {
                "room_type_id": "rt-test-p23-deluxe",
                "name": "Deluxe Room",
                "is_entire_property": False,
                "max_guests": 2,
                "available_units": 3,
                "price_per_night": 120,
            },
            {
                "room_type_id": "rt-test-p23-family",
                "name": "Family Room",
                "is_entire_property": False,
                "max_guests": 4,
                "available_units": 2,
                "price_per_night": 210,
            },
        ]
        combos = find_room_combinations(avail, guests=5, limit=5)
        labels = [c["label"] for c in combos]
        self.assertIn("1x Family Room + 1x Deluxe Room", labels)
        self.assertIn("3x Deluxe Room", labels)
        # Cheapest valid is 1x Family ($210) + 1x Deluxe ($120) = $330/night
        self.assertEqual(combos[0]["label"], "1x Family Room + 1x Deluxe Room")
        self.assertEqual(combos[0]["total_nightly_rate"], 330)
        self.assertEqual(
            sum(l["guests_allocated"] for l in combos[0]["room_selections"]),
            5,
        )

    async def test_2_discover_and_inspect_5_guests_in_goa_and_no_premature_booking(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            d_res = await discover_node(
                {
                    "thread_id": "p23-goa-5",
                    "user_input": "Beach trip in Goa from 2027-07-10 to 2027-07-12 for 5 guests",
                    "messages": [],
                    "trip_intake": {},
                    "candidate_stays": [],
                }
            )
        self.assertEqual(len(d_res["candidate_stays"]), 1)
        stay_card = d_res["candidate_stays"][0]
        self.assertEqual(stay_card["id"], self.stay_id)
        self.assertEqual(
            stay_card["recommended_combination"]["label"],
            "1x Family Room + 1x Deluxe Room",
        )

        # Inspect stay -> populates booking_draft with room_selections, confirmed=False
        i_res = await inspect_node(
            {
                "thread_id": "p23-goa-5",
                "user_input": f"Inspect {self.stay_slug}",
                "action": "select_stay",
                "action_payload": {"stay_slug": self.stay_slug},
                "trip_intake": d_res["trip_intake"],
                "candidate_stays": d_res["candidate_stays"],
                "messages": [],
            }
        )
        bd = i_res["booking_draft"]
        self.assertTrue(bd["available"])
        self.assertFalse(bd["confirmed"])
        self.assertEqual(bd["guests"], 5)
        self.assertEqual(bd["nights"], 2)
        # (210 + 120)*2 = 660; cleaning = 45; service = round(660*0.08)=53; total = 758
        self.assertEqual(bd["total_price"], 758)
        self.assertEqual(sum(r["guests_allocated"] for r in bd["room_selections"]), 5)

    async def test_3_date_specific_inventory_and_exclusivity_in_inspect(self) -> None:
        # Book both Family Rooms on 2027-08-01..2027-08-03 -> only 3 Deluxe Rooms remain (cap 6, $360/night)
        b_id = uuid.uuid4()
        async with AsyncSessionLocal() as db:
            db.add(
                Booking(
                    id=b_id,
                    stay_id=self.stay_id,
                    guest_name="P23 Blocker",
                    guest_email="p23-block@example.com",
                    check_in=date(2027, 8, 1),
                    check_out=date(2027, 8, 3),
                    guests=6,
                    nights=2,
                    cleaning_fee_snapshot=45,
                    service_fee_snapshot=67,
                    total_price=952,
                    status="confirmed",
                )
            )
            await db.flush()
            db.add(
                BookingRoom(
                    booking_id=b_id,
                    room_type_id="rt-test-p23-family",
                    units_booked=2,
                    guests_allocated=6,
                    nightly_rate_snapshot=210,
                )
            )
            await db.commit()

        # For 5 guests on 2027-08-01..2027-08-03: falls back to 3x Deluxe Room!
        i_res = await inspect_node(
            {
                "thread_id": "p23-date-1",
                "user_input": "Check availability",
                "action": "select_stay",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "check_in": "2027-08-01",
                        "check_out": "2027-08-03",
                        "guests": 5,
                    },
                },
                "messages": [],
            }
        )
        bd = i_res["booking_draft"]
        self.assertTrue(bd["available"])
        self.assertEqual(bd["room_selections"][0]["room_type_id"], "rt-test-p23-deluxe")
        self.assertEqual(bd["room_selections"][0]["units"], 3)

        # For 7 guests on 2027-08-01..2027-08-03 (only 6 remaining capacity) -> unavailable
        i_fail = await inspect_node(
            {
                "thread_id": "p23-date-2",
                "user_input": "Check availability for 7 guests",
                "action": "select_stay",
                "action_payload": {
                    "stay_slug": self.stay_slug,
                    "booking_params": {
                        "check_in": "2027-08-01",
                        "check_out": "2027-08-03",
                        "guests": 7,
                    },
                },
                "messages": [],
            }
        )
        self.assertFalse(i_fail["booking_draft"]["available"])
        self.assertIn("below your requested 7 guests", i_fail["assistant_reply"])


if __name__ == "__main__":
    unittest.main()
