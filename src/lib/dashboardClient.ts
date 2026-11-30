import { isDashboardDemoMode, mockDashboardAssetResponse, mockDashboardRequest } from "./mockDashboardApi";
import { assertPositionPayload } from "./positionPayload";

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
  const headers = new Headers(init?.headers);
  return fetch(dashboardApiUrl(path), {
    ...init,
    credentials: init?.credentials ?? "same-origin",
    headers,
  });
}

const MAX_GET_ETAG_CACHE_ENTRIES = 64;
const GET_ETAG_CACHE = new Map<string, { etag: string; payload: unknown }>();

export function clearDashboardEtagCache() {
  GET_ETAG_CACHE.clear();
}

function storeGetEtagEntry(cacheKey: string, etag: string, payload: unknown) {
  if (GET_ETAG_CACHE.has(cacheKey)) GET_ETAG_CACHE.delete(cacheKey);
  GET_ETAG_CACHE.set(cacheKey, { etag, payload });
  while (GET_ETAG_CACHE.size > MAX_GET_ETAG_CACHE_ENTRIES) {
    const oldestKey = GET_ETAG_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    GET_ETAG_CACHE.delete(oldestKey);
  }
}

export function notifyDashboardAuthInvalid() {
  clearDashboardEtagCache();
  try {
    localStorage.removeItem("charon_auth_key");
    window.dispatchEvent(new Event("charon:auth-invalid"));
  } catch {
    // Auth cleanup must not hide the original request failure.
  }
}

export type ApiEnvelope<T> = {
  ok: boolean;
  data: T;
  error?: string;
};

