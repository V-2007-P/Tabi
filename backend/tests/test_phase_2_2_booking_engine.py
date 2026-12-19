"""Phase 2.2 real PostgreSQL integration & concurrency tests for availability and booking engine."""

import asyncio
import unittest
import uuid

import httpx
from sqlalchemy import select, text

from app.db.models import Booking, RoomType
from app.db.session import AsyncSessionLocal, engine


class Phase22BookingEngineTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.test_rt_ids = ["rt-test-p22-garden", "rt-test-p22-suite"]
        self.test_stay_id = "stay-03"
        self.test_stay_slug = "rishikesh-ganga-cliff-pavilion"
        self.created_booking_ids: list[str] = []

        async with AsyncSessionLocal() as db:
            # Clean any leftover test room types
            await db.execute(
                text("DELETE FROM booking_rooms WHERE room_type_id = ANY(:ids)"),
                {"ids": self.test_rt_ids},
            )
            await db.execute(
                text("DELETE FROM room_types WHERE id = ANY(:ids)"),
                {"ids": self.test_rt_ids},
            )
            await db.commit()

            # Add 2 temporary individual room types on stay-03 alongside its existing entire-property unit
            db.add_all(
                [
                    RoomType(
                        id="rt-test-p22-garden",
                        stay_id=self.test_stay_id,
                        slug="p22-garden-room",
                        name="Garden Room",
                        description="Test garden room",
                        max_guests=2,
                        total_units=2,
                        price_per_night=120,
                        is_entire_property=False,
                    ),
                    RoomType(
                        id="rt-test-p22-suite",
                        stay_id=self.test_stay_id,
                        slug="p22-ocean-suite",
                        name="Ocean Suite",
                        description="Test ocean suite",
                        max_guests=3,
                        total_units=1,
                        price_per_night=220,
                        is_entire_property=False,
                    ),
                ]
            )
            await db.commit()

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM bookings WHERE guest_email LIKE 'p22%@example.com'")
            )
            await db.execute(
                text("DELETE FROM room_types WHERE id = ANY(:ids)"),
                {"ids": self.test_rt_ids},
            )
            await db.commit()
        await engine.dispose()

    async def test_1_legacy_single_unit_and_half_open_date_boundaries(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            # Legacy booking on stay-01 (only has 1 entire-property room type)
            r1 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "manali-deodar-glass-chalet",
                    "guest_name": "P22 Legacy",
                    "guest_email": "p22-legacy@example.com",
                    "check_in": "2027-06-10",
                    "check_out": "2027-06-12",
                    "guests": 2,
                },
            )
            self.assertEqual(r1.status_code, 201, r1.text)
            self.assertEqual(len(r1.json()["rooms"]), 1)

            # Half-open boundary: check_in == previous check_out (2027-06-12..2027-06-14) MUST succeed
            r2 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "manali-deodar-glass-chalet",
                    "guest_name": "P22 Boundary",
                    "guest_email": "p22-boundary@example.com",
                    "check_in": "2027-06-12",
                    "check_out": "2027-06-14",
                    "guests": 2,
                },
            )
            self.assertEqual(r2.status_code, 201, r2.text)

            # Overlapping 2027-06-11..2027-06-13 MUST fail 409
            r3 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "manali-deodar-glass-chalet",
                    "guest_name": "P22 Overlap",
                    "guest_email": "p22-overlap@example.com",
                    "check_in": "2027-06-11",
                    "check_out": "2027-06-13",
                    "guests": 2,
                },
            )
            self.assertEqual(r3.status_code, 409)

    async def test_2_multi_room_types_identical_units_pricing_and_cancel_restore(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            # Book 2x Garden Room ($120/night, max 2 each -> 4 guests) + 1x Ocean Suite ($220/night, max 3 -> 2 guests) for 2 nights
            r = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": self.test_stay_slug,
                    "guest_name": "P22 Multi",
                    "guest_email": "p22-multi@example.com",
                    "check_in": "2027-07-01",
                    "check_out": "2027-07-03",
                    "guests": 6,
                    "room_selections": [
                        {"room_type_id": "rt-test-p22-garden", "units": 2, "guests_allocated": 4},
                        {"room_type_id": "rt-test-p22-suite", "units": 1, "guests_allocated": 2},
                    ],
                },
            )
            self.assertEqual(r.status_code, 201, r.text)
            data = r.json()
            bid = data["id"]
            # Subtotal = (2*120 + 1*220) * 2 = 920; cleaning = 45; service = round(920*0.08)=74; total = 1039
            self.assertEqual(data["cleaning_fee_snapshot"], 45)
            self.assertEqual(data["service_fee_snapshot"], 74)
            self.assertEqual(data["total_price"], 1039)
            self.assertEqual(len(data["rooms"]), 2)

            # Check availability now: Garden=0, Suite=0, Entire Property=0 (exclusivity)
            av1 = await client.get(
                f"/api/stays/{self.test_stay_slug}/availability?check_in=2027-07-01&check_out=2027-07-03"
            )
            self.assertEqual(av1.status_code, 200)
            av1_json = av1.json()
            self.assertFalse(av1_json["available"])
            by_id = {rt["room_type_id"]: rt for rt in av1_json["room_types"]}
            self.assertEqual(by_id["rt-test-p22-garden"]["available_units"], 0)
            self.assertEqual(by_id["rt-test-p22-suite"]["available_units"], 0)
            self.assertEqual(by_id["rt-stay-03"]["available_units"], 0)

            # Cancel booking -> restores inventory and preserves snapshots; repeated cancel is idempotent
            b_token = data["access_token"]
            c1 = await client.patch(
                f"/api/bookings/{bid}/cancel",
                headers={"X-Tabi-Booking-Token": b_token},
            )
            self.assertEqual(c1.status_code, 200)
            self.assertEqual(c1.json()["status"], "cancelled")
            self.assertEqual(c1.json()["total_price"], 1039)

            c2 = await client.patch(
                f"/api/bookings/{bid}/cancel",
                headers={"X-Tabi-Booking-Token": b_token},
            )
            self.assertEqual(c2.status_code, 200)
            self.assertEqual(c2.json()["status"], "cancelled")

            av2 = await client.get(
                f"/api/stays/{self.test_stay_slug}/availability?check_in=2027-07-01&check_out=2027-07-03"
            )
            by_id_2 = {rt["room_type_id"]: rt for rt in av2.json()["room_types"]}
            self.assertTrue(av2.json()["available"])
            self.assertEqual(by_id_2["rt-test-p22-garden"]["available_units"], 2)
            self.assertEqual(by_id_2["rt-test-p22-suite"]["available_units"], 1)
            self.assertEqual(by_id_2["rt-stay-03"]["available_units"], 1)

    async def test_3_allocation_validation_and_rollback(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            # Sum(guests_allocated) != guests -> 400
            r_sum = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": self.test_stay_slug,
                    "guest_name": "P22 Bad Sum",
                    "guest_email": "p22-badsum@example.com",
                    "check_in": "2027-07-10",
                    "check_out": "2027-07-12",
                    "guests": 4,
                    "room_selections": [
                        {"room_type_id": "rt-test-p22-garden", "units": 2, "guests_allocated": 3}
                    ],
                },
            )
            self.assertEqual(r_sum.status_code, 400)

            # Exceeds per-room capacity -> 400
            r_cap = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": self.test_stay_slug,
                    "guest_name": "P22 Bad Cap",
                    "guest_email": "p22-badcap@example.com",
                    "check_in": "2027-07-10",
                    "check_out": "2027-07-12",
                    "guests": 5,
                    "room_selections": [
                        {"room_type_id": "rt-test-p22-garden", "units": 2, "guests_allocated": 5}
                    ],
                },
            )
            self.assertEqual(r_cap.status_code, 400)

            # Mixing entire-property + individual room -> 400
            r_mix = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": self.test_stay_slug,
                    "guest_name": "P22 Mix",
                    "guest_email": "p22-mix@example.com",
                    "check_in": "2027-07-10",
                    "check_out": "2027-07-12",
                    "guests": 4,
                    "room_selections": [
                        {"room_type_id": "rt-stay-03", "units": 1, "guests_allocated": 2},
                        {"room_type_id": "rt-test-p22-garden", "units": 1, "guests_allocated": 2},
                    ],
                },
            )
            self.assertEqual(r_mix.status_code, 400)

            # Cross-stay room_type_id -> 400
            r_cross = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": self.test_stay_slug,
                    "guest_name": "P22 Cross",
                    "guest_email": "p22-cross@example.com",
                    "check_in": "2027-07-10",
                    "check_out": "2027-07-12",
                    "guests": 2,
                    "room_selections": [
                        {"room_type_id": "rt-stay-01", "units": 1, "guests_allocated": 2}
                    ],
                },
            )
            self.assertEqual(r_cross.status_code, 400)

        # Verify zero partial rows committed
        async with AsyncSessionLocal() as db:
            cnt = (
                await db.execute(
                    select(Booking).where(Booking.guest_email.in_(["p22-badsum@example.com", "p22-badcap@example.com", "p22-mix@example.com", "p22-cross@example.com"]))
                )
            ).scalars().all()
            self.assertEqual(len(cnt), 0)

    async def test_4_idempotency_matching_and_mismatched_payloads(self) -> None:
        key = f"idem-{uuid.uuid4().hex[:10]}"
        payload = {
            "stay_slug": self.test_stay_slug,
            "guest_name": "P22 Idem",
            "guest_email": "p22-idem@example.com",
            "check_in": "2027-08-01",
            "check_out": "2027-08-03",
            "guests": 2,
            "idempotency_key": key,
            "room_selections": [
                {"room_type_id": "rt-test-p22-garden", "units": 1, "guests_allocated": 2}
            ],
        }
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            r1 = await client.post("/api/bookings", json=payload)
            self.assertEqual(r1.status_code, 201, r1.text)
            r2 = await client.post("/api/bookings", json=payload)
            self.assertEqual(r2.status_code, 201)
            self.assertEqual(r1.json()["id"], r2.json()["id"])

            # Verify inventory only decremented once (1 of 2 garden rooms left)
            av = await client.get(
                f"/api/stays/{self.test_stay_slug}/availability?check_in=2027-08-01&check_out=2027-08-03"
            )
            by_id = {rt["room_type_id"]: rt for rt in av.json()["room_types"]}
            self.assertEqual(by_id["rt-test-p22-garden"]["available_units"], 1)

            # Reusing same idempotency_key with different payload -> 409
            bad_payload = dict(payload, guests=3, room_selections=[
                {"room_type_id": "rt-test-p22-suite", "units": 1, "guests_allocated": 3}
            ])
            r3 = await client.post("/api/bookings", json=bad_payload)
            self.assertEqual(r3.status_code, 409)

    async def test_5_concurrent_last_unit_and_exclusivity_races(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            # A. 5 concurrent requests for the 1 available Ocean Suite
            suite_req = {
                "stay_slug": self.test_stay_slug,
                "guest_name": "P22 Race Suite",
                "guest_email": "p22-race@example.com",
                "check_in": "2027-09-01",
                "check_out": "2027-09-04",
                "guests": 2,
                "room_selections": [
                    {"room_type_id": "rt-test-p22-suite", "units": 1, "guests_allocated": 2}
                ],
            }
            res_suite = await asyncio.gather(
                *[client.post("/api/bookings", json=suite_req) for _ in range(5)]
            )
            codes_suite = sorted(r.status_code for r in res_suite)
            self.assertEqual(codes_suite, [201, 409, 409, 409, 409])

            # B. Concurrent entire-property vs individual Garden Room on fresh dates
            entire_req = {
                "stay_slug": self.test_stay_slug,
                "guest_name": "P22 Race Entire",
                "guest_email": "p22-race-e@example.com",
                "check_in": "2027-10-01",
                "check_out": "2027-10-03",
                "guests": 2,
                "room_selections": [
                    {"room_type_id": "rt-stay-03", "units": 1, "guests_allocated": 2}
                ],
            }
            indiv_req = {
                "stay_slug": self.test_stay_slug,
                "guest_name": "P22 Race Indiv",
                "guest_email": "p22-race-i@example.com",
                "check_in": "2027-10-01",
                "check_out": "2027-10-03",
                "guests": 2,
                "room_selections": [
                    {"room_type_id": "rt-test-p22-garden", "units": 1, "guests_allocated": 2}
                ],
            }
            r_e, r_i = await asyncio.gather(
                client.post("/api/bookings", json=entire_req),
                client.post("/api/bookings", json=indiv_req),
            )
            self.assertEqual(sorted([r_e.status_code, r_i.status_code]), [201, 409])


if __name__ == "__main__":
    unittest.main()
