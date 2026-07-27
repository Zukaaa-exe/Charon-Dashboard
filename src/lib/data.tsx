import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  agentApi,
  configureDashboardApi,
  dashboardApiUrl,
  dashboardFetch,
  type BlacklistData,
  type CharonSignalsResponse,
  type DashboardSettingsPayload,
  type DecisionLog,
  type DoctorReport,
  type LearningLesson,
  type LearningRun,
  type PaperAccountSnapshot,
  type PaperPositionsResponse,
  type PaperProgress,
  type PaperStatus,
  type PaperSummary,
  type RuntimeLogsResponse,
  type SolPriceSnapshot,
} from "./dashboardClient";

// Keep browser requests on the dashboard origin unless an explicit API base is
// configured. Vite proxies /api to the local API process, which also works when
// the dashboard is opened from another machine through the VPS public IP.
configureDashboardApi(import.meta.env.VITE_API_BASE || window.location.origin);

export type DashboardData = {
  status: PaperStatus | null;
  positions: PaperPositionsResponse | null;
  summary: PaperSummary | null;
  progress: PaperProgress | null;
  account: PaperAccountSnapshot | null;
  signals: CharonSignalsResponse | null;
  decisions: DecisionLog | null;
  logs: RuntimeLogsResponse | null;
  blacklist: BlacklistData | null;
  settings: DashboardSettingsPayload | null;
  equity: Array<Record<string, unknown>>;
  solPrice: SolPriceSnapshot | null;
  lessons: LearningLesson[];
  learningHistory: LearningRun[];
  doctor: DoctorReport | null;
  connected: boolean;
  loading: boolean;
  error: string | null;
  refreshedAt: Date | null;
  signalsLoading: boolean;
  signalsRefreshing: boolean;
  signalsError: string | null;
  signalsRefreshedAt: Date | null;
  refresh: () => Promise<void>;
  clearPaperData: (account?: PaperAccountSnapshot | null) => void;
  applySettings: (settings: DashboardSettingsPayload, account?: PaperAccountSnapshot | null) => void;
  applyStatus: (status: PaperStatus) => void;
};

type DashboardState = Omit<DashboardData, "refresh" | "clearPaperData" | "applySettings" | "applyStatus">;

const DashboardContext = createContext<DashboardData | null>(null);

const CRITICAL_CACHE_KEY = "lumyn-dashboard-critical-v3";
const CRITICAL_CACHE_MAX_AGE_MS = 30 * 60 * 1000;
const CACHE_POSITION_LIMIT = 180;
const FAST_REFRESH_MS = 10_000;
const SLOW_REFRESH_MS = 30_000;
const REQUEST_TIMEOUT_MS = 8_000;
const SIGNAL_REQUEST_TIMEOUT_MS = 20_000;

type CriticalCache = {
  savedAt: number;
  status?: PaperStatus | null;
  positions?: PaperPositionsResponse | null;
  summary?: PaperSummary | null;
};

let memoryCriticalCache: CriticalCache | null | undefined;
let criticalCacheWriteTimer: number | null = null;

function readCriticalCache(): CriticalCache | null {
  if (typeof window === "undefined") return null;
  if (memoryCriticalCache !== undefined) return memoryCriticalCache;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(CRITICAL_CACHE_KEY) || "null") as CriticalCache | null;
    memoryCriticalCache = parsed?.savedAt && Date.now() - parsed.savedAt <= CRITICAL_CACHE_MAX_AGE_MS ? parsed : null;
    return memoryCriticalCache;
  } catch {
    memoryCriticalCache = null;
    return null;
  }
}

function updateCriticalCache(patch: Partial<CriticalCache>) {
  if (typeof window === "undefined") return;
  const positions = patch.positions
    ? { ...patch.positions, positions: patch.positions.positions.slice(0, CACHE_POSITION_LIMIT) }
    : undefined;
  memoryCriticalCache = {
    ...(readCriticalCache() || { savedAt: Date.now() }),
    ...patch,
    ...(positions ? { positions } : {}),
    savedAt: Date.now(),
  };

  if (criticalCacheWriteTimer != null) window.clearTimeout(criticalCacheWriteTimer);
  criticalCacheWriteTimer = window.setTimeout(() => {
    criticalCacheWriteTimer = null;
    try {
      window.sessionStorage.setItem(CRITICAL_CACHE_KEY, JSON.stringify(memoryCriticalCache));
    } catch {
      // Cache is an optional stale-while-revalidate fast path.
    }
  }, 250);
}

