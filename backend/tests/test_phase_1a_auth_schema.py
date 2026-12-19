"""Phase 1A database foundation integration tests against live PostgreSQL."""

from datetime import datetime, timedelta, timezone
import unittest
import uuid

import psycopg
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import (
    AgentThread,
    Booking,
    EmailVerificationToken,
    Itinerary,
    PasswordResetToken,
    User,
    UserSession,
    Wishlist,
)


def _sync_dsn() -> str:
    dsn = settings.sync_database_url or settings.database_url
    return dsn.replace("postgresql+asyncpg://", "postgresql://")


class Phase1AAuthSchemaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.engine = create_engine(_sync_dsn())

    def test_1_migration_recorded_and_tables_exist(self) -> None:
        with psycopg.connect(_sync_dsn()) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT version FROM schema_migrations WHERE version = '004_auth_database_foundation';"
                )
                self.assertIsNotNone(cur.fetchone())

                for table in (
                    "users",
                    "user_sessions",
                    "email_verification_tokens",
                    "password_reset_tokens",
                    "wishlists",
                ):
                    cur.execute("SELECT to_regclass(%s);", (f"public.{table}",))
                    self.assertIsNotNone(cur.fetchone()[0], f"Missing table {table}")

    def test_2_normalized_email_uniqueness_and_constraints(self) -> None:
        uid1 = uuid.uuid4()
        uid2 = uuid.uuid4()
        uid3 = uuid.uuid4()
        email = f"phase1a.{uid1.hex[:8]}@tabi.travel"

        with Session(self.engine) as db:
            try:
                u1 = User(
                    id=uid1,
                    full_name="Phase 1A User",
                    email=email,
                    password_hash="argon2id$placeholder_hash",
                )
                db.add(u1)
                db.commit()

                # Reject unnormalized email via CHECK constraint
                with self.assertRaises(IntegrityError):
                    db.add(
                        User(
                            id=uid2,
                            full_name="Uppercase User",
                            email=email.upper(),
                            password_hash="argon2id$placeholder_hash",
                        )
                    )
                    db.commit()
                db.rollback()

                # Reject duplicate normalized email via unique index
                with self.assertRaises(IntegrityError):
                    db.add(
                        User(
                            id=uid3,
                            full_name="Duplicate User",
                            email=email,
                            password_hash="argon2id$placeholder_hash",
                        )
                    )
                    db.commit()
                db.rollback()
            finally:
                db.execute(text("DELETE FROM users WHERE id = :id"), {"id": uid1})
                db.commit()

    def test_3_wishlist_duplicate_and_fk_constraints(self) -> None:
        uid = uuid.uuid4()
        email = f"wish.{uid.hex[:8]}@tabi.travel"

        with Session(self.engine) as db:
            try:
                db.add(
                    User(
                        id=uid,
                        full_name="Wishlist User",
                        email=email,
                        password_hash="argon2id$placeholder_hash",
                    )
                )
                db.commit()

                db.add(Wishlist(user_id=uid, stay_id="stay-01"))
                db.commit()

                # Duplicate wishlist entry rejected
                with self.assertRaises(IntegrityError):
                    db.add(Wishlist(user_id=uid, stay_id="stay-01"))
                    db.commit()
                db.rollback()

                # Invalid stay_id FK rejected
                with self.assertRaises(IntegrityError):
                    db.add(Wishlist(user_id=uid, stay_id="stay-nonexistent-999"))
                    db.commit()
                db.rollback()

                # Invalid user_id FK rejected
                with self.assertRaises(IntegrityError):
                    db.add(Wishlist(user_id=uuid.uuid4(), stay_id="stay-01"))
                    db.commit()
                db.rollback()
            finally:
                db.execute(text("DELETE FROM users WHERE id = :id"), {"id": uid})
                db.commit()

    def test_4_sessions_and_active_token_uniqueness(self) -> None:
        uid = uuid.uuid4()
        email = f"tokens.{uid.hex[:8]}@tabi.travel"
        now = datetime.now(timezone.utc)

        with Session(self.engine) as db:
            try:
                db.add(
                    User(
                        id=uid,
                        full_name="Token User",
                        email=email,
                        password_hash="argon2id$placeholder_hash",
                    )
                )
                db.commit()

                db.add(
                    UserSession(
                        id=uuid.uuid4(),
                        user_id=uid,
                        session_token_hash="a" * 64,
                        expires_at=now + timedelta(days=7),
                        remember_me=True,
                    )
                )
                db.add(
                    EmailVerificationToken(
                        id=uuid.uuid4(),
                        user_id=uid,
                        token_hash="b" * 64,
                        expires_at=now + timedelta(hours=24),
                    )
                )
                db.add(
                    PasswordResetToken(
                        id=uuid.uuid4(),
                        user_id=uid,
                        token_hash="c" * 64,
                        expires_at=now + timedelta(hours=1),
                    )
                )
                db.commit()

                # Second active verification token for same user rejected
                with self.assertRaises(IntegrityError):
                    db.add(
                        EmailVerificationToken(
                            id=uuid.uuid4(),
                            user_id=uid,
                            token_hash="d" * 64,
                            expires_at=now + timedelta(hours=24),
                        )
                    )
                    db.commit()
                db.rollback()

                # Second active reset token for same user rejected
                with self.assertRaises(IntegrityError):
                    db.add(
                        PasswordResetToken(
                            id=uuid.uuid4(),
                            user_id=uid,
                            token_hash="e" * 64,
                            expires_at=now + timedelta(hours=1),
                        )
                    )
                    db.commit()
                db.rollback()
            finally:
                db.execute(text("DELETE FROM users WHERE id = :id"), {"id": uid})
                db.commit()

    def test_5_guest_records_allow_null_user_id(self) -> None:
        bid = uuid.uuid4()
        iid = uuid.uuid4()
        tid = f"guest-thread-{uuid.uuid4().hex[:8]}"
        now = datetime.now(timezone.utc)

        with Session(self.engine) as db:
            try:
                db.add(
                    AgentThread(
                        thread_id=tid,
                        owner_token_hash="f" * 64,
                        expires_at=now + timedelta(days=30),
                        user_id=None,
                    )
                )
                db.add(
                    Booking(
                        id=bid,
                        stay_id="stay-01",
                        guest_name="Guest Traveler",
                        guest_email="guest@tabi.travel",
                        check_in=(now + timedelta(days=10)).date(),
                        check_out=(now + timedelta(days=12)).date(),
                        guests=2,
                        nights=2,
                        cleaning_fee_snapshot=45,
                        service_fee_snapshot=30,
                        total_price=445,
                        status="confirmed",
                        user_id=None,
                    )
                )
                db.add(
                    Itinerary(
                        id=iid,
                        booking_id=bid,
                        stay_id="stay-01",
                        thread_id=tid,
                        days=[],
                        estimated_budget=445,
                        user_id=None,
                    )
                )
                db.commit()

                loaded = db.execute(select(Booking).where(Booking.id == bid)).scalar_one()
                self.assertIsNone(loaded.user_id)
            finally:
                db.execute(text("DELETE FROM itineraries WHERE id = :id"), {"id": iid})
                db.execute(text("DELETE FROM bookings WHERE id = :id"), {"id": bid})
                db.execute(text("DELETE FROM agent_threads WHERE thread_id = :tid"), {"tid": tid})
                db.commit()


if __name__ == "__main__":
    unittest.main()
