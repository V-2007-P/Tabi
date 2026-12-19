import test from "node:test";
import assert from "node:assert/strict";

import {
  formatMoney,
  formatPriceDisplay,
  formatPriceSourceTag,
} from "./priceFormat.ts";

test("1. USD-native demo price converted to INR shows Est. INR + From USD Demo", () => {
  const res = formatPriceDisplay(
    {
      native_amount: 185,
      native_currency: "USD",
      price_source: "demo",
      display_amount: 15725,
      display_currency: "INR",
      is_converted: true,
      is_estimate: true,
      fx_rate_used: 85,
      fx_direction: "USD->INR",
      fx_provider: "static-reference-table",
      fx_as_of: "2026-12-01T00:00:00Z",
    },
    185,
    "USD",
    "demo"
  );
  assert.equal(res.primary, "Est. ₹15,725");
  assert.equal(res.secondary, "From $185 USD · Demo");
  assert.equal(res.sourceTag, "Demo");
});

test("2. INR-native actual property is never double-converted", () => {
  const res = formatPriceDisplay(
    {
      native_amount: 12000,
      native_currency: "INR",
      price_source: "actual",
      display_amount: 12000,
      display_currency: "INR",
      is_converted: false,
      is_estimate: false,
      fx_rate_used: null,
      fx_direction: null,
      fx_provider: null,
      fx_as_of: null,
    },
    12000,
    "INR",
    "actual"
  );
  assert.equal(res.primary, "₹12,000");
  assert.equal(res.secondary, null);
  assert.equal(res.sourceTag, null);
});

test("3. Currency preference change (USD -> GBP) formats backend display amount without client FX", () => {
  const res = formatPriceDisplay(
    {
      native_amount: 200,
      native_currency: "USD",
      price_source: "indicative",
      display_amount: 158,
      display_currency: "GBP",
      is_converted: true,
      is_estimate: true,
      fx_rate_used: 0.79,
      fx_direction: "USD->GBP",
      fx_provider: "static-reference-table",
      fx_as_of: "2026-12-01T00:00:00Z",
    },
    200,
    "USD",
    "indicative"
  );
  assert.equal(res.primary, "Est. £158");
  assert.equal(res.secondary, "From $200 USD · Indicative");
  assert.equal(res.sourceTag, "Indicative");
});

test("4. Legacy booking or itinerary with null priceInfo falls back safely to native currency", () => {
  const res = formatPriceDisplay(null, 434, "USD", "demo");
  assert.equal(res.primary, "$434");
  assert.equal(res.secondary, "USD · Demo rate");
  assert.equal(formatMoney(1500, "INR"), "₹1,500");
  assert.equal(formatPriceSourceTag("actual"), null);
});
