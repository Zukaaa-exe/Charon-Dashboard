export const HIDE_PNL_STORAGE_KEY = "charon.hidePnl";
export const HIDE_PNL_CHANGE_EVENT = "charon:hide-pnl-change";
export const MASKED_SOL = "•••• SOL";
export const MASKED_USD = "•••• USD";
export const MASKED_IDR = "•••• IDR";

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

function formatNumber(value: unknown, digits = 2): string {
  const parsed = Number(value || 0);
  return new Intl.NumberFormat("en-GB", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(Number.isFinite(parsed) ? parsed : 0);
}

function formatSol(value: unknown, signed = false): string {
  const parsed = Number(value || 0);
  if (Math.abs(parsed) < 1e-8) {
    return "0 SOL";
  }
  const prefix = signed && parsed > 0 ? "+" : "";
  return `${prefix}${formatNumber(parsed, Math.abs(parsed) < 0.01 ? 5 : 3)} SOL`;
}

function formatUsd(solValue: unknown, solPrice: unknown, signed = false): string {
  const val = Number(solValue || 0) * Number(solPrice || 0);
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(val)}`;
}

export function readStoredHidePnl(storage?: StorageReader | null): boolean {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!target) return false;
    const raw = target.getItem(HIDE_PNL_STORAGE_KEY);
    return raw === "1" || raw === "true";
  } catch {
    return false;
  }
}

export function writeStoredHidePnl(hidden: boolean, storage?: StorageWriter | null): void {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!target) return;
    target.setItem(HIDE_PNL_STORAGE_KEY, hidden ? "1" : "0");
  } catch {
    // Ignore restricted/full storage
  }
}

export function applyHidePnlToDocument(hidden: boolean, doc?: DocumentLike | null): boolean {
  const target = doc ?? (typeof document !== "undefined" ? document : null);
  if (target?.documentElement?.dataset) {
    target.documentElement.dataset.hidePnl = hidden ? "true" : "false";
  }
  return hidden;
}

export function setHidePnlPreference(hidden: boolean): boolean {
  const next = Boolean(hidden);
  writeStoredHidePnl(next);
  applyHidePnlToDocument(next);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(HIDE_PNL_CHANGE_EVENT, { detail: { hidden: next } }));
  }
  return next;
}

export function toggleHidePnlPreference(): boolean {
  return setHidePnlPreference(!readStoredHidePnl());
}

export function displaySol(value: unknown, hidePnl: boolean, signed = false): string {
  if (hidePnl) return MASKED_SOL;
  return formatSol(value, signed);
}

export function displaySolOrDash(value: unknown, hidePnl: boolean, signed = false): string {
  if (value == null || value === "") return "—";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "—";
  return hidePnl ? MASKED_SOL : formatSol(parsed, signed);
}

export function displayUsd(solValue: unknown, solPrice: unknown, hidePnl: boolean, signed = false): string {
  if (hidePnl) return MASKED_USD;
  return formatUsd(solValue, solPrice, signed);
}

export function maskSolInText(raw: string): string {
  return String(raw || "")
    .replace(/[+-]?\d+(?:[.,]\d+)?\s*SOL\b/gi, MASKED_SOL)
    .replace(/[+-]?\s*Rp\s*\d[\d.,]*/gi, MASKED_IDR);
}
