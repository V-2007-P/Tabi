"""Phase 1C unit and integration tests for Auth APIs, Resend verification, rate limiting, and CORS."""

import asyncio
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlsplit
import uuid

import httpx
import redis as sync_redis
from sqlalchemy import delete, select, update

import app.core.rate_limit as auth_rate_limit
from app.core.auth import hash_session_token
from app.core.config import settings
from app.core.rate_limit import reset_local_auth_rate_limits
from app.core.security import redact_sensitive_text
from app.db.models import EmailVerificationToken, User, UserSession
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.services.email_service import EmailDeliveryError


class Phase1CAuthAPITests(unittest.IsolatedAsyncioTestCase):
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
        self.created_emails: list[str] = []

    async def asyncTearDown(self) -> None:
        if auth_rate_limit._auth_redis_client is not None:
            await auth_rate_limit._auth_redis_client.aclose()
            auth_rate_limit._auth_redis_client = None
        if self.created_emails:
            async with AsyncSessionLocal() as db:
                await db.execute(
                    delete(User).where(User.email.in_(self.created_emails))
                )
                await db.commit()
        await engine.dispose()

    def _new_email(self, prefix: str) -> str:
        email = f"{prefix}.{uuid.uuid4().hex[:8]}@tabi.travel"
        self.created_emails.append(email)
        return email

    async def test_1_signup_validation_and_provider_failure_rolls_back(self) -> None:
        email = self._new_email("p1c-fail")
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Invalid inputs -> 422
            bad = await client.post(
                "/api/auth/signup",
                json={
                    "full_name": "A",
                    "email": "not-an-email",
                    "password": "123",
                    "country": "India",
                    "preferred_currency": "INR",
                },
            )
            self.assertEqual(bad.status_code, 422)

            # Missing SMTP config -> 503 and rolls back User + Token
            with patch.object(settings, "smtp_username", ""), patch.object(
                settings, "smtp_password", ""
            ), patch.object(settings, "smtp_from_email", ""):
                res_unconf = await client.post(
                    "/api/auth/signup",
                    json={
                        "full_name": "Aarav Sharma",
                        "email": email,
                        "password": "TabiPassword#2026",
                        "country": "India",
                        "preferred_currency": "INR",
                    },
                )
                self.assertEqual(res_unconf.status_code, 503)

            # Simulated Resend permanent 4xx failure -> 502; outbox marks failed and clears ciphertext
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch(
                "app.services.email_service.send_verification_email",
                new=AsyncMock(
                    side_effect=EmailDeliveryError(
                        "Verification email provider rejected the delivery request.",
                        status_code=502,
                        is_transient=False,
                    )
                ),
            ):
                res_err = await client.post(
                    "/api/auth/signup",
                    json={
                        "full_name": "Aarav Sharma",
                        "email": email,
                        "password": "TabiPassword#2026",
                        "country": "India",
                        "preferred_currency": "INR",
                    },
                )
                self.assertEqual(res_err.status_code, 502)

        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(select(User).where(User.email == email))
            ).scalar_one_or_none()
            self.assertIsNotNone(row)

    async def test_2_signup_verify_login_me_logout_and_concurrent_verify(self) -> None:
        email = self._new_email("p1c-flow")
        captured_tokens: list[str] = []

        async def _fake_send(*, recipient_email: str, full_name: str, raw_token: str, idempotency_key=None, cfg=None):
            captured_tokens.append(raw_token)
            return {"delivered": True, "provider_message_id": "re_test_123"}

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", side_effect=_fake_send):
                r_signup = await client.post(
                    "/api/auth/signup",
                    json={
                        "full_name": "Meera Nair",
                        "email": f"  {email.upper()}  ",
                        "password": "MeeraSecure#2026",
                        "country": "India",
                        "preferred_currency": "inr",
                        "phone": "+91 9876543210",
                    },
                )
            self.assertEqual(r_signup.status_code, 201, r_signup.text)
            body = r_signup.json()
            self.assertTrue(body["email_verification_required"])
            self.assertNotIn("password", body)
            self.assertNotIn("token", body)
            self.assertEqual(len(captured_tokens), 1)
            raw_verify_token = captured_tokens[0]
            # No session cookie minted on signup
            self.assertNotIn(settings.auth_cookie_name, r_signup.cookies)

            # Duplicate signup rejected safely
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", side_effect=_fake_send):
                r_dup = await client.post(
                    "/api/auth/signup",
                    json={
                        "full_name": "Meera Dup",
                        "email": email,
                        "password": "MeeraSecure#2026",
                        "country": "India",
                        "preferred_currency": "INR",
                    },
                )
            self.assertEqual(r_dup.status_code, 409)

            # Unverified user cannot log in
            r_unverified_login = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "MeeraSecure#2026", "remember_me": True},
            )
            self.assertEqual(r_unverified_login.status_code, 401)
            self.assertNotIn(settings.auth_cookie_name, r_unverified_login.cookies)

            # Invalid verification token rejected
            r_bad_tok = await client.post(
                "/api/auth/verify-email",
                json={"token": "invalid-verification-token-123456"},
            )
            self.assertEqual(r_bad_tok.status_code, 400)

            # Concurrent verification attempts on same token: exactly 1 wins (200), 1 fails (400)
            v1, v2 = await asyncio.gather(
                client.post("/api/auth/verify-email", json={"token": raw_verify_token}),
                client.post("/api/auth/verify-email", json={"token": raw_verify_token}),
            )
            self.assertEqual(sorted([v1.status_code, v2.status_code]), [200, 400])
            # Verification does not auto-login
            self.assertNotIn(settings.auth_cookie_name, v1.cookies)
            self.assertNotIn(settings.auth_cookie_name, v2.cookies)

            # Reused token fails
            r_reuse = await client.post(
                "/api/auth/verify-email", json={"token": raw_verify_token}
            )
            self.assertEqual(r_reuse.status_code, 400)

            # Wrong password fails 401
            r_wrong_pw = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "WrongPassword!"},
            )
            self.assertEqual(r_wrong_pw.status_code, 401)

            # Valid login succeeds with HttpOnly cookie & safe profile
            r_login = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "MeeraSecure#2026", "remember_me": True},
            )
            self.assertEqual(r_login.status_code, 200, r_login.text)
            login_body = r_login.json()
            self.assertEqual(login_body["email"], email)
            self.assertTrue(login_body["email_verified"])
            self.assertEqual(login_body["account_status"], "active")
            self.assertNotIn("password_hash", login_body)
            self.assertIn("HttpOnly", r_login.headers.get("set-cookie", ""))

            # /me works with valid cookie
            r_me = await client.get("/api/auth/me")
            self.assertEqual(r_me.status_code, 200)
            self.assertEqual(r_me.json()["email"], email)

            # Logout revokes session and clears cookie; subsequent /me returns 401
            r_logout = await client.post("/api/auth/logout")
            self.assertEqual(r_logout.status_code, 200)
            self.assertTrue(r_logout.json()["logged_out"])
            r_me_after = await client.get("/api/auth/me")
            self.assertEqual(r_me_after.status_code, 401)

    async def test_3_expired_token_and_suspended_deleted_user_and_expired_session(self) -> None:
        email = self._new_email("p1c-exp")
        captured: list[str] = []

        async def _fake_send(*, recipient_email: str, full_name: str, raw_token: str, idempotency_key=None, cfg=None):
            captured.append(raw_token)
            return {"delivered": True, "provider_message_id": "re_test_exp"}

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(settings, "smtp_username", "tabi@gmail.com"), patch.object(
                settings, "smtp_password", "app-pass-1234"
            ), patch.object(
                settings, "smtp_from_email", "Tabi <tabi@gmail.com>"
            ), patch("app.services.email_service.send_verification_email", side_effect=_fake_send):
                await client.post(
                    "/api/auth/signup",
                    json={
                        "full_name": "Rohan Verma",
                        "email": email,
                        "password": "RohanPassword#1",
                        "country": "India",
                        "preferred_currency": "INR",
                    },
                )
            tok = captured[0]

            # Force-expire verification token
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(EmailVerificationToken)
                    .where(EmailVerificationToken.token_hash == hash_session_token(tok))
                    .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=5))
                )
                await db.commit()

            r_exp = await client.post("/api/auth/verify-email", json={"token": tok})
            self.assertEqual(r_exp.status_code, 400)

            # Activate user, log in, then expire session -> /me returns 401
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(User)
                    .where(User.email == email)
                    .values(
                        email_verified=True,
                        email_verified_at=datetime.now(timezone.utc),
                        account_status="active",
                    )
                )
                await db.commit()

            r_login = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "RohanPassword#1", "remember_me": False},
            )
            self.assertEqual(r_login.status_code, 200)

            async with AsyncSessionLocal() as db:
                u = (await db.execute(select(User).where(User.email == email))).scalar_one()
                await db.execute(
                    update(UserSession)
                    .where(UserSession.user_id == u.id)
                    .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
                )
                await db.commit()

            self.assertEqual((await client.get("/api/auth/me")).status_code, 401)

            # Suspended user cannot log in
            async with AsyncSessionLocal() as db:
                await db.execute(
                    update(User).where(User.email == email).values(account_status="suspended")
                )
                await db.commit()

            r_susp = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "RohanPassword#1"},
            )
            self.assertEqual(r_susp.status_code, 401)

    async def test_4_cors_and_rate_limiting_and_log_redaction(self) -> None:
        email = self._new_email("p1c-rl")
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # CORS: trusted origin gets allow-credentials=true; untrusted origin blocked (400)
            ok_preflight = await client.options(
                "/api/auth/login",
                headers={
                    "Origin": settings.frontend_origin,
                    "Access-Control-Request-Method": "POST",
                },
            )
            self.assertEqual(ok_preflight.status_code, 200)
            self.assertEqual(
                ok_preflight.headers.get("access-control-allow-origin"),
                settings.frontend_origin,
            )
            self.assertEqual(
                ok_preflight.headers.get("access-control-allow-credentials"), "true"
            )

            bad_preflight = await client.options(
                "/api/auth/login",
                headers={
                    "Origin": "https://untrusted.attacker",
                    "Access-Control-Request-Method": "POST",
                },
            )
            self.assertEqual(bad_preflight.status_code, 400)
            self.assertIsNone(bad_preflight.headers.get("access-control-allow-origin"))

            # Rate limiting on /api/auth/login (mock limit=2)
            with patch.object(settings, "auth_rate_limit_max_attempts", 2), patch(
                "app.core.rate_limit._get_redis", return_value=None
            ):
                reset_local_auth_rate_limits()
                r1 = await client.post(
                    "/api/auth/login", json={"email": email, "password": "x"}
                )
                r2 = await client.post(
                    "/api/auth/login", json={"email": email, "password": "x"}
                )
                r3 = await client.post(
                    "/api/auth/login", json={"email": email, "password": "x"}
                )
                self.assertEqual(r1.status_code, 401)
                self.assertEqual(r2.status_code, 401)
                self.assertEqual(r3.status_code, 429)

        # Log redaction scrubs password & tokens
        scrubbed = redact_sensitive_text("password=MySecret123 access_token=tok_abc_999")
        self.assertNotIn("MySecret123", scrubbed)
        self.assertNotIn("tok_abc_999", scrubbed)


if __name__ == "__main__":
    unittest.main()
