import type { PriceInfo, PriceSource } from "./tabiApi.ts";

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  INR: "₹",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  AED: "AED ",
  CHF: "CHF ",
  IDR: "Rp ",
  THB: "฿",
  SGD: "S$",
  AUD: "A$",
  CAD: "C$",
  NZD: "NZ$",
  KRW: "₩",
  MYR: "RM ",
  VND: "₫",
  MVR: "Rf ",
  LKR: "Rs ",
  NPR: "Rs ",
};

/**
 * Format a monetary amount using Intl.NumberFormat without performing any FX conversion.
 */
export function formatMoney(amount: number, currencyCode = "USD"): string {
  const code = (currencyCode || "USD").toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code] ?? `${code} `;
  const locale = code === "INR" ? "en-IN" : "en-US";
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `${symbol}${formatted}`;
}

export function formatPriceSourceTag(source?: PriceSource | null): string | null {
  if (source === "demo") return "Demo";
  if (source === "indicative") return "Indicative";
  return null;
}

export function formatPriceDisplay(
  priceInfo: PriceInfo | null | undefined,
  fallbackAmount = 0,
  fallbackCurrency = "USD",
  fallbackSource: PriceSource = "demo"
): {
  primary: string;
  secondary: string | null;
  sourceTag: string | null;
} {
  if (!priceInfo) {
    const cur = (fallbackCurrency || "USD").toUpperCase();
    const tag = formatPriceSourceTag(fallbackSource);
    return {
      primary: formatMoney(fallbackAmount, cur),
      secondary: tag ? `${cur} · ${tag} rate` : cur,
      sourceTag: tag,
    };
  }
  const tag = formatPriceSourceTag(priceInfo.price_source);
  if (priceInfo.is_converted) {
    const primary = `Est. ${formatMoney(priceInfo.display_amount, priceInfo.display_currency)}`;
    const nativeStr = `${formatMoney(priceInfo.native_amount, priceInfo.native_currency)} ${priceInfo.native_currency}`;
    const secondary = tag ? `From ${nativeStr} · ${tag}` : `From ${nativeStr}`;
    return { primary, secondary, sourceTag: tag };
  }
  const primary = formatMoney(priceInfo.native_amount, priceInfo.native_currency);
  const secondary = tag ? `${priceInfo.native_currency} · ${tag} rate` : null;
  return { primary, secondary, sourceTag: tag };
}
