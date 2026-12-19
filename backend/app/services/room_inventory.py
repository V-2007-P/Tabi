"""Room-type availability and minimum valid room-combination solver for LangGraph & API."""

from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Booking, BookingRoom, RoomType
from app.services.pricing_service import calculate_single_room_quote


async def get_stay_room_availability(
    db: AsyncSession,
    stay_id: str,
    check_in: date | None = None,
    check_out: date | None = None,
) -> list[dict[str, Any]]:
    """Compute per-room-type inventory using half-open dates and entire-property exclusivity."""
    room_types = list(
        (
            await db.execute(
                select(RoomType)
                .where(RoomType.stay_id == stay_id)
                .order_by(
                    RoomType.is_entire_property.desc(),
                    RoomType.price_per_night.asc(),
                    RoomType.id.asc(),
                )
            )
        )
        .scalars()
        .all()
    )

    booked_by_rt: dict[str, int] = {}
    if check_in is not None and check_out is not None and check_out > check_in:
        booked_rows = (
            await db.execute(
                select(
                    BookingRoom.room_type_id,
                    func.coalesce(func.sum(BookingRoom.units_booked), 0),
                )
                .join(Booking, BookingRoom.booking_id == Booking.id)
                .where(
                    Booking.stay_id == stay_id,
                    Booking.status != "cancelled",
                    Booking.check_in < check_out,
                    Booking.check_out > check_in,
                )
                .group_by(BookingRoom.room_type_id)
            )
        ).all()
        booked_by_rt = {str(rt_id): int(total) for rt_id, total in booked_rows}

    has_entire_booked = any(
        booked_by_rt.get(rt.id, 0) > 0 for rt in room_types if rt.is_entire_property
    )
    has_individual_booked = any(
        booked_by_rt.get(rt.id, 0) > 0 for rt in room_types if not rt.is_entire_property
    )

    results: list[dict[str, Any]] = []
    for rt in room_types:
        booked_units = booked_by_rt.get(rt.id, 0)
        if has_entire_booked or (rt.is_entire_property and has_individual_booked):
            avail_units = 0
        else:
            avail_units = max(0, rt.total_units - booked_units)

        results.append(
            {
                "room_type_id": rt.id,
                "slug": rt.slug,
                "name": rt.name,
                "is_entire_property": rt.is_entire_property,
                "max_guests": rt.max_guests,
                "total_units": rt.total_units,
                "booked_units": booked_units,
                "available_units": avail_units,
                "price_per_night": rt.price_per_night,
            }
        )
    return results


def _allocate_guests_to_selection(
    chosen: list[tuple[dict[str, Any], int]],
    guests: int,
) -> list[dict[str, Any]] | None:
    """Distribute guests across chosen room types so every line has >=1 and <=max_guests*units."""
    total_units = sum(u for _rt, u in chosen)
    if guests < len(chosen):
        return None

    # Reserve at least 1 guest per selected room-type line, then greedily fill up to max_guests * units
    allocs = [1] * len(chosen)
    remaining = guests - len(chosen)

    # Prefer filling larger-capacity rooms first so distribution is deterministic
    order = sorted(
        range(len(chosen)),
        key=lambda i: (-chosen[i][0]["max_guests"], chosen[i][0]["room_type_id"]),
    )
    for i in order:
        rt, units = chosen[i]
        room_cap = rt["max_guests"] * units
        add = min(remaining, room_cap - allocs[i])
        allocs[i] += add
        remaining -= add

    if remaining > 0:
        return None

    lines: list[dict[str, Any]] = []
    for idx, (rt, units) in enumerate(chosen):
        lines.append(
            {
                "room_type_id": rt["room_type_id"],
                "name": rt["name"],
                "units": units,
                "guests_allocated": allocs[idx],
                "max_guests": rt["max_guests"],
                "price_per_night": rt["price_per_night"],
            }
        )
    return lines