export async function dashboardRequest<T>(path: string, init?: RequestInit): Promise<T> {
  if (isDashboardDemoMode()) {
    const url = new URL(path, "http://dashboard.demo");
    if (url.pathname === "/api/charon/paper/position-sync") {
      const positions = await mockDashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions", init);
      const openPositions = positions.positions.filter((p) => ["OPEN", "EXITING", "PENDING", "PENDING_CONFIRMATION"].includes(String(p.status || "").toUpperCase()));
      const closedTransitions = positions.positions.filter((p) => !["OPEN", "EXITING", "PENDING", "PENDING_CONFIRMATION"].includes(String(p.status || "").toUpperCase()));
      return {
        ...positions,
        positions: openPositions,
        transitions: closedTransitions,
      } as T;
    }
    return mockDashboardRequest<T>(path, init);
  }

  const method = String(init?.method || "GET").toUpperCase();
  const isGet = method === "GET";
  const cacheKey = `${API_BASE}${path}`;
  const headers = new Headers(init?.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");

  const cached = isGet ? GET_ETAG_CACHE.get(cacheKey) : undefined;
  if (isGet && cached && !headers.has("if-none-match")) {
    headers.set("if-none-match", cached.etag);
  }

  let res = await fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    ...init,
    credentials: init?.credentials ?? "same-origin",
    headers,
  });

  if (isGet && res.status === 304) {
    if (cached) {
      storeGetEtagEntry(cacheKey, cached.etag, cached.payload);
      return cached.payload as T;
    }
    GET_ETAG_CACHE.delete(cacheKey);
    const retryHeaders = new Headers(headers);
    retryHeaders.delete("if-none-match");
    res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      ...init,
      credentials: init?.credentials ?? "same-origin",
      headers: retryHeaders,
    });
  }

  if (res.status === 401) {
    notifyDashboardAuthInvalid();
  }

  let body: ApiEnvelope<T> | T | null;
  try {
    body = await res.json() as ApiEnvelope<T> | T | null;
  } catch (error) {
    // A cancelled body read is a failed request, never a successful null payload.
    if (init?.signal?.aborted || (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name))) throw error;
    throw new Error(res.ok ? "Respons JSON dashboard tidak valid." : `Charon API error: HTTP ${res.status}`);
  }

  if (!res.ok || (body && typeof body === "object" && "ok" in body && body.ok === false)) {
    const error = body && typeof body === "object" && "error" in body ? String(body.error) : `Charon API error: HTTP ${res.status}`;
    throw new Error(error);
  }

  if (body == null) throw new Error("Respons dashboard kosong atau tidak valid.");
  const payload = typeof body === "object" && "ok" in body && "data" in body ? body.data : body;
  const url = new URL(path, "http://dashboard.local");
  if (["/api/charon/status", "/api/charon/paper/summary"].includes(url.pathname)
    && (payload == null || typeof payload !== "object" || Array.isArray(payload))) {
    throw new Error("Respons dashboard tidak valid. Data terakhir dipertahankan.");
  }
  if (url.pathname === "/api/charon/paper/position-sync") {
    assertPositionPayload(payload, { sync: true });
  } else if (url.pathname === "/api/charon/paper/positions") {
    assertPositionPayload(payload, { closedOnly: url.searchParams.get("status") === "closed" });
  }
  if (isGet) {
    const etag = typeof res.headers?.get === "function" ? res.headers.get("etag") : null;
    if (etag) storeGetEtagEntry(cacheKey, etag, payload);
  } else {
    clearDashboardEtagCache();
  }
  return payload as T;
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
export type PnlValuationStatus = "fresh_executable" | "stale_executable" | "unknown" | "on_chain" | string;
export type PnlValuation = {
  status: PnlValuationStatus;
  source?: string | null;
  quoteAtMs?: number | null;
  quoteAgeMs?: number | null;
};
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
  reconciling?: boolean;
  stale?: boolean;
  entryPrice?: number | null;
  currentPrice?: number | null;
  exitPrice?: number | null;
  modeledExitPrice?: number | null;
  modeledExitMcap?: number | null;
  accountingExitPrice?: number | null;
  accountingExitMcap?: number | null;
  marketExitPrice?: number | null;
  marketExitMcap?: number | null;
  executableExitPrice?: number | null;
  executableExitMcap?: number | null;
  actualLiveFillPrice?: number | null;
  actualLiveFillMcap?: number | null;
  openedAt: string | null;
  closedAt: string | null;
  exitTriggeredAt?: string | null;
  exitTriggerQuoteSource?: string | null;
  exitTriggerPairAddress?: string | null;
  exitTriggerQuoteTimestamp?: string | null;
  exitTriggerQuoteAgeMs?: number | null;
  exitTriggerMonitorGapMs?: number | null;
  exitTriggerPnlPct?: number | null;
  exitTriggerMaePct?: number | null;
  exitTriggerReason?: string | null;
  sellSubmittedAt?: string | null;
  sellCompletedAt?: string | null;
  sellExecutionLatencyMs?: number | null;
  sellQuotedOutputAmount?: string | null;
  sellRealizedOutputSol?: number | null;
  realizedFillPnlPct?: number | null;
  lastCheckedAt: string | null;
  holdMinutes: number | null;
  deployAmountSol: number;
  strategyName?: string | null;
  strategy?: string | null;
  entryMethod?: string | null;
  entryMcap?: number | null;
  signalEntryPrice?: number | null;
  signalEntryMcap?: number | null;
  effectiveEntryPrice?: number | null;
  effectiveEntryMcap?: number | null;
  signalEntryPriceSource?: string | null;
  signalEntryMcapSource?: string | null;
  signalEntryAt?: string | null;
  signalEntryReceivedAt?: string | null;
  preEntryRefreshPrice?: number | null;
  preEntryRefreshMcap?: number | null;
  preEntryRefreshAt?: string | null;
  preEntryRefreshSource?: string | null;
  preEntryRefreshStage?: string | null;
  entryFillModel?: string | null;
  entryLiquidityUsd?: number | null;
  tokenAgeMs?: number | null;
  signalSourceCount?: number | null;
  entryHolderCount?: number | null;
  entryTopHolderPercent?: number | null;
  entryTop20HolderPercent?: number | null;
  entryRugRatio?: number | null;
  entryBundlerRate?: number | null;
  signalMarketCapUsd?: number | null;
  freshQuote1MarketCapUsd?: number | null;
  freshQuote1PriceUsd?: number | null;
  freshQuote1At?: string | null;
  freshQuote1Source?: string | null;
  freshQuote2MarketCapUsd?: number | null;
  freshQuote2PriceUsd?: number | null;
  freshQuote2At?: string | null;
  freshQuote2Source?: string | null;
  executionDriftPercent?: number | null;
  quote1ToQuote2DriftPercent?: number | null;
  signalToExecutionDriftPercent?: number | null;
  entryConfirmationPassed?: boolean | null;
  cleanValidationEligible?: boolean | null;
  cleanValidationExclusionReason?: string | null;
  currentMcap?: number | null;
  exitMcap?: number | null;
  partialExit?: {
    completed: boolean;
    leg1Fraction: number;
    leg1SizeSol: number;
    leg1OutputSol: number;
    leg1ExitMcap: number | null;
    leg1PnlPct: number;
    leg1PnlSol: number;
    leg1At: string | null;
    leg2Fraction: number;
    leg2OutputLamports: number;
    leg2SizeSol: number;
    leg2ExitMcap: number | null;
    leg2PnlPct: number | null;
    leg2PnlSol: number;
    leg2Reason: string | null;
    leg2At: string | null;
    avgExitMcap: number | null;
    observedExitMcap: number | null;
    totalPnlPct: number | null;
    totalPnlSol: number | null;
  } | null;
  highWaterMcap?: number | null;
  openHighWaterMcap?: number | null;
  openHighWaterAt?: string | null;
  postCloseObservedAthMcap?: number | null;
  postCloseObservationQuality?: { observedHorizonCount: number; validHorizonCount: number; excludedHorizonCount: number };
  postCloseObservedAthHorizonMinutes?: number | null;
  postCloseObservedAthAt?: string | null;
  postCloseObservedAthSource?: "post_close_ledger" | "post_close_sampled" | "unavailable";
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
  pnlPct: number | null;
  pnlSol: number | null;
  currentValueSol?: number | null;
  pnlValuation?: PnlValuation | null;
  highestPnlPct: number | null;
  referenceHighestPnlPct?: number | null;
  entryScore: number;
  entryStatus: string;
  entryExecutionStatus?: string | null;
  entryPending?: boolean;
  entrySubmissionAt?: string | null;
  entryReason: string;
  gmgnSkills?: Record<string, unknown> | null;
  gmgnSkillsEvaluation?: Record<string, unknown> | null;
  entrySetup?: string;
  entryContext?: string;
  entryLabel?: string;
  entryRoute?: string | null;
  entrySources?: string[];
  entryWarnings?: string[];
  entryShadowRules?: string[];
  entryResearchTags?: string[];
  researchStatus?: "CLEAN" | "WARN" | "SHADOW" | string;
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
  exitOutcome?: string | null;
  exitDisplayLabel?: string | null;
  exitExecutableGapPercent?: number | null;
  exitExecutableGapPnlPoints?: number | null;
  exitRouteClass?: string | null;
  exitRouteReason?: string | null;
  notes: Array<string | { at?: string; type?: string; message?: string; pair?: string }>;
  tpPct: number | null;
  slPct: number | null;
  trailingEnabled?: boolean;
  trailingPercent?: number | null;
  executionMode?: string;
  strategyId?: string | null;
  runtimeConfigHash?: string | null;
  configSnapshotId?: string | null;
  entryConfigPositionSizeSol?: number | null;
  entryConfigMaxOpenPositions?: number | null;
  entryConfigSlPct?: number | null;
  entryConfigTpPct?: number | null;
  entryConfigTrailingEnabled?: boolean | null;
  entryConfigTrailingPct?: number | null;
  entryConfigTrailingActivationPct?: number | null;
  trailingActivationPct?: number | null;
  trailingArmed?: boolean;
  maxHoldMinutes?: number | null;
  entryBuyQuoteInputAmount?: string | null;
  entryQuoteInputSol?: number | null;
  entryQuoteSizeMatches?: boolean | null;
  exitExecutableQuoteReceivedAt?: string | null;
  exitExecutableQuoteAgeMs?: number | null;
  exitExecutablePnlPct?: number | null;
  adaptiveExitSource?: string | null;
  adaptiveTrailingTightFromPct?: number | null;
  adaptiveTightenedTrailingPct?: number | null;
  adaptiveTrailingFloorPct?: number | null;
  dynamicStopLossEnabled?: boolean;
  dynamicStopMultiplier?: number | null;
  dynamicStopFloorPct?: number | null;
  dynamicStopCeilingPct?: number | null;
  dynamicStopMinAtrPct?: number | null;
  dynamicStopMaxAtrPct?: number | null;
  dynamicStopPeriod?: number | null;
  configChangedDuringTrade?: boolean | null;
  openPositionsAtEntry?: number | null;
  maxOpenPositionsAtEntry?: number | null;
  concurrentExposureSolAtEntry?: number | null;
  maxStopLossExposureSolAtEntry?: number | null;
  entryMcapBucket?: string | null;
  pairTradeIndex?: number;
  pairTradeCount?: number;
  pairAggregatePnlSol?: number;
  isReentry?: boolean;
  quoteSource?: string | null;
  quotePairAddress?: string | null;
  quoteTimestamp?: string | null;
  lastValidQuoteAt?: string | null;
  quoteAgeMs?: number | null;
  quoteFailureCount?: number;
  quoteStaleSince?: string | null;
  monitorSampleGapMs?: number | null;
  monitorSampleTimestamp?: string | null;
  highWaterQuoteSource?: string | null;
  highWaterQuoteTimestamp?: string | null;
  highWaterPairAddress?: string | null;
  dataQualityStatus?: string | null;
  dataQualityReason?: string | null;
  exitExecutionStatus?: string | null;
  unrealizableRetryCount?: number;
  unrealizableReason?: string | null;
  maeRecoveryPeakPnlPct?: number | null;
  maeRecoveryPeakAt?: string | null;
  recoveredToEntryAt?: string | null;
  maeState?: string | null;
  slWarningFirstTouchedAt?: string | null;
  slWarningCount?: number;
  softSlFloorFirstTouchedAt?: string | null;
  softSlFloorLongestDurationMs?: number;
  softSlRecoveredAt?: string | null;
  lowestMcapBeforeExit?: number | null;
  lowestReferencePnlBeforeExit?: number | null;
  wouldSurviveSl10?: boolean | null;
  wouldSurviveSl12?: boolean | null;
  wouldSurviveSl15?: boolean | null;
  wouldSurviveSl18?: boolean | null;
  wouldSurviveSl20?: boolean | null;
  sl10FirstTouchedAt?: string | null;
  sl10ReclaimedAt?: string | null;
  sl12FirstTouchedAt?: string | null;
  sl12ReclaimedAt?: string | null;
  sl15FirstTouchedAt?: string | null;
  sl15ReclaimedAt?: string | null;
  sl18FirstTouchedAt?: string | null;
  sl18ReclaimedAt?: string | null;
  sl20FirstTouchedAt?: string | null;
  sl20ReclaimedAt?: string | null;
  observedExitPrice?: number | null;
  observedExitMcap?: number | null;
  observedExitPnlPercent?: number | null;
  boundaryExitPrice?: number | null;
  boundaryExitMcap?: number | null;
  boundaryExitPnlPercent?: number | null;
  realisticExitPrice?: number | null;
  realisticExitMcap?: number | null;
  realisticPnlPercent?: number | null;
  realisticPnlSol?: number | null;
  exitQuoteGapPercent?: number | null;
  exitQuoteGapPnlPoints?: number | null;
  exitDiagnosticClass?: string | null;
  primaryPnlModel?: string | null;
  exitFirstExecutableQuoteRequestedAt?: string | null;
  exitFirstExecutableQuoteReceivedAt?: string | null;
  exitFirstPostTriggerQuoteRequestedAt?: string | null;
  exitFirstPostTriggerQuoteReceivedAt?: string | null;
  exitIntentCreatedAt?: string | null;
  exitExecutorStartedAt?: string | null;
  exitSettlementStartedAt?: string | null;
  exitPostTriggerQuoteAttempts?: number;
  exitPostTriggerQuoteFailures?: number;
  exitPostTriggerRateLimitEvents?: number;
  exitPostTriggerRateLimitDelayMs?: number;
  exitIntentAt?: string | null;
  modeledFillAt?: string | null;
  entrySignature?: string | null;
  exitSignature?: string | null;
  entrySignatureFeeLamports?: number | null;
  entryPriorityFeeLamports?: number | null;
  entryJitoTipLamports?: number | null;
  exitSignatureFeeLamports?: number | null;
  exitPriorityFeeLamports?: number | null;
  exitJitoTipLamports?: number | null;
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

