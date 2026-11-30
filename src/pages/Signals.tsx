import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  Eye,
  LoaderCircle,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  WifiOff,
  XCircle,
} from "lucide-react";
import { Badge, EmptyState, InfoPopover, PageIntro, Panel, ProgressBar, SearchBox, TokenMark } from "../components/ui";
import { type CharonSignal, useDashboardData } from "../lib/data";
import { clock, pct, text } from "../lib/format";

type FeedView = "actionable" | "scanner" | "decisions";
type Tone = "cyan" | "green" | "violet" | "amber" | "red";

const STAGE_COLOURS: Record<string, string> = {
  qualified: "#10b981",
  watchlist: "#f59e0b",
  monitor: "#64748b",
  entered: "#2563eb",
  rejected: "#ef4444",
};




const VIEW_OPTIONS: Array<{ id: FeedView; label: string }> = [
  { id: "actionable", label: "Peluang sekarang" },
  { id: "scanner", label: "Scanner sekarang" },
  { id: "decisions", label: "Keputusan run aktif" },
];

function isCandidateRejected(status?: string | null) {
  if (!status) return false;
  const s = String(status).toLowerCase();
  return (
    s === "filtered" ||
    s === "rejected" ||
    s === "stale_rejected" ||
    s === "paper_simulated_landing_failed" ||
    s === "execution_confirmation_rejected" ||
    s === "paper_pre_submit_rejected" ||
    s === "effective_entry_rejected" ||
    s.includes("rejected") ||
    s.includes("failed")
  );
}

function humanizeCandidateStatus(status?: string | null) {
  if (!status) return null;
  const s = String(status).toLowerCase();
  if (s === "position_opened" || s === "accepted") return "Diterima";
  if (isCandidateRejected(s)) return "Ditolak";
  if (s === "candidate" || s === "pending" || s === "watchlist") return "Menunggu";
  return status;
}

function lifecycle(signal: CharonSignal) {
  const candStatus = String(signal.candidateStatus || "").toLowerCase();
  const verdict = String(signal.verdict || "").toUpperCase();
  const status = String(signal.status || "").toLowerCase();
  const action = String(signal.action || "").toLowerCase();

  // Prioritize rejection / filtered statuses above verdict === "BUY"
  if (
    status === "rejected" ||
    verdict === "REJECT" ||
    verdict === "REJECTED" ||
    verdict === "BLOCK" ||
    verdict === "BLOCKED" ||
    isCandidateRejected(candStatus) ||
    action.includes("rejected") ||
    action.includes("failed") ||
    action === "entry_not_approved"
  ) {
    return "rejected";
  }

  if (candStatus === "position_opened" || verdict === "BUY" || status === "accepted") {
    return "entered";
  }
  if (candStatus === "candidate" || verdict === "WATCH" || status === "watchlist") {
    return "watchlist";
  }
  const value = String(signal.lifecycle || signal.status || "monitor").toLowerCase();
  if (value === "accepted") return "entered";
  if (value === "rejected") return "rejected";
  return STAGE_COLOURS[value] ? value : "monitor";
}

function summaryLifecycle(status: string) {
  const s = String(status || "").toLowerCase();
  if (s === "accepted" || s === "entered") return "entered";
  if (s === "rejected") return "rejected";
  return STAGE_COLOURS[s] ? s : "monitor";
}

function lifecycleLabel(value: string) {
  return ({
    qualified: "SIAP DITINJAU",
    watchlist: "MENUNGGU",
    monitor: "INFO AWAL",
    entered: "DITERIMA",
    rejected: "DITOLAK",
  } as Record<string, string>)[value] || "INFO AWAL";
}

function lifecycleDescription(value: string) {
  return ({
    qualified: "Kandidat lolos pemeriksaan awal dan layak ditinjau lebih lanjut.",
    watchlist: "Kandidat cukup menarik, tetapi masih menunggu konfirmasi yang lebih kuat.",
    monitor: "Temuan awal scanner. Belum menjadi rekomendasi entry.",
    entered: "Strategi menerima kandidat dan membuka posisi paper.",
    rejected: "Buka bagian alasan penolakan untuk melihat aturan yang tidak lolos.",
  } as Record<string, string>)[value] || "Status pemantauan scanner.";
}

function stageFilterLabel(value: string) {
  return ({
    qualified: "Siap ditinjau",
    watchlist: "Menunggu",
    monitor: "Info awal",
    entered: "Diterima",
    rejected: "Ditolak",
  } as Record<string, string>)[value] || value;
}

function lifecycleTone(value: string): Tone {
  if (value === "entered") return "green";
  if (value === "rejected") return "red";
  if (value === "watchlist") return "amber";
  if (value === "qualified") return "cyan";
  return "violet";
}

function isActionable(signal: CharonSignal) {
  return signal.actionable === true || ["qualified", "watchlist", "entered"].includes(lifecycle(signal));
}

function hasSignalScore(signal: CharonSignal) {
  const value = Number(signal.confidence ?? signal.score);
  return signal.channel === "decision" || Number.isFinite(value) && value > 0;
}

function relativeSignalTime(value: string | null | undefined) {
  if (!value) return "—";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "—";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

export function parseSignalSourceMeta(rawSource: unknown, rawRoute?: unknown): {
  provider: string;
  feed?: string;
  providerKey: "gmgn" | "pumpportal" | "dexscreener" | "jupiter" | "lumyn" | "default";
} {
  const s = String(rawSource || "").trim();
  const r = String(rawRoute || "").trim();
  const combined = `${s} ${r}`.toLowerCase();

  let provider = "Scanner";
  let providerKey: "gmgn" | "pumpportal" | "dexscreener" | "jupiter" | "lumyn" | "default" = "default";

  if (combined.includes("gmgn")) {
    provider = "GMGN";
    providerKey = "gmgn";
  } else if (combined.includes("pumpportal") || combined.includes("pump_portal") || combined.includes("pump")) {
    provider = "PumpPortal";
    providerKey = "pumpportal";
  } else if (combined.includes("dexscreener") || combined.includes("dex")) {
    provider = "DexScreener";
    providerKey = "dexscreener";
  } else if (combined.includes("jupiter")) {
    provider = "Jupiter";
    providerKey = "jupiter";
  } else if (
    combined.includes("lumyn") ||
    combined.includes("charon") ||
    combined.includes("scanner") ||
    combined.includes("decision") ||
    combined.includes("paper") ||
    combined.includes("rebound") ||
    combined.includes("fast_strat") ||
    combined.includes("trending watch")
  ) {
    provider = "Lumyn";
    providerKey = "lumyn";
  } else if (s) {
    const clean = s.replace(/[_]+/g, " ").trim();
    provider = clean.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 14);
  }

  let feed: string | undefined = undefined;
  if (combined.includes("market_rank") || combined.includes("trending")) {
    feed = "Trending";
  } else if (combined.includes("trenches")) {
    feed = "Trenches";
  } else if (combined.includes("graduated")) {
    feed = "Graduated";
  } else if (combined.includes("rebound")) {
    feed = "Rebound Radar";
  } else if (combined.includes("fast_strat")) {
    feed = "Fast Strat";
  } else if (combined.includes("decision")) {
    feed = "Strategi";
  } else if (combined.includes("paper")) {
    feed = "Paper Entry";
  } else if (combined.includes("scanner")) {
    feed = "Scanner";
  } else if (r && !["none", "null", "scanner", "default", "undefined"].includes(r.toLowerCase())) {
    const cleanR = r.replace(/[_]+/g, " ").trim();
    feed = cleanR.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 14);
  }

  if (feed && provider.toLowerCase() === feed.toLowerCase()) {
    feed = undefined;
  }

  return { provider, feed, providerKey };
}

const COMPACT_FEED_LABELS: Record<string, string> = {
  "Graduated": "Grad",
  "Rebound Radar": "Rebound",
  "Paper Entry": "Paper",
  "Trending": "Trend",
};

