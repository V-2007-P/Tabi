"""Index 768-dim embeddings for all stays in PostgreSQL and ensure HNSW cosine index."""

import asyncio
import sys

from sqlalchemy import select, text

from app.core.config import settings
from app.db.models import Stay
from app.db.session import AsyncSessionLocal
from app.services.catalog_integrity import EXPECTED_EMBEDDING_DIM
from app.services.embeddings import build_stay_document, embed_text_with_mode


async def _persist_embedding_batch(updates: list[tuple[str, list[float], str]]) -> None:
    """Persist a batch of stay embeddings in a short, isolated transaction."""
    if not updates:
        return
    by_id = {stay_id: (vec, mode) for stay_id, vec, mode in updates}
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(Stay).where(Stay.id.in_(list(by_id.keys()))))
        for stay in res.scalars().all():
            vec, mode = by_id[str(stay.id)]
            stay.embedding = vec
            stay.embedding_provider = mode
        await db.commit()


async def index_all_stays(
    force: bool = False,
    stay_ids: set[str] | None = None,
) -> tuple[int, str]:
    """Compute and upsert embeddings + embedding_provider safely and idempotently."""
    has_gemini_key = bool(
        (settings.gemini_api_key or "").strip()
        and settings.gemini_api_key != "your_gemini_api_key_here"
    )
    mode_used = "local-deterministic"
    indexed_count = 0

    # Short Session 1: ensure index/columns and snapshot stay source text, then close DB
    stay_items: list[tuple[int, str, str, str, bool]] = []
    async with AsyncSessionLocal() as db:
        await db.execute(
            text(
                "ALTER TABLE stays ADD COLUMN IF NOT EXISTS "
                "embedding_provider VARCHAR(32) NOT NULL DEFAULT 'local-deterministic';"
            )
        )
        await db.execute(
            text(
                "CREATE INDEX IF NOT EXISTS idx_stays_embedding_provider "
                "ON stays (embedding_provider);"
            )
        )
        await db.execute(
            text(
                "CREATE INDEX IF NOT EXISTS idx_stays_embedding_hnsw "
                "ON stays USING hnsw (embedding vector_cosine_ops);"
            )
        )
        await db.commit()

        res = await db.execute(select(Stay).order_by(Stay.id.asc()))
        stays = list(res.scalars().all())
        total_stays = len(stays)
        for idx, stay in enumerate(stays, start=1):
            if stay_ids is not None and str(stay.id) not in stay_ids:
                continue
            has_valid_gemini = (
                stay.embedding is not None
                and len(stay.embedding) == EXPECTED_EMBEDDING_DIM
                and stay.embedding_provider == "gemini"
            )
            stay_items.append(
                (idx, str(stay.id), stay.slug, build_stay_document(stay), has_valid_gemini)
            )

    # No DB session is open during Gemini API calls or 61s rate-limit sleeps
    pending_updates: list[tuple[str, list[float], str]] = []
    batch_size = 12
    for idx, stay_id, slug, doc, has_valid_gemini in stay_items:
        if not force and has_gemini_key and has_valid_gemini:
            mode_used = "gemini"
            indexed_count += 1
            print(f"Skipped [{idx}/{total_stays}] {slug} (already gemini)")
            continue

        vec, mode = await embed_text_with_mode(doc)

        # If Gemini key is configured but RPM limiter throttled, wait for next window
        if has_gemini_key and mode != "gemini":
            if pending_updates:
                await _persist_embedding_batch(pending_updates)
                pending_updates.clear()
            print(
                f"RPM limit reached at [{idx}/{total_stays}]; waiting 61s for next Gemini window..."
            )
            await asyncio.sleep(61)
            vec, mode = await embed_text_with_mode(doc)

        # Never corrupt/downgrade an existing valid Gemini embedding on fallback/failure
        if has_gemini_key and mode != "gemini" and has_valid_gemini:
            mode_used = "gemini"
            print(f"Preserved [{idx}/{total_stays}] {slug} (kept existing gemini embedding)")
            continue

        if not vec or len(vec) != EXPECTED_EMBEDDING_DIM:
            print(f"Skipped [{idx}/{total_stays}] {slug} (invalid embedding dim)")
            continue

        pending_updates.append((stay_id, vec, mode))
        mode_used = mode
        indexed_count += 1
        print(f"Indexed [{idx}/{total_stays}] {slug} ({mode})")

        if len(pending_updates) >= batch_size:
            await _persist_embedding_batch(pending_updates)
            pending_updates.clear()

    if pending_updates:
        await _persist_embedding_batch(pending_updates)

    print(
        f"Completed embedding indexing for {indexed_count} stays "
        f"(provider={mode_used}, dim=768, index=idx_stays_embedding_hnsw)."
    )
    return indexed_count, mode_used


def main() -> None:
    force = "--force" in sys.argv
    asyncio.run(index_all_stays(force=force))


if __name__ == "__main__":
    main()
