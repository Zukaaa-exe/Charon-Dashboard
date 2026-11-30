/*
 * In-browser demo API.
 *
 * The public dashboard can be explored without a Charon backend or any
 * credentials. All values are synthetic and live only in the current tab.
 */

const DEMO_DELAY_MS = 90;

function at(minutesAgo: number) {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

const account = {
  id: "demo-paper",
  mode: "paper",
  currency: "SOL",
  source: "synthetic-demo",
  startingBalanceSol: 10,
  currentBalanceSol: 11.284,
  reservedSol: 0.45,
  realizedPnlSol: 1.284,
  unrealizedPnlSol: 0.096,
  totalEquitySol: 11.38,
  roiPct: 13.8,
  totalTrades: 18,
  openPositions: 2,
  closedPositions: 16,
  winTrades: 11,
  lossTrades: 5,
  winRatePct: 68.75,
  createdAt: at(7 * 24 * 60),
  updatedAt: at(1),
};

const metrics = {
  volume: 482_000,
  volume5m: 48_200,
  volume30m: 172_000,
  volumeChangePct: 18.4,
  tvl: 128_000,
  activeTvl: 91_000,
  activePct: 71,
  feeTvl: 3.2,
  feeWindow: 1.1,
  feeChangePct: 9.7,
  tokenFeesSol: 4.8,
  organic: 82,
  quoteOrganic: 78,
  holders: 2_840,
  mcap: 1_420_000,
  top10: 24,
  bundle: 6,
  bots: 8,
  price1h: 12.6,
  volatility: 17,
  swapCount: 1_420,
  uniqueTraders: 618,
  tokenAgeHours: 42,
  rugFlag: false,
};

function demoPosition(
  id: string,
  name: string,
  status: "OPEN" | "CLOSED",
  pnlPct: number,
  pnlSol: number,
  minutesAgo: number,
  exitReason = "",
) {
  const entryMcap = 920_000 + Number(id.replace(/\D/g, "")) * 35_000;
  const currentMcap = entryMcap * (1 + pnlPct / 100);
  return {
    id,
    name,
    status,
    result: pnlSol >= 0 ? "WIN" : "LOSS",
    ca: `DemoMint${id.padStart(34, "x")}`,
    tokenAddress: `DemoMint${id.padStart(34, "x")}`,
    poolAddress: `DemoPool${id.padStart(34, "y")}`,
    entryPrice: 0.00042,
    currentPrice: 0.00042 * (1 + pnlPct / 100),
    exitPrice: status === "CLOSED" ? 0.00042 * (1 + pnlPct / 100) : null,
    openedAt: at(minutesAgo + (status === "CLOSED" ? 38 : 0)),
    closedAt: status === "CLOSED" ? at(minutesAgo) : null,
    lastCheckedAt: at(1),
    holdMinutes: status === "CLOSED" ? 38 : minutesAgo,
    deployAmountSol: 0.2,
    strategyName: "Demo Momentum",
    strategy: "demo-momentum",
    entryMethod: "multi-signal",
    entryMcap,
    currentMcap,
    exitMcap: status === "CLOSED" ? currentMcap : null,
    highWaterMcap: currentMcap * 1.09,
    openHighWaterMcap: currentMcap * 1.09,
    openHighWaterAt: at(Math.max(2, minutesAgo - 4)),
    postCloseObservedAthMcap: status === "CLOSED" ? currentMcap * 1.08 : null,
    postCloseObservedAthAt: status === "CLOSED" ? at(Math.max(1, minutesAgo - 8)) : null,
    postCloseObservedLowMcap: status === "CLOSED" ? currentMcap * 0.91 : null,
    postCloseObservedLowAt: status === "CLOSED" ? at(Math.max(1, minutesAgo - 5)) : null,
    postCloseObservationUntil: status === "CLOSED" ? at(-30) : null,
    postCloseObservationComplete: status === "CLOSED",
    athHappenedWhileOpen: true,
    postClosePumpPct: status === "CLOSED" ? 8 : 0,
    timeToOpenAthMs: 11 * 60_000,
    timeToPostCloseAthMs: status === "CLOSED" ? 8 * 60_000 : 0,
    preEntry5mAtlMcap: entryMcap * 0.91,
    preEntry5mAtlAt: at(minutesAgo + 5),
    entryVsPreEntry5mAtlPercent: 9.8,
    prev5mOpenMcap: entryMcap * 0.94,
    prev5mCloseMcap: entryMcap * 0.98,
    prev5mHighMcap: entryMcap * 1.01,
    prev5mLowMcap: entryMcap * 0.9,
    prev5mCloseAt: at(minutesAgo + 5),
    entryVsPrev5mClosePercent: 2.1,
    entryVsPrev5mLowPercent: 11.1,
    entryVsPrev5mHighPercent: -1,
    entryTimingBucket: "healthy",
    maeTelemetry: true,
    telemetryPnlSource: "synthetic-demo",
    openLowWaterMcap: entryMcap * 0.95,
    openLowWaterAt: at(minutesAgo + 2),
    openLowWaterPnlPct: -5,
    maxAdverseExcursionPct: -5,
    pnlPct,
    pnlSol,
    highestPnlPct: Math.max(pnlPct + 9, 12),
    entryScore: 84,
    entryStatus: "ACCEPTED",
    entryReason: "Synthetic momentum, liquidity, and holder-growth checks passed.",
    entrySetup: "Momentum continuation",
    entryLabel: "DEMO",
    realEligible: false,
    realEligibleScore: 0,
    realBlockReason: "Demo data cannot execute live trades.",
    realEligibleTags: ["DEMO_ONLY"],
    decisionTags: ["SYNTHETIC_DATA", "SAFE_DEMO"],
    mcapSegment: "mid",
    microcapContinuation: true,
    antiPucukBlock: false,
    runnerMode: pnlPct > 20,
    riskScore: 18,
    severeRisk: false,
    riskBlockReason: "",
    recommendedPositionSizeSol: 0.2,
    buySellVolumeRatio: 1.42,
    buySellCountRatio: 1.31,
    netBuyers5m: 74,
    holderGrowth5mPercent: 4.2,
    liquidityGrowth5mPercent: 7.8,
    capacityBlocked: false,
    capacityBlockReason: "",
    capacityGoodSignal: true,
    openPositionsAtDecision: 1,
    maxOpenPositionsAtDecision: 3,
    wouldBuyIfCapacityAvailable: false,
    missedDueToCapacity: false,
    capacityDecisionScore: 84,
    exitReason,
    notes: [{ at: at(minutesAgo), type: "demo", message: "Synthetic trade generated for dashboard preview." }],
    tpPct: 45,
    slPct: -22,
    trailingEnabled: true,
    trailingPercent: 18,
    executionMode: "paper",
    strategyId: "demo-momentum",
    metrics: { ...metrics, mcap: currentMcap },
  };
}

let positions = [
  demoPosition("101", "NOVA", "OPEN", 24.7, 0.0494, 26),
  demoPosition("102", "ORBIT", "OPEN", 8.3, 0.0166, 14),
  demoPosition("103", "EMBER", "CLOSED", 41.2, 0.0824, 88, "TRAILING_TP"),
  demoPosition("104", "TIDAL", "CLOSED", -18.6, -0.0372, 170, "SL"),
  demoPosition("105", "PIXEL", "CLOSED", 29.4, 0.0588, 260, "PROFIT_PROTECT"),
  demoPosition("106", "QUARK", "CLOSED", 12.7, 0.0254, 390, "TIME_DECAY"),
];

let entriesEnabled = true;
let settings = {
  agentName: "Lumyn Demo",
  strategy: "demo-momentum",
  mode: "DRY_RUN",
  timezone: "Asia/Jakarta",
  maxPositionSizeSol: 0.2,
  maxOpenPositions: 3,
  maxDailyLossPct: 8,
  livePromotionGateBypass: false,
  stopLossPct: 22,
  takeProfitPct: 45,
  trailingEnabled: true,
  trailingPercent: 18,
  trailingActivationPercent: 12,
  profitProtectEnabled: true,
  profitProtectPercent: 3,
  profitProtectActivationPercent: 18,
  earlyTimeDecayExitMinutes: 20,
  earlyTimeDecayMaxCurrentPnlPercent: -4,
  timeDecayExitMinutes: 90,
  timeDecayTriggerPercent: 10,
  timeDecayMaxCurrentPnlPercent: 2,
  emergencyStop: false,
  entryEnabled: true,
  entryConfidence: 75,
  maxHoldMinutes: 180,
  compoundProfits: false,
  compoundRatePercent: 25,
  compoundRiskPerTradePct: 2,
  compoundMinPositionSizeSol: 0.1,
  compoundMaxPositionSizeSol: 0.4,
  compoundFreezeDrawdownPct: 12,
  dashboardRefreshSec: 10,
  maxPaperTrades: 100,
  defaultPaperBalanceSol: 10,
  slippageTolerancePct: 1,
  minMarketCapUsd: 250_000,
  maxMarketCapUsd: 5_000_000,
  liquidityThresholdUsd: 50_000,
  minHolders: 300,
  minSourceCount: 2,
  requireFeeClaim: false,
  minFeeClaimSol: 0,
  minGmgnTotalFeeSol: 0,
  minTrendingVolumeUsd: 100_000,
  minTrendingSwaps: 250,
  riskScoreThreshold: 55,
  maxTopHolderPercent: 12,
  maxTop20HolderPercent: 45,
  maxRugRatioPct: 30,
  maxBundlerRatePct: 35,
  notifyTradeExecutions: true,
  notifyRiskAlerts: true,
  notifySignalAlerts: false,
  notifySystemAlerts: true,
  notificationChannel: "None",
  autoReconnect: true,
  reconnectMaxRetries: 5,
  reconnectBackoffSec: 10,
};

type MockLearningGoal = {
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
  status: string;
  decision: string;
  finalInsight: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  closedAtMs: number | null;
};

let learningGoals: MockLearningGoal[] = [
  {
    id: 1,
    strategyId: "demo-momentum",
    strategyVersion: "demo-v1",
    strategyHash: "demo-hash",
    experimentId: "demo-experiment-1",
    title: "Validate selective momentum entry",
    hypothesis: "Entry yang lebih selektif menurunkan loss buruk tanpa mematikan seluruh aliran trade.",
    changeSummary: "Holder consistency gate: off → required pada dua snapshot.",
    baseline: { window: "24h", closed: 3, avgPnlPercent: -2.4 },
    target: { minimumClosedTrades: 20, minimumEntriesPerDay: 1, targetAvgPnlPercent: 0, minimumProfitFactor: 1.2, minimumPnlWithoutBestWinnerPercent: 0, maximumStopLossRatePercent: 50 },
    status: "active",
    decision: "COLLECT_MORE_DATA",
    finalInsight: null,
    createdAtMs: Date.now() - 24 * 60 * 60_000,
    updatedAtMs: Date.now() - 35 * 60_000,
    closedAtMs: null,
  },
];

let lessons = [
  {
    id: 1,
    runId: 7,
    goalId: 1,
    strategyId: "demo-momentum",
    experimentId: "demo-experiment-1",
    createdAtMs: Date.now() - 35 * 60_000,
    status: "pending",
    lessonType: "goal_outcome",
    lesson: "Momentum entries performed better when liquidity growth remained positive for two consecutive samples.",
    nextAction: "Pertahankan gate dan kumpulkan minimal 20 closed trade sebelum mengubah variabel lain.",
    decision: "COLLECT_MORE_DATA",
    evidence: { route: "demo-momentum", count: 8, wins: 6, losses: 2, winRate: 75, pnlSol: 0.31 },
  },
  {
    id: 2,
    runId: 6,
    goalId: 1,
    strategyId: "demo-momentum",
    experimentId: "demo-experiment-1",
    createdAtMs: Date.now() - 8 * 60 * 60_000,
    status: "active",
    lessonType: "route_weakness",
    lesson: "Avoid late entries when the token is already far above its five-minute low.",
    nextAction: "Uji timing gate sebagai satu-satunya perubahan pada goal berikutnya.",
    decision: "RETHINK",
    evidence: { route: "demo-momentum", count: 5, wins: 1, losses: 4, winRate: 20, pnlSol: -0.12 },
  },
];

let blacklistEntries: Array<Record<string, unknown>> = [
  {
    id: 1,
    scope: "token",
    subject: "DemoRiskToken111111111111111111111111111",
    pair: "RISK/SOL",
    reasonCode: "LIQUIDITY_REMOVED",
    reason: "Synthetic liquidity warning.",
    status: "permanent_blacklist",
    source: "Strategy Gate",
    createdAt: at(720),
    updatedAt: at(720),
  },
  {
    id: 2,
    scope: "deployer",
    subject: "DemoDeployer222222222222222222222222",
    pair: "WATCH/SOL",
    reasonCode: "SUSPICIOUS_WALLET",
    reason: "Synthetic wallet-cluster review.",
    status: "manual_review",
    source: "Manual",
    createdAt: at(180),
    updatedAt: at(180),
  },
];

const signals = [
  {
    id: "sig-demo-1",
    token: "NOVA",
    name: "NOVA",
    pair: "NOVA/SOL",
    tokenAddress: "DemoMint101xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    mint: "DemoMint101xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    kind: "momentum",
    source: "demo scanner",
    score: 86,
    confidence: 86,
    reason: "Volume and holder growth are aligned.",
    detectedAt: at(3),
    status: "qualified",
    channel: "scanner",
    lifecycle: "qualified",
    actionable: true,
    signalType: "momentum",
    verdict: "REVIEW",
    action: "Review entry",
    strategyId: "demo-momentum",
    strategyName: "Demo Momentum",
    conditions: ["Volume increased 18%", "Liquidity remained healthy", "Holder count is rising"],
    riskNotes: ["Synthetic data only"],
    scoreBreakdown: [{ label: "Momentum", value: "88" }, { label: "Safety", value: "81" }],
    suggestedAction: "Review the synthetic candidate.",
    payload: { demo: true },
  },
  {
    id: "sig-demo-2",
    token: "AURORA",
    name: "AURORA",
    pair: "AURORA/SOL",
    tokenAddress: "DemoMint202xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    mint: "DemoMint202xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    kind: "watch",
    source: "demo scanner",
    score: 63,
    confidence: 63,
    reason: "Volume is improving but confirmation is incomplete.",
    detectedAt: at(9),
    status: "watchlist",
    channel: "scanner",
    lifecycle: "watchlist",
    actionable: true,
    signalType: "watch",
    verdict: "WATCH",
    action: "Wait",
    conditions: ["Early volume expansion"],
    riskNotes: ["Holder growth needs confirmation"],
    suggestedAction: "Wait for another sample.",
    payload: { demo: true },
  },
];

const doctorReport = {
  ok: true,
  generatedAt: at(1),
  targetPath: "standalone-demo",
  summary: { pass: 4, warn: 1, fail: 0, critical: 0 },
  checks: [
    { severity: "pass", name: "Demo API", message: "Synthetic API is responding.", suggestion: "No action required." },
    { severity: "pass", name: "Credential boundary", message: "Demo mode does not load credentials.", suggestion: "Keep secrets outside VITE_* variables." },
    { severity: "pass", name: "Dashboard build", message: "Standalone client is available.", suggestion: "Run npm run build before deployment." },
    { severity: "pass", name: "Data source", message: "All visible values are synthetic.", suggestion: "Configure your own API for real data." },
    { severity: "warn", name: "Real API", message: "No live API is connected in demo mode.", suggestion: "Use npm run dev:api with a private compatible backend." },
  ],
  logs: [
    { level: "INFO", message: "Demo diagnostic completed." },
    { level: "INFO", message: "No network or wallet operation was performed." },
  ],
};

function statusPayload() {
  const open = positions.filter((position) => position.status === "OPEN").length;
  const closed = positions.length - open;
  const wins = positions.filter((position) => position.status === "CLOSED" && position.pnlSol > 0).length;
  const losses = positions.filter((position) => position.status === "CLOSED" && position.pnlSol < 0).length;
  return {
    service: "charon-dashboard-demo",
    mode: "read-only",
    ok: true,
    running: true,
    runnerRunning: true,
    entriesEnabled,
    pid: null,
    apiPid: null,
    uptimeSec: 12_480,
    apiUptimeSec: 12_480,
    status: entriesEnabled ? "RUNNING" : "PAUSED",
    message: "Synthetic demo mode",
    now: new Date().toISOString(),
    sourceFile: "in-browser synthetic data",
    sourceExists: true,
    sourceUpdatedAt: at(1),
    sourceAgeSec: 60,
    strategy: {
      id: "demo-momentum",
      kind: "rule_based",
      maxOpenPositions: 3,
      positionSizeSol: 0.2,
      tp: "Trailing",
      tpPercent: 45,
      emergencySlPct: 22,
      trailingEnabled: true,
      trailingPercent: 18,
      trailingActivationPercent: 12,
      profitProtectEnabled: true,
      profitProtectPercent: 3,
      profitProtectActivationPercent: 18,
      timeDecayExitMinutes: 90,
      timeDecayTriggerPercent: 10,
      timeDecayMaxCurrentPnlPercent: 2,
      mainExits: ["Trailing TP", "Stop loss", "Time decay"],
    },
    riskLimits: { maxDailyLossPct: 8 },
    counts: { total: positions.length, open, closed, wins, losses },
    pnl: { realizedSol: account.realizedPnlSol, unrealizedSol: account.unrealizedPnlSol, totalSol: account.realizedPnlSol + account.unrealizedPnlSol, avgPct: 16.3 },
  };
}

function positionsPayload() {
  const open = positions.filter((position) => position.status === "OPEN").length;
  return {
    sourceFile: "synthetic-demo",
    sourceUpdatedAt: at(1),
    source: "in-browser-demo",
    sourceTables: [],
    account,
    total: positions.length,
    open,
    closed: positions.length - open,
    positions,
  };
}

function summaryPayload() {
  const closed = positions.filter((position) => position.status === "CLOSED");
  const best = [...closed].sort((a, b) => b.pnlSol - a.pnlSol)[0] || null;
  const worst = [...closed].sort((a, b) => a.pnlSol - b.pnlSol)[0] || null;
  return {
    totalPositions: positions.length,
    openCount: positions.filter((position) => position.status === "OPEN").length,
    closedCount: closed.length,
    winCount: closed.filter((position) => position.pnlSol > 0).length,
    lossCount: closed.filter((position) => position.pnlSol < 0).length,
    winRatePct: 75,
    openDeploySol: 0.4,
    totalDeploySol: positions.length * 0.2,
    realizedPnlSol: account.realizedPnlSol,
    unrealizedPnlSol: account.unrealizedPnlSol,
    totalPnlSol: account.realizedPnlSol + account.unrealizedPnlSol,
    avgPnlPct: 16.3,
    exitReasons: { TRAILING_TP: 1, SL: 1, PROFIT_PROTECT: 1, TIME_DECAY: 1 },
    bestPosition: best && { id: best.id, name: best.name, pnlPct: best.pnlPct, pnlSol: best.pnlSol },
    worstPosition: worst && { id: worst.id, name: worst.name, pnlPct: worst.pnlPct, pnlSol: worst.pnlSol },
    account,
    totalEquitySol: account.totalEquitySol,
    roiPct: account.roiPct,
  };
}

function learningRuntime(selectedGoal = learningGoals.find((goal) => goal.status === "active") || null) {
  return {
    strategy: { id: "demo-momentum", name: "Demo Momentum", version: "demo-v1", hash: "demo-hash", experimentId: "demo-experiment-1", useLlm: false, entryEngine: "rule_based" },
    llm: { enabled: false, configured: false, ready: false, model: "none", provider: "none" },
    learning: {
      engine: "statistical",
      reviewRequired: true,
      promptInfluence: "review_only",
      lessonCounts: {
        pending: lessons.filter((lesson) => lesson.status === "pending").length,
        active: lessons.filter((lesson) => lesson.status === "active").length,
        dismissed: lessons.filter((lesson) => lesson.status === "dismissed").length,
      },
      goalCounts: {
        active: learningGoals.filter((goal) => goal.status === "active").length,
        completed: learningGoals.filter((goal) => goal.status === "completed").length,
        abandoned: learningGoals.filter((goal) => goal.status === "abandoned").length,
      },
      selectedGoal,
    },
  };
}

function learningPreview(windowValue: string, selectedGoal = learningGoals.find((goal) => goal.status === "active") || null) {
  return {
    window: windowValue,
    windowMs: 24 * 60 * 60_000,
    summary: {
      windowMs: 24 * 60 * 60_000,
      fromMs: Date.now() - 24 * 60 * 60_000,
      toMs: Date.now(),
      scope: { goalId: selectedGoal?.id || null, strategyId: selectedGoal?.strategyId || "demo-momentum", experimentId: selectedGoal?.experimentId || null },
      funnel: { candidates: 48, entries: positions.length, entriesPerDay: positions.length, entryRatePercent: 12.5 },
      evidence: { minimumClosedTrades: Number(selectedGoal?.target.minimumClosedTrades || 20), closedTrades: 4, sufficient: false, remainingClosedTrades: 16 },
      positions: {
        opened: positions.length,
        closed: 4,
        open: 2,
        wins: 3,
        losses: 1,
        winRate: 75,
        totalPnlPercent: 64.7,
        avgPnlPercent: 16.18,
        medianPnlPercent: 12.4,
        avgWinPercent: 27.77,
        avgLossPercent: -18.6,
        payoffRatio: 1.49,
        profitFactor: 4.48,
        pnlWithoutBestWinnerPercent: 23.5,
        bestWinnerContributionPercent: 49.4,
        totalPnlSol: 0.1294,
        byRoute: [{ route: "demo-momentum", count: 4, wins: 3, losses: 1, pnlPercent: 64.7, pnlSol: 0.1294, winRate: 75, avgPnlPercent: 16.18 }],
        best: [{ name: "EMBER", pnlSol: 0.0824, pnlPct: 41.2 }],
        worst: [{ name: "TIDAL", pnlSol: -0.0372, pnlPct: -18.6 }],
      },
      llm: { batches: [], actions: [] },
    },
    goal: selectedGoal,
    runtime: learningRuntime(selectedGoal),
  };
}

function blacklistPayload() {
  const permanent = blacklistEntries.filter((entry) => entry.status === "permanent_blacklist").length;
  const review = blacklistEntries.filter((entry) => entry.status === "manual_review").length;
  const cooldown = blacklistEntries.filter((entry) => entry.status === "temporary_cooldown").length;
  return {
    deployer: { count: blacklistEntries.filter((entry) => entry.scope === "deployer").length, addresses: [] },
    token: { count: blacklistEntries.filter((entry) => entry.scope === "token").length, entries: [] },
    totalBlocked: permanent + cooldown,
    totalCandidates: blacklistEntries.length,
    updatedAt: at(1),
    summary: {
      totalCandidates: blacklistEntries.length,
      totalBlocked: permanent + cooldown,
      criticalRisk: permanent,
      feeBotRisk: 0,
      manualReview: review,
      warnings: cooldown,
      activeCooldown: cooldown,
      permanentBlacklist: permanent,
      expired: 0,
    },
    entries: blacklistEntries,
    recentActions: blacklistEntries.map((entry) => ({
      action: entry.source === "Manual" ? "manual_add" : "auto_add",
      subject: entry.subject,
      scope: entry.scope,
      at: entry.updatedAt,
    })),
    rules: [
      { title: "Danger Exit Guard", detail: "Permanently blocks synthetic high-risk exits.", mode: "permanent" },
      { title: "Temporary Cooldown Guard", detail: "Expires synthetic cooldowns automatically.", mode: "ttl" },
    ],
  };
}

function parseBody(init?: RequestInit) {
  if (!init?.body || typeof init.body !== "string") return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function findId(pathname: string, marker: string) {
  const value = pathname.split(marker)[1]?.split("/")[0] || "";
  return decodeURIComponent(value);
}

async function delay(signal?: AbortSignal | null) {
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, DEMO_DELAY_MS);
    signal?.addEventListener("abort", () => {
      window.clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    }, { once: true });
  });
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function isDashboardDemoMode() {
  return String(import.meta.env.VITE_DEMO_MODE || "").toLowerCase() === "true";
}