export function SignalSourceBadge({
  source,
  route,
  className = "",
  compact = false,
}: {
  source?: unknown;
  route?: unknown;
  className?: string;
  compact?: boolean;
}) {
  const { provider, feed, providerKey } = parseSignalSourceMeta(source, route);
  const displayFeed = feed ? (compact ? (COMPACT_FEED_LABELS[feed] || feed) : feed) : undefined;
  return (
    <span className={`signal-source-badge source-${providerKey} ${compact ? "is-compact" : ""} ${className}`} title={`Sumber: ${provider}${feed ? ` · ${feed}` : ""}`}>
      <span className="source-dot" aria-hidden="true" />
      <span className="source-provider-text">{provider}</span>
      {displayFeed ? (
        <>
          <span className="source-sep">/</span>
          <span className="source-feed-text">{displayFeed}</span>
        </>
      ) : null}
    </span>
  );
}

function humanizeSource(value: unknown, route?: unknown) {
  const { provider, feed } = parseSignalSourceMeta(value, route);
  return feed ? `${provider} · ${feed}` : provider;
}

function humanizeSignalType(value: unknown) {
  const raw = text(value, "Pantauan scanner");
  const labels: Record<string, string> = {
    scanner: "Pantauan scanner",
    trending: "Token trending",
    decision: "Keputusan strategi",
    watchlist: "Daftar pantau",
    accepted: "Diterima strategi",
    rejected: "Ditolak strategi",
  };
  return labels[raw.toLowerCase()] || raw.replace(/_/g, " ");
}

function humanizeSignalText(value: unknown, fallback = "Belum ada keterangan tambahan.") {
  const raw = text(value, fallback);
  const exact: Record<string, string> = {
    "risk filtered": "Tertahan oleh filter risiko.",
    "monitor scanner feed": "Pantau perkembangan dari feed scanner.",
    "keep on watchlist until stronger confirmation": "Tetap pantau sampai ada konfirmasi yang lebih kuat.",
    "monitor paper position": "Pantau posisi paper dan aturan keluar.",
    "review strategy filter": "Tinjau filter strategi yang menolak kandidat ini.",
    "no fee-claim confirmation at signal time": "Belum ada konfirmasi fee-claim saat signal terdeteksi.",
    "market feed tagged this token as unknown": "Feed pasar masih menandai token ini sebagai tidak dikenal.",
    "duplicate_open_token": "Token ini sudah memiliki posisi terbuka.",
    "liquidity: null < 0": "Data pasar Jupiter belum terindeks.",
    "max_open_positions": "Batas posisi terbuka sudah tercapai.",
    "entry_disabled": "Entry sedang dinonaktifkan.",
    "insufficient_paper_balance": "Saldo paper tidak cukup untuk membuka posisi.",
    "daily_loss_limit": "Batas kerugian harian sudah tercapai.",
    "paper_target_reached": "Target paper sudah tercapai.",
    "did not meet strategy filter criteria": "Tidak memenuhi aturan strategi aktif.",
    "pre_filter_missing_mint": "Alamat token belum tercatat.",
    "pre_filter_route_blocked": "Strategi aktif tidak mengizinkan sumber token ini.",
    "pre_filter_blacklist_blocked": "Token atau deployer masuk daftar blokir.",
    "pre_filter_signal_security_blocked": "Pemeriksaan keamanan menandai token atau penjualannya berisiko.",
    "pre_filter_future_source_timestamp": "Waktu dari sumber lebih baru daripada waktu pemeriksaan.",
    "pre_filter_source_stale": "Data signal sudah melewati batas usia.",
    "pre_filter_mcap_below_min": "Kapitalisasi pasar di bawah batas minimum strategi.",
    "pre_filter_mcap_above_max": "Kapitalisasi pasar di atas batas maksimum strategi.",
    "pre_filter_raw_metrics_outside_all_route_arms": "Metrik awal belum memenuhi syarat strategi untuk jalur ini.",
    "pre_filter_trenches_smart_degens_below_min": "Jumlah dompet smart degen belum mencapai batas minimum strategi.",
    "entry flow: buy/sell volume ratio unavailable": "Data perbandingan volume beli dan jual belum tersedia.",
    "entry flow: net buyers unavailable": "Data jumlah pembeli bersih belum tersedia.",
    "entry flow: swaps unavailable": "Data jumlah transaksi belum tersedia.",
    "source timestamp: missing explicit provider timestamp": "Sumber tidak memberikan waktu signal yang bisa diverifikasi.",
    "pumpportal graduation is not verified by a migration event": "Status kelulusan token belum dikonfirmasi oleh peristiwa migrasi.",
    "wash trading flagged": "Pola transaksi buatan terdeteksi.",
  };
  const direct = exact[raw.toLowerCase()];
  if (direct) return direct;

  if (/^liquidity market snapshot: exact-mint jupiter data required$/i.test(raw)) {
    return "Snapshot likuiditas: data pasar Jupiter belum lengkap.";
  }
  const providerTimeout = raw.match(/^provider failed:\s*(jupiterAsset|solPrice|gmgnToken|gmgnSecurity|jupiterHolders)\s*\((DEADLINE_EXPIRED|TIMEOUT)\)$/i);
  if (providerTimeout) {
    const target = providerTimeout[1].toLowerCase();
    if (target === "jupiterasset") return "Timeout cek data Jupiter.";
    if (target === "solprice") return "Timeout cek harga SOL.";
    if (target === "gmgntoken") return "Timeout cek data GMGN.";
    if (target === "gmgnsecurity") return "Timeout cek keamanan GMGN.";
    return "Timeout cek holder Jupiter.";
  }
  const providerError = raw.match(/^provider failed:\s*(jupiterAsset|solPrice|gmgnToken|gmgnSecurity|jupiterHolders)\s*\(([^)]+)\)$/i);
  if (providerError) {
    const target = providerError[1].toLowerCase();
    const status = providerError[2].replace(/_/g, " ");
    if (target === "jupiterasset") return `Gagal cek data Jupiter (${status}).`;
    if (target === "solprice") return `Gagal cek harga SOL (${status}).`;
    if (target === "gmgntoken") return `Gagal cek data GMGN (${status}).`;
    if (target === "gmgnsecurity") return `Gagal cek keamanan GMGN (${status}).`;
    return `Gagal cek holder Jupiter (${status}).`;
  }
  if (/^market price: positive authoritative price unavailable$/i.test(raw)) {
    return "Harga pasar terverifikasi belum tersedia.";
  }
  if (/^market cap: positive authoritative market cap unavailable$/i.test(raw)) {
    return "Data market cap terverifikasi belum tersedia.";
  }

  const metricLabel = (metric: string) => {
    const normalized = metric.toLowerCase().replace(/^(?:technical|gmgn|opsid)\s+/, "");
    if (/market\s*cap|mcap/.test(normalized)) return "Market cap";
    if (/liquidity/.test(normalized)) return "Likuiditas";
    if (/top\s*10.*holder|holder.*top\s*10/.test(normalized)) return "Porsi 10 holder teratas";
    if (/\btop1\b|top\s*1/.test(normalized)) return "Porsi holder terbesar";
    if (/fresh\s+wallet\s+rate/.test(normalized)) return "Proporsi wallet baru";
    if (/creatorcreatedcount|creator.*created.*count/.test(normalized)) return "Jumlah token yang dibuat creator";
    if (/buy.?volume.?ratio|buy.?sell.*ratio|volume.*ratio/.test(normalized)) return "Rasio volume beli/jual";
    if (/net buyers/.test(normalized)) return "Jumlah pembeli bersih";
    if (/\bswaps?\b/.test(normalized)) return "Jumlah transaksi";
    return metric.replace(/^(?:technical|gmgn|opsid)\s+/i, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ").trim();
  };
  const missingMetric = raw.match(/^(.+?)\s+(?:UNKNOWN(?:\s+or\s+missing)?|unavailable|missing)$/i);
  if (missingMetric) {
    return `${metricLabel(missingMetric[1])} belum tersedia; syarat strategi ini belum bisa divalidasi.`;
  }
  const comparison = raw.match(/^(.+?)\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))(%?)\s*(<=|>=|<|>)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))(%?)$/i);
  if (comparison) {
    const [, metric, actualRaw, actualPercent, operator, limitRaw, limitPercent] = comparison;
    const percentMetric = actualPercent === "%" || limitPercent === "%" || /\brate\b|top1|top\s*10\s+holder|fresh\s+wallet/i.test(metric);
    const currencyMetric = /market\s*cap|mcap|liquidity/i.test(metric);
    const formatValue = (value: string, explicitPercent: string) => {
      let number = Number(value);
      if (percentMetric && explicitPercent !== "%" && Math.abs(number) <= 1) number *= 100;
      const formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(number);
      return percentMetric ? `${formatted}%` : currencyMetric ? `$${formatted}` : formatted;
    };
    const actual = formatValue(actualRaw, actualPercent);
    const limit = formatValue(limitRaw, limitPercent);
    if (operator === "<") return `${metricLabel(metric)} ${actual}; di bawah batas minimum ${limit}.`;
    if (operator === ">") return `${metricLabel(metric)} ${actual}; di atas batas maksimum ${limit}.`;
    return `${metricLabel(metric)} ${actual}; tidak lolos aturan ${operator} ${limit}.`;
  }

  const ratioFailure = raw.match(/^entry flow: buy\/sell volume ratio ([\d.]+) < ([\d.]+)$/i);
  if (ratioFailure) return "Rasio volume beli/jual " + ratioFailure[1] + ", di bawah batas " + ratioFailure[2] + ".";
  const buyersFailure = raw.match(/^entry flow: net buyers ([\d.]+) < ([\d.]+)$/i);
  if (buyersFailure) return "Jumlah pembeli bersih " + buyersFailure[1] + ", di bawah minimum " + buyersFailure[2] + ".";
  const swapsFailure = raw.match(/^entry flow: swaps ([\d.]+) < ([\d.]+)$/i);
  if (swapsFailure) return "Jumlah transaksi " + swapsFailure[1] + ", di bawah minimum " + swapsFailure[2] + ".";
  const staleFailure = raw.match(/^source stale: (\d+)ms > (\d+)ms$/i);
  if (staleFailure) return "Data signal berumur " + staleFailure[1] + " ms, melewati batas " + staleFailure[2] + " ms.";
  const routeFailure = raw.match(/^route policy: .+ is blocked$/i);
  if (routeFailure) return "Strategi aktif tidak mengizinkan sumber token ini.";
  const incubationFailure = raw.match(/^pumpportal migration incubation: (\d+)ms < (\d+)ms$/i);
  if (incubationFailure) return "Token masih dalam masa tunggu setelah migrasi (" + incubationFailure[1] + " dari " + incubationFailure[2] + " ms).";
  const capacityFailure = raw.match(/^max_open_positions \((\d+)\/(\d+)\)$/i);
  if (capacityFailure) return "Batas posisi terbuka sudah penuh (" + capacityFailure[1] + "/" + capacityFailure[2] + ").";
  const riskScoreFailure = raw.match(/^strategy risk score: ([\d.]+) > ([\d.]+)$/i);
  if (riskScoreFailure) return "Skor risiko " + riskScoreFailure[1] + ", melewati batas strategi " + riskScoreFailure[2] + ".";

  return raw
    .replace(/liquidity:\s*null\s*<\s*0/gi, "Data pasar Jupiter belum terindeks")
    .replace(/liquidity market snapshot: exact-mint Jupiter data required/gi, "Snapshot likuiditas: data pasar Jupiter belum lengkap")
    .replace(/(\d+) source feeds? confirmed/gi, "Terkonfirmasi oleh $1 sumber")
    .replace(/Trending rank #(\d+)/gi, "Peringkat trending #$1")
    .replace(/Organic score ([\d.]+)\/100/gi, "Skor organik $1/100")
    .replace(/(\d+)m flow ([\d,.]+) buys? \/ ([\d,.]+) sells?/gi, "Arus $1 menit: $2 beli / $3 jual")
    .replace(/Liquidity \$/gi, "Likuiditas $")
    .replace(/^Signal liquidity$/i, "Likuiditas signal")
    .replace(/^Scanner caution$/i, "Caution scanner")
    .replace(/^Entry gate$/i, "Gate entry")
    .replace(/^Fresh candidate$/i, "Candidate fresh")
    .replace(/Organic score is below 60/gi, "Skor organik masih di bawah 60")
    .replace(/Scanner caution/gi, "Caution scanner")
    .replace(/signal liquidity/gi, "likuiditas signal")
    .replace(/scanner display threshold/gi, "ambang tampilan scanner")
    .replace(/entry gate/gi, "gate entry")
    .replace(/fresh candidate/gi, "candidate fresh")
    .replace(/Low liquidity/gi, "Likuiditas rendah")
    .replace(/Buy pressure is not dominant/gi, "Tekanan beli belum dominan")
    .replace(/maxOpenPositions/g, "batas posisi terbuka")
    .replace(/openPositions/g, "posisi terbuka")
    .replace(/reason:\s*/gi, "Alasan: ")
    .replace(/\bDUPLICATE_OPEN_TOKEN\b/g, "token sudah memiliki posisi terbuka")
    .replace(/_/g, " ");
}

