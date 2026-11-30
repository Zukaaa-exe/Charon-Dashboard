import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Shell, type PageId } from "./components/Shell";
import { DashboardDataProvider } from "./lib/data";
import { LockScreen, isAuthValid, checkServerAuth, clearStoredAuthKey } from "./components/LockScreen";
import { OmniQuantumCanvas } from "./components/OmniQuantumCanvas";
import { DashboardErrorBoundary } from "./components/DashboardErrorBoundary";
import { DashboardLoadNotice } from "./components/DashboardLoadNotice";
import "./components/DashboardRecovery.css";

const pages = {
  overview: lazy(() => import("./pages/Overview").then((module) => ({ default: module.OverviewPage }))),
  positions: lazy(() => import("./pages/Positions").then((module) => ({ default: module.PositionsPage }))),
  signals: lazy(() => import("./pages/Signals").then((module) => ({ default: module.SignalsPage }))),
  history: lazy(() => import("./pages/History").then((module) => ({ default: module.HistoryPage }))),
  blacklist: lazy(() => import("./pages/Blacklist").then((module) => ({ default: module.BlacklistPage }))),
  learning: lazy(() => import("./pages/Learning").then((module) => ({ default: module.LearningPage }))),
  doctor: lazy(() => import("./pages/Doctor").then((module) => ({ default: module.DoctorPage }))),
  settings: lazy(() => import("./pages/Settings").then((module) => ({ default: module.SettingsPage }))),
};

function readPage(): PageId {
  const value = window.location.hash.replace(/^#\/?/, "") as PageId;
  return value in pages ? value : "overview";
}

export default function App() {
  const [authState, setAuthState] = useState<"checking" | "locked" | "unlocked">(() => (
    isAuthValid() ? "unlocked" : "checking"
  ));
  const lockingRef = useRef(false);
  const [page, setPage] = useState<PageId>(readPage);

  useEffect(() => {
    clearStoredAuthKey();
    let cancelled = false;
    if (authState === "checking") {
      checkServerAuth().then((valid) => {
        if (!cancelled) setAuthState(valid ? "unlocked" : "locked");
      });
    }
    const onHashChange = () => setPage(readPage());
    const onAuthInvalid = () => { setAuthState("locked"); };
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("charon:auth-invalid", onAuthInvalid);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("charon:auth-invalid", onAuthInvalid);
    };
  }, []);

  const navigate = (next: PageId) => {
    window.location.hash = `/${next}`;
    setPage(next);
  };

  const handleLock = async () => {
    if (lockingRef.current) return;
    lockingRef.current = true;
    clearStoredAuthKey();
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch {
      // Offline / demo mode fallback: local token already cleared
    } finally {
      setAuthState("locked");
      lockingRef.current = false;
    }
  };

  const Page = pages[page];

  return (
    <>
      {authState === "checking" ? (
        <div className="page-loading">Verifying session…</div>
      ) : authState === "locked" ? (
        <LockScreen skipInitialCheck={true} onUnlock={() => setAuthState("unlocked")} />
      ) : (
        <DashboardErrorBoundary resetKey={page}>
          <DashboardDataProvider page={page}>
            <Shell page={page} onNavigate={navigate} onLock={() => { void handleLock(); }}>
              <DashboardLoadNotice />
              <Suspense fallback={<div className="page-loading">Loading Charon module…</div>}>
                <Page />
              </Suspense>
            </Shell>
          </DashboardDataProvider>
        </DashboardErrorBoundary>
      )}
    </>
  );
}