export type EntryGateStatus = {
  allowed: boolean;
  reason: string | null;
  availableSol?: number | null;
  requiredSol?: number | null;
  lockedRentSol?: number | null;
  reservedRentSol?: number | null;
};

export type EntryGateState = "offline" | "paused" | "blocked" | "monitor" | "active";

const ENTRY_GATE_REASON_LABELS: Record<string, string> = {
  ENTRY_DISABLED: "Entries paused",
  INSUFFICIENT_PAPER_BALANCE: "Insufficient paper balance",
  PAPER_ENTRY_UNRESOLVED: "Unresolved paper execution",
  PAPER_EXECUTION_UNRESOLVED: "Unresolved paper execution",
  PAPER_EXIT_UNRESOLVED: "Unresolved paper execution",
  PAPER_RENT_EVIDENCE_INVALID: "Paper rent evidence invalid",
  PAPER_RENT_METADATA_INVALID: "Paper rent evidence invalid",
  PAPER_RENT_POLICY_INVALID: "Paper rent policy invalid",
  PAPER_RENT_SETTLEMENT_OUTCOME_INVALID: "Paper rent evidence invalid",
  PAPER_EXECUTION_DISABLED: "Paper execution unavailable",
  PAPER_EXECUTION_POLICY_MISSING: "Paper execution policy missing",
  MAX_OPEN_POSITIONS: "Max open positions reached",
  MAX_OPEN_SOURCE: "Max open positions reached",
  MAX_OPEN_DEPLOYER: "Max open positions reached",
  MAX_OPEN_WALLET_CLUSTER: "Max open positions reached",
  DAILY_LOSS_LIMIT: "Daily loss limit reached",
  PAPER_TARGET_REACHED: "Paper target reached",
  TARGET_REACHED: "Paper target reached",
  INVALID_POSITION_SIZE: "Invalid entry size",
  DISCOVERY_ONLY_NO_TRADE_STREAM: "Free discovery feed: buy/sell data unavailable",
  PUMP_MOMENTUM_NOT_RUNNING: "Pump Momentum engine unavailable",
  LIVE_EXIT_UNRESOLVED: "Unresolved live execution",
  LIVE_BUY_UNBOUND: "Unresolved live execution",
};