function isGraduatedEvent(signal: CharonSignal) {
  return String(signal.kind || "").toLowerCase() === "graduated"
    || String(signal.action || "").toLowerCase() === "graduated";
}

function matchingCandidateRejection(signal: CharonSignal, decisions: CharonSignal[]) {
  const mint = String(signal.tokenAddress || signal.mint || "").trim().toLowerCase();
  const signalAt = signal.detectedAt ? Date.parse(signal.detectedAt) : NaN;
  if (!mint || !Number.isFinite(signalAt)) return null;

  return decisions
    .filter((candidate) => {
      const candidateMint = String(candidate.tokenAddress || candidate.mint || "").trim().toLowerCase();
      const candidateAt = candidate.detectedAt ? Date.parse(candidate.detectedAt) : NaN;
      return candidateMint === mint
        && candidate.source === "candidates"
        && candidate.kind === "candidate_filtered"
        && String(candidate.status || "").toLowerCase() === "rejected"
        && Number.isFinite(candidateAt)
        && Math.abs(candidateAt - signalAt) <= 120_000
        && (!signal.strategyId || !candidate.strategyId || signal.strategyId === candidate.strategyId);
    })
    .sort((left, right) => Math.abs(Date.parse(left.detectedAt || "") - signalAt)
      - Math.abs(Date.parse(right.detectedAt || "") - signalAt))[0] || null;
}

function signalRejectionReasons(signal: CharonSignal, relatedDecisions: CharonSignal[] = []): string[] {
  if (isGraduatedEvent(signal)) {
    const matchedDecision = matchingCandidateRejection(signal, relatedDecisions);
    return matchedDecision ? signalRejectionReasons(matchedDecision) : [];
  }
  const reasons: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown, splitList = false) => {
    if (typeof value !== "string" || reasons.length >= 5) return;
    const items = splitList ? value.split(/\s*[,;]\s*/) : [value];
    for (const item of items) {
      const reason = item.trim().replace(/^(?:failures|reason):\s*/i, "");
      const key = reason.toLowerCase();
      if (
        !reason
        || seen.has(key)
        || ["did not meet strategy filter criteria", "filter rejected", "no guardrail payload", "risk filtered", "entry_not_approved", "no_candidate_selected"].includes(key)
        || /^(?:strategy|verdict|action|score|mode|filter|openpositions|maxopenpositions):/i.test(reason)
        || /^(?:REJECT|REJECTED|BLOCK|BLOCKED|DECISION|BUY|WATCH|PASS)\s+(?:entry_not_approved|no_candidate_selected|entry_(?:rejected|skipped)_.*)$/i.test(reason)
      ) continue;
      seen.add(key);
      reasons.push(reason);
      if (reasons.length >= 5) return;
    }
  };

  if (signal.source === "candidates" || signal.kind === "candidate_filtered") {
    (signal.conditions || []).forEach((reason) => add(reason));
    if (!reasons.length) add(signal.rawReason, true);
    return reasons.slice(0, 5);
  }

  (signal.riskNotes || [])
    .filter((note) => /^failures:/i.test(note))
    .forEach((note) => add(note, true));
  const guardrailReason = (signal.riskNotes || []).find((note) => /^reason:/i.test(note));
  if (guardrailReason) {
    const reason = guardrailReason.replace(/^reason:\s*/i, "");
    const openPositions = (signal.riskNotes || []).find((note) => /^openPositions:\s*\d+$/i.test(note))?.match(/\d+$/)?.[0];
    const maxOpenPositions = (signal.riskNotes || []).find((note) => /^maxOpenPositions:\s*\d+$/i.test(note))?.match(/\d+$/)?.[0];
    add(reason.toUpperCase() === "MAX_OPEN_POSITIONS" && openPositions && maxOpenPositions
      ? "MAX_OPEN_POSITIONS (" + openPositions + "/" + maxOpenPositions + ")"
      : reason);
  }
  add(signal.rawReason);
  return reasons.slice(0, 5);
}

