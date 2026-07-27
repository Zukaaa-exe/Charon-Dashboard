import { isDashboardDemoMode, mockDashboardAssetResponse, mockDashboardRequest } from "./mockDashboardApi";

/* Portable typed client shared by the standalone dashboard pages. */

export const DEFAULT_DASHBOARD_API_BASE = "http://127.0.0.1:3456";

let API_BASE = DEFAULT_DASHBOARD_API_BASE;

export function configureDashboardApi(base?: string | null) {
  API_BASE = String(base || DEFAULT_DASHBOARD_API_BASE).trim().replace(/\/$/, "");
  return API_BASE;
}

export function dashboardApiBase() {
  return API_BASE;
}

export function dashboardApiUrl(path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export function dashboardFetch(path: string, init?: RequestInit) {
  if (isDashboardDemoMode()) return mockDashboardAssetResponse(path, init);
  return fetch(dashboardApiUrl(path), init);
}

export type ApiEnvelope<T> = {
  ok: boolean;
  data: T;
  error?: string;
};

export async function dashboardRequest<T>(path: string, init?: RequestInit): Promise<T> {
  if (isDashboardDemoMode()) return mockDashboardRequest<T>(path, init);

  const headers = new Headers(init?.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");

  const res = await fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    ...init,
    headers,
  });

  const body = (await res.json().catch(() => null)) as ApiEnvelope<T> | T | null;

  if (!res.ok || (body && typeof body === "object" && "ok" in body && body.ok === false)) {
    const error = body && typeof body === "object" && "error" in body ? String(body.error) : `Charon API error: HTTP ${res.status}`;
    throw new Error(error);
  }

  if (body && typeof body === "object" && "ok" in body && "data" in body) {
    return body.data as T;
  }

  return body as T;
}

async function agentPost<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return dashboardRequest<T>(path, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: body == null ? undefined : JSON.stringify(body),
  });
}

async function agentPatch<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return dashboardRequest<T>(path, {
    method: "PATCH",
    signal,
    headers: { "content-type": "application/json" },
    body: body == null ? undefined : JSON.stringify(body),
  });
}

async function agentDelete<T>(path: string, signal?: AbortSignal): Promise<T> {
  return dashboardRequest<T>(path, { method: "DELETE", signal });
}

