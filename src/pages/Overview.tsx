import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  BrainCircuit,
  CirclePower,
  Filter,
  Link2,
  MoreVertical,
  Play,
  Pause,
  RefreshCw,
  Shield,
  Square,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AnimatedValue, Badge, Button, EmptyState, PageIntro, Panel, ProgressBar, REDUCED_MOTION, Skeleton, StatCard, TokenMark } from "../components/ui";
import { agentApi, useDashboardData } from "../lib/data";
import { clock, duration, pct, sol, text, usd } from "../lib/format";

const CustomTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    const isPositiveTrade = data.tradePnl >= 0;
    const isPositiveCumulative = data.value >= 0;
    const isPctMode = data.metricMode === "pct";
    return (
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
            {sol(data.tradePnl, true)}
          </strong>
        </div>
        <div className="tooltip-row">
          <span>{isPctMode ? "Cumulative ROI:" : "Cumulative PnL:"}</span>
          <strong className={isPositiveCumulative ? "text-positive" : "text-negative"}>
            {isPctMode ? pct(data.value, true) : sol(data.value, true)}
          </strong>
        </div>
      </div>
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

export function OverviewPage() {
  const { status, positions, summary, progress, account, decisions, logs, equity, solPrice, loading, refresh, applyStatus } = useDashboardData();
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
  const open = (positions?.positions || []).filter((position) => position.status.toUpperCase() === "OPEN");
  const runnerOnline = status
    ? (status.runnerRunning ?? status.running ?? status.status?.toUpperCase() !== "STOPPED")
    : false;
  const entriesEnabled = status
    ? (status.entriesEnabled ?? status.status?.toUpperCase() === "RUNNING")
    : false;
  const entryState = !runnerOnline ? "Agent Offline" : entriesEnabled ? "Entry Search Active" : "Entries Paused";

  const chartData = useMemo(() => {
    const allPositions = [...(positions?.positions || [])]
      .sort((a, b) => new Date(a.openedAt || 0).getTime() - new Date(b.openedAt || 0).getTime());
    
    if (allPositions.length === 0) {
      return [
        { label: "Start", tokenName: "Start", value: 0, tradePnl: 0, tradePnlPct: 0, status: "CLOSED", index: 0, metricMode: chartMode }
      ];
    }

    const sliceCount = tradeFilter === "all" ? 0 : Number(tradeFilter);
    const list = sliceCount > 0 ? allPositions.slice(-sliceCount) : allPositions;
    
    let currentPnlSol = 0;
    let currentPnlPct = 0;
    const startIndex = sliceCount > 0 ? Math.max(0, allPositions.length - sliceCount) : 0;

    return list.map((trade, index) => {
      const isClosed = trade.status.toUpperCase() === "CLOSED";
      const deployAmount = Number(trade.deployAmountSol || 0.05);
      
      const tradePnlPct = Number(trade.pnlPct || 0);
      let tradePnlSol = trade.pnlSol != null ? Number(trade.pnlSol) : (deployAmount * tradePnlPct / 100);
      if (isNaN(tradePnlSol)) tradePnlSol = 0;

      currentPnlSol += tradePnlSol;
      currentPnlPct += tradePnlPct;

      return {
        label: `#${startIndex + index + 1}`,
        tokenName: trade.name,
        value: chartMode === "pct" ? currentPnlPct : currentPnlSol,
        tradePnl: tradePnlSol,
        tradePnlPct: tradePnlPct,
        status: trade.status.toUpperCase(),
        index: startIndex + index + 1,
        metricMode: chartMode,
      };
    });
  }, [positions, tradeFilter, chartMode]);

  const chartValues = chartData.map((point) => Number(point.value)).filter((val) => !isNaN(val));
  const chartMin = chartValues.length ? Math.min(...chartValues) : 0;
  const chartMax = chartValues.length ? Math.max(...chartValues) : 0.01;
  const chartRange = chartMax - chartMin;
  const chartPadding = chartRange > 0.00001 ? chartRange * 0.12 : (chartMode === "pct" ? 5 : 0.005);
  const totalPnl = summary?.totalPnlSol ?? status?.pnl.totalSol ?? 0;
  const roi = summary?.roiPct ?? account?.roiPct ?? 0;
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
        events.push({
          id: `position-${position.id}-monitor-${checkedAtMs}`,
          at: position.lastCheckedAt,
          atMs: checkedAtMs,
          category: "trades",
          label: "MONITOR",
          message: `${position.name} OPEN · PnL ${sol(position.pnlSol, true)} (${pct(position.pnlPct, true)}) · risk ${Math.round(Number(position.riskScore || 0))}%`,
          tone: Number(position.pnlSol || 0) < 0 ? "warning" : "info",
        });
      }

      if (String(position.status).toUpperCase() === "CLOSED" && position.closedAt) {
        const closedAtMs = eventTime(position.closedAt);
        events.push({
          id: `position-${position.id}-closed`,
          at: position.closedAt,
          atMs: closedAtMs,
          category: "trades",
          label: "EXIT",
          message: `${position.name} closed · ${text(position.exitReason, "exit")} · PnL ${sol(position.pnlSol, true)} (${pct(position.pnlPct, true)})`,
          tone: Number(position.pnlSol || 0) >= 0 ? "success" : "danger",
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
          ? `Runner PID ${status.pid || "—"} online · entries ${entriesEnabled ? "active" : "paused"} · ${status.counts?.open || 0} open position${status.counts?.open === 1 ? "" : "s"}`
          : "Runner offline · dashboard API remains available",
        tone: runnerOnline ? "success" : "danger",
      });
    }

    return events;
  }, [decisions, entriesEnabled, logs, positions, runnerOnline, status]);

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
      <PageIntro kicker="AI TRADING AGENT" title="Lumyn The Charon Trenches Agent" description="Autonomous degen trading. Executed with precision." />

      <div className="overview-primary">
        <Panel className="runner-panel">
          <div className="runner-heading">
            <div><span>ENTRY SEARCH CONTROL</span><h2>{entryState}</h2><p>Pause or resume new entries without stopping open-position monitoring.</p></div>
            <Badge tone={!runnerOnline || !entriesEnabled ? "amber" : "green"}><CirclePower />{!runnerOnline ? "BOT OFFLINE" : entriesEnabled ? "ENTRIES ON" : "ENTRIES PAUSED"}</Badge>
          </div>
          <div className="runner-metrics">
            <div><span>PAPER EQUITY</span><b className="text-cyan"><AnimatedValue value={account?.totalEquitySol} format={(v) => sol(v)} flash={false} /></b><small>ROI {pct(roi, true)}</small></div>
            <div><span>RESERVED</span><b><AnimatedValue value={account?.reservedSol ?? summary?.openDeploySol} format={(v) => sol(v)} flash={false} /></b><small>{summary?.openCount || 0} open paper</small></div>
            <div><span>UNREALIZED</span><b className={Number(summary?.unrealizedPnlSol || 0) >= 0 ? "text-positive" : "text-negative"}><AnimatedValue value={summary?.unrealizedPnlSol} format={(v) => sol(v, true)} /></b><small>live open PnL</small></div>
            <div><span>REALIZED</span><b className={Number(summary?.realizedPnlSol || 0) >= 0 ? "text-positive" : "text-negative"}><AnimatedValue value={summary?.realizedPnlSol} format={(v) => sol(v, true)} /></b><small>{summary?.closedCount || 0} closed</small></div>
          </div>
          <div className="runner-actions">
            <Button tone={entriesEnabled ? "danger" : "primary"} onClick={() => void toggleEntries()} disabled={entryControlBusy || !runnerOnline}>
              {entriesEnabled ? <Square /> : <Play />}
              {entryControlBusy ? (entriesEnabled ? "Pausing…" : "Resuming…") : !runnerOnline ? "Run npm start" : entriesEnabled ? "Stop Entries" : "Resume Entries"}
            </Button>
          </div>
          <p className={`runner-foot ${runnerOnline && entriesEnabled ? "online" : ""} ${runnerMessage?.error ? "error" : ""}`}>{runnerMessage?.text || (!runnerOnline ? "Bot offline — run npm start from the project terminal." : entriesEnabled ? "Bot online: searching entries and monitoring open positions." : "New entries stopped; open positions are still monitored.")}</p>
          <div className="runner-decoration" aria-hidden="true" />
        </Panel>

        <Panel
          className="performance-panel"
          title="PNL / PORTFOLIO PERFORMANCE"
          action={
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <div className="chart-filter-tabs">
                <button
                  className={`chart-filter-tab ${chartMode === "sol" ? "active" : ""}`}
                  onClick={() => setChartMode("sol")}
                  title="Cumulative SOL PnL"
                >
                  SOL
                </button>
                <button
                  className={`chart-filter-tab ${chartMode === "pct" ? "active" : ""}`}
                  onClick={() => setChartMode("pct")}
                  title="Cumulative ROI %"
                >
                  % ROI
                </button>
              </div>

              <div className="chart-filter-tabs">
                {(["all", "100", "50", "25", "10"] as const).map((val) => (
                  <button
                    key={val}
                    className={`chart-filter-tab ${tradeFilter === val ? "active" : ""}`}
                    onClick={() => setTradeFilter(val)}
                  >
                    {val === "all" ? "ALL" : val}
                  </button>
                ))}
              </div>
            </div>
          }
        >
          <div className="chart-summary">
            <span>{chartMode === "pct" ? "Cumulative ROI % performance" : "Open + closed trades by latest PnL"}</span>
            <strong className={totalPnl >= 0 ? "text-positive" : "text-negative"}><AnimatedValue value={totalPnl} format={(v) => sol(v, true)} /></strong>
            <small><b>{pct(roi, true)}</b><i>≈ {usd(totalPnl, solPrice?.priceUsd)}</i></small>
          </div>
          <div className="chart-wrap overview-chart">
            <ResponsiveContainer width="100%" height="100%">
              {/* No remount key: the mounted Area morphs between filter/mode
                  states instead of snapping to a freshly drawn chart. */}
              <AreaChart data={chartData} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                <defs><linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#21d4fd" stopOpacity={0.28} /><stop offset="1" stopColor="#21d4fd" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="rgba(118,160,201,.055)" vertical={false} />
                <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={42} tick={{ fill: "#60738a", fontSize: 9 }} tickLine={false} axisLine={false} padding={{ left: 10, right: 10 }} />
                <YAxis hide type="number" domain={[chartMin - chartPadding, chartMax + chartPadding]} />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  isAnimationActive={!REDUCED_MOTION}
                  animationBegin={0}
                  animationDuration={520}
                  animationEasing="ease-out"
                  type="linear"
                  dataKey="value"
                  stroke="#25d8f8"
                  strokeWidth={2.8}
                  fill="url(#equityFill)"
                  activeDot={{ r: 3.5, strokeWidth: 0 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-footer-metrics">
            <span>BEST TOKEN <b>{summary?.bestPosition?.name || "—"} <i className="text-positive">{summary?.bestPosition ? pct(summary.bestPosition.pnlPct, true) : ""}</i></b></span>
            <span>WORST TOKEN <b>{summary?.worstPosition?.name || "—"} <i className="text-negative">{summary?.worstPosition ? pct(summary.worstPosition.pnlPct, true) : ""}</i></b></span>
            <span>TOTAL TRADES <b>{summary?.totalPositions || 0}</b></span>
            <span>WIN RATE <b>{pct(summary?.winRatePct)}</b></span>
          </div>
        </Panel>

        <Panel className="decision-panel" title="LUMYN DECISION FEED" icon={<BrainCircuit size={18} />} action={<button className={`filter-button ${acceptedOnly ? "active" : ""}`} onClick={() => setAcceptedOnly((value) => !value)}><Filter />Filter</button>}>
          <div className="decision-list">
            {filteredDecisions.slice(0, 6).map((decision) => {
              const tone = decision.tone === "accepted" ? "green" : decision.tone === "rejected" ? "red" : decision.tone === "risk" ? "amber" : "violet";
              const label = decision.tone === "accepted" ? "ENTERED" : decision.status || decision.tone || "DECISION";
              const headline = decision.tone === "accepted" && decision.token_name
                ? `Opened ${decision.token_name}`
                : decision.summary || decision.token_name || decision.token || "Market decision";
              return (
                <article className={`decision-card tone-${tone}`} key={decision.id}>
                  <span className="decision-icon"><i /></span>
                  <div><Badge tone={tone}>{label.toUpperCase()}</Badge><strong>{headline}</strong><p>{decision.reason}</p></div>
                  <time>{clock(decision.ts)} WIB</time>
                </article>
              );
            })}
            {!filteredDecisions.length ? (loading ? <Skeleton rows={3} /> : <EmptyState title={acceptedOnly ? "No entered trades" : "No decisions reported"} />) : null}
          </div>
          <a className="panel-link" href="#/signals">View full feed →</a>
        </Panel>
      </div>

      <div className="stat-grid five overview-stats">
        <StatCard icon={<Wallet />} label="TOTAL PNL" value={<AnimatedValue value={totalPnl} format={(v) => sol(v, true)} />} detail={<>Realized: {sol(summary?.realizedPnlSol, true)} <b className={roi >= 0 ? "text-positive" : "text-negative"}>Avg: {pct(roi, true)}</b></>} tone={totalPnl >= 0 ? "green" : "red"} />
        <StatCard icon={<Activity />} label="ACTIVE POSITIONS" value={<AnimatedValue value={summary?.openCount || 0} flash={false} />} detail={`${summary?.openCount || 0} open, ${summary?.closedCount || 0} closed`} tone="green" />
        <StatCard icon={<Target />} label="WIN RATE" value={<AnimatedValue value={summary?.winRatePct} format={(v) => pct(v)} flash={false} />} detail={`${summary?.winCount || 0} wins / ${summary?.lossCount || 0} losses`} tone="violet" />
        <StatCard icon={<Shield />} label="CAPITAL USED" value={<AnimatedValue value={summary?.openDeploySol} format={(v) => sol(v)} flash={false} />} detail={`Total: ${sol(summary?.totalDeploySol)}`} tone="amber" />
        <StatCard icon={<Link2 />} label="STRATEGY SAMPLE" value={<AnimatedValue value={progressPct} format={(v) => pct(v)} flash={false} />} detail={`${progress?.completedTrades || 0} closed · ${progress?.totalTrades || 0} / ${progress?.targetTrades || 100} slots`} tone="cyan" />
      </div>

      <div className="overview-lower">
        <Panel title={`OPEN TRADES (${open.length})`} icon={<Activity size={18} />} className="live-positions">
          <div className="data-table compact-table">
            <div className="table-row table-head"><span>TOKEN</span><span>ENTRY METHOD</span><span>ENTRY</span><span>PNL</span><span>AGE</span><span>RISK</span><span>STATUS</span><span /></div>
            {open.slice(0, 5).map((position) => {
              const activeRisk = Math.max(0, Math.min(100, Number(position.riskScore ?? 100)));
              return (
                <div className="table-row" key={position.id}>
                  <span className="token-cell"><TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} /><b>{position.name}</b></span>
                  <span>{text(position.strategyName || position.strategy || position.entryMethod)}<small>{text(position.entryLabel, "v1.0.0")}</small></span>
                  <span><b>{sol(position.deployAmountSol)}</b><small>{usd(position.deployAmountSol, solPrice?.priceUsd)}</small></span>
                  <span className={position.pnlSol >= 0 ? "text-positive" : "text-negative"}><b>{pct(position.pnlPct, true)}</b><small>{sol(position.pnlSol, true)}</small></span>
                  <span><b>{duration(position.holdMinutes)}</b></span>
                  <span className="risk-cell"><b>{Math.round(activeRisk)}% Active</b><ProgressBar value={activeRisk} tone="green" /></span>
                  <span><Badge tone="green">OPEN</Badge></span>
                  <span><button className="more-button" aria-label={`Open ${position.name} actions`} onClick={() => { window.location.hash = "/positions"; }}><MoreVertical /></button></span>
                </div>
              );
            })}
            {!open.length ? (loading ? <Skeleton rows={4} /> : <EmptyState title="No open positions" detail="Lumyn is ready for the next eligible signal." />) : null}
          </div>
          <a className="panel-link" href="#/positions">View all positions →</a>
        </Panel>

        <Panel
          title="AGENT TERMINAL"
          icon={<span className="terminal-prompt">›_</span>}
          action={
            <div className="terminal-actions">
              <button className={terminalPaused ? "active warning" : ""} onClick={toggleTerminalPause} title={terminalPaused ? "Resume live feed" : "Pause live feed"}>{terminalPaused ? <Play /> : <Pause />}<span>{terminalPaused ? "Resume" : "Pause"}</span></button>
              <button className={terminalFollow ? "active" : ""} onClick={() => setTerminalFollow((value) => !value)} title="Toggle automatic scrolling"><ArrowDownToLine /><span>Follow</span></button>
              <button onClick={() => terminalClearedAt == null ? setTerminalClearedAt(Date.now()) : setTerminalClearedAt(null)} title={terminalClearedAt == null ? "Clear terminal" : "Restore terminal history"}>{terminalClearedAt == null ? <Trash2 /> : <RefreshCw />}<span>{terminalClearedAt == null ? "Clear" : "Restore"}</span></button>
            </div>
          }
          className="terminal-panel"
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
                <time>[{clock(event.at)}]</time><b>{event.label}</b><span>{event.message}</span>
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
