"""Milestone 2 Step 2 tests: User-scoped Wishlist APIs & cross-user isolation."""

import unittest
import uuid

import httpx
import redis as sync_redis
from sqlalchemy import delete, func, select

import app.core.rate_limit as auth_rate_limit
from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.db.models import Stay, User, Wishlist
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class Milestone2Step2WishlistTests(unittest.IsolatedAsyncioTestCase):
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

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        if self.created_user_ids:
            async with AsyncSessionLocal() as db:
                await db.execute(
                    delete(User).where(User.id.in_(self.created_user_ids))
                )
                await db.commit()
        await engine.dispose()

    async def _create_user_with_session(
        self,
        email: str,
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
                        full_name="Wishlist User",
                        country="India",
                        preferred_currency="INR",
                        password_hash=hash_password("TabiWishlist123!"),
                        email_verified=verified,
                        account_status="active" if verified else "pending_verification",
                    )
                )
                await db.flush()
                _, raw_token = await create_user_session(db, uid, remember_me=True)
        return uid, raw_token

    async def test_unauthenticated_and_unverified_wishlist_rejected(self) -> None:
        _, unverified_token = await self._create_user_with_session(
            f"wl-unv-{uuid.uuid4().hex[:8]}@example.com",
            verified=False,
        )

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            self.assertEqual((await client.get("/api/account/wishlist")).status_code, 401)
            self.assertEqual((await client.post("/api/account/wishlist/stay-01")).status_code, 401)
            self.assertEqual((await client.delete("/api/account/wishlist/stay-01")).status_code, 401)
            self.assertEqual((await client.delete("/api/account/wishlist")).status_code, 401)

            client.cookies.set(settings.auth_cookie_name, unverified_token)
            self.assertEqual((await client.get("/api/account/wishlist")).status_code, 403)
            self.assertEqual((await client.post("/api/account/wishlist/stay-01")).status_code, 403)

    async def test_wishlist_crud_idempotency_and_cross_user_isolation(self) -> None:
        uid_a, token_a = await self._create_user_with_session(
            f"wl-a-{uuid.uuid4().hex[:8]}@example.com"
        )
        uid_b, token_b = await self._create_user_with_session(
            f"wl-b-{uuid.uuid4().hex[:8]}@example.com"
        )

        async with AsyncSessionLocal() as db:
            stay_ids = (
                await db.execute(select(Stay.id).order_by(Stay.id).limit(3))
            ).scalars().all()
        self.assertGreaterEqual(len(stay_ids), 3)
        s1, s2, s3 = stay_ids[0], stay_ids[1], stay_ids[2]

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client_a, \
                   httpx.AsyncClient(transport=transport, base_url="http://test") as client_b:
            client_a.cookies.set(settings.auth_cookie_name, token_a)
            client_b.cookies.set(settings.auth_cookie_name, token_b)

            # Invalid stay ID -> 404
            self.assertEqual(
                (await client_a.post("/api/account/wishlist/nonexistent-stay-xyz")).status_code,
                404,
            )
            self.assertEqual(
                (await client_a.delete("/api/account/wishlist/nonexistent-stay-xyz")).status_code,
                404,
            )

            # User A adds s1 twice (idempotent, no duplicate row) and s2
            res1 = await client_a.post(f"/api/account/wishlist/{s1}")
            self.assertEqual(res1.status_code, 200)
            self.assertEqual(res1.json()["saved"], True)
            self.assertEqual(res1.json()["count"], 1)

            res1_dup = await client_a.post(f"/api/account/wishlist/{s1}")
            self.assertEqual(res1_dup.status_code, 200)
            self.assertEqual(res1_dup.json()["count"], 1)

            res2 = await client_a.post(f"/api/account/wishlist/{s2}")
            self.assertEqual(res2.status_code, 200)
            self.assertEqual(res2.json()["count"], 2)

            # User B sees empty wishlist and cannot remove/clear User A's items
            list_b = (await client_b.get("/api/account/wishlist")).json()
            self.assertEqual(list_b["count"], 0)

            await client_b.delete(f"/api/account/wishlist/{s1}")
            await client_b.post(f"/api/account/wishlist/{s3}")
            await client_b.delete("/api/account/wishlist")  # clears only B

            # User A still has s1 and s2 intact
            list_a = (await client_a.get("/api/account/wishlist")).json()
            self.assertEqual(list_a["count"], 2)
            self.assertEqual(set(list_a["stay_ids"]), {s1, s2})
            self.assertTrue(all("title" in item and "hero_image" in item for item in list_a["items"]))

            # Removing a missing stay (s3 for A) is safe and keeps count=2
            rem_missing = await client_a.delete(f"/api/account/wishlist/{s3}")
            self.assertEqual(rem_missing.status_code, 200)
            self.assertEqual(rem_missing.json()["saved"], False)
            self.assertEqual(rem_missing.json()["count"], 2)

            # Removing s1 leaves s2
            rem_s1 = await client_a.delete(f"/api/account/wishlist/{s1}")
            self.assertEqual(rem_s1.status_code, 200)
            self.assertEqual(rem_s1.json()["count"], 1)

            # Clear all for User A
            cleared = await client_a.delete("/api/account/wishlist")
            self.assertEqual(cleared.status_code, 200)
            self.assertEqual(cleared.json()["deleted_count"], 1)

            final_a = (await client_a.get("/api/account/wishlist")).json()
            self.assertEqual(final_a["count"], 0)

        async with AsyncSessionLocal() as db:
            cnt = (
                await db.execute(
                    select(func.count()).select_from(Wishlist).where(Wishlist.user_id.in_([uid_a, uid_b]))
                )
            ).scalar_one()
            self.assertEqual(cnt, 0)
