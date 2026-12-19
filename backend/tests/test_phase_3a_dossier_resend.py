"""Phase 3A tests: Native Resend travel dossier delivery and n8n removal."""

import unittest
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from sqlalchemy import delete, select

from app.agent.nodes import email_node
from app.core.config import Settings
from app.db.models import AgentThread, Itinerary, Stay
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.services.dossier_service import (
    compute_dossier_idempotency_key,
    dispatch_travel_dossier,
    render_travel_dossier_html,
    render_travel_dossier_text,
)
from app.services.email_service import EmailDeliveryError


class Phase3ADossierResendTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_thread_ids: list[str] = []
        self.created_itinerary_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            if self.created_itinerary_ids:
                await db.execute(
                    delete(Itinerary).where(
                        Itinerary.id.in_(self.created_itinerary_ids)
                    )
                )
            if self.created_thread_ids:
                await db.execute(
                    delete(AgentThread).where(
                        AgentThread.thread_id.in_(self.created_thread_ids)
                    )
                )
            await db.commit()
        await engine.dispose()

    def _sample_dossier(self) -> dict:
        return {
            "stay": {
                "id": "stay-01",
                "title": "Palm Cove Sanctuary",
                "location": "Goa, India",
                "price_per_night": 200,
                "max_guests": 4,
                "images": {"hero": "/images/stays/goa.jpg"},
            },
            "booking": {
                "booking_id": "TB-1234",
                "confirmed": True,
                "nights": 2,
                "guests": 2,
                "check_in": "2028-09-01",
                "check_out": "2028-09-03",
                "cleaning_fee": 45,
                "service_fee": 32,
                "total_price": 477,
            },
            "itinerary": {
                "stay_title": "Palm Cove Sanctuary",
                "location": "Goa, India",
                "estimated_budget": 647,
                "days": [
                    {
                        "day": 1,
                        "title": "Arrival & Coast",
                        "morning": "Check in",
                        "afternoon": "Beach walk",
                        "evening": "Sunset dinner",
                    }
                ],
            },
        }

    def test_render_html_and_text_and_idempotency_key(self) -> None:
        dossier = self._sample_dossier()
        subject, html_body = render_travel_dossier_html(
            dossier, "guest@example.com", "thread-1"
        )
        self.assertIn("Palm Cove Sanctuary", subject)
        self.assertIn("Palm Cove Sanctuary", html_body)
        self.assertIn("Day 1", html_body)
        self.assertIn("$647", html_body)

        text_body = render_travel_dossier_text(dossier, "guest@example.com", "thread-1")
        self.assertIn("TABI TRAVEL DOSSIER", text_body)
        self.assertIn("Day 1: Arrival & Coast", text_body)

        k1 = compute_dossier_idempotency_key(
            thread_id="thread-1",
            itinerary_id="it-1",
            recipient_email="Guest@Example.com",
            dossier_payload=dossier,
        )
        k2 = compute_dossier_idempotency_key(
            thread_id="thread-1",
            itinerary_id="it-1",
            recipient_email="guest@example.com",
            dossier_payload=dossier,
        )
        k3 = compute_dossier_idempotency_key(
            thread_id="thread-1",
            itinerary_id="it-1",
            recipient_email="other@example.com",
            dossier_payload=dossier,
        )
        self.assertEqual(k1, k2)
        self.assertNotEqual(k1, k3)
        self.assertTrue(k1.startswith("dossier:"))

    async def test_dispatch_success_retry_failure_and_invalid_recipient(self) -> None:
        dossier = self._sample_dossier()

        # Invalid recipient never invokes provider
        with patch(
            "app.services.dossier_service.send_travel_dossier_email", new=AsyncMock()
        ) as mock_send:
            bad = await dispatch_travel_dossier(dossier, "not-an-email", "t-1")
            self.assertFalse(bad["sent"])
            self.assertEqual(bad["mode"], "invalid-recipient")
            mock_send.assert_not_awaited()

        # Unconfigured SMTP returns queued-fallback and does not mark emailed
        unconf_cfg = Settings(smtp_username="", smtp_password="", smtp_from_email="")
        with patch(
            "app.services.dossier_service._mark_itinerary_email_sent", new=AsyncMock()
        ) as mock_mark:
            res = await dispatch_travel_dossier(
                dossier, "guest@example.com", "t-1", cfg=unconf_cfg
            )
            self.assertFalse(res["sent"])
            self.assertEqual(res["mode"], "queued-fallback")
            self.assertEqual(res["error_code"], "configuration_error")
            self.assertIn("html_preview", res)
            mock_mark.assert_not_awaited()

        # Transient 4xx retry -> succeeds on 2nd attempt -> marks emailed
        with patch(
            "app.services.dossier_service.send_travel_dossier_email",
            new=AsyncMock(
                side_effect=[
                    EmailDeliveryError(
                        "Temporary failure", status_code=502, error_code="smtp_4xx", is_transient=True
                    ),
                    {"delivered": True, "provider_message_id": "<msg_123@tabi.example>"},
                ]
            ),
        ) as mock_retry, patch(
            "app.services.dossier_service._mark_itinerary_email_sent", new=AsyncMock()
        ) as mock_mark:
            ok = await dispatch_travel_dossier(
                dossier, "guest@example.com", "t-1", max_transient_attempts=2
            )
            self.assertTrue(ok["sent"])
            self.assertEqual(ok["mode"], "smtp")
            self.assertEqual(ok["provider_message_id"], "<msg_123@tabi.example>")
            self.assertEqual(mock_retry.await_count, 2)
            mock_mark.assert_awaited_once()

        # Permanent 4xx fails immediately without retrying and without marking emailed
        with patch(
            "app.services.dossier_service.send_travel_dossier_email",
            new=AsyncMock(
                side_effect=EmailDeliveryError(
                    "Invalid recipient",
                    status_code=502,
                    error_code="smtp_5xx",
                    is_transient=False,
                )
            ),
        ) as mock_perm, patch(
            "app.services.dossier_service._mark_itinerary_email_sent", new=AsyncMock()
        ) as mock_mark:
            fail = await dispatch_travel_dossier(
                dossier, "guest@example.com", "t-1", max_transient_attempts=3
            )
            self.assertFalse(fail["sent"])
            self.assertEqual(fail["mode"], "delivery-failed")
            self.assertEqual(mock_perm.await_count, 1)
            mock_mark.assert_not_awaited()

    async def test_send_report_preview_and_email_node_mark_itinerary_only_on_delivery(
        self,
    ) -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            t_resp = await client.post("/api/agent/threads", json={})
            self.assertEqual(t_resp.status_code, 201)
            tid = t_resp.json()["thread_id"]
            tok = t_resp.json()["thread_token"]
            self.created_thread_ids.append(tid)

            # Seed an itinerary tied to this guest thread
            async with AsyncSessionLocal() as db:
                stay = (
                    await db.execute(select(Stay).order_by(Stay.id.asc()).limit(1))
                ).scalar_one()
                it_id = uuid.uuid4()
                self.created_itinerary_ids.append(it_id)
                db.add(
                    Itinerary(
                        id=it_id,
                        stay_id=stay.id,
                        thread_id=tid,
                        user_id=None,
                        days=self._sample_dossier()["itinerary"]["days"],
                        estimated_budget=500,
                        email_sent=False,
                    )
                )
                await db.commit()

            # Mock graph state snapshot for send-report & dossier-preview
            mock_snapshot = MagicMock()
            mock_snapshot.values = {
                "selected_stay": self._sample_dossier()["stay"],
                "booking_draft": self._sample_dossier()["booking"],
                "itinerary": {
                    **self._sample_dossier()["itinerary"],
                    "saved_itinerary_id": str(it_id),
                },
            }
            mock_graph = MagicMock()
            mock_graph.aget_state = AsyncMock(return_value=mock_snapshot)
            mock_graph.aupdate_state = AsyncMock()

            with patch("app.api.routes.agent.get_compiled_graph", return_value=mock_graph):
                # Unauthorized token -> 404
                bad_auth = await client.post(
                    f"/api/agent/threads/{tid}/send-report",
                    headers={"X-Tabi-Thread-Token": "invalid-token-value-1234"},
                    json={"recipient_email": "guest@example.com"},
                )
                self.assertEqual(bad_auth.status_code, 404)

                # Dossier preview still works
                prev = await client.get(
                    f"/api/agent/threads/{tid}/dossier-preview",
                    headers={"X-Tabi-Thread-Token": tok},
                )
                self.assertEqual(prev.status_code, 200)
                self.assertIn("Palm Cove Sanctuary", prev.text)

                # send-report succeeds via Resend
                with patch(
                    "app.services.dossier_service.send_travel_dossier_email",
                    new=AsyncMock(
                        return_value={"delivered": True, "provider_message_id": "re_777"}
                    ),
                ):
                    rep = await client.post(
                        f"/api/agent/threads/{tid}/send-report",
                        headers={"X-Tabi-Thread-Token": tok},
                        json={"recipient_email": "guest@example.com"},
                    )
                    self.assertEqual(rep.status_code, 200)
                    body = rep.json()
                    self.assertTrue(body["email_status"]["sent"])
                    self.assertEqual(body["email_status"]["mode"], "smtp")

            async with AsyncSessionLocal() as db:
                row = (
                    await db.execute(select(Itinerary).where(Itinerary.id == it_id))
                ).scalar_one()
                self.assertTrue(row.email_sent)

            # LangGraph email_node uses Resend and does not mention n8n
            with patch(
                "app.services.dossier_service.send_travel_dossier_email",
                new=AsyncMock(
                    return_value={"delivered": True, "provider_message_id": "re_888"}
                ),
            ):
                out = await email_node(
                    {
                        "thread_id": tid,
                        "user_input": "Send to guest@example.com",
                        "selected_stay": self._sample_dossier()["stay"],
                        "booking_draft": self._sample_dossier()["booking"],
                        "itinerary": self._sample_dossier()["itinerary"],
                    }
                )
                self.assertTrue(out["email_status"]["sent"])
                self.assertIn("via email", out["assistant_reply"])
                self.assertNotIn("n8n", out["assistant_reply"].lower())