export type PaperPositionStatus = "OPEN" | "CLOSED" | "UNKNOWN" | string;
export type PaperPosition = {
  id: string;
  name: string;
  status: PaperPositionStatus;
  result: string;
  ca: string;
  tokenAddress: string;
  poolAddress: string;
  tokenLogoUrl?: string | null;
  logoUrl?: string | null;
  entryPrice?: number | null;
  currentPrice?: number | null;
  exitPrice?: number | null;
  openedAt: string | null;
  closedAt: string | null;
  exitTriggeredAt?: string | null;
  lastCheckedAt: string | null;
  holdMinutes: number | null;
  deployAmountSol: number;
  strategyName?: string | null;
  strategy?: string | null;
  entryMethod?: string | null;
  entryMcap?: number | null;
  currentMcap?: number | null;
  exitMcap?: number | null;
  highWaterMcap?: number | null;
  openHighWaterMcap?: number | null;
  openHighWaterAt?: string | null;
  postCloseObservedAthMcap?: number | null;
  postCloseObservedAthAt?: string | null;
  postCloseObservedLowMcap?: number | null;
  postCloseObservedLowAt?: string | null;
  postCloseObservationUntil?: string | null;
  postCloseObservationComplete?: boolean;
  athHappenedWhileOpen?: boolean;
  postClosePumpPct?: number;
  timeToOpenAthMs?: number;
  timeToPostCloseAthMs?: number;
  preEntry5mAtlMcap?: number | null;
  preEntry5mAtlAt?: string | null;
  entryVsPreEntry5mAtlPercent?: number | null;
  prev5mOpenMcap?: number | null;
  prev5mCloseMcap?: number | null;
  prev5mHighMcap?: number | null;
  prev5mLowMcap?: number | null;
  prev5mCloseAt?: string | null;
  entryVsPrev5mClosePercent?: number | null;
  entryVsPrev5mLowPercent?: number | null;
  entryVsPrev5mHighPercent?: number | null;
  entryTimingBucket?: string | null;
  maeTelemetry?: boolean;
  telemetryPnlSource?: string | null;
  openLowWaterMcap?: number | null;
  openLowWaterAt?: string | null;
  openLowWaterPnlPct?: number | null;
  maxAdverseExcursionPct?: number | null;
  pnlPct: number;
  pnlSol: number;
  highestPnlPct: number;
  entryScore: number;
  entryStatus: string;
  entryReason: string;
  gmgnSkills?: Record<string, unknown> | null;
  gmgnSkillsEvaluation?: Record<string, unknown> | null;
  entrySetup?: string;
  entryLabel?: string;
  realEligible?: boolean;
  realEligibleScore?: number;
  realBlockReason?: string;
  realEligibleTags?: string[];
  decisionTags?: string[];
  mcapSegment?: string;
  microcapContinuation?: boolean;
  antiPucukBlock?: boolean;
  runnerMode?: boolean;
  riskScore?: number;
  severeRisk?: boolean;
  riskBlockReason?: string;
  recommendedPositionSizeSol?: number | null;
  buySellVolumeRatio?: number | null;
  buySellCountRatio?: number | null;
  netBuyers5m?: number | null;
  holderGrowth5mPercent?: number | null;
  liquidityGrowth5mPercent?: number | null;
  capacityBlocked?: boolean;
  capacityBlockReason?: string;
  capacityGoodSignal?: boolean;
  openPositionsAtDecision?: number | null;
  maxOpenPositionsAtDecision?: number | null;
  wouldBuyIfCapacityAvailable?: boolean;
  missedDueToCapacity?: boolean;
  capacityDecisionScore?: number | null;
  capacityObservedHighMcap?: number | null;
  capacityObservedLowMcap?: number | null;
  capacityObservedLastMcap?: number | null;
  capacityObservedUntil?: string | null;
  decisionTagsJson?: string;
  strategyDiagnosticsJson?: string;
  exitReason: string;
  notes: Array<string | { at?: string; type?: string; message?: string; pair?: string }>;
  tpPct: number | null;
  slPct: number | null;
  trailingEnabled?: boolean;
  trailingPercent?: number | null;
  executionMode?: string;
  strategyId?: string | null;
  runtimeConfigHash?: string | null;
  entrySignature?: string | null;
  exitSignature?: string | null;
  lastSnapshot?: Record<string, unknown>;
  metrics: {
    volume: number;
    volume5m: number;
    volume30m: number;
    volumeChangePct: number;
    tvl: number;
    activeTvl: number;
    activePct: number;
    feeTvl?: number;
    feeWindow?: number;
    feeChangePct?: number;
    tokenFeesSol?: number;
    organic: number;
    quoteOrganic: number;
    holders: number;
    mcap: number;
    top10: number;
    bundle: number;
    bots: number;
    price1h: number;
    volatility: number;
    swapCount: number;
    uniqueTraders: number;
    tokenAgeHours: number;
    rugFlag: boolean;
  };
};

export type PaperStatus = {
  service: string;
  mode: "read-only" | string;
  ok: boolean;
  running?: boolean;
  runnerRunning?: boolean;
  entriesEnabled?: boolean;
  pid?: number | null;
  apiPid?: number | null;
  uptimeSec?: number;
  apiUptimeSec?: number;
  status?: string;
  message?: string;
  now: string;
  sourceFile: string;
  sourceExists: boolean;
  sourceUpdatedAt: string | null;
  sourceAgeSec: number | null;
  strategy: {
    id?: string;
    kind: string;
    maxOpenPositions?: number;
    positionSizeSol?: number;
    tp: string;
    tpPercent?: number;
    emergencySlPct: number;
    trailingEnabled?: boolean;
    trailingPercent?: number;
    trailingActivationPercent?: number;
    profitProtectEnabled?: boolean;
    profitProtectPercent?: number;
    profitProtectActivationPercent?: number;
    timeDecayExitMinutes?: number;
    timeDecayTriggerPercent?: number;
    timeDecayMaxCurrentPnlPercent?: number;
    mainExits: string[];
  };
  riskLimits?: Record<string, unknown>;
  counts: {
    total: number;
    open: number;
    closed: number;
    wins: number;
    losses: number;
  };
  pnl: {
    realizedSol: number;
    unrealizedSol: number;
    totalSol: number;
    avgPct: number;
  };
};

