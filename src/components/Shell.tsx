import { useEffect, useMemo, useRef, useState } from "react";

type ShellDiagnosticAlert = { id: string; title: string; cause?: string; level?: string; isResolved?: boolean; isoTime?: string };
import {
  Activity,
  Ban,
  BrainCircuit,
  History,
  LayoutDashboard,
  Lock,
  Menu,
  Radio,
  Settings,
  Stethoscope,
  X,
} from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { entryGateReasonLabel, resolveEntryGateState } from "../lib/dashboardClient";
import { clock, duration, formatVpsDate, relativeDate, text } from "../lib/format";
import { Badge, HeaderStatusProvider } from "./ui";
import { ThemeToggle } from "./ThemeToggle";
import { FiatCurrencyToggle } from "./FiatCurrencyToggle";
import { HidePnlToggle } from "./HidePnlToggle";
import profilePic from "../assets/profile.jpg";
import solLogo from "../assets/sol.png";

export type PageId = "overview" | "positions" | "signals" | "history" | "blacklist" | "learning" | "doctor" | "settings";

const NAV: Array<{ id: PageId; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "positions", label: "Open Trades", icon: Activity },
  { id: "signals", label: "Signals", icon: Radio },
  { id: "history", label: "History", icon: History },
  { id: "blacklist", label: "Blacklist", icon: Ban },
  { id: "learning", label: "AI Learning", icon: BrainCircuit },
  { id: "doctor", label: "Diagnostics", icon: Stethoscope },
  { id: "settings", label: "Settings", icon: Settings },
];

const MOBILE_VIEWPORT_QUERY = "(max-width: 767px), (max-height: 500px) and (orientation: landscape)";
const PORTRAIT_TABLET_QUERY = "(min-width: 768px) and (max-width: 1080px) and (orientation: portrait)";
const COMPACT_TABLET_QUERY = "(min-width: 768px) and (max-width: 1024px) and (min-height: 501px)";

