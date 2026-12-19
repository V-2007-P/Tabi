"""Focused unit tests for Brevo HTTPS API transactional email delivery."""

import os
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

import httpx

from app.core.config import Settings, validate_production_config
from app.services.email_service import (
    EmailDeliveryError,
    _send_smtp_email,
    is_email_configured,
    send_password_reset_email,
    send_verification_email,
)


def _brevo_test_settings(**overrides) -> Settings:
    base = dict(
        environment="production",
        database_url="postgresql+asyncpg://tabi_prod:StrongDbPass99@db:5432/tabi_prod",
        sync_database_url="postgresql://tabi_prod:StrongDbPass99@db:5432/tabi_prod",
        redis_url="rediss://default:token@upstash.io:6379",
        tabi_recovery_key=os.urandom(32).hex(),
        brevo_api_key="xkeysib-test-secret-do-not-log",
        brevo_from_email="Tabi Concierge <noreply@tabi.travel>",
        gemini_api_key="dummy_gemini_test_key",
        frontend_origin="https://tabi.example",
        frontend_allowed_origins="https://tabi.example",
        auth_cookie_secure=True,
        auth_cookie_samesite="lax",
    )
    base.update(overrides)
    return Settings(**base)


def _mock_async_client(response=None, exc=None):
    client = MagicMock()
    if exc is not None:
        client.post = AsyncMock(side_effect=exc)
    else:
        client.post = AsyncMock(return_value=response)
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, client


class BrevoEmailServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_1_successful_brevo_verification_and_reset_delivery(self) -> None:
        cfg = _brevo_test_settings()
        self.assertTrue(is_email_configured(cfg))

        fake_resp = MagicMock()
        fake_resp.status_code = 201
        fake_resp.content = b'{"messageId":"<brevo-msg-123@relay>"}'
        fake_resp.json.return_value = {"messageId": "<brevo-msg-123@relay>"}

        cm, client = _mock_async_client(response=fake_resp)
        with patch("app.services.email_service.httpx.AsyncClient", return_value=cm):
            res = await send_verification_email(
                recipient_email="traveler@example.com",
                full_name="Aarav Mehta",
                raw_token="verify-token-abc",
                cfg=cfg,
            )

        self.assertTrue(res["delivered"])
        self.assertEqual(res["provider_message_id"], "<brevo-msg-123@relay>")
        client.post.assert_awaited_once()
        call_args = client.post.await_args
        self.assertEqual(call_args.args[0], "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(call_args.kwargs["headers"]["api-key"], cfg.brevo_api_key)
        self.assertEqual(call_args.kwargs["headers"]["Content-Type"], "application/json")
        payload = call_args.kwargs["json"]
        self.assertEqual(
            payload["sender"],
            {"name": "Tabi Concierge", "email": "noreply@tabi.travel"},
        )
        self.assertEqual(payload["to"], [{"email": "traveler@example.com"}])
        self.assertEqual(payload["subject"], "Verify your Tabi account")
        self.assertIn("verify-token-abc", payload["htmlContent"])
        self.assertIn("verify-token-abc", payload["textContent"])

        cm2, client2 = _mock_async_client(response=fake_resp)
        with patch("app.services.email_service.httpx.AsyncClient", return_value=cm2):
            res2 = await send_password_reset_email(
                recipient_email="traveler@example.com",
                full_name="Aarav Mehta",
                raw_token="reset-token-xyz",
                cfg=cfg,
            )
        self.assertTrue(res2["delivered"])
        self.assertEqual(
            client2.post.await_args.kwargs["json"]["subject"],
            "Reset your Tabi password",
        )

    async def test_2_brevo_auth_errors_are_permanent_and_do_not_leak_key(self) -> None:
        cfg = _brevo_test_settings()
        for status_code in (401, 403):
            fake_resp = MagicMock()
            fake_resp.status_code = status_code
            fake_resp.content = b'{"code":"unauthorized","message":"Key not found"}'
            cm, _ = _mock_async_client(response=fake_resp)
            with patch("app.services.email_service.httpx.AsyncClient", return_value=cm):
                with self.assertRaises(EmailDeliveryError) as ctx:
                    await _send_smtp_email(
                        recipient_email="traveler@example.com",
                        subject="Test",
                        html_body="<p>Hi</p>",
                        text_body="Hi",
                        cfg=cfg,
                    )
            self.assertEqual(ctx.exception.error_code, "brevo_auth_error")
            self.assertFalse(ctx.exception.is_transient)
            self.assertNotIn(cfg.brevo_api_key, ctx.exception.message)

    async def test_3_brevo_network_and_timeout_errors_are_transient(self) -> None:
        cfg = _brevo_test_settings()
        for exc in (
            httpx.ReadTimeout("timed out"),
            httpx.ConnectError("connection refused"),
        ):
            cm, _ = _mock_async_client(exc=exc)
            with patch("app.services.email_service.httpx.AsyncClient", return_value=cm):
                with self.assertRaises(EmailDeliveryError) as ctx:
                    await _send_smtp_email(
                        recipient_email="traveler@example.com",
                        subject="Test",
                        html_body="<p>Hi</p>",
                        text_body="Hi",
                        cfg=cfg,
                    )
            self.assertEqual(ctx.exception.error_code, "network_error")
            self.assertTrue(ctx.exception.is_transient)

    async def test_4_brevo_rate_limit_5xx_and_4xx_error_mapping(self) -> None:
        cfg = _brevo_test_settings()
        cases = [
            (429, "brevo_rate_limit", True),
            (502, "brevo_5xx", True),
            (503, "brevo_5xx", True),
            (400, "brevo_4xx", False),
        ]
        for status_code, expected_code, expected_transient in cases:
            fake_resp = MagicMock()
            fake_resp.status_code = status_code
            fake_resp.content = b"{}"
            cm, _ = _mock_async_client(response=fake_resp)
            with patch("app.services.email_service.httpx.AsyncClient", return_value=cm):
                with self.assertRaises(EmailDeliveryError) as ctx:
                    await _send_smtp_email(
                        recipient_email="traveler@example.com",
                        subject="Test",
                        html_body="<p>Hi</p>",
                        text_body="Hi",
                        cfg=cfg,
                    )
            self.assertEqual(ctx.exception.error_code, expected_code)
            self.assertEqual(ctx.exception.is_transient, expected_transient)

    async def test_5_production_config_and_missing_brevo_behavior(self) -> None:
        cfg = _brevo_test_settings(smtp_username="", smtp_password="", smtp_from_email="")
        validate_production_config(cfg)
        self.assertTrue(is_email_configured(cfg))

        bad_sender_cfg = _brevo_test_settings(brevo_from_email="", smtp_from_email="bad")
        with self.assertRaises(RuntimeError):
            validate_production_config(bad_sender_cfg)

        prod_no_brevo = _brevo_test_settings(
            brevo_api_key="",
            smtp_username="tabi@gmail.com",
            smtp_password="app-password",
            smtp_from_email="Tabi <tabi@gmail.com>",
        )
        self.assertFalse(is_email_configured(prod_no_brevo))
        with self.assertRaises(EmailDeliveryError) as ctx:
            await _send_smtp_email(
                recipient_email="traveler@example.com",
                subject="Test",
                html_body="<p>Hi</p>",
                text_body="Hi",
                cfg=prod_no_brevo,
            )
        self.assertEqual(ctx.exception.error_code, "configuration_error")
        self.assertFalse(ctx.exception.is_transient)


if __name__ == "__main__":
    unittest.main()
