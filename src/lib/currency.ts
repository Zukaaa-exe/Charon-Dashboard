export type FiatCurrency = "usd" | "idr";

export const FIAT_CURRENCY_STORAGE_KEY = "charon.fiatCurrency";
export const FIAT_CURRENCY_CHANGE_EVENT = "charon:fiat-currency-change";
export const DEFAULT_USD_IDR_RATE = 16800;
export const MASKED_USD = "•••• USD";
export const MASKED_IDR = "•••• IDR";

export type SolPriceLike =
  | {
      priceUsd?: number | null;
      usdIdrRate?: number | null;
      priceIdr?: number | null;
    }
  | number
  | null
  | undefined;

export interface StorageReader {
  getItem(key: string): string | null;
}

export interface StorageWriter extends StorageReader {
  setItem(key: string, value: string): void;
}

export interface DocumentLike {
  documentElement: {
    dataset: Record<string, string | undefined>;
  };
}

export function normalizeFiatCurrency(value: unknown): FiatCurrency {
  const normalized = String(value ?? "").trim().toLowerCase();
  return normalized === "idr" ? "idr" : "usd";
}

export function readStoredFiatCurrency(storage?: StorageReader | null): FiatCurrency {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!target) return "usd";
    return normalizeFiatCurrency(target.getItem(FIAT_CURRENCY_STORAGE_KEY));
  } catch {
    return "usd";
  }
}

export function writeStoredFiatCurrency(currency: FiatCurrency, storage?: StorageWriter | null): void {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!target) return;
    target.setItem(FIAT_CURRENCY_STORAGE_KEY, normalizeFiatCurrency(currency));
  } catch {
    // Ignore restricted/full storage
  }
}

export function applyFiatCurrencyToDocument(currency: FiatCurrency, doc?: DocumentLike | null): FiatCurrency {
  const next = normalizeFiatCurrency(currency);
  const target = doc ?? (typeof document !== "undefined" ? document : null);
  if (target?.documentElement?.dataset) {
    target.documentElement.dataset.fiatCurrency = next;
  }
  return next;
}

export function setFiatCurrencyPreference(currency: FiatCurrency): FiatCurrency {
  const next = normalizeFiatCurrency(currency);
  writeStoredFiatCurrency(next);
  applyFiatCurrencyToDocument(next);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(FIAT_CURRENCY_CHANGE_EVENT, { detail: { currency: next } }));
  }
  return next;
}

export function toggleFiatCurrencyPreference(): FiatCurrency {
  const current = readStoredFiatCurrency();
  return setFiatCurrencyPreference(current === "idr" ? "usd" : "idr");
}

export function resolveSolUsdPrice(solPrice: SolPriceLike): number {
  if (typeof solPrice === "number") {
    return Number.isFinite(solPrice) && solPrice > 0 ? solPrice : 0;
  }
  const usd = Number(solPrice?.priceUsd ?? 0);
  return Number.isFinite(usd) && usd > 0 ? usd : 0;
}

export function resolveUsdIdrRate(solPrice?: SolPriceLike): number {
  if (solPrice && typeof solPrice === "object") {
    const rate = Number(solPrice.usdIdrRate ?? 0);
    if (Number.isFinite(rate) && rate > 1000 && rate < 1_000_000) {
      return rate;
    }
    const priceUsd = Number(solPrice.priceUsd ?? 0);
    const priceIdr = Number(solPrice.priceIdr ?? 0);
    if (Number.isFinite(priceUsd) && priceUsd > 0 && Number.isFinite(priceIdr) && priceIdr > 0) {
      const derived = priceIdr / priceUsd;
      if (derived > 1000 && derived < 1_000_000) return derived;
    }
  }
  return DEFAULT_USD_IDR_RATE;
}

export function formatUsdAmount(usdValue: unknown, signed = false): string {
  const parsed = Number(usdValue || 0);
  const safeVal = Number.isFinite(parsed) ? parsed : 0;
  const roundedZero = Math.abs(safeVal) < 0.005 ? 0 : safeVal;
  const prefix = signed && roundedZero > 0 ? "+" : "";
  return `${prefix}${new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(roundedZero)}`;
}

export function formatIdrAmount(idrValue: unknown, signed = false): string {
  const parsed = Number(idrValue || 0);
  const safeVal = Number.isFinite(parsed) ? parsed : 0;
  const rounded = Math.round(safeVal);
  if (rounded === 0) return "Rp0";
  const prefix = rounded > 0 ? (signed ? "+" : "") : "-";
  return `${prefix}Rp${Math.abs(rounded).toLocaleString("id-ID")}`;
}

export function formatFiatFromUsd(
  usdValue: unknown,
  solPrice: SolPriceLike,
  currency: FiatCurrency,
  signed = false,
): string {
  const usdVal = Number(usdValue || 0);
  const safeUsd = Number.isFinite(usdVal) ? usdVal : 0;
  if (normalizeFiatCurrency(currency) === "idr") {
    return formatIdrAmount(safeUsd * resolveUsdIdrRate(solPrice), signed);
  }
  return formatUsdAmount(safeUsd, signed);
}

export function formatFiatFromSol(
  solValue: unknown,
  solPrice: SolPriceLike,
  currency: FiatCurrency,
  signed = false,
): string {
  const solNum = Number(solValue || 0);
  const safeSol = Number.isFinite(solNum) ? solNum : 0;
  const solUsd = resolveSolUsdPrice(solPrice);
  return formatFiatFromUsd(safeSol * solUsd, solPrice, currency, signed);
}

export function displayFiat(
  solValue: unknown,
  solPrice: SolPriceLike,
  currency: FiatCurrency,
  hidePnl: boolean,
  signed = false,
): string {
  const curr = normalizeFiatCurrency(currency);
  if (hidePnl) return curr === "idr" ? MASKED_IDR : MASKED_USD;
  return formatFiatFromSol(solValue, solPrice, curr, signed);
}

export function displayFiatFromUsd(
  usdValue: unknown,
  solPrice: SolPriceLike,
  currency: FiatCurrency,
  hidePnl: boolean,
  signed = false,
): string {
  const curr = normalizeFiatCurrency(currency);
  if (hidePnl) return curr === "idr" ? MASKED_IDR : MASKED_USD;
  return formatFiatFromUsd(usdValue, solPrice, curr, signed);
}
