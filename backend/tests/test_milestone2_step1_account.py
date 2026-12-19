"""Milestone 2 Step 1 tests: Profile, Preferences & Account Deletion."""

from datetime import date, timedelta
import unittest
import uuid

import httpx
import redis as sync_redis
from sqlalchemy import delete, select

import app.core.rate_limit as auth_rate_limit
from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.db.models import Booking, Stay, User, UserSession
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class Milestone2Step1AccountTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        reset_local_auth_rate_limits()
        auth_rate_limit._auth_redis_client = None
        if settings.redis_url:
            sr = sync_redis.from_url(settings.redis_url, decode_responses=True)
            try:
                keys = sr.keys("tabi:auth:rl:*")
                if keys:
                    sr.delete(*keys)
            finally:
                sr.close()
        self.created_user_ids: list[uuid.UUID] = []
        self.created_booking_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        async with AsyncSessionLocal() as db:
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

    async def _create_user_with_session(
        self,
        email: str,
        password: str = "TabiAccount123!",
        *,
        verified: bool = True,
    ) -> tuple[uuid.UUID, str]:
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        async with AsyncSessionLocal() as db:
            async with db.begin():
                db.add(
                    User(
                        id=uid,
                        email=email,
                        full_name="Test Traveller",
                        phone="+91 9876543210",
                        country="India",
                        preferred_currency="INR",
                        password_hash=hash_password(password),
                        email_verified=verified,
                        account_status="active" if verified else "pending_verification",
                    )
                )
                await db.flush()
                _, raw_token = await create_user_session(db, uid, remember_me=True)
        return uid, raw_token

    async def test_unauthenticated_and_unverified_rejected(self) -> None:
        _, unverified_token = await self._create_user_with_session(
            f"m2-unverified-{uuid.uuid4().hex[:8]}@example.com",
            verified=False,
        )

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Unauthenticated -> 401
            self.assertEqual(
                (await client.patch("/api/account/profile", json={"full_name": "X"})).status_code,
                401,
            )
            self.assertEqual(
                (await client.get("/api/account/preferences")).status_code,
                401,
            )
            self.assertEqual(
                (await client.patch("/api/account/preferences", json={"personalized_ai": False})).status_code,
                401,
            )
            self.assertEqual(
                (
                    await client.request(
                        "DELETE",
                        "/api/account",
                        json={"password": "x", "confirmation": "DELETE"},
                    )
                ).status_code,
                401,
            )

            # 2. Unverified session -> 403
            cookies = {settings.auth_cookie_name: unverified_token}
            self.assertEqual(
                (
                    await client.patch(
                        "/api/account/profile",
                        json={"full_name": "Verified Attempt"},
                        cookies=cookies,
                    )
                ).status_code,
                403,
            )
            self.assertEqual(
                (await client.get("/api/account/preferences", cookies=cookies)).status_code,
                403,
            )

    async def test_profile_and_preferences_allowlisting_and_isolation(self) -> None:
        uid_a, token_a = await self._create_user_with_session(
            f"m2-a-{uuid.uuid4().hex[:8]}@example.com"
        )
        uid_b, token_b = await self._create_user_with_session(
            f"m2-b-{uuid.uuid4().hex[:8]}@example.com"
        )

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            cookies_a = {settings.auth_cookie_name: token_a}
            cookies_b = {settings.auth_cookie_name: token_b}

            # Unknown profile fields rejected (422)
            for bad_payload in [
                {"email_verified": False},
                {"account_status": "suspended"},
                {"id": str(uid_b)},
                {"password_hash": "hacked"},
                {"email": "other@example.com"},
            ]:
                res_bad = await client.patch(
                    "/api/account/profile", json=bad_payload, cookies=cookies_a
                )
                self.assertEqual(res_bad.status_code, 422)

            # Valid profile update for User A reflects in /api/auth/me
            res_upd = await client.patch(
                "/api/account/profile",
                json={
                    "full_name": "Aarav Mehta",
                    "phone": "+91 9000011111",
                    "country": "Japan",
                    "preferred_currency": "jpy",
                },
                cookies=cookies_a,
            )
            self.assertEqual(res_upd.status_code, 200)
            body = res_upd.json()
            self.assertEqual(body["full_name"], "Aarav Mehta")
            self.assertEqual(body["country"], "Japan")
            self.assertEqual(body["preferred_currency"], "JPY")

            me_a = (await client.get("/api/auth/me", cookies=cookies_a)).json()
            self.assertEqual(me_a["full_name"], "Aarav Mehta")
            self.assertEqual(me_a["preferred_currency"], "JPY")

            # User B remains untouched
            me_b = (await client.get("/api/auth/me", cookies=cookies_b)).json()
            self.assertEqual(me_b["full_name"], "Test Traveller")
            self.assertEqual(me_b["preferred_currency"], "INR")

            # Unknown or non-boolean preference keys rejected (422)
            self.assertEqual(
                (
                    await client.patch(
                        "/api/account/preferences",
                        json={"is_admin": True},
                        cookies=cookies_a,
                    )
                ).status_code,
                422,
            )
            self.assertEqual(
                (
                    await client.patch(
                        "/api/account/preferences",
                        json={"personalized_ai": "yes"},
                        cookies=cookies_a,
                    )
                ).status_code,
                422,
            )

            # Preferences defaults & persistence
            prefs_init = (await client.get("/api/account/preferences", cookies=cookies_a)).json()
            self.assertEqual(prefs_init["booking_confirmations"], True)
            self.assertEqual(prefs_init["editorial_dispatches"], False)

            prefs_patch = await client.patch(
                "/api/account/preferences",
                json={"editorial_dispatches": True, "personalized_ai": False},
                cookies=cookies_a,
            )
            self.assertEqual(prefs_patch.status_code, 200)
            self.assertEqual(prefs_patch.json()["editorial_dispatches"], True)
            self.assertEqual(prefs_patch.json()["personalized_ai"], False)

            # User B preferences remain isolated
            prefs_b = (await client.get("/api/account/preferences", cookies=cookies_b)).json()
            self.assertEqual(prefs_b["editorial_dispatches"], False)
            self.assertEqual(prefs_b["personalized_ai"], True)

    async def test_account_deletion_reauth_session_revocation_and_booking_preservation(self) -> None:
        uid, token = await self._create_user_with_session(
            f"m2-del-{uuid.uuid4().hex[:8]}@example.com",
            password="DeleteMePass123!",
        )

        # Attach a historical booking to this user and verify it survives soft-deletion
        booking_id = uuid.uuid4()
        self.created_booking_ids.append(booking_id)
        async with AsyncSessionLocal() as db:
            stay_id = (await db.execute(select(Stay.id).limit(1))).scalar_one()
            db.add(
                Booking(
                    id=booking_id,
                    stay_id=stay_id,
                    user_id=uid,
                    guest_name="Test Traveller",
                    guest_email="del@example.com",
                    check_in=date.today() + timedelta(days=10),
                    check_out=date.today() + timedelta(days=12),
                    guests=2,
                    nights=2,
                    cleaning_fee_snapshot=45,
                    service_fee_snapshot=25,
                    total_price=350,
                    status="confirmed",
                )
            )
            await db.commit()

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            cookies = {settings.auth_cookie_name: token}

            # Wrong confirmation -> 422
            res_bad_conf = await client.request(
                "DELETE",
                "/api/account",
                json={"password": "DeleteMePass123!", "confirmation": "YES"},
                cookies=cookies,
            )
            self.assertEqual(res_bad_conf.status_code, 422)

            # Incorrect password -> 403
            res_wrong_pw = await client.request(
                "DELETE",
                "/api/account",
                json={"password": "WrongPassword999!", "confirmation": "DELETE"},
                cookies=cookies,
            )
            self.assertEqual(res_wrong_pw.status_code, 403)

            # Valid deletion -> 200, revokes all sessions, clears cookie
            res_del = await client.request(
                "DELETE",
                "/api/account",
                json={"password": "DeleteMePass123!", "confirmation": "DELETE"},
                cookies=cookies,
            )
            self.assertEqual(res_del.status_code, 200)
            self.assertEqual(res_del.json()["deleted"], True)

            # Subsequent /api/auth/me with old token returns 401
            self.assertEqual(
                (await client.get("/api/auth/me", cookies=cookies)).status_code,
                401,
            )

        # Verify soft-delete, revoked sessions, and preserved booking in PostgreSQL
        async with AsyncSessionLocal() as db:
            user_row = (await db.execute(select(User).where(User.id == uid))).scalar_one()
            self.assertEqual(user_row.account_status, "deleted")
            self.assertIsNotNone(user_row.deleted_at)

            sessions = (
                await db.execute(select(UserSession).where(UserSession.user_id == uid))
            ).scalars().all()
            self.assertTrue(all(s.revoked_at is not None for s in sessions))

            booking_row = (
                await db.execute(select(Booking).where(Booking.id == booking_id))
            ).scalar_one()
            self.assertEqual(booking_row.status, "confirmed")
            self.assertEqual(booking_row.total_price, 350)
