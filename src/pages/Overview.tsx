import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChartTooltipPortal } from "../components/ChartTooltipPortal";
import { createPortal } from "react-dom";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  BrainCircuit,
  CalendarDays,
  ChevronDown,
  CirclePower,
  Database,
  Filter,
  Link2,
  Play,
  Pause,
  RefreshCw,
  Shield,
  Square,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
const OverviewChart = lazy(() => import("../components/DashboardCharts").then(module => ({ default: module.OverviewChart })));
import { AnimatedValue, Badge, Button, EmptyState, PageHeaderStatus, PageIntro, Panel, ProgressBar, REDUCED_MOTION, Skeleton, StatCard, TokenMark } from "../components/ui";
import { agentApi, useDashboardData, type PaperSummary } from "../lib/data";
import { entryGateReasonLabel, resolveEntryGateState } from "../lib/dashboardClient";
import { clock, duration, pct, sol, text, usd } from "../lib/format";
import { displaySol, displaySolOrDash, MASKED_SOL, maskSolInText } from "../lib/privacy";
import { displayFiat } from "../lib/currency";
import { useFiatCurrency } from "../lib/useFiatCurrency";
import { useHidePnl } from "../lib/useHidePnl";
import { finiteNumber, isValued, summaryValuationLabel, valuationLabel, valuationTone } from "../lib/valuation";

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

function closedLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Jakarta" });
}

type OverviewDateScope = "all" | "today" | "yesterday" | "7d" | "custom";
const SUMMARY_REQUEST_TIMEOUT_MS = 12_000;

function summaryRangeForScope(scope: OverviewDateScope, customDate: string, nowMs = Date.now()): { fromMs: number; toMs: number } | null {
  if (scope === "all") return null;
  if (scope === "7d") return { fromMs: nowMs - 7 * 86400000, toMs: nowMs };
  const todayKey = getWibDateKey(new Date(nowMs).toISOString());
  const dateKey = scope === "today"
    ? todayKey
    : scope === "yesterday"
      ? getWibDateKey(new Date(nowMs - 86400000).toISOString())
      : customDate;
  if (!dateKey) return null;
  const fromMs = new Date(`${dateKey}T00:00:00+07:00`).getTime();
  return Number.isFinite(fromMs) ? { fromMs, toMs: fromMs + 86400000 } : null;
}

function positionEntryState(position: {
  status?: string | null;
  entryStatus?: string | null;
  entryExecutionStatus?: string | null;
  entryPending?: boolean;
}) {
  const status = String(position.status || "").trim().toUpperCase();
  const entryStatus = String(position.entryExecutionStatus || position.entryStatus || "").trim().toUpperCase();
  const failed = entryStatus === "SIMULATED_FAILED" || status === "FAILED";
  const pending = !failed && (Boolean(position.entryPending)
    || ["SUBMITTED_PAPER", "PAPER_UNRESOLVED"].includes(entryStatus)
    || ["PENDING", "PENDING_CONFIRMATION"].includes(status));
  return { status, pending, failed, filled: !pending && !failed };
}

function summaryMatchesLedger(summary: PaperSummary | null | undefined, ledgerMode: "paper" | "live") {
  return Boolean(summary)
    && String(summary?.mode || "").toLowerCase() === ledgerMode
    && String(summary?.account?.mode || "").toLowerCase() === ledgerMode;
}

function solOrDash(value: unknown, hidePnl = false) {
  return displaySolOrDash(value, hidePnl);
}

const CustomTooltip = ({
  active,
  payload,
  coordinate,
  anchorRef,
  hidePnl = false,
}: {
  active?: boolean;
  payload?: Array<{ payload: any }>;
  coordinate?: { x?: number; y?: number };
  anchorRef: RefObject<HTMLDivElement | null>;
  hidePnl?: boolean;
}) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    const isPositiveTrade = data.tradePnl >= 0;
    const isPositiveCumulative = data.value >= 0;
    const isPctMode = data.metricMode === "pct";
    return (
      <ChartTooltipPortal active={active} coordinate={coordinate} anchorRef={anchorRef}>
        <div className="custom-chart-tooltip">
          <div className="tooltip-header">
            <span className="tooltip-trade-num">TRADE #{data.index}</span>
            <div className="tooltip-header-right">
              <span className={`tooltip-status badge-${data.status.toLowerCase()}`}>{data.status}</span>
              <span className={`tooltip-pct ${isPositiveTrade ? "text-positive" : "text-negative"}`}>
                {pct(data.tradePnlPct, true)}
              </span>
            </div>
          </div>
          <div className="tooltip-token">{data.tokenName}</div>
          <div className="tooltip-divider" />
          <div className="tooltip-row">
            <span>Trade PnL:</span>
            <strong className={isPositiveTrade ? "text-positive" : "text-negative"}>
              {displaySol(data.tradePnl, hidePnl, true)}
            </strong>
          </div>
          <div className="tooltip-row">
            <span>{isPctMode ? "Cumulative ROI:" : "Cumulative PnL:"}</span>
            <strong className={isPositiveCumulative ? "text-positive" : "text-negative"}>
              {isPctMode ? pct(data.value, true) : displaySol(data.value, hidePnl, true)}
            </strong>
          </div>
        </div>
      </ChartTooltipPortal>
    );
  }
  return null;
};

type TerminalCategory = "trades" | "signals" | "risk" | "system";
type TerminalFilter = "all" | TerminalCategory;
type TerminalTone = "success" | "info" | "warning" | "danger" | "muted";

type TerminalEvent = {
  id: string;
  at: string;
  atMs: number;
  category: TerminalCategory;
  label: string;
  message: string;
  tone: TerminalTone;
};

function eventTime(value: unknown, fallback = Date.now()) {
  const parsed = new Date(String(value || "")).getTime();
  return Number.isFinite(parsed) ? parsed : fallback;
}

function terminalCategory(type: unknown, message: unknown): TerminalCategory {
  const haystack = `${String(type || "")} ${String(message || "")}`.toLowerCase();
  if (/risk|warn|error|fail|reject|blocked|skip|rug|danger|offline|slippage/.test(haystack)) return "risk";
  if (/signal|scan|server|trending|candidate|pool|graduated|watch/.test(haystack)) return "signals";
  if (/entry|entered|trade|position|paper|buy|sell|exit|pnl|agent|monitor|live/.test(haystack)) return "trades";
  return "system";
}

function terminalTone(category: TerminalCategory, type: unknown, message: unknown): TerminalTone {
  const haystack = `${String(type || "")} ${String(message || "")}`.toLowerCase();
  if (/error|fail|critical|offline|panic|rug|stop loss|\bsl\b/.test(haystack)) return "danger";
  if (category === "risk" || /warn|reject|blocked|skip/.test(haystack)) return "warning";
  if (/entry|entered|opened|online|healthy|success|take profit|\btp\b/.test(haystack)) return "success";
  if (category === "signals" || /scan|monitor|price|rpc|api/.test(haystack)) return "info";
  return "muted";
}

function terminalLabel(type: unknown, category: TerminalCategory) {
  const raw = String(type || "").trim().replace(/[^a-z0-9_-]/gi, "");
  if (raw) return raw.slice(0, 10).toUpperCase();
  return category === "trades" ? "TRADE" : category === "signals" ? "SIGNAL" : category === "risk" ? "RISK" : "SYSTEM";
}