export function Shell({
  page,
  onNavigate,
  onLock,
  children,
}: {
  page: PageId;
  onNavigate: (page: PageId) => void;
  onLock?: () => void;
  children: React.ReactNode;
}) {
  const { status, connected, loading, refresh, refreshedAt, solPrice, doctor } = useDashboardData();
  const [dismissedToastId, setDismissedToastId] = useState<string | null>(null);

  const diagnosticAlerts = useMemo<ShellDiagnosticAlert[]>(() => {
    return ((doctor as unknown as { diagnosticAlerts?: Array<{ id: string; title: string; cause?: string; level?: string; isResolved?: boolean; isoTime?: string }> })?.diagnosticAlerts) || [];
  }, [doctor]);
  const activeAlerts = useMemo(() => diagnosticAlerts.filter((a: ShellDiagnosticAlert) => !a.isResolved), [diagnosticAlerts]);
  const activeAlertsCount = activeAlerts.length;
  const latestActiveAlert = activeAlerts[0] || null;
  const showToast = Boolean(latestActiveAlert && latestActiveAlert.id !== dismissedToastId && page !== "doctor");
  const demoMode = String(import.meta.env.VITE_DEMO_MODE || "").toLowerCase() === "true";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() => (
    typeof window !== "undefined" && window.matchMedia(MOBILE_VIEWPORT_QUERY).matches
  ));
  const [isPortraitTablet, setIsPortraitTablet] = useState(() => (
    typeof window !== "undefined" && window.matchMedia(PORTRAIT_TABLET_QUERY).matches
  ));
  const [portraitOpen, setPortraitOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const desktopTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [desktopCollapsed, setDesktopCollapsed] = useState(() => {
    try {
      const stored = localStorage.getItem("charon_desktop_sidebar_collapsed");
      if (stored !== null) return stored === "true";
      if (typeof window !== "undefined") {
        return window.matchMedia(COMPACT_TABLET_QUERY).matches;
      }
      return false;
    } catch {
      return false;
    }
  });
  const [actionBusy, setActionBusy] = useState(false);
  const [now, setNow] = useState(new Date());

  const overlayOpen = (isMobileViewport && mobileOpen) || (isPortraitTablet && portraitOpen);
  const sidebarExpanded = isPortraitTablet ? portraitOpen : !desktopCollapsed;

  const toggleDesktopSidebar = () => {
    if (isPortraitTablet) {
      setPortraitOpen((open) => !open);
      return;
    }
    setDesktopCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("charon_desktop_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  };

  const closeMobileSidebar = () => {
    if (isMobileViewport) menuTriggerRef.current?.focus({ preventScroll: true });
    if (isPortraitTablet) desktopTriggerRef.current?.focus({ preventScroll: true });
    setMobileOpen(false);
    setPortraitOpen(false);
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const onViewportChange = () => {
      setIsMobileViewport(media.matches);
      if (!media.matches) setMobileOpen(false);
    };
    onViewportChange();
    media.addEventListener("change", onViewportChange);
    return () => media.removeEventListener("change", onViewportChange);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(PORTRAIT_TABLET_QUERY);
    const onViewportChange = () => {
      setIsPortraitTablet(media.matches);
      setPortraitOpen(false);
    };
    media.addEventListener("change", onViewportChange);
    return () => media.removeEventListener("change", onViewportChange);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(COMPACT_TABLET_QUERY);
    const onViewportChange = () => {
      try {
        if (localStorage.getItem("charon_desktop_sidebar_collapsed") !== null) return;
      } catch {}
      setDesktopCollapsed(media.matches);
    };
    onViewportChange();
    media.addEventListener("change", onViewportChange);
    return () => media.removeEventListener("change", onViewportChange);
  }, []);

  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    let focusFrame = 0;

    if (isMobileViewport && !mobileOpen) {
      sidebar.setAttribute("aria-hidden", "true");
      sidebar.setAttribute("inert", "");
    } else {
      sidebar.removeAttribute("aria-hidden");
      sidebar.removeAttribute("inert");
    }

    if (isMobileViewport && mobileOpen) {
      focusFrame = window.requestAnimationFrame(() => {
        sidebar.querySelector<HTMLButtonElement>(".mobile-close")?.focus({ preventScroll: true });
      });
    } else if (isPortraitTablet && portraitOpen) {
      desktopTriggerRef.current?.focus({ preventScroll: true });
    }

    return () => window.cancelAnimationFrame(focusFrame);
  }, [isMobileViewport, mobileOpen, isPortraitTablet, portraitOpen]);

  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (sidebar && !sidebarExpanded) sidebar.scrollTop = 0;
  }, [sidebarExpanded]);

  useEffect(() => {
    if (!overlayOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [overlayOpen]);

  useEffect(() => {
    if (!overlayOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMobileSidebar();
        return;
      }
      if (event.key !== "Tab") return;
      const sidebar = sidebarRef.current;
      if (!sidebar) return;
      const focusable = Array.from(sidebar.querySelectorAll<HTMLElement>(
        "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])"
      )).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [overlayOpen, isMobileViewport, isPortraitTablet]);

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
  const entryStatusLabel = {
    offline: "Agent offline",
    paused: "Entries paused",
    blocked: "Entries blocked",
    monitor: "Monitor priority",
    active: "Entries active",
  }[entryGateState];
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
    closeMobileSidebar();
  };

  const openPositionsCount = status?.counts?.open || 0;
  const headerStatus = (
    <div className="global-status" aria-label="Runtime status">
      {activeAlertsCount > 0 ? (
        <button
          type="button"
          className="status-chip danger is-alert"
          onClick={() => navigate("doctor")}
          title={`${activeAlertsCount} error/alert sistem terdeteksi. Buka halaman Diagnostik.`}
        >
          <i className="chip-dot danger is-live" />
          <span>⚠️ {activeAlertsCount} Alert</span>
        </button>
      ) : null}
      <span className={`status-chip ${connected ? "success" : "danger"}`}><i className={`chip-dot ${connected && !loading ? "is-live" : ""}`} />{connectionLabel}</span>
      <div className={`ekg-oscilloscope-chip ${connected && runnerOnline ? "is-active" : "is-idle"}`} title="RPC & Engine Pulse Telemetry">
        <svg className="ekg-svg" viewBox="0 0 64 18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path className="ekg-grid" d="M0 9h64" stroke="rgba(32, 215, 255, 0.12)" strokeWidth="1" strokeDasharray="2 2" />
          <path className="ekg-pulse-line" d="M 0 9 L 14 9 L 18 9 L 21 2 L 25 16 L 28 5 L 32 12 L 35 9 L 64 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="ekg-pulse-dot" />
        <span className="ekg-label">{connected && runnerOnline ? "SYNC" : "IDLE"}</span>
      </div>
      <span className="status-chip info">{demoMode ? "Synthetic Demo Data" : "Solana Mainnet"}</span>
      <span
        className={`status-chip ${entryGateState === "offline" || entryGateState === "blocked" ? "danger" : entryGateState === "active" ? "success" : "warning"}`}
        title={entryGateReason || undefined}
        aria-label={entryGateReason ? `${entryStatusLabel}: ${entryGateReason}` : entryStatusLabel}
      >
        <i className={`chip-dot ${entryGateState === "active" ? "is-live" : ""}`} />
        {entryStatusLabel}
      </span>
      <span className={`status-chip ${runtimeMode === "LIVE" ? "danger" : runtimeMode === "CONFIRM" ? "info" : "warning"}`}>{runtimeMode}</span>
      <button className="panic-button" onClick={() => void panicStop()} disabled={actionBusy || !connected || (!runnerOnline && !(status?.counts?.open && status.counts.open > 0))}>{actionBusy ? "Stopping…" : "Panic Close"}</button>
      <FiatCurrencyToggle variant="pill" />
      <HidePnlToggle variant="pill" />
      <ThemeToggle variant="pill" />
      {onLock ? (
        <button type="button" className="lock-dash-btn" onClick={onLock} title="Lock Dashboard">
          <Lock size={12} />
          <span>Lock</span>
        </button>
      ) : null}
    </div>
  );

  return (
    <div className={`app-shell ${!isMobileViewport && !sidebarExpanded ? "sidebar-collapsed" : ""} ${isPortraitTablet ? "tablet-portrait" : ""}`}>
      {/* Mobile Top Header */}
      <header className="mobile-header">
        <button className="mobile-brand" onClick={() => navigate("overview")}>
          <span className="lumyn-avatar-frame">
            <img src={profilePic} alt="Lumyn Profile" className="mobile-avatar" />
          </span>
          <div className="mobile-brand-text">
            <b>Lumyn</b>
            <span className={`mobile-status-dot ${runnerOnline ? "online" : "offline"}`} />
          </div>
        </button>
        <div className="mobile-header-actions">
          <span className={`mobile-chip ${connected ? "connected" : "disconnected"}`}>
            <i className={`chip-dot ${connected && !loading ? "is-live" : ""}`} />
            {runtimeMode}
          </span>
          <button
            className="mobile-panic-btn"
            onClick={() => void panicStop()}
            disabled={actionBusy || !connected || (!runnerOnline && !(status?.counts?.open && status.counts.open > 0))}
            aria-label="Panic Close"
          >
            {actionBusy ? "…" : "Panic"}
          </button>
          <FiatCurrencyToggle variant="compact" />
          <HidePnlToggle variant="icon" />
          <ThemeToggle variant="icon" />
          <button ref={menuTriggerRef} className="mobile-menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen} aria-controls="mobile-sidebar">
            <Menu size={20} />
          </button>
        </div>
      </header>

      {/* Floating menu button for tablet/collapsed desktop */}
      <button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen} aria-controls="mobile-sidebar"><Menu /></button>

      <aside id="mobile-sidebar" ref={sidebarRef} className={`sidebar ${mobileOpen ? "mobile-open" : ""} ${isPortraitTablet && portraitOpen ? "tablet-open" : ""}`} aria-hidden={isMobileViewport && !mobileOpen ? "true" : undefined}>
        <button className="mobile-close" onClick={closeMobileSidebar} aria-label="Close menu"><X /></button>
        <div className="sidebar-top-bar">
          <button className="brand" onClick={() => navigate("overview")} title="Lumyn Dashboard">
            <span className="brand-mark">
              <img src={profilePic} alt="Lumyn Profile" className="brand-avatar-img" />
            </span>
            <span className="brand-text"><b>Lumyn</b><small>DASHBOARD</small></span>
          </button>
          <button
            ref={desktopTriggerRef}
            className="desktop-sidebar-toggle"
            onClick={toggleDesktopSidebar}
            aria-label={sidebarExpanded ? "Ciutkan sidebar" : "Perluas sidebar"}
            aria-expanded={sidebarExpanded}
            aria-controls="mobile-sidebar"
            title={sidebarExpanded ? "Ciutkan Menu (Garis 3)" : "Perluas Menu (Garis 3)"}
          >
            <Menu size={18} />
          </button>
        </div>

        <nav>
          {NAV.map(({ id, label, icon: Icon }) => (
            <button key={id} className={page === id ? "active" : ""} onClick={() => navigate(id)} title={label}>
              <Icon size={20} strokeWidth={1.8} />
              <span className="nav-label">{label}</span>
              {id === "positions" && openPositionsCount > 0 ? (
                <span className="nav-badge">{openPositionsCount}</span>
              ) : null}
              {id === "doctor" && activeAlertsCount > 0 ? (
                <span className="nav-badge danger" title={`${activeAlertsCount} alert aktif`}>{activeAlertsCount}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="agent-card">
          <div className={`agent-online ${runnerOnline ? "is-online" : ""}`}><i />{demoMode ? "SYNTHETIC DEMO" : runnerOnline ? "AGENT ONLINE" : "AGENT OFFLINE"}</div>
          <div className="agent-property"><span>Entry Method</span><b>{text(status?.strategy?.kind || status?.strategy?.id, "Waiting for API")}</b></div>
          <div className={`agent-property agent-entry-gate ${entryGateBlocked ? "is-blocked" : ""}`} title={entryGateReason || undefined}>
            <span>Entry Status</span>
            <b>{entryStatusLabel}</b>
            {entryGateReason ? <small>{entryGateReason}</small> : null}
          </div>
          <div className="agent-card-row">
            <div className="agent-property"><span>Mode</span><Badge tone="violet">{text(status?.mode, "DRY RUN").replace(/[_-]+/g, " ").toUpperCase()}</Badge></div>
            <div className="agent-property"><span>Uptime</span><b>{duration((status?.uptimeSec || 0) / 60)}</b></div>
          </div>
          <div className="agent-property"><span>Agent ID</span><b className="mono">{status?.pid ? `PID-${status.pid}` : "NOT-REPORTED"}</b></div>
          <div className="sol-price-card">
            <img src={solLogo} alt="Solana Logo" className="solana-mark" />
            <span><small>SOL PRICE</small><b>{solPrice?.priceUsd ? `${solPrice.priceUsd.toFixed(2)}` : "—"}</b><em>REAL TIME</em></span>
          </div>
        </div>
        <div className="sidebar-theme-row">
          <ThemeToggle variant="segmented" />
        </div>
      </aside>
      <button
        className={`sidebar-backdrop ${overlayOpen ? "is-visible" : ""}`}
        onClick={closeMobileSidebar}
        aria-label="Close menu"
        aria-hidden={!overlayOpen}
        tabIndex={overlayOpen ? 0 : -1}
      />

      <main className={`main page-${page}`} inert={isPortraitTablet && portraitOpen ? true : undefined}>
        <div className="page-content" key={page}>
          <HeaderStatusProvider status={headerStatus}>{children}</HeaderStatusProvider>
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        <button className={page === "overview" ? "active" : ""} onClick={() => navigate("overview")}>
          <LayoutDashboard size={20} />
          <span>Overview</span>
        </button>
        <button className={page === "positions" ? "active" : ""} onClick={() => navigate("positions")}>
          <div className="nav-icon-wrap">
            <Activity size={20} />
            {openPositionsCount > 0 ? <span className="mobile-nav-dot" /> : null}
          </div>
          <span>Trades</span>
        </button>
        <button className={page === "history" ? "active" : ""} onClick={() => navigate("history")}>
          <History size={20} />
          <span>History</span>
        </button>
        <button className={page === "signals" ? "active" : ""} onClick={() => navigate("signals")}>
          <Radio size={20} />
          <span>Signals</span>
        </button>
        <button className={page === "settings" ? "active" : ""} onClick={() => navigate("settings")}>
          <Settings size={20} />
          <span>Settings</span>
        </button>
      </nav>

      <footer className="footer">
        <span className={connected ? "ok" : ""}><i />{connected ? "All systems operational" : "Waiting for Lumyn API"}</span>
        <span>{demoMode ? "Local synthetic browser demo" : "Autonomous Lumyn Agent"}</span>
        <span><em>v1.0.0</em><a href="#/doctor">Docs</a><a href="#/settings">Support</a><b>{clock(now)} WIB</b><b>{formatVpsDate(now)}</b><i className="footer-live" title={`API updated ${refreshedAt ? `${clock(refreshedAt)} WIB` : "—"}`} /></span>
      </footer>

      {/* Global System Alert Toast */}
      {showToast && latestActiveAlert ? (
        <aside className="global-system-alert-toast" role="alert">
          <div className="toast-header">
            <span className="toast-badge">⚠️ SYSTEM ERROR / ALERT</span>
            <span className="toast-time">{relativeDate(latestActiveAlert.isoTime)}</span>
            <button
              className="toast-close"
              onClick={() => setDismissedToastId(latestActiveAlert.id)}
              aria-label="Tutup notifikasi"
            >
              ✕
            </button>
          </div>
          <div className="toast-title">{latestActiveAlert.title}</div>
          {latestActiveAlert.cause ? <div className="toast-cause">{latestActiveAlert.cause}</div> : null}
          <div className="toast-actions">
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                navigate("doctor");
                setDismissedToastId(latestActiveAlert.id);
              }}
            >
              Buka di Diagnostik ↗
            </button>
            <button
              type="button"
              className="toast-dismiss-btn"
              onClick={() => setDismissedToastId(latestActiveAlert.id)}
            >
              Tutup
            </button>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
