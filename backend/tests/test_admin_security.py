"""Focused security and read-only scope tests for /api/admin/*."""

import unittest
import uuid

import httpx
from sqlalchemy import delete

from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.db.models import User
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class AdminSecurityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_user_ids: list[uuid.UUID] = []
        self._orig_admin_email = settings.admin_email
        self._orig_admin_emails = settings.admin_emails

    async def asyncTearDown(self) -> None:
        settings.admin_email = self._orig_admin_email
        settings.admin_emails = self._orig_admin_emails
        async with AsyncSessionLocal() as db:
            if self.created_user_ids:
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
    ) -> str:
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        async with AsyncSessionLocal() as db:
            async with db.begin():
                user = User(
                    id=uid,
                    email=email,
                    full_name="Admin Security Test User",
                    phone="+91 9876543210",
                    country="India",
                    preferred_currency="INR",
                    password_hash=hash_password("TabiAdminTest123!"),
                    email_verified=verified,
                    account_status="active",
                )
                db.add(user)
                await db.flush()
                _session, raw_token = await create_user_session(db, user_id=uid)
        return raw_token

    async def test_unauthenticated_admin_snapshot_returns_401(self) -> None:
        settings.admin_emails = "admin@tabi.example"
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            res = await client.get("/api/admin/snapshot")
        self.assertEqual(res.status_code, 401)

    async def test_empty_admin_allowlist_fails_closed_with_403(self) -> None:
        settings.admin_email = ""
        settings.admin_emails = ""
        email = f"verified-{uuid.uuid4().hex[:8]}@tabi.example"
        token = await self._create_user_with_session(email, verified=True)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: token},
        ) as client:
            res = await client.get("/api/admin/snapshot")
        self.assertEqual(res.status_code, 403)

    async def test_non_admin_verified_user_receives_403(self) -> None:
        settings.admin_emails = "owner-admin@tabi.example"
        email = f"normal-{uuid.uuid4().hex[:8]}@tabi.example"
        token = await self._create_user_with_session(email, verified=True)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: token},
        ) as client:
            res = await client.get("/api/admin/snapshot")
        self.assertEqual(res.status_code, 403)

    async def test_unverified_admin_email_receives_403(self) -> None:
        admin_email = f"unverified-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        settings.admin_emails = admin_email
        token = await self._create_user_with_session(admin_email, verified=False)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: token},
        ) as client:
            res = await client.get("/api/admin/snapshot")
        self.assertEqual(res.status_code, 403)

    async def test_verified_configured_admin_receives_200_snapshot(self) -> None:
        admin_email = f"Admin-{uuid.uuid4().hex[:8]}@tabi.example"
        settings.admin_emails = f"other@tabi.example, {admin_email.lower()}"
        token = await self._create_user_with_session(admin_email.lower(), verified=True)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: token},
        ) as client:
            res = await client.get("/api/admin/snapshot")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        for key in (
            "generated_at",
            "stays",
            "bookings",
            "itineraries",
            "users",
            "wishlists",
            "email_logs",
            "ai_stats",
            "system_health",
        ):
            self.assertIn(key, body)

    async def test_admin_mutation_endpoints_deny_normal_users_with_403(self) -> None:
        admin_email = f"ro-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        normal_email = f"ro-normal-{uuid.uuid4().hex[:8]}@tabi.example"
        settings.admin_emails = admin_email
        normal_token = await self._create_user_with_session(normal_email, verified=True)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: normal_token},
        ) as client:
            checks = [
                await client.get("/api/admin/audit-logs"),
                await client.patch(
                    f"/api/admin/users/{uuid.uuid4()}/status",
                    json={"action": "suspend", "confirm": True},
                ),
                await client.patch(
                    f"/api/admin/bookings/{uuid.uuid4()}/status",
                    json={"status": "cancelled", "confirm": True},
                ),
                await client.post(
                    "/api/admin/stays",
                    json={
                        "title": "Blocked Stay",
                        "slug": "blocked-stay",
                        "location": "Goa",
                        "category": "Beach",
                        "price_per_night": 200,
                        "summary": "Blocked",
                        "description": "Blocked",
                    },
                ),
                await client.patch(
                    "/api/admin/stays/stay-1",
                    json={"title": "Blocked"},
                ),
                await client.delete("/api/admin/stays/stay-1?confirm=true"),
                await client.patch(
                    f"/api/admin/itineraries/{uuid.uuid4()}/archive",
                    json={"archived": True, "confirm": True},
                ),
                await client.post(
                    f"/api/admin/email-logs/{uuid.uuid4()}/retry",
                    json={"confirm": True},
                ),
            ]
        for res in checks:
            self.assertEqual(res.status_code, 403)

    async def test_auth_login_and_me_return_server_derived_is_admin_flag(self) -> None:
        admin_email = f"login-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        normal_email = f"login-user-{uuid.uuid4().hex[:8]}@tabi.example"
        secret_other_admin = f"secret-other-{uuid.uuid4().hex[:8]}@tabi.example"
        settings.admin_emails = f"{admin_email}, {secret_other_admin}"

        await self._create_user_with_session(admin_email, verified=True)
        await self._create_user_with_session(normal_email, verified=True)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            admin_login = await client.post(
                "/api/auth/login",
                json={"email": admin_email, "password": "TabiAdminTest123!"},
            )
            self.assertEqual(admin_login.status_code, 200)
            admin_payload = admin_login.json()
            self.assertTrue(admin_payload["is_admin"])
            self.assertNotIn(secret_other_admin, str(admin_payload))

            admin_me = await client.get("/api/auth/me")
            self.assertEqual(admin_me.status_code, 200)
            self.assertTrue(admin_me.json()["is_admin"])

            normal_login = await client.post(
                "/api/auth/login",
                json={"email": normal_email, "password": "TabiAdminTest123!"},
            )
            self.assertEqual(normal_login.status_code, 200)
            self.assertFalse(normal_login.json()["is_admin"])

            normal_me = await client.get("/api/auth/me")
            self.assertEqual(normal_me.status_code, 200)
            self.assertFalse(normal_me.json()["is_admin"])

    async def test_revoked_session_returns_401_on_me_and_admin_snapshot(self) -> None:
        admin_email = f"revoked-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        settings.admin_emails = admin_email
        token = await self._create_user_with_session(admin_email, verified=True)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: token},
        ) as client:
            logout_res = await client.post("/api/auth/logout")
            self.assertEqual(logout_res.status_code, 200)
            me_res = await client.get("/api/auth/me")
            admin_res = await client.get("/api/admin/snapshot")
        self.assertEqual(me_res.status_code, 401)
        self.assertEqual(admin_res.status_code, 401)