function clearCriticalCache() {
  memoryCriticalCache = null;
  if (typeof window === "undefined") return;
  if (criticalCacheWriteTimer != null) window.clearTimeout(criticalCacheWriteTimer);
  criticalCacheWriteTimer = null;
  try {
    window.sessionStorage.removeItem(CRITICAL_CACHE_KEY);
  } catch {
    // Cache cleanup must never block a completed paper reset.
  }
}

function initialDashboardState(): DashboardState {
  const cached = readCriticalCache();
  return {
    status: cached?.status || null,
    positions: cached?.positions || null,
    summary: cached?.summary || null,
    progress: null,
    account: cached?.summary?.account || null,
    signals: null,
    decisions: null,
    logs: null,
    blacklist: null,
    settings: null,
    equity: [],
    solPrice: null,
    lessons: [],
    learningHistory: [],
    doctor: null,
    connected: Boolean(cached?.status?.ok),
    loading: !cached?.positions,
    error: null,
    refreshedAt: cached?.savedAt ? new Date(cached.savedAt) : null,
    signalsLoading: true,
    signalsRefreshing: false,
    signalsError: null,
    signalsRefreshedAt: null,
  };
}

function usesTradingData(page: string) {
  return page === "overview" || page === "positions" || page === "history";
}

function hasPrimaryData(page: string, data: DashboardState) {
  if (usesTradingData(page)) return Boolean(data.positions);
  if (page === "signals") return Boolean(data.signals);
  if (page === "blacklist") return Boolean(data.blacklist);
  if (page === "settings") return Boolean(data.settings);
  if (page === "learning") return data.lessons.length > 0 || data.learningHistory.length > 0;
  if (page === "doctor") return Boolean(data.doctor);
  return Boolean(data.status);
}

