import { useEffect, useState } from "react";
import {
  Activity,
  Ban,
  BrainCircuit,
  History,
  LayoutDashboard,
  Menu,
  Radio,
  Settings,
  X,
} from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { duration, text } from "../lib/format";
import { Badge } from "./ui";
import profilePic from "../assets/profile.jpg";

export type PageId = "overview" | "positions" | "signals" | "history" | "blacklist" | "learning" | "doctor" | "settings";

const NAV: Array<{ id: PageId; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "positions", label: "Open Trades", icon: Activity },
  { id: "signals", label: "Signals", icon: Radio },
  { id: "blacklist", label: "Blacklist", icon: Ban },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "learning", label: "AI Learning", icon: BrainCircuit },
];

export function Shell({ page, onNavigate, children }: { page: PageId; onNavigate: (page: PageId) => void; children: React.ReactNode }) {
  const { status, connected, loading, error, refresh, refreshedAt, solPrice } = useDashboardData();
  const demoMode = String(import.meta.env.VITE_DEMO_MODE || "").toLowerCase() === "true";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const runnerOnline = status
    ? (status.runnerRunning ?? status.running ?? status.status?.toUpperCase() !== "STOPPED")
    : false;
  const entriesEnabled = status
    ? (status.entriesEnabled ?? status.status?.toUpperCase() === "RUNNING")
    : false;
  const runtimeMode = text(status?.mode, "DRY RUN").replace(/[_-]+/g, " ").toUpperCase();
  const connectionLabel = demoMode
    ? (loading ? "Demo Loading" : "Demo Ready")
    : (loading ? "RPC Checking" : connected ? "RPC Healthy" : "RPC Offline");

  const panicStop = async () => {
    const openCount = status?.counts?.open ?? 0;
    const confirmMsg = openCount > 0
      ? `Panic Close? This will close all ${openCount} open positions and pause the agent runner.`
      : "Pause the Lumyn agent now?";
    if (!window.confirm(confirmMsg)) return;
    setActionBusy(true);
    try {
      await agentApi.panic();
      await refresh();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Panic Close failed. Check open positions immediately.");
    } finally {
      setActionBusy(false);
    }
  };

  const navigate = (id: PageId) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const monthStamp = now.toLocaleDateString("en-CA", { year: "numeric", month: "2-digit", timeZone: "UTC" }).replace("-", "-");

  return (
    <div className="app-shell">
      <button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu /></button>
      <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}>
        <button className="mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X /></button>
        <button className="brand" onClick={() => navigate("overview")}>
          <span className="brand-mark">
            <img src={profilePic} alt="Lumyn Profile" className="brand-avatar-img" />
          </span>
          <span><b>Lumyn</b><small>DASHBOARD</small></span>
        </button>

        <nav>
          {NAV.map(({ id, label, icon: Icon }) => (
            <button key={id} className={page === id ? "active" : ""} onClick={() => navigate(id)} title={label}>
              <Icon size={20} strokeWidth={1.8} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="agent-card">
          <div className={`agent-online ${runnerOnline ? "is-online" : ""}`}><i />{demoMode ? "SYNTHETIC DEMO" : runnerOnline ? "AGENT ONLINE" : "AGENT OFFLINE"}</div>
          <div className="agent-property"><span>Entry Method</span><b>{text(status?.strategy?.kind || status?.strategy?.id, "Waiting for API")}</b></div>
          <div className="agent-card-row">
            <div className="agent-property"><span>Mode</span><Badge tone="violet">{text(status?.mode, "DRY RUN").replace(/[_-]+/g, " ").toUpperCase()}</Badge></div>
            <div className="agent-property"><span>Uptime</span><b>{duration((status?.uptimeSec || 0) / 60)}</b></div>
          </div>
          <div className="agent-property"><span>Agent ID</span><b className="mono">{status?.pid ? `PID-${status.pid}` : "NOT-REPORTED"}</b></div>
          <div className="sol-price-card">
            <span className="solana-mark" aria-hidden="true">S</span>
            <span><small>SOL PRICE</small><b>{solPrice?.priceUsd ? `$${solPrice.priceUsd.toFixed(2)}` : "—"}</b><em>REAL TIME</em></span>
          </div>
        </div>
      </aside>
      {mobileOpen ? <button className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-label="Close menu" /> : null}

      <main className={`main page-${page}`}>
        <div className="global-status" aria-label="Runtime status">
          <span className={`status-chip ${connected ? "success" : "danger"}`}><i className={`chip-dot ${connected && !loading ? "is-live" : ""}`} />{connectionLabel}</span>
          <span className="status-chip info">{demoMode ? "Synthetic Demo Data" : "Solana Mainnet"}</span>
            <span className={`status-chip ${!runnerOnline ? "danger" : entriesEnabled ? "violet" : "warning"}`}><i className={`chip-dot ${runnerOnline && entriesEnabled ? "is-live" : ""}`} />{!runnerOnline ? "Bot Offline" : entriesEnabled ? "Entries Active" : "Entries Paused"}</span>
          <span className={`status-chip ${runtimeMode === "LIVE" ? "danger" : runtimeMode === "CONFIRM" ? "info" : "warning"}`}>{runtimeMode}</span>
            <button className="panic-button" onClick={() => void panicStop()} disabled={actionBusy || !connected || (!runnerOnline && !(status?.counts?.open && status.counts.open > 0))}>{actionBusy ? "Stopping…" : "Panic Close"}</button>
        </div>
        {error ? (
          <div className="connection-banner"><span>{error}</span><button onClick={() => void refresh()}>Retry</button></div>
        ) : null}
        <div className="page-content" key={page}>{children}</div>
      </main>

      <footer className="footer">
        <span className={connected ? "ok" : ""}><i />{connected ? "All systems operational" : "Waiting for Lumyn API"}</span>
        <span>{demoMode ? "Local synthetic browser demo" : "Autonomous Lumyn Agent"}</span>
        <span><em>v1.0.0</em><a href="#/doctor">Docs</a><a href="#/settings">Support</a><b>{monthStamp} UTC</b><b>{now.toLocaleDateString("en-GB", { timeZone: "Asia/Jakarta" })}</b><i className="footer-live" title={`API updated ${refreshedAt?.toLocaleTimeString("en-GB") || "—"}`} /></span>
      </footer>
    </div>
  );
}