function viewCaption(view: FeedView) {
  if (view === "scanner") return "Menampilkan temuan scanner terbaru. INFO AWAL bukan instruksi beli, dan “Belum dinilai” bukan berarti skornya nol.";
  if (view === "decisions") return "Menampilkan keputusan sejak run aktif dimulai, maksimal 24 jam terakhir. History run lama tetap tersimpan, tetapi tidak dicampur di sini.";
  return "Menampilkan kandidat aktif yang sudah cukup kuat untuk dipantau atau ditinjau sekarang.";
}

const SIGNAL_HIGHLIGHT_MS = 1800;

type SignalIdentity = Pick<CharonSignal, "id" | "mint" | "tokenAddress" | "token">;

type LiveAdmissionState = {
  admitted: CharonSignal[];
  initialized: boolean;
  experimentId?: string | null;
};

const EMPTY_LIVE_ADMISSION: LiveAdmissionState = {
  admitted: [],
  initialized: false,
  experimentId: null,
};

function canonicalSignalKey(signal: SignalIdentity | null | undefined): string {
  if (!signal) return "";
  const mint = [signal.mint, signal.tokenAddress].find((value) => typeof value === "string" && value.trim().length > 0);
  if (mint) return `mint:${mint.trim()}`;
  if (typeof signal.id === "string" && signal.id.trim()) return `id:${signal.id.trim()}`;
  if (typeof signal.token === "string" && signal.token.trim()) return `token:${signal.token.trim().toLowerCase()}`;
  return "";
}

function uniqueLiveSignals(rows: CharonSignal[]) {
  const seen = new Set<string>();
  return rows.filter((signal) => {
    const key = canonicalSignalKey(signal);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function matchesSignalFilter(signal: CharonSignal, query: string, stage: string) {
  const haystack = [
    signal.token,
    signal.name,
    signal.pair,
    signal.tokenAddress,
    signal.reason,
    signal.source,
    ...(signal.conditions || []),
    ...(signal.riskNotes || []),
  ].join(" ").toLowerCase();
  return haystack.includes(query.toLowerCase()) && (stage === "all" || lifecycle(signal) === stage);
}

let globalLiveAdmission: LiveAdmissionState = EMPTY_LIVE_ADMISSION;

function reconcileLiveAdmission(previous: LiveAdmissionState, rows: CharonSignal[], experimentId?: string | null): LiveAdmissionState {
  if ((previous.experimentId && previous.experimentId !== experimentId) || (globalLiveAdmission.experimentId && globalLiveAdmission.experimentId !== experimentId)) {
    previous = EMPTY_LIVE_ADMISSION;
    globalLiveAdmission = EMPTY_LIVE_ADMISSION;
  }
  const current = (previous.initialized && previous.admitted.length > 0) ? previous : globalLiveAdmission;
  const liveRows = uniqueLiveSignals(rows);
  const byKey = new Map(liveRows.map((signal) => [canonicalSignalKey(signal), signal]));
  const admittedKeys = new Set<string>();
  const admitted = current.admitted.flatMap((signal) => {
    const key = canonicalSignalKey(signal);
    const fresh = byKey.get(key);
    if (!fresh || admittedKeys.has(key)) return [];
    admittedKeys.add(key);
    return [fresh];
  });

  const arrivals = liveRows.filter((signal) => {
    const key = canonicalSignalKey(signal);
    return !admittedKeys.has(key);
  });

  const nextAdmitted = !current.initialized ? liveRows : [...arrivals, ...admitted];

  const nextState: LiveAdmissionState = {
    admitted: nextAdmitted,
    initialized: true,
    experimentId: experimentId ?? null,
  };
  globalLiveAdmission = nextState;
  return nextState;
}

function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  return reducedMotion;
}

function SignalStatCard({ icon, label, value, detail, tone, helpTitle, children }: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail: ReactNode;
  tone: Tone;
  helpTitle: string;
  children: ReactNode;
}) {
  return (
    <Panel className={`stat-card signal-stat-card tone-${tone}`}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-body">
        <span className="eyebrow">{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
      <InfoPopover title={helpTitle}>{children}</InfoPopover>
    </Panel>
  );
}

function SignalTableSkeleton() {
  return (
    <div className="signal-table-skeleton" role="status" aria-label="Memuat data Signal">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="table-row signal-skeleton-row" key={index}>
          <span><i className="skeleton-avatar" /><i /></span>
          <span><i /><i /></span>
          <span><i /></span>
          <span><i /><i /></span>
          <span><i /><i /></span>
          <span><i /><i /></span>
        </div>
      ))}
    </div>
  );
}

function SignalDistributionSkeleton() {
  return (
    <div className="signal-distribution signal-distribution-skeleton" role="status" aria-label="Memuat sebaran Signal">
      <div className="signal-distribution-main">
        <span className="signal-skeleton-donut" />
        <div className="signal-skeleton-statuses">{Array.from({ length: 3 }, (_, index) => <i key={index} />)}</div>
      </div>
      <span className="signal-skeleton-insight" />
    </div>
  );
}

