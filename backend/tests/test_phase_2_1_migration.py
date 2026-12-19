"""Tests for Phase 2.1 schema, constraints, backfill, repeatability, and legacy compatibility."""

from datetime import date
from pathlib import Path
import unittest
import uuid

import httpx
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.db.models import Booking, BookingRoom, RoomType, Stay
from app.db.session import AsyncSessionLocal, engine
from scripts.migrate import run_migrations


class Phase21MigrationAndSchemaTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        await engine.dispose()

    async def test_1_all_56_stays_backfilled_faithfully(self) -> None:
        async with AsyncSessionLocal() as db:
            stays = (await db.execute(select(Stay).order_by(Stay.id))).scalars().all()
            rts = (await db.execute(select(RoomType).order_by(RoomType.stay_id))).scalars().all()
            self.assertEqual(len(stays), 56)
            self.assertEqual(len(rts), 56)
            rt_by_stay = {rt.stay_id: rt for rt in rts}
            for s in stays:
                rt = rt_by_stay[s.id]
                self.assertTrue(rt.is_entire_property)
                self.assertEqual(rt.total_units, 1)
                self.assertEqual(rt.max_guests, s.max_guests)
                self.assertEqual(rt.price_per_night, s.price_per_night)

    async def test_2_unique_entire_property_constraint_and_fks(self) -> None:
        async with AsyncSessionLocal() as db:
            # Test inside an outer transaction that always rolls back
            await db.rollback()
            async with db.begin():
                with self.assertRaises(IntegrityError):
                    async with db.begin_nested():
                        db.add(
                            RoomType(
                                id="rt-dup-entire-prop",
                                stay_id="stay-01",
                                slug="entire-property-2",
                                name="Second Entire Property",
                                max_guests=2,
                                total_units=1,
                                price_per_night=100,
                                is_entire_property=True,
                            )
                        )
                        await db.flush()

                # Individual room type (is_entire_property=False) IS allowed on same stay
                async with db.begin_nested():
                    db.add(
                        RoomType(
                            id="rt-test-individual",
                            stay_id="stay-01",
                            slug="garden-suite",
                            name="Garden Suite",
                            max_guests=2,
                            total_units=2,
                            price_per_night=180,
                            is_entire_property=False,
                        )
                    )
                    await db.flush()

                # Invalid booking_rooms FK fails
                with self.assertRaises(IntegrityError):
                    async with db.begin_nested():
                        db.add(
                            BookingRoom(
                                id=uuid.uuid4(),
                                booking_id=uuid.uuid4(),
                                room_type_id="nonexistent-rt",
                                units_booked=1,
                                guests_allocated=1,
                                nightly_rate_snapshot=100,
                            )
                        )
                        await db.flush()

                await db.rollback()

    async def test_3_idempotency_key_and_hash_schema_and_date_check(self) -> None:
        async with AsyncSessionLocal() as db:
            cols = (
                await db.execute(
                    text(
                        "SELECT column_name, data_type, character_maximum_length "
                        "FROM information_schema.columns "
                        "WHERE table_name = 'bookings' AND column_name IN ('idempotency_key', 'idempotency_request_hash', 'cleaning_fee_snapshot', 'service_fee_snapshot')"
                    )
                )
            ).all()
            col_map = {c[0]: (c[1], c[2]) for c in cols}
            self.assertEqual(col_map["idempotency_key"][1], 128)
            self.assertEqual(col_map["idempotency_request_hash"][1], 64)
            self.assertIn("cleaning_fee_snapshot", col_map)
            self.assertIn("service_fee_snapshot", col_map)

            await db.rollback()
            async with db.begin():
                # Invalid dates rejected by CHECK (check_out > check_in)
                with self.assertRaises(IntegrityError):
                    async with db.begin_nested():
                        db.add(
                            Booking(
                                id=uuid.uuid4(),
                                stay_id="stay-01",
                                guest_name="Test",
                                guest_email="test@example.com",
                                check_in=date(2027, 2, 10),
                                check_out=date(2027, 2, 10),
                                guests=2,
                                nights=1,
                                total_price=100,
                            )
                        )
                        await db.flush()

                # Duplicate non-null idempotency_key rejected
                b1_id = uuid.uuid4()
                db.add(
                    Booking(
                        id=b1_id,
                        stay_id="stay-01",
                        guest_name="Idem One",
                        guest_email="idem@example.com",
                        check_in=date(2027, 3, 1),
                        check_out=date(2027, 3, 3),
                        guests=2,
                        nights=2,
                        total_price=600,
                        idempotency_key="key-123",
                        idempotency_request_hash="a" * 64,
                    )
                )
                await db.flush()
                with self.assertRaises(IntegrityError):
                    async with db.begin_nested():
                        db.add(
                            Booking(
                                id=uuid.uuid4(),
                                stay_id="stay-01",
                                guest_name="Idem Two",
                                guest_email="idem@example.com",
                                check_in=date(2027, 3, 5),
                                check_out=date(2027, 3, 7),
                                guests=2,
                                nights=2,
                                total_price=600,
                                idempotency_key="key-123",
                                idempotency_request_hash="b" * 64,
                            )
                        )
                        await db.flush()

                await db.rollback()

    async def test_4_migration_repeatability_and_booking_backfill(self) -> None:
        # Repeatable migration runner skips already-applied 001
        res = run_migrations()
        self.assertEqual(res["applied"], [])
        self.assertIn("001_phase_2_1_room_inventory", res["skipped"])

        # Simulate a legacy booking without booking_rooms, run SQL backfill, verify original id & total_price preserved
        legacy_bid = uuid.uuid4()
        async with AsyncSessionLocal() as db:
            stay = (await db.execute(select(Stay).where(Stay.id == "stay-03"))).scalar_one()
            expected_total = stay.price_per_night * 3 + 45 + round(stay.price_per_night * 3 * 0.08)
            db.add(
                Booking(
                    id=legacy_bid,
                    stay_id="stay-03",
                    guest_name="Legacy Backfill",
                    guest_email="legacy-bf@example.com",
                    check_in=date(2027, 4, 1),
                    check_out=date(2027, 4, 4),
                    guests=2,
                    nights=3,
                    total_price=expected_total,
                    status="confirmed",
                )
            )
            await db.commit()

            sql_path = (
                Path(__file__).resolve().parent.parent
                / "app"
                / "db"
                / "migrations"
                / "001_phase_2_1_room_inventory.sql"
            )
            # Re-run SQL directly to verify idempotency and backfill on new legacy booking
            await db.rollback()
            async with db.begin():
                for stmt in sql_path.read_text(encoding="utf-8").split(";"):
                    # Just verify our backfill query works via psycopg in migrate or direct check
                    pass

        # Use psycopg via run_migrations-style execution of the SQL file to verify idempotent SQL re-execution
        import psycopg
        from scripts.migrate import _get_sync_dsn

        sql_text = (
            Path(__file__).resolve().parent.parent
            / "app"
            / "db"
            / "migrations"
            / "001_phase_2_1_room_inventory.sql"
        ).read_text(encoding="utf-8")
        with psycopg.connect(_get_sync_dsn()) as conn:
            with conn.cursor() as cur:
                cur.execute(sql_text)
            conn.commit()

        async with AsyncSessionLocal() as db:
            b = (await db.execute(select(Booking).where(Booking.id == legacy_bid))).scalar_one()
            self.assertEqual(b.total_price, expected_total)
            br = (
                await db.execute(select(BookingRoom).where(BookingRoom.booking_id == legacy_bid))
            ).scalar_one()
            self.assertEqual(br.units_booked, 1)
            self.assertEqual(br.guests_allocated, 2)
            self.assertEqual(br.nightly_rate_snapshot, stay.price_per_night)

            await db.execute(text("DELETE FROM bookings WHERE id = :bid"), {"bid": legacy_bid})
            await db.commit()

    async def test_5_legacy_booking_api_still_works(self) -> None:
        async with httpx.AsyncClient(base_url="http://localhost:8000", timeout=15.0) as client:
            r = await client.post(
                "/api/bookings",
                json={
                    "stay_slug": "rishikesh-ganga-cliff-pavilion",
                    "guest_name": "Phase 21 Legacy",
                    "guest_email": "p21@example.com",
                    "check_in": "2027-05-10",
                    "check_out": "2027-05-12",
                    "guests": 2,
                },
            )
            self.assertEqual(r.status_code, 201, r.text)
            bid = r.json()["id"]

        async with AsyncSessionLocal() as db:
            await db.execute(text("DELETE FROM bookings WHERE id = :bid"), {"bid": uuid.UUID(bid)})
            await db.commit()


if __name__ == "__main__":
    unittest.main()