export type PaperPositionsResponse = {
  sourceFile?: string;
  sourceUpdatedAt?: string | null;
  source?: string;
  sourceTables?: string[];
  account?: PaperAccountSnapshot;
  total: number;
  open: number;
  closed: number;
  positions: PaperPosition[];
};

export type PaperSummary = {
  totalPositions: number;
  openCount: number;
  closedCount: number;
  winCount: number;
  lossCount: number;
  winRatePct: number;
  openDeploySol: number;
  totalDeploySol: number;
  realizedPnlSol: number;
  unrealizedPnlSol: number;
  totalPnlSol: number;
  avgPnlPct: number;
  exitReasons: Record<string, number>;
  bestPosition: null | { id: string; name: string; pnlPct: number; pnlSol: number };
  worstPosition: null | { id: string; name: string; pnlPct: number; pnlSol: number };
  account?: PaperAccountSnapshot | null;
  totalEquitySol?: number;
  roiPct?: number;
};

export type PaperProgress = {
  strategyId: string;
  targetTrades: number;
  completedTrades: number;
  totalTrades?: number;
  remainingTrades: number | null;
  progressPct: number;
  limitReached?: boolean;
  acceptingNewTrades?: boolean;
  openCount: number;
  closedCount: number;
  totalPnlSol: number;
  winRatePct: number;
};

export type PaperAccountSnapshot = {
  id: string;
  mode: string;
  currency: string;
  source: string;
  startingBalanceSol: number;
  currentBalanceSol: number;
  reservedSol: number;
  realizedPnlSol: number;
  unrealizedPnlSol: number;
  totalEquitySol: number;
  roiPct: number;
  totalTrades: number;
  openPositions: number;
  closedPositions: number;
  winTrades: number;
  lossTrades: number;
  winRatePct: number;
  createdAt: string | null;
  updatedAt: string | null;
};

export type BlacklistData = {
  deployer: { count: number; addresses: string[] };
  token: { count: number; entries: Array<{ mint: string; reason: string; at: string | null }> };
  totalBlocked: number;
  totalCandidates?: number;
  updatedAt: string;
  summary?: {
    totalCandidates: number;
    totalBlocked: number;
    criticalRisk: number;
    feeBotRisk: number;
    manualReview: number;
    warnings: number;
    activeCooldown: number;
    permanentBlacklist: number;
    expired: number;
  };
  entries?: Array<Record<string, unknown>>;
  recentActions?: Array<Record<string, unknown>>;
  rules?: Array<{ title: string; detail: string; mode: string }>;
};

export type DecisionEntry = {
  id: string;
  ts: string;
  type: string;
  actor: string;
  token: string | null;
  token_name: string | null;
  position: string | null;
  status?: string;
  tone?: "accepted" | "rejected" | "risk" | "watch";
  summary: string;
  reason: string;
  risks: string[];
  metrics: Record<string, number | string>;
  rejected: unknown[];
};

export type DecisionLog = {
  decisions: DecisionEntry[];
  total: number;
};

function normalizeDecisionLog(log: DecisionLog): DecisionLog {
  return {
    ...log,
    decisions: (log.decisions || []).map((decision) => {
      const legacy = decision as DecisionEntry & { pool?: string | null; pool_name?: string | null };
      return {
        ...decision,
        token: decision.token ?? legacy.pool ?? null,
        token_name: decision.token_name ?? legacy.pool_name ?? null,
      };
    }),
  };
}

