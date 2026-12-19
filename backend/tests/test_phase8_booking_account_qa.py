import unittest
from datetime import date, timedelta
from unittest.mock import AsyncMock, patch
import uuid

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.db.models import (
    Booking,
    BookingRoom,
    EmailOutbox,
    EmailVerificationToken,
    Itinerary,
    RoomType,
    User,
    UserSession,
    Wishlist,
)
from app.db.session import AsyncSessionLocal, engine
from app.main import app


class Phase8BookingAccountQATests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()
        self.created_user_ids: list[uuid.UUID] = []
        self.created_emails: list[str] = []

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            if self.created_emails:
                users_by_email = list(
                    (await db.execute(select(User.id).where(User.email.in_(self.created_emails))))
                    .scalars()
                    .all()
                )
                self.created_user_ids.extend(users_by_email)
            u_ids = list(set(self.created_user_ids))
            if u_ids:
                await db.execute(delete(Wishlist).where(Wishlist.user_id.in_(u_ids)))
                await db.execute(delete(Itinerary).where(Itinerary.user_id.in_(u_ids)))
                b_ids = list(
                    (await db.execute(select(Booking.id).where(Booking.user_id.in_(u_ids))))
                    .scalars()
                    .all()
                )
                if b_ids:
                    await db.execute(delete(BookingRoom).where(BookingRoom.booking_id.in_(b_ids)))
                    await db.execute(delete(Booking).where(Booking.id.in_(b_ids)))
                await db.execute(
                    delete(EmailVerificationToken).where(EmailVerificationToken.user_id.in_(u_ids))
                )
                await db.execute(delete(EmailOutbox).where(EmailOutbox.user_id.in_(u_ids)))
                await db.execute(delete(UserSession).where(UserSession.user_id.in_(u_ids)))
                await db.execute(delete(User).where(User.id.in_(u_ids)))
            await db.commit()
        await engine.dispose()

    async def _make_verified_user(self, *, currency: str = "INR") -> tuple[User, str]:
        uid = uuid.uuid4()
        email = f"p8_{uid.hex[:8]}@example.com"
        async with AsyncSessionLocal() as db:
            u = User(
                id=uid,
                email=email,
                password_hash=hash_password("Phase8Pass123!"),
                full_name=f"Phase8 User {uid.hex[:4]}",
                country="India",
                preferred_currency=currency,
                email_verified=True,
                account_status="active",
            )
            db.add(u)
            await db.flush()
            _, raw_token = await create_user_session(db, user_id=uid, remember_me=True)
            await db.commit()
        self.created_user_ids.append(uid)
        return u, raw_token

    async def test_1_auth_lifecycle_unverified_rejection_and_logout(self) -> None:
        uid = uuid.uuid4().hex[:8]
        email = f"p8_signup_{uid}@example.com"
        self.created_emails.append(email)

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            # Unauthenticated access to protected endpoints must return 401
            for method, path in (
                ("GET", "/api/auth/me"),
                ("GET", "/api/account/bookings"),
                ("GET", "/api/account/itineraries"),
                ("GET", "/api/account/wishlist"),
            ):
                r = await client.request(method, path)
                self.assertEqual(r.status_code, 401, f"Expected 401 for {method} {path}")

            # Signup creates unverified user; login must fail with 401 until verified
            with patch(
                "app.api.routes.auth.is_email_configured", return_value=True
            ), patch(
                "app.api.routes.auth.dispatch_outbox_event",
                new=AsyncMock(return_value={"status": "sent"}),
            ):
                s_res = await client.post(
                    "/api/auth/signup",
                    json={
                        "email": email,
                        "password": "Phase8Signup123!",
                        "full_name": "Phase8 Signup",
                        "country": "India",
                        "preferred_currency": "INR",
                    },
                )
            self.assertEqual(s_res.status_code, 201)

            l_unver = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "Phase8Signup123!"},
            )
            self.assertEqual(l_unver.status_code, 401)

            # Mark verified in DB, then verify login -> /me -> logout -> /me 401
            async with AsyncSessionLocal() as db:
                u = (await db.execute(select(User).where(User.email == email))).scalar_one()
                u.email_verified = True
                u.account_status = "active"
                await db.commit()

            l_ok = await client.post(
                "/api/auth/login",
                json={"email": email, "password": "Phase8Signup123!"},
            )
            self.assertEqual(l_ok.status_code, 200)
            self.assertIn(settings.auth_cookie_name, l_ok.cookies)

            me_res = await client.get("/api/auth/me")
            self.assertEqual(me_res.status_code, 200)
            self.assertEqual(me_res.json()["email"], email)

            out_res = await client.post("/api/auth/logout")
            self.assertEqual(out_res.status_code, 200)

            me_after = await client.get("/api/auth/me")
            self.assertEqual(me_after.status_code, 401)

    async def test_2_booking_idempotency_cancellation_inventory_and_cross_account_isolation(self) -> None:
        user_a, cookie_a = await self._make_verified_user(currency="INR")
        user_b, cookie_b = await self._make_verified_user(currency="GBP")

        ci = (date.today() + timedelta(days=75)).isoformat()
        co = (date.today() + timedelta(days=78)).isoformat()
        slug = "agonda-palolem-palm-cove-villa"

        async with AsyncSessionLocal() as db:
            from app.db.models import Stay
            stay_row = (await db.execute(select(Stay).where(Stay.slug == slug))).scalar_one()
            rt = (
                await db.execute(select(RoomType).where(RoomType.stay_id == stay_row.id).limit(1))
            ).scalar_one()
            rt_id = rt.id

        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://testserver",
            cookies={settings.auth_cookie_name: cookie_a},
        ) as client_a, AsyncClient(
            transport=transport,
            base_url="http://testserver",
            cookies={settings.auth_cookie_name: cookie_b},
        ) as client_b:
            # 1. Price preview
            prev_res = await client_a.post(
                f"/api/stays/{slug}/price-preview",
                json={
                    "check_in": ci,
                    "check_out": co,
                    "guests": 2,
                    "room_selections": [{"room_type_id": rt_id, "units": 1, "guests_allocated": 2}],
                },
            )
            self.assertEqual(prev_res.status_code, 200)
            prev_total = prev_res.json()["total_price"]

            # 2. Create booking & duplicate idempotent submission
            idem = f"p8-idem-{uuid.uuid4().hex}"
            payload = {
                "stay_slug": slug,
                "check_in": ci,
                "check_out": co,
                "guests": 2,
                "guest_name": user_a.full_name,
                "guest_email": user_a.email,
                "idempotency_key": idem,
                "room_selections": [{"room_type_id": rt_id, "units": 1, "guests_allocated": 2}],
            }
            b1 = await client_a.post("/api/bookings", json=payload)
            self.assertEqual(b1.status_code, 201)
            b1_data = b1.json()
            booking_id = b1_data["id"]
            self.assertEqual(b1_data["total_price"], prev_total)

            b_dup = await client_a.post("/api/bookings", json=payload)
            self.assertEqual(b_dup.status_code, 201)
            self.assertEqual(b_dup.json()["id"], booking_id)

            # 3. Overlapping booking on exhausted inventory must fail with 409
            b_overlap = await client_b.post(
                "/api/bookings",
                json={
                    **payload,
                    "guest_name": user_b.full_name,
                    "guest_email": user_b.email,
                    "idempotency_key": f"p8-overlap-{uuid.uuid4().hex}",
                },
            )
            self.assertEqual(b_overlap.status_code, 409)

            # 4. Cross-account isolation: User B cannot view or cancel User A's booking
            self.assertEqual((await client_b.get(f"/api/account/bookings/{booking_id}")).status_code, 404)
            self.assertEqual((await client_b.patch(f"/api/account/bookings/{booking_id}/cancel")).status_code, 404)

            # 5. Wishlist & Itinerary isolation + currency switch updates display_currency
            w_add = await client_a.post(f"/api/account/wishlist/{b1_data['stay_id']}")
            self.assertIn(w_add.status_code, (200, 201))
            w_dup = await client_a.post(f"/api/account/wishlist/{b1_data['stay_id']}")
            self.assertIn(w_dup.status_code, (200, 201))
            self.assertEqual(len((await client_a.get("/api/account/wishlist")).json()["items"]), 1)
            self.assertEqual(len((await client_b.get("/api/account/wishlist")).json()["items"]), 0)

            it_res = await client_a.post(
                "/api/account/itineraries",
                json={
                    "stay_id": b1_data["stay_id"],
                    "booking_id": booking_id,
                    "title": "Goa Coastal Escape",
                    "days": [{"day": 1, "title": "Arrival", "morning": "Check-in", "afternoon": "Beach", "evening": "Dinner"}],
                    "estimated_budget": 900,
                },
            )
            self.assertEqual(it_res.status_code, 201)
            itin_id = it_res.json()["id"]
            self.assertEqual((await client_b.get(f"/api/account/itineraries/{itin_id}")).status_code, 404)
            self.assertEqual((await client_b.delete(f"/api/account/itineraries/{itin_id}")).status_code, 404)

            # Currency preference update -> wishlist & bookings reflect GBP display while native snapshot unchanged
            p_upd = await client_a.patch(
                "/api/account/profile",
                json={"preferred_currency": "GBP"},
            )
            self.assertEqual(p_upd.status_code, 200)
            w_gbp = (await client_a.get("/api/account/wishlist")).json()["items"][0]
            self.assertEqual(w_gbp["price_info"]["display_currency"], "GBP")
            b_gbp = (await client_a.get(f"/api/account/bookings/{booking_id}")).json()
            self.assertEqual(b_gbp["total_price"], prev_total)
            self.assertEqual(b_gbp["total_price_info"]["display_currency"], "GBP")

            # 6. User A cancels booking -> snapshot preserved & inventory released for User B
            c_res = await client_a.patch(f"/api/account/bookings/{booking_id}/cancel")
            self.assertEqual(c_res.status_code, 200)
            self.assertEqual(c_res.json()["status"], "cancelled")
            self.assertEqual(c_res.json()["total_price"], prev_total)

            b_after_cancel = await client_b.post(
                "/api/bookings",
                json={
                    **payload,
                    "guest_name": user_b.full_name,
                    "guest_email": user_b.email,
                    "idempotency_key": f"p8-rebook-{uuid.uuid4().hex}",
                },
            )
            self.assertEqual(b_after_cancel.status_code, 201)


if __name__ == "__main__":
    unittest.main()
