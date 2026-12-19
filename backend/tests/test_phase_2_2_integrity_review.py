"""Phase 2.2 final integrity review tests: global idempotency concurrency, guest allocation, and monetary rounding."""

import asyncio
import unittest
import uuid

import httpx
from sqlalchemy import select, text

from app.api.routes.stays import calculate_service_fee
from app.core.security import hash_capability_token
from app.db.models import Booking, RoomType
from app.db.session import AsyncSessionLocal, engine


class Phase22IntegrityReviewTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.test_rt_id = "rt-test-p22i-double"
        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM booking_rooms WHERE room_type_id = :id"),
                {"id": self.test_rt_id},
            )
            await db.execute(
                text("DELETE FROM room_types WHERE id = :id"),
                {"id": self.test_rt_id},
            )
            await db.commit()

            db.add(
                RoomType(
                    id=self.test_rt_id,
                    stay_id="stay-03",
                    slug="p22i-double-room",
                    name="Double Room",
                    description="Test double room",
                    max_guests=2,
                    total_units=3,
                    price_per_night=131,
                    is_entire_property=False,
                )
            )
            await db.commit()

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            await db.execute(
                text("DELETE FROM bookings WHERE guest_email LIKE 'p22i%@example.com'")
            )
            await db.execute(
                text("DELETE FROM room_types WHERE id = :id"),
                {"id": self.test_rt_id},
            )
            await db.commit()
        await engine.dispose()

    async def test_1_global_idempotency_concurrency_across_different_stays(self) -> None:
        shared_key = f"global-idem-{uuid.uuid4().hex[:10]}"
        req_stay1 = {
            "stay_slug": "manali-deodar-glass-chalet",
            "guest_name": "P22I Global",
            "guest_email": "p22i-global@example.com",
            "check_in": "2027-11-01",
            "check_out": "2027-11-03",
            "guests": 2,
            "idempotency_key": shared_key,
        }
        req_stay3 = {
            "stay_slug": "rishikesh-ganga-cliff-pavilion",
            "guest_name": "P22I Global",
            "guest_email": "p22i-global@example.com",
            "check_in": "2027-11-01",
            "check_out": "2027-11-03",
            "guests": 2,
            "idempotency_key": shared_key,
        }

        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            r_a, r_b = await asyncio.gather(
                client.post("/api/bookings", json=req_stay1),
                client.post("/api/bookings", json=req_stay3),
            )
            # Exactly one wins (201) and the losing request across different stays returns 409 (never 500)
            self.assertEqual(sorted([r_a.status_code, r_b.status_code]), [201, 409])

            # Sequential retry with the winning stay's payload returns the same booking (201)
            winner_payload = req_stay1 if r_a.status_code == 201 else req_stay3
            winner_id = (r_a if r_a.status_code == 201 else r_b).json()["id"]
            r_retry = await client.post("/api/bookings", json=winner_payload)
            self.assertEqual(r_retry.status_code, 201)
            self.assertEqual(r_retry.json()["id"], winner_id)

        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(
                    select(Booking).where(
                        Booking.idempotency_key_hash == hash_capability_token(shared_key)
                    )
                )
            ).scalars().all()
            self.assertEqual(len(rows), 1)

    async def test_2_guest_allocation_matrix_across_2_rooms_cap_2_each(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            # 3 guests across 2 rooms (cap 2 each) -> 201
            r3 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "rishikesh-ganga-cliff-pavilion",
                    "guest_name": "P22I 3G",
                    "guest_email": "p22i-3g@example.com",
                    "check_in": "2027-11-10",
                    "check_out": "2027-11-11",
                    "guests": 3,
                    "room_selections": [
                        {"room_type_id": self.test_rt_id, "units": 2, "guests_allocated": 3}
                    ],
                },
            )
            self.assertEqual(r3.status_code, 201, r3.text)
            self.assertEqual(r3.json()["rooms"][0]["units_booked"], 2)
            self.assertEqual(r3.json()["rooms"][0]["guests_allocated"], 3)

            # 4 guests across 2 rooms (cap 2 each) -> 201
            r4 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "rishikesh-ganga-cliff-pavilion",
                    "guest_name": "P22I 4G",
                    "guest_email": "p22i-4g@example.com",
                    "check_in": "2027-11-12",
                    "check_out": "2027-11-13",
                    "guests": 4,
                    "room_selections": [
                        {"room_type_id": self.test_rt_id, "units": 2, "guests_allocated": 4}
                    ],
                },
            )
            self.assertEqual(r4.status_code, 201, r4.text)

            # 5 guests across 2 rooms (cap 2 each) -> 400
            r5 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "rishikesh-ganga-cliff-pavilion",
                    "guest_name": "P22I 5G",
                    "guest_email": "p22i-5g@example.com",
                    "check_in": "2027-11-14",
                    "check_out": "2027-11-15",
                    "guests": 5,
                    "room_selections": [
                        {"room_type_id": self.test_rt_id, "units": 2, "guests_allocated": 5}
                    ],
                },
            )
            self.assertEqual(r5.status_code, 400)

            # 1 guest across 2 requested rooms -> 201 (unused room capacity permitted)
            r1 = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "rishikesh-ganga-cliff-pavilion",
                    "guest_name": "P22I 1G",
                    "guest_email": "p22i-1g@example.com",
                    "check_in": "2027-11-16",
                    "check_out": "2027-11-17",
                    "guests": 1,
                    "room_selections": [
                        {"room_type_id": self.test_rt_id, "units": 2, "guests_allocated": 1}
                    ],
                },
            )
            self.assertEqual(r1.status_code, 201, r1.text)
            self.assertEqual(r1.json()["rooms"][0]["units_booked"], 2)
            self.assertEqual(r1.json()["rooms"][0]["guests_allocated"], 1)

    async def test_3_monetary_rounding_and_snapshot_preservation(self) -> None:
        # 131 * 1 = 131 -> 131 * 0.08 = 10.48 -> 10
        self.assertEqual(calculate_service_fee(131), 10)
        # 132 * 1 = 132 -> 132 * 0.08 = 10.56 -> 11
        self.assertEqual(calculate_service_fee(132), 11)

        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            r = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "rishikesh-ganga-cliff-pavilion",
                    "guest_name": "P22I Snap",
                    "guest_email": "p22i-snap@example.com",
                    "check_in": "2027-12-01",
                    "check_out": "2027-12-02",
                    "guests": 2,
                    "room_selections": [
                        {"room_type_id": self.test_rt_id, "units": 1, "guests_allocated": 2}
                    ],
                },
            )
            self.assertEqual(r.status_code, 201, r.text)
            bid = r.json()["id"]
            b_token = r.json()["access_token"]
            # subtotal=131, cleaning=45, service=10, total=186
            self.assertEqual(r.json()["cleaning_fee_snapshot"], 45)
            self.assertEqual(r.json()["service_fee_snapshot"], 10)
            self.assertEqual(r.json()["total_price"], 186)
            self.assertEqual(r.json()["rooms"][0]["nightly_rate_snapshot"], 131)

            # Mutate room_type price later -> historical booking & snapshot remain unchanged
            async with AsyncSessionLocal() as db:
                await db.execute(
                    text("UPDATE room_types SET price_per_night = 999 WHERE id = :id"),
                    {"id": self.test_rt_id},
                )
                await db.commit()

            fetched = await client.get(
                f"/api/bookings/{bid}",
                headers={"X-Tabi-Booking-Token": b_token},
            )
            self.assertEqual(fetched.status_code, 200)
            self.assertEqual(fetched.json()["total_price"], 186)
            self.assertEqual(fetched.json()["rooms"][0]["nightly_rate_snapshot"], 131)


if __name__ == "__main__":
    unittest.main()