export async function mockDashboardAssetResponse(path: string, init?: RequestInit) {
  await delay(init?.signal);
  const url = new URL(path, "http://dashboard.demo");
  if (!url.pathname.endsWith("/pnl-card")) {
    return new Response("Demo asset not found.", { status: 404 });
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const context = canvas.getContext("2d");
  if (!context) return new Response("Canvas is unavailable.", { status: 500 });

  const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, "#06101d");
  gradient.addColorStop(0.55, "#102742");
  gradient.addColorStop(1, "#23153e");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.strokeStyle = "rgba(79, 223, 255, .35)";
  context.lineWidth = 2;
  context.strokeRect(52, 52, canvas.width - 104, canvas.height - 104);
  context.fillStyle = "#5ee7ff";
  context.font = "700 34px system-ui, sans-serif";
  context.fillText("LUMYN · SYNTHETIC DEMO", 92, 126);
  context.fillStyle = "#ffffff";
  context.font = "800 82px system-ui, sans-serif";
  context.fillText("Paper PnL Preview", 92, 258);
  context.fillStyle = "#7fffb2";
  context.font = "800 96px system-ui, sans-serif";
  context.fillText("+13.80%", 92, 390);
  context.fillStyle = "#a9bad0";
  context.font = "500 30px system-ui, sans-serif";
  context.fillText("All values in this image are generated demo data.", 92, 472);
  context.fillStyle = "#7287a2";
  context.font = "500 24px system-ui, sans-serif";
  context.fillText("No wallet, credential, or real trading record is included.", 92, 526);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob
    ? new Response(blob, { status: 200, headers: { "content-type": "image/png" } })
    : new Response("Unable to generate demo card.", { status: 500 });
}


