"""Phase 6 Catalog Consistency, Pricing/Currency Invariants, and Embedding Verification."""

from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import RoomType, Stay
from app.services.embeddings import build_stay_document
from app.services.pricing_service import (
    CurrencyConsistencyError,
    VALID_PRICE_SOURCES,
    normalize_currency,
    validate_stay_room_currencies,
)

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
EXPECTED_EMBEDDING_DIM = 768
VALID_EMBEDDING_PROVIDERS = frozenset({"gemini", "local-deterministic"})


@dataclass
class CatalogIntegrityReport:
    total_stays: int = 0
    total_rooms: int = 0
    duplicate_slugs: list[str] = field(default_factory=list)
    invalid_slugs: list[str] = field(default_factory=list)
    duplicate_titles: list[str] = field(default_factory=list)
    missing_required_fields: list[str] = field(default_factory=list)
    orphaned_room_ids: list[str] = field(default_factory=list)
    stays_without_active_rooms: list[str] = field(default_factory=list)
    invalid_room_records: list[str] = field(default_factory=list)
    headline_price_mismatches: list[str] = field(default_factory=list)
    currency_mismatches: list[str] = field(default_factory=list)
    invalid_price_sources: list[str] = field(default_factory=list)
    missing_or_invalid_embeddings: list[str] = field(default_factory=list)

    @property
    def is_clean(self) -> bool:
        return not any(
            (
                self.duplicate_slugs,
                self.invalid_slugs,
                self.duplicate_titles,
                self.missing_required_fields,
                self.orphaned_room_ids,
                self.stays_without_active_rooms,
                self.invalid_room_records,
                self.headline_price_mismatches,
                self.currency_mismatches,
                self.invalid_price_sources,
                self.missing_or_invalid_embeddings,
            )
        )


def compute_stay_content_hash(stay: Stay) -> str:
    """Return deterministic SHA-256 hash of a stay's searchable/embedded document."""
    doc = build_stay_document(stay)
    return hashlib.sha256(doc.encode("utf-8")).hexdigest()


def is_stay_active_and_valid(stay: Stay, rooms: list[RoomType]) -> bool:
    """Return True iff the stay has valid metadata and at least one active bookable room."""
    if not getattr(stay, "id", None) or not getattr(stay, "slug", None):
        return False
    if not SLUG_RE.match(str(stay.slug)):
        return False
    if not (stay.title or "").strip() or not (stay.location or "").strip():
        return False
    if int(stay.price_per_night or 0) <= 0 or int(stay.max_guests or 0) < 1:
        return False
    active_rooms = [r for r in rooms if int(r.total_units or 0) > 0 and int(r.price_per_night or 0) > 0]
    if not active_rooms:
        return False
    try:
        validate_stay_room_currencies(
            str(getattr(stay, "currency", "USD")),
            [str(getattr(r, "currency", "USD")) for r in active_rooms],
            stay_id=str(stay.id),
        )
    except CurrencyConsistencyError:
        return False
    return True


async def verify_catalog_integrity(
    db: AsyncSession,
    *,
    require_embeddings: bool = True,
) -> CatalogIntegrityReport:
    """Run full read-only catalog, pricing, currency, room, and embedding checks."""
    stays = list((await db.execute(select(Stay).order_by(Stay.id.asc()))).scalars().all())
    rooms = list((await db.execute(select(RoomType).order_by(RoomType.id.asc()))).scalars().all())

    report = CatalogIntegrityReport(
        total_stays=len(stays),
        total_rooms=len(rooms),
    )

    stays_by_id = {str(s.id): s for s in stays}
    rooms_by_stay: dict[str, list[RoomType]] = {str(s.id): [] for s in stays}

    for rt in rooms:
        sid = str(rt.stay_id)
        if sid not in stays_by_id:
            report.orphaned_room_ids.append(str(rt.id))
            continue
        rooms_by_stay[sid].append(rt)

        if int(rt.price_per_night or 0) <= 0 or int(rt.max_guests or 0) < 1 or int(rt.total_units or 0) < 0:
            report.invalid_room_records.append(str(rt.id))
        rt_src = str(getattr(rt, "price_source", "") or "").strip().lower()
        if rt_src not in VALID_PRICE_SOURCES:
            report.invalid_price_sources.append(f"room:{rt.id}:{rt_src}")

    seen_slugs: set[str] = set()
    seen_titles: set[tuple[str, str]] = set()

    for s in stays:
        sid = str(s.id)
        slug = str(s.slug or "")
        if slug in seen_slugs:
            report.duplicate_slugs.append(slug)
        seen_slugs.add(slug)

        if not SLUG_RE.match(slug):
            report.invalid_slugs.append(slug or sid)

        title_key = (str(s.title or "").strip().lower(), str(s.location or "").strip().lower())
        if title_key in seen_titles and title_key[0]:
            report.duplicate_titles.append(f"{s.title} ({s.location})")
        seen_titles.add(title_key)

        if (
            not (s.title or "").strip()
            or not (s.location or "").strip()
            or not (s.category or "").strip()
            or not (s.summary or "").strip()
            or int(s.price_per_night or 0) <= 0
            or int(s.max_guests or 0) < 1
        ):
            report.missing_required_fields.append(sid)

        s_src = str(getattr(s, "price_source", "") or "").strip().lower()
        c_src = str(getattr(s, "cleaning_fee_source", "") or "").strip().lower()
        if s_src not in VALID_PRICE_SOURCES or c_src not in VALID_PRICE_SOURCES:
            report.invalid_price_sources.append(f"stay:{sid}:{s_src}/{c_src}")

        stay_rooms = rooms_by_stay.get(sid, [])
        active_rooms = [r for r in stay_rooms if int(r.total_units or 0) > 0]
        if not active_rooms:
            report.stays_without_active_rooms.append(sid)
        else:
            try:
                validate_stay_room_currencies(
                    normalize_currency(getattr(s, "currency", "USD")),
                    [str(getattr(r, "currency", "USD")) for r in active_rooms],
                    stay_id=sid,
                )
            except CurrencyConsistencyError:
                report.currency_mismatches.append(sid)

            min_room_price = min(int(r.price_per_night) for r in active_rooms)
            if int(s.price_per_night) != min_room_price:
                report.headline_price_mismatches.append(
                    f"{sid}: stay={s.price_per_night} != min_room={min_room_price}"
                )

        if require_embeddings:
            emb = getattr(s, "embedding", None)
            prov = str(getattr(s, "embedding_provider", "") or "")
            if emb is None or len(emb) != EXPECTED_EMBEDDING_DIM or prov not in VALID_EMBEDDING_PROVIDERS:
                report.missing_or_invalid_embeddings.append(sid)

    return report
