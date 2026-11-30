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
  clearDashboardEtagCache,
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
  type PaperPosition,
  type PaperPositionsResponse,
  type PaperProgress,
  type PaperStatus,
  type PaperSummary,
  type RuntimeLogsResponse,
  type SolPriceSnapshot,
} from "./dashboardClient";
import { isDashboardDemoMode } from "./mockDashboardApi";
import { startSignalStream } from "./signalStream";
import {
  captureTrackedOpenIds,
  isOpenPositionStatus,
  mergeHistoryPositions,
  reconcilePositionSync,
} from "./positionSync";
import { RouteRequestCoordinator } from "./requestCancellation";
import { assertPositionPayload } from "./positionPayload";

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
  historyLoading: boolean;
  historyError: string | null;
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

const CRITICAL_CACHE_KEY = "lumyn-dashboard-critical-v7";
const PREV_CRITICAL_CACHE_KEYS = ["lumyn-dashboard-critical-v6", "lumyn-dashboard-critical-v5", "lumyn-dashboard-critical-v4"];
const CRITICAL_CACHE_MAX_AGE_MS = 30 * 60 * 1000;
const SIGNALS_CACHE_MAX_AGE_MS = 2 * 60 * 1000;
const SIGNALS_CACHE_MAX_ROWS = 50;
const CACHE_POSITION_LIMIT = 2000;
const FAST_REFRESH_MS = 3_000;
const SLOW_REFRESH_MS = 8_000;
const CORE_REQUEST_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 25_000;
const SIGNAL_REQUEST_TIMEOUT_MS = 25_000;
const ROUTE_FRESH_COOLDOWN_MS = 4_000;
const HISTORY_PAGE_SIZE = 200;
const HISTORY_MAX_LOADED = 2_000;

function historyPageOffsets(total: number) {
  const cappedTotal = Math.max(0, Math.min(Math.floor(total || 0), HISTORY_MAX_LOADED));
  if (cappedTotal <= HISTORY_PAGE_SIZE) return [0];

  // Show oldest recorded dates immediately after recent trades. Remaining
  // middle pages continue loading in background.
  const oldestOffset = Math.max(0, cappedTotal - HISTORY_PAGE_SIZE);
  const offsets = [0, oldestOffset];
  for (let offset = HISTORY_PAGE_SIZE; offset < cappedTotal; offset += HISTORY_PAGE_SIZE) {
    if (!offsets.includes(offset)) offsets.push(offset);
  }
  return offsets;
}

type CriticalCache = {
  savedAt: number;
  status?: PaperStatus | null;
  positions?: PaperPositionsResponse | null;
  summary?: PaperSummary | null;
  signals?: CharonSignalsResponse | null;
  signalsSavedAt?: number;
};

function compactSignalsForCache(signals: CharonSignalsResponse): CharonSignalsResponse {
  return {
    ...signals,
    signals: Array.isArray(signals.signals) ? signals.signals.slice(0, SIGNALS_CACHE_MAX_ROWS) : [],
    ...(Array.isArray(signals.recentDecisions)
      ? { recentDecisions: signals.recentDecisions.slice(0, SIGNALS_CACHE_MAX_ROWS) }
      : {}),
  };
}

let memoryCriticalCache: CriticalCache | null | undefined;
let criticalCacheWriteTimer: number | null = null;
let lastWrittenPositionsSig: string | null = null;

function positionsCacheSignature(positions: PaperPositionsResponse): string {
  const list = positions.positions || [];
  const head = list
    .slice(0, 5)
    .map((p) => `${p.id}:${p.status}:${p.pnlSol ?? ""}:${p.closedAt ?? ""}:${p.lastCheckedAt ?? ""}`)
    .join(",");
  const tail = list.length > 5
    ? (() => {
        const last = list[list.length - 1];
        return `${last.id}:${last.status}:${last.pnlSol ?? ""}:${last.closedAt ?? ""}:${last.lastCheckedAt ?? ""}`;
      })()
    : "";
  return [
    positions.open,
    positions.closed,
    positions.total,
    list.length,
    positions.account?.updatedAt ?? "",
    positions.account?.currentBalanceSol ?? "",
    positions.account?.realizedPnlSol ?? "",
    head,
    tail,
  ].join("|");
}

