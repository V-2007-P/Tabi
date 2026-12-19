"""Phase 3 Stage 1 tests: Migration 010, rollback safety, provenance, and seed invariants."""

from pathlib import Path
import sys
import unittest

from sqlalchemy import text

from app.db.session import AsyncSessionLocal, engine

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from seed_stays import compute_headline_nightly_price, validate_stay_room_currencies


class Phase3Stage1MigrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        await engine.dispose()

    def test_seed_same_currency_invariant_and_min_calculation(self) -> None:
        self.assertEqual(
            validate_stay_room_currencies("usd", ["USD", "usd"], stay_id="stay-test"),
            "USD",
        )
        self.assertEqual(
            compute_headline_nightly_price(
                "INR",
                [
                    {"currency": "INR", "price_per_night": 12000},
                    {"currency": "INR", "price_per_night": 8500},
                ],
                stay_id="stay-inr",
            ),
            8500,
        )
        with self.assertRaises(ValueError):
            validate_stay_room_currencies("USD", ["USD", "INR"], stay_id="stay-mixed")
        with self.assertRaises(ValueError):
            compute_headline_nightly_price(
                "USD",
                [
                    {"currency": "USD", "price_per_night": 185},
                    {"currency": "INR", "price_per_night": 5000},
                ],
                stay_id="stay-mixed-min",
            )

    async def test_migration_010_columns_constraints_and_56_stays_demo_defaults(self) -> None:
        async with AsyncSessionLocal() as db:
            applied = (
                await db.execute(
                    text(
                        "SELECT version FROM schema_migrations WHERE version = '010_pricing_currency_snapshots'"
                    )
                )
            ).scalar_one_or_none()
            self.assertEqual(applied, "010_pricing_currency_snapshots")

            stays_count = (await db.execute(text("SELECT COUNT(*) FROM stays"))).scalar_one()
            self.assertEqual(stays_count, 56)

            non_demo_stays = (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*) FROM stays
                        WHERE currency != 'USD'
                           OR price_source != 'demo'
                           OR cleaning_fee_source != 'demo'
                        """
                    )
                )
            ).scalar_one()
            self.assertEqual(non_demo_stays, 0)

            rt_count = (await db.execute(text("SELECT COUNT(*) FROM room_types"))).scalar_one()
            self.assertGreaterEqual(rt_count, 56)

            mismatched_rts = (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM room_types rt
                        JOIN stays s ON s.id = rt.stay_id
                        WHERE rt.currency != s.currency
                        """
                    )
                )
            ).scalar_one()
            self.assertEqual(mismatched_rts, 0)

            # Verify independent cleaning_fee_source and check constraints
            for tbl, col in (
                ("bookings", "subtotal_snapshot"),
                ("bookings", "cleaning_fee_source"),
                ("bookings", "tax_amount_snapshot"),
                ("bookings", "display_currency"),
                ("bookings", "fx_rate_snapshot"),
                ("bookings", "fx_provider"),
                ("bookings", "fx_as_of"),
                ("bookings", "display_total_snapshot"),
                ("booking_rooms", "currency"),
                ("itineraries", "currency"),
                ("itineraries", "accommodation_cost"),
                ("itineraries", "accommodation_currency"),
                ("itineraries", "accommodation_price_source"),
                ("itineraries", "local_spend_estimate"),
                ("itineraries", "local_spend_currency"),
                ("itineraries", "local_spend_price_source"),
            ):
                exists = (
                    await db.execute(
                        text(
                            """
                            SELECT 1 FROM information_schema.columns
                            WHERE table_name = :tbl AND column_name = :col
                            """
                        ),
                        {"tbl": tbl, "col": col},
                    )
                ).scalar_one_or_none()
                self.assertIsNotNone(exists, f"Missing {tbl}.{col}")

            # Legacy itineraries must not have fabricated accommodation/local splits
            legacy_split_count = (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*) FROM itineraries
                        WHERE accommodation_cost IS NOT NULL OR local_spend_estimate IS NOT NULL
                        """
                    )
                )
            ).scalar_one()
            self.assertEqual(legacy_split_count, 0)

    async def test_rollback_010_preserves_existing_data_in_transaction(self) -> None:
        rollback_path = (
            Path(__file__).resolve().parents[1]
            / "app"
            / "db"
            / "migrations"
            / "rollbacks"
            / "010_pricing_currency_snapshots_rollback.sql"
        )
        rollback_sql = rollback_path.read_text(encoding="utf-8")

        async with AsyncSessionLocal() as db:
            stays_before = (await db.execute(text("SELECT COUNT(*) FROM stays"))).scalar_one()
            bookings_before = (await db.execute(text("SELECT COUNT(*) FROM bookings"))).scalar_one()
            itins_before = (await db.execute(text("SELECT COUNT(*) FROM itineraries"))).scalar_one()

            # Execute rollback inside an isolated transaction, verify columns removed & row counts intact, then rollback
            for stmt in [s.strip() for s in rollback_sql.split(";") if s.strip()]:
                await db.execute(text(stmt))

            col_after_rb = (
                await db.execute(
                    text(
                        """
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'stays' AND column_name = 'cleaning_fee_source'
                        """
                    )
                )
            ).scalar_one_or_none()
            self.assertIsNone(col_after_rb)

            stays_after = (await db.execute(text("SELECT COUNT(*) FROM stays"))).scalar_one()
            bookings_after = (await db.execute(text("SELECT COUNT(*) FROM bookings"))).scalar_one()
            itins_after = (await db.execute(text("SELECT COUNT(*) FROM itineraries"))).scalar_one()
            self.assertEqual(stays_after, stays_before)
            self.assertEqual(bookings_after, bookings_before)
            self.assertEqual(itins_after, itins_before)

            await db.rollback()
