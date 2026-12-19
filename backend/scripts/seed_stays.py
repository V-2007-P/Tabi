"""Idempotent seed script that parses src/data/stays.ts and upserts all stays into PostgreSQL."""

import asyncio
import json
import os
from pathlib import Path
import re
from typing import Any

import psycopg
from psycopg.types.json import Jsonb


def resolve_stays_ts_path() -> Path:
    """Locate src/data/stays.ts whether running inside Docker or locally."""
    candidates = [
        Path("/src_data/stays.ts"),
        Path("/app/src_data/stays.ts"),
        Path(__file__).resolve().parents[2] / "src" / "data" / "stays.ts",
        Path.cwd() / "src" / "data" / "stays.ts",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        f"Could not locate src/data/stays.ts in any of: {[str(c) for c in candidates]}"
    )


def strip_ts_comments_outside_strings(source: str) -> str:
    """Remove // line comments without touching // inside double-quoted strings."""
    result: list[str] = []
    i = 0
    n = len(source)
    in_string = False
    escape = False

    while i < n:
        ch = source[i]
        if in_string:
            result.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            i += 1
        else:
            if ch == '"':
                in_string = True
                result.append(ch)
                i += 1
            elif ch == "/" and i + 1 < n and source[i + 1] == "/":
                while i < n and source[i] != "\n":
                    i += 1
            else:
                result.append(ch)
                i += 1

    return "".join(result)


def parse_stays_from_ts(ts_path: Path) -> list[dict[str, Any]]:
    """Extract STAY_LISTINGS array from TypeScript source into Python dicts."""
    raw = ts_path.read_text(encoding="utf-8")
    marker = "export const STAY_LISTINGS: StayListing[] = ["
    start_idx = raw.find(marker)
    if start_idx == -1:
        raise ValueError("STAY_LISTINGS declaration not found in stays.ts")

    array_start = raw.find("= [", start_idx)
    if array_start == -1:
        raise ValueError("Opening '= [' for STAY_LISTINGS not found in stays.ts")
    array_start += 2
    end_marker = "\n];"
    array_end = raw.find(end_marker, array_start)
    if array_end == -1:
        raise ValueError("Closing ]; for STAY_LISTINGS not found in stays.ts")

    ts_array = raw[array_start : array_end + 2]
    no_comments = strip_ts_comments_outside_strings(ts_array)

    # Quote unquoted JS object property keys (only outside strings)
    quoted_keys = re.sub(
        r'([{\[,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:',
        r'\1"\2":',
        no_comments,
    )
    # Remove trailing commas before } or ]
    valid_json = re.sub(r",(\s*[}\]])", r"\1", quoted_keys)

    stays = json.loads(valid_json)
    if not isinstance(stays, list):
        raise ValueError("Parsed STAY_LISTINGS is not a list")
    return stays


def validate_stay_room_currencies(
    stay_currency: str,
    room_currencies: list[str],
    *,
    stay_id: str = "",
) -> str:
    """Enforce that all room types for a stay share the stay's native currency."""
    base_currency = (stay_currency or "").strip().upper()
    if not base_currency:
        raise ValueError(f"Stay {stay_id or '<unknown>'} has an empty currency")
    for idx, rc in enumerate(room_currencies):
        norm_rc = (rc or "").strip().upper()
        if norm_rc != base_currency:
            raise ValueError(
                f"Currency mismatch for stay {stay_id or '<unknown>'}: "
                f"room[{idx}] currency '{norm_rc}' != stay currency '{base_currency}'"
            )
    return base_currency


def compute_headline_nightly_price(
    stay_currency: str,
    room_types: list[dict[str, Any]],
    *,
    stay_id: str = "",
) -> int:
    """Compute MIN(room_type.price_per_night) only after verifying uniform currency."""
    if not room_types:
        raise ValueError(f"Stay {stay_id or '<unknown>'} has no room types")
    validate_stay_room_currencies(
        stay_currency,
        [str(rt.get("currency", "")) for rt in room_types],
        stay_id=stay_id,
    )
    return min(int(rt["price_per_night"]) for rt in room_types)


def get_sync_dsn() -> str:
    dsn = os.getenv("SYNC_DATABASE_URL") or os.getenv("DATABASE_URL")
    if not dsn:
        return "postgresql://tabi:tabi_secret@localhost:5432/tabi_db"
    return dsn.replace("postgresql+asyncpg://", "postgresql://")


