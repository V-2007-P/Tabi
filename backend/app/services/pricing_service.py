"""Authoritative backend pricing, currency conversion, fee provenance, and FX metadata."""

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Literal, Protocol

from app.core.config import settings

PriceSource = Literal["demo", "indicative", "actual"]
VALID_PRICE_SOURCES: tuple[str, ...] = ("demo", "indicative", "actual")

SERVICE_FEE_DECIMAL = Decimal("0.08")
DEFAULT_DISPLAY_CURRENCY = "INR"
STATIC_FX_PROVIDER_ID = "static-reference-table"

# Quote units per 1 USD (base = USD -> quote = target)
STATIC_FX_RATES_FROM_USD: dict[str, Decimal] = {
    "USD": Decimal("1"),
    "INR": Decimal("85"),
    "EUR": Decimal("0.92"),
    "GBP": Decimal("0.79"),
    "JPY": Decimal("154"),
    "AED": Decimal("3.67"),
    "CHF": Decimal("0.88"),
    "IDR": Decimal("15800"),
    "THB": Decimal("34.5"),
    "SGD": Decimal("1.34"),
    "AUD": Decimal("1.54"),
    "CAD": Decimal("1.39"),
    "NZD": Decimal("1.68"),
    "KRW": Decimal("1380"),
    "MYR": Decimal("4.45"),
    "VND": Decimal("25400"),
    "MVR": Decimal("15.4"),
    "LKR": Decimal("295"),
    "NPR": Decimal("136"),
}

CURRENCY_SYMBOLS: dict[str, str] = {
    "USD": "$",
    "INR": "₹",
    "EUR": "€",
    "GBP": "£",
    "JPY": "¥",
    "AED": "AED ",
    "CHF": "CHF ",
    "IDR": "Rp ",
    "THB": "฿",
    "SGD": "S$",
    "AUD": "A$",
    "CAD": "C$",
    "NZD": "NZ$",
    "KRW": "₩",
    "MYR": "RM ",
    "VND": "₫",
    "MVR": "Rf ",
    "LKR": "Rs ",
    "NPR": "Rs ",
}

# Explicit demo fallback cleaning fees by native property currency (never marked 'actual')
DEFAULT_DEMO_CLEANING_FEE_BY_CURRENCY: dict[str, int] = {
    "USD": 45,
    "INR": 1500,
    "EUR": 40,
    "GBP": 35,
    "AED": 165,
}


class CurrencyConsistencyError(ValueError):
    """Raised when room types of a stay have mismatched currencies."""


@dataclass(frozen=True)
class FxQuote:
    base_currency: str
    quote_currency: str
    rate: Decimal
    provider: str
    as_of: datetime


class FxProvider(Protocol):
    def get_rate(self, base_currency: str, quote_currency: str) -> FxQuote:
        ...


def _parse_static_as_of() -> datetime:
    raw = (settings.static_fx_as_of or "2026-12-01T00:00:00Z").strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)


class StaticReferenceFxProvider:
    """Offline/CI-safe deterministic FX table with explicit provenance."""

    provider_id = STATIC_FX_PROVIDER_ID

    def get_rate(self, base_currency: str, quote_currency: str) -> FxQuote:
        base = normalize_currency(base_currency)
        quote = normalize_currency(quote_currency)
        as_of = _parse_static_as_of()
        if base == quote:
            return FxQuote(
                base_currency=base,
                quote_currency=quote,
                rate=Decimal("1"),
                provider=self.provider_id,
                as_of=as_of,
            )
        base_per_usd = STATIC_FX_RATES_FROM_USD.get(base)
        quote_per_usd = STATIC_FX_RATES_FROM_USD.get(quote)
        if base_per_usd is None or quote_per_usd is None or base_per_usd <= 0:
            raise ValueError(f"Unsupported FX pair: {base}->{quote}")
        # rate = quote units per 1 base unit
        rate = (quote_per_usd / base_per_usd).quantize(
            Decimal("0.000001"), rounding=ROUND_HALF_UP
        )
        return FxQuote(
            base_currency=base,
            quote_currency=quote,
            rate=rate,
            provider=self.provider_id,
            as_of=as_of,
        )


_DEFAULT_FX_PROVIDER: FxProvider = StaticReferenceFxProvider()


def get_fx_provider() -> FxProvider:
    return _DEFAULT_FX_PROVIDER


def normalize_currency(currency: str | None, *, default: str = "USD") -> str:
    cleaned = (currency or "").strip().upper()
    if cleaned and cleaned in STATIC_FX_RATES_FROM_USD:
        return cleaned
    if cleaned and 3 <= len(cleaned) <= 8 and cleaned.isalpha():
        return cleaned
    return default


def normalize_price_source(source: str | None, *, default: PriceSource = "demo") -> PriceSource:
    cleaned = (source or "").strip().lower()
    if cleaned in VALID_PRICE_SOURCES:
        return cleaned  # type: ignore[return-value]
    return default