let mockTunerExecProfile: Record<string, number | boolean> = {
  stopLossPct: -20,
  takeProfitPct: 0,
  trailingEnabled: true,
  trailingPercent: 16,
  trailingActivationPercent: 28,
  profitProtectEnabled: false,
  profitProtectActivationPercent: 10,
  profitProtectPercent: 1.5,
  maxHoldMinutes: 15,
  maxPositions: 5,
  deployAmountSol: 0.03,
};

const mockActiveOverrides: Record<string, boolean> = {};
let mockTuningHistory: Array<Record<string, unknown>> = [];
let mockTuningNextId = 1;

function buildMockTunerOverview(scope = "experiment") {
  const recs = [
    {
      id: "enable_profit_protect",
      priority: "HIGH",
      category: "EXIT_PROTECTION",
      title: "Aktifkan Profit Protect untuk mengunci posisi yang sempat hijau",
      diagnosis: "4 posisi kena SL setelah sempat naik >= +12% dan 10 posisi TRAILING_STOP berakhir minus (avg peak +31.5% vs exit -12.7%).",
      rationale: "Profit Protect nonaktif sementara trailing baru aktif di +28%. Kunci +4% begitu profit menyentuh +18% agar winner tidak berbalik rugi.",
      confidence: "TINGGI",
      sampleSize: 14,
      estimatedImpact: "Potensi menyelamatkan 14 trade yang sempat hijau agar tidak ditutup merah.",
      actionable: true,
      changes: [
        { field: "profitProtectEnabled", label: "Profit Protect", currentValue: mockTunerExecProfile.profitProtectEnabled, recommendedValue: true, unit: "" },
        { field: "profitProtectActivationPercent", label: "Aktivasi Profit Protect", currentValue: mockTunerExecProfile.profitProtectActivationPercent, recommendedValue: 18, unit: "%" },
        { field: "profitProtectPercent", label: "Lantai Lock Profit", currentValue: mockTunerExecProfile.profitProtectPercent, recommendedValue: 4, unit: "%" },
      ],
    },
    {
      id: "tighten_stop_loss",
      priority: "HIGH",
      category: "RISK_CONTROL",
      title: "Perketat Stop Loss dari -20% ke -16% untuk meredam slippage dump",
      diagnosis: "30 posisi SL punya rata-rata fill nyata -37.2% (overshoot ~17.2%), sementara 0/56 winner yang tercatat menyentuh -15%.",
      rationale: "Memajukan trigger SL ke -16% memotong tail loss akibat slippage tanpa mengorbankan winner utama.",
      confidence: "TINGGI",
      sampleSize: 30,
      estimatedImpact: "Menghemat sekitar 4% rugi + overshoot per posisi SL.",
      actionable: true,
      changes: [
        { field: "stopLossPct", label: "Stop Loss %", currentValue: mockTunerExecProfile.stopLossPct, recommendedValue: -16, unit: "%" },
      ],
    },
    {
      id: "advisory_fast_dump_cluster",
      priority: "HIGH",
      category: "ENTRY_QUALITY_ADVISORY",
      title: "Pola <1 Menit (Instant Dump): 25 trade menyumbang -0.2482 SOL",
      diagnosis: "25 dari 99 posisi tutup < 60 detik dengan win rate hanya 8% (avg -33.1%).",
      rationale: "Audit latency & fresh-wallet gate di menu Research untuk menyaring runner palsu sebelum entry.",
      confidence: "TINGGI",
      sampleSize: 25,
      estimatedImpact: "Memangkas separuh dump <1m menghemat ~+0.124 SOL.",
      actionable: false,
      changes: [],
    },
  ].map((rec) => {
    const applied = mockTuningHistory.find((a) => a.recommendationId === rec.id && a.status === "applied") || null;
    const dismissed = mockTuningHistory.find((a) => a.recommendationId === rec.id && a.status === "dismissed") || null;
    const changes = applied && Array.isArray(applied.changes)
      ? (applied.changes as Array<Record<string, unknown>>).map((c) => ({
          field: c.field,
          label: c.label,
          currentValue: c.previousValue,
          recommendedValue: c.recommendedValue,
          unit: c.unit || "",
        }))
      : rec.changes;
    return {
      ...rec,
      changes,
      alreadyApplied: Boolean(applied),
      activeActionId: applied ? Number(applied.id) : null,
      dismissed: Boolean(dismissed),
      dismissedActionId: dismissed ? Number(dismissed.id) : null,
    };
  });

  const currExp = {
    id: "15dc61f7-107b-42a0-8166-3ce122c7a2b8",
    shortId: "15dc61f7",
    strategyId: "fast_strat",
    strategyHash: "aea75fb15d",
    status: "active",
    startedAtMs: Date.now() - 72 * 3600_000,
    endedAtMs: null,
    resetReason: null,
    keyConfig: { strategyVersion: "2.3.1", slPercent: -20, trailingPercent: 16, profitProtectEnabled: false, maxHoldMinutes: 15, maxOpenPositions: 5, positionSizeSol: 0.03, minLiquidityUsd: 8500, useEntryQualityPolicy: true },
    configDiff: [
      { field: "useEntryQualityPolicy", label: "Entry Quality Gates", from: false, to: true },
      { field: "minLiquidityUsd", label: "Min Likuiditas ($)", from: 5000, to: 8500 },
    ],
    metrics: { closedTrades: 99, wins: 56, losses: 43, winRate: 56.6, totalPnlSol: 0.4812, avgPnlPct: 16.2, medianPnlPct: 12.4, profitFactor: 1.92, expectancySol: 0.00486, avgWinPct: 48.2, avgLossPct: -31.4, payoffRatio: 1.54, pnlWithoutBestWinnerPct: 1496, bestWinnerContributionPct: 6.7, slRate: 30.3, avgExitSlippagePct: -11.4 },
  };
  const prevExp = {
    id: "46866af2-a2c0-4a91-a217-20653ccfb810",
    shortId: "46866af2",
    strategyId: "fast_strat",
    strategyHash: "ce2f74f172",
    status: "archived",
    startedAtMs: Date.now() - 120 * 3600_000,
    endedAtMs: Date.now() - 72 * 3600_000,
    resetReason: "RUNTIME_CONFIG_SYNC",
    keyConfig: { strategyVersion: "2.2.0", slPercent: -20, trailingPercent: 16, profitProtectEnabled: false, maxHoldMinutes: 15, maxOpenPositions: 5, positionSizeSol: 0.03, minLiquidityUsd: 5000, useEntryQualityPolicy: false },
    configDiff: [],
    metrics: { closedTrades: 46, wins: 19, losses: 27, winRate: 41.3, totalPnlSol: 0.0467, avgPnlPct: 3.4, medianPnlPct: -4.2, profitFactor: 1.12, expectancySol: 0.00102, avgWinPct: 38.1, avgLossPct: -29.5, payoffRatio: 1.29, pnlWithoutBestWinnerPct: 64, bestWinnerContributionPct: 18.2, slRate: 41.3, avgExitSlippagePct: -12.1 },
  };

  return {
    scope,
    evidenceFallback: null,
    generatedAtMs: Date.now(),
    mode: "dry_run",
    activeExperimentId: currExp.id,
    strategy: { id: "fast_strat", name: "Fast Strat", version: "2.3.1", useLlm: false },
    executionProfile: { ...mockTunerExecProfile, activeOverrides: { ...mockActiveOverrides } },
    overview: { ...currExp.metrics, candidatesCount: 568, rejectedFollowupsCount: 7522, blacklistCount: 817 },
    health: {
      score: 76,
      status: "SEHAT",
      breakdown: [
        { id: "win_rate", label: "Win Rate", score: 21, max: 25, detail: "56.6% dari 99 trade" },
        { id: "profit_factor", label: "Profit Factor", score: 21, max: 25, detail: "PF 1.92" },
        { id: "discipline", label: "SL & Dump Control", score: 20, max: 25, detail: "SL 30.3% · <1m 25%" },
        { id: "robustness", label: "Depth Tanpa Best", score: 14, max: 25, detail: "+1496%" },
      ],
    },
    diagnostics: {
      exitPatterns: [
        { exitReason: "TRAILING_TP", count: 58, wins: 56, winRate: 96.6, avgPeakPct: 87.9, avgExitPct: 47.8, avgGivebackPct: 40.1, avgSlippagePct: -8.2, avgPostAthPct: 211.2, missedRunners: 33, totalPnlSol: 0.7795 },
        { exitReason: "SL", count: 30, wins: 0, winRate: 0, avgPeakPct: 7.6, avgExitPct: -37.2, avgGivebackPct: 44.8, avgSlippagePct: -17.2, avgPostAthPct: 18.5, missedRunners: 13, totalPnlSol: -0.2652 },
        { exitReason: "TRAILING_STOP", count: 10, wins: 0, winRate: 0, avgPeakPct: 31.5, avgExitPct: -12.7, avgGivebackPct: 44.2, avgSlippagePct: -5.4, avgPostAthPct: 151.3, missedRunners: 6, totalPnlSol: -0.0558 },
        { exitReason: "MAX_HOLD", count: 1, wins: 1, winRate: 100, avgPeakPct: 91.8, avgExitPct: 75.7, avgGivebackPct: 16.1, avgSlippagePct: -2.1, avgPostAthPct: 143.5, missedRunners: 0, totalPnlSol: 0.0227 },
      ],
      holdBuckets: [
        { key: "<1m", label: "<1m", trades: 25, wins: 2, winRate: 8.0, avgPnlPct: -33.1, totalPnlSol: -0.2482 },
        { key: "1-3m", label: "1-3m", trades: 27, wins: 16, winRate: 59.3, avgPnlPct: 8.98, totalPnlSol: 0.0727 },
        { key: "3-5m", label: "3-5m", trades: 13, wins: 7, winRate: 53.8, avgPnlPct: 11.59, totalPnlSol: 0.0452 },
        { key: "5-10m", label: "5-10m", trades: 30, wins: 27, winRate: 90.0, avgPnlPct: 59.52, totalPnlSol: 0.5357 },
        { key: "10m+", label: "10m+", trades: 4, wins: 4, winRate: 100.0, avgPnlPct: 63.16, totalPnlSol: 0.0758 },
      ],
      mcapBuckets: [
        { key: "<20k", label: "<20k", trades: 0, wins: 0, winRate: null, avgPnlPct: null, totalPnlSol: 0 },
        { key: "20k-35k", label: "20k-35k", trades: 92, wins: 52, winRate: 56.5, avgPnlPct: 15.03, totalPnlSol: 0.4147 },
        { key: "35k-50k", label: "35k-50k", trades: 7, wins: 4, winRate: 57.1, avgPnlPct: 31.65, totalPnlSol: 0.0665 },
        { key: "50k+", label: "50k+", trades: 0, wins: 0, winRate: null, avgPnlPct: null, totalPnlSol: 0 },
      ],
      sessionBuckets: [
        { key: "00-04", label: "00-04 WIB", trades: 18, wins: 12, winRate: 66.7, avgPnlPct: 24.5, totalPnlSol: 0.132 },
        { key: "04-08", label: "04-08 WIB", trades: 14, wins: 6, winRate: 42.9, avgPnlPct: 2.1, totalPnlSol: 0.008 },
        { key: "08-12", label: "08-12 WIB", trades: 16, wins: 11, winRate: 68.8, avgPnlPct: 28.4, totalPnlSol: 0.145 },
        { key: "12-16", label: "12-16 WIB", trades: 15, wins: 8, winRate: 53.3, avgPnlPct: 10.2, totalPnlSol: 0.051 },
        { key: "16-20", label: "16-20 WIB", trades: 19, wins: 10, winRate: 52.6, avgPnlPct: 11.8, totalPnlSol: 0.068 },
        { key: "20-24", label: "20-24 WIB", trades: 17, wins: 9, winRate: 52.9, avgPnlPct: 15.0, totalPnlSol: 0.0772 },
      ],
      concurrencyBuckets: [
        { key: "0", label: "0 open", trades: 48, wins: 30, winRate: 62.5, avgPnlPct: 21.4, totalPnlSol: 0.302 },
        { key: "1", label: "1 open", trades: 32, wins: 18, winRate: 56.3, avgPnlPct: 14.8, totalPnlSol: 0.142 },
        { key: "2", label: "2 open", trades: 14, wins: 6, winRate: 42.9, avgPnlPct: 5.2, totalPnlSol: 0.025 },
        { key: "3+", label: "3+ open", trades: 5, wins: 2, winRate: 40.0, avgPnlPct: 4.1, totalPnlSol: 0.0122 },
      ],
      routeBreakdown: [
        { key: "pumpportal_graduated", label: "pumpportal graduated", trades: 99, wins: 56, winRate: 56.6, avgPnlPct: 16.2, totalPnlSol: 0.4812 },
      ],
    },
    recommendations: recs,
    experiments: {
      list: [currExp, prevExp],
      comparison: {
        current: currExp,
        previous: prevExp,
        configDiff: currExp.configDiff,
        deltas: { winRate: 15.3, avgPnlPct: 12.8, totalPnlSol: 0.4345, profitFactor: 0.8, slRate: -11.0 },
        verdict: "IMPROVED",
      },
    },
    tuningHistory: mockTuningHistory,
  };
}