const NeuralConstellationBg = memo(function NeuralConstellationBg() {
  return (
    <div className="neural-constellation-bg" aria-hidden="true">
      <div className="neural-mesh-radial" />
      <svg
        className="neural-constellation-svg"
        viewBox="0 0 1000 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid slice"
      >
        <g className="neural-layer-deep">
          <line x1="60" y1="50" x2="180" y2="90" className="neural-edge-deep" />
          <line x1="180" y1="90" x2="250" y2="180" className="neural-edge-deep" />
          <line x1="250" y1="180" x2="340" y2="130" className="neural-edge-deep" />
          <line x1="340" y1="130" x2="470" y2="70" className="neural-edge-deep" />
          <line x1="470" y1="70" x2="550" y2="190" className="neural-edge-deep" />
          <line x1="550" y1="190" x2="630" y2="50" className="neural-edge-deep" />
          <line x1="630" y1="50" x2="710" y2="160" className="neural-edge-deep" />
          <line x1="710" y1="160" x2="800" y2="70" className="neural-edge-deep" />
          <line x1="800" y1="70" x2="860" y2="190" className="neural-edge-deep" />
          <line x1="860" y1="190" x2="950" y2="110" className="neural-edge-deep" />
          <line x1="340" y1="130" x2="180" y2="90" className="neural-edge-deep" />
          <line x1="710" y1="160" x2="860" y2="190" className="neural-edge-deep" />

          <circle cx="60" cy="50" r="1.5" className="neural-node-deep" />
          <circle cx="180" cy="90" r="1.8" className="neural-node-deep" />
          <circle cx="250" cy="180" r="1.4" className="neural-node-deep" />
          <circle cx="340" cy="130" r="1.6" className="neural-node-deep" />
          <circle cx="470" cy="70" r="1.5" className="neural-node-deep" />
          <circle cx="550" cy="190" r="1.4" className="neural-node-deep" />
          <circle cx="630" cy="50" r="1.7" className="neural-node-deep" />
          <circle cx="710" cy="160" r="1.5" className="neural-node-deep" />
          <circle cx="800" cy="70" r="1.8" className="neural-node-deep" />
          <circle cx="860" cy="190" r="1.4" className="neural-node-deep" />
          <circle cx="950" cy="110" r="1.6" className="neural-node-deep" />
        </g>

        <g className="neural-layer-active">
          <line x1="90" y1="85" x2="40" y2="160" className="neural-edge" />
          <line x1="90" y1="85" x2="130" y2="40" className="neural-edge" />
          <line x1="90" y1="85" x2="210" y2="140" className="neural-edge" />
          <line x1="130" y1="40" x2="210" y2="140" className="neural-edge" />
          <line x1="40" y1="160" x2="160" y2="220" className="neural-edge" />
          <line x1="160" y1="220" x2="210" y2="140" className="neural-edge" />
          <line x1="210" y1="140" x2="280" y2="90" className="neural-edge" />
          <line x1="210" y1="140" x2="300" y2="210" className="neural-edge" />
          <line x1="280" y1="90" x2="380" y2="80" className="neural-edge" />
          <line x1="300" y1="210" x2="380" y2="80" className="neural-edge" />
          <line x1="300" y1="210" x2="510" y2="160" className="neural-edge" />
          <line x1="380" y1="80" x2="430" y2="40" className="neural-edge" />
          <line x1="380" y1="80" x2="510" y2="160" className="neural-edge" />
          <line x1="430" y1="40" x2="510" y2="160" className="neural-edge" />
          <line x1="510" y1="160" x2="450" y2="230" className="neural-edge" />
          <line x1="510" y1="160" x2="580" y2="90" className="neural-edge" />
          <line x1="510" y1="160" x2="600" y2="220" className="neural-edge" />
          <line x1="580" y1="90" x2="670" y2="95" className="neural-edge" />
          <line x1="600" y1="220" x2="670" y2="95" className="neural-edge" />
          <line x1="670" y1="95" x2="740" y2="60" className="neural-edge" />
          <line x1="670" y1="95" x2="820" y2="150" className="neural-edge" />
          <line x1="740" y1="60" x2="820" y2="150" className="neural-edge" />
          <line x1="600" y1="220" x2="770" y2="230" className="neural-edge" />
          <line x1="770" y1="230" x2="820" y2="150" className="neural-edge" />
          <line x1="820" y1="150" x2="890" y2="220" className="neural-edge" />
          <line x1="820" y1="150" x2="920" y2="80" className="neural-edge" />
          <line x1="740" y1="60" x2="920" y2="80" className="neural-edge" />
          <line x1="920" y1="80" x2="960" y2="160" className="neural-edge" />
          <line x1="890" y1="220" x2="960" y2="160" className="neural-edge" />

          {/* Crosshair micro-targets */}
          <path d="M216,65 H224 M220,61 V69" className="neural-cross" />
          <path d="M496,255 H504 M500,251 V259" className="neural-cross" />
          <path d="M786,45 H794 M790,41 V49" className="neural-cross" />

          {/* Synaptic pulses */}
          <line x1="90" y1="85" x2="210" y2="140" className="synapse-pulse p1" />
          <line x1="210" y1="140" x2="380" y2="80" className="synapse-pulse p2" />
          <line x1="380" y1="80" x2="510" y2="160" className="synapse-pulse p3" />
          <line x1="510" y1="160" x2="670" y2="95" className="synapse-pulse p4" />
          <line x1="670" y1="95" x2="820" y2="150" className="synapse-pulse p5" />
          <line x1="820" y1="150" x2="920" y2="80" className="synapse-pulse p6" />
          <line x1="300" y1="210" x2="510" y2="160" className="synapse-pulse p7" />
          <line x1="510" y1="160" x2="600" y2="220" className="synapse-pulse p8" />

          {/* Satellite Nodes */}
          <circle cx="40" cy="160" r="2" className="neural-satellite" />
          <circle cx="130" cy="40" r="2.2" className="neural-satellite" />
          <circle cx="160" cy="220" r="1.8" className="neural-satellite" />
          <circle cx="280" cy="90" r="2" className="neural-satellite" />
          <circle cx="300" cy="210" r="2.2" className="neural-satellite" />
          <circle cx="430" cy="40" r="2" className="neural-satellite" />
          <circle cx="450" cy="230" r="2" className="neural-satellite" />
          <circle cx="580" cy="90" r="2.2" className="neural-satellite" />
          <circle cx="600" cy="220" r="2" className="neural-satellite" />
          <circle cx="740" cy="60" r="2.2" className="neural-satellite" />
          <circle cx="770" cy="230" r="1.8" className="neural-satellite" />
          <circle cx="890" cy="220" r="2.2" className="neural-satellite" />
          <circle cx="960" cy="160" r="2" className="neural-satellite" />

          {/* AI Hubs */}
          <g className="neural-hub h1" transform="translate(90, 85)">
            <circle cx="0" cy="0" r="7" className="neural-hub-ring" />
            <circle cx="0" cy="0" r="2.8" className="neural-hub-core" />
          </g>
          <g className="neural-hub h2" transform="translate(210, 140)">
            <circle cx="0" cy="0" r="7.5" className="neural-hub-ring" />
            <circle cx="0" cy="0" r="3" className="neural-hub-core" />
          </g>
          <g className="neural-hub h3" transform="translate(380, 80)">
            <circle cx="0" cy="0" r="6.5" className="neural-hub-ring" />
            <circle cx="0" cy="0" r="2.6" className="neural-hub-core" />
          </g>
          <g className="neural-hub h4" transform="translate(510, 160)">
            <circle cx="0" cy="0" r="9" className="neural-hub-ring main-brain" />
            <circle cx="0" cy="0" r="3.5" className="neural-hub-core main-brain" />
          </g>
          <g className="neural-hub h5" transform="translate(670, 95)">
            <circle cx="0" cy="0" r="7" className="neural-hub-ring" />
            <circle cx="0" cy="0" r="2.8" className="neural-hub-core" />
          </g>
          <g className="neural-hub h6" transform="translate(820, 150)">
            <circle cx="0" cy="0" r="7.5" className="neural-hub-ring" />
            <circle cx="0" cy="0" r="3" className="neural-hub-core" />
          </g>
          <g className="neural-hub h7" transform="translate(920, 80)">
            <circle cx="0" cy="0" r="6.5" className="neural-hub-ring" />
            <circle cx="0" cy="0" r="2.6" className="neural-hub-core" />
          </g>
        </g>
      </svg>
    </div>
  );
});

