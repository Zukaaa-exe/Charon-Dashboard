import { lazy, Suspense, useEffect, useState } from "react";
import { Shell, type PageId } from "./components/Shell";
import { DashboardDataProvider } from "./lib/data";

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
  const [page, setPage] = useState<PageId>(readPage);

  useEffect(() => {
    const onHashChange = () => setPage(readPage());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = (next: PageId) => {
    window.location.hash = `/${next}`;
    setPage(next);
  };

  const Page = pages[page];
  return (
    <DashboardDataProvider page={page}>
      <Shell page={page} onNavigate={navigate}>
        <Suspense fallback={<div className="page-loading">Loading Charon module…</div>}><Page /></Suspense>
      </Shell>
    </DashboardDataProvider>
  );
}