def find_room_combinations(
    room_availability: list[dict[str, Any]],
    guests: int,
    max_nightly_budget: int | None = None,
    limit: int = 3,
) -> list[dict[str, Any]]:
    """Find minimal valid room combinations from actual DB inventory (no mixed entire+individual)."""
    if guests < 1:
        guests = 1

    candidates: list[dict[str, Any]] = []

    # 1. Entire-property options
    for rt in room_availability:
        if rt["is_entire_property"] and rt["available_units"] >= 1 and rt["max_guests"] >= guests:
            rate = rt["price_per_night"]
            if max_nightly_budget is None or rate <= max_nightly_budget:
                candidates.append(
                    {
                        "total_nightly_rate": rate,
                        "total_units": 1,
                        "total_capacity": rt["max_guests"],
                        "waste": rt["max_guests"] - guests,
                        "label": f"1x {rt['name']}",
                        "room_selections": [
                            {
                                "room_type_id": rt["room_type_id"],
                                "name": rt["name"],
                                "units": 1,
                                "guests_allocated": guests,
                                "max_guests": rt["max_guests"],
                                "price_per_night": rate,
                            }
                        ],
                    }
                )

    # 2. Individual room-type combinations (exact bounded search)
    indiv_rts = [
        rt
        for rt in room_availability
        if not rt["is_entire_property"] and rt["available_units"] >= 1
    ]
    if indiv_rts:
        # Sort deterministically by capacity desc, price asc
        indiv_rts.sort(key=lambda r: (-r["max_guests"], r["price_per_night"], r["room_type_id"]))
        max_possible = sum(r["max_guests"] * r["available_units"] for r in indiv_rts)
        if max_possible >= guests:
            current: list[tuple[dict[str, Any], int]] = []

            def _dfs(idx: int, cap_so_far: int, cost_so_far: int) -> None:
                if max_nightly_budget is not None and cost_so_far > max_nightly_budget:
                    return
                if cap_so_far >= guests:
                    # Check minimality: removing 1 unit of any selected room type must drop cap < guests
                    for rt_c, u_c in current:
                        if cap_so_far - rt_c["max_guests"] >= guests:
                            return
                    lines = _allocate_guests_to_selection(current, guests)
                    if lines:
                        total_u = sum(l["units"] for l in lines)
                        label = " + ".join(f"{l['units']}x {l['name']}" for l in lines)
                        candidates.append(
                            {
                                "total_nightly_rate": cost_so_far,
                                "total_units": total_u,
                                "total_capacity": cap_so_far,
                                "waste": cap_so_far - guests,
                                "label": label,
                                "room_selections": lines,
                            }
                        )
                    return

                if idx >= len(indiv_rts):
                    return

                # Prune if remaining rooms cannot reach guests
                rem_cap = sum(
                    indiv_rts[j]["max_guests"] * indiv_rts[j]["available_units"]
                    for j in range(idx, len(indiv_rts))
                )
                if cap_so_far + rem_cap < guests:
                    return

                rt = indiv_rts[idx]
                # Try 0..available_units
                for u in range(0, rt["available_units"] + 1):
                    if u > 0:
                        current.append((rt, u))
                    _dfs(idx + 1, cap_so_far + u * rt["max_guests"], cost_so_far + u * rt["price_per_night"])
                    if u > 0:
                        current.pop()

            _dfs(0, 0, 0)

    # Sort by: lowest nightly cost, fewest units, minimal wasted capacity, label
    candidates.sort(
        key=lambda c: (
            c["total_nightly_rate"],
            c["total_units"],
            c["waste"],
            c["label"],
        )
    )
    return candidates[:limit]


def compute_combination_pricing(
    total_nightly_rate: int,
    nights: int,
    *,
    stay_currency: str = "USD",
    cleaning_fee_override: int | None = None,
    cleaning_fee_source: str | None = None,
) -> dict[str, Any]:
    return calculate_single_room_quote(
        nightly_rate=total_nightly_rate,
        nights=nights,
        stay_currency=stay_currency,
        cleaning_fee_override=cleaning_fee_override,
        stay_cleaning_fee_source=cleaning_fee_source,
    )