export function DashboardDataProvider({ children, page = "overview" }: PropsWithChildren<{ page?: string }>) {
  const [data, setData] = useState<DashboardState>(initialDashboardState);
  const dataEpoch = useRef(0);
  const coreInFlight = useRef<{ key: string; epoch: number; promise: Promise<void> } | null>(null);
  const secondaryInFlight = useRef<{ key: string; epoch: number; promise: Promise<void> } | null>(null);

  const clearPaperData = useCallback((account: PaperAccountSnapshot | null = null) => {
    dataEpoch.current += 1;
    coreInFlight.current = null;
    secondaryInFlight.current = null;
    clearCriticalCache();
    setData((prev) => ({
      ...prev,
      positions: null,
      summary: null,
      progress: null,
      account,
      equity: [],
      error: null,
    }));
  }, []);

  const applySettings = useCallback((settings: DashboardSettingsPayload, account: PaperAccountSnapshot | null = null) => {
    // Invalidate any GET that started before the PATCH completed. Otherwise a
    // slow polling response can put the form and dashboard back on stale data.
    dataEpoch.current += 1;
    coreInFlight.current = null;
    secondaryInFlight.current = null;
    if (account) clearCriticalCache();
    setData((prev) => ({
      ...prev,
      settings,
      account: account || prev.account,
      positions: account && prev.positions ? { ...prev.positions, account } : prev.positions,
      summary: account && prev.summary ? {
        ...prev.summary,
        account,
        totalEquitySol: account.totalEquitySol,
        roiPct: account.roiPct,
      } : prev.summary,
      loading: false,
      error: null,
      refreshedAt: new Date(),
    }));
  }, []);

  const applyStatus = useCallback((status: PaperStatus) => {
    // A control response is newer than any polling request already in flight.
    dataEpoch.current += 1;
    coreInFlight.current = null;
    secondaryInFlight.current = null;
    updateCriticalCache({ status });
    setData((prev) => ({
      ...prev,
      status,
      connected: Boolean(status.ok),
      error: null,
      refreshedAt: new Date(),
    }));
  }, []);

  const refreshCore = useCallback((): Promise<void> => {
    const trading = usesTradingData(page);
    const key = trading ? "trading" : "status";
    const epoch = dataEpoch.current;
    if (coreInFlight.current?.key === key && coreInFlight.current.epoch === epoch) return coreInFlight.current.promise;
    const isCurrent = () => dataEpoch.current === epoch;

    const task = (async () => {
      const signal = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const statusRequest = agentApi.status(signal());
      const positionsRequest = trading ? agentApi.positions(signal()) : null;
      const summaryRequest = trading ? agentApi.summary(signal()) : null;

      const jobs: Promise<unknown>[] = [statusRequest.then((status) => {
        if (!isCurrent()) return;
        updateCriticalCache({ status });
        setData((prev) => ({
          ...prev,
          status,
          connected: Boolean(status.ok),
          // Pages whose primary payload comes from refreshSecondary must keep
          // loading until that payload—not merely /status—has settled.
          loading: trading || ["signals", "blacklist", "settings", "learning", "doctor"].includes(page) ? prev.loading : false,
          error: null,
          refreshedAt: new Date(),
        }));
      })];

      if (positionsRequest) jobs.push(positionsRequest.then((positions) => {
        if (!isCurrent()) return;
        updateCriticalCache({ positions });
        setData((prev) => ({ ...prev, positions, loading: false, error: null, refreshedAt: new Date() }));
      }));

      if (summaryRequest) jobs.push(summaryRequest.then((summary) => {
        if (!isCurrent()) return;
        updateCriticalCache({ summary });
        setData((prev) => ({ ...prev, summary, account: summary.account || prev.account, refreshedAt: new Date() }));
      }));

      const results = await Promise.allSettled(jobs);
      if (isCurrent() && results.some((result) => result.status === "rejected")) {
        setData((prev) => ({
          ...prev,
          loading: false,
          connected: prev.status ? prev.connected : false,
          error: prev.status && (!trading || prev.positions) ? null : "Backend API tidak tersambung. Data yang tampil adalah cache terakhir; tindakan seperti reset belum dapat dijalankan.",
        }));
      }
    })();

    coreInFlight.current = { key, epoch, promise: task };
    void task.finally(() => {
      if (coreInFlight.current?.promise === task) coreInFlight.current = null;
    });
    return task;
  }, [page]);

  const refreshSecondary = useCallback((): Promise<void> => {
    const key = page;
    const epoch = dataEpoch.current;
    if (secondaryInFlight.current?.key === key && secondaryInFlight.current.epoch === epoch) return secondaryInFlight.current.promise;
    const isCurrent = () => dataEpoch.current === epoch;

    if (page === "signals") {
      setData((prev) => ({
        ...prev,
        signalsLoading: !prev.signals,
        signalsRefreshing: Boolean(prev.signals),
        signalsError: null,
      }));
    }

    const task = (async () => {
      const signal = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const requests: Array<Promise<void>> = [
        agentApi.solPrice(signal()).then((solPrice) => {
          if (!isCurrent()) return;
          setData((prev) => ({ ...prev, solPrice }));
        }),
        agentApi.settings(signal()).then((settings) => {
          if (!isCurrent()) return;
          setData((prev) => ({ ...prev, settings, loading: page === "settings" ? false : prev.loading }));
        }),
      ];

      if (page === "overview") {
        requests.push(
          agentApi.progress(signal()).then((progress) => { if (isCurrent()) setData((prev) => ({ ...prev, progress })); }),
          agentApi.decisions(signal()).then((decisions) => { if (isCurrent()) setData((prev) => ({ ...prev, decisions })); }),
          agentApi.runtimeLogs(150, signal()).then((logs) => { if (isCurrent()) setData((prev) => ({ ...prev, logs })); }),
          agentApi.paperEquity(signal()).then((equity) => { if (isCurrent()) setData((prev) => ({ ...prev, equity: equity.points || prev.equity })); }),
        );
      } else if (page === "signals") {
        requests.push(agentApi.signals(AbortSignal.timeout(SIGNAL_REQUEST_TIMEOUT_MS)).then((signals) => {
          if (!isCurrent()) return;
          setData((prev) => ({
            ...prev,
            signals,
            loading: false,
            signalsLoading: false,
            signalsRefreshing: false,
            signalsError: null,
            signalsRefreshedAt: new Date(),
          }));
        }).catch((requestError) => {
          if (isCurrent()) {
            const timedOut = requestError instanceof DOMException && requestError.name === "TimeoutError";
            setData((prev) => ({
              ...prev,
              loading: false,
              signalsLoading: false,
              signalsRefreshing: false,
              signalsError: timedOut
                ? "Pengambilan data Signal melewati batas waktu. Data lama tetap dipertahankan."
                : "Data Signal belum dapat dimuat. Koneksi akan dicoba lagi otomatis.",
            }));
          }
          throw requestError;
        }));
      } else if (page === "blacklist") {
        requests.push(agentApi.blacklist(signal()).then((blacklist) => { if (isCurrent()) setData((prev) => ({ ...prev, blacklist, loading: false })); }));
      } else if (page === "learning") {
        requests.push(
          agentApi.learningLessons(signal()).then((lessons) => { if (isCurrent()) setData((prev) => ({ ...prev, lessons, loading: false })); }),
          agentApi.learningHistory(signal()).then((learningHistory) => { if (isCurrent()) setData((prev) => ({ ...prev, learningHistory, loading: false })); }),
        );
      } else if (page === "doctor") {
        requests.push(agentApi.doctorReport(signal()).then((doctor) => { if (isCurrent()) setData((prev) => ({ ...prev, doctor, loading: false })); }));
      }

      // Secondary data (such as SOL price, terminal, and decision feed) must
      // not make the dashboard claim the trading API is unavailable.
      await Promise.allSettled(requests);
    })();

    secondaryInFlight.current = { key, epoch, promise: task };
    void task.finally(() => {
      if (secondaryInFlight.current?.promise === task) secondaryInFlight.current = null;
    });
    return task;
  }, [page]);

  const refresh = useCallback(async () => {
    await Promise.allSettled([refreshCore(), refreshSecondary()]);
  }, [refreshCore, refreshSecondary]);

  const configuredRefreshSec = Number(((data.settings?.settings || data.settings || {}) as Record<string, unknown>).dashboardRefreshSec);
  const coreRefreshMs = Number.isFinite(configuredRefreshSec)
    ? Math.max(2_000, Math.min(300_000, configuredRefreshSec * 1_000))
    : FAST_REFRESH_MS;
  const secondaryRefreshMs = Math.max(SLOW_REFRESH_MS, coreRefreshMs * 3);

  useEffect(() => {
    setData((prev) => ({
      ...prev,
      loading: !hasPrimaryData(page, prev),
      error: null,
      ...(page === "signals" ? {
        signalsLoading: !prev.signals,
        signalsRefreshing: false,
        signalsError: null,
      } : {}),
    }));
    void refreshCore();
    void refreshSecondary();
    const fastTimer = window.setInterval(() => void refreshCore(), coreRefreshMs);
    const slowTimer = window.setInterval(() => void refreshSecondary(), secondaryRefreshMs);
    return () => {
      window.clearInterval(fastTimer);
      window.clearInterval(slowTimer);
    };
  }, [page, refreshCore, refreshSecondary, coreRefreshMs, secondaryRefreshMs]);

  const context = useMemo(
    () => ({ ...data, refresh, clearPaperData, applySettings, applyStatus }),
    [data, refresh, clearPaperData, applySettings, applyStatus],
  );
  return <DashboardContext.Provider value={context}>{children}</DashboardContext.Provider>;
}

export function useDashboardData() {
  const value = useContext(DashboardContext);
  if (!value) throw new Error("useDashboardData must be used inside DashboardDataProvider");
  return value;
}

export { agentApi, dashboardApiUrl, dashboardFetch };
export type {
  BlacklistData,
  CharonSignal,
  DashboardSettingsPayload,
  DecisionEntry,
  DoctorReport,
  LearningLesson,
  LearningPreview,
  LearningRun,
  LearningRuntimeStatus,
  LearningWindowSummary,
  PaperAccountSnapshot,
  PaperPosition,
  PaperStatus,
  PaperSummary,
} from "./dashboardClient";