export function OverviewPage() {
  const { status, positions, summary, progress, account, decisions, logs, solPrice, loading, connected, refresh, applyStatus, historyError } = useDashboardData();
  const { hidePnl } = useHidePnl();
  const { fiatCurrency } = useFiatCurrency();
  const ledgerMode = ["live", "confirm"].includes(String(status?.mode || "").toLowerCase()) ? "live" : "paper";
  const fallbackNowMsRef = useRef(Date.now());
  const overviewChartRef = useRef<HTMLDivElement>(null);
  const dashboardNowMs = Number.isFinite(Date.parse(String(status?.now || "")))
    ? Date.parse(String(status?.now || ""))
    : fallbackNowMsRef.current;
  const [entryControlBusy, setEntryControlBusy] = useState(false);
  const [runnerMessage, setRunnerMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [acceptedOnly, setAcceptedOnly] = useState(false);
  const [terminalEvents, setTerminalEvents] = useState<TerminalEvent[]>([]);
  const [terminalFilter, setTerminalFilter] = useState<TerminalFilter>("all");
  const [terminalPaused, setTerminalPaused] = useState(false);
  const [pausedEvents, setPausedEvents] = useState<TerminalEvent[]>([]);
  const [terminalFollow, setTerminalFollow] = useState(true);
  const [terminalClearedAt, setTerminalClearedAt] = useState<number | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);
  const [tradeFilter, setTradeFilter] = useState<"all" | "100" | "50" | "25" | "10">("all");
  const [chartMode, setChartMode] = useState<"sol" | "pct">("sol");
  const effectiveChartMode: "sol" | "pct" = hidePnl ? "pct" : chartMode;
  const [summaryScope, setSummaryScope] = useState<OverviewDateScope>("today");
  const [summaryCustomDate, setSummaryCustomDate] = useState<string>("");
  const [summaryPopOpen, setSummaryPopOpen] = useState(false);
  const [summaryPopPos, setSummaryPopPos] = useState<{ top: number; left: number } | null>(null);
  const [scopedServerSummary, setScopedServerSummary] = useState<PaperSummary | null>(null);
  const [scopedSummaryLoading, setScopedSummaryLoading] = useState(false);
  const [scopedSummaryError, setScopedSummaryError] = useState<string | null>(null);
  const [summaryRefreshTick, setSummaryRefreshTick] = useState(0);
  const summaryRequestRef = useRef<{
    key: string;
    controller: AbortController;
    timeoutId: number;
    sequence: number;
  } | null>(null);
  const summaryRequestSequence = useRef(0);
  const summaryScopeKeyRef = useRef<string | null>(null);
  const [rollingSummaryNowMs, setRollingSummaryNowMs] = useState(() => dashboardNowMs);
  const todayDateKey = getWibDateKey(new Date(dashboardNowMs).toISOString());
  const yesterdayDateKey = getWibDateKey(new Date(dashboardNowMs - 86400000).toISOString());
  const summaryRangeIdentity = [
    summaryScope,
    summaryCustomDate,
    todayDateKey,
    yesterdayDateKey,
    summaryScope === "7d" ? String(rollingSummaryNowMs) : "",
  ].join("|");
  const scopedRange = useMemo(
    () => {
      if (summaryScope === "today") {
        const stableNow = new Date(`${todayDateKey}T12:00:00+07:00`).getTime();
        return summaryRangeForScope(summaryScope, summaryCustomDate, stableNow);
      }
      if (summaryScope === "yesterday") {
        const stableNow = new Date(`${todayDateKey}T12:00:00+07:00`).getTime();
        return summaryRangeForScope(summaryScope, summaryCustomDate, stableNow);
      }
      if (summaryScope === "7d") return summaryRangeForScope(summaryScope, summaryCustomDate, rollingSummaryNowMs);
      return summaryRangeForScope(summaryScope, summaryCustomDate, 0);
    },
    [summaryRangeIdentity, summaryScope, summaryCustomDate, todayDateKey, rollingSummaryNowMs],
  );

  useEffect(() => {
    if (!status?.now) return;
    if (summaryScope === "7d" && !summaryRequestRef.current) setRollingSummaryNowMs(dashboardNowMs);
    setSummaryRefreshTick((value) => value + 1);
  }, [dashboardNowMs, status?.now, summaryScope]);

  useEffect(() => {
    const key = scopedRange
      ? `${ledgerMode}|${scopedRange.fromMs}|${scopedRange.toMs}`
      : "";
    const scopeChanged = summaryScopeKeyRef.current !== key;
    summaryScopeKeyRef.current = key;

    if (!scopedRange) {
      if (summaryRequestRef.current) {
        window.clearTimeout(summaryRequestRef.current.timeoutId);
        summaryRequestRef.current.controller.abort();
      }
      summaryRequestRef.current = null;
      setScopedServerSummary(null);
      setScopedSummaryLoading(false);
      setScopedSummaryError(null);
      return;
    }
    if (summaryRequestRef.current?.key === key) return;

    if (summaryRequestRef.current) {
      window.clearTimeout(summaryRequestRef.current.timeoutId);
      summaryRequestRef.current.controller.abort();
    }
    summaryRequestRef.current = null;
    if (scopeChanged) setScopedServerSummary(null);
    setScopedSummaryLoading(true);
    setScopedSummaryError(null);

    const controller = new AbortController();
    const sequence = ++summaryRequestSequence.current;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SUMMARY_REQUEST_TIMEOUT_MS);
    const request = { key, controller, timeoutId, sequence };
    summaryRequestRef.current = request;

    void agentApi.summaryRange(scopedRange.fromMs, scopedRange.toMs, controller.signal)
      .then((next) => {
        if (controller.signal.aborted || summaryRequestRef.current?.sequence !== sequence) return;
        if (!summaryMatchesLedger(next, ledgerMode)) throw new Error("Summary ledger changed.");
        if (next.scope?.fromMs !== scopedRange.fromMs || next.scope?.toMs !== scopedRange.toMs) {
          throw new Error("Summary scope changed.");
        }
        setScopedServerSummary(next);
      })
      .catch(() => {
        if (summaryRequestRef.current?.sequence !== sequence) return;
        if (controller.signal.aborted && !timedOut) return;
        setScopedSummaryError("Scoped summary unavailable.");
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (summaryRequestRef.current?.sequence !== sequence) return;
        summaryRequestRef.current = null;
        setScopedSummaryLoading(false);
      });
  }, [ledgerMode, scopedRange, summaryRefreshTick]);

  useEffect(() => () => {
    const request = summaryRequestRef.current;
    if (!request) return;
    window.clearTimeout(request.timeoutId);
    request.controller.abort();
    summaryRequestRef.current = null;
  }, []);

  useEffect(() => {
    if (!summaryPopOpen) return;
    const handleWindowClick = () => {
      setSummaryPopOpen(false);
      setSummaryPopPos(null);
    };
    window.addEventListener("click", handleWindowClick);
    return () => window.removeEventListener("click", handleWindowClick);
  }, [summaryPopOpen]);

  const open = (positions?.positions || []).filter((position) => position.status.toUpperCase() === "OPEN");
  const runnerOnline = status
    ? (status.runnerRunning ?? status.running ?? status.status?.toUpperCase() !== "STOPPED")
    : false;
  const entriesEnabled = status
    ? (status.entriesEnabled ?? status.status?.toUpperCase() === "RUNNING")
    : false;
  const entrySearchActive = status?.entrySearchActive ?? entriesEnabled;
  const entryGateState = resolveEntryGateState({
    runnerOnline,
    entriesEnabled,
    entrySearchActive,
    entryGate: status?.entryGate,
  });
  const entryGateBlocked = entryGateState === "blocked";
  const entryGateReason = entryGateBlocked ? entryGateReasonLabel(status?.entryGate?.reason) : null;
  const entryState = {
    offline: "Agent Offline",
    paused: "Entries Paused",
    blocked: "Entries Blocked",
    monitor: "Monitor Priority",
    active: "Entry Search Active",
  }[entryGateState];
  const entryBadgeLabel = {
    offline: "BOT OFFLINE",
    paused: "ENTRIES PAUSED",
    blocked: "ENTRY BLOCKED",
    monitor: "MONITOR PRIORITY",
    active: "ENTRIES ON",
  }[entryGateState];
  const entryBadgeTone = entryGateState === "active" ? "green" : entryGateState === "blocked" || entryGateState === "offline" ? "red" : "amber";

  const isLive = ledgerMode === "live";
  const equityCardLabel = isLive ? "LIVE WALLET" : "PAPER EQUITY";
  const equityCardValue = (isLive && (status?.liveWalletBalanceSol != null || account?.liveWalletBalanceSol != null))
    ? (status?.liveWalletBalanceSol ?? account?.liveWalletBalanceSol)
    : account?.totalEquitySol;
  const openCountLabel = isLive
    ? `${summary?.openCount || 0} open live`
    : `${summary?.openCount || 0} open paper`;

  const availableTradeDates = useMemo(() => {
    const map = new Map<string, { dateKey: string; label: string; count: number }>();
    for (const pos of positions?.positions || []) {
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
  }, [positions]);

  const summaryScopeLabel = useMemo(() => {
    if (summaryScope === "all") return "All Time";
    if (summaryScope === "today") return "Today";
    if (summaryScope === "yesterday") return "Yesterday";
    if (summaryScope === "7d") return "Last 7D";
    if (summaryScope === "custom") {
      if (!summaryCustomDate) return "Custom Date";
      const found = availableTradeDates.find((item) => item.dateKey === summaryCustomDate);
      return found ? found.label : summaryCustomDate;
    }
    return "All Time";
  }, [summaryScope, summaryCustomDate, availableTradeDates]);

  const scopedPositions = useMemo(() => {
    const raw = positions?.positions || [];
    if (summaryScope === "all") return raw;
    if (!scopedRange) return [];
    return raw.filter((pos) => {
      const ms = new Date(pos.closedAt || pos.openedAt || 0).getTime();
      return ms >= scopedRange.fromMs && ms < scopedRange.toMs;
    });
  }, [positions, scopedRange, summaryScope]);

  const scopedSummary = useMemo(() => {
    const candidate = summaryScope === "all" ? summary : scopedServerSummary;
    if ((candidate?.mode ?? candidate?.account?.mode) !== ledgerMode) return null;
    if (summaryScope === "all") return candidate;
    if (
      scopedRange
      && scopedServerSummary?.scope?.fromMs === scopedRange.fromMs
      && scopedServerSummary?.scope?.toMs === scopedRange.toMs
    ) return scopedServerSummary;
    return null;
  }, [ledgerMode, scopedRange, scopedServerSummary, summary, summaryScope]);

  const hasClosedRows = Boolean((positions?.positions || []).some((position) => ["CLOSED", "EXPIRED"].includes(String(position.status).toUpperCase())));
  const historyRowsPending = !positions || ((positions.closed || 0) > 0 && !hasClosedRows && !historyError);
  const historyRowsUnavailable = Boolean(historyError && (positions?.closed || 0) > 0 && !hasClosedRows);
  const scopedSummaryReady = Boolean(scopedSummary) && !historyRowsPending && !historyRowsUnavailable;

  const chartData = useMemo(() => {
    if (!scopedSummaryReady) return [];
    const sorted = scopedPositions
      .filter((trade) => positionEntryState(trade).filled && isValued(trade))
      .sort((a, b) => new Date(a.openedAt || 0).getTime() - new Date(b.openedAt || 0).getTime());
    
    if (sorted.length === 0) {
      return [];
    }

    const sliceCount = tradeFilter === "all" ? 0 : Number(tradeFilter);
    const list = sliceCount > 0 ? sorted.slice(-sliceCount) : sorted;
    
    let currentPnlSol = 0;
    let currentPnlPct = 0;
    const startIndex = sliceCount > 0 ? Math.max(0, sorted.length - sliceCount) : 0;

    return list.map((trade, index) => {
      const tradePnlPct = Number(trade.pnlPct);
      const tradePnlSol = Number(trade.pnlSol);

      currentPnlSol += tradePnlSol;
      currentPnlPct += tradePnlPct;

      const timeLabel = trade.closedAt || trade.openedAt
        ? clock(trade.closedAt || trade.openedAt)
        : `#${startIndex + index + 1}`;

      return {
        label: summaryScope === "all" ? `#${startIndex + index + 1}` : timeLabel,
        tokenName: trade.name,
        value: effectiveChartMode === "pct" ? currentPnlPct : currentPnlSol,
        tradePnl: tradePnlSol,
        tradePnlPct: tradePnlPct,
        status: trade.status.toUpperCase(),
        index: startIndex + index + 1,
        metricMode: effectiveChartMode,
      };
    });
  }, [scopedPositions, tradeFilter, effectiveChartMode, scopedSummaryReady, summaryScope]);

  const chartValues = chartData.map((point) => Number(point.value)).filter((val) => !isNaN(val));
  const chartMin = chartValues.length ? Math.min(...chartValues) : 0;
  const chartMax = chartValues.length ? Math.max(...chartValues) : 0.01;
  const chartRange = chartMax - chartMin;
  const chartPadding = chartRange > 0.00001 ? chartRange * 0.12 : (effectiveChartMode === "pct" ? 5 : 0.005);
  const totalPnl = scopedSummary?.totalPnlSol ?? null;
  const roi = scopedSummary?.roiPct ?? null;
  const avgPnlPct = scopedSummary?.avgPnlPct ?? null;
  const accountValuationNotice = !isLive ? summaryValuationLabel(account) : null;
  const summaryValuationNotice = summaryValuationLabel(summary);
  const scopedValuationNotice = summaryValuationLabel(scopedSummary);
  const executionEvidence = account?.executionEvidence;
  const sourceSizeSol = Number(executionEvidence?.sourceSizeSol);
  const requestedSizeSol = Number(executionEvidence?.requestedSizeSol);
  const paperAvailableSol = status?.entryGate?.availableSol ?? account?.currentBalanceSol;
  const paperLockedRentSol = status?.entryGate?.lockedRentSol ?? account?.lockedRentSol;
  const paperRequiredEntrySol = status?.entryGate?.requiredSol;
  const availSolNum = Math.max(0, Number(paperAvailableSol) || 0);
  const lockedRentSolNum = Math.max(0, Number(paperLockedRentSol) || 0);
  const totalFundsSol = availSolNum + lockedRentSolNum;
  const spendableRatioPct = totalFundsSol > 0 ? Math.min(100, Math.max(0, Math.round((availSolNum / totalFundsSol) * 100))) : 0;
  const rentUnknownCount = account?.paperRentEvidenceInvalid;
  const progressPct = Number(progress?.progressPct || 0);
  const filteredDecisions = (decisions?.decisions || []).filter((decision) => !acceptedOnly || decision.tone === "accepted");

  const incomingTerminalEvents = useMemo<TerminalEvent[]>(() => {
    const events: TerminalEvent[] = [];
    const apiInstance = String(status?.apiPid || "api");

    for (const [index, line] of (logs?.lines || []).entries()) {
      const atMs = eventTime(line.at || line.time, Number(line.atMs) || Date.now());
      const at = line.at || new Date(atMs).toISOString();
      const message = text(line.message || line.raw, "Runtime event");
      const category = terminalCategory(line.type || line.level, message);
      events.push({
        id: `runtime-${apiInstance}-${String(line.id ?? `${atMs}-${index}`)}`,
        at,
        atMs,
        category,
        label: terminalLabel(line.type || line.level, category),
        message,
        tone: terminalTone(category, line.type || line.level, message),
      });
    }

    for (const decision of decisions?.decisions || []) {
      const atMs = eventTime(decision.ts);
      const category: TerminalCategory = decision.tone === "accepted"
        ? "trades"
        : decision.tone === "rejected" || decision.tone === "risk"
          ? "risk"
          : "signals";
      const tokenName = decision.token_name || decision.token || "token";
      const message = decision.tone === "accepted"
        ? `Opened ${tokenName} · ${decision.reason || decision.summary || "entry approved"}`
        : `${decision.summary || tokenName} · ${decision.reason || "decision recorded"}`;
      events.push({
        id: `decision-${decision.id}`,
        at: decision.ts,
        atMs,
        category,
        label: decision.tone === "accepted" ? "ENTRY" : decision.tone === "rejected" ? "REJECT" : decision.tone === "risk" ? "RISK" : "SIGNAL",
        message,
        tone: terminalTone(category, decision.tone, message),
      });
    }

    for (const position of positions?.positions || []) {
      const openedAtMs = eventTime(position.openedAt, 0);
      if (openedAtMs > 0) {
        events.push({
          id: `position-${position.id}-opened`,
          at: position.openedAt || new Date(openedAtMs).toISOString(),
          atMs: openedAtMs,
          category: "trades",
          label: "ENTRY",
          message: `${position.name} opened · ${sol(position.deployAmountSol)} deployed @ ${position.entryMcap ? `$${Math.round(position.entryMcap).toLocaleString("en-US")} MCap` : "market"}`,
          tone: "success",
        });
      }

      if (String(position.status).toUpperCase() === "OPEN" && position.lastCheckedAt) {
        const checkedAtMs = eventTime(position.lastCheckedAt);
        const monitorPnlSol = finiteNumber(position.pnlSol);
        const monitorPnlPct = finiteNumber(position.pnlPct);
        events.push({
          id: `position-${position.id}-monitor-${checkedAtMs}`,
          at: position.lastCheckedAt,
          atMs: checkedAtMs,
          category: "trades",
          label: "MONITOR",
          message: `${position.name} OPEN · PnL ${monitorPnlSol == null ? valuationLabel(position) : `${sol(monitorPnlSol, true)} (${monitorPnlPct == null ? valuationLabel(position) : pct(monitorPnlPct, true)})`} · risk ${Math.round(Number(position.riskScore || 0))}%`,
          tone: monitorPnlSol != null && monitorPnlSol < 0 ? "warning" : "info",
        });
      }

      if (String(position.status).toUpperCase() === "CLOSED" && position.closedAt) {
        const closedAtMs = eventTime(position.closedAt);
        const closedPnlSol = finiteNumber(position.pnlSol);
        const closedPnlPct = finiteNumber(position.pnlPct);
        events.push({
          id: `position-${position.id}-closed`,
          at: position.closedAt,
          atMs: closedAtMs,
          category: "trades",
          label: "EXIT",
          message: `${position.name} closed · ${text(position.exitDisplayLabel || position.exitReason, "exit")} · PnL ${closedPnlSol == null ? "—" : sol(closedPnlSol, true)} (${closedPnlPct == null ? "—" : pct(closedPnlPct, true)})`,
          tone: closedPnlSol == null || closedPnlSol >= 0 ? "success" : "danger",
        });
      }
    }

    if (status?.now) {
      const atMs = eventTime(status.now);
      events.push({
        id: `heartbeat-${status.now}`,
        at: status.now,
        atMs,
        category: "system",
        label: runnerOnline ? "HEARTBEAT" : "OFFLINE",
        message: runnerOnline
          ? `Runner PID ${status.pid || "—"} online · entries ${entrySearchActive ? "active" : entriesEnabled ? "yielding" : "paused"} · ${status.counts?.open || 0} open position${status.counts?.open === 1 ? "" : "s"}`
          : "Runner offline · dashboard API remains available",
        tone: runnerOnline ? "success" : "danger",
      });
    }

    return events;
  }, [decisions, entriesEnabled, entrySearchActive, logs, positions, runnerOnline, status]);

  useEffect(() => {
    setTerminalEvents((current) => {
      const merged = new Map(current.map((event) => [event.id, event]));
      for (const event of incomingTerminalEvents) merged.set(event.id, event);
      return [...merged.values()].sort((a, b) => a.atMs - b.atMs).slice(-250);
    });
  }, [incomingTerminalEvents]);

  const visibleTerminalEvents = useMemo(() => {
    const source = terminalPaused ? pausedEvents : terminalEvents;
    return source.filter((event) =>
      (terminalFilter === "all" || event.category === terminalFilter)
      && (terminalClearedAt == null || event.atMs > terminalClearedAt)
    ).slice(-80);
  }, [pausedEvents, terminalClearedAt, terminalEvents, terminalFilter, terminalPaused]);

  useEffect(() => {
    if (!terminalFollow || terminalPaused || !terminalRef.current) return;
    terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
  }, [terminalFollow, terminalPaused, visibleTerminalEvents]);

  const toggleTerminalPause = () => {
    if (!terminalPaused) setPausedEvents(terminalEvents);
    setTerminalPaused((value) => !value);
  };

  const toggleEntries = async () => {
    if (!runnerOnline) return;
    setEntryControlBusy(true);
    setRunnerMessage(null);
    try {
      const result = entriesEnabled ? await agentApi.pause() : await agentApi.resume();
      setRunnerMessage({
        text: result.message || (entriesEnabled
          ? "New entries paused. Open positions remain monitored."
          : "Entry search resumed."),
        error: false,
      });
      applyStatus(result);
      await refresh();
    } catch (error) {
      setRunnerMessage({ text: error instanceof Error ? error.message : "Entry control failed.", error: true });
    } finally {
      setEntryControlBusy(false);
    }
  };

  return (
    <>
      <header className="cyber-cockpit-header page-header-card">
        <div className="cyber-header-main">
          <div className="cyber-kicker-strip">
            <span className="cyber-kicker-tag">// LUMYN</span>
            <span className="cyber-kicker-divider">/</span>
            <span className="cyber-kicker-tag">SOLANA MAINNET</span>
            <span className="cyber-kicker-divider">/</span>
            <span className="cyber-kicker-tag text-cyan">SYSTEM v2.4</span>
          </div>
          <div className="cyber-title-row">
            <h1>
              <span className="cyber-title-dot" />
              TRADING OVERVIEW
            </h1>
            <span className="cyber-mode-badge">{isLive ? "LIVE EXECUTION" : "PAPER TRADING"}</span>
          </div>
          <p className="cyber-description">
            Market signals, portfolio performance, and agent activity.
          </p>
        </div>
        <PageHeaderStatus />
      </header>

      <div className="overview-primary">
        {/* 1. RUNNER / ENGINE CONTROLLER */}
        {/* 1. RUNNER / ENGINE CONTROLLER - EVOLVED CYBER CHASSIS */}
        <Panel className="runner-panel quantum-panel">
          {/* Tactical Hardware Bezel Header */}
          <div className="chassis-bezel" aria-hidden="true">
            <div className="chassis-bezel-left">
              <span className="chassis-serial">// UNIT:ENG-DAEMON-01</span>
              <span className="chassis-rev">REV.2026.4</span>
            </div>
            <div className="chassis-vent-grill">
              <span /><span /><span /><span /><span /><span />
            </div>
            <div className="chassis-status-leds">
              <span className={`chassis-led ${runnerOnline ? "led-green" : "led-off"}`} title="PWR" />
              <span className={`chassis-led ${entryGateState === "active" ? "led-cyan" : "led-amber"}`} title="GATE" />
              <span className="chassis-led led-pulse" title="SYNC" />
            </div>
          </div>

          {/* Tactical Corner Brackets */}
          <span className="chassis-bracket bracket-tl" aria-hidden="true" />
          <span className="chassis-bracket bracket-tr" aria-hidden="true" />
          <span className="chassis-bracket bracket-bl" aria-hidden="true" />
          <span className="chassis-bracket bracket-br" aria-hidden="true" />

          {/* Heading */}
          <div className="runner-heading">
            <div className="runner-heading-content">
              <span className="runner-kicker">
                <i className={`kicker-dot ${entryGateState === "active" ? "active" : ""}`} />
                <Activity size={11} className="runner-kicker-icon" />
                ENGINE CONTROLLER
                <span className="kicker-core-tag">CORE-ALPHA</span>
              </span>
              <h2>{entryState}</h2>
              <p>{entryGateBlocked ? `New entries blocked: ${entryGateReason}.` : "Pause or resume new entries without stopping open-position monitoring."}</p>
            </div>
            <Badge tone={entryBadgeTone}>
              <CirclePower />
              {entryBadgeLabel}
            </Badge>
          </div>

          {/* Telemetry Matrix (4 Pods) */}
          <div className="runner-metrics telemetry-matrix">
            <div className="metric-pod" data-index="M-01">
              <div className="metric-pod-head">
                <span>{equityCardLabel}</span>
                <small className="pod-tag">M-01</small>
              </div>
              <b className="text-cyan">{equityCardValue == null ? (accountValuationNotice || "—") : hidePnl ? MASKED_SOL : <AnimatedValue value={equityCardValue} format={(v) => sol(v)} flash={false} />}</b>
              <small>{isLive ? "available on-chain SOL" : accountValuationNotice || `ROI ${account?.roiPct == null ? "—" : pct(account.roiPct, true)}`}</small>
              <div className="pod-laser-trace trace-cyan" />
            </div>
            <div className="metric-pod" data-index="M-02">
              <div className="metric-pod-head">
                <span>RESERVED</span>
                <small className="pod-tag">M-02</small>
              </div>
              <b>{hidePnl && (account?.reservedSol ?? summary?.openDeploySol) != null ? MASKED_SOL : <AnimatedValue value={account?.reservedSol ?? summary?.openDeploySol} format={(v) => sol(v)} flash={false} />}</b>
              <small>{openCountLabel}</small>
              <div className="pod-laser-trace trace-blue" />
            </div>
            <div className="metric-pod" data-index="M-03">
              <div className="metric-pod-head">
                <span>UNREALIZED</span>
                <small className="pod-tag">M-03</small>
              </div>
              <b className={summary?.unrealizedPnlSol == null ? "text-warning" : summary.unrealizedPnlSol >= 0 ? "text-positive" : "text-negative"}>
                {summary?.unrealizedPnlSol == null ? (summaryValuationNotice || "Valuasi belum lengkap") : hidePnl ? MASKED_SOL : <AnimatedValue value={summary.unrealizedPnlSol} format={(v) => sol(v, true)} />}
              </b>
              <small>{summaryValuationNotice || "live open PnL"}</small>
              <div className={`pod-laser-trace ${summary?.unrealizedPnlSol == null || summaryValuationNotice ? "trace-amber" : Number(summary.unrealizedPnlSol) >= 0 ? "trace-green" : "trace-red"}`} />
            </div>
            <div className="metric-pod" data-index="M-04">
              <div className="metric-pod-head">
                <span>REALIZED</span>
                <small className="pod-tag">M-04</small>
              </div>
              <b className={Number(summary?.realizedPnlSol || 0) >= 0 ? "text-positive" : "text-negative"}>
                {hidePnl ? MASKED_SOL : <AnimatedValue value={summary?.realizedPnlSol} format={(v) => sol(v, true)} />}
              </b>
              <small>{summary?.closedCount || 0} closed</small>
              <div className={`pod-laser-trace ${Number(summary?.realizedPnlSol || 0) >= 0 ? "trace-green" : "trace-red"}`} />
            </div>
          </div>

          {/* Capital Allocation Gate (Segmented Fuel/Capacitor Cell) */}
          {!isLive && (
            <div className="paper-funds-card paper-funds-strip cyber-funds-bay" aria-label="Paper entry funds gate view">
              <div className="paper-funds-header">
                <div className="paper-funds-title">
                  <span className="paper-funds-tag">// CAPITAL ALLOCATION GATE</span>
                  <div className="paper-funds-ratio-badge">
                    <span className="ratio-badge-val">{spendableRatioPct}%</span>
                    <span className="ratio-badge-lbl">LIQUID</span>
                  </div>
                </div>
              </div>
              <div className="paper-funds-meter-chassis" title={`Spendable ratio: ${spendableRatioPct}%`}>
                <div className="meter-grid-segments" aria-hidden="true">
                  {Array.from({ length: 16 }).map((_, i) => {
                    const isLit = spendableRatioPct >= ((i + 1) / 16) * 100 - 3;
                    return <div key={i} className={`meter-tick ${isLit ? "is-lit" : "is-off"}`} />;
                  })}
                </div>
                <div
                  className="paper-funds-bar-fill"
                  style={{ width: `${spendableRatioPct}%` }}
                />
              </div>
              <div className="paper-funds-grid">
                <div className="paper-funds-cell paper-funds-item">
                  <div className="cell-corner-notch" />
                  <span className="paper-funds-cell-label">AVAILABLE BALANCE</span>
                  <b className="paper-funds-cell-value text-cyan">{solOrDash(paperAvailableSol, hidePnl)}</b>
                  <small className="paper-funds-cell-sub">spendable SOL</small>
                </div>
                <div className="paper-funds-cell paper-funds-item">
                  <div className="cell-corner-notch" />
                  <span className="paper-funds-cell-label">RENT LOCKED</span>
                  <b className="paper-funds-cell-value text-amber">{solOrDash(paperLockedRentSol, hidePnl)}</b>
                  <small className="paper-funds-cell-sub">paper rent</small>
                </div>
                <div className="paper-funds-cell paper-funds-item">
                  <div className="cell-corner-notch" />
                  <span className="paper-funds-cell-label">REQUIRED ENTRY</span>
                  <b className="paper-funds-cell-value">{solOrDash(paperRequiredEntrySol, hidePnl)}</b>
                  <small className="paper-funds-cell-sub">minimum balance</small>
                </div>
              </div>
            </div>
          )}

          {/* Master Cyber Command Switch */}
          <div className="runner-actions">
            <button
              type="button"
              className={`runner-command-btn runner-command-switch ${entriesEnabled ? "is-active" : "is-paused"} ${!runnerOnline ? "is-offline" : ""}`}
              onClick={() => void toggleEntries()}
              disabled={entryControlBusy || !runnerOnline}
            >
              <div className="switch-hazard-stripe" aria-hidden="true" />
              <div className="runner-command-icon switch-reactor-core">
                {entryControlBusy ? (
                  <RefreshCw className="spin" size={16} />
                ) : entriesEnabled ? (
                  <Pause size={16} />
                ) : (
                  <Play size={16} />
                )}
              </div>
              <div className="runner-command-body switch-telemetry-body">
                <div className="switch-subsystem-tag">
                  {entriesEnabled ? "[ RUNTIME ARMED // DAEMON RUNNING ]" : "[ DISARMED // SCANNER STANDBY ]"}
                </div>
                <div className="runner-command-label switch-main-label">
                  {entryControlBusy
                    ? (entriesEnabled ? "PAUSING ENTRY QUEUE…" : "RESUMING ENTRY SCANNER…")
                    : !runnerOnline
                      ? "ENGINE OFFLINE"
                      : entriesEnabled
                        ? "STOP NEW ENTRIES"
                        : "RESUME ENTRY SCANNER"}
                </div>
                <div className="runner-command-hint switch-hint-line">
                  {!runnerOnline
                    ? "Run npm start in project terminal"
                    : entriesEnabled
                      ? "Positions monitored • Entry queue paused"
                      : "Auto-scan active • High convexity entry enabled"}
                </div>
              </div>
              <div className="runner-command-badge switch-indicator-cluster">
                <span className={`runner-command-chip ${entriesEnabled ? "chip-active" : "chip-paused"}`}>
                  <i className="chip-beacon" />
                  {entriesEnabled ? "ARMED" : "STANDBY"}
                </span>
              </div>
            </button>
          </div>

          {/* Paper Accounting Accordion (Avionics Maintenance Bay) */}
          {!isLive && account?.mode === "paper" && (
            <details className="runner-accounting cyber-avionics-bay">
              <summary>
                <span className="runner-accounting-heading">
                  <Database size={13} className="runner-accounting-icon" />
                  <span>Paper Accounting Telemetry</span>
                  <span className="runner-audit-badge">DIAG-BAY</span>
                </span>
                <ChevronDown size={14} className="runner-chevron-icon" aria-hidden="true" />
              </summary>
              <div className="runner-accounting-grid">
                <div className="accounting-section-header">
                  <span className="section-bullet">▶</span>
                  <span>ORDER SIZING &amp; TARGETS</span>
                </div>
                <div className="accounting-row">
                  <span>Calibration Source Size</span>
                  <b>{Number.isFinite(sourceSizeSol) ? displaySol(sourceSizeSol, hidePnl) : "—"}</b>
                </div>
                <div className="accounting-row">
                  <span>Current Requested Size</span>
                  <b className="text-cyan">{Number.isFinite(requestedSizeSol) ? displaySol(requestedSizeSol, hidePnl) : "—"}</b>
                </div>

                <div className="accounting-section-header">
                  <span className="section-bullet">▶</span>
                  <span>CAPITAL &amp; RENT RESERVES</span>
                </div>
                <div className="accounting-row">
                  <span>Account Available</span>
                  <b>{account?.currentBalanceSol == null ? "—" : displaySol(account.currentBalanceSol, hidePnl)}</b>
                </div>
                <div className="accounting-row">
                  <span>Rent Locked</span>
                  <b className="text-amber">{account?.lockedRentSol == null ? "—" : displaySol(account.lockedRentSol, hidePnl)}</b>
                </div>
                <div className="accounting-row">
                  <span>Reserved Rent</span>
                  <b>{account?.reservedRentSol == null ? "—" : displaySol(account.reservedRentSol, hidePnl)}</b>
                </div>
                <div className="accounting-row">
                  <span>Recoverable Rent Estimate</span>
                  <b className="text-green">{account?.recoverableRentSol == null ? "—" : displaySol(account.recoverableRentSol, hidePnl)}</b>
                </div>

                <div className="accounting-section-header">
                  <span className="section-bullet">▶</span>
                  <span>INVENTORY &amp; INTEGRITY</span>
                </div>
                <div className="accounting-row">
                  <span>Unknown Inventory</span>
                  <b>{account.unknownValuationSol == null ? "—" : displaySol(account.unknownValuationSol, hidePnl)}</b>
                </div>
                <div className="accounting-row">
                  <span>Reference Inventory</span>
                  <b>{account.estimatedReservedSol == null ? "—" : displaySol(account.estimatedReservedSol, hidePnl)}</b>
                </div>
                <div className="accounting-row">
                  <span>Invalid Rent Records</span>
                  <b className={Number(rentUnknownCount || 0) > 0 ? "text-negative" : ""}>
                    {rentUnknownCount == null ? "—" : rentUnknownCount}
                  </b>
                </div>
              </div>
            </details>
          )}

          {/* Foot Status Bar */}
          <p className={`runner-foot ${entryGateState === "active" ? "online" : ""} ${entryGateBlocked ? "blocked" : ""} ${runnerMessage?.error ? "error" : ""}`}>
            <span className="runner-foot-dot" />
            <span className="runner-foot-text">
              {runnerMessage?.text || (entryGateState === "offline"
                ? "Bot offline — run npm start from the project terminal."
                : entryGateState === "paused"
                  ? "New entries stopped; open positions are still monitored."
                  : entryGateState === "blocked"
                    ? `Entries blocked: ${entryGateReason}. Open positions remain monitored.`
                    : entryGateState === "active"
                      ? "Bot online: searching entries and monitoring open positions."
                      : "Entry search yielding while degraded position monitor gets priority.")}
            </span>
          </p>
          <div className="runner-decoration" aria-hidden="true" />
        </Panel>

        {/* 2. PERFORMANCE TELEMETRY MATRIX (Hero Chart) */}
        <Panel
          className="performance-panel quantum-panel"
          title="NET PNL TELEMETRY"
          icon={<TrendingUp size={17} />}
          action={
            <div className="performance-header-actions">
              <div className="chart-unit-toggle">
                <button
                  type="button"
                  className={effectiveChartMode === "sol" ? "active" : ""}
                  onClick={() => setChartMode("sol")}
                  disabled={hidePnl}
                  title={hidePnl ? "Hide PnL aktif — menampilkan % ROI" : undefined}
                >
                  SOL
                </button>
                <button
                  type="button"
                  className={effectiveChartMode === "pct" ? "active" : ""}
                  onClick={() => setChartMode("pct")}
                >
                  % ROI
                </button>
              </div>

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
                    const width = Math.min(270, window.innerWidth - 24);
                    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
                    const popoverHeight = 330;
                    const top = rect.bottom + 6 + popoverHeight <= window.innerHeight
                      ? rect.bottom + 6
                      : Math.max(12, rect.top - popoverHeight - 6);
                    setSummaryPopPos({ top, left });
                    setSummaryPopOpen(true);
                  }}
                >
                  <CalendarDays size={12} />
                  <span>{summaryScopeLabel}</span>
                  {summaryScope !== "all" ? <span className="summary-filter-badge">{scopedPositions.length}</span> : null}
                  <ChevronDown size={11} className={summaryPopOpen ? "chevron-rotated" : ""} />
                </button>

                {summaryPopOpen && summaryPopPos
                  ? createPortal(
                      <div
                        className="history-summary-popover history-summary-popover-portal"
                        role="dialog"
                        aria-label="Filter overview performance"
                        style={summaryPopPos}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="summary-popover-header">
                          <span>Performance Date Scope</span>
                          {summaryScope !== "all" ? (
                            <button
                              type="button"
                              className="summary-popover-reset"
                              onClick={() => {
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
                                if (val === "7d") setRollingSummaryNowMs(dashboardNowMs);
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
                            onChange={(e) => {
                              const val = e.target.value;
                              setSummaryCustomDate(val);
                              if (val) {
                                setSummaryScope("custom");
                                setSummaryPopOpen(false);
                              }
                            }}
                          />
                        </div>
                      </div>,
                      document.body
                    )
                  : null}
              </div>
            </div>
          }
        >
          <div className="performance-body neural-constellation-panel">
            <NeuralConstellationBg />
            <div className="performance-hero-row">
              <div className="performance-hero-metric">
                <span className="performance-hero-label">
                  {effectiveChartMode === "pct" ? "Cumulative Return" : "Cumulative Net PnL"}
                  {summaryScope !== "all" ? <b className="chart-scope-tag"> · {summaryScopeLabel}</b> : null}
                </span>
                <div className="performance-hero-val-group">
                  <strong className={`performance-hero-val ${totalPnl == null ? "text-muted" : totalPnl >= 0 ? "text-positive" : "text-negative"}`}>
                    {effectiveChartMode === "pct"
                      ? (roi == null ? "—" : <AnimatedValue value={roi} format={(v) => pct(v, true)} />)
                      : (totalPnl == null ? "—" : hidePnl ? MASKED_SOL : <AnimatedValue value={totalPnl} format={(v) => sol(v, true)} />)}
                  </strong>
                  <div className="performance-hero-sub">
                    {effectiveChartMode === "pct" ? (
                      <>
                        <b className={totalPnl != null && totalPnl >= 0 ? "text-positive" : totalPnl != null ? "text-negative" : ""}>
                          {totalPnl == null ? "—" : displaySol(totalPnl, hidePnl, true)}
                        </b>
                        <i className={totalPnl != null && totalPnl >= 0 ? "text-positive" : totalPnl != null ? "text-negative" : ""}>
                          {totalPnl == null ? "—" : `≈ ${displayFiat(totalPnl, solPrice, fiatCurrency, hidePnl, true)}`}
                        </i>
                      </>
                    ) : (
                      <>
                        <b className={roi != null && roi >= 0 ? "text-positive" : roi != null ? "text-negative" : ""}>
                          {roi == null ? "—" : pct(roi, true)}
                        </b>
                        <i className={totalPnl != null && totalPnl >= 0 ? "text-positive" : totalPnl != null ? "text-negative" : ""}>
                          {totalPnl == null ? "—" : `≈ ${displayFiat(totalPnl, solPrice, fiatCurrency, hidePnl, true)}`}
                        </i>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="chart-filter-tabs">
                {(["10", "25", "50", "100", "all"] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={`chart-filter-tab ${tradeFilter === val ? "active" : ""}`}
                    onClick={() => setTradeFilter(val)}
                  >
                    {val === "all" ? "ALL" : val}
                  </button>
                ))}
              </div>
            </div>

            <div ref={overviewChartRef} className="chart-wrap overview-chart">
              {(() => {
                const isPositive = (effectiveChartMode === "pct" ? (roi ?? 0) : (totalPnl ?? 0)) >= 0;
                const chartStroke = isPositive ? "#00E676" : "#FF3B30";
                return chartData.length > 0 ? (
                  <Suspense fallback={null}>
                    <OverviewChart data={chartData} min={chartMin} max={chartMax} padding={chartPadding} stroke={chartStroke} tooltip={<CustomTooltip hidePnl={hidePnl} anchorRef={overviewChartRef} />} />
                  </Suspense>
                ) : (
                  <div className={`chart-state-note ${scopedSummaryError || historyRowsUnavailable ? "error" : scopedSummaryLoading || historyRowsPending ? "loading" : ""}`} role={scopedSummaryError || historyRowsUnavailable ? "alert" : "status"}>
                    {scopedSummaryError || (historyRowsUnavailable ? "Trade history unavailable." : historyRowsPending ? "Loading trade history…" : scopedSummaryLoading ? "Loading summary…" : scopedValuationNotice || "No valued trades available.")}
                  </div>
                );
              })()}
            </div>
            <p className="performance-note">Trade PnL chart excludes unavailable valuations; summary includes failed fees{scopedSummary?.failedExecutionExpensesSol == null ? "." : `: ${displaySol(scopedSummary.failedExecutionExpensesSol, hidePnl)}.`}{scopedValuationNotice ? ` ${scopedValuationNotice}.` : ""}</p>

            <div className="chart-footer-metrics">
              <span>BEST TOKEN <b>{scopedSummary?.bestPosition?.name || "—"} <i className="text-positive">{scopedSummary?.bestPosition?.pnlPct == null ? "" : pct(scopedSummary.bestPosition.pnlPct, true)}</i></b></span>
              <span>WORST TOKEN <b>{scopedSummary?.worstPosition?.name || "—"} <i className="text-negative">{scopedSummary?.worstPosition?.pnlPct == null ? "" : pct(scopedSummary.worstPosition.pnlPct, true)}</i></b></span>
              <span>CLOSED TRADES <b>{scopedSummary?.closedCount == null ? "—" : scopedSummary.closedCount} <i className="text-muted">{scopedSummary ? `(${scopedSummary.winCount}W / ${scopedSummary.lossCount}L)` : ""}</i></b></span>
              <span>WIN RATE <b>{scopedSummary?.winRatePct == null ? "—" : pct(scopedSummary.winRatePct)}</b></span>
            </div>
          </div>
        </Panel>

        {/* 3. NEURAL DECISION STREAM */}
        <Panel
          className="decision-panel quantum-panel"
          title="NEURAL DECISION FEED"
          icon={<BrainCircuit size={18} />}
          action={
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button className={`filter-button ${acceptedOnly ? "active" : ""}`} onClick={() => setAcceptedOnly((value) => !value)}>
                <Filter size={13} />
                <span>Filter</span>
              </button>
              <a className="panel-header-link" href="#/signals">
                View feed →
              </a>
            </div>
          }
        >
          <div className="decision-list">
            {filteredDecisions.slice(0, 10).map((decision) => {
              const tone = decision.tone === "accepted" ? "green" : decision.tone === "rejected" ? "red" : decision.tone === "risk" ? "amber" : "violet";
              const label = decision.tone === "accepted" ? "ENTERED" : decision.status || decision.tone || "DECISION";
              const headline = decision.tone === "accepted" && decision.token_name
                ? `Opened ${decision.token_name}`
                : decision.summary || decision.token_name || decision.token || "Market decision";
              return (
                <article className={`decision-card tone-${tone}`} key={decision.id}>
                  <span className="decision-icon"><i /></span>
                  <div>
                    <div className="decision-card-head">
                      <Badge tone={tone}>{label.toUpperCase()}</Badge>
                      <strong>{headline}</strong>
                    </div>
                    <p>{decision.reason}</p>
                  </div>
                  <time>{clock(decision.ts)} WIB</time>
                </article>
              );
            })}
            {!filteredDecisions.length ? (loading ? <Skeleton rows={3} /> : <EmptyState title={acceptedOnly ? "No entered trades" : "No decisions reported"} />) : null}
          </div>
        </Panel>
      </div>

      {/* MID ROW: QUANTUM TELEMETRY KPI RIBBON */}
      {/* MID ROW: QUANTUM TELEMETRY KPI RIBBON */}
      <div className="stat-grid five overview-stats quantum-telemetry-ribbon">
        <div className="q-telemetry-card cyber-kpi-pod tone-cyan">
          <div className="q-card-head">
            <Wallet size={14} />
            <span>TOTAL PNL {summaryScope !== "all" ? `(${summaryScopeLabel.toUpperCase()})` : ""}</span>
            <small className="kpi-pod-tag">K-01</small>
          </div>
          <strong className={`q-card-value ${scopedValuationNotice ? "text-warning" : totalPnl == null ? "text-cyan" : totalPnl >= 0 ? "text-positive" : "text-negative"}`}>
            {totalPnl == null ? (scopedValuationNotice || "—") : hidePnl ? MASKED_SOL : <AnimatedValue value={totalPnl} format={(v) => sol(v, true)} />}
          </strong>
          <span className="q-card-detail">
            Realized: {scopedSummary?.realizedPnlSol == null ? "—" : displaySol(scopedSummary.realizedPnlSol, hidePnl, true)} · <b className={avgPnlPct == null ? "text-muted" : avgPnlPct >= 0 ? "text-positive" : "text-negative"}>Avg: {avgPnlPct == null ? "—" : pct(avgPnlPct, true)}</b>{scopedValuationNotice ? ` · ${scopedValuationNotice}` : ""}
          </span>
          <div className="pod-laser-trace trace-cyan" />
        </div>

        <div className="q-telemetry-card cyber-kpi-pod tone-green">
          <div className="q-card-head">
            <Activity size={14} />
            <span>ACTIVE POSITIONS</span>
            <small className="kpi-pod-tag">K-02</small>
          </div>
          <strong className="q-card-value text-positive">
            {scopedSummary?.openCount == null ? "—" : <AnimatedValue value={scopedSummary.openCount} flash={false} />}
          </strong>
          <span className="q-card-detail">
            {scopedSummary ? `${scopedSummary.openCount} open, ${scopedSummary.closedCount} closed` : "—"}
          </span>
          <div className="pod-laser-trace trace-green" />
        </div>

        <div className="q-telemetry-card cyber-kpi-pod tone-violet">
          <div className="q-card-head">
            <Target size={14} />
            <span>WIN RATE</span>
            <small className="kpi-pod-tag">K-03</small>
          </div>
          <strong className="q-card-value text-violet">
            {scopedSummary?.winRatePct == null ? "—" : <AnimatedValue value={scopedSummary.winRatePct} format={(v) => pct(v)} flash={false} />}
          </strong>
          <span className="q-card-detail">
            {scopedSummary ? `${scopedSummary.winCount} wins / ${scopedSummary.lossCount} losses` : "—"}
          </span>
          <div className="pod-laser-trace trace-blue" />
        </div>

        <div className="q-telemetry-card cyber-kpi-pod tone-amber">
          <div className="q-card-head">
            <Shield size={14} />
            <span>CAPITAL USED</span>
            <small className="kpi-pod-tag">K-04</small>
          </div>
          <strong className="q-card-value text-amber">
            {scopedSummary?.openDeploySol == null ? "—" : hidePnl ? MASKED_SOL : <AnimatedValue value={scopedSummary.openDeploySol} format={(v) => sol(v)} flash={false} />}
          </strong>
          <span className="q-card-detail">
            {scopedSummary?.totalDeploySol == null ? "Total: —" : `Total: ${displaySol(scopedSummary.totalDeploySol, hidePnl)}`}
          </span>
          <div className="pod-laser-trace trace-cyan" />
        </div>

        <div className="q-telemetry-card cyber-kpi-pod tone-cyan">
          <div className="q-card-head">
            <Link2 size={14} />
            <span>STRATEGY SAMPLE</span>
            <small className="kpi-pod-tag">K-05</small>
          </div>
          <strong className="q-card-value text-cyan">
            <AnimatedValue value={progressPct} format={(v) => pct(v)} flash={false} />
          </strong>
          <span className="q-card-detail">
            {progress?.completedTrades || 0} closed · {progress?.expiredCount || 0} expired · {progress?.totalTrades || 0} / {progress?.targetTrades || 100} slots
            {(progress?.failedAttempts || progress?.pendingCount) ? ` · ${progress?.failedAttempts || 0} failed · ${progress?.pendingCount || 0} pending` : ""}
          </span>
          <div className="pod-laser-trace trace-cyan" />
        </div>
      </div>

      <div className="overview-lower quantum-operations-grid">
        <Panel
          title={`OPEN TRADES (${open.length})`}
          icon={<Activity size={18} />}
          action={
            <a className="panel-header-link" href="#/positions">
              View all ({open.length}) →
            </a>
          }
          className="live-positions quantum-panel"
        >
          <div className="data-table compact-table">
            <div className="table-row table-head"><span>TOKEN</span><span>ENTRY METHOD</span><span>ENTRY</span><span>PNL</span><span>AGE</span><span>RISK</span><span>STATUS</span><span /></div>
            {open.slice(0, 5).map((position) => {
              const activeRisk = Math.max(0, Math.min(100, Number(position.riskScore ?? 100)));
              return (
                <div className="table-row" key={position.id}>
                  <span className="token-cell"><TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} /><b>{position.name}</b></span>
                  <span>{text(position.strategyName || position.strategy || position.entryMethod)}<small>{text(position.entryLabel, "v1.0.0")}</small></span>
                  <span><b>{displaySol(position.deployAmountSol, hidePnl)}</b><small>{displayFiat(position.deployAmountSol, solPrice, fiatCurrency, hidePnl)}</small></span>
                  <span className={valuationTone(position)}><b>{position.pnlPct == null ? "—" : pct(position.pnlPct, true)}</b><small>{position.pnlSol == null ? valuationLabel(position) : `${displaySol(position.pnlSol, hidePnl, true)} · ${valuationLabel(position)}`}</small></span>
                  <span><b>{duration(position.holdMinutes)}</b></span>
                  <span className="risk-cell"><b>{Math.round(activeRisk)}% Active</b><ProgressBar value={activeRisk} tone="green" /></span>
                  <span><Badge tone="green">OPEN</Badge></span>
                  <span><button className="more-button" aria-label={`View ${position.name} in Positions`} title="View in Positions" onClick={() => { window.location.hash = "/positions"; }}><ArrowUpRight /></button></span>
                </div>
              );
            })}
            {!open.length ? (loading ? <Skeleton rows={4} /> : <EmptyState title="No open positions" detail="Lumyn is ready for the next eligible signal." />) : null}
          </div>
        </Panel>

        <Panel
          title="AGENT SYSTEM TERMINAL"
          icon={<span className="terminal-prompt">›_</span>}
          action={
            <div className="terminal-actions">
              <button className={terminalPaused ? "active warning" : ""} onClick={toggleTerminalPause} title={terminalPaused ? "Resume live feed" : "Pause live feed"}>{terminalPaused ? <Play /> : <Pause />}<span>{terminalPaused ? "Resume" : "Pause"}</span></button>
              <button className={terminalFollow ? "active" : ""} onClick={() => setTerminalFollow((value) => !value)} title="Toggle automatic scrolling"><ArrowDownToLine /><span>Follow</span></button>
              <button onClick={() => terminalClearedAt == null ? setTerminalClearedAt(Date.now()) : setTerminalClearedAt(null)} title={terminalClearedAt == null ? "Clear terminal" : "Restore terminal history"}>{terminalClearedAt == null ? <Trash2 /> : <RefreshCw />}<span>{terminalClearedAt == null ? "Clear" : "Restore"}</span></button>
            </div>
          }
          className="terminal-panel quantum-panel"
        >
          <div className="terminal-filter-bar">
            <div className="terminal-filter-tabs">
              {(["all", "trades", "signals", "risk", "system"] as const).map((filter) => <button key={filter} className={terminalFilter === filter ? "active" : ""} onClick={() => setTerminalFilter(filter)}>{filter}</button>)}
            </div>
            <span className={`terminal-live-state ${terminalPaused ? "paused" : ""}`}><i />{terminalPaused ? "PAUSED" : "LIVE"}</span>
          </div>
          <div
            ref={terminalRef}
            className="terminal-lines live-event-terminal"
            onScroll={(event) => {
              const element = event.currentTarget;
              const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 18;
              if (terminalFollow !== atBottom) setTerminalFollow(atBottom);
            }}
          >
            {visibleTerminalEvents.map((event) => (
              <div className={`terminal-event category-${event.category} tone-${event.tone}`} key={event.id}>
                <time>[{clock(event.at)}]</time><b>{event.label}</b><span>{hidePnl ? maskSolInText(event.message) : event.message}</span>
              </div>
            ))}
            {!visibleTerminalEvents.length ? <div className="terminal-empty"><time>[--:--:--]</time><b>SYSTEM</b><span>{terminalClearedAt ? "Terminal cleared. Waiting for new events…" : `No ${terminalFilter === "all" ? "runtime" : terminalFilter} events yet…`}</span></div> : null}
            <div className="terminal-cursor">charon@runtime:~$ <i /></div>
          </div>
        </Panel>
      </div>
    </>
  );
}