function readCriticalCache(): CriticalCache | null {
  if (typeof window === "undefined") return null;
  if (memoryCriticalCache !== undefined) return memoryCriticalCache;
  try {
    for (const key of PREV_CRITICAL_CACHE_KEYS) {
      window.sessionStorage.removeItem(key);
    }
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
  const nextPosSig = patch.positions ? positionsCacheSignature(patch.positions) : null;
  if (nextPosSig != null && !patch.status && !patch.summary && nextPosSig === lastWrittenPositionsSig) {
    return;
  }
  const positions = patch.positions
    ? {
        ...patch.positions,
        positions: [
          ...patch.positions.positions.filter((position) => ["OPEN", "EXITING", "PENDING", "PENDING_CONFIRMATION"].includes(String(position.status || "").toUpperCase())),
          ...patch.positions.positions.filter((position) => !["OPEN", "EXITING", "PENDING", "PENDING_CONFIRMATION"].includes(String(position.status || "").toUpperCase())),
        ].slice(0, CACHE_POSITION_LIMIT),
      }
    : undefined;
  memoryCriticalCache = {
    ...(readCriticalCache() || { savedAt: Date.now() }),
    ...patch,
    ...(positions ? { positions } : {}),
    savedAt: Date.now(),
  };
  if (nextPosSig != null) lastWrittenPositionsSig = nextPosSig;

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

export function clearCriticalCache() {
  memoryCriticalCache = null;
  lastWrittenPositionsSig = null;
  clearDashboardEtagCache();
  if (typeof window === "undefined") return;
  if (criticalCacheWriteTimer != null) window.clearTimeout(criticalCacheWriteTimer);
  criticalCacheWriteTimer = null;
  try {
    window.sessionStorage.removeItem(CRITICAL_CACHE_KEY);
    for (const key of PREV_CRITICAL_CACHE_KEYS) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Cache cleanup must never block a completed paper reset.
  }
}

function initialDashboardState(): DashboardState {
  const cached = readCriticalCache();
  const nowMs = Date.now();
  const cachedSignals = cached?.signals
    && cached?.signalsSavedAt
    && nowMs >= cached.signalsSavedAt
    && nowMs - cached.signalsSavedAt <= SIGNALS_CACHE_MAX_AGE_MS
    ? cached.signals
    : null;
  return {
    status: cached?.status || null,
    positions: cached?.positions || null,
    summary: cached?.summary || null,
    progress: null,
    account: cached?.summary?.account || null,
    signals: cachedSignals,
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
    historyLoading: false,
    historyError: null,
    refreshedAt: cached?.savedAt ? new Date(cached.savedAt) : null,
    signalsLoading: !cachedSignals,
    signalsRefreshing: false,
    signalsError: null,
    signalsRefreshedAt: cachedSignals && cached?.signalsSavedAt ? new Date(cached.signalsSavedAt) : null,
  };
}

function usesTradingData(page: string) {
  return page === "overview" || page === "positions" || page === "history";
}

function hasPrimaryData(page: string, data: DashboardState) {
  if (page === "history") {
    return Boolean(data.positions && (
      data.positions.closed === 0
      || data.positions.positions.some((position) => ["CLOSED", "EXPIRED"].includes(String(position.status).toUpperCase()))
    ));
  }
  if (page === "overview" || page === "positions") {
    return Boolean(data.positions && (
      data.positions.open === 0
      || data.positions.positions.some((position) => ["OPEN", "EXITING"].includes(String(position.status).toUpperCase()))
    ));
  }
  if (page === "signals") return Boolean(data.signals);
  if (page === "blacklist") return Boolean(data.blacklist);
  if (page === "settings") return Boolean(data.settings);
  if (page === "learning") return Boolean(data.status);
  if (page === "doctor") return Boolean(data.doctor);
  return Boolean(data.status);
}

export function DashboardDataProvider({ children, page = "overview" }: PropsWithChildren<{ page?: string }>) {
  const [data, setData] = useState<DashboardState>(initialDashboardState);
  const dataRef = useRef(data);
  dataRef.current = data;
  const dataEpoch = useRef(0);
  const activePage = useRef(page);
  activePage.current = page;
  const routeCoordinator = useRef(new RouteRequestCoordinator(page));
  const coreRequestSequence = useRef(0);
  const secondaryRequestSequence = useRef(0);
  const historyRequestSequence = useRef(0);
  const coreInFlight = useRef<{ key: string; epoch: number; promise: Promise<void> } | null>(null);
  const coreMetadataInFlight = useRef(new Map<string, Promise<void>>());
  const secondaryInFlight = useRef<{ key: string; epoch: number; includesSignals: boolean; promise: Promise<void> } | null>(null);
  const historyInFlight = useRef<{ key: string; epoch: number; promise: Promise<void> } | null>(null);
  const historyFullyLoaded = useRef(false);
  const lastHydratedClosedCount = useRef<number | null>(null);
  const lastCoreSuccessAt = useRef<Record<string, number>>({});
  const lastSecondarySuccessAt = useRef<Record<string, number>>({});
  const signalStreamGeneration = useRef(0);
  const signalStreamDataRevision = useRef(0);
  const signalStreamHealthy = useRef(false);
  const signalStreamConnecting = useRef(false);
  const forceSignalRestRefresh = useRef(false);
  const hasLiveSignalsSnapshot = useRef(false);
  const hadCoreFailure = useRef(false);
  const triggerRecoverySecondaryRef = useRef<() => void>(() => {});

  const clearPaperData = useCallback((account: PaperAccountSnapshot | null = null) => {
    hadCoreFailure.current = false;
    hasLiveSignalsSnapshot.current = false;
    dataEpoch.current += 1;
    coreInFlight.current = null;
    secondaryInFlight.current = null;
    historyInFlight.current = null;
    historyRequestSequence.current += 1;
    historyFullyLoaded.current = false;
    lastHydratedClosedCount.current = null;
    lastCoreSuccessAt.current = {};
    lastSecondarySuccessAt.current = {};
    clearCriticalCache();
    setData((prev) => ({
      ...prev,
      positions: null,
      summary: null,
      progress: null,
      account,
      signals: null,
      equity: [],
      error: null,
      historyLoading: false,
      historyError: null,
      signalsLoading: true,
      signalsRefreshing: false,
      signalsError: null,
      signalsRefreshedAt: null,
    }));
  }, []);

  const applySettings = useCallback((settings: DashboardSettingsPayload, account: PaperAccountSnapshot | null = null) => {
    // Invalidate any GET that started before the PATCH completed. Otherwise a
    // slow polling response can put the form and dashboard back on stale data.
    dataEpoch.current += 1;
    coreInFlight.current = null;
    secondaryInFlight.current = null;
    historyInFlight.current = null;
    historyRequestSequence.current += 1;
    lastCoreSuccessAt.current = {};
    lastSecondarySuccessAt.current = {};
    clearDashboardEtagCache();
    if (account) {
      lastHydratedClosedCount.current = null;
      historyFullyLoaded.current = false;
      clearCriticalCache();
    }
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
    hadCoreFailure.current = false;
    dataEpoch.current += 1;
    coreInFlight.current = null;
    secondaryInFlight.current = null;
    historyInFlight.current = null;
    historyRequestSequence.current += 1;
    lastCoreSuccessAt.current = {};
    clearDashboardEtagCache();
    updateCriticalCache({ status });
    setData((prev) => ({
      ...prev,
      status,
      connected: Boolean(status.ok),
      error: null,
      refreshedAt: new Date(),
    }));
  }, []);

  const refreshCore = useCallback((options: { force?: boolean } = {}): Promise<void> => {
    const trading = usesTradingData(page);
    // Requests may overlap while users switch pages. Dedupe only requests for
    // the same page; a request from the previous page will be ignored below.
    const key = page;
    const coreFreshKey = trading ? "trading" : page;
    const epoch = dataEpoch.current;
    if (coreInFlight.current?.key === key && coreInFlight.current.epoch === epoch) return coreInFlight.current.promise;
    if (
      !options.force
      && hasPrimaryData(page, dataRef.current)
      && ((page !== "history" && page !== "overview") || historyFullyLoaded.current)
      && Date.now() - (lastCoreSuccessAt.current[coreFreshKey] || 0) < ROUTE_FRESH_COOLDOWN_MS
    ) {
      return Promise.resolve();
    }
    const requestSequence = ++coreRequestSequence.current;
    const isCurrent = () => dataEpoch.current === epoch
      && activePage.current === page
      && coreRequestSequence.current === requestSequence;

    const task = (async () => {
      const signal = (timeoutMs = REQUEST_TIMEOUT_MS) => routeCoordinator.current.getSignal(page, timeoutMs);
      const metadataRouteSignal = routeCoordinator.current.getSignal(page);
      const metadataSignal = signal(CORE_REQUEST_TIMEOUT_MS);
      const notifyCoreRecovered = () => {
        if (!hadCoreFailure.current) return;
        hadCoreFailure.current = false;
        delete lastSecondarySuccessAt.current[page];
        triggerRecoverySecondaryRef.current();
      };
      const metadataCurrent = () => dataEpoch.current === epoch
        && activePage.current === page && !metadataRouteSignal.aborted;
      const metadataRequest = (name: string, request: () => Promise<void>) => {
        const requestKey = `${page}:${epoch}:${name}`;
        const existing = coreMetadataInFlight.current.get(requestKey);
        if (existing) return existing;
        const pending = request().catch(() => {}).finally(() => {
          if (coreMetadataInFlight.current.get(requestKey) === pending) coreMetadataInFlight.current.delete(requestKey);
        });
        coreMetadataInFlight.current.set(requestKey, pending);
        return pending;
      };
      const startStatusRequest = () => metadataRequest("status", async () => {
        try {
          const status = await agentApi.status(metadataSignal);
          if (!metadataCurrent()) return;
          if (!trading) lastCoreSuccessAt.current[coreFreshKey] = Date.now();
          updateCriticalCache({ status });
          setData((prev) => ({
            ...prev, status, connected: Boolean(status.ok),
            error: trading ? prev.error : null,
            refreshedAt: trading ? prev.refreshedAt : new Date(),
            loading: trading || ["signals", "blacklist", "settings", "learning", "doctor"].includes(page) ? prev.loading : false,
          }));
          if (status.ok) notifyCoreRecovered();
        } catch {
          if (!metadataCurrent()) return;
          hadCoreFailure.current = true;
          setData((prev) => ({ ...prev, connected: false,
            error: prev.positions ? prev.error : "Backend API tidak tersambung. Koneksi dicoba lagi otomatis.",
            loading: trading ? prev.loading : false,
          }));
        }
      });
      const shouldHydrateHistory = trading && (page === "overview" || page === "history");

      const applyPrimaryFailure = (requestError: unknown) => {
        if (!isCurrent()) return;
        if (requestError instanceof DOMException && requestError.name === "AbortError") return;
        hadCoreFailure.current = true;
        const message = requestError instanceof Error ? requestError.message : "Position data unavailable.";
        setData((prev) => ({
          ...prev,
          loading: false,
          error: message,
        }));
      };

      const startHistoryHydration = (forceHistory = false) => {
        if (!shouldHydrateHistory) return;
        if (historyInFlight.current?.key === key && historyInFlight.current.epoch === epoch) return;
        const recentOnly = historyFullyLoaded.current && !forceHistory;
        const knownClosed = dataRef.current.positions?.closed;
        if (
          recentOnly
          && !dataRef.current.historyError
          && lastHydratedClosedCount.current != null
          && knownClosed === lastHydratedClosedCount.current
        ) {
          return;
        }
        const historySequence = ++historyRequestSequence.current;
        const isHistoryCurrent = () => dataEpoch.current === epoch
          && activePage.current === page
          && historyRequestSequence.current === historySequence;
        setData((prev) => ({
          ...prev,
          historyLoading: !recentOnly,
          historyError: null,
        }));

        const historyTask = (async () => {
          let offsets = [0];
          try {
            for (let index = 0; isHistoryCurrent() && index < offsets.length; index += 1) {
              const pagePayload = await agentApi.closedPositionsPage(
                HISTORY_PAGE_SIZE,
                offsets[index],
                signal(),
              );
              if (!isHistoryCurrent()) return;
              assertPositionPayload(pagePayload, { closedOnly: true });
              if (offsets[index] === 0 && typeof pagePayload.closed === "number") {
                lastHydratedClosedCount.current = pagePayload.closed;
              }
              setData((prev) => {
                const nextPositions = mergeHistoryPositions(prev.positions, pagePayload);
                return {
                  ...prev,
                  positions: nextPositions,
                  historyLoading: !recentOnly && (index < offsets.length - 1),
                  historyError: null,
                };
              });
              if (recentOnly) break;
              if (index === 0) offsets = historyPageOffsets(pagePayload.closed);
              // Let React paint each priority batch before continuing.
              await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            }
            if (!isHistoryCurrent()) return;
            if (!recentOnly) historyFullyLoaded.current = true;
            setData((prev) => ({ ...prev, historyLoading: false, historyError: null }));
          } catch (requestError) {
            if (!isHistoryCurrent()) return;
            if (requestError instanceof DOMException && requestError.name === "AbortError") return;
            const message = requestError instanceof Error ? requestError.message : "Closed position history unavailable.";
            setData((prev) => ({
              ...prev,
              historyLoading: false,
              historyError: message,
              loading: page === "history" && !prev.positions ? false : prev.loading,
              error: page === "history" && !prev.positions ? message : prev.error,
            }));
          }
        })();
        historyInFlight.current = { key, epoch, promise: historyTask };
        void historyTask.finally(() => {
          if (historyInFlight.current?.promise === historyTask) historyInFlight.current = null;
        });
      };

      const trackedIds = trading
        ? captureTrackedOpenIds(dataRef.current.positions?.positions)
        : [];

      if (page === "history") startHistoryHydration();
      const syncRequest = trading
        ? agentApi.positionSync(trackedIds, signal(CORE_REQUEST_TIMEOUT_MS))
        : null;
      const statusTask = startStatusRequest();
      if (trading) metadataRequest("summary", async () => {
        const summary = await agentApi.summary(metadataSignal);
        if (!metadataCurrent()) return;
        updateCriticalCache({ summary });
        setData((prev) => ({ ...prev, summary, account: prev.positions ? prev.account : summary.account || prev.account }));
      });
      if (page !== "history") startHistoryHydration();

      const jobs: Promise<unknown>[] = trading ? [] : [statusTask];

      if (syncRequest) {
        jobs.push(
          syncRequest.then((syncPayload) => {
            if (!isCurrent()) return;
            assertPositionPayload(syncPayload, { sync: true });
            lastCoreSuccessAt.current[coreFreshKey] = Date.now();
            setData((prev) => {
              const nextPositions = reconcilePositionSync({
                previous: prev.positions,
                sync: syncPayload,
                trackedIds,
              });
              return {
                ...prev,
                positions: nextPositions,
                account: syncPayload.account || prev.account,
                loading: false,
                error: null,
                refreshedAt: new Date(),
              };
            });
            notifyCoreRecovered();
            if (
              shouldHydrateHistory
              && historyFullyLoaded.current
              && typeof syncPayload.closed === "number"
              && syncPayload.closed !== lastHydratedClosedCount.current
            ) {
              startHistoryHydration(true);
            }
          }).catch(applyPrimaryFailure),
        );
      }

      await Promise.allSettled(jobs);
    })();

    coreInFlight.current = { key, epoch, promise: task };
    void task.finally(() => {
      if (coreInFlight.current?.promise === task) coreInFlight.current = null;
    });
    return task;
  }, [page]);

  const refreshSecondary = useCallback((options: { force?: boolean } = {}): Promise<void> => {
    const key = page;
    const epoch = dataEpoch.current;
    const signalRestForced = page === "signals" && forceSignalRestRefresh.current;
    const shouldFetchSignalRest = page === "signals" && (!signalStreamHealthy.current || signalRestForced) && (!signalStreamConnecting.current || signalRestForced);
    if (
      secondaryInFlight.current?.key === key
      && secondaryInFlight.current.epoch === epoch
      && (!shouldFetchSignalRest || secondaryInFlight.current.includesSignals)
    ) {
      if (signalRestForced) forceSignalRestRefresh.current = false;
      return secondaryInFlight.current.promise;
    }
    if (
      !options.force
      && page !== "signals"
      && Date.now() - (lastSecondarySuccessAt.current[page] || 0) < ROUTE_FRESH_COOLDOWN_MS
    ) {
      return Promise.resolve();
    }
    if (signalRestForced) forceSignalRestRefresh.current = false;
    const requestSequence = ++secondaryRequestSequence.current;
    const isCurrent = () => dataEpoch.current === epoch
      && activePage.current === page
      && secondaryRequestSequence.current === requestSequence;

    if (page === "signals" && shouldFetchSignalRest) {
      setData((prev) => ({
        ...prev,
        signalsLoading: !prev.signals,
        signalsRefreshing: Boolean(prev.signals),
        signalsError: null,
      }));
    }

    const task = (async () => {
      const signal = (timeoutMs = REQUEST_TIMEOUT_MS) => routeCoordinator.current.getSignal(page, timeoutMs);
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
      } else if (page === "signals" && shouldFetchSignalRest) {
        const streamRevisionAtRequest = signalStreamDataRevision.current;
        requests.push(agentApi.signals(signal(SIGNAL_REQUEST_TIMEOUT_MS)).then((signals) => {
          if (!isCurrent()) return;
          // A stream snapshot received while REST was in flight is newer.
          if (signalStreamDataRevision.current !== streamRevisionAtRequest) return;
          hasLiveSignalsSnapshot.current = true;
          updateCriticalCache({ signals: compactSignalsForCache(signals), signalsSavedAt: Date.now() });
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
            if (requestError instanceof DOMException && requestError.name === "AbortError") return;
            if (signalStreamDataRevision.current !== streamRevisionAtRequest) return;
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
        }));
      } else if (page === "blacklist") {
        requests.push(agentApi.blacklist(signal()).then((blacklist) => { if (isCurrent()) setData((prev) => ({ ...prev, blacklist, loading: false })); }));
      } else if (page === "learning") {
        setData((prev) => (prev.loading ? { ...prev, loading: false } : prev));
      }
      // Always keep doctorReport updated to track system alerts and notifications across all pages
      requests.push(
        agentApi.doctorReport(signal()).then((doctor) => {
          if (isCurrent()) {
            setData((prev) => ({
              ...prev,
              doctor,
              loading: page === "doctor" ? false : prev.loading,
            }));
          }
        })
      );

      // Secondary data (such as SOL price, terminal, and decision feed) must
      // not make the dashboard claim the trading API is unavailable.
      const results = await Promise.allSettled(requests);
      if (isCurrent() && results.some((result) => result.status === "fulfilled")) {
        lastSecondarySuccessAt.current[page] = Date.now();
      }
    })();

    secondaryInFlight.current = { key, epoch, includesSignals: shouldFetchSignalRest, promise: task };
    void task.finally(() => {
      if (secondaryInFlight.current?.promise === task) secondaryInFlight.current = null;
    });
    return task;
  }, [page]);

  triggerRecoverySecondaryRef.current = () => {
    void refreshSecondary({ force: true });
  };

  const refresh = useCallback(async () => {
    if (page === "signals") forceSignalRestRefresh.current = true;
    lastCoreSuccessAt.current = {};
    lastSecondarySuccessAt.current = {};
    lastHydratedClosedCount.current = null;
    await Promise.allSettled([refreshCore({ force: true }), refreshSecondary({ force: true })]);
  }, [page, refreshCore, refreshSecondary]);

  const configuredRefreshSec = Number(((data.settings?.settings || data.settings || {}) as Record<string, unknown>).dashboardRefreshSec);
  const coreRefreshMs = Number.isFinite(configuredRefreshSec)
    ? Math.max(1_000, Math.min(300_000, configuredRefreshSec * 1_000))
    : FAST_REFRESH_MS;
  const secondaryRefreshMs = Math.max(SLOW_REFRESH_MS, coreRefreshMs * 3);

  useEffect(() => {
    if (page !== "signals" || isDashboardDemoMode()) {
      signalStreamHealthy.current = false;
      signalStreamConnecting.current = false;
      return undefined;
    }

    let disposed = false;
    let stopStream: (() => void) | null = null;
    let controller: AbortController | null = null;
    const generation = ++signalStreamGeneration.current;

    const stop = () => {
      stopStream?.();
      stopStream = null;
      controller?.abort();
      controller = null;
      signalStreamHealthy.current = false;
      signalStreamConnecting.current = false;
    };
    const connect = () => {
      if (disposed || (typeof document !== "undefined" && document.visibilityState !== "visible")) return;
      stop();
      controller = new AbortController();
      const streamController = controller;
      signalStreamConnecting.current = true;
      stopStream = startSignalStream({
        signal: streamController.signal,
        onSnapshot: (signals) => {
          if (disposed || streamController.signal.aborted || generation !== signalStreamGeneration.current || activePage.current !== "signals") return;
          signalStreamHealthy.current = true;
          signalStreamConnecting.current = false;
          signalStreamDataRevision.current += 1;
          hasLiveSignalsSnapshot.current = true;
          updateCriticalCache({ signals: compactSignalsForCache(signals), signalsSavedAt: Date.now() });
          setData((prev) => ({
            ...prev,
            signals,
            loading: false,
            signalsLoading: false,
            signalsRefreshing: false,
            signalsError: null,
            signalsRefreshedAt: new Date(),
          }));
        },
        onError: () => {
          if (disposed || streamController.signal.aborted || generation !== signalStreamGeneration.current) return;
          // Keep last snapshot visible while stream reconnects; REST fallback
          // continues on its normal secondary refresh cadence.
          signalStreamHealthy.current = false;
          signalStreamConnecting.current = false;
          if (!dataRef.current.signals || !hasLiveSignalsSnapshot.current) {
            void refreshSecondary();
          }
        },
      });
    };
    const onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") connect();
      else stop();
    };
    const onAuthInvalid = () => stop();

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("charon:auth-invalid", onAuthInvalid);
    }
    connect();
    return () => {
      disposed = true;
      ++signalStreamGeneration.current;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("charon:auth-invalid", onAuthInvalid);
      }
      stop();
    };
  }, [page, refreshSecondary]);

  useEffect(() => {
    routeCoordinator.current.switchRoute(page);
    setData((prev) => ({
      ...prev,
      loading: !hasPrimaryData(page, prev),
      historyLoading: page === "overview" || page === "history" ? !historyFullyLoaded.current : false,
      historyError: null,
      error: null,
      ...(page === "signals" ? {
        signalsLoading: !prev.signals,
        signalsRefreshing: false,
        signalsError: null,
      } : {}),
    }));
    void refreshCore();
    void refreshSecondary();
    return () => routeCoordinator.current.abortRoute(page, "route_change");
  }, [page, refreshCore, refreshSecondary]);

  useEffect(() => {
    const fastTimer = window.setInterval(() => void refreshCore({ force: true }), coreRefreshMs);
    const slowTimer = window.setInterval(() => void refreshSecondary({ force: true }), secondaryRefreshMs);
    return () => {
      window.clearInterval(fastTimer);
      window.clearInterval(slowTimer);
    };
  }, [refreshCore, refreshSecondary, coreRefreshMs, secondaryRefreshMs]);

  useEffect(() => () => {
    coreRequestSequence.current += 1;
    coreInFlight.current = null;
    coreMetadataInFlight.current.clear();
    secondaryRequestSequence.current += 1;
    secondaryInFlight.current = null;
    historyRequestSequence.current += 1;
    historyInFlight.current = null;
  }, [page]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      void refreshCore({ force: true });
      void refreshSecondary({ force: true });
    };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refreshCore, refreshSecondary]);

  useEffect(() => () => {
    routeCoordinator.current.dispose();
  }, []);

  useEffect(() => {
    if (data.positions) updateCriticalCache({ positions: data.positions });
  }, [data.positions]);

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
  LearningGoal,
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
