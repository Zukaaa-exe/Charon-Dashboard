import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { ChartTooltipPortal } from "../components/ChartTooltipPortal";
import { createPortal } from "react-dom";
import { attachChartTooltipDismissal } from "../lib/chartTooltipDismissal";
import {
  ArrowDownRight,
  ArrowDownToLine,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileChartColumn,
  History,
  Info,
  MoreVertical,
  RefreshCw,
  Search,
  TrendingUp,
  TrendingDown,
  X,
} from "lucide-react";
const HistoryChart = lazy(() => import("../components/DashboardCharts").then(module => ({ default: module.HistoryChart })));
import { Badge, EmptyState, PageIntro, Panel, REDUCED_MOTION, TokenMark, useSlidingIndicator } from "../components/ui";
import { agentApi, dashboardApiUrl, dashboardFetch, type PaperPosition, useDashboardData } from "../lib/data";
import { clock, compact, duration, pct, relativeDate, sol, text, usd } from "../lib/format";
import { displaySol, MASKED_SOL } from "../lib/privacy";
import { displayFiat, resolveUsdIdrRate, type FiatCurrency } from "../lib/currency";
import { useFiatCurrency } from "../lib/useFiatCurrency";
import { useHidePnl } from "../lib/useHidePnl";
import { finiteNumber } from "../lib/valuation";
import { resolveLedgerModalScope, type LedgerModalScopeMode } from "../lib/historyLedger";

type HistoryFilter = "all" | "loss" | "win" | "runner";
type ChartRange = "15m" | "30m" | "1h" | "4h" | "12h" | "24h" | "3d" | "7d" | "30d" | "all";
type CaptureScope = "month" | "month_summary" | "date";
type TokenPnlFormat = "usd" | "idr" | "sol" | "pct" | "sol_pct" | "usd_sol" | "idr_sol" | "usd_pct" | "idr_pct" | "all";
type PnlCardFormat = "both" | "sol_pct" | "usd_sol" | "idr_sol" | "usd_pct" | "idr_pct" | "usd" | "idr" | "sol" | "pct" | "all";
type InspectTab = "overview" | "mae";

function pnlSolOrZero(value: unknown) {
  return finiteNumber(value) ?? 0;
}

function pnlPctOrZero(value: unknown) {
  return finiteNumber(value) ?? 0;
}

function pnlSolLabel(value: unknown, hidePnl = false) {
  if (finiteNumber(value) == null) return "—";
  return hidePnl ? MASKED_SOL : sol(value, true);
}

function pnlPctLabel(value: unknown) {
  return finiteNumber(value) == null ? "—" : pct(value, true);
}

function getJakartaTodayStr() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function hasValuedPnl(position: Pick<PaperPosition, "pnlSol" | "pnlPct">) {
  return finiteNumber(position.pnlSol) != null && finiteNumber(position.pnlPct) != null;
}

const RANGE_WINDOWS: Record<ChartRange, number> = {
  "15m": 15 * 60 * 1000,
  "30m": 30 * 60 * 1000,
  "1h": 1 * 3600 * 1000,
  "4h": 4 * 3600 * 1000,
  "12h": 12 * 3600 * 1000,
  "24h": 24 * 3600 * 1000,
  "3d": 3 * 24 * 3600 * 1000,
  "7d": 7 * 24 * 3600 * 1000,
  "30d": 30 * 24 * 3600 * 1000,
  "all": Infinity,
};

const RANGE_LABELS: Record<ChartRange, string> = {
  "15m": "15M",
  "30m": "30M",
  "1h": "1H",
  "4h": "4H",
  "12h": "12H",
  "24h": "24H",
  "3d": "3D",
  "7d": "7D",
  "30d": "30D",
  "all": "ALL",
};

type ChartPoint = {
  label: string;
  value: number;
  tradePnl?: number;
  pnlPct?: number;
  tokenName?: string;
  exitReason?: string;
  closedAt?: string | null;
};

function RealizedChartTooltip({
  active,
  payload,
  coordinate,
  anchorRef,
  hidePnl = false,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  coordinate?: { x?: number; y?: number };
  anchorRef: RefObject<HTMLDivElement | null>;
  hidePnl?: boolean;
}) {
  if (!active || !payload || !payload.length) return null;
  const data = payload[0]?.payload;
  if (!data || data.tokenName === "Start Baseline") {
    return (
      <ChartTooltipPortal active={active} coordinate={coordinate} anchorRef={anchorRef}>
        <div className="chart-tooltip-box">
          <span className="tooltip-title">Start Baseline</span>
          <span className="tooltip-val">{hidePnl ? MASKED_SOL : "0.000 SOL"}</span>
        </div>
      </ChartTooltipPortal>
    );
  }
  const isWin = Number(data.tradePnl || 0) >= 0;
  const totalPositive = Number(data.value || 0) >= 0;
  return (
    <ChartTooltipPortal active={active} coordinate={coordinate} anchorRef={anchorRef}>
      <div className="chart-tooltip-box">
        <div className="tooltip-head">
          <b>{data.tokenName}</b>
          <small>{data.label}</small>
        </div>
        <div className="tooltip-row">
          <span>Trade PnL:</span>
          <strong className={isWin ? "text-positive" : "text-negative"}>
            {displaySol(data.tradePnl, hidePnl, true)} ({pct(data.pnlPct, true)})
          </strong>
        </div>
        <div className="tooltip-row">
          <span>Cumulative:</span>
          <strong className={totalPositive ? "text-positive" : "text-negative"}>
            {displaySol(data.value, hidePnl, true)}
          </strong>
        </div>
        {data.exitReason ? (
          <div className="tooltip-row">
            <span>Exit:</span>
            <em title={data.exitReason}>{data.exitReason}</em>
          </div>
        ) : null}
      </div>
    </ChartTooltipPortal>
  );
}

const PAGE_SIZE = 6;

function getPaginationRange(current: number, total: number): (number | "dots")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i);
  }

  if (current <= 3) {
    return [0, 1, 2, 3, 4, "dots", total - 1];
  }

  if (current >= total - 4) {
    return [0, "dots", total - 5, total - 4, total - 3, total - 2, total - 1];
  }

  return [0, "dots", current - 1, current, current + 1, "dots", total - 1];
}

function outcome(position: PaperPosition) {
  const pnlSol = finiteNumber(position.pnlSol);
  if (pnlSol == null) return "unknown";
  if (pnlSol > 0) return "win";
  if (pnlSol < 0) return "loss";
  return "even";
}

function getOverallAthMcap(position: PaperPosition) {
  const values = [
    position.highWaterMcap,
    position.openHighWaterMcap,
    position.postCloseObservedAthMcap,
    position.entryMcap,
    position.exitMcap,
    position.currentMcap,
  ].map((v) => Number(v || 0)).filter((v) => v > 0);
  return values.length ? Math.max(...values) : 0;
}

function isRunnerMiss(position: PaperPosition) {
  const entryMcap = Number(position.entryMcap || 0);
  const exitMcap = Number(position.exitMcap || 0);
  const postCloseAthMcap = Number(position.postCloseObservedAthMcap || 0);
  const postClosePumpPct = Number(position.postClosePumpPct || 0);

  // Calculate actual pump AFTER exit (above exit price/mcap)
  const postClosePumpVsExit = exitMcap > 0 && postCloseAthMcap > exitMcap
    ? ((postCloseAthMcap / exitMcap) - 1) * 100
    : Math.max(0, postClosePumpPct);

  // Calculate peak PnL reached after exit relative to entry
  const postClosePnlVsEntry = entryMcap > 0 && postCloseAthMcap > 0
    ? ((postCloseAthMcap / entryMcap) - 1) * 100
    : 0;

  // Token pumped 25%+ AFTER we exited AND reached at least 25%+ profit relative to entry
  return postClosePumpVsExit >= 25 && postClosePnlVsEntry >= 25;
}

function closedTime(position: PaperPosition) {
  return new Date(position.closedAt || 0).getTime();
}

function closedLabel(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "Asia/Jakarta" });
}