export async function mockDashboardRequest<T>(path: string, init?: RequestInit): Promise<T> {
  await delay(init?.signal);
  const url = new URL(path, "http://dashboard.demo");
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const method = String(init?.method || "GET").toUpperCase();
  const body = parseBody(init);
  let result: unknown;

  if (method === "GET" && pathname === "/api/health") result = { ok: true, service: "dashboard-demo", rpcHealthy: true };
  else if (method === "GET" && pathname === "/api/charon/status") result = statusPayload();
  else if (method === "GET" && pathname === "/api/charon/paper/positions") result = positionsPayload();
  else if (method === "GET" && pathname === "/api/charon/paper/history") result = { ...positionsPayload(), trades: [], entries: [] };
  else if (method === "GET" && pathname === "/api/charon/paper/summary") result = summaryPayload();
  else if (method === "GET" && pathname === "/api/charon/paper/progress") result = { strategyId: "demo-momentum", targetTrades: 100, completedTrades: 16, totalTrades: 18, failedAttempts: 0, pendingCount: 0, expiredCount: 0, terminalCount: 16, remainingTrades: 82, progressPct: 18, limitReached: false, acceptingNewTrades: entriesEnabled, openCount: 2, closedCount: 16, totalPnlSol: 1.38, winRatePct: 68.75 };
  else if (method === "GET" && pathname === "/api/charon/paper/account") result = account;
  else if (method === "GET" && pathname === "/api/charon/paper/events") result = { total: 2, events: [{ at: at(3), type: "ENTRY", message: "Synthetic demo entry." }, { at: at(88), type: "EXIT", message: "Synthetic demo exit." }] };
  else if (method === "GET" && pathname === "/api/charon/paper/equity") result = { total: 7, points: Array.from({ length: 7 }, (_, index) => ({ at: at((6 - index) * 240), balanceSol: 10 + index * 0.23, equitySol: 10 + index * 0.23 })) };
  else if (method === "GET" && pathname === "/api/charon/signals") result = { total: signals.length, signals, recentDecisions: [{ ...signals[0], id: "decision-demo-1", channel: "decision", lifecycle: "entered", status: "accepted", detectedAt: at(26) }], activity: { entriesEnabled, scannerEnabled: true, lastScannerAt: at(1), lastDecisionAt: at(26) }, recentSummary: { periodHours: 24, from: at(24 * 60), to: at(0), total: 9, items: [{ name: "accepted", status: "accepted", value: 4, percent: 44.4 }, { name: "rejected", status: "rejected", value: 5, percent: 55.6 }] } };
  else if (method === "GET" && pathname === "/api/charon/signals/distribution") result = { qualified: 1, watchlist: 1 };
  else if (method === "GET" && pathname === "/api/charon/decisions") result = { total: 2, decisions: [{ id: "decision-1", ts: at(26), type: "ENTRY", actor: "demo-strategy", token: "NOVA", token_name: "NOVA", position: "101", status: "accepted", tone: "accepted", summary: "Synthetic entry accepted.", reason: "Momentum and safety checks passed.", risks: ["Demo only"], metrics: { score: 86 }, rejected: [] }, { id: "decision-2", ts: at(42), type: "REVIEW", actor: "demo-strategy", token: "AURORA", token_name: "AURORA", position: null, status: "watch", tone: "watch", summary: "Waiting for confirmation.", reason: "Holder growth is incomplete.", risks: ["Early signal"], metrics: { score: 63 }, rejected: [] }] };
  else if (method === "GET" && pathname === "/api/charon/runtime-logs") result = { total: 3, lines: [{ id: 1, at: at(1), level: "INFO", message: "Demo feed refreshed." }, { id: 2, at: at(3), level: "INFO", message: "Synthetic signal NOVA qualified." }, { id: 3, at: at(26), level: "INFO", message: "Synthetic paper position opened." }] };
  else if (method === "GET" && pathname === "/api/charon/blacklist") result = blacklistPayload();
  else if (method === "GET" && pathname === "/api/charon/settings") result = { settings, strategies: [{ id: "demo-momentum", name: "Demo Momentum", useLlm: false, dashboardDefaults: settings }], paperAccount: account };
  else if (method === "GET" && pathname === "/api/market/sol-price") result = { priceUsd: 178.42, usdIdrRate: 16800, priceIdr: Math.round(178.42 * 16800), fxSource: "synthetic-demo", source: "synthetic-demo", fetchedAt: at(1), stale: false };
  else if (method === "GET" && pathname === "/api/learning/tuner") result = buildMockTunerOverview(url.searchParams.get("scope") || "experiment");
  else if (method === "GET" && pathname === "/api/learning/lessons") result = lessons;
  else if (method === "GET" && pathname === "/api/learning/history") result = [{ id: 7, goalId: 1, strategyId: "demo-momentum", strategyVersion: "demo-v1", strategyHash: "demo-hash", experimentId: "demo-experiment-1", createdAtMs: Date.now() - 35 * 60_000, windowMs: 24 * 60 * 60_000, summary: learningPreview("24h").summary, lessons, engine: "statistical", fallbackReason: null }];
  else if (method === "GET" && pathname === "/api/learning/goals") result = learningGoals;
  else if (method === "GET" && pathname === "/api/learning/status") result = learningRuntime();
  else if (method === "GET" && pathname === "/api/learning/preview") {
    const goalId = Number(url.searchParams.get("goalId") || 0);
    const selectedGoal = learningGoals.find((goal) => goal.id === goalId) || learningGoals.find((goal) => goal.status === "active") || null;
    result = learningPreview(url.searchParams.get("window") || "24h", selectedGoal);
  }
  else if (method === "GET" && pathname === "/api/doctor/report") result = doctorReport;
  else if (method === "GET" && pathname === "/api/actions/capabilities") result = { demo: true, actions: [] };
  else if (method === "GET" && pathname === "/api/charon/capacity-blocked") result = { total: 0, signals: [], summary: { totalCapacityBlockedSignals: 0, capacityBlockedGoodSignals: 0, realEligibleButCapacityBlocked: 0, topCapacityBlockReasons: [] } };
  else if (method === "GET" && pathname === "/api/charon/journal") result = { entries: [], total: 0 };
  else if (method === "GET" && pathname === "/api/charon/paper/history/notes") result = { total: 0, notes: {} };
  else if (method === "GET" && pathname.includes("/api/charon/paper/history/") && pathname.endsWith("/note")) result = { tradeId: findId(pathname, "/history/"), note: "" };
  else if (method === "PATCH" && pathname.includes("/api/charon/paper/history/") && pathname.endsWith("/note")) result = { tradeId: findId(pathname, "/history/"), note: String(body.note || ""), pair: String(body.pair || ""), savedAt: at(0) };
  else if (method === "PATCH" && pathname === "/api/charon/settings") {
    settings = { ...settings, ...(body.settings as Record<string, unknown> || {}) };
    result = { settings, strategies: [{ id: "demo-momentum", name: "Demo Momentum", useLlm: false, dashboardDefaults: settings }], paperAccount: account };
  } else if (method === "POST" && pathname === "/api/charon/settings/reset") {
    result = { settings, strategies: [{ id: "demo-momentum", name: "Demo Momentum", useLlm: false, dashboardDefaults: settings }], paperAccount: account };
  } else if (method === "POST" && pathname === "/api/charon/actions/pause") {
    entriesEnabled = false;
    result = statusPayload();
  } else if (method === "POST" && pathname === "/api/charon/actions/resume") {
    entriesEnabled = true;
    result = statusPayload();
  } else if (method === "POST" && pathname === "/api/charon/actions/live-arm") {
    settings = { ...settings, ...(body.bypassPromotionGate != null ? { livePromotionGateBypass: Boolean(body.bypassPromotionGate) } : {}), ...(body.activateLiveMode ? { mode: "LIVE" } : {}) };
    result = { armed: true, mode: body.activateLiveMode ? "live" : "dry_run", livePromotionGateBypass: Boolean(settings.livePromotionGateBypass) };
  } else if (method === "POST" && pathname === "/api/charon/actions/live-disarm") {
    settings = { ...settings, mode: "DRY_RUN" };
    result = statusPayload();
  } else if (method === "POST" && pathname === "/api/charon/actions/live-gate-bypass") {
    settings = { ...settings, livePromotionGateBypass: Boolean(body.bypass) };
    result = { livePromotionGateBypass: Boolean(body.bypass), status: statusPayload() };
  } else if (method === "POST" && pathname === "/api/charon/actions/panic") {
    entriesEnabled = false;
    positions = positions.map((position) => position.status === "OPEN" ? { ...position, status: "CLOSED" as const, closedAt: at(0), exitReason: "DEMO_PANIC" } : position);
    result = statusPayload();
  } else if (method === "POST" && pathname === "/api/charon/actions/close") {
    const id = String(body.positionId || "");
    positions = positions.map((position) => position.id === id ? { ...position, status: "CLOSED" as const, closedAt: at(0), exitReason: String(body.reason || "MANUAL_CLOSE") } : position);
    result = positions.find((position) => position.id === id);
  } else if (method === "POST" && pathname === "/api/charon/actions/tp-sl") {
    const id = String(body.positionId || "");
    positions = positions.map((position) => position.id === id ? { ...position, tpPct: Number(body.tpPct ?? position.tpPct), slPct: Number(body.slPct ?? position.slPct) } : position);
    result = positions.find((position) => position.id === id);
  } else if (method === "POST" && pathname === "/api/charon/actions/refresh-positions") {
    result = { refreshed: positions.filter((position) => position.status === "OPEN").length, requested: positions.length, failed: [], updatedAt: at(0), positions };
  } else if (method === "POST" && pathname === "/api/charon/paper/reset") {
    positions = [];
    result = { ...account, currentBalanceSol: Number(body.initialBalanceSol || account.startingBalanceSol), totalEquitySol: Number(body.initialBalanceSol || account.startingBalanceSol), totalTrades: 0, openPositions: 0, closedPositions: 0, winTrades: 0, lossTrades: 0 };
  } else if (method === "POST" && pathname === "/api/charon/blacklist") {
    const entry = { id: Date.now(), ...body, source: "Manual", createdAt: at(0), updatedAt: at(0) };
    blacklistEntries = [entry, ...blacklistEntries];
    result = entry;
  } else if ((method === "POST" || method === "DELETE") && pathname.startsWith("/api/charon/blacklist/")) {
    const [rawId, action] = pathname.slice("/api/charon/blacklist/".length).split("/");
    const id = Number(rawId);
    if (method === "DELETE" || action === "unblock") blacklistEntries = blacklistEntries.filter((entry) => Number(entry.id) !== id);
    else blacklistEntries = blacklistEntries.map((entry) => Number(entry.id) === id ? { ...entry, status: action === "permanent" ? "permanent_blacklist" : action === "review" ? "manual_review" : "temporary_cooldown", updatedAt: at(0) } : entry);
    result = { id, action: action || "remove", removed: method === "DELETE" || action === "unblock" };
  } else if (method === "POST" && pathname === "/api/learning/goals") {
    const now = Date.now();
    const goal: MockLearningGoal = {
      id: Math.max(0, ...learningGoals.map((item) => item.id)) + 1,
      strategyId: "demo-momentum",
      strategyVersion: "demo-v1",
      strategyHash: "demo-hash",
      experimentId: "demo-experiment-1",
      title: String(body.title || "Untitled tuning goal"),
      hypothesis: String(body.hypothesis || "No hypothesis supplied"),
      changeSummary: String(body.changeSummary || "No change supplied"),
      baseline: body.baseline && typeof body.baseline === "object" ? body.baseline as Record<string, unknown> : {},
      target: body.target && typeof body.target === "object" ? body.target as Record<string, unknown> : {},
      status: "active",
      decision: "COLLECT_MORE_DATA",
      finalInsight: null,
      createdAtMs: now,
      updatedAtMs: now,
      closedAtMs: null,
    };
    learningGoals = [goal, ...learningGoals];
    result = goal;
  } else if (method === "POST" && /^\/api\/learning\/goals\/\d+\/update$/.test(pathname)) {
    const id = Number(pathname.split("/")[4]);
    learningGoals = learningGoals.map((goal) => goal.id === id ? {
      ...goal,
      status: body.status == null ? goal.status : String(body.status),
      decision: body.decision == null ? goal.decision : String(body.decision),
      finalInsight: body.finalInsight == null ? goal.finalInsight : String(body.finalInsight),
      updatedAtMs: Date.now(),
      closedAtMs: body.status === "completed" || body.status === "abandoned" ? Date.now() : goal.closedAtMs,
    } : goal);
    result = learningGoals.find((goal) => goal.id === id);
  } else if (method === "POST" && pathname === "/api/learning/tuner/apply") {
    const id = mockTuningNextId++;
    const changes = Array.isArray(body.changes) ? body.changes.map((c: Record<string, unknown>) => {
      const field = String(c.field || "");
      const prevVal = mockTunerExecProfile[field];
      const nextVal = c.recommendedValue as number | boolean;
      mockTunerExecProfile[field] = nextVal;
      mockActiveOverrides[field] = true;
      return { ...c, previousValue: prevVal, recommendedValue: nextVal };
    }) : [];
    const action = {
      id, createdAtMs: Date.now(), strategyId: "fast_strat", experimentId: "15dc61f7-107b-42a0-8166-3ce122c7a2b8",
      recommendationId: String(body.recommendationId || ""), title: String(body.title || ""), category: String(body.category || "TUNING"),
      status: "applied", changes, evidence: body.evidence || {}, beforeMetrics: { closedTrades: 99, winRate: 56.6, totalPnlSol: 0.4812 },
      afterMetrics: { closedTrades: 0, wins: 0, losses: 0, winRate: null, totalPnlSol: 0, avgPnlPct: null }, rolledBackAtMs: null, rollbackReason: null,
    };
    mockTuningHistory = [action, ...mockTuningHistory];
    result = { action, executionConfig: { ...mockTunerExecProfile } };
  } else if (method === "POST" && pathname.startsWith("/api/learning/tuner/rollback/")) {
    const id = Number(pathname.split("/").pop());
    const target = mockTuningHistory.find((a) => a.id === id);
    if (target && Array.isArray(target.changes)) {
      for (const c of target.changes as Array<Record<string, unknown>>) {
        const field = String(c.field || "");
        if (c.previousValue !== undefined) mockTunerExecProfile[field] = c.previousValue as number | boolean;
        delete mockActiveOverrides[field];
      }
      target.status = "rolled_back";
      target.rolledBackAtMs = Date.now();
      target.rollbackReason = String(body.reason || "OPERATOR_ROLLBACK");
    }
    result = { action: target, executionConfig: { ...mockTunerExecProfile } };
  } else if (method === "POST" && pathname === "/api/learning/tuner/dismiss") {
    const id = mockTuningNextId++;
    const action = {
      id, createdAtMs: Date.now(), strategyId: "fast_strat", experimentId: "15dc61f7-107b-42a0-8166-3ce122c7a2b8",
      recommendationId: String(body.recommendationId || ""), title: String(body.title || ""), category: String(body.category || "DISMISSED"),
      status: "dismissed", changes: [], evidence: {}, beforeMetrics: {}, afterMetrics: null, rolledBackAtMs: null, rollbackReason: null,
    };
    mockTuningHistory = [action, ...mockTuningHistory];
    result = action;
  } else if (method === "POST" && pathname.startsWith("/api/learning/tuner/restore/")) {
    const id = Number(pathname.split("/").pop());
    const target = mockTuningHistory.find((a) => a.id === id);
    mockTuningHistory = mockTuningHistory.filter((a) => a.id !== id);
    result = { restored: true, id, recommendationId: target?.recommendationId || "" };
  } else if (method === "POST" && pathname === "/api/learning/run") {
    result = { engine: "statistical", demo: true, goalId: Number(body.goalId || 0) };
  } else if (method === "POST" && pathname.includes("/api/learning/lessons/")) {
    const [rawId, action] = pathname.slice("/api/learning/lessons/".length).split("/");
    const id = Number(rawId);
    lessons = lessons.map((lesson) => lesson.id === id ? { ...lesson, status: action === "approve" ? "active" : "dismissed" } : lesson);
    result = action === "approve" ? { approved: id, status: "active" } : { dismissed: id };
  } else if (method === "POST" && pathname === "/api/doctor/real") result = { ...doctorReport, generatedAt: at(0) };
  else if (method === "POST" && pathname === "/api/actions") result = { demo: true, executed: false, action: body.action };
  else throw new Error(`Demo API route not implemented: ${method} ${pathname}`);

  return clone(result) as T;
}