export type JournalEntry = {
  id: string;
  token: string;
  name: string;
  openedAt: string | null;
  closedAt: string | null;
  holdMinutes: number | null;
  deployAmountSol: number;
  entryScore: number;
  entryStatus: string;
  exitReason: string | null;
  pnlPct: number;
  pnlSol: number;
  result: string;
  notes: Array<{ at?: string; type?: string; message?: string }>;
  entrySnapshot?: Record<string, unknown>;
  exitSnapshot?: Record<string, unknown>;
};

export type JournalResponse = {
  entries: JournalEntry[];
  total: number;
};

export type PaperSettings = {
  dryRun?: boolean;
  management?: {
    deployAmountSol?: number;
    gasReserve?: number;
    positionSizePct?: number;
    stopLossPct?: number;
    takeProfitPct?: number | null;
    trailingEnabled?: boolean;
    trailingPercent?: number;
    minSolToOpen?: number;
    outOfRangeWaitMinutes?: number;
  };
  screening?: Record<string, unknown>;
  risk?: { maxPositions?: number; maxDeployAmount?: number; maxDailyLossPct?: number; maxLossPerTradePercentOfCapital?: number };
  schedule?: Record<string, unknown>;
  llm?: Record<string, unknown>;
  strategy?: { id?: string; kind?: string; entryMode?: string; useLlm?: boolean; enabledStrategies?: string[] };
  autoStartOnBoot?: boolean;
  autoStartApi?: boolean;
  autoStartDashboard?: boolean;
  autoReconnect?: boolean;
  reconnectMaxRetries?: number;
  reconnectBackoffSec?: number;
};

export type CharonSignal = {
  id: string;
  token: string;
  name: string;
  pair?: string;
  tokenAddress: string;
  mint: string;
  logoUrl?: string | null;
  tokenLogoUrl?: string | null;
  kind: string;
  source: string;
  score: number;
  confidence?: number;
  reason: string;
  detectedAt: string | null;
  status: string;
  channel?: "scanner" | "decision" | string;
  lifecycle?: "qualified" | "watchlist" | "monitor" | "entered" | "rejected" | string;
  actionable?: boolean;
  signalType?: string;
  verdict?: string | null;
  action?: string | null;
  mode?: string | null;
  strategyId?: string | null;
  strategyName?: string | null;
  positionId?: string | null;
  conditions?: string[];
  riskNotes?: string[];
  scoreBreakdown?: Array<{ label: string; value: string }>;
  suggestedAction?: string;
  payload: Record<string, unknown>;
};

export type CharonSignalsResponse = {
  total: number;
  signals: CharonSignal[];
  recentDecisions?: CharonSignal[];
  activity?: {
    entriesEnabled: boolean;
    scannerEnabled: boolean;
    lastScannerAt: string | null;
    lastDecisionAt: string | null;
  };
  recentSummary?: {
    periodHours: number;
    from: string;
    to: string;
    total: number;
    items: Array<{ name: string; status: string; value: number; percent: number }>;
  };
};

export type CharonHistoryResponse = {
  account?: PaperAccountSnapshot;
  total: number;
  positions: PaperPosition[];
  trades: Array<Record<string, unknown>>;
  entries?: JournalEntry[];
};

export type CharonActionResponse = PaperPosition | PaperStatus;

export type RefreshPositionsResponse = {
  refreshed: number;
  requested: number;
  failed: Array<{ id: string; error: string }>;
  updatedAt: string;
  positions: PaperPosition[];
};

export type CapacityBlockedSignalsResponse = {
  total: number;
  signals: Array<Record<string, unknown>>;
  summary: {
    totalCapacityBlockedSignals: number;
    capacityBlockedGoodSignals: number;
    realEligibleButCapacityBlocked: number;
    topCapacityBlockReasons: Array<{ reason: string; count: number }>;
  };
};