function getWibDateKey(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function mcap(value: number | null | undefined) {
  return value ? `${compact(value)}` : "—";
}

function formatRouteLabel(route: string | null | undefined): string {
  const raw = String(route || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "pumpportal_graduated") return "PUMP GRAD";
  if (raw === "trenches_completed") return "TRENCHES";
  return raw.replace(/_/g, " ").toUpperCase();
}

function pnlClass(value: unknown) {
  const amount = Number(value || 0);
  return amount > 0 ? "text-positive" : amount < 0 ? "text-negative" : "";
}

function shortenStrategy(name: string | null | undefined) {
  if (!name) return "—";
  return name
    .replace(/Microcap Evolve/gi, "M-Evolve")
    .replace(/Pump\.fun/gi, "PF")
    .replace(/GMGN/gi, "GMGN")
    .replace(/Trailing/gi, "Trl")
    .replace(/Minute/gi, "Min");
}

function firstPositive(...values: Array<number | null | undefined>) {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function readableExitReason(value: string | null | undefined) {
  return text(value, "Unknown")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function exitReasonLabel(value: string | null | undefined) {
  const reason = String(value || "").trim().toUpperCase();
  if (/MANUAL|DISCORD/.test(reason)) return "Manual";
  if (/MAX[_\s-]*HOLD|TIMEOUT/.test(reason)) return "Timeout";
  if (reason === "SL") return "Hard SL";
  if (reason === "TP") return "Fixed TP";
  if (reason === "TRAILING_STOP") return "Trailing SL";
  if (reason === "TRAILING_TP") return "Trailing TP";
  if (reason === "PROFIT_PROTECT") return "Profit protect";
  return readableExitReason(value);
}

function positionExitLabel(position: PaperPosition) {
  if (position.exitDisplayLabel) return position.exitDisplayLabel;
  if (position.exitReason?.toUpperCase() === "RUGPULL") {
    return "Rugpull Flash Dump";
  }
  const reason = String(position.exitReason || "").trim().toUpperCase();
  const diagnostic = String(position.exitDiagnosticClass || "").trim().toUpperCase();
  const route = String(position.exitRouteClass || "").trim().toUpperCase();
  if (route === "CATASTROPHIC_ROUTE" || diagnostic === "CATASTROPHIC_ROUTE") {
    return /TRAILING/.test(reason)
      ? "Trailing Trigger · Catastrophic Route"
      : reason === "SL" ? "Stop Loss · Catastrophic Route" : "Exit Blocked · Catastrophic Route";
  }
  if (/TRAILING/.test(reason)) {
    const trailingPnlPct = finiteNumber(position.pnlPct);
    if (trailingPnlPct == null) return "Trailing Exit · Outcome unavailable";
    return trailingPnlPct < 0 ? "Trailing Trigger · Execution Loss"
      : trailingPnlPct > 0 ? "Trailing Exit · Profit" : "Trailing Exit · Flat";
  }
  if (reason === "SL" && diagnostic === "GAP_EXIT") return "Stop Loss · Gap Exit";
  return exitReasonLabel(position.exitReason);
}

function diagnosticLabel(value: string | null | undefined) {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === "CATASTROPHIC_ROUTE") return "Catastrophic route";
  if (normalized === "EXECUTABLE_GAP") return "Executable gap";
  if (normalized === "NORMAL_ROUTE") return "Normal route";
  if (normalized === "NO_EXECUTABLE_ROUTE") return "No executable route";
  if (normalized === "GAP_EXIT") return "Gap exit";
  if (normalized === "NORMAL_EXIT") return "Normal exit";
  if (normalized === "OBSERVED_EXIT") return "Observed exit";
  if (normalized === "RECOVERED_BEFORE_EXIT") return "Recovered before exit";
  if (normalized === "STOPPED_THEN_REBOUNDED") return "Stopped, then rebounded";
  if (normalized === "NO_RECOVERY_BEFORE_EXIT") return "No recovery before exit";
  if (normalized === "OPEN_ADVERSE") return "Open · adverse move";
  if (normalized === "NO_ADVERSE_MOVE") return "No adverse move";
  return readableExitReason(value);
}

function exactDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return `${closedLabel(value)} ${clock(value)} WIB`;
}

function closedDurationLabel(position: Pick<PaperPosition, "holdMinutes">) {
  if (position.holdMinutes == null || !Number.isFinite(Number(position.holdMinutes))) return "—";
  return duration(position.holdMinutes);
}

function elapsedLabel(milliseconds: number | null) {
  if (milliseconds == null || !Number.isFinite(milliseconds) || milliseconds < 0) return "—";
  if (milliseconds < 1_000) return "<1s";
  if (milliseconds < 60_000) return `${(milliseconds / 1_000).toFixed(milliseconds < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(milliseconds / 60_000);
  const seconds = Math.round((milliseconds % 60_000) / 1_000);
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function downloadFile(contents: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvScalar(value: unknown) {
  return value == null ? "" : value;
}

function useAnimatedNumber(target: number, durationMs = 500) {
  const [val, setVal] = useState(0);
  const fromRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    const from = mountedRef.current ? fromRef.current : 0;
    mountedRef.current = true;
    const to = Number.isFinite(target) ? target : 0;
    if (from === to) {
      setVal(to);
      return;
    }
    if (REDUCED_MOTION) {
      fromRef.current = to;
      setVal(to);
      return;
    }

    const start = performance.now();
    let frameId: number;
    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      const ease = 1 - Math.pow(1 - progress, 3);
      const next = from + (to - from) * ease;
      setVal(progress >= 1 ? to : next);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        fromRef.current = to;
      }
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
      fromRef.current = to;
    };
  }, [target, durationMs]);

  return val;
}

function computePairBarWidthPct(pnlPct: number, isNeg: boolean, maxAbsPairPct: number): number {
  const absPct = Math.abs(Number.isFinite(pnlPct) ? pnlPct : 0);
  if (absPct <= 0) return 0;
  if (isNeg) {
    const norm = Math.min(1, absPct / 100);
    return Number(Math.max(10, Math.min(100, 8 + 92 * Math.pow(norm, 0.85))).toFixed(1));
  }
  const ref = Math.max(220, maxAbsPairPct * 1.05);
  const logPart = Math.log1p(absPct / 25) / Math.log1p(ref / 25);
  const linPart = Math.min(1, absPct / ref);
  const score = 0.65 * logPart + 0.35 * linPart;
  return Number(Math.max(10, Math.min(100, 8 + 92 * score)).toFixed(1));
}

export function HistoryPage() {
  const { positions, summary, solPrice, loading, status } = useDashboardData();
  const { hidePnl } = useHidePnl();
  const { fiatCurrency } = useFiatCurrency();
  const realizedChartRef = useRef<HTMLDivElement>(null);
  const [chartTooltipDismissed, setChartTooltipDismissed] = useState(false);

  useEffect(() => attachChartTooltipDismissal({
    documentTarget: document,
    windowTarget: window,
    contains: target => target instanceof Node && Boolean(realizedChartRef.current?.contains(target)),
    dismiss: () => setChartTooltipDismissed(true),
  }), []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [page, setPage] = useState(0);
  const [currency, setCurrency] = useState<"sol" | "usd" | "idr">("sol");
  const [captureCurrency, setCaptureCurrency] = useState<FiatCurrency>(fiatCurrency);
  const [tokenCaptureCurrency, setTokenCaptureCurrency] = useState<FiatCurrency>(fiatCurrency);
  useEffect(() => {
    setCaptureCurrency(fiatCurrency);
    setTokenCaptureCurrency(fiatCurrency);
    setCurrency((prev) => (prev === "sol" ? "sol" : fiatCurrency));
  }, [fiatCurrency]);
  const [range, setRange] = useState<ChartRange>("all");
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [activeMenuPosition, setActiveMenuPosition] = useState<{
    top: number;
    left: number;
    anchorTop: number;
    anchorBottom: number;
    anchorLeft: number;
    anchorRight: number;
  } | null>(null);
  const activeMenuRef = useRef<HTMLDivElement>(null);
  const [inspectTrade, setInspectTrade] = useState<PaperPosition | null>(null);
  const [inspectTab, setInspectTab] = useState<InspectTab>("overview");
  const [inspectNote, setInspectNote] = useState("");
  const [inspectNoteState, setInspectNoteState] = useState<"idle" | "loading" | "saving" | "saved" | "error">("idle");
  const [showRecentActivityModal, setShowRecentActivityModal] = useState(false);
  const [showTopPerformersModal, setShowTopPerformersModal] = useState(false);
  const [pairRankingMode, setPairRankingMode] = useState<"best" | "worst">("best");
  const [showAllHistoryModal, setShowAllHistoryModal] = useState(false);
  const [pnlCardOpen, setPnlCardOpen] = useState(false);
  const [pnlCardPosition, setPnlCardPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const pnlCardButtonRef = useRef<HTMLButtonElement>(null);
  const pnlCardPopoverRef = useRef<HTMLDivElement>(null);
  const [captureFormat, setCaptureFormat] = useState<PnlCardFormat>("both");
  const [pnlConcept, setPnlConcept] = useState<"cumulative" | "avg" | "real_daily">("cumulative");
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [summaryScope, setSummaryScope] = useState<"all" | "today" | "yesterday" | "7d" | "month" | "custom">("today");
  const [summaryCustomDate, setSummaryCustomDate] = useState("");
  const [summaryPopOpen, setSummaryPopOpen] = useState(false);
  const [summaryPopPos, setSummaryPopPos] = useState<{ top: number; left: number; maxHeight?: number } | null>(null);

  const jakartaToday = getJakartaTodayStr();
  const currentMonthStr = jakartaToday.slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [customDate, setCustomDate] = useState(jakartaToday);

  useEffect(() => {
    const handleDocumentClick = () => {
      setActiveMenu(null);
      setActiveMenuPosition(null);
      setPnlCardOpen(false);
      setPnlCardPosition(null);
      setSummaryPopOpen(false);
      setSummaryPopPos(null);
    };
    document.addEventListener("click", handleDocumentClick);
    return () => {
      document.removeEventListener("click", handleDocumentClick);
    };
  }, []);

  useEffect(() => {
    if (!inspectTrade) return;
    let cancelled = false;
    setInspectNote("");
    setInspectNoteState("loading");
    void agentApi.tradeNote(inspectTrade.id)
      .then((saved) => {
        if (cancelled) return;
        setInspectNote(saved.note || "");
        setInspectNoteState("idle");
      })
      .catch(() => {
        if (!cancelled) setInspectNoteState("error");
      });
    return () => { cancelled = true; };
  }, [inspectTrade?.id]);

  useEffect(() => {
    if (!activeMenuPosition) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeActiveMenu();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [activeMenuPosition]);

  useEffect(() => {
    if (!pnlCardOpen && !summaryPopOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPnlCardOpen(false);
      setPnlCardPosition(null);
      setSummaryPopOpen(false);
      setSummaryPopPos(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [pnlCardOpen, summaryPopOpen]);

  useLayoutEffect(() => {
    const anchor = pnlCardButtonRef.current?.getBoundingClientRect();
    const popover = pnlCardPopoverRef.current;
    if (!pnlCardOpen || !anchor || !popover) return;

    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const mobileNav = viewportWidth <= 760
      ? document.querySelector<HTMLElement>(".mobile-bottom-nav")?.getBoundingClientRect().top
      : undefined;
    const safeBottom = Math.min(viewportHeight - 12, mobileNav == null ? viewportHeight - 12 : mobileNav - 8);
    const popoverRect = popover.getBoundingClientRect();
    const belowSpace = safeBottom - anchor.bottom - 8;
    const aboveSpace = anchor.top - 20;
    const placeBelow = belowSpace >= popoverRect.height || belowSpace >= aboveSpace;
    const maxHeight = Math.max(120, placeBelow ? belowSpace : aboveSpace);
    popover.style.maxHeight = `${maxHeight}px`;
    popover.style.setProperty("--pnl-card-max-height", `${maxHeight}px`);
    const visibleHeight = Math.min(popoverRect.height, maxHeight);
    const top = placeBelow
      ? anchor.bottom + 8
      : Math.max(12, anchor.top - visibleHeight - 8);
    const width = popoverRect.width;
    const left = Math.max(12, Math.min(anchor.left, viewportWidth - width - 12));

    setPnlCardPosition((current) => current && (
      Math.abs(current.top - top) > 1 || Math.abs(current.left - left) > 1 || Math.abs(current.maxHeight - maxHeight) > 1
    ) ? { top, left, maxHeight } : current);
  }, [pnlCardOpen, pnlCardPosition]);

  useLayoutEffect(() => {
    const menu = activeMenuRef.current;
    if (!activeMenuPosition || !menu) return;

    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const mobileNav = viewportWidth <= 760
      ? document.querySelector<HTMLElement>(".mobile-bottom-nav")?.getBoundingClientRect().top
      : undefined;
    const safeBottom = Math.min(viewportHeight - 12, mobileNav == null ? viewportHeight - 12 : mobileNav - 8);
    menu.style.maxHeight = `${Math.max(120, safeBottom - 24)}px`;

    const menuRect = menu.getBoundingClientRect();
    const menuHeight = menuRect.height;
    const menuWidth = menuRect.width;
    const below = activeMenuPosition.anchorBottom + 8;
    const above = activeMenuPosition.anchorTop - menuHeight - 8;
    const top = Math.max(12, Math.min(
      below + menuHeight <= safeBottom ? below : above,
      safeBottom - menuHeight,
    ));
    const spaceRight = viewportWidth - activeMenuPosition.anchorRight - 12;
    const spaceLeft = activeMenuPosition.anchorLeft - 12;
    const placeRight = spaceRight >= menuWidth || spaceRight >= spaceLeft;
    const preferredLeft = placeRight
      ? activeMenuPosition.anchorRight + 8
      : activeMenuPosition.anchorLeft - menuWidth - 8;
    const left = Math.max(12, Math.min(preferredLeft, viewportWidth - menuWidth - 12));

    setActiveMenuPosition((current) => current && (Math.abs(current.top - top) > 1 || Math.abs(current.left - left) > 1)
      ? { ...current, top, left }
      : current);
  }, [activeMenuPosition]);

  useEffect(() => {
    if (!inspectTrade) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInspectTrade(null);
        setSummaryPopOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [inspectTrade]);

  useEffect(() => {
    const closeFloatingMenu = (event?: Event) => {
      const target = event?.target;
      if (
        target instanceof Element &&
        target.closest(".history-summary-popover, .history-summary-popover-portal, .summary-dates-chips, .summary-popover-dates, .pnl-card-popover-portal")
      ) {
        return;
      }
      setActiveMenu(null);
      setActiveMenuPosition(null);
      setPnlCardOpen(false);
      setPnlCardPosition(null);
      setSummaryPopOpen(false);
      setSummaryPopPos(null);
    };
    const closeOnUserScroll = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        const target = event.target;
        const isEditable = target instanceof HTMLElement && (
          target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
        );
        const scrollKey = ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(event.key) || event.code === "Space";
        if (isEditable || !scrollKey) return;
      }
      closeFloatingMenu(event);
    };
    window.addEventListener("resize", closeFloatingMenu);
    window.addEventListener("wheel", closeOnUserScroll, { capture: true, passive: true });
    window.addEventListener("touchmove", closeOnUserScroll, { capture: true, passive: true });
    window.addEventListener("keydown", closeOnUserScroll, true);
    return () => {
      window.removeEventListener("resize", closeFloatingMenu);
      window.removeEventListener("wheel", closeOnUserScroll, true);
      window.removeEventListener("touchmove", closeOnUserScroll, true);
      window.removeEventListener("keydown", closeOnUserScroll, true);
    };
  }, []);

  const handlePrevMonth = () => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const prevDate = new Date(year, month - 2, 1);
    setSelectedMonth(`${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const nextDate = new Date(year, month, 1);
    setSelectedMonth(`${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`);
  };

  const getMonthLabel = (mStr: string) => {
    const [year, month] = mStr.split("-").map(Number);
    const d = new Date(year, month - 1, 1);
    return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
  };

  const buildPnlCardUrl = (scope: CaptureScope) => {
    const params = new URLSearchParams({
      status: "closed",
      format: captureFormat,
      concept: pnlConcept,
      result: "all",
      currency: captureCurrency,
    });
    if (solPrice?.priceUsd) params.set("solUsd", String(solPrice.priceUsd));
    if (captureCurrency === "idr") params.set("usdIdr", String(resolveUsdIdrRate(solPrice)));
    if (scope === "month" || scope === "month_summary") {
      params.set("month", selectedMonth);
      params.set("mode", scope === "month_summary" ? "summary" : "calendar");
    }
    if (scope === "date") params.set("date", customDate);
    return dashboardApiUrl(`/api/charon/paper/pnl-card?${params.toString()}`);
  };

  const downloadPnlPng = async (scope: CaptureScope) => {
    setDownloadBusy(true);
    setCaptureError(null);
    try {
      const response = await dashboardFetch(buildPnlCardUrl(scope), { headers: { accept: "image/png" } });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || `PnL export failed (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      const currSuffix = captureCurrency === "idr" ? "-idr" : "";
      link.download = scope === "month_summary"
        ? `lumyn-monthly-summary-pnl-${selectedMonth}${currSuffix}.png`
        : scope === "month"
          ? `lumyn-monthly-calendar-pnl-${selectedMonth}${currSuffix}.png`
          : `lumyn-daily-pnl-${customDate}${currSuffix}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (error) {
      setCaptureError(error instanceof Error ? error.message : "Unable to export PnL card");
    } finally {
      setDownloadBusy(false);
    }
  };

  const closed = useMemo(() => (positions?.positions || [])
    .filter((position) => position.status.toUpperCase() === "CLOSED")
    .sort((a, b) => closedTime(b) - closedTime(a)), [positions]);
  const closedHasModeledExitFields = closed.some(position => (
    Number(position.modeledExitMcap || position.accountingExitMcap || 0) > 0
  ));

  const availableTradeDates = useMemo(() => {
    const map = new Map<string, { dateKey: string; label: string; count: number }>();
    for (const pos of closed) {
      const dateKey = getWibDateKey(pos.closedAt || pos.openedAt);
      if (!dateKey) continue;
      const existing = map.get(dateKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(dateKey, {
          dateKey,
          label: closedLabel(pos.closedAt || pos.openedAt),
          count: 1,
        });
      }
    }
    const chronoSorted = Array.from(map.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    return chronoSorted.map((item, idx) => ({
      ...item,
      label: `Day ${idx + 1} (${item.label})`,
    })).reverse();
  }, [closed]);

  const scopedSummaryClosed = useMemo(() => {
    if (summaryScope === "all") return closed;
    const now = new Date();
    const todayKey = getWibDateKey(now.toISOString());
    const yesterdayKey = getWibDateKey(new Date(now.getTime() - 86400000).toISOString());

    return closed.filter((pos) => {
      const dateKey = getWibDateKey(pos.closedAt);
      if (!dateKey) return false;
      if (summaryScope === "today") return dateKey === todayKey;
      if (summaryScope === "yesterday") return dateKey === yesterdayKey;
      if (summaryScope === "custom") return dateKey === summaryCustomDate;
      if (summaryScope === "7d") {
        const ms = new Date(pos.closedAt || 0).getTime();
        return now.getTime() - ms <= 7 * 86400000;
      }
      if (summaryScope === "month") {
        return dateKey.startsWith(selectedMonth);
      }
      return true;
    });
  }, [closed, summaryScope, summaryCustomDate, selectedMonth]);

  useEffect(() => {
    setPage(0);
  }, [summaryScope, summaryCustomDate]);

  const summaryScopeLabel = useMemo(() => {
    if (summaryScope === "all") return "All Time";
    if (summaryScope === "today") return "Today";
    if (summaryScope === "yesterday") return "Yesterday";
    if (summaryScope === "7d") return "Last 7D";
    if (summaryScope === "month") return getMonthLabel(selectedMonth);
    if (summaryScope === "custom") {
      if (!summaryCustomDate) return "Pick Date";
      const found = availableTradeDates.find((d) => d.dateKey === summaryCustomDate);
      if (found) return found.label;
      const [year, month, day] = summaryCustomDate.split("-").map(Number);
      if (year && month && day) {
        const d = new Date(year, month - 1, day);
        return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "Asia/Jakarta" });
      }
      return summaryCustomDate;
    }
    return "All Time";
  }, [summaryScope, summaryCustomDate, availableTradeDates, selectedMonth]);

  const filtered = useMemo(() => scopedSummaryClosed.filter((position) => {
    const haystack = `${position.name} ${position.strategyName || position.strategy || ""} ${position.exitReason || ""} ${positionExitLabel(position)} ${position.exitOutcome || ""} ${position.exitRouteClass || ""}`.toLowerCase();
    const matchesQuery = haystack.includes(query.toLowerCase());
    const matchesFilter = filter === "all" || (filter === "runner" ? isRunnerMiss(position) : outcome(position) === filter);
    return matchesQuery && matchesFilter;
  }), [scopedSummaryClosed, filter, query]);

  const rows = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const activePosition = rows.find((position) => position.id === activeMenu) || null;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  const chartFilteredPositions = useMemo(() => {
    const valued = scopedSummaryClosed.filter(hasValuedPnl);
    if (range === "all") return valued;
    const windowMs = RANGE_WINDOWS[range];
    const latestMs = valued.length
      ? Math.max(...valued.map((p) => closedTime(p)))
      : Date.now();
    const cutoff = latestMs - windowMs;
    return valued.filter((p) => closedTime(p) >= cutoff);
  }, [scopedSummaryClosed, range]);

  const sortedAscending = useMemo(() => (
    [...chartFilteredPositions].sort((a, b) => closedTime(a) - closedTime(b))
  ), [chartFilteredPositions]);

  const chartData = useMemo<ChartPoint[]>(() => {
    let running = 0;
    const points: ChartPoint[] = sortedAscending.map((position, index) => {
      running += Number(position.pnlSol || 0);
      const d = new Date(position.closedAt || 0);
      const timeStr = Number.isFinite(d.getTime())
        ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })
        : `#${index + 1}`;
      const dateStr = Number.isFinite(d.getTime())
        ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Jakarta" })
        : "";

      return {
        label: (range === "3d" || range === "7d" || range === "30d" || range === "all") && sortedAscending.length > 8
          ? `${dateStr} ${timeStr}`
          : timeStr,
        value: Number(running.toFixed(4)),
        tradePnl: Number(position.pnlSol || 0),
        pnlPct: Number(position.pnlPct || 0),
        tokenName: position.name || "Token",
        exitReason: positionExitLabel(position),
        closedAt: position.closedAt,
      };
    });

    if (points.length > 0) {
      return [
        {
          label: "0",
          value: 0,
          tradePnl: 0,
          pnlPct: 0,
          tokenName: "Start Baseline",
          exitReason: "",
          closedAt: null,
        },
        ...points,
      ];
    }
    return [];
  }, [sortedAscending, range]);

  const chartValues = chartData.map((point) => point.value);
  const chartMin = chartValues.length ? Math.min(...chartValues, 0) : 0;
  const chartMax = chartValues.length ? Math.max(...chartValues, 0) : 1;
  const chartPad = Math.max((chartMax - chartMin) * .08, .0001);
  const rankedPairs = useMemo(() => {
    const valued = [...scopedSummaryClosed].filter(hasValuedPnl);
    valued.sort((a, b) => (
      pairRankingMode === "best"
        ? pnlSolOrZero(b.pnlSol) - pnlSolOrZero(a.pnlSol)
        : pnlSolOrZero(a.pnlSol) - pnlSolOrZero(b.pnlSol)
    ));
    return valued.slice(0, 5);
  }, [scopedSummaryClosed, pairRankingMode]);
  const maxAbsPairPct = useMemo(() => (
    Math.max(...rankedPairs.map((position) => Math.abs(pnlPctOrZero(position.pnlPct))), 1)
  ), [rankedPairs]);
  const hasPositivePairs = useMemo(() => (
    rankedPairs.some((position) => pnlSolOrZero(position.pnlSol) > 0)
  ), [rankedPairs]);

  // Timeframe-specific chart stats
  const chartPnl = useMemo(() => (
    chartFilteredPositions.reduce((total, p) => total + Number(p.pnlSol || 0), 0)
  ), [chartFilteredPositions]);
  const chartWins = useMemo(() => (
    chartFilteredPositions.filter((p) => pnlSolOrZero(p.pnlSol) > 0).length
  ), [chartFilteredPositions]);
  const chartCount = chartFilteredPositions.length;
  const chartWinRate = chartCount ? (chartWins / chartCount) * 100 : 0;

  const animChartPnl = useAnimatedNumber(chartPnl);
  const animChartWins = useAnimatedNumber(chartWins);
  const animChartCount = useAnimatedNumber(chartCount);
  const animChartWinRate = useAnimatedNumber(chartWinRate);

  const summaryMetrics = useMemo(() => {
    const list = scopedSummaryClosed.filter(hasValuedPnl);
    const isAll = summaryScope === "all";
    const count = list.length;
    const winList = list.filter((p) => pnlSolOrZero(p.pnlSol) > 0);
    const winCount = winList.length;
    const winRatePct = count ? (winCount / count) * 100 : (isAll ? Number(summary?.winRatePct || 0) : 0);
    const totalRealizedSol = isAll && summary?.realizedPnlSol != null
      ? Number(summary.realizedPnlSol)
      : list.reduce((total, p) => total + Number(p.pnlSol || 0), 0);
    const avgPnlSol = count ? totalRealizedSol / count : 0;
    const avgPnlPct = count ? list.reduce((total, p) => total + Number(p.pnlPct || 0), 0) / count : 0;

    let bestPosition = isAll ? summary?.bestPosition : null;
    let worstPosition = isAll ? summary?.worstPosition : null;

    if (!isAll && list.length) {
      const sortedByPnl = [...list].sort((a, b) => Number(b.pnlSol || 0) - Number(a.pnlSol || 0));
      bestPosition = sortedByPnl[0] || null;
      worstPosition = sortedByPnl[sortedByPnl.length - 1] || null;
    }

    const networkCostLamports = list.reduce<number>((total, position) => total + [
      position.entrySignatureFeeLamports,
      position.entryPriorityFeeLamports,
      position.entryJitoTipLamports,
      position.exitSignatureFeeLamports,
      position.exitPriorityFeeLamports,
      position.exitJitoTipLamports,
    ].reduce<number>((sum, value) => sum + Math.max(0, Number(value) || 0), 0), 0);
    const recordedNetworkCostCount = list.filter((position) => [
      position.entrySignatureFeeLamports,
      position.entryPriorityFeeLamports,
      position.entryJitoTipLamports,
      position.exitSignatureFeeLamports,
      position.exitPriorityFeeLamports,
      position.exitJitoTipLamports,
    ].some((value) => value != null)).length;
    const networkCostSol = networkCostLamports / 1_000_000_000;

    return {
      count,
      winCount,
      winRatePct,
      totalRealizedSol,
      avgPnlSol,
      avgPnlPct,
      bestPosition,
      worstPosition,
      networkCostSol,
      recordedNetworkCostCount,
    };
  }, [scopedSummaryClosed, summaryScope, summary]);

  const scopedExits = useMemo(
    () => scopedSummaryClosed.filter(hasValuedPnl).slice().reverse(),
    [scopedSummaryClosed],
  );

  const scopedExitStats = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let even = 0;
    let maxAbsPct = 1;
    for (const position of scopedExits) {
      const raw = pnlSolOrZero(position.pnlSol);
      if (raw > 0) wins += 1;
      else if (raw < 0) losses += 1;
      else even += 1;
      const absPct = Math.abs(position.pnlPct || 0);
      if (absPct > maxAbsPct) maxAbsPct = absPct;
    }
    return { wins, losses, even, maxAbsPct };
  }, [scopedExits]);

  type HoveredMiniBar = {
    position: PaperPosition;
    index: number;
    left: number;
    top: number;
    bottom: number;
    width: number;
  };
  const { containerRef: currencyToggleRef, indicatorRef: currencyIndicatorRef } = useSlidingIndicator(currency);
  const { containerRef: filterTabsRef, indicatorRef: filterTabsIndicatorRef } = useSlidingIndicator(filter, "button.active:not(.pnl-card-jump)");
  const { containerRef: paginationRef, indicatorRef: paginationIndicatorRef } = useSlidingIndicator(`${page}-${pageCount}-${filtered.length}-${summaryScope}-${summaryCustomDate}-${filter}`);
  const miniBarsViewportRef = useRef<HTMLDivElement>(null);
  const miniBarsRailRef = useRef<HTMLDivElement>(null);
  const miniBarsThumbRef = useRef<HTMLSpanElement>(null);
  const miniBarsDragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startScrollLeft: 0,
    dragged: false,
  });
  const miniBarsRailDragRef = useRef({
    active: false,
    pointerId: -1,
    grabOffsetPx: 0,
    thumbWidthPx: 0,
  });
  const miniBarsSuppressClickRef = useRef(false);
  const miniBarsScopeKeyRef = useRef("");
  const miniBarsLatestIdRef = useRef("");
  const [miniBarsScrollState, setMiniBarsScrollState] = useState({
    canLeft: false,
    canRight: false,
    scrollable: false,
  });
  const hoveredMiniBarRef = useRef<HoveredMiniBar | null>(null);
  const [hoveredMiniBar, setHoveredMiniBar] = useState<HoveredMiniBar | null>(null);

  const setMiniBarTooltip = useCallback((next: HoveredMiniBar | null) => {
    hoveredMiniBarRef.current = next;
    setHoveredMiniBar(next);
  }, []);

  const dismissMiniBarTooltip = useCallback(() => {
    if (hoveredMiniBarRef.current !== null) {
      hoveredMiniBarRef.current = null;
      setHoveredMiniBar(null);
    }
  }, []);

  const updateMiniBarsThumbDirect = useCallback(() => {
    const el = miniBarsViewportRef.current;
    const rail = miniBarsRailRef.current;
    const thumb = miniBarsThumbRef.current;
    if (!el || !rail || !thumb) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) return;
    const railW = rail.clientWidth;
    if (railW <= 0) return;
    const thumbW = Math.max(28, Math.min(railW, Math.round((el.clientWidth / el.scrollWidth) * railW)));
    const maxThumbX = Math.max(0, railW - thumbW);
    const ratio = Math.max(0, Math.min(1, el.scrollLeft / maxScroll));
    thumb.style.width = `${thumbW}px`;
    thumb.style.transform = `translate3d(${(ratio * maxThumbX).toFixed(1)}px, 0, 0)`;
  }, []);

  const syncMiniBarsScrollState = useCallback(() => {
    updateMiniBarsThumbDirect();
    const el = miniBarsViewportRef.current;
    if (!el) {
      setMiniBarsScrollState((prev) =>
        !prev.canLeft && !prev.canRight && !prev.scrollable
          ? prev
          : { canLeft: false, canRight: false, scrollable: false },
      );
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const scrollable = maxScroll > 2;
    const canLeft = scrollable && el.scrollLeft > 2;
    const canRight = scrollable && el.scrollLeft < maxScroll - 2;
    setMiniBarsScrollState((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight && prev.scrollable === scrollable
        ? prev
        : { canLeft, canRight, scrollable },
    );
  }, [updateMiniBarsThumbDirect]);

  useLayoutEffect(() => {
    updateMiniBarsThumbDirect();
  }, [miniBarsScrollState.scrollable, scopedExits.length, updateMiniBarsThumbDirect]);

  useLayoutEffect(() => {
    const el = miniBarsViewportRef.current;
    const scopeKey = `${summaryScope}|${summaryCustomDate}|${selectedMonth}`;
    const latestExitId = scopedExits[scopedExits.length - 1]?.id ?? "";
    const scopeChanged = miniBarsScopeKeyRef.current !== scopeKey;
    const latestChanged = miniBarsLatestIdRef.current !== latestExitId;

    if (el) {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (scopeChanged || (!miniBarsLatestIdRef.current && Boolean(latestExitId))) {
        el.scrollLeft = maxScroll;
        dismissMiniBarTooltip();
      } else if (latestChanged && maxScroll - el.scrollLeft <= 48) {
        el.scrollLeft = maxScroll;
      }
    }

    miniBarsScopeKeyRef.current = scopeKey;
    miniBarsLatestIdRef.current = latestExitId;
    syncMiniBarsScrollState();
  }, [summaryScope, summaryCustomDate, selectedMonth, scopedExits, syncMiniBarsScrollState, dismissMiniBarTooltip]);

  useEffect(() => {
    const el = miniBarsViewportRef.current;
    if (!el) return;

    const handleResize = () => {
      dismissMiniBarTooltip();
      syncMiniBarsScrollState();
    };
    const handleAnyScroll = (event: Event) => {
      if (event.target !== el) {
        dismissMiniBarTooltip();
      }
    };
    const handleWheel = (event: WheelEvent) => {
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll <= 2) return;
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.deltaY !== 0) {
        const atStart = el.scrollLeft <= 0 && event.deltaY < 0;
        const atEnd = el.scrollLeft >= maxScroll - 1 && event.deltaY > 0;
        if (!atStart && !atEnd) {
          event.preventDefault();
          el.scrollLeft += event.deltaY;
          dismissMiniBarTooltip();
          syncMiniBarsScrollState();
        }
      }
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => syncMiniBarsScrollState());
      ro.observe(el);
      const track = el.firstElementChild;
      if (track) ro.observe(track);
      if (miniBarsRailRef.current) ro.observe(miniBarsRailRef.current);
    }

    el.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleAnyScroll, true);
    return () => {
      ro?.disconnect();
      el.removeEventListener("wheel", handleWheel);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleAnyScroll, true);
    };
  }, [scopedExits.length, syncMiniBarsScrollState, dismissMiniBarTooltip]);

  const handleMiniBarsPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const el = miniBarsViewportRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;
    miniBarsDragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: el.scrollLeft,
      dragged: false,
    };
  };

  const handleMiniBarsPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = miniBarsDragRef.current;
    if (!drag.active) return;
    const el = miniBarsViewportRef.current;
    if (!el) return;
    const dx = event.clientX - drag.startX;
    if (!drag.dragged && Math.abs(dx) > 5) {
      drag.dragged = true;
      el.classList.add("is-dragging");
      dismissMiniBarTooltip();
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    }
    if (drag.dragged) {
      el.scrollLeft = drag.startScrollLeft - dx;
      syncMiniBarsScrollState();
    }
  };

  const handleMiniBarsPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = miniBarsDragRef.current;
    if (!drag.active) return;
    const wasDragged = drag.dragged;
    drag.active = false;
    drag.dragged = false;
    const el = miniBarsViewportRef.current;
    el?.classList.remove("is-dragging");
    if (el && el.hasPointerCapture?.(event.pointerId)) {
      try {
        el.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer capture was already released
      }
    }
    if (wasDragged) {
      miniBarsSuppressClickRef.current = true;
      window.setTimeout(() => {
        miniBarsSuppressClickRef.current = false;
      }, 0);
    }
  };

  const scrollMiniBarsBy = (direction: -1 | 1) => {
    const el = miniBarsViewportRef.current;
    if (!el) return;
    const step = Math.max(140, Math.round(el.clientWidth * 0.72));
    dismissMiniBarTooltip();
    el.scrollBy({
      left: direction * step,
      behavior: REDUCED_MOTION ? "auto" : "smooth",
    });
  };

  const handleMiniBarsRailPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const el = miniBarsViewportRef.current;
    const rail = miniBarsRailRef.current;
    const thumb = miniBarsThumbRef.current;
    if (!el || !rail) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) return;
    const railRect = rail.getBoundingClientRect();
    if (railRect.width <= 0) return;

    event.preventDefault();
    dismissMiniBarTooltip();

    const thumbW = Math.max(28, Math.min(railRect.width, Math.round((el.clientWidth / el.scrollWidth) * railRect.width)));
    const maxThumbX = Math.max(1, railRect.width - thumbW);
    const thumbRect = thumb?.getBoundingClientRect();
    const hitThumb = Boolean(
      thumbRect &&
      event.clientX >= thumbRect.left - 4 &&
      event.clientX <= thumbRect.right + 4,
    );

    let grabOffsetPx = thumbW / 2;
    if (hitThumb && thumbRect) {
      grabOffsetPx = Math.max(0, Math.min(thumbW, event.clientX - thumbRect.left));
    } else {
      const nextThumbLeft = Math.max(0, Math.min(maxThumbX, event.clientX - railRect.left - grabOffsetPx));
      el.scrollLeft = (nextThumbLeft / maxThumbX) * maxScroll;
      syncMiniBarsScrollState();
    }

    miniBarsRailDragRef.current = {
      active: true,
      pointerId: event.pointerId,
      grabOffsetPx,
      thumbWidthPx: thumbW,
    };
    rail.classList.add("is-scrubbing");
    try {
      rail.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  };

  const handleMiniBarsRailPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = miniBarsRailDragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    const el = miniBarsViewportRef.current;
    const rail = miniBarsRailRef.current;
    if (!el || !rail) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 0) return;
    const railRect = rail.getBoundingClientRect();
    const maxThumbX = Math.max(1, railRect.width - drag.thumbWidthPx);
    const thumbLeft = Math.max(0, Math.min(maxThumbX, event.clientX - railRect.left - drag.grabOffsetPx));
    el.scrollLeft = (thumbLeft / maxThumbX) * maxScroll;
    syncMiniBarsScrollState();
  };

  const handleMiniBarsRailPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = miniBarsRailDragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    drag.active = false;
    drag.pointerId = -1;
    const rail = miniBarsRailRef.current;
    rail?.classList.remove("is-scrubbing");
    if (rail && rail.hasPointerCapture?.(event.pointerId)) {
      try {
        rail.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer capture was already released
      }
    }
  };

  const animClosedCount = useAnimatedNumber(summaryMetrics.count);
  const animWinRate = useAnimatedNumber(summaryMetrics.winRatePct);
  const animWinCount = useAnimatedNumber(summaryMetrics.winCount);
  const animAvgPnlSol = useAnimatedNumber(summaryMetrics.avgPnlSol);
  const animAvgPnlPct = useAnimatedNumber(summaryMetrics.avgPnlPct);
  const animBestPnlPct = useAnimatedNumber(summaryMetrics.bestPosition?.pnlPct || 0);
  const animBestPnlSol = useAnimatedNumber(summaryMetrics.bestPosition?.pnlSol || 0);
  const animWorstPnlPct = useAnimatedNumber(summaryMetrics.worstPosition?.pnlPct || 0);
  const animWorstPnlSol = useAnimatedNumber(summaryMetrics.worstPosition?.pnlSol || 0);
  const animNetworkCost = useAnimatedNumber(summaryMetrics.networkCostSol);
  const animTotalRealized = useAnimatedNumber(summaryMetrics.totalRealizedSol);

  const changeFilter = (next: HistoryFilter) => {
    setFilter(next);
    setPage(0);
  };

  const closeActiveMenu = () => {
    setActiveMenu(null);
    setActiveMenuPosition(null);
  };

  const openTradeInspect = (position: PaperPosition, tab: InspectTab = "overview") => {
    closeActiveMenu();
    setInspectTab(tab);
    setInspectTrade(position);
  };

  const saveInspectNote = async () => {
    if (!inspectTrade || inspectNoteState === "saving") return;
    setInspectNoteState("saving");
    try {
      const saved = await agentApi.saveTradeNote(inspectTrade.id, inspectNote, inspectTrade.name);
      setInspectNote(saved.note || "");
      setInspectNoteState("saved");
    } catch {
      setInspectNoteState("error");
    }
  };

  const downloadTokenPnlPng = async (position: PaperPosition, format: TokenPnlFormat, currencyOverride?: FiatCurrency) => {
    const activeCurrency = currencyOverride ?? tokenCaptureCurrency;
    closeActiveMenu();
    try {
      const params = new URLSearchParams({
        positionId: String(position.id),
        format,
        currency: activeCurrency,
      });
      if (solPrice?.priceUsd) params.set("solUsd", String(solPrice.priceUsd));
      if (activeCurrency === "idr") params.set("usdIdr", String(resolveUsdIdrRate(solPrice)));
      const response = await dashboardFetch(dashboardApiUrl(`/api/charon/paper/pnl-card?${params.toString()}`), { headers: { accept: "image/png" } });
      if (!response.ok) throw new Error("Failed to fetch token PnL card image.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      const suffix = activeCurrency === "idr" && !format.includes("idr") ? `${format}-idr` : format;
      link.download = `token-pnl-${position.name || "token"}-${suffix}-${position.id}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to export token PnL card");
    }
  };

  const exportCsv = (source: PaperPosition[]) => {
    const hasModeledExitFields = source.some(position => (
      Number(position.modeledExitMcap || position.accountingExitMcap || 0) > 0
    ));
    const header = [
      "Pair",
      "Strategy",
      "Modeled Exec Entry Price",
      "Modeled Exec Entry MCap",
      "Entry Fill Model",
      "Signal Price",
      "Signal MCap",
      "Signal Timestamp",
      "Signal Price Source",
      "Signal MCap Source",
      "Pre-entry Refresh Price",
      "Pre-entry Refresh MCap",
      "Pre-entry Refresh At",
      "Pre-entry Refresh Source",
      "Pre-entry Refresh Stage",
      "Fresh Quote #1 MCap",
      "Fresh Quote #1 Price",
      "Fresh Quote #1 At",
      "Fresh Quote #1 Source",
      "Fresh Quote #2 MCap",
      "Fresh Quote #2 Price",
      "Fresh Quote #2 At",
      "Fresh Quote #2 Source",
      "Signal -> Quote #1 Drift %",
      "Quote #1 -> Quote #2 Drift %",
      "Signal -> Execution Drift %",
      "Entry Confirmation Passed",
      "Clean Validation Eligible",
      "Clean Validation Exclusion Reason",
      "Entry Liquidity USD",
      "Token Age Minutes",
      "Entry Score",
      "Signal Source Count",
      "Entry Holder Count",
      "Entry Top Holder %",
      "Entry Top-20 Holder %",
      "Entry Rug Ratio %",
      "Entry Bundler Rate %",
      "Entry MCap Bucket",
      hasModeledExitFields ? "Modeled Exec Exit Price" : "Legacy Primary Exit Price (Market Reference)",
      hasModeledExitFields ? "Modeled Exec Exit MCap" : "Legacy Primary Exit MCap (Market Reference)",
      "Observed Market Exit Price",
      "Observed Market Exit MCap",
      "Executable Exit Price",
      "Executable Exit MCap",
      "Primary PnL SOL",
      "Primary PnL USD",
      "Primary PnL IDR",
      "Primary PnL %",
      "Primary PnL Model",
      "Boundary Ideal PnL %",
      "Observed Quote PnL %",
      "Realistic PnL SOL",
      "Realistic PnL %",
      "Exit Quote Gap %",
      "Exit Quote Gap PnL Points",
      "Exit Diagnostic Class",
      "Executable Exit Gap %",
      "Executable Exit Gap PnL Points",
      "Exit Route Class",
      "Exit Route Reason",
      "Exit Outcome",
      "Exit Display Label",
      "MAE %",
      "MAE MCap",
      "MAE At",
      "MAE State",
      "MAE Recovery Peak %",
      "MAE Recovery Peak At",
      "Recovered To Entry At",
      "MAE Source",
      "SL -10 Touched At",
      "SL -10 Reclaimed Entry At",
      "SL -12 Touched At",
      "SL -12 Reclaimed Entry At",
      "SL -15 Touched At",
      "SL -15 Reclaimed Entry At",
      "SL -18 Touched At",
      "SL -18 Reclaimed Entry At",
      "SL -20 Touched At",
      "SL -20 Reclaimed Entry At",
      "Closed Duration Minutes",
      "Open ATH MCap",
      "Post-close ATH MCap",
      "Post-close Low MCap",
      "Post-close Observation Complete",
      "Exit Reason",
      "Exit Trigger Reason",
      "Exit Trigger Quote Source",
      "Exit Trigger Quote Timestamp",
      "Exit Trigger Quote Age Ms",
      "Exit Trigger Monitor Gap Ms",
      "Exit Trigger PnL %",
      "Exit Trigger MAE %",
      "First Post-trigger Quote Requested At",
      "First Post-trigger Quote Received At",
      "Exit Intent Created At",
      "Exit Executor Started At",
      "Exit Settlement Started At",
      "Post-trigger Quote Attempts",
      "Post-trigger Quote Failures",
      "Post-trigger Rate-limit Events",
      "Post-trigger Rate-limit Delay Ms",
      "Sell Submitted At",
      "Sell Completed At",
      "Sell Execution Latency Ms",
      "Sell Quoted Output Amount",
      "Sell Realized Output SOL",
      "Realized Fill PnL %",
      "SL %",
      "Trailing %",
      "Position Size SOL",
      "Runtime Config Hash",
      "Config Snapshot ID",
      "Entry Config Position Size SOL",
      "Entry Config Max Open",
      "Entry Config SL %",
      "Entry Config TP %",
      "Entry Config Trailing Enabled",
      "Entry Config Trailing %",
      "Entry Config Trailing Activation %",
      "Position Config Changed Since Entry",
      "Quote Source",
      "Quote Timestamp",
      "Last Valid Quote At",
      "Quote Age Ms",
      "Quote Failure Count",
      "Quote Stale Since",
      "Monitor Sample Gap Ms",
      "Monitor Sample Timestamp",
      "Data Quality Status",
      "Data Quality Reason",
      "Open Positions At Entry",
      "Max Open Positions At Entry",
      "Concurrent Exposure SOL At Entry",
      "Max SL Exposure SOL At Entry",
      "Pair Trade Index",
      "Pair Trade Count",
      "Pair Aggregate PnL SOL",
      "Is Re-entry",
      "Opened At",
      "Closed At",
      "Result",
    ];
    const csv = [header, ...source.map((position) => [
      position.name,
      position.strategyName || position.strategy || position.entryMethod || "",
      csvScalar(position.entryPrice),
      csvScalar(position.entryMcap),
      csvScalar(position.entryFillModel),
      csvScalar(position.signalEntryPrice),
      csvScalar(position.signalMarketCapUsd),
      csvScalar(position.signalEntryAt),
      csvScalar(position.signalEntryPriceSource),
      csvScalar(position.signalEntryMcapSource),
      csvScalar(position.preEntryRefreshPrice),
      csvScalar(position.preEntryRefreshMcap),
      csvScalar(position.preEntryRefreshAt),
      csvScalar(position.preEntryRefreshSource),
      csvScalar(position.preEntryRefreshStage),
      csvScalar(position.freshQuote1MarketCapUsd),
      csvScalar(position.freshQuote1PriceUsd),
      csvScalar(position.freshQuote1At),
      csvScalar(position.freshQuote1Source),
      csvScalar(position.freshQuote2MarketCapUsd),
      csvScalar(position.freshQuote2PriceUsd),
      csvScalar(position.freshQuote2At),
      csvScalar(position.freshQuote2Source),
      csvScalar(position.executionDriftPercent),
      csvScalar(position.quote1ToQuote2DriftPercent),
      csvScalar(position.signalToExecutionDriftPercent),
      position.entryConfirmationPassed == null ? "" : position.entryConfirmationPassed ? "YES" : "NO",
      position.cleanValidationEligible == null ? "" : position.cleanValidationEligible ? "YES" : "NO",
      csvScalar(position.cleanValidationExclusionReason),
      csvScalar(position.entryLiquidityUsd),
      position.tokenAgeMs == null ? "" : Number(position.tokenAgeMs) / 60_000,
      csvScalar(position.entryScore),
      csvScalar(position.signalSourceCount),
      csvScalar(position.entryHolderCount),
      csvScalar(position.entryTopHolderPercent),
      csvScalar(position.entryTop20HolderPercent),
      position.entryRugRatio == null ? "" : Number(position.entryRugRatio) * 100,
      position.entryBundlerRate == null ? "" : Number(position.entryBundlerRate) * 100,
      csvScalar(position.entryMcapBucket),
      csvScalar(position.exitPrice),
      csvScalar(position.exitMcap || position.currentMcap),
      csvScalar(position.marketExitPrice ?? position.observedExitPrice),
      csvScalar(position.marketExitMcap ?? position.observedExitMcap),
      csvScalar(position.executableExitPrice),
      csvScalar(position.executableExitMcap),
      position.pnlSol,
      position.pnlSol != null && Number(solPrice?.priceUsd) > 0 ? Number((Number(position.pnlSol) * Number(solPrice?.priceUsd)).toFixed(4)) : "",
      position.pnlSol != null && Number(solPrice?.priceUsd) > 0 ? Math.round(Number(position.pnlSol) * Number(solPrice?.priceUsd) * resolveUsdIdrRate(solPrice)) : "",
      position.pnlPct,
      csvScalar(position.primaryPnlModel),
      csvScalar(position.boundaryExitPnlPercent),
      csvScalar(position.observedExitPnlPercent),
      csvScalar(position.realisticPnlSol),
      csvScalar(position.realisticPnlPercent),
      csvScalar(position.exitQuoteGapPercent),
      csvScalar(position.exitQuoteGapPnlPoints),
      csvScalar(position.exitDiagnosticClass),
      csvScalar(position.exitExecutableGapPercent),
      csvScalar(position.exitExecutableGapPnlPoints),
      csvScalar(position.exitRouteClass),
      csvScalar(position.exitRouteReason),
      csvScalar(position.exitOutcome),
      csvScalar(positionExitLabel(position)),
      csvScalar(position.maxAdverseExcursionPct),
      csvScalar(position.openLowWaterMcap),
      csvScalar(position.openLowWaterAt),
      csvScalar(position.maeState),
      csvScalar(position.maeRecoveryPeakPnlPct),
      csvScalar(position.maeRecoveryPeakAt),
      csvScalar(position.recoveredToEntryAt),
      csvScalar(position.telemetryPnlSource),
      csvScalar(position.sl10FirstTouchedAt),
      csvScalar(position.sl10ReclaimedAt),
      csvScalar(position.sl12FirstTouchedAt),
      csvScalar(position.sl12ReclaimedAt),
      csvScalar(position.sl15FirstTouchedAt),
      csvScalar(position.sl15ReclaimedAt),
      csvScalar(position.sl18FirstTouchedAt),
      csvScalar(position.sl18ReclaimedAt),
      csvScalar(position.sl20FirstTouchedAt),
      csvScalar(position.sl20ReclaimedAt),
      csvScalar(position.holdMinutes),
      csvScalar(position.openHighWaterMcap || position.highWaterMcap),
      csvScalar(position.postCloseObservedAthMcap),
      csvScalar(position.postCloseObservedLowMcap),
      position.postCloseObservationComplete === true ? "YES" : "NO",
      position.exitReason || "",
      csvScalar(position.exitTriggerReason),
      csvScalar(position.exitTriggerQuoteSource),
      csvScalar(position.exitTriggerQuoteTimestamp),
      csvScalar(position.exitTriggerQuoteAgeMs),
      csvScalar(position.exitTriggerMonitorGapMs),
      csvScalar(position.exitTriggerPnlPct),
      csvScalar(position.exitTriggerMaePct),
      csvScalar(position.exitFirstPostTriggerQuoteRequestedAt),
      csvScalar(position.exitFirstPostTriggerQuoteReceivedAt),
      csvScalar(position.exitIntentCreatedAt),
      csvScalar(position.exitExecutorStartedAt),
      csvScalar(position.exitSettlementStartedAt),
      csvScalar(position.exitPostTriggerQuoteAttempts),
      csvScalar(position.exitPostTriggerQuoteFailures),
      csvScalar(position.exitPostTriggerRateLimitEvents),
      csvScalar(position.exitPostTriggerRateLimitDelayMs),
      csvScalar(position.sellSubmittedAt),
      csvScalar(position.sellCompletedAt),
      csvScalar(position.sellExecutionLatencyMs),
      csvScalar(position.sellQuotedOutputAmount),
      csvScalar(position.sellRealizedOutputSol),
      csvScalar(position.realizedFillPnlPct),
      csvScalar(position.slPct),
      csvScalar(position.trailingPercent),
      position.deployAmountSol,
      csvScalar(position.runtimeConfigHash),
      csvScalar(position.configSnapshotId),
      csvScalar(position.entryConfigPositionSizeSol),
      csvScalar(position.entryConfigMaxOpenPositions),
      csvScalar(position.entryConfigSlPct),
      csvScalar(position.entryConfigTpPct),
      position.entryConfigTrailingEnabled == null ? "" : position.entryConfigTrailingEnabled ? "YES" : "NO",
      csvScalar(position.entryConfigTrailingPct),
      csvScalar(position.entryConfigTrailingActivationPct),
      position.configChangedDuringTrade == null ? "UNKNOWN" : position.configChangedDuringTrade ? "YES" : "NO",
      csvScalar(position.quoteSource),
      csvScalar(position.quoteTimestamp),
      csvScalar(position.lastValidQuoteAt),
      csvScalar(position.quoteAgeMs),
      csvScalar(position.quoteFailureCount),
      csvScalar(position.quoteStaleSince),
      csvScalar(position.monitorSampleGapMs),
      csvScalar(position.monitorSampleTimestamp),
      csvScalar(position.dataQualityStatus),
      csvScalar(position.dataQualityReason),
      csvScalar(position.openPositionsAtEntry),
      csvScalar(position.maxOpenPositionsAtEntry),
      csvScalar(position.concurrentExposureSolAtEntry),
      csvScalar(position.maxStopLossExposureSolAtEntry),
      csvScalar(position.pairTradeIndex),
      csvScalar(position.pairTradeCount),
      csvScalar(position.pairAggregatePnlSol),
      position.isReentry ? "YES" : "NO",
      csvScalar(position.openedAt),
      position.closedAt || "",
      outcome(position).toUpperCase(),
    ])].map((line) => line.map((item) => `"${String(item).replaceAll('"', '""')}"`).join(",")).join("\n");

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timeStr = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

    const activeStratName = status?.strategy?.kind || status?.strategy?.id;
    const sourceStrats = Array.from(
      new Set(source.map((p) => p.strategyName || p.strategy || p.entryMethod).filter(Boolean))
    );

    const rawStratName = (sourceStrats.length === 1 && sourceStrats[0])
      ? sourceStrats[0]
      : (activeStratName || (sourceStrats.length > 0 ? sourceStrats[0] : "lumyn-history"));

    const cleanStratName = String(rawStratName)
      .trim()
      .replace(/[/\\?%*:|"<>]/g, "")
      .replace(/\s+/g, "-");

    const filename = `${cleanStratName}_${dateStr}_${timeStr}.csv`;
    downloadFile(csv, filename, "text/csv");
  };

  const exportReport = () => {
    const escapeHtml = (str: unknown) => String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

    const generatedAt = new Date().toLocaleString("en-GB", { timeZone: "Asia/Jakarta" });
    const valuedClosed = closed.filter(hasValuedPnl);
    const winCount = valuedClosed.filter((p) => pnlSolOrZero(p.pnlSol) > 0).length;
    const lossCount = valuedClosed.filter((p) => pnlSolOrZero(p.pnlSol) < 0).length;
    const winRate = valuedClosed.length ? (winCount / valuedClosed.length) * 100 : 0;
    const reportTotalRealized = valuedClosed.reduce((total, p) => total + Number(p.pnlSol || 0), 0);
    const reportAvgPnlSol = valuedClosed.length ? reportTotalRealized / valuedClosed.length : 0;
    const reportAvgPnlPct = valuedClosed.length ? valuedClosed.reduce((total, p) => total + Number(p.pnlPct || 0), 0) / valuedClosed.length : 0;

    const rowsHtml = closed.map((position, index) => {
      const tone = pnlSolOrZero(position.pnlSol) > 0 ? "win" : pnlSolOrZero(position.pnlSol) < 0 ? "loss" : "flat";
      const ath = position.postCloseObservedAthMcap || position.highWaterMcap || 0;
      return `<tr>
        <td>${index + 1}</td>
        <td><strong>${escapeHtml(position.name)}</strong><small>${escapeHtml(position.tokenAddress || position.ca || "")}</small></td>
        <td>${escapeHtml(position.strategyName || position.strategy || position.entryMethod || "—")}</td>
        <td>${escapeHtml(mcap(position.entryMcap))}<small>modeled exec</small></td>
        <td>${escapeHtml(mcap(position.exitMcap || position.currentMcap))}<small>${position.modeledExitMcap || position.accountingExitMcap ? "modeled exec" : "legacy market reference"}</small></td>
        <td>${escapeHtml(mcap(ath))}</td>
        <td class="${tone}"><strong>${escapeHtml(pnlSolLabel(position.pnlSol, hidePnl))}</strong><small>${escapeHtml(finiteNumber(position.pnlSol) == null ? "—" : displayFiat(position.pnlSol, solPrice, fiatCurrency, hidePnl, true))} · ${escapeHtml(pnlPctLabel(position.pnlPct))}</small></td>
        <td>${escapeHtml(closedDurationLabel(position))}</td>
        <td>${escapeHtml(closedLabel(position.closedAt))}</td>
        <td><span class="badge ${tone}">${outcome(position).toUpperCase()}</span></td>
        <td>${escapeHtml(positionExitLabel(position))}</td>
      </tr>`;
    }).join("\n");

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lumyn Trade History Report</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root {
      color-scheme: dark;
      --bg: #070c14;
      --panel: #0d1522;
      --panel-border: rgba(148, 163, 184, 0.15);
      --text-main: #f1f5f9;
      --text-muted: #94a3b8;
      --green: #10b981;
      --green-bg: rgba(16, 185, 129, 0.12);
      --red: #f43f5e;
      --red-bg: rgba(244, 63, 94, 0.12);
      --cyan: #38bdf8;
      --cyan-bg: rgba(56, 189, 248, 0.12);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 24px;
      background: var(--bg);
      color: var(--text-main);
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      line-height: 1.5;
    }
    .container { max-width: 1320px; margin: 0 auto; }
    header {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      border: 1px solid var(--panel-border);
      padding: 24px 28px;
      border-radius: 16px;
      margin-bottom: 20px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3);
    }
    .brand { font-size: 12px; font-weight: 800; letter-spacing: 0.1em; color: var(--cyan); text-transform: uppercase; margin-bottom: 4px; }
    h1 { margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.02em; }
    .sub { color: var(--text-muted); margin-top: 6px; font-size: 13px; font-weight: 500; }
    
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 24px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--panel-border);
      border-radius: 14px;
      padding: 16px;
    }
    .card .label { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.05em; margin-bottom: 6px; }
    .card .val { font-size: 22px; font-weight: 800; color: var(--text-main); }
    .card .val.win { color: var(--green); }
    .card .val.loss { color: var(--red); }
    .card .subval { font-size: 12px; color: var(--text-muted); margin-top: 2px; font-weight: 500; }

    .table-container {
      background: var(--panel);
      border: 1px solid var(--panel-border);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 10px 30px -10px rgba(0,0,0,0.5);
    }
    table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
    th, td { padding: 14px 16px; border-bottom: 1px solid rgba(148, 163, 184, 0.08); }
    th {
      background: rgba(15, 23, 42, 0.6);
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: rgba(255, 255, 255, 0.02); }
    small { display: block; color: var(--text-muted); font-size: 11px; margin-top: 2px; font-weight: 400; font-family: monospace; }
    .win { color: var(--green); }
    .loss { color: var(--red); }
    .flat { color: var(--cyan); }
    .badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .badge.win { background: var(--green-bg); color: var(--green); }
    .badge.loss { background: var(--red-bg); color: var(--red); }
    .badge.flat { background: var(--cyan-bg); color: var(--cyan); }
    footer {
      margin-top: 24px;
      text-align: center;
      color: var(--text-muted);
      font-size: 12px;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">LUMYN AI TRADING AGENT</div>
      <h1>Trade History Report</h1>
      <div class="sub">Generated: ${escapeHtml(generatedAt)} · Total Closed Positions: ${closed.length} · Currency: ${fiatCurrency.toUpperCase()}</div>
    </header>

    <div class="summary-grid">
      <div class="card">
        <div class="label">Total Closed</div>
        <div class="val">${closed.length}</div>
        <div class="subval">Trades</div>
      </div>
      <div class="card">
        <div class="label">Win / Loss</div>
        <div class="val">${winCount} / ${lossCount}</div>
        <div class="subval">Trades</div>
      </div>
      <div class="card">
        <div class="label">Win Rate</div>
        <div class="val">${winRate.toFixed(1)}%</div>
        <div class="subval">Overall</div>
      </div>
      <div class="card">
        <div class="label">Total Realized PnL</div>
        <div class="val ${reportTotalRealized >= 0 ? "win" : "loss"}">${escapeHtml(displaySol(reportTotalRealized, hidePnl, true))}</div>
        <div class="subval">${escapeHtml(displayFiat(reportTotalRealized, solPrice, fiatCurrency, hidePnl, true))}</div>
      </div>
      <div class="card">
        <div class="label">Average PnL</div>
        <div class="val ${reportAvgPnlSol >= 0 ? "win" : "loss"}">${escapeHtml(displaySol(reportAvgPnlSol, hidePnl, true))}</div>
        <div class="subval">${escapeHtml(displayFiat(reportAvgPnlSol, solPrice, fiatCurrency, hidePnl, true))} · ${escapeHtml(pct(reportAvgPnlPct, true))} per trade</div>
      </div>
    </div>

    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Pair / CA</th>
            <th>Strategy</th>
            <th>Entry MCap</th>
            <th>Exit MCap</th>
            <th>ATH MCap</th>
            <th>PnL</th>
            <th>Closed Duration</th>
            <th>Closed Date</th>
            <th>Result</th>
            <th>Exit Reason</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="11" style="text-align:center; padding: 32px; color: var(--text-muted);">No closed trades found.</td></tr>'}
        </tbody>
      </table>
    </div>

    <footer>
      Generated from Lumyn Trading Agent Dashboard · ${escapeHtml(generatedAt)} UTC+7
    </footer>
  </div>
</body>
</html>`;

    downloadFile(html, `lumyn-readable-report-${new Date().toISOString().slice(0, 10)}.html`, "text/html");
  };

  return (
    <>
      <PageIntro kicker="AI TRADING AGENT" title="Trade History" description="Closed positions, realized P&L, and performance analytics." />

      <div className="history-dashboard-top">
        <Panel
          className="history-ledger-panel"
          title="TRADE HISTORY"
          icon={<History size={17} />}
          action={
            summaryScope !== "all" ? (
              <Badge tone="cyan">{summaryScopeLabel} · {filtered.length} trades</Badge>
            ) : null
          }
        >
          <div className="history-toolbar">
            <div ref={filterTabsRef} className="history-filter-tabs has-sliding-pill">
              <span ref={filterTabsIndicatorRef} className="sliding-pill-indicator" aria-hidden="true" />
              {(["all", "loss", "win", "runner"] as HistoryFilter[]).map((item) => (
                <button key={item} className={filter === item ? "active" : ""} onClick={() => changeFilter(item)}>{item === "runner" ? "Runner Miss" : item}</button>
              ))}
              <div className="pnl-card-container" onClick={(event) => event.stopPropagation()}>
                <button className={`pnl-card-jump ${pnlCardOpen ? "active" : ""}`} aria-expanded={pnlCardOpen} onClick={(event) => {
                  setCaptureError(null);
                  if (pnlCardOpen) {
                    setPnlCardOpen(false);
                    setPnlCardPosition(null);
                    return;
                  }
                  const rect = event.currentTarget.getBoundingClientRect();
                  const width = Math.min(360, window.innerWidth - 24);
                  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
                  const maxAllowedHeight = Math.max(160, window.innerHeight - 24);
                  const estimatedHeight = Math.min(430, maxAllowedHeight);
                  const spaceBelow = window.innerHeight - rect.bottom - 12;
                  const spaceAbove = rect.top - 12;
                  const top = spaceBelow >= Math.min(260, estimatedHeight) || spaceBelow >= spaceAbove
                    ? Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 172))
                    : Math.max(12, rect.top - estimatedHeight - 8);
                  setPnlCardPosition({
                    top,
                    left,
                    maxHeight: Math.max(160, window.innerHeight - top - 12),
                  });
                  setPnlCardOpen(true);
                }} ref={pnlCardButtonRef}>
                  <FileChartColumn />PnL Card
                </button>
                {pnlCardOpen && pnlCardPosition ? createPortal(
                  <div
                    ref={pnlCardPopoverRef}
                    className="pnl-card-popover pnl-card-popover-portal"
                    role="dialog"
                    aria-label="PnL card export options"
                    style={pnlCardPosition}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="pnl-card-popover-head">
                      <div className="pnl-card-popover-title">
                        <FileChartColumn size={14} />
                        <span>PNL CARD CAPTURE</span>
                      </div>
                      <button
                        type="button"
                        className="pnl-card-popover-close"
                        onClick={() => setPnlCardOpen(false)}
                        aria-label="Close PnL card options"
                      >
                        <X size={13} />
                      </button>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">Currency</span>
                      <div className="popover-tabs">
                        {(["usd", "idr"] as const).map((curr) => (
                          <button key={curr} className={captureCurrency === curr ? "active" : ""} onClick={() => setCaptureCurrency(curr)}>
                            {curr === "idr" ? "IDR (Rupiah)" : "USD ($)"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">Capture Format</span>
                      <div className="popover-tabs popover-tabs--expanded">
                        {([
                          ["both", captureCurrency === "idr" ? "IDR & %" : "USD & %"],
                          ["sol_pct", "SOL & %"],
                          ["usd_sol", captureCurrency === "idr" ? "IDR & SOL" : "USD & SOL"],
                          ["all", captureCurrency === "idr" ? "All (IDR/SOL/%)" : "All (USD/SOL/%)"],
                          ["usd", captureCurrency === "idr" ? "IDR Only" : "USD Only"],
                          ["sol", "SOL Only"],
                          ["pct", "% Only"],
                        ] as const).map(([format, label]) => (
                          <button key={format} className={captureFormat === format ? "active" : ""} onClick={() => setCaptureFormat(format)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="popover-section">
                      <div className="popover-section-label-row">
                        <span className="popover-section-label">PnL Concept</span>
                        {!(captureFormat === "both" || captureFormat === "sol_pct" || captureFormat === "all" || captureFormat === "pct" || captureFormat === "usd_pct" || captureFormat === "idr_pct") ? (
                          <span className="popover-concept-hint">Hanya untuk format %</span>
                        ) : null}
                      </div>
                      <div className={`concept-grid${!(captureFormat === "both" || captureFormat === "sol_pct" || captureFormat === "all" || captureFormat === "pct" || captureFormat === "usd_pct" || captureFormat === "idr_pct") ? " is-muted" : ""}`}>
                        {([
                          ["cumulative", "Sum Return %", "Jumlah return trade"],
                          ["avg", "Avg Trade %", "Rata-rata per trade"],
                          ["real_daily", "Return on Capital %", "PnL / modal awal"],
                        ] as const).map(([value, title, description]) => (
                          <button key={value} className={`concept-card ${pnlConcept === value ? "active" : ""}`} onClick={() => setPnlConcept(value)}>
                            <span className="concept-title">{title}</span><small className="concept-desc">{description}</small>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">Capture Month</span>
                      <div className="month-picker-row">
                        <button className="month-nav-btn" onClick={handlePrevMonth} aria-label="Previous month"><ChevronLeft /></button>
                        <strong className="month-display-label">{getMonthLabel(selectedMonth)}<small>Monthly Export</small></strong>
                        <button className="month-nav-btn" onClick={handleNextMonth} aria-label="Next month"><ChevronRight /></button>
                      </div>
                      <div className="popover-month-actions" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        <button className="popover-action-btn popover-action-btn--general" disabled={downloadBusy} onClick={() => void downloadPnlPng("month")}>
                          {downloadBusy ? "Preparing PNG…" : "Capture Monthly Calendar"}<small>{getMonthLabel(selectedMonth)} · Gridless Calendar</small>
                        </button>
                        <button className="popover-action-btn" disabled={downloadBusy} onClick={() => void downloadPnlPng("month_summary")}>
                          {downloadBusy ? "Preparing PNG…" : "Capture Monthly Summary"}<small>{getMonthLabel(selectedMonth)} · Card Summary</small>
                        </button>
                      </div>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">Custom Date</span>
                      <input type="date" value={customDate} onChange={(event) => setCustomDate(event.target.value)} className="popover-date-input" />
                      <button className="popover-action-btn" disabled={downloadBusy} onClick={() => void downloadPnlPng("date")}>
                        {downloadBusy ? "Preparing PNG…" : "Capture Custom Date"}<small>{customDate || "Select a date"}</small>
                      </button>
                    </div>

                    {captureError ? <p className="pnl-card-popover-error">{captureError}</p> : null}
                  </div>,
                  document.body,
                ) : null}
              </div>
            </div>
            <label className="history-search"><Search /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder="Search pair or strategy…" /></label>
            <div className="history-toolbar-actions">
              <button className="history-report" onClick={() => setShowAllHistoryModal(true)}><Eye />View All<br />Ledger</button>
              <button className="history-export" onClick={() => exportCsv(filtered)}><Download />Export Filtered<br />CSV</button>
              <button className="history-export" onClick={() => exportCsv(closed)}><Download />Export All<br />CSV</button>
              <button className="history-report" onClick={exportReport}><ArrowDownToLine />Readable<br />Report</button>
            </div>
          </div>

          <div className="data-table history-ledger-table">
            <div className="table-row table-head">
              <span>PAIR</span>
              <span>STRATEGY</span>
              <span title="Modeled executable entry market cap">MODELED<br />ENTRY MC</span>
              <span title={closedHasModeledExitFields ? "Modeled executable exit market cap" : "Legacy reference-market exit market cap"}>{closedHasModeledExitFields ? <>MODELED<br />EXIT MC</> : <>LEGACY MARKET<br />EXIT MC</>}</span>
              <span>REALIZED<br />PNL</span>
              <span>MAE</span>
              <span>CLOSED<br />DURATION</span>
              <span>ATH<br />MCAP</span>
              <span>CLOSED<br />AT</span>
              <span>RESULT</span>
              <span />
            </div>
            {rows.map((position, rowIndex) => {
              const pnlVal = pnlSolOrZero(position.pnlSol);
              const isWin = pnlVal > 0;
              const isPartialWin = isWin && Boolean(position.partialExit?.completed);
              const strategyLabel = shortenStrategy(position.strategyName || position.strategy || position.entryMethod);
              return (
                <div
                  className={`table-row ledger-row-anim ${isWin ? "supernova-win-row" : ""}`}
                  style={{ "--row-i": rowIndex } as CSSProperties}
                  key={`${position.id}-${page}-${filter}-${summaryScope}-${summaryCustomDate}`}
                >
                  <span className="token-cell" data-label="PAIR"><TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} /><b title={position.name}>{position.name}</b></span>
                <span title={`${text(position.strategyName || position.strategy || position.entryMethod)}${position.entryRoute ? ` · ${position.entryRoute}` : ""}`} className="strategy-cell" data-label="STRATEGY">
                  <b className="strategy-name">{strategyLabel}</b>
                  <div className="strategy-badges">
                    {position.entryRoute ? <Badge tone="cyan">{formatRouteLabel(position.entryRoute)}</Badge> : null}
                    {position.researchStatus === "SHADOW" ? (
                      <Badge tone="violet">SHADOW</Badge>
                    ) : position.researchStatus === "WARN" ? (
                      <Badge tone="amber">WARN</Badge>
                    ) : position.researchStatus === "CLEAN" ? (
                      <Badge tone="green">CLEAN</Badge>
                    ) : null}
                  </div>
                </span>
                <span data-label="ENTRY MC"><b>{mcap(position.entryMcap)}</b><small>{position.signalEntryMcap && Math.abs(Number(position.signalEntryMcap) / Math.max(Number(position.entryMcap), 1) - 1) > 0.01 ? `signal ${mcap(position.signalEntryMcap)}` : position.entryMcap ? `$${Math.round(position.entryMcap).toLocaleString("en-US")} USD` : "—"}</small></span>
                <span data-label={closedHasModeledExitFields ? "MODELED EXIT MC" : "LEGACY EXIT MC"}><b>{mcap(position.exitMcap || position.currentMcap)}</b><small>{position.observedExitMcap ? `market ${mcap(position.observedExitMcap)}` : "modeled exec"}</small></span>
                <span className={pnlClass(position.pnlSol)} data-label="REALIZED PNL"><b>{pnlSolLabel(position.pnlSol, hidePnl)}</b><small>{finiteNumber(position.pnlSol) == null ? "—" : displayFiat(position.pnlSol, solPrice, fiatCurrency, hidePnl, true)} · {pnlPctLabel(position.pnlPct)}</small></span>
                <span data-label="MAX DRAWDOWN"><b className={Number(position.maxAdverseExcursionPct || 0) <= -15 ? "text-negative" : ""}>{pct(position.maxAdverseExcursionPct)}</b><small>max DD</small></span>
                <span data-label="CLOSED DURATION"><b>{closedDurationLabel(position)}</b><small>duration</small></span>
                <span data-label="ATH MARKET CAP"><b>{mcap(getOverallAthMcap(position))}</b><small>{getOverallAthMcap(position) ? `$${Math.round(Number(getOverallAthMcap(position))).toLocaleString("en-US")}` : "—"}</small></span>
                <span data-label="CLOSED AT"><b>{closedLabel(position.closedAt)}</b><small>{relativeDate(position.closedAt)}</small></span>
                <span data-label="RESULT" title={isPartialWin ? "Win · Close Partial (2 legs)" : undefined}><Badge tone={isPartialWin ? "profit-partial" : isWin ? "profit" : pnlVal < 0 ? "loss" : "neutral"}>{outcome(position).toUpperCase()}</Badge></span>
                <span>
                  <div className="history-menu-container">
                    <button className="history-more" aria-label={`Actions for ${position.name}`} onClick={(event) => {
                      event.stopPropagation();
                      if (activeMenu === position.id) {
                        closeActiveMenu();
                        return;
                      }
                      const anchor = event.currentTarget.getBoundingClientRect();
                      setActiveMenu(position.id);
                      setActiveMenuPosition({
                        top: anchor.top,
                        left: anchor.left,
                        anchorTop: anchor.top,
                        anchorBottom: anchor.bottom,
                        anchorLeft: anchor.left,
                        anchorRight: anchor.right,
                      });
                    }}><MoreVertical /><span className="history-mobile-action-label">Actions</span></button>
                  </div>
                </span>
              </div>
            ); })}
            {!rows.length ? <EmptyState loading={loading} title="No matching closed trades" /> : null}
          </div>

          <div className="history-pagination">
            <span>Showing {filtered.length ? page * PAGE_SIZE + 1 : 0} to {Math.min(filtered.length, (page + 1) * PAGE_SIZE)} of {filtered.length} paper trades</span>
            <div ref={paginationRef} className="history-pagination-controls has-sliding-pill">
              <span ref={paginationIndicatorRef} className="sliding-pill-indicator" aria-hidden="true" />
              <button disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft /></button>
              {getPaginationRange(page, pageCount).map((item, index) => {
                if (item === "dots") {
                  return <i key={`dots-${index}`}>…</i>;
                }
                return (
                  <button
                    key={item}
                    className={page === item ? "active" : ""}
                    onClick={() => setPage(item)}
                  >
                    {item + 1}
                  </button>
                );
              })}
              <button disabled={page >= pageCount - 1} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}><ChevronRight /></button>
              <button
                type="button"
                className="pagination-view-all-btn"
                onClick={() => setShowAllHistoryModal(true)}
              >
                View All ({closed.length}) ↗
              </button>
            </div>
          </div>
        </Panel>

        <Panel
          className="history-summary-panel"
          title="HISTORY SUMMARY"
          icon={<CalendarDays size={17} />}
          action={
            <div className="summary-filter-container" onClick={(event) => event.stopPropagation()}>
              <button
                type="button"
                className={`summary-filter-btn ${summaryScope !== "all" ? "active" : ""}`}
                aria-expanded={summaryPopOpen}
                onClick={(event) => {
                  if (summaryPopOpen) {
                    setSummaryPopOpen(false);
                    setSummaryPopPos(null);
                    return;
                  }
                  const rect = event.currentTarget.getBoundingClientRect();
                  const isCompactPopover = window.innerWidth <= 767 || (window.innerHeight <= 500 && window.innerWidth > window.innerHeight);
                  const cssTargetWidth = isCompactPopover ? 360 : 308;
                  const width = Math.min(cssTargetWidth, window.innerWidth - 24);
                  const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
                  const popoverHeight = Math.min(330, window.innerHeight - 24);
                  const top = rect.bottom + 6 + popoverHeight <= window.innerHeight - 12
                    ? rect.bottom + 6
                    : Math.max(12, rect.top - popoverHeight - 6);
                  setSummaryPopPos({
                    top,
                    left,
                    maxHeight: Math.max(160, window.innerHeight - top - 12),
                  });
                  setSummaryPopOpen(true);
                }}
              >
                <CalendarDays size={12} />
                <span>{summaryScopeLabel}</span>
                {summaryScope !== "all" ? <span className="summary-filter-badge">{summaryMetrics.count}</span> : null}
                <ChevronDown size={11} className={summaryPopOpen ? "chevron-rotated" : ""} />
              </button>

              {summaryPopOpen && summaryPopPos ? createPortal(
                <div
                  className="history-summary-popover history-summary-popover-portal"
                  role="dialog"
                  aria-label="Filter history summary"
                  style={summaryPopPos}
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="summary-popover-header">
                    <span>Summary Scope</span>
                    {summaryScope !== "all" ? (
                      <button
                        type="button"
                        className="summary-popover-reset"
                        onClick={() => {
                          setPage(0);
                          setSummaryScope("all");
                          setSummaryPopOpen(false);
                        }}
                      >
                        Reset All
                      </button>
                    ) : null}
                  </div>

                  <div className="summary-popover-presets">
                    {([
                      ["all", "All Time"],
                      ["today", "Today"],
                      ["yesterday", "Yesterday"],
                      ["7d", "Last 7 Days"],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className={summaryScope === val ? "active" : ""}
                        onClick={() => {
                          setPage(0);
                          setSummaryScope(val);
                          setSummaryPopOpen(false);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {availableTradeDates.length > 0 ? (
                    <div className="summary-popover-dates">
                      <span className="summary-popover-section-label">Active Trade Dates</span>
                      <div className="summary-dates-chips">
                        {availableTradeDates.map((item) => (
                          <button
                            key={item.dateKey}
                            type="button"
                            className={summaryScope === "custom" && summaryCustomDate === item.dateKey ? "active" : ""}
                            onClick={() => {
                              setPage(0);
                              setSummaryCustomDate(item.dateKey);
                              setSummaryScope("custom");
                              setSummaryPopOpen(false);
                            }}
                          >
                            <span>{item.label}</span>
                            <small>{item.count}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="summary-popover-custom-date">
                    <span className="summary-popover-section-label">Custom Date</span>
                    <input
                      type="date"
                      value={summaryCustomDate}
                      onChange={(event) => {
                        const val = event.target.value;
                        setSummaryCustomDate(val);
                        if (val) {
                          setPage(0);
                          setSummaryScope("custom");
                          setSummaryPopOpen(false);
                        }
                      }}
                    />
                  </div>
                </div>,
                document.body
              ) : null}
            </div>
          }
        >
          <div className="history-summary-grid">
            <div>
              <span>Total Closed Trades</span>
              <strong>{Math.round(animClosedCount)}</strong>
              <small>{positions?.total || 0} total paper</small>
            </div>
            <div>
              <span>Win Rate</span>
              <strong className="text-positive">{pct(animWinRate)}</strong>
              <small>{Math.round(animWinCount)} wins</small>
            </div>
            <div>
              <span>Avg PnL per Trade</span>
              <strong className={pnlClass(summaryMetrics.avgPnlSol)}>{displaySol(animAvgPnlSol, hidePnl, true)}</strong>
              <small className={pnlClass(summaryMetrics.avgPnlSol)}>
                {displayFiat(animAvgPnlSol, solPrice, fiatCurrency, hidePnl, true)} · {pct(animAvgPnlPct, true)}
              </small>
            </div>
            <div>
              <span>Best Trade</span>
              <strong className={pnlClass(summaryMetrics.bestPosition?.pnlSol)}>
                {summaryMetrics.bestPosition ? pct(animBestPnlPct, true) : "—"}
              </strong>
              <small>{summaryMetrics.bestPosition?.name || "No trades"} · <i className={pnlClass(summaryMetrics.bestPosition?.pnlSol)}>{summaryMetrics.bestPosition ? displaySol(animBestPnlSol, hidePnl, true) : "—"}</i></small>
            </div>
            <div>
              <span>Worst Trade</span>
              <strong className={pnlClass(summaryMetrics.worstPosition?.pnlSol)}>
                {summaryMetrics.worstPosition ? pct(animWorstPnlPct, true) : "—"}
              </strong>
              <small>{summaryMetrics.worstPosition?.name || "No trades"} · <i className={pnlClass(summaryMetrics.worstPosition?.pnlSol)}>{summaryMetrics.worstPosition ? displaySol(animWorstPnlSol, hidePnl, true) : "—"}</i></small>
            </div>
            <div>
              <span>Recorded Network Costs</span>
              <strong className="text-cyan">{displaySol(animNetworkCost, hidePnl)}</strong>
              <small>{displayFiat(animNetworkCost, solPrice, fiatCurrency, hidePnl)} · {summaryMetrics.recordedNetworkCostCount}/{summaryMetrics.count} trades tracked</small>
            </div>
          </div>

          <div className="history-realized-card" id="realized-summary">
            {(() => {
              const densityClass = scopedExits.length <= 10
                ? "density-sparse"
                : scopedExits.length <= 16
                  ? "density-medium"
                  : "density-dense";
              const scaleMax = Math.max(scopedExitStats.maxAbsPct, 35);
              const logDenom = Math.log1p(scaleMax / 8);
              return (
                <>
                  <div className="realized-compact-head">
                    <div className="realized-value">
                      <strong className={pnlClass(summaryMetrics.totalRealizedSol)}>
                        {currency === "sol" ? displaySol(animTotalRealized, hidePnl, true) : displayFiat(animTotalRealized, solPrice, currency, hidePnl, true)}
                      </strong>
                      {summaryMetrics.totalRealizedSol !== 0 ? (
                        <Badge tone={summaryMetrics.totalRealizedSol > 0 ? "profit" : "loss"}>
                          {summaryMetrics.totalRealizedSol > 0 ? "+ PROFIT" : "LOSS"}
                        </Badge>
                      ) : null}
                      <div ref={currencyToggleRef} className="realized-currency-toggle has-sliding-pill" role="group" aria-label="Realized PnL currency">
                        <span ref={currencyIndicatorRef} className="sliding-pill-indicator" aria-hidden="true" />
                        <button
                          type="button"
                          className={currency === "sol" ? "active" : ""}
                          onClick={() => setCurrency("sol")}
                        >
                          SOL
                        </button>
                        <button
                          type="button"
                          className={currency === "usd" ? "active" : ""}
                          onClick={() => setCurrency("usd")}
                        >
                          USD
                        </button>
                        <button
                          type="button"
                          className={currency === "idr" ? "active" : ""}
                          onClick={() => setCurrency("idr")}
                        >
                          IDR
                        </button>
                      </div>
                    </div>
                    <div className="recent-exits-meta">
                      {scopedExits.length > 0 ? (
                        <span className="recent-exits-tally" title={`${scopedExits.length} closed trades`}>
                          <b className="text-positive">{scopedExitStats.wins}W</b>
                          <i>·</i>
                          <b className="text-negative">{scopedExitStats.losses}L</b>
                          {scopedExitStats.even > 0 ? (
                            <>
                              <i>·</i>
                              <b className="recent-exits-even">{scopedExitStats.even}E</b>
                            </>
                          ) : null}
                        </span>
                      ) : null}
                      {miniBarsScrollState.scrollable ? (
                        <div className="mini-bars-nav" role="group" aria-label="Scroll exits timeline">
                          <button
                            type="button"
                            className="mini-bars-nav-btn"
                            aria-label="Scroll older exits"
                            title="Older exits"
                            disabled={!miniBarsScrollState.canLeft}
                            onClick={() => scrollMiniBarsBy(-1)}
                          >
                            <ChevronLeft size={12} />
                          </button>
                          <button
                            type="button"
                            className="mini-bars-nav-btn"
                            aria-label="Scroll newer exits"
                            title="Newer exits"
                            disabled={!miniBarsScrollState.canRight}
                            onClick={() => scrollMiniBarsBy(1)}
                          >
                            <ChevronRight size={12} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div
                    className={`history-mini-bars-wrap${miniBarsScrollState.canLeft ? " can-scroll-left" : ""}${miniBarsScrollState.canRight ? " can-scroll-right" : ""}`}
                  >
                    <div
                      ref={miniBarsViewportRef}
                      className={`history-mini-bars ${densityClass}${miniBarsScrollState.scrollable ? " is-scrollable" : ""}`}
                      data-count={scopedExits.length}
                      onScroll={() => {
                        dismissMiniBarTooltip();
                        syncMiniBarsScrollState();
                      }}
                      onPointerDown={handleMiniBarsPointerDown}
                      onPointerMove={handleMiniBarsPointerMove}
                      onPointerUp={handleMiniBarsPointerEnd}
                      onPointerCancel={handleMiniBarsPointerEnd}
                    >
                      {!scopedExits.length ? (
                        <div className="mini-bars-empty">No closed trades in this period</div>
                      ) : (
                        <div className="history-mini-bars-track">
                          {scopedExits.map((position, index) => {
                            const rawPnl = pnlSolOrZero(position.pnlSol);
                            const absPct = Math.abs(position.pnlPct || 0);
                            const normalized = logDenom > 0 ? Math.log1p(absPct / 8) / logDenom : 0;
                            const heightPct = absPct === 0 ? 0 : Math.max(12, Math.min(100, normalized * 100));
                            const pnlValueText = currency === "sol"
                              ? pnlSolLabel(position.pnlSol, hidePnl)
                              : displayFiat(position.pnlSol, solPrice, currency, hidePnl, true);
                            const pnlPctText = pnlPctLabel(position.pnlPct);
                            const tokenName = position.name || "Token";
                            const distFromNewest = scopedExits.length - 1 - index;
                            const delayStyle = distFromNewest < 18
                              ? { animationDelay: `${Math.max(0, 17 - distFromNewest) * 14}ms` }
                              : undefined;
                            return (
                              <div
                                key={position.id}
                                className="mini-bar-col"
                                role="button"
                                tabIndex={0}
                                aria-label={`${tokenName} ${pnlValueText} (${pnlPctText})`}
                                onMouseEnter={(e) => {
                                  if (miniBarsDragRef.current.dragged || miniBarsRailDragRef.current.active) return;
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setMiniBarTooltip({
                                    position,
                                    index,
                                    left: rect.left,
                                    top: rect.top,
                                    bottom: rect.bottom,
                                    width: rect.width,
                                  });
                                }}
                                onMouseLeave={() => {
                                  if (hoveredMiniBarRef.current?.position.id === position.id) {
                                    setMiniBarTooltip(null);
                                  }
                                }}
                                onFocus={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setMiniBarTooltip({
                                    position,
                                    index,
                                    left: rect.left,
                                    top: rect.top,
                                    bottom: rect.bottom,
                                    width: rect.width,
                                  });
                                }}
                                onBlur={() => {
                                  if (hoveredMiniBarRef.current?.position.id === position.id) {
                                    setMiniBarTooltip(null);
                                  }
                                }}
                                onClick={() => {
                                  if (miniBarsSuppressClickRef.current) return;
                                  dismissMiniBarTooltip();
                                  openTradeInspect(position);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    dismissMiniBarTooltip();
                                    openTradeInspect(position);
                                  }
                                }}
                              >
                                <div className="mini-bar-top">
                                  {rawPnl > 0 && (
                                    <i className="positive" style={{ height: `${heightPct}%`, ...delayStyle }} />
                                  )}
                                </div>
                                <div className="mini-bar-bottom">
                                  {rawPnl < 0 && (
                                    <i className="negative" style={{ height: `${heightPct}%`, ...delayStyle }} />
                                  )}
                                  {rawPnl === 0 && (
                                    <i className="neutral" style={delayStyle} />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                  {miniBarsScrollState.scrollable ? (
                    <div
                      ref={miniBarsRailRef}
                      className="mini-bars-progress-rail"
                      role="slider"
                      aria-label="Scroll exits timeline"
                      aria-orientation="horizontal"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      onPointerDown={handleMiniBarsRailPointerDown}
                      onPointerMove={handleMiniBarsRailPointerMove}
                      onPointerUp={handleMiniBarsRailPointerEnd}
                      onPointerCancel={handleMiniBarsRailPointerEnd}
                    >
                      <span className="mini-bars-progress-track">
                        <span ref={miniBarsThumbRef} className="mini-bars-progress-thumb" />
                      </span>
                    </div>
                  ) : null}
                </>
              );
            })()}
          </div>
        </Panel>
      </div>

      {hoveredMiniBar ? createPortal(
        (() => {
          const { position, index, left, top, bottom, width } = hoveredMiniBar;
          const rawPnl = pnlSolOrZero(position.pnlSol);
          const isWin = rawPnl >= 0;
          const pnlValueText = currency === "sol"
            ? pnlSolLabel(position.pnlSol, hidePnl)
            : displayFiat(position.pnlSol, solPrice, currency, hidePnl, true);
          const pnlPctText = pnlPctLabel(position.pnlPct);
          const tokenName = position.name || "Token";
          const dateLabel = closedLabel(position.closedAt);
          const timeLabel = clock(position.closedAt, false);
          const anchorCenterX = left + width / 2;
          const viewportW = typeof window !== "undefined" ? window.innerWidth : 1280;
          const halfTipW = 96;
          const minCenterX = 12 + halfTipW;
          const maxCenterX = Math.max(minCenterX, viewportW - 12 - halfTipW);
          const clampedCenterX = Math.max(minCenterX, Math.min(maxCenterX, anchorCenterX));
          const arrowOffsetPx = Math.round(anchorCenterX - clampedCenterX);
          const placeBelow = top < 92;
          return (
            <div
              className={`mini-bar-tooltip mini-bar-tooltip-portal ${isWin ? "win" : "loss"}${placeBelow ? " is-below" : ""}`}
              style={{
                left: clampedCenterX,
                top: placeBelow ? bottom + 10 : top - 10,
                ["--tip-arrow-left" as string]: `clamp(14px, calc(50% + ${arrowOffsetPx}px), calc(100% - 14px))`,
              }}
              role="tooltip"
            >
              <div className="tooltip-title">{tokenName}</div>
              <div className={`tooltip-pnl ${isWin ? "text-positive" : "text-negative"}`}>
                {pnlValueText} <span>({pnlPctText})</span>
              </div>
              <div className="tooltip-meta">
                #{index + 1}/{scopedExits.length} · {dateLabel} {timeLabel}
              </div>
            </div>
          );
        })(),
        document.body,
      ) : null}

      {activePosition && activeMenuPosition ? createPortal(
        <div
          ref={activeMenuRef}
          className="history-dropdown-menu history-dropdown-menu-portal"
          style={{ top: activeMenuPosition.top, left: activeMenuPosition.left }}
          onClick={(event) => event.stopPropagation()}
        >
          <button onClick={() => openTradeInspect(activePosition)}>Inspect</button>
          <div className="token-pnl-capture">
            <div className="token-pnl-capture-head">
              <span>Capture Token PnL</span>
              <div className="token-pnl-currency-switch" role="group" aria-label="Token capture currency">
                {(["usd", "idr"] as const).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    className={tokenCaptureCurrency === curr ? "active" : ""}
                    onClick={(e) => {
                      e.stopPropagation();
                      setTokenCaptureCurrency(curr);
                    }}
                  >
                    {curr.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div>
              {([
                ["usd_pct", tokenCaptureCurrency === "idr" ? "IDR + %" : "USD + %"],
                ["sol_pct", "SOL + %"],
                ["usd_sol", tokenCaptureCurrency === "idr" ? "IDR + SOL" : "USD + SOL"],
                ["all", "ALL"],
                ["usd", tokenCaptureCurrency === "idr" ? "IDR" : "USD"],
                ["sol", "SOL"],
                ["pct", "%"],
              ] as const).map(([format, label]) => (
                <button key={format} onClick={() => void downloadTokenPnlPng(activePosition, format, tokenCaptureCurrency)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {inspectTrade ? createPortal(
        <TradeInspectModal
          position={inspectTrade}
          initialTab={inspectTab}
          note={inspectNote}
          noteState={inspectNoteState}
          onClose={() => setInspectTrade(null)}
          onNoteChange={(value) => { setInspectNote(value); setInspectNoteState("idle"); }}
          onSaveNote={() => void saveInspectNote()}
          onDownloadPnl={(pos, fmt) => void downloadTokenPnlPng(pos, fmt)}
        />,
        document.body,
      ) : null}

      {showRecentActivityModal ? createPortal(
        <RecentActivityModal
          positions={scopedSummaryClosed}
          onClose={() => setShowRecentActivityModal(false)}
          onInspect={(pos) => openTradeInspect(pos)}
        />,
        document.body,
      ) : null}

      {showTopPerformersModal ? createPortal(
        <TopPerformersModal
          positions={scopedSummaryClosed}
          onClose={() => setShowTopPerformersModal(false)}
          onInspect={(pos) => openTradeInspect(pos)}
        />,
        document.body,
      ) : null}

      {showAllHistoryModal ? createPortal(
        <AllTradeHistoryModal
          positions={closed}
          scopedPositions={scopedSummaryClosed}
          scopeLabel={summaryScopeLabel}
          scopeActive={summaryScope !== "all"}
          onClose={() => setShowAllHistoryModal(false)}
          onInspect={(pos) => openTradeInspect(pos)}
        />,
        document.body,
      ) : null}

      <div className="history-dashboard-bottom">
        <Panel
          className="recent-activity-panel"
          title="RECENT ACTIVITY"
          icon={<CircleDashed size={17} />}
          action={
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {summaryScope !== "all" ? (
                <Badge tone="cyan">{summaryScopeLabel}</Badge>
              ) : null}
              <button className="history-view-all" onClick={() => setShowRecentActivityModal(true)}>
                View all <ChevronRight size={12} />
              </button>
            </div>
          }
        >
          <div className="recent-activity-list">
            <article>
              <span><RefreshCw /></span>
              <div>
                <b>{summaryScope === "all" ? "History Sync Completed" : `Filter Active: ${summaryScopeLabel}`}</b>
                <p>{scopedSummaryClosed.length} closed trade records in selected scope</p>
              </div>
              <time>{clock(new Date().toISOString())} WIB</time>
              <em>{summaryScope === "all" ? "SYNC" : "FILTER"}</em>
            </article>
            {scopedSummaryClosed.slice(0, 4).map((position) => (
              <article key={position.id}>
                <span><Clock3 /></span>
                <div>
                  <b>Position Closed: {position.name}</b>
                  <p>Exit: {positionExitLabel(position)} · PnL: <strong className={pnlClass(position.pnlSol)}>{pnlSolLabel(position.pnlSol, hidePnl)} ({pnlPctLabel(position.pnlPct)})</strong></p>
                </div>
                <time>{closedLabel(position.closedAt)} {clock(position.closedAt)} WIB</time>
                <em>CLOSED</em>
              </article>
            ))}
            {!scopedSummaryClosed.length ? (
              <EmptyState loading={loading} title="No exits in this period" />
            ) : null}
          </div>
        </Panel>

        <Panel
          className="top-pairs-panel"
          title={pairRankingMode === "best" ? "TOP PERFORMING PAIRS" : "WORST PERFORMING PAIRS"}
          icon={pairRankingMode === "best" ? <ArrowUpRight size={17} /> : <ArrowDownRight size={17} />}
          action={
            <div className="top-pairs-header-actions">
              <div className="top-pairs-mode-tabs" role="tablist" aria-label="Urutan performa pair">
                <button type="button" role="tab" aria-selected={pairRankingMode === "best"} className={pairRankingMode === "best" ? "active" : ""} onClick={() => setPairRankingMode("best")}>Best</button>
                <button type="button" role="tab" aria-selected={pairRankingMode === "worst"} className={pairRankingMode === "worst" ? "active" : ""} onClick={() => setPairRankingMode("worst")}>Worst</button>
              </div>
              <Badge className="top-pairs-scope-badge" tone={summaryScope === "all" ? "neutral" : "cyan"}>{summaryScope === "all" ? "All" : summaryScopeLabel}</Badge>
            </div>
          }
        >
          {pairRankingMode === "best" && rankedPairs.length > 0 && !hasPositivePairs ? (
            <div className="top-pairs-all-neg-note">Belum ada profit — menampilkan rugi terkecil.</div>
          ) : null}
          <div className="top-pairs-list">
            <div className="top-pairs-head"><span>#</span><span>Pair</span><span>Realized PnL</span><span>PnL %</span></div>
            {rankedPairs.map((position, index) => {
              const isNeg = pnlSolOrZero(position.pnlSol) < 0;
              const barWidth = computePairBarWidthPct(pnlPctOrZero(position.pnlPct), isNeg, maxAbsPairPct);
              return (
                <article
                  key={`${position.id}-${pairRankingMode}-${summaryScope}-${summaryCustomDate}`}
                  role="button"
                  tabIndex={0}
                  className="top-pairs-row"
                  style={{ "--row-i": index } as CSSProperties}
                  title="Klik untuk buka Trade Inspect"
                  onClick={() => openTradeInspect(position)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openTradeInspect(position);
                    }
                  }}
                >
                  <span className={`top-pairs-rank rank-${index + 1} ${!isNeg && pnlSolOrZero(position.pnlSol) > 0 ? "is-win" : isNeg ? "is-loss" : ""}`}>{index + 1}</span>
                  <span className="token-cell">
                    <TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} />
                    <b>{position.name}</b>
                  </span>
                  <strong className={`top-pairs-sol ${pnlClass(position.pnlSol)}`}>{pnlSolLabel(position.pnlSol, hidePnl)}</strong>
                  <span className={`pair-pct ${pnlClass(position.pnlSol)}`}>
                    {pnlPctLabel(position.pnlPct)}
                    <i><b className={isNeg ? "is-negative" : "is-positive"} style={{ width: `${barWidth}%` }} /></i>
                  </span>
                </article>
              );
            })}
            {!rankedPairs.length ? <EmptyState loading={loading} title="No performers in this period" /> : null}
          </div>
          <button type="button" className="top-pairs-view-btn" onClick={() => setShowTopPerformersModal(true)}>
            View full performance <ChevronRight size={13} />
          </button>
        </Panel>

        <Panel
          className="realized-chart-panel"
          title="REALIZED PNL"
          icon={<TrendingUp size={17} />}
          action={summaryScope !== "all" ? <Badge tone="cyan">{summaryScopeLabel}</Badge> : null}
        >
          <div className="realized-chart-toolbar">
            <div className="chart-range-tabs">
              {(["15m", "30m", "1h", "4h", "12h", "24h", "3d", "7d", "30d", "all"] as ChartRange[]).map((item) => (
                <button
                  key={item}
                  className={range === item ? "active" : ""}
                  onClick={() => setRange(item)}
                >
                  {RANGE_LABELS[item]}
                </button>
              ))}
            </div>
          </div>

          <div
            ref={realizedChartRef}
            className="realized-history-chart"
            key={`${range}-${summaryScope}-${summaryCustomDate}`}
            onPointerDownCapture={() => setChartTooltipDismissed(false)}
            onPointerMoveCapture={event => {
              if (event.pointerType === "mouse") setChartTooltipDismissed(false);
            }}
            onPointerLeave={event => {
              if (event.pointerType === "mouse") setChartTooltipDismissed(true);
            }}
            onPointerCancel={() => setChartTooltipDismissed(true)}
            onFocusCapture={() => setChartTooltipDismissed(false)}
            onBlurCapture={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setChartTooltipDismissed(true);
            }}
            onKeyDownCapture={event => {
              if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) setChartTooltipDismissed(false);
            }}
          >
            {(() => {
              const isHistoryPositive = chartPnl >= 0;
              const historyChartStroke = isHistoryPositive ? "#00E676" : "#FF3B30";
              return chartData.length > 1 ? (
                <Suspense fallback={null}>
                  <HistoryChart data={chartData} min={chartMin} max={chartMax} padding={chartPad} stroke={historyChartStroke} tooltip={<RealizedChartTooltip hidePnl={hidePnl} anchorRef={realizedChartRef} />} hideYAxisTicks={hidePnl} tooltipDismissed={chartTooltipDismissed} chartKey={`${range}-${summaryScope}-${summaryCustomDate}`} />
                </Suspense>
              ) : (
                <EmptyState loading={loading} title={`No trades in ${RANGE_LABELS[range]} timeframe`} />
              );
            })()}
          </div>
          <div className="realized-chart-stats">
            <div>
              <span>Net Realized ({RANGE_LABELS[range]})</span>
              <strong className={pnlClass(chartPnl)}>
                {displaySol(animChartPnl, hidePnl, true)}
              </strong>
              <small className={pnlClass(chartPnl)}>
                {displayFiat(animChartPnl, solPrice, fiatCurrency, hidePnl, true)}
              </small>
            </div>
            <div>
              <span>Closed ({RANGE_LABELS[range]})</span>
              <strong className="text-positive">{Math.round(animChartCount)}</strong>
              <small>{summaryScopeLabel}</small>
            </div>
            <div>
              <span>Win Rate ({RANGE_LABELS[range]})</span>
              <strong className="text-positive">{Math.round(animChartWins)} ({pct(animChartWinRate)})</strong>
              <small>{Math.round(animChartWins)} / {Math.round(animChartCount)} exits</small>
            </div>
          </div>
        </Panel>
      </div>

    </>
  );
}

export function TradeInspectModal({
  position,
  initialTab = "overview",
  note,
  noteState,
  onClose,
  onNoteChange,
  onSaveNote,
  onDownloadPnl,
}: {
  position: PaperPosition;
  initialTab?: InspectTab;
  note: string;
  noteState: "idle" | "loading" | "saving" | "saved" | "error";
  onClose: () => void;
  onNoteChange: (value: string) => void;
  onSaveNote: () => void;
  onDownloadPnl?: (position: PaperPosition, format: TokenPnlFormat) => void;
}) {
  const { hidePnl: globalHidePnl } = useHidePnl();
  const [hidePnl, setHidePnl] = useState(globalHidePnl);
  useEffect(() => {
    setHidePnl(globalHidePnl);
  }, [globalHidePnl]);
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InspectTab>(initialTab);
  const { containerRef: inspectTabsRef, indicatorRef: inspectTabsIndicatorRef } = useSlidingIndicator(activeTab);
  const [copiedCa, setCopiedCa] = useState(false);
  const tabContentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setCopiedCa(false);
  }, [initialTab, position.id]);

  const handleCopyCa = async () => {
    if (!position.tokenAddress) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(position.tokenAddress);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = position.tokenAddress;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopiedCa(true);
      setTimeout(() => setCopiedCa(false), 2000);
    } catch (err) {
      console.error("Failed to copy CA", err);
    }
  };

  useLayoutEffect(() => {
    if (tabContentRef.current) {
      tabContentRef.current.scrollTop = 0;
      if (typeof tabContentRef.current.scrollTo === "function") {
        tabContentRef.current.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      }
    }
  }, [activeTab, position.id]);

  const positionStatus = text(position.status, "UNKNOWN").toUpperCase();
  const exitExecutionStatus = text(position.exitExecutionStatus, "").toUpperCase();
  const recordedExitTriggerReason = text(position.exitTriggerReason, "");
  const isOpen = positionStatus === "OPEN";
  const partialExit = position.partialExit;
  const isStuckOpen = isOpen && exitExecutionStatus.startsWith("STUCK");
  const positionStatusLabel = isStuckOpen ? "OPEN · STUCK" : positionStatus;
  const positionStatusDetail = exitExecutionStatus
    ? `Exit execution: ${readableExitReason(exitExecutionStatus)}${Number(position.unrealizableRetryCount || 0) > 0 ? ` · ${Number(position.unrealizableRetryCount).toLocaleString("en-US")} retries` : ""}`
    : `API status: ${positionStatus}`;
  const entryMcap = firstPositive(position.entryMcap);
  // `highWaterMcap` is a legacy overall-ATH alias and may include the
  // post-close runner window. Prefer the dedicated open-position high-water
  // so a later runner cannot be mistaken for an ATH reached before exit.
  const inTradeAthMcap = firstPositive(position.openHighWaterMcap, position.highWaterMcap, position.entryMcap);
  const athMcap = inTradeAthMcap > 0 ? inTradeAthMcap : getOverallAthMcap(position);
  const hasModeledExitField = firstPositive(position.modeledExitMcap, position.accountingExitMcap) > 0;
  const modeledExitMcap = hasModeledExitField
    ? firstPositive(position.modeledExitMcap, position.accountingExitMcap)
    : firstPositive(position.exitMcap, position.currentMcap);
  const exitMetricLabel = String(position.executionMode || "").toLowerCase() === "live"
    ? "ACTUAL LIVE FILL"
    : hasModeledExitField ? "MODELED EXEC EXIT" : "LEGACY MARKET EXIT";
  const currentMcap = firstPositive(position.currentMcap, position.exitMcap, position.entryMcap);
  const trailingPct = Math.max(0, Number(position.trailingPercent || 0));
  const trailingActivationPct = Math.max(0, Number(position.entryConfigTrailingActivationPct ?? 10));
  const trailingTriggerMcap = athMcap > 0 && trailingPct > 0 ? athMcap * (1 - trailingPct / 100) : 0;
  const policyTriggerMcap = firstPositive(position.boundaryExitMcap, trailingTriggerMcap);
  const athDrawdownPct = athMcap > 0 && modeledExitMcap > 0 ? (modeledExitMcap / athMcap - 1) * 100 : null;
  const distanceToTrailingPct = trailingTriggerMcap > 0 && currentMcap > 0 ? (currentMcap / trailingTriggerMcap - 1) * 100 : null;
  const stopLossPct = Number(position.slPct);
  const stopLossBufferPct = Number.isFinite(stopLossPct) && stopLossPct < 0
    ? Number(position.pnlPct || 0) - stopLossPct
    : null;
  const executionDriftPct = policyTriggerMcap > 0 && modeledExitMcap > 0 ? (modeledExitMcap / policyTriggerMcap - 1) * 100 : null;
  const executionDriftMcap = policyTriggerMcap > 0 && modeledExitMcap > 0 ? modeledExitMcap - policyTriggerMcap : null;
  const athGainPct = entryMcap > 0 && athMcap > 0 ? (athMcap / entryMcap - 1) * 100 : null;
  const triggerAtMs = new Date(position.exitTriggeredAt || "").getTime();
  const modeledFillAtMs = new Date(position.modeledFillAt || position.closedAt || "").getTime();
  const triggerDelayMs = Number.isFinite(triggerAtMs) && Number.isFinite(modeledFillAtMs)
    ? Math.max(0, modeledFillAtMs - triggerAtMs)
    : null;
  const postExitHighMcap = firstPositive(position.postCloseObservedAthMcap);
  const postExitLowMcap = firstPositive(position.postCloseObservedLowMcap);
  const isNewAthPostExit = postExitHighMcap > 0 && postExitHighMcap > (inTradeAthMcap > 0 ? inTradeAthMcap : entryMcap);
  const postExitLowPct = postExitLowMcap > 0 && modeledExitMcap > 0 ? (postExitLowMcap / modeledExitMcap - 1) * 100 : null;
  const totalPostExitHighPctVsEntry = entryMcap > 0 && postExitHighMcap > 0 ? (postExitHighMcap / entryMcap - 1) * 100 : null;
  const postExitObservationComplete = position.postCloseObservationComplete === true;
  const postCloseAthMcap = postExitHighMcap;
  const isPostCloseAthNew = isNewAthPostExit;
  const peakMcap = isPostCloseAthNew ? postCloseAthMcap : (inTradeAthMcap > 0 ? inTradeAthMcap : athMcap);
  const peakGainPct = entryMcap > 0 && peakMcap > 0 ? (peakMcap / entryMcap - 1) * 100 : null;
  const peakMcapFormatted = peakMcap > 0 ? mcap(peakMcap) : null;
  const peakGainFormatted = peakGainPct != null ? `${peakGainPct >= 0 ? "+" : ""}${peakGainPct.toFixed(0)}%` : null;

  const timeToPeakMs = isPostCloseAthNew
    ? (position.timeToPostCloseAthMs ?? (position.postCloseObservedAthAt && position.closedAt ? Math.max(0, new Date(position.postCloseObservedAthAt).getTime() - new Date(position.closedAt).getTime()) : null))
    : (position.timeToOpenAthMs ?? (position.openHighWaterAt && position.openedAt ? Math.max(0, new Date(position.openHighWaterAt).getTime() - new Date(position.openedAt).getTime()) : null));

  const timeToPeakLabel = isPostCloseAthNew
    ? (timeToPeakMs != null ? `${elapsedLabel(timeToPeakMs)} post-exit` : "Post-exit ATH")
    : (timeToPeakMs != null ? `${elapsedLabel(timeToPeakMs)} in-trade` : (inTradeAthMcap > 0 ? "During trade" : "—"));
  const missedTrigger = executionDriftPct != null && executionDriftPct < -0.25;
  const quality = policyTriggerMcap <= 0
    ? "No boundary data"
    : missedTrigger ? "Lewat trigger" : "Exit on trigger";
  const qualityTone = policyTriggerMcap <= 0 ? "neutral" : missedTrigger ? "negative" : "positive";
  const signedMcap = (value: number | null) => {
    if (value == null) return "—";
    return `${value > 0 ? "+" : value < 0 ? "-" : ""}${mcap(Math.abs(value))}`;
  };
  const jupiterUrl = position.tokenAddress ? `https://jup.ag/tokens/${encodeURIComponent(position.tokenAddress)}` : "";
  const dexscreenerUrl = position.tokenAddress ? `https://dexscreener.com/solana/${encodeURIComponent(position.tokenAddress)}` : "";
  const gmgnUrl = position.tokenAddress ? `https://gmgn.ai/sol/token/${encodeURIComponent(position.tokenAddress)}` : "";

  const isLossTrade = outcome(position) === "loss" || Number(position.pnlSol || 0) < 0 || Number(position.pnlPct || 0) < 0;

  const postExitTrailingPnlPct = entryMcap > 0 && postExitHighMcap > 0
    ? (((postExitHighMcap * (1 - (trailingPct > 0 ? trailingPct : 7) / 100)) / entryMcap) - 1) * 100
    : null;
  const maePct = position.maxAdverseExcursionPct == null
    ? null
    : Number(position.maxAdverseExcursionPct);
  const maeMcap = firstPositive(position.openLowWaterMcap);
  const recoveryPeakPct = position.maeRecoveryPeakPnlPct == null
    ? null
    : Number(position.maeRecoveryPeakPnlPct);
  const boundaryPnlPct = position.boundaryExitPnlPercent == null
    ? null
    : Number(position.boundaryExitPnlPercent);
  const observedExitPnlPct = position.observedExitPnlPercent == null
    ? null
    : Number(position.observedExitPnlPercent);
  const realisticPnlPct = position.realisticPnlPercent == null
    ? null
    : Number(position.realisticPnlPercent);
  const realisticPnlSol = position.realisticPnlSol == null
    ? null
    : Number(position.realisticPnlSol);
  const exitQuoteGapPct = position.exitQuoteGapPercent == null
    ? null
    : Number(position.exitQuoteGapPercent);
  const executableGapPnlPoints = position.exitExecutableGapPnlPoints == null
    ? null
    : Number(position.exitExecutableGapPnlPoints);
  const maeStatus = diagnosticLabel(position.maeState);
  const exitDiagnostic = diagnosticLabel(position.exitDiagnosticClass);
  const thresholdRows = [
    { threshold: -10, touchedAt: position.sl10FirstTouchedAt, reclaimedAt: position.sl10ReclaimedAt },
    { threshold: -12, touchedAt: position.sl12FirstTouchedAt, reclaimedAt: position.sl12ReclaimedAt },
    { threshold: -15, touchedAt: position.sl15FirstTouchedAt, reclaimedAt: position.sl15ReclaimedAt },
    { threshold: -18, touchedAt: position.sl18FirstTouchedAt, reclaimedAt: position.sl18ReclaimedAt },
    { threshold: -20, touchedAt: position.sl20FirstTouchedAt, reclaimedAt: position.sl20ReclaimedAt },
  ];

  const metricHelp: Record<string, { title: string; desc: string; humanSummary: string }> = {
    "ATH DRAWDOWN": {
      title: "Penurunan dari Puncak (ATH)",
      desc: isOpen
        ? "Persentase pergerakan harga saat ini dibanding puncak selama posisi masih terbuka."
        : "Persentase penurunan harga dari puncaknya (ATH) sampai posisi resmi di-close.",
      humanSummary: athDrawdownPct != null
        ? isOpen
          ? `Posisi saat ini ${Math.abs(athDrawdownPct).toFixed(1)}% di bawah puncak yang sudah tercatat.`
          : `Kamu kehilangan ${Math.abs(athDrawdownPct).toFixed(1)}% potensi profit dari puncak sebelum eksekusi jual berhasil.`
        : "Posisi ini tidak memiliki catatan puncak ATH.",
    },
    "TRAILING TRIGGER": {
      title: "Target Harga Trigger Bot",
      desc: "Level Market Cap di mana sistem Trailing Stop bot memicu eksekusi jual.",
      humanSummary: athGainPct != null && athGainPct < trailingActivationPct
        ? isOpen
          ? `Trailing belum armed karena puncak gain (+${athGainPct.toFixed(1)}%) belum menyentuh syarat aktivasi.`
          : `Trailing Stop ${trailingPct.toFixed(1)}% belum aktif karena puncak gain (+${athGainPct.toFixed(1)}%) belum menyentuh syarat armed (${pct(trailingActivationPct)}). Posisi ditutup via ${positionExitLabel(position)}.`
        : trailingPct > 0
        ? `Trailing Stop ${trailingPct.toFixed(1)}% sudah aktif setelah gain menyentuh ${pct(trailingActivationPct)}. Bot siap jual otomatis begitu token turun ${trailingPct.toFixed(1)}% dari puncaknya (${mcap(trailingTriggerMcap)}).`
        : "Trailing stop tidak diaktifkan untuk posisi ini.",
    },
    "EXECUTION DRIFT": {
      title: "Drift Trigger ke Fill",
      desc: "Selisih trigger/reference boundary terhadap modeled executable fill. Dapat mencakup quote movement, liquidity impact, latency, dan route divergence; bukan otomatis slippage.",
      humanSummary: executionDriftPct != null
        ? `Modeled fill berbeda ${executionDriftPct.toFixed(1)}% (${signedMcap(executionDriftMcap)}) dari policy trigger.`
        : "Execution drift belum dapat dihitung.",
    },
    "TRIGGER DELAY": {
      title: "Waktu Tunda Eksekusi",
      desc: "Lama waktu dari trigger terdeteksi sampai modeled executable fill tercatat.",
      humanSummary: triggerDelayMs != null
        ? `Trigger sampai modeled fill memerlukan ${elapsedLabel(triggerDelayMs)}.`
        : "Waktu tunda eksekusi tidak tercatat.",
    },
    [exitMetricLabel]: {
      title: exitMetricLabel === "ACTUAL LIVE FILL"
        ? "Actual Live Fill"
        : exitMetricLabel === "MODELED EXEC EXIT" ? "Modeled Executable Exit" : "Legacy Market Exit",
      desc: exitMetricLabel === "ACTUAL LIVE FILL"
        ? "Fill transaksi live yang sudah terkonfirmasi."
        : exitMetricLabel === "MODELED EXEC EXIT"
          ? "Paper fill dari executable no-broadcast quote. Bukan transaksi on-chain dan bukan observed market quote."
          : "Response API lama: primary exit masih reference market. Realized PnL memakai execution accounting terpisah; jangan infer PnL dari angka ini.",
      humanSummary: `${exitMetricLabel}: ${modeledExitMcap ? mcap(modeledExitMcap) : "—"}.`,
    },
    "ATH MCAP": {
      title: "Puncak Market Cap (ATH)",
      desc: "Market Cap tertinggi yang sempat dicapai token selama posisi terbuka.",
      humanSummary: athGainPct != null
        ? `Token ini sempat terbang sampai +${athGainPct.toFixed(1)}% dari harga kamu pertama kali masuk (entry)!`
        : "Perbandingan ATH terhadap entry tidak tersedia.",
    },
    "EXIT TRIGGER REASON": {
      title: "Alasan Trigger Exit",
      desc: "Alasan yang direkam API saat exit dipicu. Trade lama dapat tidak memiliki field ini; final exit reason tidak dipakai sebagai tebakan.",
      humanSummary: recordedExitTriggerReason
        ? `API merekam trigger ${exitReasonLabel(recordedExitTriggerReason)}.`
        : "API tidak merekam trigger reason terpisah untuk trade ini; tidak ada inferensi dari final exit reason.",
    },
    "FINAL EXIT REASON": {
      title: "Alasan Final Exit",
      desc: "Alasan akhir yang tersimpan setelah trade resmi berstatus CLOSED.",
      humanSummary: `Final exit reason: ${exitReasonLabel(position.exitReason)}. Hasil eksekusi akhir: ${positionExitLabel(position)}.`,
    },
    "CLOSED DURATION": {
      title: "Durasi Trade yang Sudah Ditutup",
      desc: "Waktu tetap dari posisi dibuka sampai ditutup. Ini bukan active hold time.",
      humanSummary: `Trade berstatus CLOSED setelah ${closedDurationLabel(position)}; durasi tidak terus bertambah.`,
    },
    "POST-EXIT HIGH": {
      title: "Puncak Pasca-Exit (Runner)",
      desc: "Harga/MCap tertinggi yang dicapai token dalam 3 jam SETELAH di-exit.",
      humanSummary: isNewAthPostExit && isLossTrade && totalPostExitHighPctVsEntry != null
        ? `Sayang banget! Position di-cutloss/SL di ${modeledExitMcap ? mcap(modeledExitMcap) : "—"}, padahal token kemudian terbang ke ${mcap(postExitHighMcap)} (+${totalPostExitHighPctVsEntry.toFixed(1)}% di ATH).`
        : isNewAthPostExit && totalPostExitHighPctVsEntry != null && totalPostExitHighPctVsEntry > 0
        ? `Token lanjut terbang bikin ATH baru (${mcap(postExitHighMcap)}) pasca-exit. Jika memakai trailing ${trailingPct.toFixed(1)}% dari puncak itu, estimasi PnL menjadi +${postExitTrailingPnlPct != null ? postExitTrailingPnlPct.toFixed(1) : totalPostExitHighPctVsEntry.toFixed(1)}% (puncak ATH +${totalPostExitHighPctVsEntry.toFixed(1)}%).`
        : !postExitObservationComplete
        ? `Observasi 3 jam masih berjalan. Untuk sementara token belum membuat ATH baru di atas puncak saat posisi terbuka (${inTradeAthMcap > 0 ? mcap(inTradeAthMcap) : "—"}), jadi kualitas exit belum bisa disimpulkan.`
        : isLossTrade
        ? `Observasi 3 jam selesai dan token tidak membuat ATH baru di atas puncak saat posisi terbuka (${inTradeAthMcap > 0 ? mcap(inTradeAthMcap) : "—"}) setelah posisi ditutup.`
        : `Exit kamu udah pas banget! Token tidak pernah bikin ATH baru lagi melebihi puncaknya (${inTradeAthMcap > 0 ? mcap(inTradeAthMcap) : "—"}) setelah kamu keluar.`,
    },
    "POST-EXIT LOW": {
      title: "Titik Terendah Pasca-Exit",
      desc: "Harga/MCap terendah yang dicapai token dalam 3 jam SETELAH di-exit.",
      humanSummary: postExitLowPct != null && postExitLowPct < -2
        ? `Untung kamu udah exit! Token ini langsung anjlok ${Math.abs(postExitLowPct).toFixed(1)}% setelah kamu jual!`
        : `Harga token cenderung stabil setelah kamu keluar dari posisi ini.`,
    },
    "DISTANCE TO TRIGGER": {
      title: "Jarak ke Trailing Trigger",
      desc: "Jarak harga/MCap saat ini terhadap level trailing yang akan memicu exit.",
      humanSummary: distanceToTrailingPct == null
        ? "Trailing trigger belum tersedia untuk posisi ini."
        : distanceToTrailingPct > 0
          ? `Harga masih ${distanceToTrailingPct.toFixed(1)}% di atas level trailing trigger.`
          : `Harga sudah melewati trigger sebesar ${Math.abs(distanceToTrailingPct).toFixed(1)}%; bot sedang memproses aturan exit.`,
    },
    "HOLD TIME": {
      title: "Durasi Posisi Berjalan",
      desc: "Waktu sejak posisi dibuka sampai pembaruan dashboard terakhir.",
      humanSummary: `Posisi ${position.name} masih terbuka sejak ${closedLabel(position.openedAt)} ${clock(position.openedAt)}.`,
    },
    "CURRENT MCAP": {
      title: "Market Cap Saat Ini",
      desc: "Market cap terbaru yang diterima monitor posisi.",
      humanSummary: `Nilai terkini yang dipantau adalah ${currentMcap ? mcap(currentMcap) : "belum tersedia"}.`,
    },
    "POSITION STATUS": {
      title: "Status Posisi",
      desc: "Status runtime trade pada database paper/live.",
      humanSummary: isStuckOpen
        ? `API melaporkan posisi OPEN dengan exit execution ${readableExitReason(exitExecutionStatus)}.`
        : `API melaporkan status ${positionStatus}${exitExecutionStatus ? ` dengan exit execution ${readableExitReason(exitExecutionStatus)}` : ""}.`,
    },
    "UNREALIZED PNL": {
      title: "PnL Belum Direalisasikan",
      desc: "Keuntungan atau kerugian berjalan yang belum dikunci lewat exit.",
      humanSummary: `PnL berjalan saat ini ${pnlSolLabel(position.pnlSol, hidePnl)} (${pnlPctLabel(position.pnlPct)}).`,
    },
    "SL BUFFER": {
      title: "Jarak ke Stop Loss",
      desc: "Selisih PnL saat ini terhadap batas stop loss posisi.",
      humanSummary: stopLossBufferPct == null
        ? "Posisi ini belum memiliki stop loss yang valid."
        : `Masih ada buffer ${stopLossBufferPct.toFixed(1)}% sebelum menyentuh stop loss ${pct(stopLossPct)}.`,
    },
  };

  const maeMetricHelp: Record<string, { title: string; desc: string; humanSummary: string }> = {
    "MAE TERDALAM": {
      title: "Maximum Adverse Excursion",
      desc: "Titik PnL terendah yang benar-benar terlihat monitor selama posisi masih OPEN. Data setelah posisi ditutup tidak mengubah MAE.",
      humanSummary: maePct == null
        ? "Trade lama ini belum memiliki telemetry MAE yang lengkap."
        : `Monitor melihat titik terendah ${pct(maePct, true)} pada ${exactDateTime(position.openLowWaterAt)}.`,
    },
    "RECOVERY PEAK": {
      title: "Puncak Recovery Setelah MAE",
      desc: "PnL tertinggi yang terlihat setelah MAE terakhir tercatat, selama posisi masih terbuka.",
      humanSummary: recoveryPeakPct == null
        ? "Recovery peak belum tersedia untuk trade ini."
        : `Setelah titik terendah, posisi sempat kembali sampai ${pct(recoveryPeakPct, true)}.`,
    },
    "MAE STATUS": {
      title: "Klasifikasi Alur MAE",
      desc: "Membedakan recovery sebelum exit, rebound setelah stop loss, gap quote, dan trade yang tidak recovery.",
      humanSummary: position.maeState === "STOPPED_THEN_REBOUNDED"
        ? "Token naik lagi setelah posisi sudah ditutup; ini bukan recovery yang bisa dinikmati trade tersebut."
        : position.maeState === "GAP_EXIT"
          ? "MAE terjadi bersamaan dengan selisih besar antara boundary dan quote exit; perlakukan sebagai risiko gap/quote."
          : position.maeState === "RECOVERED_BEFORE_EXIT"
            ? "Posisi kembali ke entry atau profit sebelum trade ditutup."
            : "Status ini dibentuk dari urutan telemetry yang tersedia.",
    },
    "PRIMARY PNL": {
      title: "PnL Utama Dashboard",
      desc: "Angka resmi yang tetap dipakai kartu dan ringkasan dashboard. Penambahan diagnostics tidak mengubah hasil historis ini.",
      humanSummary: `PnL utama trade adalah ${pnlSolLabel(position.pnlSol, hidePnl)} (${pnlPctLabel(position.pnlPct)}).`,
    },
    "BOUNDARY IDEAL": {
      title: "PnL Boundary Ideal",
      desc: "PnL pada batas kebijakan SL, trailing, atau profit protect sebelum memperhitungkan gap polling.",
      humanSummary: boundaryPnlPct == null
        ? "Exit ini tidak mempunyai boundary kebijakan tetap."
        : `Aturan strategi menginginkan exit di sekitar ${pct(boundaryPnlPct, true)}.`,
    },
    "OBSERVED QUOTE": {
      title: "PnL dari Quote yang Terlihat",
      desc: "PnL berdasarkan quote yang benar-benar diterima monitor pada siklus exit. Ini bukan jaminan harga fill live.",
      humanSummary: observedExitPnlPct == null
        ? "Quote exit historis tidak tersedia."
        : `Monitor melihat quote setara ${pct(observedExitPnlPct, true)} saat exit diproses.`,
    },
    "EXECUTABLE RESULT": {
      title: "PnL dari Quote Eksekusi",
      desc: "Hasil berdasarkan output quote jual Jupiter yang benar-benar dapat dieksekusi. Untuk paper trade ini menjadi sumber PnL utama saat tersedia.",
      humanSummary: realisticPnlPct == null
        ? "Quote eksekusi belum tersedia."
        : `Quote jual executable menghasilkan ${realisticPnlSol == null ? "" : `${displaySol(realisticPnlSol, hidePnl, true)} · `}${pct(realisticPnlPct, true)} dan dipakai untuk mengecek gap/rute sebelum exit.`,
    },
    "QUOTE GAP": {
      title: "Selisih Quote terhadap Boundary",
      desc: "Selisih relatif antara quote yang dilihat monitor dan level boundary. Gap negatif besar menandakan polling terlambat, harga meloncat, atau quote bermasalah.",
      humanSummary: exitQuoteGapPct == null
        ? "Trade ini tidak memiliki pasangan boundary dan observed quote."
        : `Quote berada ${pct(exitQuoteGapPct, true)} terhadap boundary dan diklasifikasikan sebagai ${exitDiagnostic}.`,
    },
    "EXECUTABLE GAP": {
      title: "Selisih Quote Jual terhadap Boundary",
      desc: "Selisih PnL antara level aturan exit dan output quote jual Jupiter. Ini yang menentukan apakah hasil eksekusi normal, gap, atau katastrofik.",
      humanSummary: executableGapPnlPoints == null
        ? "Quote executable tidak tersedia untuk trade ini."
        : `Output jual berbeda ${executableGapPnlPoints > 0 ? "+" : ""}${executableGapPnlPoints.toFixed(2)} poin PnL dari boundary. Route: ${diagnosticLabel(position.exitRouteClass)}.`,
    },
    "EXIT ROUTE": {
      title: "Klasifikasi Rute Exit",
      desc: "NORMAL_ROUTE dapat dipakai, EXECUTABLE_GAP menyimpang dari boundary, dan CATASTROPHIC_ROUTE ditolak sebelum transaksi ditandatangani.",
      humanSummary: position.exitRouteReason
        ? `${diagnosticLabel(position.exitRouteClass)} · ${position.exitRouteReason}`
        : `Route diklasifikasikan sebagai ${diagnosticLabel(position.exitRouteClass)}.`,
    },
    "CONFIG SNAPSHOT": {
      title: "Konfigurasi Saat Entry",
      desc: "Nilai konfigurasi runtime yang dibekukan saat posisi dibuat. Nilai ini dipisahkan dari konfigurasi posisi sesudah override agar hasil eksperimen tetap bisa diaudit.",
      humanSummary: position.configSnapshotId
        ? `Snapshot ${position.configSnapshotId}: size ${displaySol(position.entryConfigPositionSizeSol ?? position.deployAmountSol, hidePnl)}, max ${position.entryConfigMaxOpenPositions ?? "—"}, SL ${pct(position.entryConfigSlPct)}, TP ${pct(position.entryConfigTpPct)}, trailing ${position.entryConfigTrailingEnabled ? `${pct(position.entryConfigTrailingPct)} setelah aktivasi ${pct(position.entryConfigTrailingActivationPct)}` : "OFF"}.${position.configChangedDuringTrade ? " Konfigurasi posisi tersimpan berbeda dari snapshot entry karena override." : ""}`
        : "Trade lama ini belum memiliki snapshot konfigurasi lengkap.",
    },
  };

  const maeMetrics = [
    ["MAE TERDALAM", <strong key="val" className={maePct != null && maePct < 0 ? "text-negative" : ""}>{maePct == null ? "—" : pct(maePct, true)}</strong>, <small key="sub">{maeMcap ? `${mcap(maeMcap)} · ${exactDateTime(position.openLowWaterAt)}` : "Lowest observed while open"}</small>],
    ["RECOVERY PEAK", <strong key="val" className={recoveryPeakPct != null && recoveryPeakPct >= 0 ? "text-positive" : ""}>{recoveryPeakPct == null ? "—" : pct(recoveryPeakPct, true)}</strong>, <small key="sub">{position.recoveredToEntryAt ? `Entry reclaimed ${exactDateTime(position.recoveredToEntryAt)}` : "Entry belum direclaim setelah MAE"}</small>],
    ["MAE STATUS", <strong key="val" className={`trade-inspect-quality ${position.maeState === "GAP_EXIT" || position.maeState === "NO_RECOVERY_BEFORE_EXIT" ? "negative" : position.maeState === "RECOVERED_BEFORE_EXIT" ? "positive" : "neutral"}`}>{maeStatus}</strong>, <small key="sub">{text(position.telemetryPnlSource, "legacy / unavailable")}</small>],
    ["PRIMARY PNL", <strong key="val" className={pnlClass(position.pnlSol)}>{pnlPctLabel(position.pnlPct)}</strong>, <small key="sub">{pnlSolLabel(position.pnlSol, hidePnl)} · {text(position.primaryPnlModel, "stored result")}</small>],
    ["BOUNDARY IDEAL", <strong key="val" className={boundaryPnlPct != null && boundaryPnlPct >= 0 ? "text-positive" : "text-negative"}>{boundaryPnlPct == null ? "—" : pct(boundaryPnlPct, true)}</strong>, <small key="sub">{position.boundaryExitMcap ? mcap(position.boundaryExitMcap) : "No policy boundary"}</small>],
    ["OBSERVED QUOTE", <strong key="val" className={observedExitPnlPct != null && observedExitPnlPct >= 0 ? "text-positive" : "text-negative"}>{observedExitPnlPct == null ? "—" : pct(observedExitPnlPct, true)}</strong>, <small key="sub">{position.observedExitMcap ? mcap(position.observedExitMcap) : "Quote unavailable"}</small>],
    ["EXECUTABLE RESULT", <strong key="val" className={realisticPnlPct != null && realisticPnlPct >= 0 ? "text-positive" : "text-negative"}>{realisticPnlPct == null ? "—" : pct(realisticPnlPct, true)}</strong>, <small key="sub">{realisticPnlSol == null ? "Executable quote unavailable" : `${displaySol(realisticPnlSol, hidePnl, true)} · executable/cashflow model`}</small>],
    ["QUOTE GAP", <strong key="val" className={exitQuoteGapPct != null && exitQuoteGapPct < -5 ? "text-negative" : ""}>{exitQuoteGapPct == null ? "—" : pct(exitQuoteGapPct, true)}</strong>, <small key="sub">{exitDiagnostic}</small>],
    ["EXECUTABLE GAP", <strong key="val" className={executableGapPnlPoints != null && executableGapPnlPoints < -5 ? "text-negative" : ""}>{executableGapPnlPoints == null ? "—" : `${executableGapPnlPoints > 0 ? "+" : ""}${executableGapPnlPoints.toFixed(2)} pts`}</strong>, <small key="sub">Executable quote vs boundary</small>],
    ["EXIT ROUTE", <strong key="val" className={`trade-inspect-quality ${position.exitRouteClass === "NORMAL_ROUTE" ? "positive" : position.exitRouteClass ? "negative" : "neutral"}`}>{diagnosticLabel(position.exitRouteClass)}</strong>, <small key="sub">{text(position.exitOutcome, "Outcome unavailable")}</small>],
    ["CONFIG SNAPSHOT", <strong key="val">{position.configSnapshotId || "—"}</strong>, <small key="sub">{position.configChangedDuringTrade ? "Override detected" : `entry SL ${pct(position.entryConfigSlPct)}`} · {position.entryMcapBucket || "Unknown MCap"}</small>],
  ] as const;

  const openMetrics = [
    ["ATH DRAWDOWN", <strong key="val" className={athDrawdownPct != null && athDrawdownPct < 0 ? "text-negative" : ""}>{athDrawdownPct == null ? "—" : pct(athDrawdownPct, true)}</strong>, <small key="sub">ATH → current</small>],
    ["TRAILING TRIGGER", <strong key="val">{trailingTriggerMcap ? mcap(trailingTriggerMcap) : "—"}</strong>, <small key="sub">{trailingPct ? `-${trailingPct.toFixed(1)}% dari ATH` : "Trailing tidak tersedia"}</small>],
    ["DISTANCE TO TRIGGER", <strong key="val" className={distanceToTrailingPct != null && distanceToTrailingPct <= 0 ? "text-negative" : "text-positive"}>{distanceToTrailingPct == null ? "—" : pct(distanceToTrailingPct, true)}</strong>, <small key="sub">Current vs trailing trigger</small>],
    ["HOLD TIME", <strong key="val">{relativeDate(position.openedAt)}</strong>, <small key="sub">Opened {closedLabel(position.openedAt)} {clock(position.openedAt)}</small>],
    ["CURRENT MCAP", <strong key="val">{currentMcap ? mcap(currentMcap) : "—"}</strong>, <small key="sub">Live monitored value</small>],
    ["ATH MCAP", <strong key="val">{athMcap ? mcap(athMcap) : "—"}</strong>, <small key="sub">{athGainPct == null ? "No entry comparison" : `${pct(athGainPct, true)} vs entry`}</small>],
    ["POSITION STATUS", <strong key="val" className={`trade-inspect-quality ${isStuckOpen ? "negative" : "positive"}`}>{positionStatusLabel}</strong>, <small key="sub">{positionStatusDetail}</small>],
    ["EXIT TRIGGER REASON", <strong key="val">{recordedExitTriggerReason ? exitReasonLabel(recordedExitTriggerReason) : "Not recorded"}</strong>, <small key="sub">{recordedExitTriggerReason ? `Recorded ${exactDateTime(position.exitTriggeredAt)}` : "No API field value · no inference"}</small>],
    ["UNREALIZED PNL", <strong key="val" className={pnlClass(position.pnlSol)}>{pnlPctLabel(position.pnlPct)}</strong>, <small key="sub">{pnlSolLabel(position.pnlSol, hidePnl)} running</small>],
    ["SL BUFFER", <strong key="val" className={stopLossBufferPct != null && stopLossBufferPct <= 0 ? "text-negative" : "text-positive"}>{stopLossBufferPct == null ? "—" : pct(stopLossBufferPct)}</strong>, <small key="sub">{Number.isFinite(stopLossPct) ? `${pct(stopLossPct)} stop loss` : "No stop loss"}</small>],
  ] as const;

  const closedMetrics = [
    ["POSITION STATUS", <strong key="val" className="trade-inspect-quality neutral">CLOSED</strong>, <small key="sub">Final state · {exactDateTime(position.closedAt)}</small>],
    ["CLOSED DURATION", <strong key="val">{closedDurationLabel(position)}</strong>, <small key="sub">Opened → closed · not active hold</small>],
    ["ATH DRAWDOWN", <strong key="val" className={athDrawdownPct != null && athDrawdownPct < 0 ? "text-negative" : ""}>{athDrawdownPct == null ? "—" : pct(athDrawdownPct, true)}</strong>, <small key="sub">ATH → execution fill</small>],
    ["TRAILING TRIGGER", <strong key="val">{trailingTriggerMcap ? mcap(trailingTriggerMcap) : "—"}</strong>, <small key="sub">{trailingPct ? `-${trailingPct.toFixed(1)}% dari ATH` : "Trailing tidak tersedia"}</small>],
    ["EXECUTION DRIFT", <strong key="val" className={executionDriftPct != null && executionDriftPct < 0 ? "text-negative" : ""}>{executionDriftPct == null ? "—" : pct(executionDriftPct, true)}</strong>, <small key="sub">{executionDriftMcap == null ? "Bandingkan ke trigger" : `${signedMcap(executionDriftMcap)} vs trigger`}</small>],
    ["TRIGGER DELAY", <strong key="val">{elapsedLabel(triggerDelayMs)}</strong>, <small key="sub">{triggerDelayMs == null ? "Belum terlacak" : "Trigger → modeled fill"}</small>],
    [exitMetricLabel, <strong key="val">{modeledExitMcap ? mcap(modeledExitMcap) : "—"}</strong>, <small key="sub">{closedLabel(position.modeledFillAt || position.closedAt)} {clock(position.modeledFillAt || position.closedAt)}</small>],
    ["ATH MCAP", <strong key="val">{athMcap ? mcap(athMcap) : "—"}</strong>, <small key="sub">{athGainPct == null ? "No entry comparison" : `${pct(athGainPct, true)} vs entry`}</small>],
    ["EXIT TRIGGER REASON", <strong key="val">{recordedExitTriggerReason ? exitReasonLabel(recordedExitTriggerReason) : "Not recorded"}</strong>, <small key="sub">{recordedExitTriggerReason ? `Recorded ${exactDateTime(position.exitTriggeredAt)}` : "Legacy/API value absent · no inference"}</small>],
    ["FINAL EXIT REASON", <strong key="val" className={`trade-inspect-quality ${qualityTone}`}>{exitReasonLabel(position.exitReason)}</strong>, <small key="sub">{positionExitLabel(position)} · {quality}</small>],
    ["POST-EXIT HIGH", <strong key="val" className={totalPostExitHighPctVsEntry != null && totalPostExitHighPctVsEntry > 0 ? "text-positive" : ""}>{totalPostExitHighPctVsEntry == null ? "—" : pct(totalPostExitHighPctVsEntry, true)}</strong>, <small key="sub">{postExitHighMcap ? `${mcap(postExitHighMcap)} setelah close · ${position.postCloseObservedAthHorizonMinutes ?? "?"} menit · ${position.postCloseObservedAthSource === "post_close_ledger" ? "ledger" : "sampel"}` : "Belum ada observasi valid"}{position.postCloseObservationQuality?.excludedHorizonCount ? ` · ${position.postCloseObservationQuality.excludedHorizonCount} horizon dikecualikan` : ""}</small>],
    ["POST-EXIT LOW", <strong key="val" className={postExitLowPct != null && postExitLowPct < 0 ? "text-negative" : ""}>{postExitLowPct == null ? "—" : pct(postExitLowPct, true)}</strong>, <small key="sub">{postExitLowMcap ? `${mcap(postExitLowMcap)} after close` : "Belum ada observasi"}</small>],
  ] as const;

  const metrics = isOpen ? openMetrics : closedMetrics;
  const displayedMetrics = activeTab === "mae" ? maeMetrics : metrics;
  const displayedMetricHelp = activeTab === "mae" ? maeMetricHelp : metricHelp;

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal trade-inspect-modal--wide" role="dialog" aria-modal="true" aria-labelledby="trade-inspect-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close trade inspect" onClick={onClose}><X /></button>
        <div className="trade-inspect-heading">
          <div>
            <span>{activeTab === "mae" ? "MAE & EXIT INSPECT" : isOpen ? `${positionStatusLabel} POSITION` : "CLOSED TRADE RECORD"}</span>
            <h2 id="trade-inspect-title">{position.name}</h2>
            <div className="trade-inspect-hero-badge-row">
              <span className={`trade-inspect-status-badge ${isOpen ? "status-open" : pnlPctOrZero(position.pnlPct) >= 0 ? "status-profit" : pnlPctOrZero(position.pnlPct) <= -40 ? "status-rugpull" : "status-loss"}`}>
                {isOpen ? positionStatusLabel : positionExitLabel(position)}
              </span>
              <span className="trade-inspect-strat-badge">
                {text(position.strategyName || position.strategy || position.entryMethod)}
              </span>
            </div>
          </div>
          <TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} />
        </div>

        <div className={`trade-inspect-pnl-card ${Number(position.pnlSol || 0) > 0 ? "supernova-pnl-card" : ""}`}>
          {Number(position.pnlSol || 0) > 0 ? (
            <div className="supernova-sparks-wrap" aria-hidden="true">
              <span className="sn-spark sn-1" />
              <span className="sn-spark sn-2" />
              <span className="sn-spark sn-3" />
              <span className="sn-spark sn-4" />
              <span className="sn-spark sn-5" />
              <span className="sn-spark sn-6" />
            </div>
          ) : null}
          <div className="pnl-main-stat">
            <span className="pnl-label">{isOpen ? "UNREALIZED RETURN" : "REALIZED RETURN"}</span>
            <div className={`pnl-value ${pnlClass(position.pnlSol)}`}>
              <strong>{pnlSolLabel(position.pnlSol, hidePnl)}</strong>
              <small>({pnlPctLabel(position.pnlPct)})</small>
              <button
                type="button"
                className="pnl-inspect-hide-btn"
                onClick={() => setHidePnl(!hidePnl)}
                title={hidePnl ? "Show PnL" : "Hide PnL"}
              >
                {hidePnl ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
            </div>
          </div>

          <div className="pnl-timeline-stats">
            <div className="timeline-stat-item">
              <span className="stat-label">ENTRY MCAP</span>
              <span className="stat-val">{mcap(position.entryMcap)}</span>
              <small className="stat-time">{position.openedAt ? `${closedLabel(position.openedAt)} ${clock(position.openedAt)}` : "—"}</small>
            </div>
            <div className="timeline-stat-item">
              <span className="stat-label">{isOpen ? "CURRENT MCAP" : "EXIT MCAP"}</span>
              <span className="stat-val">{mcap(isOpen ? position.currentMcap : position.exitMcap || position.currentMcap)}</span>
              <small className="stat-time">{isOpen ? "Live Tracking" : partialExit?.completed ? `Avg 2 legs (${Math.round(partialExit.leg1Fraction * 100)}/${Math.round(partialExit.leg2Fraction * 100)})` : position.closedAt ? `${closedLabel(position.closedAt)} ${clock(position.closedAt)}` : "—"}</small>
            </div>
            <div className="timeline-stat-item">
              <span className="stat-label">DURATION</span>
              <span className="stat-val">{isOpen ? "Holding" : closedDurationLabel(position)}</span>
              <small className="stat-time">{isOpen ? "In Progress" : "Complete"}</small>
            </div>
          </div>
        </div>

        <div className="trade-inspect-tabs-row">
          <div ref={inspectTabsRef} className="trade-inspect-tabs has-sliding-pill" role="tablist" aria-label="Trade inspect section">
            <span ref={inspectTabsIndicatorRef} className="sliding-pill-indicator" aria-hidden="true" />
            <button type="button" className={activeTab === "overview" ? "active" : ""} onClick={() => setActiveTab("overview")}>Overview</button>
            <button type="button" className={activeTab === "mae" ? "active" : ""} onClick={() => setActiveTab("mae")}>MAE & Exit Diagnostics</button>
          </div>

          <div className={`trade-inspect-peak-badge ${isPostCloseAthNew ? "peak-post-exit" : "peak-in-trade"}`} title={isPostCloseAthNew ? "Post-exit ATH timing after position closed" : "In-trade ATH timing from entry"}>
            <Clock3 size={14} className="peak-icon" />
            <div className="peak-badge-content">
              <span className="peak-badge-label">{isPostCloseAthNew ? "POST-EXIT ATH (TIME TO PEAK)" : "IN-TRADE ATH (TIME TO PEAK)"}</span>
              <strong className="peak-badge-value">
                <span>{timeToPeakLabel}</span>
                {peakMcapFormatted ? (
                  <span className="peak-badge-mcap">· {peakMcapFormatted} {peakGainFormatted ? `(${peakGainFormatted})` : ""}</span>
                ) : null}
              </strong>
            </div>
          </div>
        </div>

        <div className="trade-inspect-tab-content" ref={tabContentRef} key={`${position.id}-${activeTab}`}>
          {activeTab === "mae" ? (
            <div className="mae-inspect-intro">
              <Info size={15} />
              <p><strong>Cara baca:</strong> MAE hanya mengukur titik terdalam selama posisi masih terbuka. Recovery setelah posisi sudah kena SL ditandai terpisah, dan tiga PnL diagnostik di bawah tidak mengubah Primary PnL dashboard.</p>
            </div>
          ) : null}

          <div className={`trade-inspect-metrics ${activeTab === "mae" ? "trade-inspect-metrics--mae" : ""}`}>
            {displayedMetrics.map(([label, mainEl, subEl], idx) => {
              const isTopRow = idx < 3;
              const columnCount = activeTab === "mae" ? 3 : 3;
              const colIndex = idx % columnCount;
              const alignClass = colIndex === 0 ? "align-left" : colIndex === columnCount - 1 ? "align-right" : "align-center";
              const placeClass = isTopRow ? "place-bottom" : "place-top";

              return (
                <article
                  key={label}
                  onMouseEnter={() => setActiveTooltip(label)}
                  onMouseLeave={() => setActiveTooltip(null)}
                >
                  <span>{label} <Info size={11} className="metric-info-icon" /></span>
                  {mainEl}
                  {subEl}
                  {activeTooltip === label && displayedMetricHelp[label] ? (
                    <div className={`inspect-metric-tooltip ${placeClass} ${alignClass}`} role="tooltip">
                      <strong><Info size={13} /> {displayedMetricHelp[label].title}</strong>
                      <p>{displayedMetricHelp[label].desc}</p>
                      <div className="human-note">
                        💡 {displayedMetricHelp[label].humanSummary}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          {activeTab !== "mae" && partialExit?.completed ? (
            <section className="partial-exit-breakdown">
              <div className="partial-exit-head">
                <div>
                  <span>SPLIT EXECUTION · 2 LEGS</span>
                  <strong>Exit Breakdown</strong>
                </div>
                <span className="partial-exit-flow-pill">
                  PARTIAL_TP → {text(partialExit.leg2Reason, "FINAL EXIT")}
                </span>
              </div>
              <div className="partial-exit-legs">
                <article className="partial-exit-leg-card">
                  <div className="partial-exit-leg-top">
                    <span>LEG 1 · PARTIAL_TP</span>
                    <em className="partial-exit-share-chip">{Math.round(partialExit.leg1Fraction * 100)}%</em>
                  </div>
                  <strong className="partial-exit-mcap">{mcap(partialExit.leg1ExitMcap)}</strong>
                  <div className={`partial-exit-pnl ${pnlClass(partialExit.leg1PnlPct)}`}>
                    {pnlPctLabel(partialExit.leg1PnlPct)} · {displaySol(partialExit.leg1PnlSol, hidePnl, true)}
                  </div>
                  <small className="partial-exit-meta">{exactDateTime(partialExit.leg1At)}</small>
                </article>
                <article className="partial-exit-leg-card">
                  <div className="partial-exit-leg-top">
                    <span>LEG 2 · {text(partialExit.leg2Reason, "FINAL EXIT")}</span>
                    <em className="partial-exit-share-chip">{Math.round(partialExit.leg2Fraction * 100)}%</em>
                  </div>
                  <strong className="partial-exit-mcap">{mcap(partialExit.leg2ExitMcap)}</strong>
                  <div className={`partial-exit-pnl ${pnlClass(partialExit.leg2PnlPct)}`}>
                    {partialExit.leg2PnlPct == null ? "—" : pnlPctLabel(partialExit.leg2PnlPct)}
                    {partialExit.leg2PnlSol != null ? ` · ${displaySol(partialExit.leg2PnlSol, hidePnl, true)}` : ""}
                  </div>
                  <small className="partial-exit-meta">
                    market {mcap(partialExit.observedExitMcap)} · {exactDateTime(partialExit.leg2At)}
                  </small>
                </article>
                <article className={`partial-exit-leg-card partial-exit-leg-card--total ${Number(partialExit.totalPnlSol || 0) >= 0 ? "is-win" : "is-loss"}`}>
                  <div className="partial-exit-leg-top">
                    <span>TOTAL GABUNGAN</span>
                    <em className="partial-exit-share-chip partial-exit-share-chip--avg">100% AVG</em>
                  </div>
                  <strong className="partial-exit-mcap">
                    {mcap(partialExit.avgExitMcap)} <span className="partial-exit-avg-tag">avg</span>
                  </strong>
                  <div className={`partial-exit-pnl ${pnlClass(partialExit.totalPnlSol)}`}>
                    {pnlPctLabel(partialExit.totalPnlPct)} · {displaySol(partialExit.totalPnlSol, hidePnl, true)}
                  </div>
                  <small className="partial-exit-meta">
                    Bobot {Math.round(partialExit.leg1Fraction * 100)}/{Math.round(partialExit.leg2Fraction * 100)} · Net after fee
                  </small>
                </article>
              </div>
            </section>
          ) : null}

          {activeTab === "mae" ? (
            <>
              <section className="mae-threshold-section">
                <div className="mae-section-heading">
                  <div>
                    <span>SL COUNTERFACTUAL TELEMETRY</span>
                    <strong>Threshold touch & recovery</strong>
                  </div>
                  <small title="Touched berarti monitor melihat PnL melewati threshold saat posisi masih open. Reclaimed berarti setelah touch, PnL kembali ke entry sebelum exit.">Arahkan kursor ke baris untuk penjelasan</small>
                </div>
                <div className="mae-threshold-grid">
                  <div className="mae-threshold-row mae-threshold-head">
                    <span>Threshold</span><span>Touched while open</span><span>Reclaimed entry</span><span>Interpretation</span>
                  </div>
                  {thresholdRows.map((row) => {
                    const touched = Boolean(row.touchedAt);
                    const reclaimed = Boolean(row.reclaimedAt);
                    return (
                      <div
                        className="mae-threshold-row"
                        key={row.threshold}
                        title="Touched = quote menyentuh batas selama posisi OPEN. Reclaimed entry = setelah menyentuh batas, harga kembali minimal ke entry sebelum posisi ditutup. Ini telemetry, bukan asumsi bahwa order SL tetap hidup."
                      >
                        <strong>{row.threshold}%</strong>
                        <span className={touched ? "text-negative" : ""}>{touched ? exactDateTime(row.touchedAt) : "Tidak tersentuh"}</span>
                        <span className={reclaimed ? "text-positive" : ""}>{reclaimed ? exactDateTime(row.reclaimedAt) : touched ? "Belum reclaim" : "—"}</span>
                        <Badge tone={reclaimed ? "green" : touched ? "red" : "neutral"}>{reclaimed ? "RECOVERED" : touched ? "TOUCHED" : "SAFE"}</Badge>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="mae-context-grid">
                <article title="Jumlah posisi yang sudah terbuka sebelum entry ini dibuat.">
                  <span>OPEN AT ENTRY</span>
                  <strong>{position.openPositionsAtEntry == null ? "—" : position.openPositionsAtEntry}</strong>
                  <small>configured max {position.maxOpenPositionsAtEntry ?? "—"}</small>
                </article>
                <article title="Total SOL yang sedang dialokasikan tepat setelah entry ini dibuat.">
                  <span>CONCURRENT EXPOSURE</span>
                  <strong>{position.concurrentExposureSolAtEntry == null ? "—" : displaySol(position.concurrentExposureSolAtEntry, hidePnl)}</strong>
                  <small>position size {displaySol(position.deployAmountSol, hidePnl)}</small>
                </article>
                <article title="Estimasi kerugian jika semua posisi aktif saat itu menyentuh stop loss masing-masing.">
                  <span>MAX SL EXPOSURE</span>
                  <strong>{position.maxStopLossExposureSolAtEntry == null ? "—" : displaySol(position.maxStopLossExposureSolAtEntry, hidePnl)}</strong>
                  <small>risk snapshot at entry</small>
                </article>
                <article title="Urutan entry untuk token/mint yang sama dan agregat PnL seluruh re-entry-nya.">
                  <span>PAIR / RE-ENTRY</span>
                  <strong>#{position.pairTradeIndex || 1} of {position.pairTradeCount || 1}</strong>
                  <small>{position.isReentry ? "Re-entry" : "First entry"} · {position.pairAggregatePnlSol == null ? "—" : displaySol(position.pairAggregatePnlSol, hidePnl, true)}</small>
                </article>
                <article title="Sumber quote terakhir yang valid. FALLBACK berarti sumber utama kosong dan monitor berhasil memakai sumber cadangan; STALE berarti seluruh sumber sedang gagal.">
                  <span>QUOTE HEALTH</span>
                  <strong className={position.dataQualityStatus === "STALE" || position.dataQualityStatus === "INVALID" ? "text-negative" : position.dataQualityStatus === "FALLBACK" ? "text-warning" : "text-positive"}>
                    {text(position.dataQualityStatus, "UNKNOWN")}
                  </strong>
                  <small>{text(position.quoteSource, "no source")} · age {position.quoteAgeMs == null ? "—" : elapsedLabel(position.quoteAgeMs)}</small>
                </article>
              </section>
            </>
          ) : null}

          <div className="trade-inspect-ca">
            <span>TOKEN CA</span>
            <div className="trade-inspect-ca-links">
              {position.tokenAddress ? (
                <button
                  type="button"
                  className={`trade-inspect-ca-copy-btn${copiedCa ? " copied" : ""}`}
                  onClick={() => void handleCopyCa()}
                  title={copiedCa ? "Copied!" : "Copy Token CA"}
                >
                  {copiedCa ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedCa ? "Copied" : "Copy CA"}</span>
                </button>
              ) : null}
              {jupiterUrl ? <a href={jupiterUrl} target="_blank" rel="noreferrer" title={position.tokenAddress}>Open Jup ↗</a> : null}
              {dexscreenerUrl ? <a href={dexscreenerUrl} target="_blank" rel="noreferrer" title={position.tokenAddress}>Open Dex ↗</a> : null}
              {gmgnUrl ? <a href={gmgnUrl} target="_blank" rel="noopener noreferrer" title={position.tokenAddress}>Open GMGN ↗</a> : null}
            </div>
            <p>{position.tokenAddress || "—"}</p>
          </div>

          <div className="trade-inspect-notes">
            <label htmlFor="trade-inspect-note">NOTES</label>
            <textarea id="trade-inspect-note" value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder="Tulis catatan untuk trade ini…" />
            <div>
              <small>{noteState === "loading" ? "Loading note…" : noteState === "saving" ? "Saving…" : noteState === "saved" ? "Note saved" : noteState === "error" ? "Note could not be saved" : "Saved per trade"}</small>
              <button type="button" disabled={noteState === "loading" || noteState === "saving"} onClick={onSaveNote}>{noteState === "saving" ? "Saving…" : "Save note"}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function RecentActivityModal({
  positions,
  onClose,
  onInspect,
}: {
  positions: PaperPosition[];
  onClose: () => void;
  onInspect: (position: PaperPosition) => void;
}) {
  const { hidePnl } = useHidePnl();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "win" | "loss">("all");

  const filtered = useMemo(() => {
    return positions.filter((pos) => {
      if (filter === "win" && pnlSolOrZero(pos.pnlSol) <= 0) return false;
      if (filter === "loss" && pnlSolOrZero(pos.pnlSol) >= 0) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const matchName = pos.name.toLowerCase().includes(q);
        const matchExit = `${pos.exitReason || ""} ${positionExitLabel(pos)} ${pos.exitOutcome || ""} ${pos.exitRouteClass || ""}`.toLowerCase().includes(q);
        const matchStrat = (pos.strategyName || pos.strategy || "").toLowerCase().includes(q);
        if (!matchName && !matchExit && !matchStrat) return false;
      }
      return true;
    });
  }, [positions, filter, query]);

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>ACTIVITY LOG</span>
          <h2>Recent Activity History</h2>
          <small>{positions.length} total closed trade records</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search by token or exit reason..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All ({positions.length})</button>
            <button className={filter === "win" ? "active" : ""} onClick={() => setFilter("win")}>Wins</button>
            <button className={filter === "loss" ? "active" : ""} onClick={() => setFilter("loss")}>Losses</button>
          </div>
        </div>

        <div className="position-events-modal-list">
          <article className="event-modal-item">
            <div className="event-modal-left">
              <span className="event-badge-icon open">
                <RefreshCw size={14} />
              </span>
              <div>
                <div className="event-modal-title">
                  <b>History Sync Completed</b>
                  <Badge tone="violet">SYSTEM</Badge>
                </div>
                <div className="event-modal-sub">
                  <span>Indexed {positions.length} paper position records from API bridge</span>
                  <em>·</em>
                  <time>{clock(new Date().toISOString())} WIB</time>
                </div>
              </div>
            </div>
          </article>
          {filtered.map((pos) => (
            <article key={pos.id} className="event-modal-item">
              <div className="event-modal-left">
                <span className={`event-badge-icon ${pnlSolOrZero(pos.pnlSol) >= 0 ? "win" : "loss"}`}>
                  {pnlSolOrZero(pos.pnlSol) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                </span>
                <div>
                  <div className="event-modal-title">
                    <b>Position Closed: {pos.name}</b>
                    <Badge tone={pnlSolOrZero(pos.pnlSol) >= 0 ? "green" : "red"}>{positionExitLabel(pos)}</Badge>
                  </div>
                  <div className="event-modal-sub">
                    <span>{text(pos.strategyName || pos.strategy || pos.entryMethod)}</span>
                    <em>·</em>
                    <time>{closedLabel(pos.closedAt)} {clock(pos.closedAt)} WIB</time>
                  </div>
                </div>
              </div>
              <div className="event-modal-right">
                <strong className={pnlClass(pos.pnlSol)}>
                  {pnlSolLabel(pos.pnlSol, hidePnl)} ({pnlPctLabel(pos.pnlPct)})
                </strong>
                <button
                  type="button"
                  className="event-inspect-btn"
                  onClick={() => {
                    onInspect(pos);
                    onClose();
                  }}
                >
                  Inspect
                </button>
              </div>
            </article>
          ))}
          {!filtered.length ? <EmptyState loading={false} title="No matching activities" detail="Try clearing search query or filter tabs." /> : null}
        </div>
      </section>
    </div>
  );
}

function TopPerformersModal({
  positions,
  onClose,
  onInspect,
}: {
  positions: PaperPosition[];
  onClose: () => void;
  onInspect: (position: PaperPosition) => void;
}) {
  const { hidePnl } = useHidePnl();
  const [query, setQuery] = useState("");
  const [sortMode, setSortMode] = useState<"pnl_sol" | "pnl_pct" | "worst">("pnl_sol");

  const sortedAndFiltered = useMemo(() => {
    let list = positions.filter(hasValuedPnl);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.strategyName || p.strategy || "").toLowerCase().includes(q));
    }
    if (sortMode === "pnl_sol") {
      list.sort((a, b) => pnlSolOrZero(b.pnlSol) - pnlSolOrZero(a.pnlSol));
    } else if (sortMode === "pnl_pct") {
      list.sort((a, b) => (b.pnlPct || 0) - (a.pnlPct || 0));
    } else if (sortMode === "worst") {
      list.sort((a, b) => pnlSolOrZero(a.pnlSol) - pnlSolOrZero(b.pnlSol));
    }
    return list;
  }, [positions, query, sortMode]);

  const maxPnl = useMemo(() => {
    return Math.max(...sortedAndFiltered.map((p) => Math.abs(pnlSolOrZero(p.pnlSol))), 0.001);
  }, [sortedAndFiltered]);

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>LEADERBOARD</span>
          <h2>Full Performance Ranking</h2>
          <small>Ranked list of all {positions.length} closed trades</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search pair or strategy..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={sortMode === "pnl_sol" ? "active" : ""} onClick={() => setSortMode("pnl_sol")}>Top PnL (SOL)</button>
            <button className={sortMode === "pnl_pct" ? "active" : ""} onClick={() => setSortMode("pnl_pct")}>Top PnL (%)</button>
            <button className={sortMode === "worst" ? "active" : ""} onClick={() => setSortMode("worst")}>Worst Losses</button>
          </div>
        </div>

        <div className="position-events-modal-list">
          {sortedAndFiltered.map((pos, index) => (
            <article key={pos.id} className="event-modal-item">
              <div className="event-modal-left">
                <span style={{ minWidth: 28, fontSize: 13, fontWeight: 700, color: index < 3 ? "var(--cyan)" : "#809bb7" }}>
                  #{index + 1}
                </span>
                <TokenMark name={pos.name} logo={pos.tokenLogoUrl || pos.logoUrl} seed={pos.tokenAddress} mint={pos.tokenAddress} />
                <div>
                  <div className="event-modal-title">
                    <b>{pos.name}</b>
                    <Badge tone={pnlSolOrZero(pos.pnlSol) >= 0 ? "green" : "red"}>{pnlPctLabel(pos.pnlPct)}</Badge>
                  </div>
                  <div className="event-modal-sub">
                    <span>{text(pos.strategyName || pos.strategy || pos.entryMethod)}</span>
                    <em>·</em>
                    <time>Closed {closedLabel(pos.closedAt)}</time>
                  </div>
                </div>
              </div>
              <div className="event-modal-right">
                <div style={{ textAlign: "right" }}>
                  <strong className={pnlClass(pos.pnlSol)} style={{ display: "block" }}>
                    {pnlSolLabel(pos.pnlSol, hidePnl)}
                  </strong>
                  <div style={{ width: 80, height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 2, overflow: "hidden", marginTop: 4, marginLeft: "auto" }}>
                    <div style={{ width: `${Math.max(4, Math.min(100, (Math.abs(pnlSolOrZero(pos.pnlSol)) / maxPnl) * 100))}%`, height: "100%", background: pnlSolOrZero(pos.pnlSol) >= 0 ? "#00e699" : "#ff4d6a" }} />
                  </div>
                </div>
                <button
                  type="button"
                  className="event-inspect-btn"
                  onClick={() => {
                    onInspect(pos);
                    onClose();
                  }}
                >
                  Inspect
                </button>
              </div>
            </article>
          ))}
          {!sortedAndFiltered.length ? <EmptyState loading={false} title="No matching trades" detail="Try clearing search query." /> : null}
        </div>
      </section>
    </div>
  );
}

function AllTradeHistoryModal({
  positions,
  scopedPositions,
  scopeLabel,
  scopeActive = false,
  onClose,
  onInspect,
}: {
  positions: PaperPosition[];
  scopedPositions?: PaperPosition[];
  scopeLabel?: string;
  scopeActive?: boolean;
  onClose: () => void;
  onInspect: (position: PaperPosition) => void;
}) {
  const { hidePnl } = useHidePnl();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [ledgerScope, setLedgerScope] = useState<LedgerModalScopeMode>("all");
  const [pageSize, setPageSize] = useState<number>(0); // 0 = view all in a long scrollable table
  const [page, setPage] = useState(0);

  const { activePositions, subtitle, effectiveMode } = useMemo(
    () =>
      resolveLedgerModalScope({
        allPositions: positions,
        scopedPositions,
        scopeLabel,
        scopeActive,
        mode: ledgerScope,
      }),
    [positions, scopedPositions, scopeLabel, scopeActive, ledgerScope],
  );

  const filtered = useMemo(() => {
    return activePositions.filter((position) => {
      const matchFilter =
        filter === "all" ||
        (filter === "win" && pnlSolOrZero(position.pnlSol) > 0) ||
        (filter === "loss" && pnlSolOrZero(position.pnlSol) < 0) ||
        (filter === "runner" && isRunnerMiss(position));

      if (!matchFilter) return false;

      if (query.trim()) {
        const q = query.toLowerCase();
        const matchName = position.name.toLowerCase().includes(q);
        const matchStrat = (position.strategyName || position.strategy || position.entryMethod || "").toLowerCase().includes(q);
        const matchExit = `${position.exitReason || ""} ${positionExitLabel(position)} ${position.exitOutcome || ""} ${position.exitRouteClass || ""}`.toLowerCase().includes(q);
        if (!matchName && !matchStrat && !matchExit) return false;
      }

      return true;
    });
  }, [activePositions, filter, query]);

  const displayed = useMemo(() => {
    if (pageSize === 0) return filtered;
    return filtered.slice(page * pageSize, (page + 1) * pageSize);
  }, [filtered, page, pageSize]);

  const pageCount = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));
  const { containerRef: modalPaginationRef, indicatorRef: modalPaginationIndicatorRef } = useSlidingIndicator(`${page}-${pageCount}-${filtered.length}`);

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal all-trade-history-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>COMPLETE LEDGER</span>
          <h2>All Closed Trades History</h2>
          <small>{subtitle}</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search pair, strategy, or exit reason..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => { setFilter("all"); setPage(0); }}>All ({activePositions.length})</button>
            <button className={filter === "win" ? "active" : ""} onClick={() => { setFilter("win"); setPage(0); }}>Wins</button>
            <button className={filter === "loss" ? "active" : ""} onClick={() => { setFilter("loss"); setPage(0); }}>Losses</button>
            <button className={filter === "runner" ? "active" : ""} onClick={() => { setFilter("runner"); setPage(0); }}>Runner Miss</button>
          </div>
          {scopeActive && scopedPositions ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "var(--muted)" }}>Scope:</span>
              <button
                type="button"
                className={`history-view-toggle ${effectiveMode === "all" ? "active" : ""}`}
                onClick={() => { setLedgerScope("all"); setPage(0); }}
              >
                All Time ({positions.length})
              </button>
              <button
                type="button"
                className={`history-view-toggle ${effectiveMode === "scope" ? "active" : ""}`}
                onClick={() => { setLedgerScope("scope"); setPage(0); }}
              >
                {scopeLabel || "Filtered"} ({scopedPositions.length})
              </button>
            </div>
          ) : null}
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>View:</span>
            <button className={`history-view-toggle ${pageSize === 0 ? "active" : ""}`} onClick={() => { setPageSize(0); setPage(0); }}>View All ({filtered.length})</button>
            <button className={`history-view-toggle ${pageSize === 50 ? "active" : ""}`} onClick={() => { setPageSize(50); setPage(0); }}>50/page</button>
          </div>
        </div>

        <div className="all-history-table-container">
          <table className="all-history-table">
            <thead>
              <tr>
                <th>PAIR</th>
                <th>STRATEGY</th>
                <th>MODELED ENTRY MC</th>
                <th>EXIT MC (MODELED/LEGACY)</th>
                <th>PNL (SOL)</th>
                <th>MAE</th>
                <th>CLOSED DURATION</th>
                <th>ATH MCAP</th>
                <th>CLOSED AT</th>
                <th>RESULT</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {displayed.map((position) => (
                <tr key={position.id}>
                  <td>
                    <div className="token-cell" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} />
                      <b>{position.name}</b>
                    </div>
                  </td>
                  <td>{shortenStrategy(position.strategyName || position.strategy || position.entryMethod)}</td>
                  <td>
                    <b>{mcap(position.entryMcap)}</b>
                  </td>
                  <td>
                    <b>{mcap(position.exitMcap || position.currentMcap)}</b>
                  </td>
                  <td className={pnlClass(position.pnlSol)}>
                    <b>{pnlSolLabel(position.pnlSol, hidePnl)}</b>
                    <small style={{ color: "var(--muted)" }}> ({pnlPctLabel(position.pnlPct)})</small>
                  </td>
                  <td className={Number(position.maxAdverseExcursionPct || 0) <= -15 ? "text-negative" : ""}>
                    {pct(position.maxAdverseExcursionPct)}
                  </td>
                  <td>{closedDurationLabel(position)}</td>
                  <td>{mcap(getOverallAthMcap(position))}</td>
                  <td>
                    <span>{closedLabel(position.closedAt)}</span>
                    <small style={{ color: "var(--muted)" }}> {clock(position.closedAt)}</small>
                  </td>
                  <td title={pnlSolOrZero(position.pnlSol) > 0 && position.partialExit?.completed ? "Win · Close Partial (2 legs)" : undefined}>
                    <Badge tone={pnlSolOrZero(position.pnlSol) > 0 ? (position.partialExit?.completed ? "profit-partial" : "green") : pnlSolOrZero(position.pnlSol) < 0 ? "red" : "neutral"}>
                      {outcome(position).toUpperCase()}
                    </Badge>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="event-inspect-btn"
                      onClick={() => {
                        onInspect(position);
                        onClose();
                      }}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!displayed.length ? <EmptyState loading={false} title="No matching trades" detail="Try clearing search query or category filters." /> : null}
        </div>

        {pageSize > 0 && pageCount > 1 ? (
          <div className="history-pagination" style={{ marginTop: 14 }}>
            <span>Showing {page * pageSize + 1} to {Math.min(filtered.length, (page + 1) * pageSize)} of {filtered.length} paper trades</span>
            <div ref={modalPaginationRef} className="history-pagination-controls has-sliding-pill">
              <span ref={modalPaginationIndicatorRef} className="sliding-pill-indicator" aria-hidden="true" />
              <button disabled={page === 0} onClick={() => setPage((v) => Math.max(0, v - 1))}><ChevronLeft /></button>
              {getPaginationRange(page, pageCount).map((item, index) => {
                if (item === "dots") return <i key={`dots-${index}`}>…</i>;
                return (
                  <button key={item} className={page === item ? "active" : ""} onClick={() => setPage(item)}>
                    {item + 1}
                  </button>
                );
              })}
              <button disabled={page >= pageCount - 1} onClick={() => setPage((v) => Math.min(pageCount - 1, v + 1))}><ChevronRight /></button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
