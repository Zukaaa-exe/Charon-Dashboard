import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  Check,
  ChevronRight,
  CircleX,
  CircleDashed,
  Copy,
  ExternalLink,
  Eye,
  Info,
  Link2,
  MoreVertical,
  Pencil,
  RefreshCw,
  Search,
  Shield,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { AnimatedValue, Badge, EmptyState, PageIntro, Panel, ProgressBar, StatCard, TokenMark } from "../components/ui";
import solLogo from "../assets/sol.png";
import type { PaperSummary, SolPriceSnapshot } from "../lib/dashboardClient";
import { agentApi, dashboardApiUrl, dashboardFetch, type PaperPosition, useDashboardData } from "../lib/data";
import { clock, compact, pct, relativeDate, sol, text, usd } from "../lib/format";
import { displaySol, MASKED_SOL } from "../lib/privacy";
import { displayFiat, resolveUsdIdrRate, type FiatCurrency } from "../lib/currency";
import { useFiatCurrency } from "../lib/useFiatCurrency";
import { useHidePnl } from "../lib/useHidePnl";
import {
  finiteNumber,
  isStaleValuation,
  quoteAgeLabel as valuationQuoteAgeLabel,
  summaryValuationLabel,
  valuationLabel,
  valuationTone,
} from "../lib/valuation";
import { TradeInspectModal } from "./History";

function shortAddress(value: string | null | undefined, left = 6, right = 5) {
  if (!value) return "—";
  if (value.length <= left + right + 2) return value;
  return `${value.slice(0, left)}…${value.slice(-right)}`;
}

function marketCap(value: number | null | undefined) {
  return value ? `$${compact(value)}` : "—";
}

function jupiterTokenUrl(value: string | null | undefined) {
  const token = String(value || "").trim();
  return token ? `https://jup.ag/tokens/${encodeURIComponent(token)}` : "";
}

function dexscreenerTokenUrl(value: string | null | undefined) {
  const token = String(value || "").trim();
  return token ? `https://dexscreener.com/solana/${encodeURIComponent(token)}` : "";
}

function quoteAgeLabel(value: number | null | undefined) {
  const ageMs = Number(value);
  if (!Number.isFinite(ageMs) || ageMs < 0) return "age —";
  if (ageMs < 60_000) return `${Math.round(ageMs / 1000)}s old`;
  return `${Math.round(ageMs / 60_000)}m old`;
}

function quoteHealthTone(value: string | null | undefined) {
  const status = String(value || "UNKNOWN").toUpperCase();
  if (["INVALID", "STALE", "UNREALIZABLE"].includes(status)) return "negative";
  if (["DEGRADED", "FALLBACK"].includes(status)) return "warning";
  return status === "VALID" ? "positive" : undefined;
}

function quoteHealthLabel(status: string | null | undefined): string {
  const s = String(status || "UNKNOWN").toUpperCase();
  switch (s) {
    case "VALID": return "Fresh / Normal";
    case "DEGRADED": return "Delay Sampling";
    case "FALLBACK": return "Sumber Cadangan";
    case "STALE": return "Harga Basi (>60s)";
    case "UNREALIZABLE": return "Rute Jual Macet";
    default: return s === "UNKNOWN" ? "Memuat Data" : s;
  }
}

function quoteReasonLabel(reason: string | null | undefined): string | null {
  if (!reason) return null;
  const r = String(reason).trim().toUpperCase();
  switch (r) {
    case "OPERATIONAL_MONITOR_GAP": return "Loop monitor melambat";
    case "PRIMARY_QUOTE_MISSING": return "Jupiter kosong, pakai cadangan";
    case "NO_EXECUTABLE_SELL_ROUTE": return "Tidak ada rute jual swap";
    case "CATASTROPHIC_EXIT_ROUTE": return "Likuiditas drop drastis";
    case "QUOTE_TIMESTAMP_TOO_OLD": return "Harga kedaluwarsa";
    case "ALL_QUOTE_SOURCES_UNAVAILABLE": return "Semua provider offline";
    case "MAX_HOLD_NO_EXECUTABLE_SELL_ROUTE": return "Max hold tanpa rute jual";
    case "MAX_HOLD_REACHED_WITHOUT_FRESH_QUOTE": return "Max hold tanpa harga fresh";
    default: return r.replace(/_/g, " ").toLowerCase();
  }
}

function quoteSourceLabel(source: string | null | undefined): string {
  if (!source) return "tanpa sumber";
  const s = String(source).trim().toLowerCase();
  if (s === "jupiter_asset") return "Jupiter API";
  if (s === "jupiter_swap_executable") return "Jupiter Swap";
  if (s === "dexscreener") return "DexScreener";
  if (s === "pumpportal") return "PumpPortal";
  if (s === "asset_override") return "Simulasi";
  return s.replace(/_/g, " ");
}

function monitorGapLabel(value: number | null | undefined) {
  const gapMs = Number(value);
  if (!Number.isFinite(gapMs) || gapMs < 0) return null;
  return `gap ${(gapMs / 1000).toFixed(1)}s`;
}

function pnlClass(value: unknown) {
  const amount = Number(value || 0);
  return amount > 0 ? "text-positive" : amount < 0 ? "text-negative" : "";
}

function stopLossBuffer(position: PaperPosition) {
  const stopLossPct = Number(position.slPct);
  const currentPnlPct = finiteNumber(position.pnlPct);
  if (currentPnlPct == null) {
    return { label: "Valuasi belum tersedia", detail: valuationLabel(position), progress: 0, tone: "amber", state: "missing" };
  }
  if (!Number.isFinite(stopLossPct) || stopLossPct >= 0) {
    return { label: "No SL set", detail: "Set a stop loss", progress: 0, tone: "amber", state: "missing" };
  }

  const bufferPct = (Number.isFinite(currentPnlPct) ? currentPnlPct : 0) - stopLossPct;
  const stopDistance = Math.max(Math.abs(stopLossPct), 1);
  const state = bufferPct <= 0 ? "critical" : bufferPct <= stopDistance * .25 ? "warning" : "safe";
  const progress = Math.max(0, Math.min(100, bufferPct / (stopDistance * 1.5) * 100));
  const label = bufferPct <= 0 ? "SL crossed" : `${pct(bufferPct)} buffer`;
  const detail = `${pct(stopLossPct)} SL${position.trailingEnabled ? " · Trail" : ""}`;
  return {
    label,
    detail,
    progress,
    tone: state === "critical" ? "red" : state === "warning" ? "amber" : "green",
    state,
  };
}

export interface PositionEventItem {
  id: string;
  positionId: string;
  type: "OPENED" | "CLOSED";
  title: string;
  name: string;
  tokenAddress?: string | null;
  tokenLogoUrl?: string | null;
  logoUrl?: string | null;
  strategy: string;
  executionMode: string;
  timestamp: string;
  pnlSol?: number | null;
  pnlPct?: number | null;
  exitReason?: string;
}

function getWibTodayKey(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (!Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return "";
  }
}

function getLadderStatusBadge(selected: PaperPosition | null, searchActive: boolean) {
  if (!selected) {
    return {
      cls: searchActive ? "active" : "paused",
      label: searchActive ? "SCANNER ACTIVE" : "ENTRIES PAUSED",
    };
  }
  const slPct = -Math.abs(finiteNumber(selected.slPct) ?? 20);
  const pnlPct = finiteNumber(selected.pnlPct);
  const slBuf = pnlPct != null ? pnlPct - slPct : null;
  if (slBuf != null && slBuf < 8) {
    return { cls: "danger", label: "NEAR SL" };
  }
  if (selected.trailingArmed) {
    return { cls: "armed", label: "TRAIL ARMED" };
  }
  if (selected.trailingEnabled) {
    return { cls: "active", label: "TRAIL STANDBY" };
  }
  return { cls: "active", label: "ACTIVE GUARD" };
}