export type PaperTradeNote = {
  tradeId: string;
  pair?: string;
  note: string;
  savedAt?: string | null;
  updatedAtMs?: number;
};

export type PaperTradeNotesResponse = {
  total: number;
  notes: Record<string, PaperTradeNote>;
};

export type RuntimeLogsResponse = {
  total: number;
  lines: Array<{
    id?: string | number;
    at?: string;
    atMs?: number;
    time?: string;
    type?: string;
    level?: string;
    message?: string;
    raw?: string;
  }>;
};

export type SolPriceSnapshot = {
  priceUsd: number;
  source: string;
  fetchedAt?: string;
  stale?: boolean;
};

export type DashboardSettingsPayload = PaperSettings & {
  settings?: Record<string, unknown>;
  strategies?: Array<Record<string, unknown>>;
  paperAccount?: PaperAccountSnapshot | null;
};

export type DoctorReport = {
  ok: boolean;
  generatedAt: string;
  targetPath?: string;
  summary: { pass: number; warn: number; fail: number; critical: number };
  checks: Array<Record<string, unknown>>;
  logs: Array<Record<string, unknown>>;
};

export type LearningLesson = {
  id: number;
  runId: number;
  createdAtMs: number;
  status: string;
  lesson: string;
  evidence: Record<string, unknown>;
};

export type LearningRun = {
  id: number;
  createdAtMs: number;
  windowMs: number;
  summary: Record<string, unknown>;
  lessons: Array<Record<string, unknown>>;
  engine?: "llm" | "statistical";
  fallbackReason?: string | null;
};

export type LearningRuntimeStatus = {
  strategy: {
    id: string;
    name: string;
    useLlm: boolean;
    entryEngine: "llm" | "rule_based";
  };
  llm: {
    enabled: boolean;
    configured: boolean;
    ready: boolean;
    model: string;
    provider: string;
  };
  learning: {
    engine: "llm" | "statistical";
    reviewRequired: boolean;
    promptInfluence: "approved_lessons_only" | "review_only";
    lessonCounts: {
      pending: number;
      active: number;
      dismissed: number;
    };
  };
};

export type LearningWindowSummary = {
  windowMs: number;
  fromMs: number;
  toMs: number;
  positions: {
    opened: number;
    closed: number;
    open: number;
    wins: number;
    losses: number;
    winRate: number | null;
    totalPnlPercent: number;
    avgPnlPercent: number | null;
    totalPnlSol: number;
    byRoute: Array<{
      route: string;
      count: number;
      wins: number;
      losses: number;
      pnlPercent: number;
      pnlSol: number;
      winRate: number | null;
      avgPnlPercent: number | null;
    }>;
    best: Array<Record<string, unknown>>;
    worst: Array<Record<string, unknown>>;
  };
  llm: {
    batches: Array<Record<string, unknown>>;
    actions: Array<Record<string, unknown>>;
  };
};

export type LearningPreview = {
  window: string;
  windowMs: number;
  summary: LearningWindowSummary;
  runtime: LearningRuntimeStatus;
};

