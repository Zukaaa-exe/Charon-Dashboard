import type { PaperPosition, PaperSummary, PnlValuationStatus } from "./dashboardClient";

export function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

export function valuationStatus(position: Pick<PaperPosition, "pnlValuation" | "primaryPnlModel">): PnlValuationStatus {
  const explicit = String(position.pnlValuation?.status || "").trim().toLowerCase();
  if (explicit === "stale" || explicit.includes("stale")) return "stale_executable";
  if (explicit === "fresh" || explicit.includes("fresh_executable")) return "fresh_executable";
  if (explicit === "on_chain") return "on_chain";
  if (explicit === "unknown" || explicit.includes("unavailable")) return "unknown";
  const model = String(position.primaryPnlModel || "").trim().toLowerCase();
  if (model.includes("stale_executable")) return "stale_executable";
  if (model.includes("fresh_executable")) return "fresh_executable";
  if (model.includes("executable") && model.includes("open")) return "fresh_executable";
  if (model.includes("unknown") || model.includes("unavailable")) return "unknown";
  return "unknown";
}

export function isValued(position: Pick<PaperPosition, "pnlSol" | "pnlPct">) {
  return finiteNumber(position.pnlSol) != null && finiteNumber(position.pnlPct) != null;
}

export function isStaleValuation(position: Pick<PaperPosition, "pnlValuation" | "primaryPnlModel">) {
  return valuationStatus(position) === "stale_executable";
}

export function valuationAgeMs(position: Pick<PaperPosition, "pnlValuation" | "exitExecutableQuoteAgeMs">) {
  return finiteNumber(position.pnlValuation?.quoteAgeMs ?? position.exitExecutableQuoteAgeMs);
}

export function valuationSourceLabel(source: unknown) {
  const normalized = String(source || "").trim().toLowerCase();
  if (normalized === "jupiter_swap_executable") return "Jupiter Swap";
  if (normalized === "jupiter_asset") return "Jupiter";
  if (normalized === "on_chain") return "On-chain";
  return normalized ? normalized.replace(/_/g, " ") : "";
}

export function quoteAgeLabel(ageMs: unknown) {
  const age = finiteNumber(ageMs);
  if (age == null || age < 0) return "age —";
  if (age < 60_000) return `${Math.round(age / 1000)}s old`;
  return `${Math.round(age / 60_000)}m old`;
}

export function valuationLabel(position: Pick<PaperPosition, "pnlValuation" | "primaryPnlModel" | "exitExecutableQuoteAgeMs">) {
  const status = valuationStatus(position);
  if (status === "stale_executable") return `Quote lama · ${quoteAgeLabel(valuationAgeMs(position))}`;
  if (status === "fresh_executable") {
    const source = valuationSourceLabel(position.pnlValuation?.source || "jupiter_swap_executable");
    return source ? `Fresh · ${source}` : "Fresh executable quote";
  }
  if (status === "on_chain") return "On-chain";
  const model = String(position.primaryPnlModel || "").trim().toLowerCase();
  if (model.includes("reference") || model.includes("market")) return "Market Feed";
  return "Belum tersedia";
}

export function valuationTone(position: Pick<PaperPosition, "pnlValuation" | "primaryPnlModel" | "exitExecutableQuoteAgeMs" | "pnlSol">) {
  const amount = finiteNumber(position.pnlSol);
  if (amount == null) return "";
  if (isStaleValuation(position)) return "text-warning";
  return amount > 0 ? "text-positive" : amount < 0 ? "text-negative" : "";
}

export function summaryValuationStatus(summary: Pick<PaperSummary, "valuationStatus" | "valuationComplete" | "unknownValuationCount" | "staleValuationCount"> | null | undefined) {
  const explicit = String(summary?.valuationStatus || "").trim().toLowerCase();
  if (explicit === "stale" || explicit.includes("stale")) return "stale_executable";
  if (Number(summary?.staleValuationCount || 0) > 0) return "stale_executable";
  if (explicit === "unknown" || explicit.includes("reference") || explicit.includes("unavailable")) return "unknown";
  if (Number(summary?.unknownValuationCount || 0) > 0) return "unknown";
  if (summary?.valuationComplete === false) return "unknown";
  if (explicit === "on_chain" || explicit === "fresh_executable" || explicit === "fresh") return explicit === "on_chain" ? "on_chain" : "fresh_executable";
  return "fresh_executable";
}

export function summaryValuationLabel(summary: Pick<PaperSummary, "valuationStatus" | "valuationComplete" | "unknownValuationCount" | "staleValuationCount"> | null | undefined) {
  const status = summaryValuationStatus(summary);
  const unknown = Number(summary?.unknownValuationCount || 0);
  const stale = Number(summary?.staleValuationCount || 0);
  if (status === "unknown" || unknown > 0) return unknown > 0 ? `Valuasi belum lengkap · ${unknown} belum tersedia` : "Valuasi belum lengkap";
  if (status === "stale_executable" || stale > 0) return stale > 0 ? `Quote lama · ${stale} posisi` : "Quote lama";
  if (status === "on_chain") return "On-chain";
  return null;
}