def seed() -> None:
    ts_path = resolve_stays_ts_path()
    stays = parse_stays_from_ts(ts_path)
    init_sql_path = Path(__file__).resolve().parents[1] / "app" / "db" / "init.sql"
    init_sql = init_sql_path.read_text(encoding="utf-8")
    dsn = get_sync_dsn()

    upsert_sql = """
        INSERT INTO stays (
            id, slug, title, location, category, badge,
            price_per_night, currency, price_source, cleaning_fee_source,
            rating, review_count, max_guests, bedrooms, bathrooms,
            summary, description, highlights, amenities, suggested_activities,
            images, coordinates, vibe_tags, house_rules, check_in_out, host
        ) VALUES (
            %(id)s, %(slug)s, %(title)s, %(location)s, %(category)s, %(badge)s,
            %(price_per_night)s, %(currency)s, %(price_source)s, %(cleaning_fee_source)s,
            %(rating)s, %(review_count)s, %(max_guests)s, %(bedrooms)s, %(bathrooms)s,
            %(summary)s, %(description)s, %(highlights)s, %(amenities)s, %(suggested_activities)s,
            %(images)s, %(coordinates)s, %(vibe_tags)s, %(house_rules)s, %(check_in_out)s, %(host)s
        )
        ON CONFLICT (id) DO UPDATE SET
            slug = EXCLUDED.slug,
            title = EXCLUDED.title,
            location = EXCLUDED.location,
            category = EXCLUDED.category,
            badge = EXCLUDED.badge,
            price_per_night = EXCLUDED.price_per_night,
            currency = EXCLUDED.currency,
            price_source = EXCLUDED.price_source,
            cleaning_fee_source = EXCLUDED.cleaning_fee_source,
            rating = EXCLUDED.rating,
            review_count = EXCLUDED.review_count,
            max_guests = EXCLUDED.max_guests,
            bedrooms = EXCLUDED.bedrooms,
            bathrooms = EXCLUDED.bathrooms,
            summary = EXCLUDED.summary,
            description = EXCLUDED.description,
            highlights = EXCLUDED.highlights,
            amenities = EXCLUDED.amenities,
            suggested_activities = EXCLUDED.suggested_activities,
            images = EXCLUDED.images,
            coordinates = EXCLUDED.coordinates,
            vibe_tags = EXCLUDED.vibe_tags,
            house_rules = EXCLUDED.house_rules,
            check_in_out = EXCLUDED.check_in_out,
            host = EXCLUDED.host;
    """

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(init_sql)
            stay_ids = [stay["id"] for stay in stays]
            cur.execute("DELETE FROM stays WHERE NOT (id = ANY(%s))", (stay_ids,))
            room_type_upsert_sql = """
                INSERT INTO room_types (
                    id, stay_id, slug, name, description,
                    max_guests, total_units, price_per_night,
                    currency, price_source, is_entire_property, amenities
                ) VALUES (
                    %(rt_id)s, %(stay_id)s, 'entire-property', 'Entire Property',
                    %(description)s, %(max_guests)s, 1, %(price_per_night)s,
                    %(currency)s, %(price_source)s, TRUE, %(amenities)s
                )
                ON CONFLICT (id) DO UPDATE SET
                    description = EXCLUDED.description,
                    max_guests = EXCLUDED.max_guests,
                    price_per_night = EXCLUDED.price_per_night,
                    currency = EXCLUDED.currency,
                    price_source = EXCLUDED.price_source,
                    amenities = EXCLUDED.amenities;
            """
            for stay in stays:
                stay_currency = validate_stay_room_currencies(
                    str(stay.get("currency") or "USD"),
                    [str(stay.get("currency") or "USD")],
                    stay_id=str(stay["id"]),
                )
                stay_price_source = str(stay.get("priceSource") or "demo")
                stay_cleaning_fee_source = str(stay.get("cleaningFeeSource") or "demo")
                cur.execute(
                    upsert_sql,
                    {
                        "id": stay["id"],
                        "slug": stay["slug"],
                        "title": stay["title"],
                        "location": stay["location"],
                        "category": stay["category"],
                        "badge": stay.get("badge", ""),
                        "price_per_night": int(stay["pricePerNight"]),
                        "currency": stay_currency,
                        "price_source": stay_price_source,
                        "cleaning_fee_source": stay_cleaning_fee_source,
                        "rating": float(stay["rating"]),
                        "review_count": int(stay["reviewCount"]),
                        "max_guests": int(stay["maxGuests"]),
                        "bedrooms": int(stay["bedrooms"]),
                        "bathrooms": int(stay["bathrooms"]),
                        "summary": stay["shortSummary"],
                        "description": stay["detailedDescription"],
                        "highlights": Jsonb(stay.get("highlights", [])),
                        "amenities": Jsonb(stay.get("amenities", [])),
                        "suggested_activities": Jsonb(
                            stay.get("suggestedActivities", [])
                        ),
                        "images": Jsonb(
                            {
                                "hero": stay["heroImage"],
                                "gallery": stay.get("galleryImages", []),
                            }
                        ),
                        "coordinates": Jsonb(stay.get("coordinates", {})),
                        "vibe_tags": Jsonb(stay.get("aiContextTags", [])),
                        "house_rules": Jsonb(stay.get("houseRules", [])),
                        "check_in_out": Jsonb(stay.get("checkInOut", {})),
                        "host": Jsonb(stay.get("host", {})),
                    },
                )
                cur.execute(
                    room_type_upsert_sql,
                    {
                        "rt_id": f"rt-{stay['id']}",
                        "stay_id": stay["id"],
                        "description": stay["shortSummary"],
                        "max_guests": int(stay["maxGuests"]),
                        "price_per_night": int(stay["pricePerNight"]),
                        "currency": stay_currency,
                        "price_source": stay_price_source,
                        "amenities": Jsonb(stay.get("amenities", [])),
                    },
                )
                # Enforce same-currency invariant across all room types in DB for this stay
                cur.execute(
                    "SELECT currency, price_per_night FROM room_types WHERE stay_id = %s",
                    (stay["id"],),
                )
                db_rts = [
                    {"currency": row[0], "price_per_night": row[1]}
                    for row in cur.fetchall()
                ]
                headline_price = compute_headline_nightly_price(
                    stay_currency, db_rts, stay_id=str(stay["id"])
                )
                cur.execute(
                    "UPDATE stays SET price_per_night = %s WHERE id = %s",
                    (headline_price, stay["id"]),
                )
        conn.commit()

        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM stays")
            total = cur.fetchone()[0]
            cur.execute(
                "SELECT category, COUNT(*) FROM stays GROUP BY category ORDER BY category"
            )
            breakdown = cur.fetchall()

    print(f"Seeded {len(stays)} stays from {ts_path}")
    print(f"Total stays in tabi_db: {total}")
    for category, count in breakdown:
        print(f"  - {category}: {count}")

    from scripts.index_embeddings import index_all_stays

    asyncio.run(index_all_stays())


if __name__ == "__main__":
    seed()
