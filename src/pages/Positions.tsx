import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  ChevronRight,
  CircleX,
  CircleDashed,
  Copy,
  ExternalLink,
  Link2,
  MoreVertical,
  Pencil,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { Badge, EmptyState, PageIntro, Panel, ProgressBar, StatCard, TokenMark } from "../components/ui";
import { agentApi, dashboardFetch, type PaperPosition, useDashboardData } from "../lib/data";
import { clock, compact, pct, relativeDate, sol, text, usd } from "../lib/format";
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

function pnlClass(value: unknown) {
  const amount = Number(value || 0);
  return amount > 0 ? "text-positive" : amount < 0 ? "text-negative" : "";
}

function stopLossBuffer(position: PaperPosition) {
  const stopLossPct = Number(position.slPct);
  const currentPnlPct = Number(position.pnlPct);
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
  pnlSol?: number;
  pnlPct?: number;
  exitReason?: string;
}

export function PositionsPage() {
  const { positions, summary, solPrice, loading, refresh } = useDashboardData();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [showEventsModal, setShowEventsModal] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dropdownMenu, setDropdownMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyCaptureId, setBusyCaptureId] = useState<string | null>(null);
  const [inspectTradeId, setInspectTradeId] = useState<string | null>(null);
  const [inspectNote, setInspectNote] = useState("");
  const [inspectNoteState, setInspectNoteState] = useState<"idle" | "loading" | "saving" | "saved" | "error">("idle");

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
          title: `Position closed: ${pos.exitReason || "EXIT"}`,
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
    const handleClickOutside = () => setDropdownMenu(null);
    window.addEventListener("click", handleClickOutside);
    window.addEventListener("scroll", handleClickOutside, true);
    return () => {
      window.removeEventListener("click", handleClickOutside);
      window.removeEventListener("scroll", handleClickOutside, true);
    };
  }, []);

  const selected = open.find((position) => position.id === selectedId) || open[0] || null;
  const inspectTrade = open.find((position) => position.id === inspectTradeId) || null;
  const selectedLive = String(selected?.executionMode || "dry_run").toLowerCase() === "live";
  const tableRows = open;
  const eventRows = allEvents.slice(0, 3);
  const pnlSeries = open.slice(-18).map((position) => Number(position.pnlSol || 0));
  const deployedSeries = open.slice(-18).map((position, index) => Number(position.deployAmountSol || 0) + index / 1000);
  const winSeries = (positions?.positions || []).slice(-18).map((position) => Math.max(0, Number(position.pnlPct || 0)));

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
      setDropdownMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setDropdownMenu({
      id: positionId,
      top: Math.max(12, Math.min(rect.top - 7, window.innerHeight - 198)),
      left: Math.max(12, rect.left - 246),
    });
  };

  const inspectSelected = () => {
    if (!selected) return;
    setInspectTradeId(selected.id);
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

  const updateSelectedPosition = async (action: "close" | "tp25" | "tp50") => {
    if (!selected) return;
    await updatePositionById(selected, action);
  };

  const copyCa = (tokenAddress?: string, posId?: string) => {
    if (!tokenAddress) return;
    void navigator.clipboard.writeText(tokenAddress);
    if (posId) {
      setCopiedId(posId);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const captureOpenPositionPnlCard = async (posId: string, format: string = "usd") => {
    setBusyCaptureId(posId);
    try {
      const url = `/api/paper/pnl-card?positionId=${encodeURIComponent(posId)}&format=${encodeURIComponent(format)}`;
      const response = await dashboardFetch(url, { headers: { accept: "image/png" } });
      if (!response.ok) throw new Error("Failed to extract PnL card for open position");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `lumyn-pnl-${posId}-${format}-${new Date().toISOString().slice(0, 10)}.png`;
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
        <StatCard icon={<Activity />} label="ACTIVE POSITIONS" value={summary?.openCount || open.length} detail={`${open.length} paper open`} tone="cyan" spark={pnlSeries} />
        <StatCard icon={<Link2 />} label="TOTAL DEPLOYED" value={sol(summary?.openDeploySol)} detail={usd(summary?.openDeploySol, solPrice?.priceUsd)} tone="cyan" spark={deployedSeries} />
        <StatCard icon={<Target />} label="OPEN PAPER PNL" value={<span className={pnlClass(summary?.unrealizedPnlSol)}>{sol(summary?.unrealizedPnlSol, true)}</span>} detail={<span className={pnlClass(open.reduce((total, position) => total + Number(position.pnlPct || 0), 0))}>{pct(open.length ? open.reduce((total, position) => total + Number(position.pnlPct || 0), 0) / open.length : 0, true)}</span>} tone={Number(summary?.unrealizedPnlSol || 0) < 0 ? "red" : "cyan"} spark={pnlSeries} />
        <StatCard icon={<Shield />} label="WIN RATE" value={pct(summary?.winRatePct)} detail={`${summary?.closedCount || 0} closed / ${summary?.totalPositions || positions?.total || 0} total`} tone="cyan" spark={winSeries} />
      </div>

      <div className="open-trades-dashboard">
        <div className="open-trades-left">
          <Panel className="open-positions-panel" title="OPEN POSITIONS" icon={<Activity size={17} />}>
            <div className="data-table open-positions-table">
              <div className="table-row table-head"><span>TOKEN</span><span>ENTRY METHOD</span><span>ENTRY MCAP</span><span>CURRENT MCAP</span><span>PNL</span><span>AGE</span><span>SL BUFFER</span><span>ACT</span></div>
              {tableRows.map((position) => {
                const slBuffer = stopLossBuffer(position);
                const isLive = String(position.executionMode).toLowerCase() === "live";
                return (
                  <div role="button" tabIndex={0} className={`table-row ${selected?.id === position.id ? "selected" : ""}`} key={position.id} onClick={() => setSelectedId(position.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setSelectedId(position.id); }}>
                    <span className="token-cell"><TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} /><span><b>{position.name}</b><small>{shortAddress(position.tokenAddress)}</small></span></span>
                    <span><b>{text(position.strategyName || position.strategy || position.entryMethod)}</b><small><Badge tone={isLive ? "red" : "violet"}>{isLive ? "LIVE" : "PAPER"}</Badge></small></span>
                    <span><b>{marketCap(position.entryMcap)}</b><small>{position.entryMcap ? `$${Math.round(position.entryMcap).toLocaleString("en-US")} USD` : "—"}</small></span>
                    <span><b>{marketCap(position.currentMcap)}</b><small>{position.currentMcap ? `$${Math.round(position.currentMcap).toLocaleString("en-US")} USD` : "—"}</small></span>
                    <span className={pnlClass(position.pnlSol)}><b>{sol(position.pnlSol, true)}</b><small>{pct(position.pnlPct, true)}</small></span>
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
                  <span className={`event-pulse ${evt.type === "CLOSED" ? ((evt.pnlSol || 0) >= 0 ? "win" : "loss") : ""}`}>
                    <Activity />
                  </span>
                  <b>{evt.title}</b>
                  <Badge tone="violet">{evt.name}</Badge>
                  <span className="event-strategy">{text(evt.strategy, "rule_based_v0_1")}</span>
                  <time>{relativeDate(evt.timestamp)}</time>
                  <strong className={pnlClass(evt.pnlSol)}>
                    {evt.pnlPct !== undefined ? pct(evt.pnlPct, true) : ""}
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
            {selected ? <PositionInspector position={selected} solPrice={solPrice?.priceUsd || 0} /> : <EmptyState loading={loading} title="Select a position" />}
          </Panel>

          <Panel className="position-actions-panel" title="POSITION ACTIONS" icon={<Target size={17} />}>
            <div className="position-action-grid">
              <button type="button" disabled={!selected || Boolean(busyAction)} onClick={inspectSelected}><Rocket /><b>Inspect</b><small>Read Details</small></button>
              <button type="button" disabled={!selected || Boolean(busyAction)} onClick={() => void updateSelectedPosition("close")}><CircleX /><b>{busyAction === "close" ? "Closing…" : selectedLive ? "Live Sell" : "Dry Sell"}</b><small>{selectedLive ? "Sell On-chain" : "Close Paper"}</small></button>
              <button type="button" disabled={!selected || Boolean(busyAction)} onClick={() => void updateSelectedPosition("tp25")}><Target /><b>{busyAction === "tp25" ? "Saving…" : "TP +25%"}</b><small>Set Take Profit</small></button>
              <button type="button" disabled={!selected || Boolean(busyAction)} onClick={() => void updateSelectedPosition("tp50")}><Target /><b>{busyAction === "tp50" ? "Saving…" : "TP +50%"}</b><small>Set Take Profit</small></button>
            </div>
          </Panel>
        </div>
      </div>

      {inspectTrade ? createPortal(
        <TradeInspectModal
          position={inspectTrade}
          solPrice={solPrice?.priceUsd || 0}
          note={inspectNote}
          noteState={inspectNoteState}
          onClose={() => setInspectTradeId(null)}
          onNoteChange={(value) => { setInspectNote(value); setInspectNoteState("idle"); }}
          onSaveNote={() => void saveInspectNote()}
        />,
        document.body,
      ) : null}

      {dropdownMenu && (() => {
        const targetPos = open.find((p) => p.id === dropdownMenu.id);
        if (!targetPos) return null;
        return (
          <div
            className="history-dropdown-menu history-dropdown-menu-portal"
            style={{ position: "fixed", top: `${dropdownMenu.top}px`, left: `${dropdownMenu.left}px`, zIndex: 99999 }}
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
            <div className="token-pnl-capture">
              <span>CAPTURE TOKEN PNL</span>
              <div>
                {([
                  ["usd", "USD"],
                  ["sol", "SOL"],
                  ["pct", "%"],
                  ["sol_pct", "SOL + %"],
                  ["usd_sol", "USD + SOL"],
                  ["usd_pct", "USD + %"],
                ] as const).map(([format, label]) => (
                  <button
                    key={format}
                    disabled={busyCaptureId === targetPos.id}
                    className={busyCaptureId === targetPos.id ? "busy" : ""}
                    onClick={() => {
                      setDropdownMenu(null);
                      void captureOpenPositionPnlCard(targetPos.id, format);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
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
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "opened" | "closed_win" | "closed_loss">("all");

  const filtered = useMemo(() => {
    return events.filter((evt) => {
      if (filter === "opened" && evt.type !== "OPENED") return false;
      if (filter === "closed_win" && (evt.type !== "CLOSED" || (evt.pnlSol || 0) < 0)) return false;
      if (filter === "closed_loss" && (evt.type !== "CLOSED" || (evt.pnlSol || 0) >= 0)) return false;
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
                <span className={`event-badge-icon ${evt.type === "OPENED" ? "open" : (evt.pnlSol || 0) >= 0 ? "win" : "loss"}`}>
                  {evt.type === "OPENED" ? <Activity size={14} /> : (evt.pnlSol || 0) >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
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
                {evt.pnlSol !== undefined ? (
                  <strong className={pnlClass(evt.pnlSol)}>
                    {sol(evt.pnlSol, true)} ({pct(evt.pnlPct, true)})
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

function PositionInspector({ position, solPrice }: { position: PaperPosition; solPrice: number }) {
  const currentValue = Number(position.deployAmountSol || 0) + Number(position.pnlSol || 0);
  const pnlPoint = Math.max(5, Math.min(95, 50 + Number(position.pnlPct || 0)));
  const stopLogic = [position.slPct != null ? `SL ${pct(position.slPct)}` : "SL", position.trailingEnabled ? "trailing" : null, position.severeRisk ? "danger" : null].filter(Boolean).join(" / ");
  const jupiterUrl = jupiterTokenUrl(position.tokenAddress);
  const detailRows: Array<{ label: string; value: React.ReactNode; side?: React.ReactNode; tone?: string }> = [
    { label: "Position Status", value: `${String(position.executionMode || "paper").toUpperCase()} · ${position.status.toUpperCase()}` },
    { label: "Token Ref", value: shortAddress(position.tokenAddress) },
    { label: "Token CA", value: jupiterUrl ? <a className="token-ca-link" href={jupiterUrl} target="_blank" rel="noreferrer" title={position.tokenAddress || undefined}>{shortAddress(position.tokenAddress, 9, 8)}</a> : "—" },
    { label: "Deployed Amount", value: sol(position.deployAmountSol, true), side: usd(position.deployAmountSol, solPrice) },
    { label: "Current Value", value: sol(currentValue, true), side: usd(currentValue, solPrice) },
    { label: "Unrealized PnL", value: sol(position.pnlSol, true), side: pct(position.pnlPct, true), tone: position.pnlSol > 0 ? "positive" : position.pnlSol < 0 ? "negative" : undefined },
    { label: "Highest PnL", value: <span className={pnlClass(position.highestPnlPct)}>{pct(position.highestPnlPct, true)}</span> },
    { label: "Entry Score", value: `${position.entryScore || 0}/100` },
    { label: "Entry Status", value: text(position.entryStatus, "PAPER_OPEN") },
    { label: "Stop Logic", value: stopLogic || "SL / rule based" },
    { label: "Last Check", value: `${clock(position.lastCheckedAt)} WIB` },
    { label: "Notes", value: text(position.entryLabel || position.strategyId || position.entryReason, "rule_based_v0_1") },
  ];

  return (
    <div className="position-inspector-body">
      <div className="position-detail-list">
        {detailRows.map((row) => <div key={row.label}><span>{row.label}</span><b className={row.tone ? `text-${row.tone}` : ""} title={typeof row.value === "string" ? row.value : undefined}>{row.value}</b>{row.side ? <small className={row.tone ? `text-${row.tone}` : ""}>{row.side}</small> : null}</div>)}
        <button className="position-note-edit" aria-label="Edit position note"><Pencil /></button>
      </div>
      <div className="position-health-band">
        <div className="health-track"><i className="sl-point" /><i className="current-point" style={{ left: `${pnlPoint}%` }} /><i className="tp-point" /></div>
        <div><span>STOP</span><b>POSITION HEALTH</b><span>TAKE PROFIT</span></div>
        <small>{position.riskScore == null ? "Risk telemetry pending" : `${Math.round(position.riskScore)}% active`} · {statusLabel(position)}</small>
      </div>
    </div>
  );
}

function statusLabel(position: PaperPosition) {
  if (position.severeRisk) return "danger watch";
  if (position.pnlSol > 0) return "profit zone";
  if (position.pnlSol < 0) return "drawdown zone";
  return "entry zone";
}
