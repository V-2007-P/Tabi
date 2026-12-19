"""Focused unit and integration tests for Gmail SMTP transport and recipient security."""

from email.message import EmailMessage
import smtplib
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

from app.agent.nodes import email_node
from app.core.config import Settings
from app.db.models import AgentThread, User
from app.db.session import AsyncSessionLocal
from app.services.email_service import (
    EmailDeliveryError,
    _send_smtp_email,
    is_email_configured,
)


def _smtp_test_settings(**overrides) -> Settings:
    base = dict(
        smtp_host="smtp.gmail.com",
        smtp_port=587,
        smtp_username="tabi.sender@gmail.com",
        smtp_password="dummy-app-password",
        smtp_from_email="Tabi <tabi.sender@gmail.com>",
        smtp_use_tls=True,
    )
    base.update(overrides)
    return Settings(**base)


class SmtpEmailServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_1_successful_multipart_html_and_text_delivery(self) -> None:
        sent_messages: list[EmailMessage] = []
        tls_called = {"ehlo": 0, "starttls": 0, "login": None}

        class _FakeSMTP:
            def __init__(self, host, port, timeout=15):
                self.host = host
                self.port = port

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def ehlo(self):
                tls_called["ehlo"] += 1

            def starttls(self, context=None):
                tls_called["starttls"] += 1

            def login(self, username, password):
                tls_called["login"] = (username, password)

            def send_message(self, msg: EmailMessage):
                sent_messages.append(msg)

        cfg = _smtp_test_settings()
        self.assertTrue(is_email_configured(cfg))

        with patch("app.services.email_service.smtplib.SMTP", _FakeSMTP):
            res = await _send_smtp_email(
                recipient_email="traveler@example.com",
                subject="Verify your Tabi account",
                html_body="<html><body><p>Hello HTML</p></body></html>",
                text_body="Hello Plain",
                cfg=cfg,
            )

        self.assertTrue(res["delivered"])
        self.assertTrue(str(res["provider_message_id"]).startswith("<"))
        self.assertEqual(tls_called["starttls"], 1)
        self.assertEqual(tls_called["ehlo"], 2)
        self.assertEqual(
            tls_called["login"], ("tabi.sender@gmail.com", "dummy-app-password")
        )
        self.assertEqual(len(sent_messages), 1)
        msg = sent_messages[0]
        self.assertEqual(msg["To"], "traveler@example.com")
        self.assertEqual(msg["From"], "Tabi <tabi.sender@gmail.com>")
        self.assertEqual(msg["Subject"], "Verify your Tabi account")
        self.assertTrue(msg.is_multipart())
        parts = {p.get_content_type(): p.get_content() for p in msg.iter_parts()}
        self.assertIn("Hello Plain", parts["text/plain"])
        self.assertIn("Hello HTML", parts["text/html"])

    async def test_2_smtp_auth_transient_and_recipient_error_mapping(self) -> None:
        cfg = _smtp_test_settings()

        for exc_to_raise, expected_code, expected_transient in [
            (
                smtplib.SMTPAuthenticationError(535, b"5.7.8 Username and Password not accepted"),
                "smtp_auth_error",
                False,
            ),
            (
                smtplib.SMTPRecipientsRefused({"bad@example.com": (550, b"5.1.1 User unknown")}),
                "smtp_5xx",
                False,
            ),
            (
                smtplib.SMTPResponseException(421, b"4.7.0 Try again later"),
                "smtp_4xx",
                True,
            ),
            (
                TimeoutError("SMTP socket timed out"),
                "network_error",
                True,
            ),
        ]:
            class _FailingSMTP:
                def __init__(self, *args, **kwargs):
                    pass

                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    return False

                def ehlo(self):
                    pass

                def starttls(self, context=None):
                    pass

                def login(self, username, password):
                    if isinstance(exc_to_raise, smtplib.SMTPAuthenticationError):
                        raise exc_to_raise

                def send_message(self, msg):
                    raise exc_to_raise

            with patch("app.services.email_service.smtplib.SMTP", _FailingSMTP):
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

    async def test_3_email_node_enforces_authenticated_user_email(self) -> None:
        uid = uuid.uuid4()
        tid = f"smtp-auth-thread-{uuid.uuid4().hex[:8]}"
        registered_email = f"verified.{uuid.uuid4().hex[:6]}@example.com"
        attacker_email = "arbitrary.chat@evil.example"

        fake_user_id_result = MagicMock()
        fake_user_id_result.scalar_one_or_none.return_value = uid
        fake_email_result = MagicMock()
        fake_email_result.scalar_one_or_none.return_value = registered_email

        fake_db = MagicMock()
        fake_db.execute = AsyncMock(side_effect=[fake_user_id_result, fake_email_result])
        fake_cm = MagicMock()
        fake_cm.__aenter__ = AsyncMock(return_value=fake_db)
        fake_cm.__aexit__ = AsyncMock(return_value=False)

        with patch("app.agent.nodes.AsyncSessionLocal", return_value=fake_cm), patch(
            "app.agent.nodes.dispatch_travel_dossier",
            new=AsyncMock(
                return_value={
                    "sent": True,
                    "ready_to_send": True,
                    "mode": "smtp",
                    "recipient_email": registered_email,
                }
            ),
        ) as mock_dispatch:
            res = await email_node(
                {
                    "thread_id": tid,
                    "user_input": f"Send my itinerary to {attacker_email}",
                    "action_payload": {"recipient_email": attacker_email},
                    "booking_draft": {"guest_email": attacker_email},
                    "selected_stay": {"title": "Himalayan Cedar Villa"},
                    "itinerary": {"days": []},
                }
            )

        mock_dispatch.assert_awaited_once()
        self.assertEqual(
            mock_dispatch.await_args.kwargs["recipient_email"],
            registered_email,
        )
        self.assertIn(registered_email, res["assistant_reply"])
        self.assertNotIn(attacker_email, res["assistant_reply"])


if __name__ == "__main__":
    unittest.main()