export function entryGateReasonLabel(reason?: string | null) {
  const raw = String(reason || "").trim();
  if (!raw) return "Entry requirements not met";
  const normalized = raw.toUpperCase().replace(/[\s-]+/g, "_");
  const known = ENTRY_GATE_REASON_LABELS[normalized];
  if (known) return known;
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function resolveEntryGateState({
  runnerOnline,
  entriesEnabled,
  entrySearchActive,
  entryGate,
}: {
  runnerOnline: boolean;
  entriesEnabled: boolean;
  entrySearchActive: boolean;
  entryGate?: EntryGateStatus | null;
}): EntryGateState {
  if (!runnerOnline) return "offline";
  if (!entriesEnabled) return "paused";
  if (entryGate?.allowed === false) return "blocked";
  return entrySearchActive ? "active" : "monitor";
}

export type PaperStatus = {
  service: string;
  mode: "read-only" | string;
  ok: boolean;
  running?: boolean;
  runnerRunning?: boolean;
  entriesEnabled?: boolean;
  entrySearchActive?: boolean;
  entryGate?: EntryGateStatus | null;
  liveWalletBalanceSol?: number | null;
  positionMonitor?: {
    health: string;
    lastDurationMs: number | null;
    lastCompletedAt: string | null;
    lastOpenCount: number;
    singleFlightJoins: number;
  };
  pid?: number | null;
  apiPid?: number | null;
  memoryRssMb?: number;
  nodeVersion?: string;
  runtimeIntegrity?: {
    ok: boolean;
    issues?: string[];
    code?: { ok?: boolean; reason?: string | null; fileCount?: number; changedFiles?: string[] };
  };
  connectivity?: {
    ok: boolean;
    issues?: string[];
    gmgn?: { ready?: boolean; enabledByStrategy?: boolean };
    live?: { armed?: boolean; ready?: boolean };
  };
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
  offset?: number;
  limit?: number;
  hasMore?: boolean;
  positions: PaperPosition[];
};

export type PaperPositionSyncResponse = PaperPositionsResponse & {
  transitions: PaperPosition[];
};

export type PaperSummary = {
  mode?: "paper" | "live";
  totalPositions: number;
  filledCount?: number;
  pendingEntryCount?: number;
  failedEntryCount?: number;
  openCount: number;
  closedCount: number;
  winCount: number;
  lossCount: number;
  winRatePct: number;
  openDeploySol: number;
  totalDeploySol: number;
  realizedPnlSol: number;
  tradePnlBeforeFailedExpensesSol?: number;
  failedExecutionExpensesSol?: number;
  unrealizedPnlSol: number | null;
  totalPnlSol: number | null;
  avgPnlPct: number | null;
  exitReasons: Record<string, number>;
  bestPosition: null | { id: string; name: string; pnlPct: number | null; pnlSol: number | null };
  worstPosition: null | { id: string; name: string; pnlPct: number | null; pnlSol: number | null };
  account?: PaperAccountSnapshot | null;
  totalEquitySol?: number | null;
  roiPct?: number | null;
  unknownValuationSol?: number | null;
  valuationComplete?: boolean;
  valuationStatus?: PnlValuationStatus | null;
  unknownValuationCount?: number | null;
  staleValuationCount?: number | null;
  executionExpenses?: Record<string, unknown>;
  executionEvidence?: Record<string, unknown> | null;
  scope?: { fromMs: number | null; toMs: number | null };
};

export type PaperProgress = {
  strategyId: string;
  targetTrades: number;
  completedTrades: number;
  totalTrades?: number;
  failedAttempts?: number;
  pendingCount?: number;
  expiredCount?: number;
  terminalCount?: number;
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
  liveWalletBalanceSol?: number | null;
  reservedSol: number;
  activeReservedSol?: number;
  liquidatableReservedSol?: number;
  estimatedReservedSol?: number;
  pendingReservedSol?: number;
  unrealizableReservedSol?: number;
  unknownValuationSol?: number | null;
  valuationComplete?: boolean;
  valuationStatus?: PnlValuationStatus | null;
  unknownValuationCount?: number | null;
  staleValuationCount?: number | null;
  strandedPrincipalSol?: number;
  realizedPnlSol: number;
  grossRealizedPnlSol?: number;
  grossUnrealizedPnlSol?: number;
  tradePnlBeforeFailedExpensesSol?: number;
  grossTradePnlSol?: number;
  netTradePnlSol?: number;
  failedExecutionExpensesSol?: number;
  modeledFailureFeesSol?: number;
  openEntryFeesSol?: number;
  lockedRentSol?: number;
  reservedRentSol?: number;
  recoverableRentSol?: number;
  paperRentEvidenceInvalid?: number;
  liquidatableEquitySol?: number;
  tradeReturnPct?: number;
  tradingResult?: Record<string, unknown>;
  cashflow?: Record<string, unknown>;
  executionExpenses?: Record<string, unknown>;
  executionEvidence?: Record<string, unknown> | null;
  unrealizedPnlSol: number | null;
  totalEquitySol: number | null;
  roiPct: number | null;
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
  entryPending?: boolean;
  entrySubmissionAt?: string | null;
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
  rawReason?: string;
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
  route?: string | null;
  candidateStatus?: string | null;
  conditions?: string[];
  riskNotes?: string[];
  scoreBreakdown?: Array<{ label: string; value: string }>;
  liquidityContext?: {
    signalLiquidityUsd?: number | null;
    scannerCautionThresholdUsd?: number | null;
    strategyMinLiquidityUsd?: number | null;
    candidateLiquidityUsd?: number | null;
    freshCandidateLiquidityUsd?: number | null;
    strategyId?: string | null;
    candidateStatus?: string | null;
    filterPassed?: boolean | null;
  };
  suggestedAction?: string;
  payload: Record<string, unknown>;
};

export type CharonSignalsResponse = {
  total: number;
  signals: CharonSignal[];
  recentDecisions?: CharonSignal[];
  scope?: { type: 'active_run' | 'rolling_history'; experimentId: string | null; strategyId: string | null; mode: string | null; fromMs: number };
  activity?: {
    entriesEnabled: boolean;
    scannerEnabled: boolean;
    lastScannerAt: string | null;
    lastDecisionAt: string | null;
  };
  recentSummary?: {
    periodHours: number;
    scope?: CharonSignalsResponse['scope'];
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
  usdIdrRate?: number;
  priceIdr?: number;
  fxSource?: string;
  fxFetchedAt?: string;
};

export type DashboardSettingsPayload = PaperSettings & {
  settings?: Record<string, unknown>;
  strategies?: Array<Record<string, unknown>>;
  paperAccount?: PaperAccountSnapshot | null;
  autoReconnect?: boolean;
  reconnectMaxRetries?: number;
  reconnectBackoffSec?: number;
  notificationChannels?: {
    telegram?: { enabled?: boolean; chatIdMasked?: string | null };
    discord?: { enabled?: boolean; mode?: string };
  };
  dashboardOverridePolicy?: {
    mode: string;
    editableKeys: string[];
    locked: boolean;
    warning: string;
  };
};

export type DoctorReport = {
  ok: boolean;
  generatedAt: string;
  targetPath?: string;
  summary: { pass: number; warn: number; fail: number; critical: number };
  checks: Array<Record<string, unknown>>;
  logs: Array<Record<string, unknown>>;
};

export type LearningGoal = {
  id: number;
  strategyId: string;
  strategyVersion: string | null;
  strategyHash: string | null;
  experimentId: string | null;
  title: string;
  hypothesis: string;
  changeSummary: string;
  baseline: Record<string, unknown>;
  target: Record<string, unknown>;
  status: "active" | "completed" | "abandoned";
  decision: "COLLECT_MORE_DATA" | "KEEP" | "TIGHTEN" | "LOOSEN" | "RETHINK" | "ABORT";
  finalInsight: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  closedAtMs: number | null;
};

export type LearningLesson = {
  id: number;
  runId: number;
  goalId: number | null;
  strategyId: string | null;
  experimentId: string | null;
  createdAtMs: number;
  status: string;
  lessonType: string;
  lesson: string;
  nextAction: string | null;
  decision: string;
  evidence: Record<string, unknown>;
};

export type LearningRun = {
  id: number;
  goalId: number | null;
  strategyId: string | null;
  strategyVersion: string | null;
  strategyHash: string | null;
  experimentId: string | null;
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
    version: string | null;
    hash: string | null;
    experimentId: string | null;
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
    goalCounts: {
      active: number;
      completed: number;
      abandoned: number;
    };
    selectedGoal: LearningGoal | null;
  };
};

export type LearningWindowSummary = {
  windowMs: number;
  fromMs: number;
  toMs: number;
  scope: {
    strategyId: string | null;
    experimentId: string | null;
    goalId: number | null;
  };
  funnel: {
    candidates: number;
    entries: number;
    entryRatePercent: number | null;
    entriesPerDay: number;
  };
  evidence: {
    minimumClosedTrades: number;
    sufficient: boolean;
    remainingClosedTrades: number;
  };
  positions: {
    opened: number;
    closed: number;
    open: number;
    wins: number;
    losses: number;
    winRate: number | null;
    totalPnlPercent: number;
    avgPnlPercent: number | null;
    medianPnlPercent: number | null;
    avgWinPercent: number | null;
    avgLossPercent: number | null;
    payoffRatio: number | null;
    profitFactor: number | null;
    pnlWithoutBestWinnerPercent: number;
    bestWinnerContributionPercent: number | null;
    totalPnlSol: number;
    stopLossCount: number;
    stopLossRate: number | null;
    byExitReason: Array<{ exitReason: string; count: number }>;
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
  goal: LearningGoal | null;
  summary: LearningWindowSummary;
  runtime: LearningRuntimeStatus;
};

export type TunerScope = "experiment" | "24h" | "3d" | "7d" | "30d" | "all";

export type TunerChange = {
  field: string;
  label: string;
  currentValue?: number | boolean | null;
  previousValue?: number | boolean | null;
  recommendedValue: number | boolean;
  unit?: string;
};

export type TunerMetricsSummary = {
  closedTrades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  totalPnlSol: number;
  avgPnlPct: number | null;
  medianPnlPct: number | null;
  profitFactor: number | null;
  expectancySol: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  payoffRatio: number | null;
  pnlWithoutBestWinnerPct: number;
  bestWinnerContributionPct: number | null;
  slRate: number | null;
  avgExitSlippagePct: number | null;
  candidatesCount?: number;
  rejectedFollowupsCount?: number;
  blacklistCount?: number;
};

export type TunerBucket = {
  key: string;
  label: string;
  trades: number;
  wins: number;
  winRate: number | null;
  avgPnlPct: number | null;
  totalPnlSol: number;
};

export type TunerExitPattern = {
  exitReason: string;
  count: number;
  wins: number;
  winRate: number | null;
  avgPeakPct: number | null;
  avgExitPct: number | null;
  avgGivebackPct: number | null;
  avgSlippagePct: number | null;
  avgPostAthPct: number | null;
  missedRunners: number;
  totalPnlSol: number;
};

export type TunerRecommendation = {
  id: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  category: string;
  title: string;
  diagnosis: string;
  rationale: string;
  confidence: "TINGGI" | "SEDANG" | "RENDAH";
  sampleSize: number;
  estimatedImpact: string;
  actionable: boolean;
  changes: TunerChange[];
  alreadyApplied: boolean;
  activeActionId: number | null;
  dismissed: boolean;
  dismissedActionId: number | null;
};

export type TunerTuningAction = {
  id: number;
  createdAtMs: number;
  strategyId: string;
  experimentId: string | null;
  recommendationId: string;
  title: string;
  category: string;
  status: "applied" | "rolled_back" | "dismissed";
  changes: TunerChange[];
  evidence: Record<string, unknown>;
  beforeMetrics: Partial<TunerMetricsSummary>;
  afterMetrics: TunerMetricsSummary | null;
  rolledBackAtMs: number | null;
  rollbackReason: string | null;
};

export type TunerConfigDiffItem = {
  field: string;
  label: string;
  from: unknown;
  to: unknown;
};

export type TunerExperimentItem = {
  id: string;
  shortId: string;
  strategyId: string;
  strategyHash: string | null;
  status: string;
  startedAtMs: number;
  endedAtMs: number | null;
  resetReason: string | null;
  keyConfig: Record<string, unknown>;
  configDiff: TunerConfigDiffItem[];
  metrics: TunerMetricsSummary;
};

export type LearningTunerResponse = {
  scope: string;
  evidenceFallback: { active: boolean; currentExperimentTrades: number; fallbackTrades: number; windowLabel: string } | null;
  generatedAtMs: number;
  mode: string;
  activeExperimentId: string | null;
  strategy: { id: string; name: string; version: string | null; useLlm: boolean };
  executionProfile: {
    stopLossPct: number;
    takeProfitPct: number;
    trailingEnabled: boolean;
    trailingPercent: number;
    trailingActivationPercent: number;
    profitProtectEnabled: boolean;
    profitProtectActivationPercent: number;
    profitProtectPercent: number;
    maxHoldMinutes: number;
    maxPositions: number;
    deployAmountSol: number;
    activeOverrides: Record<string, boolean>;
  };
  overview: TunerMetricsSummary;
  health: {
    score: number;
    status: "SEHAT" | "PERLU_TUNING" | "BERISIKO" | "BUTUH_DATA";
    breakdown: Array<{ id: string; label: string; score: number; max: number; detail: string }>;
  };
  diagnostics: {
    exitPatterns: TunerExitPattern[];
    holdBuckets: TunerBucket[];
    mcapBuckets: TunerBucket[];
    sessionBuckets: TunerBucket[];
    concurrencyBuckets: TunerBucket[];
    routeBreakdown: TunerBucket[];
  };
  recommendations: TunerRecommendation[];
  experiments: {
    list: TunerExperimentItem[];
    comparison: {
      current: TunerExperimentItem;
      previous: TunerExperimentItem;
      configDiff: TunerConfigDiffItem[];
      deltas: { winRate: number | null; avgPnlPct: number | null; totalPnlSol: number; profitFactor: number | null; slRate: number | null };
      verdict: "IMPROVED" | "MIXED" | "REGRESSED" | "COLLECTING";
    } | null;
  };
  tuningHistory: TunerTuningAction[];
};


export const agentApi = {
  status: (signal?: AbortSignal) => dashboardRequest<PaperStatus>("/api/charon/status", { signal }),
  health: (signal?: AbortSignal) => dashboardRequest<{ ok: boolean; service?: string; rpcHealthy?: boolean }>("/api/health", { signal }),
  positions: (signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?limit=2000&compact=1", { signal }),
  positionSync: async (trackedIds: string[] = [], signal?: AbortSignal): Promise<PaperPositionSyncResponse> => {
    const boundedIds = (trackedIds || []).slice(0, 100);
    const param = encodeURIComponent(JSON.stringify(boundedIds));
    try {
      return await dashboardRequest<PaperPositionSyncResponse>(
        `/api/charon/paper/position-sync?trackedIds=${param}`,
        { signal },
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("404")) {
        const [openRes, closedRes] = await Promise.all([
          dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?status=open&limit=2000&compact=1", { signal }),
          dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?status=closed&limit=50&offset=0&compact=1", { signal }),
        ]);
        return {
          ...openRes,
          transitions: closedRes.positions || [],
        };
      }
      throw err;
    }
  },
  openPositions: (signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?status=open&limit=2000&compact=1", { signal }),
  closedPositions: (signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>("/api/charon/paper/positions?status=closed&limit=2000&compact=1", { signal }),
  closedPositionsPage: (limit = 200, offset = 0, signal?: AbortSignal) => dashboardRequest<PaperPositionsResponse>(`/api/charon/paper/positions?status=closed&limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}&compact=1`, { signal }),
  // The screen renders at most 40 rows. A bounded response avoids mapping and
  // transferring hundreds of historical payloads on every live refresh while
  // recentSummary contains totals since active run/reset, capped at 24 hours.
  signals: (signal?: AbortSignal) => dashboardRequest<CharonSignalsResponse>("/api/charon/signals?limit=100", { signal }),
  signalDistribution: (hours = 24, signal?: AbortSignal) => dashboardRequest<Record<string, unknown>>(`/api/charon/signals/distribution?hours=${encodeURIComponent(hours)}`, { signal }),
  history: (signal?: AbortSignal) => dashboardRequest<CharonHistoryResponse>("/api/charon/paper/history?compact=1", { signal }),
  summary: (signal?: AbortSignal) => dashboardRequest<PaperSummary>("/api/charon/paper/summary", { signal }),
  summaryRange: (fromMs: number, toMs: number, signal?: AbortSignal) => dashboardRequest<PaperSummary>(
    `/api/charon/summary?fromMs=${encodeURIComponent(fromMs)}&toMs=${encodeURIComponent(toMs)}`,
    { signal },
  ),
  progress: (signal?: AbortSignal) => dashboardRequest<PaperProgress>("/api/charon/paper/progress", { signal }),
  paperAccount: (signal?: AbortSignal) => dashboardRequest<PaperAccountSnapshot>("/api/charon/paper/account", { signal }),
  paperEvents: (signal?: AbortSignal) => dashboardRequest<{ total: number; events: Array<Record<string, unknown>> }>("/api/charon/paper/events", { signal }),
  paperEquity: (signal?: AbortSignal) => dashboardRequest<{ total: number; points: Array<Record<string, unknown>> }>("/api/charon/paper/equity?limit=2000", { signal }),
  tradeNotes: (signal?: AbortSignal) => dashboardRequest<PaperTradeNotesResponse>("/api/charon/paper/history/notes", { signal }),
  tradeNote: (tradeId: string, signal?: AbortSignal) => dashboardRequest<PaperTradeNote>(`/api/charon/paper/history/${encodeURIComponent(tradeId)}/note`, { signal }),
  saveTradeNote: (tradeId: string, note: string, pair = "", signal?: AbortSignal) => agentPatch<PaperTradeNote>(`/api/charon/paper/history/${encodeURIComponent(tradeId)}/note`, { note, pair }, signal),
  blacklist: (signal?: AbortSignal) => dashboardRequest<BlacklistData>("/api/charon/blacklist", { signal }),
  addBlacklist: (input: { subject: string; scope?: "token" | "deployer" | "wallet_cluster" | "pair" | "symbol" | "name" | "image" | "social"; reason?: string; reasonCode?: string; status?: "permanent_blacklist" | "temporary_cooldown" | "manual_review"; hours?: number }, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/charon/blacklist", input, signal),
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
  learningGoals: (signal?: AbortSignal) => dashboardRequest<LearningGoal[]>("/api/learning/goals", { signal }),
  learningTuner: (scope: TunerScope = "experiment", signal?: AbortSignal) => dashboardRequest<LearningTunerResponse>(`/api/learning/tuner?scope=${encodeURIComponent(scope)}`, { signal }),
  applyTunerRecommendation: (payload: { recommendationId: string; title: string; category: string; changes: TunerChange[]; evidence?: Record<string, unknown> }, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/learning/tuner/apply", payload, signal),
  rollbackTunerAction: (id: number, reason?: string, signal?: AbortSignal) => agentPost<Record<string, unknown>>(`/api/learning/tuner/rollback/${encodeURIComponent(id)}`, { reason }, signal),
  dismissTunerRecommendation: (payload: { recommendationId: string; title: string; category: string; evidence?: Record<string, unknown> }, signal?: AbortSignal) => agentPost<TunerTuningAction>("/api/learning/tuner/dismiss", payload, signal),
  restoreTunerAction: (id: number, signal?: AbortSignal) => agentPost<{ restored: boolean; id: number; recommendationId: string }>(`/api/learning/tuner/restore/${encodeURIComponent(id)}`, undefined, signal),
  learningStatus: (signal?: AbortSignal) => dashboardRequest<LearningRuntimeStatus>("/api/learning/status", { signal }),
  learningPreview: (window: "6h" | "12h" | "24h" | "3d" | "7d", goalId?: number | null, signal?: AbortSignal) => dashboardRequest<LearningPreview>(`/api/learning/preview?window=${encodeURIComponent(window)}${goalId ? `&goalId=${encodeURIComponent(goalId)}` : ""}`, { signal }),
  runLearning: (window: "6h" | "12h" | "24h" | "3d" | "7d", goalId: number, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/learning/run", { window, goalId }, signal),
  createLearningGoal: (goal: { title: string; hypothesis: string; changeSummary: string; baseline?: Record<string, unknown>; baselineWindow?: string; target: Record<string, unknown> }, signal?: AbortSignal) => agentPost<LearningGoal>("/api/learning/goals", goal, signal),
  updateLearningGoal: (id: number, update: { status?: string; decision?: string; finalInsight?: string }, signal?: AbortSignal) => agentPost<LearningGoal>(`/api/learning/goals/${encodeURIComponent(id)}/update`, update, signal),
  approveLesson: (id: string | number, signal?: AbortSignal) => agentPost<{ approved: number; status: string }>(`/api/learning/lessons/${encodeURIComponent(id)}/approve`, undefined, signal),
  dismissLesson: (id: string | number, signal?: AbortSignal) => agentPost<{ dismissed: number }>(`/api/learning/lessons/${encodeURIComponent(id)}/dismiss`, undefined, signal),
  doctorReport: (signal?: AbortSignal) => dashboardRequest<DoctorReport>("/api/doctor/report", { signal }),
  runDoctor: (signal?: AbortSignal) => agentPost<DoctorReport>("/api/doctor/real", undefined, signal),
  actionCapabilities: (signal?: AbortSignal) => dashboardRequest<Record<string, unknown>>("/api/actions/capabilities", { signal }),
  previewAction: (action: string, payload: Record<string, unknown> = {}, execute = false, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/actions", { action, payload, execute }, signal),
  pause: (signal?: AbortSignal) => agentPost<PaperStatus>("/api/charon/actions/pause", undefined, signal),
  armLive: (options?: { activateLiveMode?: boolean; bypassPromotionGate?: boolean }, signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/charon/actions/live-arm", options, signal),
  disarmLive: (signal?: AbortSignal) => agentPost<Record<string, unknown>>("/api/charon/actions/live-disarm", undefined, signal),
  setPromotionGateBypass: (bypass: boolean, signal?: AbortSignal) => agentPost<{ livePromotionGateBypass: boolean; status: PaperStatus }>("/api/charon/actions/live-gate-bypass", { bypass }, signal),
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
  researchSummary: (experimentId?: string, signal?: AbortSignal) =>
    dashboardRequest<ResearchSummary>(`/api/charon/research/summary${experimentId ? `?experimentId=${encodeURIComponent(experimentId)}` : ""}`, { signal }),
  researchRoutes: (options: { experimentId?: string; route?: string; limit?: number; offset?: number; sort?: string } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (options.experimentId) q.set("experimentId", options.experimentId);
    if (options.route) q.set("route", options.route);
    if (options.limit) q.set("limit", String(options.limit));
    if (options.offset) q.set("offset", String(options.offset));
    if (options.sort) q.set("sort", options.sort);
    const qs = q.toString();
    return dashboardRequest<RoutePerformanceResponse>(`/api/charon/research/routes${qs ? `?${qs}` : ""}`, { signal });
  },
  researchRejected: (options: { experimentId?: string; route?: string; outcome?: string; researchTier?: string; search?: string; limit?: number; offset?: number; sort?: string; order?: string } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (options.experimentId) q.set("experimentId", options.experimentId);
    if (options.route) q.set("route", options.route);
    if (options.outcome) q.set("outcome", options.outcome);
    if (options.researchTier) q.set("researchTier", options.researchTier);
    if (options.search) q.set("search", options.search);
    if (options.limit) q.set("limit", String(options.limit));
    if (options.offset) q.set("offset", String(options.offset));
    if (options.sort) q.set("sort", options.sort);
    if (options.order) q.set("order", options.order);
    const qs = q.toString();
    return dashboardRequest<RejectedCandidatesResponse>(`/api/charon/research/rejected${qs ? `?${qs}` : ""}`, { signal });
  },
  researchShadow: (experimentId?: string, signal?: AbortSignal) =>
    dashboardRequest<ShadowAnalysisResponse>(`/api/charon/research/shadow${experimentId ? `?experimentId=${encodeURIComponent(experimentId)}` : ""}`, { signal }),
  exitBenchmark: (options: { experimentId?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (options.experimentId) q.set("experimentId", options.experimentId);
    q.set("limit", String(options.limit ?? 50));
    q.set("offset", String(options.offset ?? 0));
    return dashboardRequest<ExitBenchmarkResponse>(`/api/charon/research/exit-benchmark?${q}`, { signal });
  },
  researchToken: (mint: string, experimentId?: string, signal?: AbortSignal) =>
    dashboardRequest<ResearchTokenDetail>(`/api/charon/research/token/${encodeURIComponent(mint)}${experimentId ? `?experimentId=${encodeURIComponent(experimentId)}` : ""}`, { signal }),
  researchCohorts: (signal?: AbortSignal) =>
    dashboardRequest<ResearchCohort[]>("/api/charon/research/cohorts", { signal }),
};

export interface ResearchCohort {
  id: string;
  strategyId: string;
  status: string;
  isActive: boolean;
  startedAtMs: number;
  endedAtMs: number | null;
  resetReason: string | null;
  rejectedCount: number;
  positionsCount: number;
}

export interface ExitBenchmarkResponse {
  experimentId: string | null;
  total: number;
  limit: number;
  offset: number;
  items: Array<{
    positionId: number; mint: string; symbol: string | null; arm: string | null; signalOrigin: string | null;
    original: { reason: string | null; pnlPercent: number | null; realizedPnlSol: number | null; policyReproduction: string };
    postClose: { runnerMiss: boolean; timeToPeakMs: number | null; upsideFromEntryPercent: number | null; upsideFromExitPercent: number | null; observedDownsideBeforePeakPercent: number | null; downsideCoverage: string; validHorizonCount: number; observedHorizonCount: number; excludedHorizonCount: number };
    executableCoverage: { postCloseQuoteCount: number; totalQuoteCount: number };
    replay: Array<{ id: string; reference: { status: string; estimatedPnlPercent: number | null }; executable: { status: string; estimatedPnlPercent: number | null } }>;
  }>;
}

export interface ResearchSummary {
  scope?: { kind: string; experimentId: string | null; asOfMs: number; denominator: string };
  lifecycleCounts?: Record<string, number>;
  candidateCoverage?: { sourceRowCount: number; referencedCandidateCount: number; missingSourceRowCount: number; positionFollowupOverlapCount: number; recordsWithoutCandidateId: number };
  estimatedSignedNetPnlSol?: number;
  estimatedNegativePnlSol?: number;
  estimatedAlphaBasis?: string;
  monitorDuePendingCount?: number;
  monitorNotDuePendingCount?: number;
  experimentId: string;
  experimentLabel: string;
  strategyId: string;
  strategyVersion: string;
  runnerThresholdPercent?: number;
  totalAnalyzed: number;
  paperTrades: number;
  filledCount?: number;
  openPositions: number;
  closedTrades: number;
  failedEntryCount?: number;
  rejected: number;
  missedRunners: number;
  warnTrades: number;
  shadowTrades: number;
  cleanTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlSol: number;
  rejectedFollowupCount: number;
  nearMissCount: number;
  toxicCount: number;
  auditSampleCount: number;
  unobservedCount: number;
  legacyUnclassifiedCount: number;
  monitorSelectedCount: number;
  monitorCompleteCount: number;
  baselineQualifiedCount: number;
  estimatedMissedAlphaSol: number;
  estimatedPnlSampleCount: number;
  nearMissEstimatedReplayNetPnlSol: number;
  nearMissEstimatedReplaySampleCount: number;
  chaseShieldSavedCount: number;
  chaseMissedRunnerCount: number;
  auditQuotaPercent: number;
  auditEligibleCount: number;
  auditCompleteCount: number;
  auditQualifiedCount: number;
  auditSampleRatePct: number | null;
}

export interface RoutePerformanceRow {
  route: string;
  trades: number;
  closed?: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlSol: number;
  avgPnlPct: number;
  medianPnlPct: number;
  runners: number;
  avgMfePct: number;
  avgMaePct: number;
  warnTrades: number;
  shadowTrades: number;
  sampleSizeStatus: "LOW" | "MEDIUM" | "VALID";
}

export interface RoutePerformanceResponse {
  experimentId: string;
  runnerThresholdPercent?: number;
  totalRoutes: number;
  routes: RoutePerformanceRow[];
}

export interface RejectedCandidateObservation {
  upsidePercent: number | null;
  drawdownPercent: number | null;
  mcap: number | null;
  rangeHighMcap?: number | null;
  rangeLowMcap?: number | null;
  status: string;
}

export interface RejectedCandidateObservationQuality {
  expectedHorizonCount: number;
  validOnTimeHorizonCount: number;
  lateHorizonCount: number;
  missingHorizonCount: number;
  excludedHorizonCount: number;
}

export interface RejectedCandidateItem {
  id: number;
  candidateId: number;
  mint: string;
  symbol: string;
  route: string;
  rejectedAtMs: number;
  rejectionPrice: number | null;
  rejectionMcap: number | null;
  rejectionLiquidityUsd: number | null;
  reasons: string[];
  failedGates: string[];
  primaryReason: string;
  horizons: Record<string, RejectedCandidateObservation>;
  maxUpsidePercent: number | null;
  maxDrawdownPercent: number | null;
  observedHighMcap: number | null;
  observedLowMcap: number | null;
  becameRunner: boolean;
  researchOutcome: "MISSED_RUNNER" | "GOOD_REJECT" | "SECURITY_BLOCK" | "NON_EXECUTABLE" | "STALE_SIGNAL" | "INSUFFICIENT_FOLLOWUP" | "NEAR_MISS" | "AUDIT_SAMPLE" | "TOXIC_DISCARD" | "STALE_QUALIFICATION" | "CHASE_SHIELD_SAVED" | "CHASE_MISSED_RUNNER" | "UNOBSERVED" | "LEGACY_UNCLASSIFIED" | "NEUTRAL";
  researchTier: string;
  monitorSelected: boolean;
  monitorStatus: string;
  observationQuality: RejectedCandidateObservationQuality;
  selectionReason: string | null;
  doorArmId: string | null;
  doorMinMcapUsd: number | null;
  doorMaxMcapUsd: number | null;
  doorMinLiquidityUsd: number | null;
  baselineStatus: string;
  baselineAtMs: number | null;
  baselinePrice: number | null;
  baselineMcap: number | null;
  baselineLiquidityUsd: number | null;
  sourceAgeMs: number | null;
  estimatedShadowPnlPct: number | null;
  estimatedExitReason: string | null;
  estimatedExitHorizonMinutes: number | null;
  shadowEstimateLabel: "ESTIMATED_SHADOW_PNL" | null;
  standardSizeSol: number | null;
  antiChaseGate: boolean;
  antiChaseVerdict: string | null;
  isLatencyDrivenChase: boolean;
  smartDegenCount: number | null;
  whaleCount: number | null;
  creatorCreatedCount: number | null;
  creatorHoldRate: number | null;
  twitterRenameCount: number | null;
  hasTwitter: boolean;
  hasTelegram: boolean;
  hasWebsite: boolean;
  enrichmentDurationMs: number | null;
  postObservationStatus: string | null;
  lastObservedMcap?: number | null;
  lastObservedPrice?: number | null;
  lastObservedAtMs?: number | null;
  doorMinHolders?: number | null;
  doorMaxTopHolderPercent?: number | null;
  rejectionReasons?: string[];
  doorPolicy?: Record<string, unknown> | null;
  hardSecurityVeto?: boolean;
}

export interface RejectedCandidateCounters {
  all: number;
  runners: number;
  goodRejects: number;
  neutral: number;
  unresolved?: number;
}

export interface RejectedCandidatesResponse {
  experimentId: string;
  runnerThresholdPercent?: number;
  total: number;
  offset: number;
  limit: number;
  counters?: RejectedCandidateCounters;
  items: RejectedCandidateItem[];
}

export interface ShadowRuleRow {
  closed?: number;
  eligibleTrades?: number;
  evaluableTrades?: number;
  nonMatchedTrades?: number;
  unknownTrades?: number;
  evidenceSources?: Record<string, number>;
  interpretation?: string;
  ruleId: string;
  label: string;
  ruleType: "WARN" | "SHADOW";
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlSol: number;
  avgPnlPct: number;
  runners: number;
  runnerRatePct: number;
}

export interface ShadowAnalysisResponse {
  experimentId: string;
  rules: ShadowRuleRow[];
  doorSensitivity: {
    comparison: string;
    note: string;
    nearMiss: { count: number; completedCount: number; qualifiedCount: number; qualificationRatePct: number | null; estimatedPnlSampleCount: number; estimatedPnlSol: number; estimatedPnlPerSampleSol: number | null };
    auditSample: { count: number; completedCount: number; qualifiedCount: number; qualificationRatePct: number | null; estimatedPnlSampleCount: number; estimatedPnlSol: number; estimatedPnlPerSampleSol: number | null };
    doorArms: Array<{ doorArmId: string; trackedCandidateCount: number; measuredCandidateCount: number; qualifiedPotentialCount: number; qualificationRatePct: number | null; qualifyingTradeDeltaVsPooledRate: number | null; estimatedPnlSampleCount: number; estimatedShadowPnlSol: number; estimatedPnlDeltaSolPerSampleVsPooled: number | null; toxicCount: number; toxicBleedRatePct: number | null; toxicBleedDenominator: number; toxicBleedSupported: boolean }>;
    qualifyingTradeDeltaPp: { value: number | null; denominatorNearMiss: number; denominatorAuditSample: number; supported: boolean };
    estimatedPnlDeltaSolPerShadowSample: { value: number | null; nearMissSampleCount: number; auditSampleCount: number; supported: boolean; label: string };
    toxicBleedRatePct: { value: number | null; numerator: number; denominator: number; supported: boolean; reason: string | null };
    toxicCount: number;
  } | null;
}

export interface ResearchTokenDetail {
  mint: string;
  experimentId?: string;
  resolvedFromHistoricalCohort?: boolean;
  runnerThresholdPercent?: number;
  symbol: string;
  route: string;
  sources: string[];
  status: string;
  signalTimeMs: number | null;
  entryPrice: number | null;
  entryMcap: number | null;
  liquidityUsd: number | null;
  holders: number | null;
  largestHolderPercent: number | null;
  top20HolderPercent: number | null;
  gmgnFactualSecurity: {
    honeypot?: boolean;
    canSell?: boolean;
    cannotSellCount?: number;
    mintRenounced?: boolean;
    freezeAuthorityRenounced?: boolean;
    alert?: boolean;
  };
  gmgnWarnings: {
    rugRatio?: number;
    bundlerRate?: number;
    ratTraderRate?: number;
    entrapmentRate?: number;
  };
  sellability: {
    roundTripLossPercent?: number;
    passed?: boolean;
    status?: string;
  };
  position: {
    id: number;
    status: string;
    sizeSol: number;
    pnlPercent: number;
    pnlSol: number;
    exitPrice: number;
    exitMcap: number;
    exitReason: string;
    openedAtMs: number;
    closedAtMs: number;
    highWaterMcap: number;
    lowWaterMcap: number;
    maxAdverseExcursionPct: number;
    entryRoute: string;
    entryWarnings: string[];
    entryShadowRules: string[];
    entryResearchTags: string[];
  } | null;
  rejection: {
    reasons: string[];
    failedGates: string[];
    hardSecurityVeto: boolean;
    rejectedAtMs: number;
    researchTier: string;
    baselineStatus: string;
    baselineMcap: number | null;
    estimatedShadowPnlPct: number | null;
    estimatedExitReason: string | null;
    antiChaseVerdict: string | null;
    becameRunner: boolean;
    maxUpsidePercent: number | null;
    observedHighMcap: number | null;
  } | null;
  observations: Array<{
    horizonMinutes: number;
    price: number;
    mcap: number;
    upsidePercent: number;
    drawdownPercent: number;
    status: string;
  }>;
}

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
