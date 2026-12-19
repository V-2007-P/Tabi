import sys
from pathlib import Path
import unittest
from datetime import date, timedelta
from unittest.mock import AsyncMock, patch
import uuid

from sqlalchemy import delete, select

from app.agent.nodes import discover_node, get_catalog_index, invalidate_catalog_cache
from app.db.models import RoomType, Stay
from app.db.session import AsyncSessionLocal, engine
from app.services.catalog_integrity import (
    EXPECTED_EMBEDDING_DIM,
    compute_stay_content_hash,
    is_stay_active_and_valid,
    verify_catalog_integrity,
)

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from index_embeddings import index_all_stays


class Phase6CatalogIntegrityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()
        invalidate_catalog_cache()

    async def asyncTearDown(self) -> None:
        await engine.dispose()
        invalidate_catalog_cache()

    async def test_1_live_catalog_integrity_is_clean(self) -> None:
        async with AsyncSessionLocal() as db:
            report = await verify_catalog_integrity(db, require_embeddings=True)
            self.assertEqual(report.total_stays, 56)
            self.assertGreaterEqual(report.total_rooms, 56)
            self.assertEqual(report.duplicate_slugs, [])
            self.assertEqual(report.invalid_slugs, [])
            self.assertEqual(report.duplicate_titles, [])
            self.assertEqual(report.missing_required_fields, [])
            self.assertEqual(report.orphaned_room_ids, [])
            self.assertEqual(report.stays_without_active_rooms, [])
            self.assertEqual(report.invalid_room_records, [])
            self.assertEqual(report.headline_price_mismatches, [])
            self.assertEqual(report.currency_mismatches, [])
            self.assertEqual(report.invalid_price_sources, [])
            self.assertEqual(report.missing_or_invalid_embeddings, [])
            self.assertTrue(report.is_clean)

    async def test_2_detects_invalid_and_inconsistent_catalog_records(self) -> None:
        uid = uuid.uuid4().hex[:8]
        bad_stay_id = f"stay-bad-{uid}"
        bad_rt_id = f"rt-bad-{uid}"

        try:
            async with AsyncSessionLocal() as db:
                bad_stay = Stay(
                    id=bad_stay_id,
                    slug=f"Invalid_Slug_{uid}",
                    title="Temp Inconsistent Stay",
                    location="Goa, India",
                    category="Beach",
                    badge="Test",
                    price_per_night=100,
                    currency="USD",
                    price_source="demo",
                    cleaning_fee_source="demo",
                    rating=4.5,
                    review_count=1,
                    max_guests=2,
                    bedrooms=1,
                    bathrooms=1,
                    summary="Temp summary",
                    description="Temp description",
                    highlights=[],
                    amenities=[],
                    suggested_activities=[],
                    images={"hero": "/images/stays/test.jpg"},
                    coordinates={"lat": 15.0, "lng": 73.8},
                    vibe_tags=[],
                    house_rules=[],
                    check_in_out={},
                    host={},
                )
                bad_rt = RoomType(
                    id=bad_rt_id,
                    stay_id=bad_stay_id,
                    slug="room-1",
                    name="Room 1",
                    description="Room 1",
                    max_guests=2,
                    total_units=1,
                    price_per_night=150,  # mismatch vs headline 100
                    currency="INR",       # currency mismatch vs USD
                    price_source="demo",
                    is_entire_property=False,
                    amenities=[],
                )
                db.add(bad_stay)
                await db.flush()
                db.add(bad_rt)
                await db.commit()

                report = await verify_catalog_integrity(db, require_embeddings=True)
                self.assertFalse(report.is_clean)
                self.assertIn(f"Invalid_Slug_{uid}", report.invalid_slugs)
                self.assertIn(bad_stay_id, report.currency_mismatches)
                self.assertTrue(any(m.startswith(bad_stay_id) for m in report.headline_price_mismatches))
                self.assertIn(bad_stay_id, report.missing_or_invalid_embeddings)
                self.assertFalse(is_stay_active_and_valid(bad_stay, [bad_rt]))
        finally:
            async with AsyncSessionLocal() as db:
                await db.execute(delete(RoomType).where(RoomType.id == bad_rt_id))
                await db.execute(delete(Stay).where(Stay.id == bad_stay_id))
                await db.commit()

    async def test_3_embedding_sync_idempotency_and_failure_preservation(self) -> None:
        async with AsyncSessionLocal() as db:
            stay = (await db.execute(select(Stay).limit(1))).scalar_one()
            h1 = compute_stay_content_hash(stay)
            orig_desc = stay.description
            stay.description = orig_desc + " updated detail"
            h2 = compute_stay_content_hash(stay)
            self.assertNotEqual(h1, h2)
            stay.description = orig_desc
            orig_provider = stay.embedding_provider
            orig_len = len(stay.embedding)
            self.assertEqual(orig_len, EXPECTED_EMBEDDING_DIM)

        # Idempotent re-index when already gemini (skips without error)
        with patch("index_embeddings.settings.gemini_api_key", "test-key"):
            count, mode = await index_all_stays(force=False, stay_ids={stay.id})
            self.assertEqual(count, 1)
            self.assertEqual(mode, orig_provider)

        # Failed/fallback embedding generation must NOT overwrite existing valid gemini embedding
        fallback_vec = [0.01] * EXPECTED_EMBEDDING_DIM
        with (
            patch("index_embeddings.settings.gemini_api_key", "test-key"),
            patch("index_embeddings.embed_text_with_mode", new=AsyncMock(return_value=(fallback_vec, "local-deterministic"))),
            patch("index_embeddings.asyncio.sleep", new=AsyncMock()),
        ):
            await index_all_stays(force=True, stay_ids={stay.id})

        async with AsyncSessionLocal() as db:
            after = (await db.execute(select(Stay).where(Stay.id == stay.id))).scalar_one()
            self.assertEqual(after.embedding_provider, orig_provider)
            self.assertEqual(len(after.embedding), EXPECTED_EMBEDDING_DIM)

    async def test_4_concierge_never_recommends_inactive_or_roomless_stays(self) -> None:
        uid = uuid.uuid4().hex[:8]
        ghost_id = f"stay-ghost-{uid}"
        ghost_slug = f"ghost-no-rooms-{uid}"
        try:
            async with AsyncSessionLocal() as db:
                ghost = Stay(
                    id=ghost_id,
                    slug=ghost_slug,
                    title=f"Ghost Zero Room Villa {uid}",
                    location="ZermattTestPlace, Switzerland",
                    category="Alpine",
                    badge="Test",
                    price_per_night=200,
                    currency="USD",
                    price_source="demo",
                    cleaning_fee_source="demo",
                    rating=4.9,
                    review_count=1,
                    max_guests=4,
                    bedrooms=2,
                    bathrooms=2,
                    summary="Ghost stay with no rooms",
                    description="Ghost stay with no rooms",
                    highlights=[],
                    amenities=[],
                    suggested_activities=[],
                    images={"hero": "/images/stays/test.jpg"},
                    coordinates={"lat": 46.0, "lng": 7.7},
                    vibe_tags=[],
                    house_rules=[],
                    check_in_out={},
                    host={},
                )
                db.add(ghost)
                await db.commit()

            invalidate_catalog_cache()
            cat = await get_catalog_index()
            self.assertFalse(any(c["id"] == ghost_id for c in cat))

            ci = (date.today() + timedelta(days=30)).isoformat()
            co = (date.today() + timedelta(days=33)).isoformat()
            with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
                res = await discover_node(
                    {
                        "user_input": f"Find stays in ZermattTestPlace from {ci} to {co} for 2 guests",
                        "display_currency": "INR",
                    }
                )
            self.assertFalse(any(s.get("id") == ghost_id for s in res.get("candidate_stays") or []))
        finally:
            async with AsyncSessionLocal() as db:
                await db.execute(delete(Stay).where(Stay.id == ghost_id))
                await db.commit()
            invalidate_catalog_cache()


if __name__ == "__main__":
    unittest.main()
