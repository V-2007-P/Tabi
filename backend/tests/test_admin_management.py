"""Admin management lifecycle, last-admin protection, audit log, and safety tests."""

from datetime import date, timedelta
import unittest
from unittest.mock import AsyncMock, patch
import uuid

import httpx
from sqlalchemy import delete, select

from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.db.models import (
    AdminAuditLog,
    Booking,
    EmailOutbox,
    Itinerary,
    RoomType,
    Stay,
    User,
)
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class AdminManagementTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_user_ids: list[uuid.UUID] = []
        self.created_booking_ids: list[uuid.UUID] = []
        self.created_itinerary_ids: list[uuid.UUID] = []
        self.created_outbox_ids: list[uuid.UUID] = []
        self.created_stay_ids: list[str] = []
        self.created_audit_admin_emails: list[str] = []
        self._orig_admin_email = settings.admin_email
        self._orig_admin_emails = settings.admin_emails

    async def asyncTearDown(self) -> None:
        settings.admin_email = self._orig_admin_email
        settings.admin_emails = self._orig_admin_emails
        async with AsyncSessionLocal() as db:
            if self.created_audit_admin_emails:
                await db.execute(
                    delete(AdminAuditLog).where(
                        AdminAuditLog.admin_email.in_(self.created_audit_admin_emails)
                    )
                )
            if self.created_outbox_ids:
                await db.execute(
                    delete(EmailOutbox).where(EmailOutbox.id.in_(self.created_outbox_ids))
                )
            if self.created_itinerary_ids:
                await db.execute(
                    delete(Itinerary).where(Itinerary.id.in_(self.created_itinerary_ids))
                )
            if self.created_booking_ids:
                await db.execute(
                    delete(Booking).where(Booking.id.in_(self.created_booking_ids))
                )
            if self.created_stay_ids:
                await db.execute(delete(Stay).where(Stay.id.in_(self.created_stay_ids)))
            if self.created_user_ids:
                await db.execute(delete(User).where(User.id.in_(self.created_user_ids)))
            await db.commit()
        await engine.dispose()

    async def _create_user_with_session(
        self, email: str, *, verified: bool = True
    ) -> tuple[uuid.UUID, str]:
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        async with AsyncSessionLocal() as db:
            async with db.begin():
                user = User(
                    id=uid,
                    email=email,
                    full_name="Admin Mgmt Test User",
                    phone="+91 9876543210",
                    country="India",
                    preferred_currency="INR",
                    password_hash=hash_password("TabiMgmtTest123!"),
                    email_verified=verified,
                    account_status="active" if verified else "pending_verification",
                )
                db.add(user)
                await db.flush()
                _sess, raw_token = await create_user_session(db, user_id=uid)
        return uid, raw_token

    async def test_user_suspend_reactivate_soft_delete_restore_and_last_admin_protection(self) -> None:
        admin_email = f"mgmt-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        target_email = f"mgmt-user-{uuid.uuid4().hex[:8]}@tabi.example"
        self.created_audit_admin_emails.append(admin_email)
        settings.admin_emails = admin_email

        admin_id, admin_token = await self._create_user_with_session(admin_email, verified=True)
        target_id, target_token = await self._create_user_with_session(target_email, verified=True)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: admin_token},
        ) as admin_client:
            # 1. Last active admin cannot suspend/soft-delete self
            self_suspend = await admin_client.patch(
                f"/api/admin/users/{admin_id}/status",
                json={"action": "suspend", "confirm": True},
            )
            self.assertEqual(self_suspend.status_code, 409)

            # 2. Suspend normal user -> revokes active session
            suspend_res = await admin_client.patch(
                f"/api/admin/users/{target_id}/status",
                json={"action": "suspend", "confirm": True},
            )
            self.assertEqual(suspend_res.status_code, 200)
            self.assertEqual(suspend_res.json()["account_status"], "suspended")

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
                cookies={settings.auth_cookie_name: target_token},
            ) as user_client:
                me_after_suspend = await user_client.get("/api/auth/me")
            self.assertEqual(me_after_suspend.status_code, 401)

            # 3. Reactivate -> Soft Delete -> Restore
            reactivate_res = await admin_client.patch(
                f"/api/admin/users/{target_id}/status",
                json={"action": "reactivate", "confirm": True},
            )
            self.assertEqual(reactivate_res.status_code, 200)
            self.assertEqual(reactivate_res.json()["account_status"], "active")

            soft_del_res = await admin_client.patch(
                f"/api/admin/users/{target_id}/status",
                json={"action": "soft_delete", "confirm": True},
            )
            self.assertEqual(soft_del_res.status_code, 200)
            self.assertEqual(soft_del_res.json()["account_status"], "deleted")
            self.assertIsNotNone(soft_del_res.json()["deleted_at"])

            restore_res = await admin_client.patch(
                f"/api/admin/users/{target_id}/status",
                json={"action": "restore", "confirm": True},
            )
            self.assertEqual(restore_res.status_code, 200)
            self.assertEqual(restore_res.json()["account_status"], "active")
            self.assertIsNone(restore_res.json()["deleted_at"])

            # 4. Audit logs recorded both rejected self-suspend and successful mutations
            audit_res = await admin_client.get("/api/admin/audit-logs")
            self.assertEqual(audit_res.status_code, 200)
            items = [i for i in audit_res.json()["items"] if i["admin_email"] == admin_email]
            self.assertTrue(any(i["action"] == "user.suspend" and i["result"] == "rejected" for i in items))
            self.assertTrue(any(i["action"] == "user.soft_delete" and i["result"] == "success" for i in items))
            self.assertTrue(any(i["action"] == "user.restore" and i["result"] == "success" for i in items))

    async def test_property_create_edit_archive_restore_and_dependent_delete_guard(self) -> None:
        admin_email = f"prop-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        self.created_audit_admin_emails.append(admin_email)
        settings.admin_emails = admin_email
        _uid, admin_token = await self._create_user_with_session(admin_email, verified=True)
        slug = f"test-sanctuary-{uuid.uuid4().hex[:8]}"

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: admin_token},
        ) as client:
            create_res = await client.post(
                "/api/admin/stays",
                json={
                    "title": "Test Sanctuary",
                    "slug": slug,
                    "location": "Leh, Ladakh, India",
                    "category": "Alpine",
                    "price_per_night": 320,
                    "currency": "USD",
                    "max_guests": 4,
                    "bedrooms": 2,
                    "bathrooms": 2,
                    "summary": "High-altitude sanctuary for testing.",
                    "description": "Full editorial description for testing.",
                    "amenities": ["Wi-Fi", "Heater"],
                    "availability_status": "available",
                    "listing_status": "published",
                },
            )
            self.assertEqual(create_res.status_code, 201)
            stay_id = create_res.json()["id"]
            self.created_stay_ids.append(stay_id)

            # Edit & archive/restore
            edit_res = await client.patch(
                f"/api/admin/stays/{stay_id}",
                json={"title": "Test Sanctuary Updated", "price_per_night": 350},
            )
            self.assertEqual(edit_res.status_code, 200)
            self.assertEqual(edit_res.json()["title"], "Test Sanctuary Updated")

            arch_res = await client.patch(
                f"/api/admin/stays/{stay_id}",
                json={"archived": True, "confirm": True},
            )
            self.assertEqual(arch_res.status_code, 200)
            self.assertIsNotNone(arch_res.json()["archived_at"])
            self.assertEqual(arch_res.json()["listing_status"], "draft")

            # Archived property is hidden from public catalog
            pub_res = await client.get(f"/api/stays/{slug}")
            self.assertEqual(pub_res.status_code, 404)

            rest_res = await client.patch(
                f"/api/admin/stays/{stay_id}",
                json={"archived": False, "listing_status": "published"},
            )
            self.assertEqual(rest_res.status_code, 200)
            self.assertIsNone(rest_res.json()["archived_at"])

            # Create dependent booking -> deletion must be blocked (409)
            bid = uuid.uuid4()
            self.created_booking_ids.append(bid)
            async with AsyncSessionLocal() as db:
                async with db.begin():
                    db.add(
                        Booking(
                            id=bid,
                            stay_id=stay_id,
                            guest_name="Test Guest",
                            guest_email="guest@tabi.example",
                            check_in=date.today() + timedelta(days=10),
                            check_out=date.today() + timedelta(days=12),
                            guests=2,
                            nights=2,
                            total_price=700,
                            currency="USD",
                            status="confirmed",
                        )
                    )

            del_blocked = await client.delete(f"/api/admin/stays/{stay_id}?confirm=true")
            self.assertEqual(del_blocked.status_code, 409)

            # Cancel booking via admin endpoint -> financial fields preserved
            cancel_res = await client.patch(
                f"/api/admin/bookings/{bid}/status",
                json={"status": "cancelled", "confirm": True},
            )
            self.assertEqual(cancel_res.status_code, 200)
            self.assertEqual(cancel_res.json()["status"], "cancelled")

            async with AsyncSessionLocal() as db:
                b_row = (await db.execute(select(Booking).where(Booking.id == bid))).scalar_one()
                self.assertEqual(b_row.total_price, 700)
                self.assertEqual(b_row.currency, "USD")

    async def test_itinerary_archive_and_email_retry_duplicate_prevention(self) -> None:
        admin_email = f"ops-admin-{uuid.uuid4().hex[:8]}@tabi.example"
        self.created_audit_admin_emails.append(admin_email)
        settings.admin_emails = admin_email
        uid, admin_token = await self._create_user_with_session(admin_email, verified=True)

        async with AsyncSessionLocal() as db:
            stay = (await db.execute(select(Stay).limit(1))).scalar_one()
            iid = uuid.uuid4()
            sent_eid = uuid.uuid4()
            failed_eid = uuid.uuid4()
            self.created_itinerary_ids.append(iid)
            self.created_outbox_ids.extend([sent_eid, failed_eid])
            db.add(
                Itinerary(
                    id=iid,
                    stay_id=stay.id,
                    user_id=uid,
                    title="Test Trip",
                    days=[{"day": 1, "title": "Arrival"}],
                    estimated_budget=500,
                    currency="USD",
                )
            )
            db.add(
                EmailOutbox(
                    id=sent_eid,
                    user_id=uid,
                    email_type="email_verification",
                    recipient_email=admin_email,
                    recipient_name="Admin",
                    status="sent",
                    attempt_count=1,
                    max_attempts=3,
                    idempotency_key=f"sent-{sent_eid.hex}",
                )
            )
            db.add(
                EmailOutbox(
                    id=failed_eid,
                    user_id=uid,
                    email_type="email_verification",
                    recipient_email=admin_email,
                    recipient_name="Admin",
                    status="failed",
                    attempt_count=3,
                    max_attempts=3,
                    last_error_code="smtp_timeout",
                    idempotency_key=f"fail-{failed_eid.hex}",
                )
            )
            await db.commit()

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            cookies={settings.auth_cookie_name: admin_token},
        ) as client:
            # Itinerary archive without confirm -> 400
            no_confirm = await client.patch(
                f"/api/admin/itineraries/{iid}/archive",
                json={"archived": True, "confirm": False},
            )
            self.assertEqual(no_confirm.status_code, 400)

            # With confirm=True -> 200
            arch_it = await client.patch(
                f"/api/admin/itineraries/{iid}/archive",
                json={"archived": True, "confirm": True},
            )
            self.assertEqual(arch_it.status_code, 200)
            self.assertIsNotNone(arch_it.json()["archived_at"])

            # Retrying already-sent email -> blocked (409) to prevent duplicates
            dup_retry = await client.post(
                f"/api/admin/email-logs/{sent_eid}/retry",
                json={"confirm": True},
            )
            self.assertEqual(dup_retry.status_code, 409)

            # Retrying failed email -> calls dispatcher safely
            with patch("app.api.routes.admin.dispatch_outbox_event", new=AsyncMock(return_value=True)) as mock_disp:
                ok_retry = await client.post(
                    f"/api/admin/email-logs/{failed_eid}/retry",
                    json={"confirm": True},
                )
            self.assertEqual(ok_retry.status_code, 200)
            mock_disp.assert_awaited_once()