def round_half_up_int(value: Decimal) -> int:
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def format_currency_amount(amount: int, currency: str) -> str:
    code = normalize_currency(currency)
    symbol = CURRENCY_SYMBOLS.get(code, f"{code} ")
    if code == "INR":
        s = str(abs(int(amount)))
        if len(s) > 3:
            last3 = s[-3:]
            rest = s[:-3]
            parts: list[str] = []
            while len(rest) > 2:
                parts.append(rest[-2:])
                rest = rest[:-2]
            if rest:
                parts.append(rest)
            grouped = ",".join(reversed(parts)) + "," + last3
        else:
            grouped = s
        sign = "-" if amount < 0 else ""
        return f"{sign}{symbol}{grouped}"
    return f"{symbol}{int(amount):,}"


def convert_amount(
    amount: int,
    from_currency: str,
    to_currency: str,
    *,
    fx_provider: FxProvider | None = None,
) -> tuple[int, FxQuote | None]:
    base = normalize_currency(from_currency)
    quote = normalize_currency(to_currency)
    if base == quote:
        return int(amount), None
    provider = fx_provider or get_fx_provider()
    try:
        fx = provider.get_rate(base, quote)
    except ValueError:
        return int(amount), None
    converted = round_half_up_int(Decimal(int(amount)) * fx.rate)
    return converted, fx


def build_price_info(
    native_amount: int,
    native_currency: str,
    price_source: str,
    *,
    display_currency: str | None = None,
    fx_provider: FxProvider | None = None,
) -> dict[str, Any]:
    nat_cur = normalize_currency(native_currency)
    src = normalize_price_source(price_source)
    disp_cur = normalize_currency(display_currency, default=nat_cur) if display_currency else nat_cur
    disp_amount, fx = convert_amount(
        native_amount, nat_cur, disp_cur, fx_provider=fx_provider
    )
    if fx is None:
        return {
            "native_amount": int(native_amount),
            "native_currency": nat_cur,
            "price_source": src,
            "display_amount": int(native_amount),
            "display_currency": nat_cur,
            "is_converted": False,
            "is_estimate": src != "actual",
            "fx_rate_used": None,
            "fx_direction": None,
            "fx_provider": None,
            "fx_as_of": None,
        }
    return {
        "native_amount": int(native_amount),
        "native_currency": nat_cur,
        "price_source": src,
        "display_amount": int(disp_amount),
        "display_currency": disp_cur,
        "is_converted": True,
        "is_estimate": True,
        "fx_rate_used": float(fx.rate),
        "fx_direction": f"{fx.base_currency}->{fx.quote_currency}",
        "fx_provider": fx.provider,
        "fx_as_of": fx.as_of.isoformat(),
    }


def calculate_service_fee(subtotal: int) -> int:
    """Compute 8% service fee using explicit ROUND_HALF_UP integer rounding."""
    return round_half_up_int(Decimal(int(subtotal)) * SERVICE_FEE_DECIMAL)


def resolve_cleaning_fee(
    stay_currency: str,
    cleaning_fee_override: int | None = None,
    stay_cleaning_fee_source: str | None = None,
) -> tuple[int, str, PriceSource]:
    """Resolve cleaning fee with independent provenance (never derived from stays.price_source)."""
    cur = normalize_currency(stay_currency)
    if cleaning_fee_override is not None:
        src = normalize_price_source(stay_cleaning_fee_source, default="indicative")
        return max(0, int(cleaning_fee_override)), cur, src

    if cur in DEFAULT_DEMO_CLEANING_FEE_BY_CURRENCY:
        return DEFAULT_DEMO_CLEANING_FEE_BY_CURRENCY[cur], cur, "demo"

    converted, _ = convert_amount(45, "USD", cur)
    return converted, cur, "demo"


def validate_stay_room_currencies(
    stay_currency: str,
    room_currencies: list[str],
    *,
    stay_id: str = "",
) -> str:
    """Enforce that all room types of a stay share the stay's native currency."""
    base = normalize_currency(stay_currency)
    for idx, rc in enumerate(room_currencies):
        norm_rc = normalize_currency(rc, default="")
        if norm_rc != base:
            raise CurrencyConsistencyError(
                f"Currency mismatch for stay {stay_id or '<unknown>'}: "
                f"room[{idx}] currency '{norm_rc}' != stay currency '{base}'"
            )
    return base