function PositionExitLadderCard({
  position,
  allPositions,
  summary,
  solPrice,
  isLive,
  searchActive,
  onInspect,
  onRefresh,
}: {
  position: PaperPosition | null;
  allPositions: PaperPosition[];
  summary: PaperSummary | null;
  solPrice: SolPriceSnapshot | number | null;
  isLive: boolean;
  searchActive: boolean;
  onInspect: (id: string) => void;
  onRefresh: (positionId?: string) => Promise<void>;
}) {
  const { hidePnl } = useHidePnl();
  const { fiatCurrency } = useFiatCurrency();
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
  }, [position?.id]);

  useEffect(() => () => {
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const handleCopyCa = async () => {
    const ca = position?.tokenAddress || position?.ca;
    if (!ca || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(ca);
      setCopied(true);
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked in current context
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh(position?.id);
    } finally {
      setRefreshing(false);
    }
  };

  if (position) {
    const rawSl = finiteNumber(position.slPct);
    const slPct = rawSl != null && rawSl !== 0 ? -Math.abs(rawSl) : -20;
    const pnlPct = finiteNumber(position.pnlPct);
    const highestPnlPct = finiteNumber(position.highestPnlPct);
    const rawTp = finiteNumber(position.tpPct);
    const tpPct = rawTp != null && rawTp > 0 ? rawTp : null;
    const maxScale = Math.max(tpPct ?? 50, highestPnlPct ?? 0, pnlPct ?? 0, 25);
    const minScale = Math.min(slPct, pnlPct != null ? pnlPct - 2 : slPct);
    const span = Math.max(1, maxScale - minScale);
    const toPct = (val: number) => Math.max(0, Math.min(100, ((val - minScale) / span) * 100));

    const zeroX = toPct(0);
    const curX = pnlPct != null ? toPct(pnlPct) : zeroX;
    const athX = highestPnlPct != null && highestPnlPct > 0 ? toPct(highestPnlPct) : null;
    const slBuffer = pnlPct != null ? pnlPct - slPct : null;
    const bufferTone = slBuffer == null ? "" : slBuffer < 6 ? "text-negative" : slBuffer < 12 ? "text-warning" : "text-positive";

    const trailingLabel = position.trailingEnabled
      ? `${position.trailingArmed ? "ARMED" : "Standby"} · ${pct(position.trailingPercent)}`
      : "Nonaktif";
    const trailingTone = position.trailingEnabled && position.trailingArmed ? "text-positive" : "";

    const openedMs = position.openedAt ? new Date(position.openedAt).getTime() : NaN;
    const elapsedMin = Number.isFinite(openedMs)
      ? Math.max(0, Math.floor((Date.now() - openedMs) / 60000))
      : Math.max(0, Math.round(position.holdMinutes || 0));
    const maxHoldMin = Number(position.maxHoldMinutes) > 0 ? Number(position.maxHoldMinutes) : 0;
    const holdRatio = maxHoldMin > 0 ? Math.min(100, (elapsedMin / maxHoldMin) * 100) : 0;

    const dotTone = pnlPct == null ? "is-flat" : pnlPct > 0 ? "is-pos" : pnlPct < 0 ? "is-neg" : "is-flat";
    const mint = position.tokenAddress || "";
    const jupUrl = mint ? `https://jup.ag/tokens/${mint}` : null;
    const dexUrl = mint ? `https://dexscreener.com/solana/${mint}` : null;

    return (
      <div className="exit-ladder-root">
        <div className="exit-ladder-visual" aria-label="Exit threshold ladder">
          <div className="exit-ladder-labels">
            <span>SL {pct(slPct)}</span>
            <span className="is-center">Entry 0%</span>
            <span>{tpPct != null ? `TP +${tpPct.toFixed(0)}%` : `Scale +${maxScale.toFixed(0)}%`}</span>
          </div>
          <div className="exit-ladder-track">
            <span className="exit-ladder-zero" style={{ left: `${zeroX}%` }} title="Entry 0%" />
            {pnlPct != null && Math.abs(curX - zeroX) > 0.25 ? (
              <span
                className={`exit-ladder-fill ${pnlPct >= 0 ? "is-pos" : "is-neg"}`}
                style={{
                  left: `${Math.min(zeroX, curX)}%`,
                  width: `${Math.abs(curX - zeroX)}%`,
                }}
              />
            ) : null}
            {athX != null ? (
              <span
                className="exit-ladder-ath"
                style={{ left: `${athX}%` }}
                title={`ATH Peak ${pct(highestPnlPct, true)}`}
              />
            ) : null}
            <span
              className={`exit-ladder-dot ${dotTone}`}
              style={{ left: `${curX}%` }}
              title={pnlPct == null ? "Live PnL menunggu quote" : `Live ${pct(pnlPct, true)}`}
            />
          </div>
        </div>

        <div className="exit-ladder-metrics">
          <div className="exit-ladder-metric">
            <span>SL Buffer</span>
            <b className={bufferTone}>{slBuffer == null ? "—" : `${slBuffer.toFixed(1)}% left`}</b>
          </div>
          <div className="exit-ladder-metric">
            <span>Trailing TP</span>
            <b className={trailingTone}>{trailingLabel}</b>
          </div>
          <div className="exit-ladder-metric">
            <span>Max Hold</span>
            <b>{maxHoldMin > 0 ? `${elapsedMin}m / ${maxHoldMin}m` : "No Limit"}</b>
            {maxHoldMin > 0 ? (
              <span className="exit-ladder-hold-bar" aria-hidden="true">
                <i className={holdRatio >= 80 ? "is-warn" : ""} style={{ width: `${holdRatio}%` }} />
              </span>
            ) : null}
          </div>
        </div>

        <div className="exit-ladder-actions">
          <button
            type="button"
            className={`exit-ladder-action-btn ${copied ? "copied" : ""}`}
            onClick={() => void handleCopyCa()}
            disabled={!mint}
            title={mint || "Contract address unavailable"}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy CA"}
          </button>
          <button
            type="button"
            className="exit-ladder-action-btn"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            title="Refresh quote & position telemetry"
          >
            <RefreshCw className={refreshing ? "is-spinning" : undefined} />
            {refreshing ? "Syncing" : "Refresh"}
          </button>
          <button
            type="button"
            className="exit-ladder-action-btn"
            onClick={() => onInspect(position.id)}
            title="Buka Trade Inspect & Notes"
          >
            <Eye />
            Inspect
          </button>
          {jupUrl ? (
            <a className="exit-ladder-action-btn is-ext" href={jupUrl} target="_blank" rel="noreferrer">
              Jup <ExternalLink />
            </a>
          ) : null}
          {dexUrl ? (
            <a className="exit-ladder-action-btn is-ext" href={dexUrl} target="_blank" rel="noreferrer">
              Dex <ExternalLink />
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  const todayKey = getWibTodayKey();
  const todayClosed = (allPositions || [])
    .filter((pos) => pos.status.toUpperCase() !== "OPEN" && getWibTodayKey(pos.closedAt) === todayKey)
    .sort((a, b) => new Date(b.closedAt || 0).getTime() - new Date(a.closedAt || 0).getTime());
  let wins = 0;
  let losses = 0;
  let realizedSol = 0;
  for (const pos of todayClosed) {
    const val = finiteNumber(pos.pnlSol) ?? 0;
    realizedSol += val;
    if (val > 0) wins += 1;
    else if (val < 0) losses += 1;
  }
  const winRate = todayClosed.length > 0 ? (wins / todayClosed.length) * 100 : 0;
  const lossRate = todayClosed.length > 0 ? (losses / todayClosed.length) * 100 : 0;
  const accountBalanceSol = finiteNumber(summary?.account?.currentBalanceSol);
  const recentTape = todayClosed.slice(0, 8).reverse();
  const latestExit = todayClosed[0] || (allPositions || [])
    .filter((pos) => pos.status.toUpperCase() !== "OPEN")
    .sort((a, b) => new Date(b.closedAt || 0).getTime() - new Date(a.closedAt || 0).getTime())[0] || null;
  const latestPnlSol = latestExit ? finiteNumber(latestExit.pnlSol) : null;
  const latestPnlPct = latestExit ? finiteNumber(latestExit.pnlPct) : null;

  return (
    <div className="exit-ladder-root">
      <div className="session-pulse-grid">
        <div className="session-pulse-cell">
          <span>Today Exits</span>
          <b>{todayClosed.length} ({wins}W / {losses}L)</b>
          <small>{todayClosed.length > 0 ? `${winRate.toFixed(0)}% win rate` : "Belum ada close"}</small>
        </div>
        <div className="session-pulse-cell">
          <span>Today Realized</span>
          <b className={realizedSol > 0 ? "text-positive" : realizedSol < 0 ? "text-negative" : ""}>
            {displaySol(realizedSol, hidePnl, true)}
          </b>
          <small>{todayClosed.length > 0 ? displayFiat(realizedSol, solPrice, fiatCurrency, hidePnl, true) : (isLive ? "LIVE mode" : "PAPER mode")}</small>
        </div>
        <div className="session-pulse-cell">
          <span>Account Balance</span>
          <b>{accountBalanceSol == null ? "—" : displaySol(accountBalanceSol, hidePnl)}</b>
          <small>{accountBalanceSol == null ? (searchActive ? "Scanning" : "Paused") : displayFiat(accountBalanceSol, solPrice, fiatCurrency, hidePnl)}</small>
        </div>
      </div>

      <div className="session-pulse-streak">
        <div className="session-wl-wrap" title={`${wins} Win / ${losses} Loss hari ini`}>
          <span className="session-wl-bar" aria-hidden="true">
            <i className="is-win" style={{ width: `${winRate}%` }} />
            <i className="is-loss" style={{ width: `${lossRate}%` }} />
          </span>
          <div className="session-tape" aria-label="Recent exits streak">
            {recentTape.length > 0 ? recentTape.map((pos) => {
              const pSol = finiteNumber(pos.pnlSol) ?? 0;
              const toneCls = pSol > 0 ? "is-win" : pSol < 0 ? "is-loss" : "";
              return (
                <span
                  key={pos.id}
                  className={`session-tape-pip ${toneCls}`.trim()}
                  title={`${pos.name}: ${finiteNumber(pos.pnlPct) != null ? pct(pos.pnlPct, true) : "—"}`}
                />
              );
            }) : <span className="session-tape-pip" />}
          </div>
        </div>
        <span className="session-last-exit">
          {latestExit ? (
            <>
              Last: <b>{latestExit.name}</b>{" "}
              <em className={latestPnlSol != null && latestPnlSol > 0 ? "text-positive" : latestPnlSol != null && latestPnlSol < 0 ? "text-negative" : ""}>
                {latestPnlPct != null ? pct(latestPnlPct, true) : "—"}
              </em>
            </>
          ) : "Menunggu sinyal..."}
        </span>
      </div>

      <div className="exit-ladder-actions">
        <button
          type="button"
          className="exit-ladder-action-btn"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
        >
          <RefreshCw className={refreshing ? "is-spinning" : undefined} />
          {refreshing ? "Syncing" : "Refresh"}
        </button>
        <a className="exit-ladder-action-btn is-ext" href="#/history">
          History <ExternalLink />
        </a>
        <a className="exit-ladder-action-btn is-ext" href="#/signals">
          Signals <ExternalLink />
        </a>
      </div>
    </div>
  );
}

export function PositionsPage() {
  const { status, positions, summary, solPrice, loading, refresh } = useDashboardData();
  const { hidePnl } = useHidePnl();
  const { fiatCurrency } = useFiatCurrency();
  const [tokenCaptureCurrency, setTokenCaptureCurrency] = useState<FiatCurrency>(fiatCurrency);
  useEffect(() => {
    setTokenCaptureCurrency(fiatCurrency);
  }, [fiatCurrency]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showEventsModal, setShowEventsModal] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dropdownMenu, setDropdownMenu] = useState<{
    id: string;
    top: number;
    left: number;
    anchorTop: number;
    anchorBottom: number;
    anchorLeft: number;
    anchorRight: number;
  } | null>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  const dropdownAnchorRef = useRef<HTMLButtonElement>(null);
  const [busyCaptureId, setBusyCaptureId] = useState<string | null>(null);
  const [inspectTradeId, setInspectTradeId] = useState<string | null>(null);
  const [inspectNote, setInspectNote] = useState("");
  const [inspectNoteState, setInspectNoteState] = useState<"idle" | "loading" | "saving" | "saved" | "error">("idle");
  const ledgerMode = ["live", "confirm"].includes(String(status?.mode || "").toLowerCase()) ? "live" : "paper";
  const isLiveEngine = ledgerMode === "live";
  const entrySearchActive = status?.entrySearchActive ?? (status?.entriesEnabled ?? true);

  const open = useMemo(() => (positions?.positions || [])
    .filter((position) => position.status.toUpperCase() === "OPEN")
    .sort((a, b) => new Date(b.openedAt || 0).getTime() - new Date(a.openedAt || 0).getTime()), [positions]);

  const allEvents = useMemo<PositionEventItem[]>(() => {
    const list = positions?.positions || [];
    const events: PositionEventItem[] = [];
    for (const pos of list) {
      if (pos.openedAt) {
        events.push({
          id: `open-${pos.id}`,
          positionId: pos.id,
          type: "OPENED",
          title: String(pos.executionMode).toLowerCase() === "live" ? "Live position opened" : "Paper position opened",
          name: pos.name,
          tokenAddress: pos.tokenAddress,
          tokenLogoUrl: pos.tokenLogoUrl,
          logoUrl: pos.logoUrl,
          strategy: pos.strategyName || pos.strategy || pos.entryMethod || "rule_based_v0_1",
          executionMode: pos.executionMode || "paper",
          timestamp: pos.openedAt,
          pnlSol: pos.status.toUpperCase() === "OPEN" ? pos.pnlSol : undefined,
          pnlPct: pos.status.toUpperCase() === "OPEN" ? pos.pnlPct : undefined,
        });
      }
      if (pos.status.toUpperCase() !== "OPEN" && pos.closedAt) {
        events.push({
          id: `close-${pos.id}`,
          positionId: pos.id,
          type: "CLOSED",
          title: `Position closed: ${pos.exitDisplayLabel || pos.exitReason || "EXIT"}`,
          name: pos.name,
          tokenAddress: pos.tokenAddress,
          tokenLogoUrl: pos.tokenLogoUrl,
          logoUrl: pos.logoUrl,
          strategy: pos.strategyName || pos.strategy || pos.entryMethod || "rule_based_v0_1",
          executionMode: pos.executionMode || "paper",
          timestamp: pos.closedAt,
          pnlSol: pos.pnlSol,
          pnlPct: pos.pnlPct,
          exitReason: pos.exitReason,
        });
      }
    }
    return events.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
  }, [positions]);

  useEffect(() => {
    if (!selectedId && open[0]) setSelectedId(open[0].id);
  }, [open, selectedId]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && dropdownMenuRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".position-row-more")) return;
      dropdownAnchorRef.current = null;
      setDropdownMenu(null);
    };
    window.addEventListener("click", handleClickOutside);
    return () => {
      window.removeEventListener("click", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (!dropdownMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dropdownAnchorRef.current = null;
        setDropdownMenu(null);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [dropdownMenu]);

  useEffect(() => {
    if (!dropdownMenu) return;
    const updateAnchorPosition = () => {
      const anchor = dropdownAnchorRef.current;
      if (!anchor?.isConnected) {
        dropdownAnchorRef.current = null;
        setDropdownMenu(null);
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const mobileNav = viewportWidth <= 760
        ? document.querySelector<HTMLElement>(".mobile-bottom-nav")?.getBoundingClientRect().top
        : undefined;
      const safeBottom = Math.min(viewportHeight - 12, mobileNav == null ? viewportHeight - 12 : mobileNav - 8);
      if (rect.bottom < 0 || rect.top > safeBottom) {
        dropdownAnchorRef.current = null;
        setDropdownMenu(null);
        return;
      }
      setDropdownMenu((current) => current ? {
        ...current,
        anchorTop: rect.top,
        anchorBottom: rect.bottom,
        anchorLeft: rect.left,
        anchorRight: rect.right,
      } : current);
    };
    const viewport = window.visualViewport;
    window.addEventListener("scroll", updateAnchorPosition, true);
    window.addEventListener("resize", updateAnchorPosition);
    viewport?.addEventListener("scroll", updateAnchorPosition);
    viewport?.addEventListener("resize", updateAnchorPosition);
    return () => {
      window.removeEventListener("scroll", updateAnchorPosition, true);
      window.removeEventListener("resize", updateAnchorPosition);
      viewport?.removeEventListener("scroll", updateAnchorPosition);
      viewport?.removeEventListener("resize", updateAnchorPosition);
    };
  }, [dropdownMenu?.id]);

  useLayoutEffect(() => {
    const menu = dropdownMenuRef.current;
    if (!dropdownMenu || !menu) return;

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
    const below = dropdownMenu.anchorBottom + 8;
    const above = dropdownMenu.anchorTop - menuHeight - 8;
    const top = Math.max(12, Math.min(
      below + menuHeight <= safeBottom ? below : above,
      safeBottom - menuHeight,
    ));
    const spaceRight = viewportWidth - dropdownMenu.anchorRight - 12;
    const spaceLeft = dropdownMenu.anchorLeft - 12;
    const placeRight = spaceRight >= menuWidth || spaceRight >= spaceLeft;
    const preferredLeft = placeRight
      ? dropdownMenu.anchorRight + 8
      : dropdownMenu.anchorLeft - menuWidth - 8;
    const left = Math.max(12, Math.min(preferredLeft, viewportWidth - menuWidth - 12));

    setDropdownMenu((current) => current && (Math.abs(current.top - top) > 1 || Math.abs(current.left - left) > 1)
      ? { ...current, top, left }
      : current);
  }, [dropdownMenu]);

  const seenOpenIdsRef = useRef<Set<string> | null>(null);
  const prevPnlSolRef = useRef<Map<string, number>>(new Map());
  const tickTimersRef = useRef<number[]>([]);
  const [arrivedIds, setArrivedIds] = useState<Set<string>>(() => new Set());
  const [pnlTickMap, setPnlTickMap] = useState<Record<string, "up" | "down">>({});

  useEffect(() => () => {
    for (const tid of tickTimersRef.current) window.clearTimeout(tid);
    tickTimersRef.current = [];
  }, []);

  useEffect(() => {
    if (!positions) return;
    const currentIds = new Set(open.map((pos) => pos.id));
    const nextMap = new Map<string, number>();
    for (const pos of open) {
      const val = finiteNumber(pos.pnlSol);
      if (val != null) nextMap.set(pos.id, val);
    }

    if (seenOpenIdsRef.current === null) {
      seenOpenIdsRef.current = currentIds;
      prevPnlSolRef.current = nextMap;
      return;
    }

    const newlyArrived: string[] = [];
    const ticked: Record<string, "up" | "down"> = {};
    for (const pos of open) {
      if (!seenOpenIdsRef.current.has(pos.id)) {
        newlyArrived.push(pos.id);
      } else {
        const prevVal = prevPnlSolRef.current.get(pos.id);
        const curVal = nextMap.get(pos.id);
        if (prevVal != null && curVal != null && Math.abs(curVal - prevVal) > 1e-7) {
          ticked[pos.id] = curVal > prevVal ? "up" : "down";
        }
      }
    }

    seenOpenIdsRef.current = currentIds;
    prevPnlSolRef.current = nextMap;

    if (newlyArrived.length) {
      setArrivedIds((prev) => {
        const merged = new Set(prev);
        for (const id of newlyArrived) merged.add(id);
        return merged;
      });
      const tid = window.setTimeout(() => {
        setArrivedIds((prev) => {
          const next = new Set(prev);
          for (const id of newlyArrived) next.delete(id);
          return next;
        });
      }, 420);
      tickTimersRef.current.push(tid);
    }

    const tickedEntries = Object.entries(ticked);
    if (tickedEntries.length) {
      setPnlTickMap((prev) => ({ ...prev, ...ticked }));
      const tid = window.setTimeout(() => {
        setPnlTickMap((prev) => {
          const next = { ...prev };
          for (const [id] of tickedEntries) delete next[id];
          return next;
        });
      }, 560);
      tickTimersRef.current.push(tid);
    }
  }, [open, positions]);

  const selected = open.find((position) => position.id === selectedId) || open[0] || null;
  const inspectTrade = open.find((position) => position.id === inspectTradeId) || null;
  const selectedLive = String(selected?.executionMode || "dry_run").toLowerCase() === "live";
  const tableRows = open;

  const todayStats = useMemo(() => {
    const todayKey = getWibTodayKey();
    let wins = 0;
    let losses = 0;
    let total = 0;
    for (const pos of positions?.positions || []) {
      if (pos.status.toUpperCase() === "OPEN") continue;
      if (getWibTodayKey(pos.closedAt) !== todayKey) continue;
      total += 1;
      const val = finiteNumber(pos.pnlSol) ?? 0;
      if (val > 0) wins += 1;
      else if (val < 0) losses += 1;
    }
    return { wins, losses, total };
  }, [positions]);

  useEffect(() => {
    if (!inspectTradeId) return;
    let cancelled = false;
    setInspectNote("");
    setInspectNoteState("loading");
    void agentApi.tradeNote(inspectTradeId)
      .then((saved) => {
        if (cancelled) return;
        setInspectNote(saved.note || "");
        setInspectNoteState("idle");
      })
      .catch(() => {
        if (!cancelled) setInspectNoteState("error");
      });
    return () => { cancelled = true; };
  }, [inspectTradeId]);

  useEffect(() => {
    if (!inspectTradeId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInspectTradeId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [inspectTradeId]);

  const handleOpenDropdown = (event: React.MouseEvent<HTMLButtonElement>, positionId: string) => {
    event.stopPropagation();
    setSelectedId(positionId);
    if (dropdownMenu?.id === positionId) {
      dropdownAnchorRef.current = null;
      setDropdownMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    dropdownAnchorRef.current = event.currentTarget;
    setDropdownMenu({
      id: positionId,
      top: rect.top,
      left: rect.left,
      anchorTop: rect.top,
      anchorBottom: rect.bottom,
      anchorLeft: rect.left,
      anchorRight: rect.right,
    });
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

  const updatePositionById = async (targetPos: PaperPosition, action: "close" | "tp25" | "tp50") => {
    if (busyAction) return;
    const isLive = String(targetPos.executionMode || "dry_run").toLowerCase() === "live";
    const target = action === "tp25" ? 25 : action === "tp50" ? 50 : null;
    const prompt = action === "close"
      ? isLive
        ? `Jual posisi LIVE ${targetPos.name} on-chain lalu tutup pencatatannya?`
        : `Dry sell dan tutup posisi paper ${targetPos.name}?`
      : `Ubah take profit ${targetPos.name} menjadi +${target}%?`;
    if (!window.confirm(prompt)) return;

    setBusyAction(action);
    try {
      if (action === "close") await agentApi.closeTrade(targetPos.id, isLive ? "DASHBOARD_LIVE_SELL" : "DASHBOARD_DRY_SELL");
      else await agentApi.updateTpSl(targetPos.id, target, targetPos.slPct ?? null);
      await refresh();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Position action failed");
    } finally {
      setBusyAction(null);
    }
  };

  const captureOpenPositionPnlCard = async (posId: string, format: string = fiatCurrency, currencyOverride?: FiatCurrency) => {
    const activeCurrency = currencyOverride ?? tokenCaptureCurrency;
    setBusyCaptureId(posId);
    try {
      const params = new URLSearchParams({
        positionId: String(posId),
        format,
        currency: activeCurrency,
      });
      if (solPrice?.priceUsd) params.set("solUsd", String(solPrice.priceUsd));
      if (activeCurrency === "idr") params.set("usdIdr", String(resolveUsdIdrRate(solPrice)));
      const url = dashboardApiUrl(`/api/charon/paper/pnl-card?${params.toString()}`);
      const response = await dashboardFetch(url, { headers: { accept: "image/png" } });
      if (!response.ok) throw new Error("Failed to extract PnL card for open position");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      const suffix = activeCurrency === "idr" && !format.includes("idr") ? `${format}-idr` : format;
      link.download = `lumyn-pnl-${posId}-${suffix}-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to extract PnL card");
    } finally {
      setBusyCaptureId(null);
    }
  };

  return (
    <>
      <PageIntro kicker="AI TRADING AGENT" title="Open Trades" description="Monitor active trades, performance, and risk health." />

      <div className="stat-grid four position-overview-stats">
        <StatCard
          icon={<Activity />}
          label="ACTIVE POSITIONS"
          value={summary?.openCount || open.length}
          detail={`${open.length} ${isLiveEngine ? "live" : "paper"} open`}
          tone={open.length > 0 ? "green" : "cyan"}
          aside={(
            <>
              <span className="stat-aside-label">TODAY</span>
              <b className="stat-aside-val">
                {todayStats.total > 0 ? (
                  <>
                    <span className="text-positive">{todayStats.wins}W</span>
                    <span className="stat-aside-sep">/</span>
                    <span className="text-negative">{todayStats.losses}L</span>
                  </>
                ) : "0 exits"}
              </b>
            </>
          )}
        />
        <StatCard
          icon={<Link2 />}
          label="TOTAL DEPLOYED"
          value={displaySol(summary?.openDeploySol, hidePnl)}
          detail={displayFiat(summary?.openDeploySol, solPrice, fiatCurrency, hidePnl)}
          tone="violet"
          aside={(
            <>
              <span className="stat-aside-label">
                {summary?.account?.currentBalanceSol != null ? "BALANCE" : "ALL DEPLOYED"}
              </span>
              <b className="stat-aside-val">
                {displaySol(summary?.account?.currentBalanceSol ?? summary?.totalDeploySol, hidePnl)}
              </b>
            </>
          )}
        />
        <StatCard
          icon={<Target />}
          label={isLiveEngine ? "OPEN LIVE PNL" : "OPEN PAPER PNL"}
          value={summary?.unrealizedPnlSol == null
            ? <span className="text-warning">{summaryValuationLabel(summary) || "—"}</span>
            : <span className={pnlClass(summary.unrealizedPnlSol)}>{displaySol(summary.unrealizedPnlSol, hidePnl, true)}</span>}
          detail={summaryValuationLabel(summary)
            ? <span className="text-warning">{summaryValuationLabel(summary)}</span>
            : !open.length
              ? <span className="text-muted">{displayFiat(summary?.unrealizedPnlSol ?? 0, solPrice, fiatCurrency, hidePnl)}</span>
              : (() => {
                  const values = open.map((position) => finiteNumber(position.pnlPct)).filter((value): value is number => value != null);
                  const average = values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
                  return <span className={average == null ? "text-muted" : pnlClass(average)}>{average == null ? "—" : pct(average, true)}</span>;
                })()}
          tone={open.length > 0
            ? (Number(summary?.unrealizedPnlSol || 0) < 0 ? "red" : "green")
            : (Number(summary?.realizedPnlSol || 0) < 0 ? "red" : "green")}
          aside={(
            <>
              <span className="stat-aside-label">REALIZED</span>
              <b className="stat-aside-val">
                <span className={pnlClass(summary?.realizedPnlSol)}>{displaySol(summary?.realizedPnlSol, hidePnl, true)}</span>
              </b>
            </>
          )}
        />
        <StatCard
          icon={<Shield />}
          label="WIN RATE"
          value={pct(summary?.winRatePct)}
          detail={`${summary?.closedCount || 0} closed / ${summary?.totalPositions || positions?.total || 0} total`}
          tone={(summary?.winRatePct ?? 0) >= 50 ? "green" : "amber"}
          aside={summary?.avgPnlPct != null ? (
            <>
              <span className="stat-aside-label">AVG TRADE</span>
              <b className="stat-aside-val">
                <span className={pnlClass(summary.avgPnlPct)}>{pct(summary.avgPnlPct, true)}</span>
              </b>
            </>
          ) : (
            <>
              <span className="stat-aside-label">W / L</span>
              <b className="stat-aside-val">
                <span className="text-positive">{summary?.winCount || 0}W</span>
                <span className="stat-aside-sep">/</span>
                <span className="text-negative">{summary?.lossCount || 0}L</span>
              </b>
            </>
          )}
        />
      </div>

      <div className="open-trades-dashboard">
        <div className="open-trades-left">
          <Panel className="open-positions-panel" title="OPEN POSITIONS" icon={<Activity size={17} />}>
            <div className="data-table open-positions-table">
              <div className="table-row table-head">
                <span>TOKEN</span>
                <span>ENTRY STRATEGY</span>
                <span>ENTRY MCAP</span>
                <span>LIVE MCAP</span>
                <span>PNL (SOL / %)</span>
                <span>AGE</span>
                <span>SL / TRAIL BUFFER</span>
                <span>ACT</span>
              </div>
              {tableRows.map((position) => {
                const slBuffer = stopLossBuffer(position);
                const isLive = String(position.executionMode).toLowerCase() === "live";
                const tickDir = pnlTickMap[position.id];
                const isArrived = arrivedIds.has(position.id);
                return (
                  <div role="button" tabIndex={0} className={`table-row ${selected?.id === position.id ? "selected" : ""}${isArrived ? " pos-row-arrive" : ""}`} key={position.id} onClick={() => setSelectedId(position.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setSelectedId(position.id); }}>
                    <span className="token-cell">
                      <div className="target-lock-hud active-reticle">
                        <span className="hud-bracket br-tl" />
                        <span className="hud-bracket br-tr" />
                        <span className="hud-bracket br-bl" />
                        <span className="hud-bracket br-br" />
                        <span className="hud-reticle-ring" />
                        <TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} />
                      </div>
                      <span><b>{position.name}</b><small>{shortAddress(position.tokenAddress)}</small></span>
                    </span>
                    <span>
                      <b>{text(position.strategyName || position.strategy || position.entryMethod)}</b>
                      <small style={{ display: "flex", gap: "0.25rem", flexWrap: "wrap", marginTop: "0.15rem" }}>
                        <Badge tone={isLive ? "red" : "violet"}>{isLive ? "LIVE" : "PAPER"}</Badge>
                        {position.partialExit?.completed ? <Badge tone="green">TP1 {Math.round(position.partialExit.leg1Fraction * 100)}% · RUNNER {Math.round(position.partialExit.leg2Fraction * 100)}%</Badge> : null}
                        {position.partialExit?.completed ? <span style={{ fontSize: "0.68rem", opacity: 0.8 }}>TP1 locked {displaySol(position.partialExit.leg1PnlSol, hidePnl, true)}</span> : null}
                        {position.entryRoute ? <Badge tone="cyan">{position.entryRoute.toUpperCase()}</Badge> : null}
                        {position.researchStatus === "SHADOW" ? (
                          <Badge tone="violet">SHADOW</Badge>
                        ) : position.researchStatus === "WARN" ? (
                          <Badge tone="amber">WARN</Badge>
                        ) : position.researchStatus === "CLEAN" ? (
                          <Badge tone="green">CLEAN</Badge>
                        ) : null}
                      </small>
                    </span>
                    <span><b>{position.entryPending ? "Menunggu konfirmasi" : marketCap(position.entryMcap)}</b><small>{!position.entryPending && position.entryMcap ? `$${Math.round(position.entryMcap).toLocaleString("en-US")} USD` : "—"}</small></span>
                    <span><b>{marketCap(position.currentMcap)}</b><small>{position.currentMcap ? `${text(position.quoteSource, "quote")} · ${quoteAgeLabel(position.quoteAgeMs)}` : "—"}</small></span>
                    <span className={`${position.entryPending ? "" : valuationTone(position)}${tickDir ? ` pos-tick-${tickDir}` : ""}`.trim()}>
                      <b>{position.entryPending ? "—" : finiteNumber(position.pnlSol) == null ? "—" : hidePnl ? MASKED_SOL : <AnimatedValue value={position.pnlSol} format={(v) => sol(v, true)} durationMs={380} />}</b>
                      <small>{position.entryPending ? position.entryStatus : finiteNumber(position.pnlPct) == null ? valuationLabel(position) : <><AnimatedValue value={position.pnlPct} format={(v) => pct(v, true)} durationMs={380} /> · {valuationLabel(position)}</>}</small>
                    </span>
                    <span><b>{relativeDate(position.openedAt)}</b></span>
                    <span className={`position-sl-buffer ${slBuffer.state}`} title={`${slBuffer.label} · ${slBuffer.detail}`}><b>{slBuffer.label}</b><small>{slBuffer.detail}</small><ProgressBar value={slBuffer.progress} tone={slBuffer.tone} /></span>
                    <span className="position-act-cell">
                      <button
                        className="position-row-more"
                        aria-label={`Actions for ${position.name}`}
                        onClick={(event) => handleOpenDropdown(event, position.id)}
                      >
                        <MoreVertical />
                      </button>
                    </span>
                  </div>
                );
              })}
              {!tableRows.length ? <EmptyState loading={loading} title="No open positions" detail="Lumyn is ready for the next eligible paper entry." /> : null}
            </div>
          </Panel>

          <Panel className="position-events-panel" title="RECENT POSITION EVENTS" icon={<CircleDashed size={17} />}>
            <div className="position-event-list">
              {allEvents.slice(0, 4).map((evt) => (
                <article key={evt.id}>
                  <span className={`event-pulse ${evt.type === "CLOSED" && evt.pnlSol != null ? (evt.pnlSol >= 0 ? "win" : "loss") : ""}`}>
                    <Activity />
                  </span>
                  <b>{evt.title}</b>
                  <Badge tone="violet">{evt.name}</Badge>
                  <span className="event-strategy">{text(evt.strategy, "rule_based_v0_1")}</span>
                  <time>{relativeDate(evt.timestamp)}</time>
                  <strong className={pnlClass(evt.pnlSol)}>
                    {evt.pnlPct != null ? pct(evt.pnlPct, true) : ""}
                  </strong>
                </article>
              ))}
              {!allEvents.length ? <EmptyState loading={loading} title="No recent position events" /> : null}
            </div>
            <button className="events-panel-link" onClick={() => setShowEventsModal(true)}>
              View all events ({allEvents.length})<ChevronRight />
            </button>
          </Panel>
        </div>

        <div className="open-trades-right">
          <Panel className="position-inspector-panel" title="POSITION INSPECTOR" icon={<CircleDashed size={17} />} action={selected ? <Badge tone="violet"><TokenMark name={selected.name} logo={selected.tokenLogoUrl || selected.logoUrl} seed={selected.tokenAddress} mint={selected.tokenAddress} />{selected.name}</Badge> : null}>
            {selected ? <PositionInspector position={selected} solPrice={solPrice} /> : <EmptyState loading={loading} title="Select a position" />}
          </Panel>

          {(() => {
            const ladderBadge = getLadderStatusBadge(selected, entrySearchActive);
            return (
              <Panel
                className="position-standby-panel"
                title={selected ? "EXIT LADDER & RISK" : "SESSION PULSE"}
                icon={selected ? <Target size={17} /> : <Activity size={17} />}
                action={
                  <span className={`qsc-status-pill ${ladderBadge.cls}`}>
                    <span className="qsc-status-dot" />
                    {ladderBadge.label}
                  </span>
                }
              >
                <PositionExitLadderCard
                  position={selected}
                  allPositions={positions?.positions || []}
                  summary={summary}
                  solPrice={solPrice}
                  isLive={isLiveEngine}
                  searchActive={entrySearchActive}
                  onInspect={(id) => setInspectTradeId(id)}
                  onRefresh={async (posId) => {
                    if (posId) await agentApi.refreshPositions(posId);
                    await refresh();
                  }}
                />
              </Panel>
            );
          })()}
        </div>
      </div>

      {inspectTrade ? createPortal(
        <TradeInspectModal
          position={inspectTrade}
          note={inspectNote}
          noteState={inspectNoteState}
          onClose={() => setInspectTradeId(null)}
          onNoteChange={(value) => { setInspectNote(value); setInspectNoteState("idle"); }}
          onSaveNote={() => void saveInspectNote()}
          onDownloadPnl={(pos, fmt) => void captureOpenPositionPnlCard(pos.id, fmt)}
        />,
        document.body,
      ) : null}

      {dropdownMenu && (() => {
        const targetPos = open.find((p) => p.id === dropdownMenu.id);
        if (!targetPos) return null;
        return createPortal(
          <div
            ref={dropdownMenuRef}
            className="history-dropdown-menu history-dropdown-menu-portal"
            style={{ top: `${dropdownMenu.top}px`, left: `${dropdownMenu.left}px`, zIndex: 99999 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedId(targetPos.id);
                setInspectTradeId(targetPos.id);
                setDropdownMenu(null);
              }}
            >
              Inspect
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                setDropdownMenu(null);
                void updatePositionById(targetPos, "close");
              }}
            >
              {busyAction === "close" ? "Closing…" : String(targetPos.executionMode).toLowerCase() === "live" ? "Live Sell" : "Dry Sell"}
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                setDropdownMenu(null);
                void updatePositionById(targetPos, "tp25");
              }}
            >
              TP +25%
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => {
                setDropdownMenu(null);
                void updatePositionById(targetPos, "tp50");
              }}
            >
              TP +50%
            </button>
            <div className="token-pnl-capture">
              <div className="token-pnl-capture-head">
                <span>CAPTURE TOKEN PNL</span>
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
                  <button
                    key={format}
                    disabled={busyCaptureId === targetPos.id}
                    className={busyCaptureId === targetPos.id ? "busy" : ""}
                    onClick={() => {
                      setDropdownMenu(null);
                      void captureOpenPositionPnlCard(targetPos.id, format, tokenCaptureCurrency);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}
      {showEventsModal
        ? createPortal(
            <PositionEventsModal
              events={allEvents}
              onClose={() => setShowEventsModal(false)}
              onInspect={(id) => {
                setSelectedId(id);
                setInspectTradeId(id);
              }}
            />,
            document.body
          )
        : null}
    </>
  );
}

function PositionEventsModal({
  events,
  onClose,
  onInspect,
}: {
  events: PositionEventItem[];
  onClose: () => void;
  onInspect: (positionId: string) => void;
}) {
  const { hidePnl } = useHidePnl();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "opened" | "closed_win" | "closed_loss">("all");

  const filtered = useMemo(() => {
    return events.filter((evt) => {
      if (filter === "opened" && evt.type !== "OPENED") return false;
      const eventPnl = finiteNumber(evt.pnlSol);
      if (filter === "closed_win" && (evt.type !== "CLOSED" || eventPnl == null || eventPnl < 0)) return false;
      if (filter === "closed_loss" && (evt.type !== "CLOSED" || eventPnl == null || eventPnl >= 0)) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const matchName = evt.name.toLowerCase().includes(q);
        const matchStrat = evt.strategy.toLowerCase().includes(q);
        const matchTitle = evt.title.toLowerCase().includes(q);
        if (!matchName && !matchStrat && !matchTitle) return false;
      }
      return true;
    });
  }, [events, filter, query]);

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>EVENT LOG</span>
          <h2>Position Events History</h2>
          <small>{events.length} total events recorded</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search by token or strategy..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All ({events.length})</button>
            <button className={filter === "opened" ? "active" : ""} onClick={() => setFilter("opened")}>Opened</button>
            <button className={filter === "closed_win" ? "active" : ""} onClick={() => setFilter("closed_win")}>Wins</button>
            <button className={filter === "closed_loss" ? "active" : ""} onClick={() => setFilter("closed_loss")}>Losses</button>
          </div>
        </div>

        <div className="position-events-modal-list">
          {filtered.map((evt) => (
            <article key={evt.id} className="event-modal-item">
              <div className="event-modal-left">
                <span className={`event-badge-icon ${evt.type === "OPENED" ? "open" : evt.pnlSol == null ? "open" : evt.pnlSol >= 0 ? "win" : "loss"}`}>
                  {evt.type === "OPENED" ? <Activity size={14} /> : evt.pnlSol == null ? <Activity size={14} /> : evt.pnlSol >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                </span>
                <div>
                  <div className="event-modal-title">
                    <b>{evt.title}</b>
                    <Badge tone="violet">{evt.name}</Badge>
                  </div>
                  <div className="event-modal-sub">
                    <span>{text(evt.strategy, "rule_based_v0_1")}</span>
                    <em>·</em>
                    <time>{clock(evt.timestamp)} WIB ({relativeDate(evt.timestamp)})</time>
                  </div>
                </div>
              </div>
              <div className="event-modal-right">
                {evt.pnlSol != null ? (
                  <strong className={pnlClass(evt.pnlSol)}>
                    {displaySol(evt.pnlSol, hidePnl, true)} ({pct(evt.pnlPct, true)})
                  </strong>
                ) : null}
                <button
                  type="button"
                  className="event-inspect-btn"
                  onClick={() => {
                    onInspect(evt.positionId);
                    onClose();
                  }}
                >
                  Inspect
                </button>
              </div>
            </article>
          ))}
          {!filtered.length ? <EmptyState loading={false} title="No matching events" detail="Try clearing search query or category filters." /> : null}
        </div>
      </section>
    </div>
  );
}

interface InspectorRow {
  id?: string;
  label: string;
  value: React.ReactNode;
  side?: React.ReactNode;
  tone?: string;
  help?: {
    title: string;
    desc: string;
    humanNote: string;
  };
}

interface InspectorGroup {
  title: string;
  rows: InspectorRow[];
}

function PositionInspector({ position, solPrice }: { position: PaperPosition; solPrice: SolPriceSnapshot | number | null }) {
  const { hidePnl } = useHidePnl();
  const { fiatCurrency } = useFiatCurrency();
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  const pnlSol = finiteNumber(position.pnlSol);
  const pnlPct = finiteNumber(position.pnlPct);
  const currentValue = finiteNumber(position.currentValueSol) ?? (pnlSol == null ? null : Number(position.deployAmountSol || 0) + pnlSol);
  const pnlPoint = Math.max(5, Math.min(95, 50 + (pnlPct ?? 0)));
  const jupiterUrl = jupiterTokenUrl(position.tokenAddress);
  const dexscreenerUrl = dexscreenerTokenUrl(position.tokenAddress);
  const quoteTone = quoteHealthTone(position.dataQualityStatus);
  const readableStatus = quoteHealthLabel(position.dataQualityStatus);
  const readableReason = quoteReasonLabel(position.dataQualityReason);
  const readableSource = quoteSourceLabel(position.quoteSource);
  const ageLabel = quoteAgeLabel(position.quoteAgeMs);
  const gapLabel = monitorGapLabel(position.monitorSampleGapMs);

  const pnlStatus = String(position.pnlValuation?.status || "").toLowerCase();
  const isExecutablePnl = pnlStatus === "fresh_executable" || pnlStatus === "stale_executable" || String(position.primaryPnlModel || "").toLowerCase().includes("executable");
  const pnlSourceDisplay = pnlSol == null
    ? "Belum tersedia"
    : isStaleValuation(position)
      ? "Jupiter Swap · Quote lama"
      : isExecutablePnl ? "Jupiter Swap" : "Market Reference";
  const pnlSourceSide = pnlSol == null
    ? valuationLabel(position)
    : isStaleValuation(position)
      ? `${valuationQuoteAgeLabel(position.pnlValuation?.quoteAgeMs ?? position.exitExecutableQuoteAgeMs)} · last known`
      : isExecutablePnl ? "Fresh executable quote" : "Market Feed";
  const sizeIntegrityDisplay = position.entryQuoteSizeMatches == null
    ? "Belum Ada"
    : position.entryQuoteSizeMatches ? "Valid (100%)" : "Mismatch";

  const stopLogicShort = position.dynamicStopLossEnabled
    ? `Dynamic ATR (SL ${pct(position.slPct)})`
    : position.slPct != null ? `Fixed SL ${pct(position.slPct)}` : "Rule-based SL";

  const trailingShort = position.trailingEnabled
    ? `Aktif (${pct(position.trailingPercent)}) · ${position.trailingArmed ? "ARMED" : "standby"}`
    : "Nonaktif";

  const groups: InspectorGroup[] = [
    {
      title: "KINERJA & MODAL",
      rows: [
        {
          id: "status",
          label: "Status Posisi",
          value: `${String(position.executionMode || "paper").toUpperCase()} · ${position.status.toUpperCase()}`,
          side: shortAddress(position.tokenAddress),
        },
        {
          id: "deployed",
          label: "Modal Masuk",
          value: displaySol(position.deployAmountSol, hidePnl, true),
          side: displayFiat(position.deployAmountSol, solPrice, fiatCurrency, hidePnl),
        },
        {
          id: "currentValue",
          label: "Nilai Posisi",
          value: currentValue == null ? "Belum tersedia" : displaySol(currentValue, hidePnl, true),
          side: currentValue == null ? valuationLabel(position) : displayFiat(currentValue, solPrice, fiatCurrency, hidePnl),
          tone: currentValue == null ? undefined : "",
        },
        {
          id: "unrealizedPnl",
          label: "Unrealized PnL",
          value: pnlSol == null ? "Belum tersedia" : displaySol(pnlSol, hidePnl, true),
          side: pnlPct == null ? valuationLabel(position) : pct(pnlPct, true),
          tone: valuationTone(position).replace("text-", "") || undefined,
        },
        {
          id: "peakPnl",
          label: "PnL Puncak (ATH)",
          value: position.highestPnlPct == null ? "—" : <span className={pnlClass(position.highestPnlPct)}>{pct(position.highestPnlPct, true)}</span>,
          side: "peak run",
        },
      ],
    },
    {
      title: "STRATEGI & RISIKO",
      rows: [
        {
          id: "entryScore",
          label: "Skor Entry",
          value: `${position.entryScore || 0}/100`,
          side: text(position.entryStatus, "PAPER_OPEN"),
          help: {
            title: "Entry Quality Score",
            desc: "Skor agregat kualitas token (0-100) saat screening awal, menggabungkan data aliran dana (flow), distribusi holder, likuiditas, dan keamanan kontrak.",
            humanNote: `Skor ${position.entryScore || 0}/100. Semakin tinggi skor, semakin kuat konfirmasi filter strategi masuk.`,
          },
        },
        {
          id: "stopLogic",
          label: "Stop Loss",
          value: stopLogicShort,
          side: position.slPct != null ? pct(position.slPct) : "Auto",
          help: {
            title: "Stop Loss Engine",
            desc: "Sistem pengaman batas kerugian otomatis.",
            humanNote: position.dynamicStopLossEnabled
              ? `Dynamic ATR: Stop Loss menyesuaikan volatilitas pasar (Multiplier ×${position.dynamicStopMultiplier || 1.5}).`
              : `Fixed SL: Posisi ditutup otomatis jika minus menyentuh ${pct(position.slPct)}.`,
          },
        },
        {
          id: "trailingPolicy",
          label: "Trailing TP",
          value: trailingShort,
          side: position.trailingArmed ? "Armed" : "Waiting",
          help: {
            title: "Trailing Take-Profit Policy",
            desc: "Mekanisme penguncian profit otomatis yang terus membuntuti harga tertinggi (ATH). Jika harga terkoreksi melebihi batas trailing, bot langsung take profit.",
            humanNote: position.trailingEnabled
              ? `Trailing aktif ${pct(position.trailingPercent)}. Profit dikunci saat kenaikan berbalik arah.`
              : "Trailing dinonaktifkan untuk posisi ini.",
          },
        },
        {
          id: "maxHold",
          label: "Max Hold",
          value: Number(position.maxHoldMinutes) > 0 ? `${position.maxHoldMinutes} menit` : "Nonaktif (No Limit)",
          side: Number(position.maxHoldMinutes) > 0 ? text(position.adaptiveExitSource, "timeout") : "disabled",
          help: {
            title: "Max Hold Duration",
            desc: "Batas durasi waktu maksimal memegang token sebelum bot melakukan auto-exit evaluasi.",
            humanNote: Number(position.maxHoldMinutes) > 0
              ? `Max hold aktif ${position.maxHoldMinutes} menit. Posisi otomatis dievaluasi/ditutup jika melewati durasi ini.`
              : "Max hold dinonaktifkan. Posisi keluar murni berdasarkan TP, SL, atau Trailing.",
          },
        },
      ],
    },
    {
      title: "TELEMETRI & KESEHATAN DATA",
      rows: [
        {
          id: "quoteHealth",
          label: "Quote Health",
          value: readableStatus,
          side: `${readableSource} · ${ageLabel}`,
          tone: quoteTone,
          help: {
            title: "Kualitas Feed Harga (Quote Health)",
            desc: "Status kesehatan koneksi dan kesegaran harga realtime token.",
            humanNote: `${readableReason || "Feed harga normal realtime"} · Sumber: ${readableSource} · Gap sampling: ${gapLabel || "normal"}.`,
          },
        },
        {
          id: "pnlSource",
          label: "Model PnL",
          value: pnlSourceDisplay,
          side: pnlSourceSide,
          tone: pnlSol == null ? undefined : isStaleValuation(position) ? "warning" : isExecutablePnl ? "positive" : "warning",
          help: {
            title: "PnL Calculation Model",
            desc: "Metode perhitungan keuntungan/kerugian token.",
            humanNote: pnlSol == null
              ? "Valuasi belum tersedia karena tidak ada quote jual executable yang dapat dipakai."
              : isStaleValuation(position)
              ? "Quote Jupiter Swap terakhir sudah lama; nilai ditampilkan sebagai last known dan belum dianggap fresh."
              : isExecutablePnl
              ? "Estimasi nilai jual token dari quote Jupiter; hasil transaksi dan biaya dapat berbeda."
              : "Market Feed: Dihitung dari perbandingan harga pasar referensi.",
          },
        },
        {
          id: "sizeIntegrity",
          label: "Integritas Size",
          value: sizeIntegrityDisplay,
          side: position.entryQuoteInputSol != null ? (hidePnl ? MASKED_SOL : `${sol(position.entryQuoteInputSol, true)} SOL`) : undefined,
          tone: position.entryQuoteSizeMatches === true ? "positive" : position.entryQuoteSizeMatches === false ? "negative" : "warning",
          help: {
            title: "Position Size Integrity",
            desc: "Pengecekan kecocokan modal posisi terhadap kuotasi eksekusi swap.",
            humanNote: "Memvalidasi agar tidak terjadi ketidaksesuaian ukuran order antara simulasi dan eksekutor.",
          },
        },
        {
          id: "lastCheck",
          label: "Update Terakhir",
          value: `${clock(position.lastCheckedAt)} WIB`,
          side: (jupiterUrl || dexscreenerUrl) ? (
            <span className="token-ca-links">
              {jupiterUrl ? <a className="token-ca-link" href={jupiterUrl} target="_blank" rel="noreferrer" title={position.tokenAddress || undefined}>Jup ↗</a> : null}
              {dexscreenerUrl ? <a className="token-ca-link" href={dexscreenerUrl} target="_blank" rel="noreferrer" title={position.tokenAddress || undefined}>Dex ↗</a> : null}
            </span>
          ) : undefined,
        },
      ],
    },
  ];

  return (
    <div className="position-inspector-body">
      <div className="position-pipeline-band" aria-label="Position Flow Conduit">
        <div className="pipeline-header">
          <div className="pipeline-header-left">
            <span className="pipeline-tag">LIVE CONDUIT</span>
            <span className="pipeline-arm-tag">{position.entrySetup || "RUNNER"}</span>
          </div>
          <div className="pipeline-header-right">
            <span className={`pipeline-pnl-badge ${pnlSol == null ? "" : pnlSol > 0 ? "positive" : pnlSol < 0 ? "negative" : ""}`}>
              {pnlPct == null ? "Belum tersedia" : <AnimatedValue value={pnlPct} format={(v) => pct(v, true)} durationMs={380} flash={false} />}
            </span>
          </div>
        </div>

        <div className="pipeline-canvas">
          {/* Left Node: Token Origin */}
          <div className="pipeline-node node-left" title={`Token: ${position.name}`}>
            <div className="node-avatar-wrap">
              <TokenMark
                name={position.name}
                logo={position.tokenLogoUrl || position.logoUrl}
                seed={position.tokenAddress}
                mint={position.tokenAddress}
              />
              <div className="node-ping-ring" />
            </div>
            <div className="node-info">
              <b className="node-title">{position.name}</b>
              <span className="node-meta">
                {position.entryPrice ? `$${compact(position.entryPrice)}` : "ENTRY"}
              </span>
            </div>
          </div>

          {/* Center Energy Conduit Line */}
          <div className="pipeline-conduit-track">
            <svg className="conduit-svg" viewBox="0 0 100 24" preserveAspectRatio="none">
              <defs>
                <linearGradient id="conduitBeamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#a855f7" stopOpacity="0.9" />
                  <stop offset="25%" stopColor="#20d7ff" stopOpacity="1" />
                  <stop offset="65%" stopColor="#00ffaa" stopOpacity="1" />
                  <stop offset="100%" stopColor="#ffb703" stopOpacity="1" />
                </linearGradient>
                <linearGradient id="conduitGlowGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="rgba(168, 85, 247, 0.45)" />
                  <stop offset="50%" stopColor="rgba(32, 215, 255, 0.6)" />
                  <stop offset="100%" stopColor="rgba(255, 183, 3, 0.5)" />
                </linearGradient>
              </defs>
              <line x1="0" y1="12" x2="100" y2="12" className="conduit-tube-glow" />
              <line x1="0" y1="12" x2="100" y2="12" className="conduit-tube" />
              <line x1="0" y1="12" x2="100" y2="12" className="conduit-laser-beam" />
              <line x1="0" y1="12" x2="100" y2="12" className="conduit-laser-spark" />
              <line x1="0" y1="12" x2="100" y2="12" className="conduit-pulse-line" />
            </svg>

            {/* Dense, high-energy sparkling stream field */}
            <div className="conduit-sparkle-field" aria-hidden="true">
              <span className="sparkle-particle sp-1" />
              <span className="sparkle-particle sp-2" />
              <span className="sparkle-particle sp-3" />
              <span className="sparkle-particle sp-4" />
              <span className="sparkle-particle sp-5" />
              <span className="sparkle-particle sp-6" />
              <span className="sparkle-particle sp-7" />
              <span className="sparkle-particle sp-8" />
              <span className="sparkle-particle sp-9" />
              <span className="sparkle-particle sp-10" />
              <span className="sparkle-particle sp-11" />
              <span className="sparkle-particle sp-12" />
              <span className="sparkle-particle sp-13" />
              <span className="sparkle-particle sp-14" />
              <span className="sparkle-particle sp-15" />
              <span className="sparkle-particle sp-16" />
              <span className="sparkle-glimmer g-1" />
              <span className="sparkle-glimmer g-2" />
              <span className="sparkle-glimmer g-3" />
              <span className="sparkle-glimmer g-4" />
              <span className="sparkle-glimmer g-5" />
              <span className="sparkle-glimmer g-6" />
              <span className="sparkle-glimmer g-7" />
              <span className="sparkle-glimmer g-8" />
              <span className="sparkle-glimmer g-9" />
              <span className="sparkle-glimmer g-10" />
              <span className="sparkle-glimmer g-11" />
              <span className="sparkle-glimmer g-12" />
            </div>

            {/* Dynamic Real-time Floating PnL Core Orb */}
            <div
              className={`pipeline-core-orb ${pnlSol == null ? "orb-neutral" : pnlSol > 0 ? "orb-profit" : pnlSol < 0 ? "orb-drawdown" : "orb-neutral"}`}
              style={{ left: `${pnlPoint}%` }}
              title={pnlSol == null || pnlPct == null ? "Current PnL: belum tersedia" : `Current PnL: ${pct(pnlPct, true)} (${displaySol(pnlSol, hidePnl, true)})`}
            >
              <div className="orb-singularity" />
              <div className="orb-pulse-ring" />
              <div className="orb-tooltip">
                <b>{pnlPct == null ? "Belum tersedia" : <AnimatedValue value={pnlPct} format={(v) => pct(v, true)} durationMs={380} flash={false} />}</b>
              </div>
            </div>
          </div>

          {/* Right Node: Solana Vault Destination */}
          <div className="pipeline-node node-right" title="Target: Solana Vault">
            <div className="node-info align-right">
              <b className="node-title">SOL VAULT</b>
              <span className="node-meta">TARGET</span>
            </div>
            <div className="node-avatar-wrap vault-wrap">
              <img src={solLogo} alt="Solana" className="sol-vault-logo" />
              <div className="node-ping-ring gold" />
            </div>
          </div>
        </div>
      </div>
      <div className="position-detail-list">
        {groups.map((grp) => (
          <div key={grp.title} className="position-inspector-group">
            <div className="inspector-group-title">{grp.title}</div>
            {grp.rows.map((row) => (
              <div
                key={row.id || row.label}
                className="position-detail-row"
                onMouseEnter={() => row.help ? setActiveTooltip(row.id || row.label) : undefined}
                onMouseLeave={() => setActiveTooltip(null)}
              >
                <span className="detail-row-label">
                  {row.label}
                  {row.help ? <Info size={11} className="detail-info-icon" /> : null}
                </span>
                <div className="detail-row-values">
                  <b className={row.tone ? `text-${row.tone}` : ""}>{row.value}</b>
                  {row.side ? <small className={row.tone ? `text-${row.tone}` : ""}>{row.side}</small> : null}
                </div>
                {activeTooltip === (row.id || row.label) && row.help ? (
                  <div className="inspect-metric-tooltip place-top align-right" role="tooltip">
                    <strong><Info size={13} /> {row.help.title}</strong>
                    <p>{row.help.desc}</p>
                    <div className="human-note">
                      💡 {row.help.humanNote}
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ))}
        <button className="position-note-edit" aria-label="Edit position note"><Pencil /></button>
      </div>
    </div>
  );
}

function statusLabel(position: PaperPosition) {
  if (position.severeRisk) return "danger watch";
  if (position.pnlSol != null && position.pnlSol > 0) return "profit zone";
  if (position.pnlSol != null && position.pnlSol < 0) return "drawdown zone";
  return "entry zone";
}
