"""Phase 3 Stage 2 tests: Authoritative pricing, currency conversion, provenance, preview, and snapshots."""

from datetime import date, timedelta
from decimal import Decimal
import unittest
import uuid
from unittest.mock import AsyncMock, patch

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.agent.nodes import discover_node, inspect_node, plan_node
from app.core.auth import create_user_session, hash_password
from app.core.config import settings
from app.db.models import Booking, Itinerary, RoomType, Stay, User
from app.db.session import AsyncSessionLocal, engine
from app.main import app
from app.schemas.booking import BookingCreate, RoomSelectionIn
from app.services.booking_service import create_booking_transactional
from app.services.dossier_service import render_travel_dossier_html
from app.services.email_service import render_booking_confirmation_email_html
from app.services.pricing_service import (
    CurrencyConsistencyError,
    STATIC_FX_PROVIDER_ID,
    build_price_info,
    calculate_itinerary_local_spend,
    calculate_service_fee,
    convert_amount,
    resolve_cleaning_fee,
    validate_stay_room_currencies,
)


class Phase3PricingCurrencyTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.created_stay_ids: list[str] = []
        self.created_booking_ids: list[uuid.UUID] = []
        self.created_user_ids: list[uuid.UUID] = []
        self.created_itinerary_ids: list[uuid.UUID] = []

    async def asyncTearDown(self) -> None:
        async with AsyncSessionLocal() as db:
            if self.created_itinerary_ids:
                await db.execute(
                    delete(Itinerary).where(Itinerary.id.in_(self.created_itinerary_ids))
                )
            if self.created_booking_ids:
                await db.execute(
                    delete(Booking).where(Booking.id.in_(self.created_booking_ids))
                )
            if self.created_stay_ids:
                await db.execute(
                    delete(Stay).where(Stay.id.in_(self.created_stay_ids))
                )
            if self.created_user_ids:
                await db.execute(
                    delete(User).where(User.id.in_(self.created_user_ids))
                )
            await db.commit()
        await engine.dispose()

    async def _create_test_stay_with_rooms(
        self,
        *,
        currency: str,
        price_source: str,
        cleaning_fee_override: int | None,
        cleaning_fee_source: str,
        room_prices: list[tuple[str, int, int, int]],
    ) -> tuple[Stay, list[RoomType]]:
        uid = uuid.uuid4().hex[:8]
        stay_id = f"test-p3-{uid}"
        self.created_stay_ids.append(stay_id)
        min_price = min(p for _, p, _, _ in room_prices)

        async with AsyncSessionLocal() as db:
            stay = Stay(
                id=stay_id,
                slug=f"test-p3-stay-{uid}",
                title=f"Test Sanctuary {uid}",
                location="Goa, India",
                category="Beach",
                badge="Curated",
                price_per_night=min_price,
                currency=currency,
                price_source=price_source,
                cleaning_fee_override=cleaning_fee_override,
                cleaning_fee_source=cleaning_fee_source,
                rating=4.9,
                review_count=12,
                max_guests=6,
                bedrooms=3,
                bathrooms=3,
                summary="Test stay",
                description="Test stay description",
                highlights=["Pool"],
                amenities=["Wi-Fi"],
                suggested_activities=[],
                images={"hero": "/images/stays/test.jpg", "gallery": []},
                coordinates={"lat": 15.0, "lng": 73.8},
                vibe_tags=["coastal"],
                house_rules=[],
                check_in_out={"checkIn": "2:00 PM", "checkOut": "11:00 AM"},
                host={"name": "Host"},
            )
            db.add(stay)
            await db.flush()
            rts: list[RoomType] = []
            for idx, (name, price, units, cap) in enumerate(room_prices, start=1):
                rt = RoomType(
                    id=f"rt-{stay_id}-{idx}",
                    stay_id=stay_id,
                    slug=f"room-{idx}",
                    name=name,
                    description=name,
                    max_guests=cap,
                    total_units=units,
                    price_per_night=price,
                    currency=currency,
                    price_source=price_source,
                    is_entire_property=False,
                    amenities=["Wi-Fi"],
                )
                db.add(rt)
                rts.append(rt)
            await db.commit()
            await db.refresh(stay)
            for rt in rts:
                await db.refresh(rt)
            return stay, rts

    def test_1_static_fx_rounding_provenance_and_cleaning_fee_independence(self) -> None:
        # FX conversion + provenance
        inr_val, fx = convert_amount(185, "USD", "INR")
        self.assertEqual(inr_val, 15725)
        self.assertIsNotNone(fx)
        self.assertEqual(fx.provider, STATIC_FX_PROVIDER_ID)
        self.assertEqual(fx.base_currency, "USD")
        self.assertEqual(fx.quote_currency, "INR")

        info = build_price_info(185, "USD", "demo", display_currency="INR")
        self.assertEqual(info["native_amount"], 185)
        self.assertEqual(info["native_currency"], "USD")
        self.assertEqual(info["display_amount"], 15725)
        self.assertEqual(info["display_currency"], "INR")
        self.assertTrue(info["is_converted"])
        self.assertTrue(info["is_estimate"])
        self.assertEqual(info["fx_direction"], "USD->INR")
        self.assertEqual(info["fx_provider"], STATIC_FX_PROVIDER_ID)
        self.assertIsNotNone(info["fx_as_of"])

        # Same-currency info is not converted
        nat_info = build_price_info(12000, "INR", "actual", display_currency="INR")
        self.assertFalse(nat_info["is_converted"])
        self.assertFalse(nat_info["is_estimate"])
        self.assertIsNone(nat_info["fx_rate_used"])

        # Cleaning fee provenance is independent of stays.price_source
        amt, cur, src = resolve_cleaning_fee("INR", None, "actual")
        self.assertEqual((amt, cur, src), (1500, "INR", "demo"))
        amt2, cur2, src2 = resolve_cleaning_fee("INR", 950, "indicative")
        self.assertEqual((amt2, cur2, src2), (950, "INR", "indicative"))

        # Same-currency invariant
        with self.assertRaises(CurrencyConsistencyError):
            validate_stay_room_currencies("INR", ["INR", "USD"], stay_id="s-bad")

        # Service fee ROUND_HALF_UP
        self.assertEqual(calculate_service_fee(1000), 80)

        # Itinerary local spend configurable & indicative
        loc_amt, loc_cur, loc_src = calculate_itinerary_local_spend(3, "INR")
        self.assertEqual(loc_amt, 85 * 3 * 85)
        self.assertEqual(loc_cur, "INR")
        self.assertEqual(loc_src, "indicative")

    async def test_2_inr_and_usd_stays_preview_booking_and_immutable_snapshots(self) -> None:
        inr_stay, inr_rooms = await self._create_test_stay_with_rooms(
            currency="INR",
            price_source="actual",
            cleaning_fee_override=1200,
            cleaning_fee_source="indicative",
            room_prices=[("Garden Suite", 10000, 2, 2), ("Pool Villa", 16000, 1, 4)],
        )
        ci = date.today() + timedelta(days=30)
        co = date.today() + timedelta(days=33)

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Stay detail preserves native INR + actual source
            detail = await client.get(f"/api/stays/{inr_stay.slug}?currency=INR")
            self.assertEqual(detail.status_code, 200)
            d_body = detail.json()
            self.assertEqual(d_body["currency"], "INR")
            self.assertEqual(d_body["price_source"], "actual")
            self.assertEqual(d_body["cleaning_fee_source"], "indicative")
            self.assertFalse(d_body["price_info"]["is_converted"])

            # Availability returns room-level currency, price_source, and price_info
            avail = await client.get(
                f"/api/stays/{inr_stay.slug}/availability?check_in={ci.isoformat()}&check_out={co.isoformat()}&currency=USD"
            )
            self.assertEqual(avail.status_code, 200)
            a_body = avail.json()
            self.assertEqual(a_body["currency"], "INR")
            self.assertEqual(a_body["cleaning_fee"], 1200)
            self.assertEqual(a_body["cleaning_fee_source"], "indicative")
            self.assertEqual(a_body["room_types"][0]["currency"], "INR")
            self.assertTrue(a_body["room_types"][0]["price_info"]["is_converted"])

            # Multi-room price preview matches booking exactly
            prev = await client.post(
                f"/api/stays/{inr_stay.slug}/price-preview",
                json={
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "currency": "USD",
                    "room_selections": [
                        {"room_type_id": inr_rooms[0].id, "units": 1, "guests_allocated": 2},
                        {"room_type_id": inr_rooms[1].id, "units": 1, "guests_allocated": 3},
                    ],
                },
            )
            self.assertEqual(prev.status_code, 200)
            p_body = prev.json()
            expected_sub = (10000 + 16000) * 3
            expected_sf = calculate_service_fee(expected_sub)
            expected_total = expected_sub + 1200 + expected_sf
            self.assertEqual(p_body["subtotal"], expected_sub)
            self.assertEqual(p_body["cleaning_fee"], 1200)
            self.assertEqual(p_body["cleaning_fee_source"], "indicative")
            self.assertEqual(p_body["service_fee"], expected_sf)
            self.assertEqual(p_body["total_price"], expected_total)
            self.assertEqual(p_body["currency"], "INR")

            # Book same multi-room selection
            b_resp = await client.post(
                "/api/bookings",
                json={
                    "stay_id": inr_stay.id,
                    "guest_name": "Ananya Rao",
                    "guest_email": "ananya@example.com",
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "guests": 5,
                    "display_currency": "USD",
                    "room_selections": [
                        {"room_type_id": inr_rooms[0].id, "units": 1, "guests_allocated": 2},
                        {"room_type_id": inr_rooms[1].id, "units": 1, "guests_allocated": 3},
                    ],
                },
            )
            self.assertEqual(b_resp.status_code, 201)
            b_body = b_resp.json()
            self.created_booking_ids.append(uuid.UUID(b_body["id"]))
            self.assertEqual(b_body["total_price"], expected_total)
            self.assertEqual(b_body["currency"], "INR")
            self.assertEqual(b_body["price_source"], "actual")
            self.assertEqual(b_body["cleaning_fee_source"], "indicative")
            self.assertEqual(b_body["subtotal_snapshot"], expected_sub)
            self.assertEqual(b_body["display_currency"], "USD")
            self.assertIsNotNone(b_body["fx_rate_snapshot"])
            self.assertEqual(b_body["fx_provider"], STATIC_FX_PROVIDER_ID)

        # Mutate RoomType price in DB -> existing booking snapshot stays immutable
        async with AsyncSessionLocal() as db:
            rt0 = (await db.execute(select(RoomType).where(RoomType.id == inr_rooms[0].id))).scalar_one()
            rt0.price_per_night = 25000
            await db.commit()

            b_row = (
                await db.execute(select(Booking).where(Booking.id == uuid.UUID(b_body["id"])))
            ).scalar_one()
            self.assertEqual(b_row.total_price, expected_total)
            self.assertEqual(b_row.subtotal_snapshot, expected_sub)

            # Price tampering / stale expected_total_price rejected with 409
            with self.assertRaises(Exception) as ctx:
                await create_booking_transactional(
                    db,
                    BookingCreate(
                        stay_id=inr_stay.id,
                        guest_name="Tamper Test",
                        guest_email="tamper@example.com",
                        check_in=ci + timedelta(days=10),
                        check_out=co + timedelta(days=10),
                        guests=2,
                        room_selections=[
                            RoomSelectionIn(room_type_id=inr_rooms[0].id, units=1, guests_allocated=2)
                        ],
                    ),
                    expected_total_price=100,
                )
            self.assertEqual(getattr(ctx.exception, "status_code", None), 409)

    async def test_3_mixed_currency_room_rejected_with_409(self) -> None:
        stay, rooms = await self._create_test_stay_with_rooms(
            currency="INR",
            price_source="actual",
            cleaning_fee_override=None,
            cleaning_fee_source="demo",
            room_prices=[("Room A", 9000, 1, 2)],
        )
        async with AsyncSessionLocal() as db:
            rt = (await db.execute(select(RoomType).where(RoomType.id == rooms[0].id))).scalar_one()
            rt.currency = "USD"
            await db.commit()

        ci = (date.today() + timedelta(days=20)).isoformat()
        co = (date.today() + timedelta(days=22)).isoformat()
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            avail = await client.get(f"/api/stays/{stay.slug}/availability?check_in={ci}&check_out={co}")
            self.assertEqual(avail.status_code, 409)

    async def test_4_account_currency_preference_agent_and_email_presentations(self) -> None:
        # Indian user defaults to INR and can update preferred_currency
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        async with AsyncSessionLocal() as db:
            user = User(
                id=uid,
                email=f"p3-user-{uid}@example.com",
                password_hash=hash_password("StrongPass123!"),
                full_name="Priya Sharma",
                country="India",
                preferred_currency="INR",
                email_verified=True,
                account_status="active",
            )
            db.add(user)
            await db.commit()

        inr_stay, _ = await self._create_test_stay_with_rooms(
            currency="INR",
            price_source="indicative",
            cleaning_fee_override=None,
            cleaning_fee_source="demo",
            room_prices=[("Deluxe Room", 8000, 2, 2)],
        )
        ci = (date.today() + timedelta(days=25)).isoformat()
        co = (date.today() + timedelta(days=28)).isoformat()

        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            disc = await discover_node(
                {
                    "user_input": "Find a beach stay in Goa for 2 guests with ₹50000 total budget for 3 nights",
                }
            )
            self.assertEqual(disc["trip_context"]["currency"], "INR")

            insp = await inspect_node(
                {
                    "user_input": f"Check {ci} to {co} for 2 guests",
                    "action": "select_stay",
                    "action_payload": {"stay_slug": inr_stay.slug},
                }
            )
            self.assertEqual(insp["booking_draft"]["currency"], "INR")
            self.assertEqual(insp["booking_draft"]["cleaning_fee"], 1500)
            self.assertEqual(insp["booking_draft"]["cleaning_fee_source"], "demo")

            plan = await plan_node(
                {
                    **insp,
                    "user_input": "Plan a 3-day itinerary",
                }
            )
            itin = plan["itinerary"]
            self.assertEqual(itin["currency"], "INR")
            self.assertEqual(itin["accommodation_currency"], "INR")
            self.assertEqual(itin["accommodation_price_source"], "indicative")
            self.assertEqual(itin["local_spend_currency"], "INR")
            self.assertEqual(itin["local_spend_price_source"], "indicative")
            self.assertEqual(
                itin["estimated_budget"],
                itin["accommodation_cost"] + itin["local_spend_estimate"],
            )

        # Email & Dossier formatting
        _subj, conf_html = render_booking_confirmation_email_html(
            "Priya",
            {
                "booking_ref": "TB-12345678",
                "stay_title": inr_stay.title,
                "stay_location": "Goa, India",
                "check_in": ci,
                "check_out": co,
                "nights": 3,
                "guests": 2,
                "rooms": [{"name": "Deluxe Room", "units": 1, "guests": 2, "nightly_rate": 8000}],
                "cleaning_fee": 1500,
                "cleaning_fee_source": "demo",
                "service_fee": 1920,
                "total_price": 27420,
                "currency": "INR",
                "price_source": "indicative",
                "display_currency": "USD",
                "display_total_snapshot": 323,
                "fx_rate_snapshot": 0.011765,
            },
        )
        self.assertIn("₹27,420 INR", conf_html)
        self.assertIn("Est. $323 USD", conf_html)
        self.assertIn("demo cleaning fee", conf_html.lower())

        _d_subj, dos_html = render_travel_dossier_html(
            {
                "stay": {"title": inr_stay.title, "location": "Goa, India", "price_per_night": 8000, "currency": "INR", "price_source": "indicative"},
                "booking": insp["booking_draft"],
                "itinerary": itin,
            },
            "priya@example.com",
            "thread-p3",
        )
        self.assertIn("INR", dos_html)
        self.assertIn("indicative", dos_html.lower())
        self.assertIn("Cleaning fee (demo)", dos_html)

    async def test_5_currency_preference_switch_updates_display_only(self) -> None:
        stay, rooms = await self._create_test_stay_with_rooms(
            currency="USD",
            price_source="demo",
            cleaning_fee_override=None,
            cleaning_fee_source="demo",
            room_prices=[("Studio", 200, 2, 2)],
        )
        uid = uuid.uuid4()
        self.created_user_ids.append(uid)
        ci = date.today() + timedelta(days=30)
        co = date.today() + timedelta(days=32)

        async with AsyncSessionLocal() as db:
            user = User(
                id=uid,
                email=f"p3-switch-{uid}@example.com",
                password_hash=hash_password("StrongPass123!"),
                full_name="Aarav Mehta",
                country="India",
                preferred_currency="INR",
                email_verified=True,
                account_status="active",
            )
            db.add(user)
            await db.flush()
            _sess, raw_session_token = await create_user_session(db, user_id=uid)
            await db.commit()

            booking_out = await create_booking_transactional(
                db,
                BookingCreate(
                    stay_id=stay.id,
                    guest_name="Aarav Mehta",
                    guest_email=user.email,
                    check_in=ci,
                    check_out=co,
                    guests=2,
                    display_currency="INR",
                    room_selections=[
                        RoomSelectionIn(room_type_id=rooms[0].id, units=1, guests_allocated=2)
                    ],
                ),
                user_id=uid,
            )
            self.created_booking_ids.append(booking_out.id)

            itin_id = uuid.uuid4()
            self.created_itinerary_ids.append(itin_id)
            db.add(
                Itinerary(
                    id=itin_id,
                    stay_id=stay.id,
                    user_id=uid,
                    title=stay.title,
                    days=[{"day": 1, "title": "D1", "morning": "M", "afternoon": "A", "evening": "E"}],
                    estimated_budget=647,
                    currency="USD",
                    accommodation_cost=booking_out.total_price,
                    accommodation_currency="USD",
                    accommodation_price_source="demo",
                    local_spend_estimate=170,
                    local_spend_currency="USD",
                    local_spend_price_source="indicative",
                    email_sent=False,
                )
            )
            await db.commit()

        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            cookies={settings.auth_cookie_name: raw_session_token},
        ) as client:
            patch_res = await client.patch(
                "/api/account/profile",
                json={"preferred_currency": "GBP"},
            )
            self.assertEqual(patch_res.status_code, 200)
            self.assertEqual(patch_res.json()["preferred_currency"], "GBP")

            stay_res = await client.get(f"/api/stays/{stay.slug}")
            self.assertEqual(stay_res.status_code, 200)
            stay_json = stay_res.json()
            self.assertEqual(stay_json["price_per_night"], 200)
            self.assertEqual(stay_json["currency"], "USD")
            self.assertEqual(stay_json["price_info"]["display_currency"], "GBP")
            self.assertEqual(stay_json["price_info"]["native_amount"], 200)

            bookings_res = await client.get("/api/account/bookings")
            self.assertEqual(bookings_res.status_code, 200)
            b_item = bookings_res.json()["items"][0]
            self.assertEqual(b_item["total_price"], booking_out.total_price)
            self.assertEqual(b_item["currency"], "USD")
            self.assertEqual(b_item["display_currency"], "INR")
            self.assertEqual(b_item["total_price_info"]["display_currency"], "GBP")

            itin_res = await client.get("/api/account/itineraries")
            self.assertEqual(itin_res.status_code, 200)
            it_item = itin_res.json()["items"][0]
            self.assertEqual(it_item["estimated_budget"], 647)
            self.assertEqual(it_item["total_price_info"]["display_currency"], "GBP")

            await client.post(f"/api/account/wishlist/{stay.id}")
            wl_res = await client.get("/api/account/wishlist")
            self.assertEqual(wl_res.status_code, 200)
            wl_item = wl_res.json()["items"][0]
            self.assertEqual(wl_item["price_per_night"], 200)
            self.assertEqual(wl_item["currency"], "USD")
            self.assertEqual(wl_item["price_source"], "demo")
            self.assertEqual(wl_item["price_info"]["display_currency"], "GBP")
            self.assertTrue(wl_item["price_info"]["is_converted"])

    async def test_6_invalid_price_preview_requests_rejected_without_db_mutation(self) -> None:
        stay, rooms = await self._create_test_stay_with_rooms(
            currency="USD",
            price_source="demo",
            cleaning_fee_override=None,
            cleaning_fee_source="demo",
            room_prices=[("Studio", 150, 2, 2)],
        )
        ci = date.today() + timedelta(days=15)
        co = date.today() + timedelta(days=18)

        async with AsyncSessionLocal() as db:
            bookings_before = len((await db.execute(select(Booking.id).where(Booking.stay_id == stay.id))).all())

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r404 = await client.post(
                f"/api/stays/{stay.slug}/price-preview",
                json={
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "room_selections": [
                        {"room_type_id": "nonexistent-rt", "units": 1, "guests_allocated": 2}
                    ],
                },
            )
            self.assertEqual(r404.status_code, 404)

            r400 = await client.post(
                f"/api/stays/{stay.slug}/price-preview",
                json={
                    "check_in": ci.isoformat(),
                    "check_out": co.isoformat(),
                    "room_selections": [
                        {"room_type_id": rooms[0].id, "units": 1, "guests_allocated": 1},
                        {"room_type_id": rooms[0].id, "units": 1, "guests_allocated": 1},
                    ],
                },
            )
            self.assertEqual(r400.status_code, 400)

            r422 = await client.post(
                f"/api/stays/{stay.slug}/price-preview",
                json={
                    "check_in": ci.isoformat(),
                    "check_out": ci.isoformat(),
                    "room_selections": [
                        {"room_type_id": rooms[0].id, "units": 1, "guests_allocated": 2}
                    ],
                },
            )
            self.assertEqual(r422.status_code, 422)

        async with AsyncSessionLocal() as db:
            bookings_after = len((await db.execute(select(Booking.id).where(Booking.stay_id == stay.id))).all())
            self.assertEqual(bookings_after, bookings_before)

    async def test_7_legacy_null_snapshot_http_serialization(self) -> None:
        stay, _ = await self._create_test_stay_with_rooms(
            currency="USD",
            price_source="demo",
            cleaning_fee_override=None,
            cleaning_fee_source="demo",
            room_prices=[("Entire Stay", 180, 1, 2)],
        )
        uid = uuid.uuid4()
        booking_id = uuid.uuid4()
        itin_id = uuid.uuid4()
        self.created_user_ids.append(uid)
        self.created_booking_ids.append(booking_id)
        self.created_itinerary_ids.append(itin_id)

        async with AsyncSessionLocal() as db:
            user = User(
                id=uid,
                email=f"p3-legacy-{uid}@example.com",
                password_hash=hash_password("StrongPass123!"),
                full_name="Legacy User",
                country="India",
                preferred_currency="INR",
                email_verified=True,
                account_status="active",
            )
            db.add(user)
            await db.flush()
            _sess, raw_session_token = await create_user_session(db, user_id=uid)

            db.add(
                Booking(
                    id=booking_id,
                    stay_id=stay.id,
                    user_id=uid,
                    guest_name="Legacy User",
                    guest_email=user.email,
                    check_in=date.today() + timedelta(days=40),
                    check_out=date.today() + timedelta(days=42),
                    guests=2,
                    nights=2,
                    subtotal_snapshot=None,
                    cleaning_fee_snapshot=45,
                    service_fee_snapshot=29,
                    total_price=434,
                    display_currency=None,
                    status="confirmed",
                    idempotency_key=f"legacy-{booking_id}",
                )
            )
            db.add(
                Itinerary(
                    id=itin_id,
                    stay_id=stay.id,
                    user_id=uid,
                    title="Legacy Trip",
                    days=[{"day": 1, "title": "D1", "morning": "M", "afternoon": "A", "evening": "E"}],
                    estimated_budget=600,
                    accommodation_cost=None,
                    local_spend_estimate=None,
                    email_sent=False,
                )
            )
            await db.commit()

        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            cookies={settings.auth_cookie_name: raw_session_token},
        ) as client:
            b_res = await client.get(f"/api/account/bookings/{booking_id}")
            self.assertEqual(b_res.status_code, 200)
            b_json = b_res.json()
            self.assertIsNone(b_json["subtotal_snapshot"])
            self.assertEqual(b_json["total_price"], 434)
            self.assertEqual(b_json["total_price_info"]["display_currency"], "INR")

            i_res = await client.get(f"/api/account/itineraries/{itin_id}")
            self.assertEqual(i_res.status_code, 200)
            i_json = i_res.json()
            self.assertIsNone(i_json["accommodation_cost"])
            self.assertIsNone(i_json["local_spend_estimate"])
            self.assertEqual(i_json["estimated_budget"], 600)
            self.assertEqual(i_json["total_price_info"]["display_currency"], "INR")
