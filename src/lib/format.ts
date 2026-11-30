export function number(value: unknown, digits = 2) {
  const parsed = Number(value || 0);
  return new Intl.NumberFormat("en-GB", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(Number.isFinite(parsed) ? parsed : 0);
}

export function compact(value: unknown) {
  const parsed = Number(value || 0);
  return new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 2 }).format(parsed);
}

export function sol(value: unknown, signed = false) {
  const parsed = Number(value || 0);
  if (Math.abs(parsed) < 1e-8) {
    return "0 SOL";
  }
  const prefix = signed && parsed > 0 ? "+" : "";
  return `${prefix}${number(parsed, Math.abs(parsed) < 0.01 ? 5 : 3)} SOL`;
}

export function pct(value: unknown, signed = false) {
  const parsed = Number(value || 0);
  const prefix = signed && parsed > 0 ? "+" : "";
  return `${prefix}${number(parsed, 2)}%`;
}

export function usd(solValue: unknown, solPrice: unknown, signed = false) {
  const val = Number(solValue || 0) * Number(solPrice || 0);
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(val)}`;
}

export function relativeDate(value: string | null | undefined) {
  if (!value) return "—";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "—";
  const delta = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(delta / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function duration(minutes: unknown) {
  const total = Math.max(0, Number(minutes || 0));
  if (total < 60) return `${Math.round(total)}m`;
  const hours = Math.floor(total / 60);
  const mins = Math.round(total % 60);
  return `${hours}h ${mins}m`;
}

export function text(value: unknown, fallback = "—") {
  const result = String(value ?? "").trim();
  return result || fallback;
}

export const VPS_TIMEZONE = "Asia/Jakarta";
export const VPS_TIMEZONE_LABEL = "WIB";

export function clock(value: string | number | Date | null | undefined, withSeconds = true) {
  if (value == null || value === "") return "--:--";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
    timeZone: VPS_TIMEZONE,
  }).format(date);
}

export function formatVpsDate(
  value: string | number | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" }
) {
  if (value == null || value === "") return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: VPS_TIMEZONE,
    ...options,
  }).format(date);
}

export function formatVpsDateTime(value: string | number | Date | null | undefined, withSeconds = true) {
  if (value == null || value === "") return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const datePart = formatVpsDate(date, { day: "2-digit", month: "short", year: "numeric" });
  const timePart = clock(date, withSeconds);
  return `${datePart} ${timePart} ${VPS_TIMEZONE_LABEL}`;
}