export const agentApi = {
  status: (signal?: AbortSignal) => dashboardRequest<PaperStatus>("/api/charon/status", { signal }),
  health: (signal?: AbortSignal) => dashboardRequest<{ ok: boolean; service?: string; rpcHealthy?: boolean }>("/api/health", { signal }),
  positions: (signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?limit=2000&compact=1", { signal }),
  openPositions: (signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?status=open&limit=2000&compact=1", { signal }),
  closedPositions: (signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?status=closed&limit=2000&compact=1", { signal }),
  // The screen renders at most 40 rows. A bounded response avoids mapping and
  // transferring hundreds of historical payloads on every live refresh while
  // recentSummary still contains the complete 24-hour totals.
  signals: (signal?: AbortSignal) => dashboardRequest<CharonSignalsResponse>("/api/charon/signals?limit=100", { signal }),
  signalDistribution: (hours = 24, signal?: AbortSignal) => dashboardRequest<Record<string, unknown>>(`/api/charon/signals/distribution?hours=${encodeURIComponent(hours)}`, { signal }),
  history: (signal?: AbortSignal) => dashboardRequest<CharonHistoryResponse>("/api/charon/paper/history?compact=1", { signal }),
  summary: (signal?: AbortSignal) => dashboardRequest<PaperSummary>("/api/charon/paper/summary", { signal }),
  progress: (signal?: AbortSignal) => dashboardRequest<PaperProgress>("/api/charon/paper/progress", { signal }),
  paperAccount: (signal?: AbortSignal) => dashboardRequest<PaperAccountSnapshot>("/api/charon/paper/account", { signal }),
  paperEvents: (signal?: AbortSignal) => dashboardRequest<{ total: number; events: Array<Record<string, unknown>> }>("/api/charon/paper/events", { signal }),
  paperEquity: (signal?: AbortSignal) => dashboardRequest<{ total: number; points: Array<Record<string, unknown>> }>("/api/charon/paper/equity?limit=2000", { signal }),
  tradeNotes: (signal?: AbortSignal) => dashboardRequest<PaperTradeNotesResponse>("/api/charon/paper/history/notes", { signal }),
  tradeNote: (tradeId: string, signal?: AbortSignal) => dashboardRequest<PaperTradeNote>(`/api/charon/paper/history/${encodeURIComponent(tradeId)}/note`, { signal }),
  saveTradeNote: (tradeId: string, note: string, pair = "", signal?: AbortSignal) => agentPatch<PaperTradeNote>(`/api/charon/paper/history/${encodeURIComponent(tradeId)}/note`, { note, pair }, signal),
  blacklist: (signal?: AbortSignal) => dashboardRequest<BlacklistData>("/api/charon/blacklist", { signal }),
  addBlacklist: (input: { subject: string; scope?: "token" | "deployer" | "wallet_cluster" | "pair"; reason?: string; reasonCode?: string; status?: "permanent_blacklist" | "temporary_cooldown" | "manual_review"; hours?: number }, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/charon/blacklist", input, signal),
  blacklistAction: (id: string | number, action: "permanent" | "review" | "extend" | "unblock", input: { severity?: string; hours?: number } = {}, signal?: AbortSignal) => agentPost<Record<string, unknown>>(`/api/charon/blacklist/${encodeURIComponent(id)}/${action}`, input, signal),
  removeBlacklist: (id: string | number, signal?: AbortSignal) => agentDelete<{ id: number; removed: boolean }>(`/api/charon/blacklist/${encodeURIComponent(id)}`, signal),
  decisions: async (signal?: AbortSignal) => normalizeDecisionLog(await dashboardRequest<DecisionLog>("/api/charon/decisions", { signal })),
  capacityBlocked: (signal?: AbortSignal) => dashboardRequest<CapacityBlockedSignalsResponse>("/api/charon/capacity-blocked", { signal }),
  journal: (signal?: AbortSignal) => dashboardRequest<JournalResponse>("/api/charon/journal", { signal }),
  runtimeLogs: (limit = 150, signal?: AbortSignal) => dashboardRequest<RuntimeLogsResponse>(`/api/charon/runtime-logs?limit=${encodeURIComponent(limit)}`, { signal }),
  settings: (signal?: AbortSignal) => dashboardRequest<DashboardSettingsPayload>("/api/charon/settings", { signal }),
  updateSettings: (settings: Record<string, unknown>, signal?: AbortSignal) => agentPatch<DashboardSettingsPayload>("/api/charon/settings", { settings }, signal),
  resetSettings: (signal?: AbortSignal) => agentPost<DashboardSettingsPayload>("/api/charon/settings/reset", undefined, signal),
  solPrice: (signal?: AbortSignal) => dashboardRequest<SolPriceSnapshot>("/api/market/sol-price", { signal }),
  learningLessons: (signal?: AbortSignal) => dashboardRequest<LearningLesson[]>("/api/learning/lessons?status=all", { signal }),
  learningHistory: (signal?: AbortSignal) => dashboardRequest<LearningRun[]>("/api/learning/history", { signal }),
  learningStatus: (signal?: AbortSignal) => dashboardRequest<LearningRuntimeStatus>("/api/learning/status", { signal }),
  learningPreview: (window: "6h" | "12h" | "24h" | "3d" | "7d", signal?: AbortSignal) => dashboardRequest<LearningPreview>(`/api/learning/preview?window=${encodeURIComponent(window)}`, { signal }),
  runLearning: (window: "6h" | "12h" | "24h" | "3d" | "7d", signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/learning/run", { window }, signal),
  approveLesson: (id: string | number, signal?: AbortSignal) => agentPost<{ approved: number; status: string }>(`/api/learning/lessons/${encodeURIComponent(id)}/approve`, undefined, signal),
  dismissLesson: (id: string | number, signal?: AbortSignal) => agentPost<{ dismissed: number }>(`/api/learning/lessons/${encodeURIComponent(id)}/dismiss`, undefined, signal),
  doctorReport: (signal?: AbortSignal) => dashboardRequest<DoctorReport>("/api/doctor/report", { signal }),
  runDoctor: (signal?: AbortSignal) => agentPost<DoctorReport>("/api/doctor/real", undefined, signal),
  actionCapabilities: (signal?: AbortSignal) => dashboardRequest<Record<string, unknown>>("/api/actions/capabilities", { signal }),
  previewAction: (action: string, payload: Record<string, unknown> = {}, execute = false, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/actions", { action, payload, execute }, signal),
  pause: (signal?: AbortSignal) => agentPost<PaperStatus>("/api/charon/actions/pause", undefined, signal),
  panic: (signal?: AbortSignal) => agentPost<PaperStatus>("/api/charon/actions/panic", undefined, signal),
  resume: (signal?: AbortSignal) => agentPost<PaperStatus>("/api/charon/actions/resume", undefined, signal),
  closeTrade: (positionId: string, reason = "MANUAL_CLOSE", signal?: AbortSignal) =>
    agentPost<PaperPosition>("/api/charon/actions/close", { positionId, reason }, signal),
  updateTpSl: (positionId: string, tpPct?: number | null, slPct?: number | null, signal?: AbortSignal) =>
    agentPost<PaperPosition>("/api/charon/actions/tp-sl", { positionId, tpPct, slPct }, signal),
  refreshPositions: (positionId?: string | null, signal?: AbortSignal) =>
    agentPost<RefreshPositionsResponse>("/api/charon/actions/refresh-positions", { positionId: positionId || null }, signal),
  resetPaper: (initialBalanceSol?: number, clearHistory = true, reason = "DASHBOARD_RESET", signal?: AbortSignal) =>
    agentPost<PaperAccountSnapshot>("/api/charon/paper/reset", { initialBalanceSol, clearHistory, reason }, signal),
};

export type CharonStatus = PaperStatus;
export type CharonPosition = PaperPosition;
export type CharonPositionsResponse = PaperPositionsResponse;
export type CharonDecision = DecisionEntry;

function trimFixed(value: number, maxDigits: number) {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(maxDigits));
  if (Object.is(rounded, -0) || rounded === 0) return "0";
  return rounded.toFixed(maxDigits).replace(/\.?0+$/, "");
}

export function formatSol(value: number | null | undefined) {
  const n = Number(value || 0);
  return `${n >= 0 ? "+" : ""}${trimFixed(n, 4)} SOL`;
}

export function formatSolAmount(value: number | null | undefined) {
  return `${trimFixed(Number(value || 0), 4)} SOL`;
}

export function formatPct(value: number | null | undefined) {
  const n = Number(value || 0);
  return `${n >= 0 ? "+" : ""}${trimFixed(n, 2)}%`;
}

export function shortAddress(value: string | null | undefined) {
  if (!value) return "-";
  if (value.length <= 12) return value;
  return `${value.slice(0, 6)}…${value.slice(-6)}`;
}
