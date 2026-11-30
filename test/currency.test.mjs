import test from "node:test";
import assert from "node:assert/strict";
import {
  applyFiatCurrencyToDocument,
  DEFAULT_USD_IDR_RATE,
  displayFiat,
  displayFiatFromUsd,
  FIAT_CURRENCY_STORAGE_KEY,
  formatFiatFromSol,
  formatIdrAmount,
  MASKED_IDR,
  MASKED_USD,
  normalizeFiatCurrency,
  readStoredFiatCurrency,
  resolveUsdIdrRate,
  writeStoredFiatCurrency,
} from "../src/lib/currency.ts";

test("normalizeFiatCurrency and storage persistence default cleanly to usd", () => {
  const map = new Map();
  const storage = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
  assert.equal(normalizeFiatCurrency("IDR"), "idr");
  assert.equal(normalizeFiatCurrency("unknown"), "usd");
  assert.equal(readStoredFiatCurrency(storage), "usd");
  writeStoredFiatCurrency("idr", storage);
  assert.equal(map.get(FIAT_CURRENCY_STORAGE_KEY), "idr");
  assert.equal(readStoredFiatCurrency(storage), "idr");

  const doc = { documentElement: { dataset: {} } };
  applyFiatCurrencyToDocument("idr", doc);
  assert.equal(doc.documentElement.dataset.fiatCurrency, "idr");
});

test("formatIdrAmount and formatFiatFromSol render Indonesian Rupiah accurately", () => {
  assert.equal(formatIdrAmount(0, true), "Rp0");
  assert.equal(formatIdrAmount(-0.2, true), "Rp0");
  assert.equal(formatIdrAmount(14500, true), "+Rp14.500");
  assert.equal(formatIdrAmount(-32100, true), "-Rp32.100");
  assert.equal(formatIdrAmount(1850000, false), "Rp1.850.000");

  const snap = { priceUsd: 70, usdIdrRate: 17000 };
  assert.equal(resolveUsdIdrRate(snap), 17000);
  assert.equal(resolveUsdIdrRate(null), DEFAULT_USD_IDR_RATE);
  assert.equal(formatFiatFromSol(0.1, snap, "idr", true), "+Rp119.000");
  assert.equal(formatFiatFromSol(-0.05, snap, "idr", true), "-Rp59.500");
  assert.equal(formatFiatFromSol(0.1, snap, "usd", true), "+$7.00");
});

test("displayFiat respects Hide PnL with currency-aware masking", () => {
  const snap = { priceUsd: 70, usdIdrRate: 17000 };
  assert.equal(displayFiat(0.1, snap, "idr", true, true), MASKED_IDR);
  assert.equal(displayFiat(0.1, snap, "usd", true, true), MASKED_USD);
  assert.equal(displayFiatFromUsd(10, snap, "idr", false, true), "+Rp170.000");
});