const SignalDonutChart = memo(function SignalDonutChart({
  distribution,
  total,
  supernova,
}: {
  distribution: Array<{ name: string; value: number }>;
  total: number;
  view?: FeedView;
  supernova?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const hasData = total > 0 && distribution.some((d) => d.value > 0);
  const chartData = useMemo(
    () => (total > 0 ? distribution.filter((d) => d.value > 0) : []),
    [distribution, total],
  );

  return (
    <div
      className={`signal-donut ${supernova ? "signal-donut-pulse" : ""}`}
      role="img"
      aria-label={`Grafik sebaran sinyal (${total} data)`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          {/* Subtle ghost track */}
          <Pie
            data={[{ value: 1 }]}
            dataKey="value"
            cx="50%"
            cy="50%"
            innerRadius={36}
            outerRadius={56}
            fill="var(--donut-track-fill, #F1F5F9)"
            stroke="var(--donut-track-stroke, #E2E8F0)"
            strokeWidth={1}
            isAnimationActive={false}
            pointerEvents="none"
          />

          {/* Active colored data slices */}
          {hasData ? (
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={36}
              outerRadius={56}
              paddingAngle={chartData.length > 1 ? 4 : 0}
              cornerRadius={chartData.length > 1 ? 4 : 0}
              stroke="var(--panel, #FFFFFF)"
              strokeWidth={2.5}
              isAnimationActive={!reducedMotion}
              animationDuration={350}
              animationEasing="ease-out"
            >
              {chartData.map((entry) => (
                <Cell
                  key={entry.name}
                  fill={STAGE_COLOURS[entry.name] || "#10b981"}
                />
              ))}
            </Pie>
          ) : null}

          {hasData ? (
            <Tooltip
              isAnimationActive={false}
              wrapperStyle={{ pointerEvents: "none", zIndex: 100 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const data = payload[0];
                const stage = String(data.name || "");
                const val = Number(data.value || 0);
                const percent = total ? Math.round((val / total) * 100) : 0;
                const color = STAGE_COLOURS[stage] || "#10b981";
                return (
                  <div className="signal-donut-tooltip">
                    <div className="signal-donut-tooltip-head">
                      <span
                        className="signal-donut-tooltip-dot"
                        style={{ background: color }}
                      />
                      <strong>{lifecycleLabel(stage)}</strong>
                    </div>
                    <div className="signal-donut-tooltip-divider" />
                    <div className="signal-donut-tooltip-body">
                      <span className="signal-donut-tooltip-val">
                        <b>{val}</b> <small>kandidat</small>
                      </span>
                      <span className="signal-donut-tooltip-pct" style={{ color }}>
                        {percent}%
                      </span>
                    </div>
                  </div>
                );
              }}
            />
          ) : null}
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
});




function SignalInspectorSkeleton() {
  return (
    <div className="signal-inspector signal-inspector-skeleton" role="status" aria-label="Memuat rincian Signal">
      <div className="signal-skeleton-title"><i /><span><b /><small /></span></div>
      <i className="signal-skeleton-mint" />
      <div className="signal-skeleton-metrics">{Array.from({ length: 3 }, (_, index) => <i key={index} />)}</div>
      <i className="signal-skeleton-section" />
      <div className="signal-skeleton-columns"><i /><i /></div>
    </div>
  );
}

export function SignalsPage() {
  const {
    signals,
    signalsLoading,
    signalsRefreshing,
    signalsError,
    signalsRefreshedAt,
    refresh,
  } = useDashboardData();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<FeedView>("scanner");
  const [stage, setStage] = useState("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const liveRows = signals?.signals || [];
  const recentDecisions = signals?.recentDecisions || [];
  const activity = signals?.activity;
  const entriesEnabled = activity?.entriesEnabled !== false;
  const scannerEnabled = activity?.scannerEnabled !== false;
  const initialLoading = signalsLoading && !signals;
  const unavailable = !signals && !initialLoading;
  const loadingValue = <span className="signal-stat-loading" aria-label="Memuat" />;

  const recentSummaryCounts = useMemo(() => (signals?.recentSummary?.items || []).reduce<Record<string, number>>((acc, item) => {
    acc[item.status] = Number(item.value || 0);
    return acc;
  }, {}), [signals?.recentSummary?.items]);
  const currentExperimentId = signals?.scope?.experimentId ?? null;
  const previousExperimentIdRef = useRef<string | null | undefined>(undefined);

  const [admission, setAdmission] = useState<LiveAdmissionState>(() => {
    if (globalLiveAdmission.initialized && globalLiveAdmission.admitted.length > 0) {
      return globalLiveAdmission;
    }
    return EMPTY_LIVE_ADMISSION;
  });

  useLayoutEffect(() => {
    if (!signals) return;
    if (previousExperimentIdRef.current !== undefined && previousExperimentIdRef.current !== currentExperimentId) {
      globalLiveAdmission = EMPTY_LIVE_ADMISSION;
      setAdmission(EMPTY_LIVE_ADMISSION);
      setSelectedKey(null);
    }
    previousExperimentIdRef.current = currentExperimentId;
    setAdmission((previous) => reconcileLiveAdmission(previous, liveRows, currentExperimentId));
  }, [currentExperimentId, liveRows, signals]);

  const admittedRows = admission.admitted;
  const actionable = useMemo(() => admittedRows.filter(isActionable), [admittedRows]);
  const scannerRows = admittedRows;
  const sourceFeedRows = useMemo(() => {
    if (view === "actionable") return actionable;
    if (view === "decisions") return recentDecisions;
    return scannerRows;
  }, [actionable, recentDecisions, scannerRows, view]);
  const stageOptions = view === "actionable"
    ? ["all", "qualified", "watchlist", "entered"]
    : view === "scanner"
      ? ["all", "qualified", "watchlist", "entered", "rejected", "monitor"]
      : ["all", "qualified", "watchlist", "entered", "rejected", "monitor"];
  const viewKey = `${view}-${stage}-${query}`;

  const tableRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const previousRowOffsets = useRef(new Map<string, number>());
  const activeAnimations = useRef(new Set<Animation>());
  const previousAdmittedKeys = useRef(new Set<string>());
  const pendingStructuralFlip = useRef<string | null>(null);
  const highlightedExpiry = useRef(new Map<string, number>());
  const [newlyArrivedIds, setNewlyArrivedIds] = useState<Set<string>>(() => new Set());
  const [supernovaPulse, setSupernovaPulse] = useState(false);

  const liveFeedRows = useMemo(() => view === "actionable" ? admittedRows.filter(isActionable) : admittedRows, [admittedRows, view]);
  const feedRows = useMemo(() => view === "decisions" ? recentDecisions : liveFeedRows, [liveFeedRows, recentDecisions, view]);
  const filtered = useMemo(() => feedRows.filter((signal) => matchesSignalFilter(signal, query, stage)), [feedRows, query, stage]);
  const sourceFiltered = useMemo(() => sourceFeedRows.filter((signal) => matchesSignalFilter(signal, query, stage)), [query, sourceFeedRows, stage]);
  const admissionPending = Boolean(signals && !admission.initialized);
  const selected = filtered.find((signal) => canonicalSignalKey(signal) === selectedKey) || filtered[0] || null;

  useLayoutEffect(() => {
    const currentKeys = new Set(admittedRows.map(canonicalSignalKey));
    const previousKeys = previousAdmittedKeys.current;
    const added = [...currentKeys].filter((key) => !previousKeys.has(key));
    const removed = [...previousKeys].filter((key) => !currentKeys.has(key));
    previousAdmittedKeys.current = currentKeys;
    removed.forEach((key) => highlightedExpiry.current.delete(key));

    if (reducedMotion || !previousKeys.size) {
      pendingStructuralFlip.current = null;
      highlightedExpiry.current.clear();
      setNewlyArrivedIds((previous) => previous.size ? new Set() : previous);
      return;
    }
    if (added.length || removed.length) pendingStructuralFlip.current = viewKey;
    if (added.length) {
      setSupernovaPulse(true);
      window.setTimeout(() => setSupernovaPulse(false), 950);
      const expiry = Date.now() + SIGNAL_HIGHLIGHT_MS;
      added.forEach((key) => highlightedExpiry.current.set(key, expiry));
      setNewlyArrivedIds((previous) => {
        const next = new Set(previous);
        added.forEach((key) => next.add(key));
        return next;
      });
    }
    if (removed.length) {
      setNewlyArrivedIds((previous) => {
        const next = new Set(previous);
        removed.forEach((key) => next.delete(key));
        return next.size === previous.size ? previous : next;
      });
    }
  }, [admittedRows, reducedMotion, viewKey]);

  const admittedKeySignature = useMemo(() => admittedRows.map(canonicalSignalKey).join("\u001f"), [admittedRows]);
  useLayoutEffect(() => {
    const liveTable = tableRef.current;
    if (!liveTable) return;
    const nextOffsets = new Map<string, number>();
    rowRefs.current.forEach((row, key) => nextOffsets.set(key, row.offsetTop));
    const previousOffsets = previousRowOffsets.current;
    const scrollTop = liveTable.scrollTop;
    const hasStructuralChange = pendingStructuralFlip.current === viewKey;
    const survivingRows = [...previousOffsets.entries()]
      .filter(([key]) => nextOffsets.has(key))
      .sort((a, b) => a[1] - b[1]);
    const anchor = survivingRows.find(([key, previous]) => {
      const row = rowRefs.current.get(key);
      return previous + (row?.offsetHeight || 0) > scrollTop;
    }) || survivingRows[survivingRows.length - 1];
    const anchorShift = anchor ? nextOffsets.get(anchor[0])! - anchor[1] : 0;
    const shouldAnchor = hasStructuralChange && scrollTop > 0 && Math.abs(anchorShift) > 1;
    if (shouldAnchor) liveTable.scrollTop = scrollTop + anchorShift;

    activeAnimations.current.forEach((animation) => animation.cancel());
    activeAnimations.current.clear();
    if (!reducedMotion && hasStructuralChange && !shouldAnchor) {
      rowRefs.current.forEach((row, key) => {
        const previous = previousOffsets.get(key);
        const current = nextOffsets.get(key);
        if (previous == null || current == null) return;
        const dy = previous - current;
        if (Math.abs(dy) < 1) return;
        const animation = row.animate(
          [
            { transform: `translateY(${dy}px)` },
            { transform: "translateY(0)" }
          ],
          {
            duration: 480,
            easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          }
        );
        activeAnimations.current.add(animation);
        animation.finished.then(() => activeAnimations.current.delete(animation)).catch(() => {});
      });
    }
    pendingStructuralFlip.current = null;
    previousRowOffsets.current = nextOffsets;
  }, [admittedKeySignature, reducedMotion, viewKey]);

  useEffect(() => () => {
    activeAnimations.current.forEach((animation) => animation.cancel());
    activeAnimations.current.clear();
  }, []);

  useEffect(() => {
    if (!newlyArrivedIds.size || reducedMotion) return;
    const nextExpiry = Math.min(...[...highlightedExpiry.current.values()]);
    const timer = window.setTimeout(() => {
      const now = Date.now();
      const expired = [...highlightedExpiry.current].filter(([, expiry]) => expiry <= now).map(([key]) => key);
      if (!expired.length) return;
      expired.forEach((key) => highlightedExpiry.current.delete(key));
      setNewlyArrivedIds((previous) => {
        const next = new Set(previous);
        expired.forEach((key) => next.delete(key));
        return next;
      });
    }, Math.max(0, nextExpiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [newlyArrivedIds, reducedMotion]);

  useLayoutEffect(() => {
    highlightedExpiry.current.clear();
    setNewlyArrivedIds((previous) => previous.size ? new Set() : previous);
  }, [viewKey]);

  const activeLivePool = admittedRows;

  const distribution = useMemo(() => {
    if (view === "decisions") {
      const summaryItems = signals?.recentSummary?.items || [];
      const relevantStages = ["entered", "rejected", "qualified", "watchlist", "monitor"];
      return relevantStages.map((stageName) => {
        const found = summaryItems.find((item) => summaryLifecycle(item.status) === stageName);
        const val = found ? Number(found.value || 0) : recentDecisions.filter((s) => lifecycle(s) === stageName).length;
        return { name: stageName, value: val };
      });
    }

    if (view === "scanner") {
      const relevantStages = ["entered", "watchlist", "monitor", "rejected"];
      return relevantStages.map((name) => ({
        name,
        value: activeLivePool.filter((signal) => lifecycle(signal) === name).length,
      }));
    }

    const relevantStages = ["qualified", "watchlist", "entered", "monitor"];
    return relevantStages.map((name) => ({
      name,
      value: activeLivePool.filter((signal) => lifecycle(signal) === name).length,
    }));
  }, [activeLivePool, recentDecisions, signals?.recentSummary?.items, view]);

  const distributionTotal = view === "decisions" ? distribution.reduce((sum, item) => sum + item.value, 0) : activeLivePool.length;
  const activityLabel = !scannerEnabled
    ? (entriesEnabled ? "SCANNER DIJEDA" : "ENTRY & SCANNER DIJEDA")
    : (entriesEnabled ? "ENTRY AKTIF" : "ENTRY DIJEDA");
  const changeView = (next: FeedView) => {
    setView(next);
    setStage("all");
    setSelectedKey(null);
  };

  return (
    <>
      <PageIntro title="Signal" description="Temuan scanner dan keputusan run aktif. Data sebelum reset tidak dicampur; ringkasan dibatasi maksimal 24 jam terakhir." />
      <div className="stat-grid four">
        <SignalStatCard icon={<Radio />} label="PELUANG SEKARANG" value={initialLoading ? loadingValue : unavailable ? "—" : actionable.length} detail={initialLoading ? "Mengambil kandidat terbaru…" : unavailable ? "Data belum tersambung" : "Kandidat aktif untuk dipantau"} tone="cyan" helpTitle="Apa itu Peluang Sekarang?">
          <p>Kandidat live yang berstatus <b>Siap Ditinjau</b> atau <b>Pantau</b>. Angka nol hanya berarti belum ada kandidat aktif pada saat ini.</p>
        </SignalStatCard>
        <SignalStatCard icon={<Eye />} label="TEMUAN SCANNER" value={initialLoading ? loadingValue : unavailable ? "—" : scannerRows.length} detail={initialLoading ? "Menyinkronkan feed scanner…" : unavailable ? "Menunggu respons API" : scannerEnabled ? "Feed scanner sedang aktif" : "Scanner sedang dijeda"} tone="violet" helpTitle="Apa itu Temuan Scanner?">
          <p>Token yang baru terdeteksi oleh sumber data. Ini adalah bahan pemantauan awal, bukan perintah beli dan belum tentu sudah memiliki skor strategi.</p>
        </SignalStatCard>
        <SignalStatCard icon={<CheckCircle2 />} label="ENTRY RUN AKTIF" value={initialLoading ? loadingValue : unavailable ? "—" : recentSummaryCounts.accepted || 0} detail={initialLoading ? "Menghitung riwayat entry…" : unavailable ? "Riwayat belum tersedia" : "Posisi paper yang dibuka"} tone="green" helpTitle="Apa itu Entry Run Aktif?">
          <p>Jumlah kandidat yang diterima strategi dan dibuka sebagai posisi paper sejak run aktif dimulai, maksimal 24 jam terakhir.</p>
        </SignalStatCard>
        <SignalStatCard icon={<XCircle />} label="DITOLAK RUN AKTIF" value={initialLoading ? loadingValue : unavailable ? "—" : recentSummaryCounts.rejected || 0} detail={initialLoading ? "Menghitung hasil filter…" : unavailable ? "Riwayat belum tersedia" : "Tidak lolos aturan strategi"} tone="red" helpTitle="Apa itu Ditolak Run Aktif?">
          <p>Jumlah kandidat yang tidak lolos filter atau batas risiko pada run aktif, maksimal 24 jam terakhir. Buka tab Keputusan run aktif untuk membaca alasannya.</p>
        </SignalStatCard>
      </div>

      <div className="signals-layout">
        <Panel
          title="PUSAT SIGNAL"
          icon={<Radio size={17} />}
          action={
            <div className="signal-heading-actions">
              {signalsRefreshing ? (
                <span className="signal-refresh-state"><LoaderCircle /> MEMPERBARUI</span>
              ) : null}
              <span className={`live-label ${entriesEnabled && scannerEnabled ? "" : "paused"}`}><i /> {activityLabel}</span>
              <InfoPopover title="Cara membaca menu Signal">
                <p>Urutannya adalah <b>Scanner → Peluang → Keputusan</b>. Temuan scanner belum tentu layak entry. Klik satu baris untuk melihat bukti, risiko, dan tindakan yang disarankan.</p>
              </InfoPopover>
            </div>
          }
          className="signal-stream"
        >
          <div className="stream-tools signal-stream-tools">
            <SearchBox value={query} onChange={setQuery} placeholder="Cari token, mint, alasan, atau risiko…" />
            <div className="segmented signal-view-tabs">
              {VIEW_OPTIONS.map((option) => <button key={option.id} className={view === option.id ? "active" : ""} onClick={() => changeView(option.id)}>{option.label}</button>)}
            </div>
            <div className="segmented status-tabs">
              {stageOptions.map((item) => (
                <button
                  key={item}
                  className={stage === item ? "active" : ""}
                  onClick={() => {
                    setStage(item);
                  }}
                >
                  {item === "all" ? "Semua" : stageFilterLabel(item)}
                </button>
              ))}
            </div>
          </div>
          {signalsError && signals ? <div className="signal-stale-banner"><WifiOff /><span><b>Pembaruan terakhir gagal.</b> Data sebelumnya tetap ditampilkan{signalsRefreshedAt ? ` · terakhir berhasil ${relativeSignalTime(signalsRefreshedAt.toISOString()).toLowerCase()}` : ""}.</span><button type="button" onClick={() => void refresh()}><RefreshCw /> Coba lagi</button></div> : null}
          <div className="signal-feed-caption"><ShieldAlert size={13} /><span>{viewCaption(view)}</span></div>
          <div className="data-table signals-table" ref={tableRef}>
            <div className="table-row table-head"><span>Token / sumber</span><span>Tahap</span><span>Skor</span><span>Kenapa muncul</span><span>Langkah berikutnya</span><span>Waktu</span></div>
            {initialLoading || admissionPending ? <SignalTableSkeleton /> : (() => {
              let incomingCounter = 0;
              return filtered.map((signal) => {
                const confidence = Number(signal.confidence ?? signal.score ?? 0);
                const scored = hasSignalScore(signal);
                const signalStage = lifecycle(signal);
                const evidence = signal.conditions || [];
                const tokenKey = canonicalSignalKey(signal);
                const isNewlyArrived = newlyArrivedIds.has(tokenKey);
                const staggerIndex = isNewlyArrived ? Math.min(incomingCounter++, 7) : 0;
                return (
                  <button
                    key={tokenKey}
                    ref={(row) => {
                      if (row) rowRefs.current.set(tokenKey, row);
                      else rowRefs.current.delete(tokenKey);
                    }}
                    style={{ "--stagger-i": staggerIndex } as React.CSSProperties}
                    className={`table-row signal-row ${isNewlyArrived ? "signal-row-incoming" : ""} ${selected && canonicalSignalKey(selected) === tokenKey ? "selected" : ""}`}
                    onClick={() => setSelectedKey(tokenKey)}
                  >
                    <span className="token-cell">
                    <TokenMark name={signal.name || signal.token} logo={signal.tokenLogoUrl || signal.logoUrl} seed={signal.tokenAddress || signal.mint} mint={signal.tokenAddress || signal.mint} />
                    <span>
                      <b>
                        {signal.pair || signal.name || signal.token}
                        {isNewlyArrived ? <span className="signal-new-badge">BARU</span> : null}
                      </b>
                      <SignalSourceBadge source={signal.source} route={signal.route} compact />
                    </span>
                  </span>
                  <span className="signal-stage">
                    <Badge tone={lifecycleTone(signalStage)}>{lifecycleLabel(signalStage)}</Badge>
                    <small>
                      {signal.candidateStatus
                        ? humanizeCandidateStatus(signal.candidateStatus)
                        : humanizeSignalType(signal.channel === "decision" ? "decision" : signal.signalType || signal.kind)}
                    </small>
                  </span>
                  {scored
                    ? <span className="confidence-cell"><b>{Math.round(confidence)}%</b><ProgressBar value={confidence} tone={confidence >= 75 ? "green" : confidence >= 60 ? "cyan" : "red"} /></span>
                    : <span className="confidence-cell unscored"><b>Belum dinilai</b><small>Temuan awal</small></span>}
                  <span className="signal-evidence"><b>{humanizeSignalText(evidence[0], humanizeSignalText(signal.reason))}</b><small>{humanizeSignalText(evidence[1], signal.channel === "decision" ? humanizeSource(signal.strategyName) : "Klik untuk melihat seluruh konteks")}</small></span>
                  <span className="signal-action">{humanizeSignalText(signal.suggestedAction || signal.action, "Pantau perkembangan signal.")}</span>
                  <span className="signal-time"><b>{relativeSignalTime(signal.detectedAt)}</b><small>{clock(signal.detectedAt)} WIB</small></span>
                </button>
              );
            });
          })()}
            {!initialLoading && !admissionPending && !filtered.length ? (
              <SignalEmpty
                loading={false}
                view={view}
                entriesEnabled={entriesEnabled}
                scannerEnabled={scannerEnabled}
                lastScannerAt={activity?.lastScannerAt || null}
                lastDecisionAt={activity?.lastDecisionAt || null}
                hasSourceRows={sourceFeedRows.length > 0}
                hasScannerRows={scannerRows.length > 0}
                hasDecisionRows={recentDecisions.length > 0}
                onChangeView={changeView}
                error={signalsError}
                onRetry={() => void refresh()}
              />
            ) : null}
          </div>
          {filtered.length > 5 ? (
            <div className="signals-mobile-note">
              <span>Scroll daftar untuk melihat semua {filtered.length} signal</span>
            </div>
          ) : null}
        </Panel>

        <div className="signals-side">
          <Panel
            title={view === "decisions" ? "RINGKASAN RUN AKTIF" : "SEBARAN SAAT INI"}
            className="feed-distribution-panel"
            icon={<Target size={17} />}
            action={<InfoPopover title="Arti sebaran status"><p>Grafik menunjukkan komposisi data pada tab yang sedang dibuka. <b>Info Awal</b> adalah temuan mentah, <b>Pantau</b> menunggu konfirmasi, dan <b>Siap Ditinjau</b> sudah lolos pemeriksaan awal.</p></InfoPopover>}
          >
            {initialLoading || admissionPending ? <SignalDistributionSkeleton /> : distribution.length ? (
              <div className="signal-distribution">
                <div className="signal-distribution-subcard">
                  <div className="signal-subcard-item">
                    <small>{view === "decisions" ? "TOTAL KEPUTUSAN RUN AKTIF" : "TOTAL SIGNAL LIVE"}</small>
                    <div className="signal-subcard-val">
                      <strong className="signal-counter" aria-live="polite">{String(distributionTotal).split("").map((digit, index) => <span key={`${distributionTotal}-${index}-${digit}`}>{digit}</span>)}</strong>
                      <span>{view === "decisions" ? "keputusan tercatat" : "kandidat dalam radar"}</span>
                    </div>
                  </div>
                  <span className="signal-live-chip"><i /> aktif</span>
                </div>

                <div className="signal-distribution-main">
                  <SignalDonutChart distribution={distribution} total={distributionTotal} view={view} supernova={supernovaPulse} />
                  <div className="signal-status-list">
                    {distribution.map((entry) => {
                      const percent = distributionTotal ? entry.value / distributionTotal * 100 : 0;
                      const isZero = entry.value === 0;
                      return (
                        <div className={`signal-status-item ${isZero ? "status-empty" : ""}`} key={entry.name}>
                          <div>
                            <span>
                              <i style={{ background: STAGE_COLOURS[entry.name], boxShadow: isZero ? "none" : `0 0 8px ${STAGE_COLOURS[entry.name]}66` }} />
                              <em>{lifecycleLabel(entry.name)}</em>
                            </span>
                            <b>{entry.value}<small>{pct(percent)}</small></b>
                          </div>
                          <span className="signal-status-track">
                            <i style={{ width: `${Math.max(isZero ? 0 : 3, percent)}%`, background: STAGE_COLOURS[entry.name], opacity: isZero ? 0.25 : 1 }} />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : <EmptyState title={signalsError ? "Sebaran belum dapat dimuat" : "Belum ada data pada tab ini"} detail={signalsError ? "Coba lagi untuk mengambil ringkasan terbaru." : view === "decisions" ? "Keputusan strategi akan dirangkum di sini." : "Coba buka Scanner sekarang untuk melihat temuan awal."} />}
          </Panel>
          <Panel
            title="RINCIAN SIGNAL"
            className="signal-inspector-panel"
            icon={<Sparkles size={17} />}
            action={selected ? <div className="signal-heading-actions"><Badge tone={lifecycleTone(lifecycle(selected))}>{lifecycleLabel(lifecycle(selected))}</Badge><InfoPopover title={lifecycleLabel(lifecycle(selected))}><p>{lifecycleDescription(lifecycle(selected))}</p></InfoPopover></div> : null}
          >
            {initialLoading || admissionPending ? <SignalInspectorSkeleton /> : selected ? <SignalInspector signal={selected} relatedDecisions={recentDecisions} /> : <SignalInspectorEmpty entriesEnabled={entriesEnabled} scannerEnabled={scannerEnabled} lastDecisionAt={activity?.lastDecisionAt || null} />}
          </Panel>
        </div>
      </div>
    </>
  );
}

function SignalEmpty({
  loading,
  view,
  entriesEnabled,
  scannerEnabled,
  lastScannerAt,
  lastDecisionAt,
  hasSourceRows,
  hasScannerRows,
  hasDecisionRows,
  onChangeView,
  error,
  onRetry,
}: {
  loading: boolean;
  view: FeedView;
  entriesEnabled: boolean;
  scannerEnabled: boolean;
  lastScannerAt: string | null;
  lastDecisionAt: string | null;
  hasSourceRows: boolean;
  hasScannerRows: boolean;
  hasDecisionRows: boolean;
  onChangeView: (view: FeedView) => void;
  error: string | null;
  onRetry: () => void;
}) {
  if (loading) return <EmptyState loading />;
  if (error) {
    return <div className="signal-empty-state signal-load-error"><WifiOff size={23} /><strong>Data Signal belum berhasil dimuat</strong><span>{error}</span><button type="button" onClick={onRetry}><RefreshCw size={13} /> Coba lagi sekarang</button><small>Dashboard juga akan mencoba ulang secara otomatis.</small></div>;
  }
  if (hasSourceRows) {
    return <div className="signal-empty-state"><Search size={23} /><strong>Tidak ada data yang cocok</strong><span>Ubah kata pencarian atau pilih status “Semua” untuk menampilkan data pada tab ini.</span></div>;
  }
  if (view === "decisions") return (
    <div className="signal-empty-state"><Clock3 size={23} /><strong>Belum ada keputusan pada run aktif</strong><span>Saat strategi menilai kandidat, hasil entry dan penolakannya akan disimpan di sini.</span>{hasScannerRows ? <button type="button" onClick={() => onChangeView("scanner")}>Lihat scanner sekarang</button> : null}</div>
  );
  if (view === "actionable" && (hasScannerRows || hasDecisionRows)) return (
    <div className="signal-empty-state"><Search size={23} /><strong>Belum ada peluang aktif</strong><span>Ini bukan berarti scanner kosong. Kandidat saat ini masih berupa informasi awal atau sudah masuk riwayat keputusan.</span><div>{hasScannerRows ? <button type="button" onClick={() => onChangeView("scanner")}>Lihat temuan scanner</button> : null}{hasDecisionRows ? <button type="button" onClick={() => onChangeView("decisions")}>Buka keputusan run aktif</button> : null}</div></div>
  );
  const paused = !entriesEnabled || !scannerEnabled;
  const detail = paused
    ? !entriesEnabled && !scannerEnabled
      ? "Entry baru dan scanner sedang dijeda. Riwayat keputusan tetap tersedia."
      : !entriesEnabled
        ? "Entry baru sedang dijeda, tetapi scanner masih dapat mengumpulkan informasi."
        : "Scanner sedang dijeda, jadi belum ada temuan baru."
    : "Belum ada temuan baru. Data signal live hanya disimpan beberapa menit agar informasi lama tidak terlihat seperti peluang baru.";
  const lastActivity = lastScannerAt || lastDecisionAt;
  return <div className="signal-empty-state"><Search size={23} /><strong>{paused ? "Pencarian baru sedang dijeda" : "Belum ada signal live"}</strong><span>{detail}</span>{lastActivity ? <small>Aktivitas terakhir: {clock(lastActivity)} WIB</small> : null}{hasDecisionRows ? <button type="button" onClick={() => onChangeView("decisions")}>Buka keputusan run aktif</button> : null}{paused ? <a href="#/settings">Buka Pengaturan</a> : null}</div>;
}

function SignalInspectorEmpty({ entriesEnabled, scannerEnabled, lastDecisionAt }: { entriesEnabled: boolean; scannerEnabled: boolean; lastDecisionAt: string | null }) {
  const paused = !entriesEnabled || !scannerEnabled;
  return <div className="signal-inspector-empty"><Sparkles size={22} /><strong>{paused ? "Entry dijeda, bukan data hilang" : "Pilih satu signal"}</strong><span>{paused ? "Gunakan Keputusan run aktif untuk melihat keputusan pada run ini, atau buka Pengaturan saat ingin menyalakan entry lagi." : "Klik satu baris untuk membaca alasan kemunculan, bukti yang terlihat, risiko, dan langkah berikutnya."}</span>{lastDecisionAt ? <small>Keputusan terakhir: {clock(lastDecisionAt)} WIB</small> : null}{paused ? <a href="#/settings">Buka Pengaturan</a> : null}</div>;
}

function SignalInspector({ signal, relatedDecisions = [] }: { signal: CharonSignal; relatedDecisions?: CharonSignal[] }) {
  const [copied, setCopied] = useState(false);
  const confidence = Number(signal.confidence ?? signal.score ?? 0);
  const scored = hasSignalScore(signal);
  const conditions = signal.conditions || [];
  const risks = signal.riskNotes || [];
  const facts = signal.scoreBreakdown || [];
  const rejected = lifecycle(signal) === "rejected";
  const linkedRejection = isGraduatedEvent(signal) ? matchingCandidateRejection(signal, relatedDecisions) : null;
  const rejectionSource = linkedRejection || signal;
  const rejectionReasons = signalRejectionReasons(rejectionSource, relatedDecisions);
  const mint = signal.tokenAddress || signal.mint || "";
  const chartUrl = mint ? `https://jup.ag/tokens/${encodeURIComponent(mint)}` : "";
  const dexscreenerUrl = mint ? `https://dexscreener.com/solana/${encodeURIComponent(mint)}` : "";

  const copyMint = async () => {
    if (!mint) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(mint);
      } else {
        const input = document.createElement("textarea");
        input.value = mint;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        input.remove();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="signal-inspector">
      <div className="selected-signal-title">
        <TokenMark name={signal.name || signal.token} logo={signal.tokenLogoUrl || signal.logoUrl} seed={mint} mint={mint} />
        <div>
          <strong>{signal.pair || signal.name || signal.token}</strong>
          <div className="signal-inspector-source-row">
            <SignalSourceBadge source={signal.source} route={signal.route} />
            <span className="signal-inspector-stage-tag">
              {signal.candidateStatus ? `Evaluasi: ${humanizeCandidateStatus(signal.candidateStatus)}` : humanizeSignalType(signal.channel === "decision" ? "decision" : signal.signalType || signal.kind)}
            </span>
          </div>
        </div>
      </div>
      {mint ? <div className="signal-mint-row"><span><small>Mint token</small><code>{mint}</code></span><button type="button" className={copied ? "copied" : undefined} onClick={copyMint} aria-label="Salin mint token">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Tersalin" : "Salin"}</button></div> : null}
      <div className="signal-metrics">
        <div><span>Skor strategi</span>{scored ? <><strong className={confidence >= 75 ? "text-positive" : "text-cyan"}>{Math.round(confidence)}%</strong><ProgressBar value={confidence} tone={confidence >= 75 ? "green" : confidence >= 60 ? "cyan" : "red"} /></> : <><strong className="signal-unscored-value">Belum dinilai</strong><small>Masih temuan awal</small></>}</div>
        <div><span>Status</span><strong>{lifecycleLabel(lifecycle(signal))}</strong><small>{lifecycleDescription(lifecycle(signal))}</small></div>
        <div><span>Terdeteksi</span><strong>{relativeSignalTime(signal.detectedAt)}</strong><small>{clock(signal.detectedAt)} WIB</small></div>
      </div>
      {facts.length ? <section className="signal-snapshot"><b>Ringkasan angka</b><div>{facts.map((fact, index) => <span key={`${fact.label}-${index}`}><small>{humanizeSignalText(fact.label, fact.label)}</small><strong>{humanizeSignalText(fact.value, fact.value)}</strong></span>)}</div></section> : null}
      {rejected ? (
        <section className="signal-rejection-reasons">
          <div className="signal-rejection-heading"><Badge tone="red">DITOLAK</Badge><b>Kenapa token ditolak?</b>{rejectionSource.strategyName ? <small>Strategi: {rejectionSource.strategyName}</small> : null}</div>
          {rejectionReasons.length ? (
            <ul className="signal-rejection-list">
              {rejectionReasons.map((reason, index) => <li key={index}><XCircle size={14} /><span>{humanizeSignalText(reason, reason)}</span></li>)}
            </ul>
          ) : <p className="signal-rejection-empty">{isGraduatedEvent(signal)
            ? "Event graduated hanya menandai migrasi token; catatan kegagalan strategi yang cocok tidak ditemukan."
            : "Rincian aturan yang gagal belum tersimpan pada catatan keputusan ini."}</p>}
        </section>
      ) : <section><b>Alasan utama</b><p>{humanizeSignalText(signal.reason)}</p></section>}
      {!rejected ? <div className="inspector-columns">
        <section><b>Bukti yang terlihat</b>{conditions.length ? conditions.map((condition, index) => <p key={`${condition}-${index}`} className="check-line"><CheckCircle2 size={13} />{humanizeSignalText(condition)}</p>) : <p>Belum ada bukti tambahan dari sumber data.</p>}</section>
        <section><b>Catatan risiko</b>{risks.length ? risks.map((risk, index) => <p key={`${risk}-${index}`} className="risk-line"><ShieldAlert size={13} />{humanizeSignalText(risk)}</p>) : <p>Belum ada catatan risiko khusus.</p>}</section>
      </div> : null}
      <section className="suggested-action">
        <b>Langkah berikutnya</b>
        <p>{humanizeSignalText(signal.suggestedAction || signal.action, "Pantau perkembangan dan tunggu keputusan strategi.")}</p>
        <div className="signal-action-links">
          {chartUrl ? <a href={chartUrl} target="_blank" rel="noreferrer">Jup Chart <ExternalLink size={12} /></a> : null}
          {dexscreenerUrl ? <a href={dexscreenerUrl} target="_blank" rel="noreferrer">DexScreener <ExternalLink size={12} /></a> : null}
        </div>
      </section>
    </div>
  );
}