def calculate_single_room_quote(
    *,
    nightly_rate: int,
    nights: int,
    stay_currency: str,
    cleaning_fee_override: int | None = None,
    stay_cleaning_fee_source: str | None = None,
) -> dict[str, Any]:
    cur = normalize_currency(stay_currency)
    subtotal = int(nightly_rate) * int(nights)
    cleaning_fee, _, cleaning_fee_source = resolve_cleaning_fee(
        cur, cleaning_fee_override, stay_cleaning_fee_source
    )
    service_fee = calculate_service_fee(subtotal)
    tax_amount = 0
    total_price = subtotal + cleaning_fee + service_fee + tax_amount
    return {
        "currency": cur,
        "nights": int(nights),
        "nightly_rate": int(nightly_rate),
        "subtotal": subtotal,
        "cleaning_fee": cleaning_fee,
        "cleaning_fee_source": cleaning_fee_source,
        "service_fee": service_fee,
        "tax_amount": tax_amount,
        "total_price": total_price,
    }


def calculate_multi_room_breakdown(
    *,
    stay: Any,
    room_selections: list[tuple[Any, int, int]],
    nights: int,
    display_currency: str | None = None,
) -> dict[str, Any]:
    """Canonical multi-room pricing calculation shared by preview and transactional booking."""
    if nights < 1:
        raise ValueError("nights must be >= 1")
    if not room_selections:
        raise ValueError("room_selections cannot be empty")

    stay_currency = normalize_currency(getattr(stay, "currency", "USD"))
    stay_price_source = normalize_price_source(getattr(stay, "price_source", "demo"))
    room_currencies = [str(getattr(rt, "currency", stay_currency)) for rt, _, _ in room_selections]
    validate_stay_room_currencies(
        stay_currency,
        room_currencies,
        stay_id=str(getattr(stay, "id", "")),
    )

    disp_cur = normalize_currency(display_currency, default=stay_currency) if display_currency else stay_currency

    subtotal = 0
    rooms_out: list[dict[str, Any]] = []
    room_sources: list[PriceSource] = []

    for rt, units, guests_alloc in room_selections:
        rt_rate = int(rt.price_per_night)
        rt_source = normalize_price_source(getattr(rt, "price_source", stay_price_source))
        room_sources.append(rt_source)
        line_sub = rt_rate * int(units) * int(nights)
        subtotal += line_sub
        rooms_out.append(
            {
                "room_type_id": str(rt.id),
                "name": str(rt.name),
                "units": int(units),
                "guests_allocated": int(guests_alloc),
                "nightly_rate": rt_rate,
                "currency": stay_currency,
                "price_source": rt_source,
                "price_info": build_price_info(
                    rt_rate, stay_currency, rt_source, display_currency=disp_cur
                ),
            }
        )

    # Overall accommodation price source: 'actual' only if all selected rooms are 'actual'
    if all(s == "actual" for s in room_sources):
        overall_source: PriceSource = "actual"
    elif "demo" in room_sources:
        overall_source = "demo"
    else:
        overall_source = "indicative"

    cleaning_fee, _, cleaning_fee_source = resolve_cleaning_fee(
        stay_currency,
        getattr(stay, "cleaning_fee_override", None),
        getattr(stay, "cleaning_fee_source", None),
    )
    service_fee = calculate_service_fee(subtotal)
    tax_amount = 0
    total_price = subtotal + cleaning_fee + service_fee + tax_amount

    total_info = build_price_info(
        total_price, stay_currency, overall_source, display_currency=disp_cur
    )

    return {
        "stay_slug": str(getattr(stay, "slug", "")),
        "nights": int(nights),
        "currency": stay_currency,
        "price_source": overall_source,
        "rooms": rooms_out,
        "subtotal": subtotal,
        "cleaning_fee": cleaning_fee,
        "cleaning_fee_source": cleaning_fee_source,
        "service_fee": service_fee,
        "tax_amount": tax_amount,
        "total_price": total_price,
        "subtotal_price_info": build_price_info(
            subtotal, stay_currency, overall_source, display_currency=disp_cur
        ),
        "cleaning_fee_price_info": build_price_info(
            cleaning_fee, stay_currency, cleaning_fee_source, display_currency=disp_cur
        ),
        "service_fee_price_info": build_price_info(
            service_fee, stay_currency, overall_source, display_currency=disp_cur
        ),
        "total_price_info": total_info,
        "display_currency": total_info["display_currency"],
        "fx_rate_snapshot": total_info["fx_rate_used"],
        "fx_provider": total_info["fx_provider"],
        "fx_as_of": total_info["fx_as_of"],
        "display_total_snapshot": (
            total_info["display_amount"] if total_info["is_converted"] else None
        ),
    }


def calculate_itinerary_local_spend(day_count: int, target_currency: str) -> tuple[int, str, PriceSource]:
    """Compute configurable indicative local-spending estimate in target currency."""
    cur = normalize_currency(target_currency)
    daily_usd = max(0, int(settings.default_daily_local_spend_usd))
    total_usd = daily_usd * max(1, int(day_count))
    converted, _ = convert_amount(total_usd, "USD", cur)
    return converted, cur, "indicative"
