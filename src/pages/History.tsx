import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Clock3,
  Download,
  Eye,
  EyeOff,
  FileChartColumn,
  History,
  Info,
  MoreVertical,
  RefreshCw,
  Search,
  TrendingUp,
  TrendingDown,
  X,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, EmptyState, PageIntro, Panel, REDUCED_MOTION, TokenMark } from "../components/ui";
import { agentApi, dashboardApiUrl, dashboardFetch, type PaperPosition, useDashboardData } from "../lib/data";
import { clock, compact, duration, pct, relativeDate, sol, text, usd } from "../lib/format";

type HistoryFilter = "all" | "loss" | "win" | "runner";
type ChartRange = "weekly" | "daily" | "12h" | "4h" | "1h";
type CaptureScope = "month" | "date";
type TokenPnlFormat = "usd" | "sol" | "pct" | "sol_pct" | "usd_sol" | "usd_pct";

const PAGE_SIZE = 6;

function getPaginationRange(current: number, total: number): (number | "dots")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i);
  }

  if (current <= 3) {
    return [0, 1, 2, 3, 4, "dots", total - 1];
  }

  if (current >= total - 4) {
    return [0, "dots", total - 5, total - 4, total - 3, total - 2, total - 1];
  }

  return [0, "dots", current - 1, current, current + 1, "dots", total - 1];
}

function outcome(position: PaperPosition) {
  if (position.pnlSol > 0) return "win";
  if (position.pnlSol < 0) return "loss";
  return "even";
}

function getOverallAthMcap(position: PaperPosition) {
  const values = [
    position.highWaterMcap,
    position.openHighWaterMcap,
    position.postCloseObservedAthMcap,
    position.entryMcap,
    position.exitMcap,
    position.currentMcap,
  ].map((v) => Number(v || 0)).filter((v) => v > 0);
  return values.length ? Math.max(...values) : 0;
}

function isRunnerMiss(position: PaperPosition) {
  const entryMcap = Number(position.entryMcap || 0);
  const exitMcap = Number(position.exitMcap || 0);
  const postCloseAthMcap = Number(position.postCloseObservedAthMcap || 0);
  const postClosePumpPct = Number(position.postClosePumpPct || 0);

  // Calculate actual pump AFTER exit (above exit price/mcap)
  const postClosePumpVsExit = exitMcap > 0 && postCloseAthMcap > exitMcap
    ? ((postCloseAthMcap / exitMcap) - 1) * 100
    : Math.max(0, postClosePumpPct);

  // Calculate peak PnL reached after exit relative to entry
  const postClosePnlVsEntry = entryMcap > 0 && postCloseAthMcap > 0
    ? ((postCloseAthMcap / entryMcap) - 1) * 100
    : 0;

  // Token pumped 25%+ AFTER we exited AND reached at least 25%+ profit relative to entry
  return postClosePumpVsExit >= 25 && postClosePnlVsEntry >= 25;
}

function closedTime(position: PaperPosition) {
  return new Date(position.closedAt || 0).getTime();
}

function closedLabel(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "Asia/Jakarta" });
}

function mcap(value: number | null | undefined) {
  return value ? `$${compact(value)}` : "—";
}

function pnlClass(value: unknown) {
  const amount = Number(value || 0);
  return amount > 0 ? "text-positive" : amount < 0 ? "text-negative" : "";
}

function shortenStrategy(name: string | null | undefined) {
  if (!name) return "—";
  return name
    .replace(/Microcap Evolve/gi, "M-Evolve")
    .replace(/Pump\.fun/gi, "PF")
    .replace(/GMGN/gi, "GMGN")
    .replace(/Trailing/gi, "Trl")
    .replace(/Minute/gi, "Min");
}

function firstPositive(...values: Array<number | null | undefined>) {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function readableExitReason(value: string | null | undefined) {
  return text(value, "Unknown")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function exitReasonLabel(value: string | null | undefined) {
  const reason = String(value || "").trim().toUpperCase();
  if (/MANUAL|DISCORD/.test(reason)) return "Manual";
  if (/MAX[_\s-]*HOLD|TIMEOUT/.test(reason)) return "Timeout";
  if (reason === "SL") return "Hard SL";
  if (reason === "TP") return "Fixed TP";
  if (reason === "TRAILING_STOP") return "Trailing SL";
  if (reason === "TRAILING_TP") return "Trailing TP";
  if (reason === "PROFIT_PROTECT") return "Profit protect";
  return readableExitReason(value);
}

function elapsedLabel(milliseconds: number | null) {
  if (milliseconds == null || !Number.isFinite(milliseconds) || milliseconds < 0) return "—";
  if (milliseconds < 1_000) return "<1s";
  if (milliseconds < 60_000) return `${(milliseconds / 1_000).toFixed(milliseconds < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(milliseconds / 60_000);
  const seconds = Math.round((milliseconds % 60_000) / 1_000);
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function downloadFile(contents: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function HistoryPage() {
  const { positions, summary, solPrice, loading, status } = useDashboardData();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [page, setPage] = useState(0);
  const [currency, setCurrency] = useState<"sol" | "usd">("sol");
  const [range, setRange] = useState<ChartRange>("weekly");
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [activeMenuPosition, setActiveMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const [inspectTrade, setInspectTrade] = useState<PaperPosition | null>(null);
  const [inspectNote, setInspectNote] = useState("");
  const [inspectNoteState, setInspectNoteState] = useState<"idle" | "loading" | "saving" | "saved" | "error">("idle");
  const [showRecentActivityModal, setShowRecentActivityModal] = useState(false);
  const [showTopPerformersModal, setShowTopPerformersModal] = useState(false);
  const [showAllHistoryModal, setShowAllHistoryModal] = useState(false);
  const [pnlCardOpen, setPnlCardOpen] = useState(false);
  const [pnlCardPosition, setPnlCardPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [captureFormat, setCaptureFormat] = useState<"usd" | "sol" | "pct" | "both">("both");
  const [pnlConcept, setPnlConcept] = useState<"cumulative" | "avg" | "real_daily">("cumulative");
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const now = new Date();
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [customDate, setCustomDate] = useState(now.toISOString().slice(0, 10));

  useEffect(() => {
    const handleDocumentClick = () => {
      setActiveMenu(null);
      setActiveMenuPosition(null);
      setPnlCardOpen(false);
      setPnlCardPosition(null);
    };
    document.addEventListener("click", handleDocumentClick);
    return () => {
      document.removeEventListener("click", handleDocumentClick);
    };
  }, []);

  useEffect(() => {
    if (!inspectTrade) return;
    let cancelled = false;
    setInspectNote("");
    setInspectNoteState("loading");
    void agentApi.tradeNote(inspectTrade.id)
      .then((saved) => {
        if (cancelled) return;
        setInspectNote(saved.note || "");
        setInspectNoteState("idle");
      })
      .catch(() => {
        if (!cancelled) setInspectNoteState("error");
      });
    return () => { cancelled = true; };
  }, [inspectTrade?.id]);

  useEffect(() => {
    if (!inspectTrade) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInspectTrade(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [inspectTrade]);

  useEffect(() => {
    const closeFloatingMenu = () => {
      setActiveMenu(null);
      setActiveMenuPosition(null);
      setPnlCardOpen(false);
      setPnlCardPosition(null);
    };
    window.addEventListener("resize", closeFloatingMenu);
    window.addEventListener("scroll", closeFloatingMenu, true);
    return () => {
      window.removeEventListener("resize", closeFloatingMenu);
      window.removeEventListener("scroll", closeFloatingMenu, true);
    };
  }, []);

  const handlePrevMonth = () => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const prevDate = new Date(year, month - 2, 1);
    setSelectedMonth(`${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const nextDate = new Date(year, month, 1);
    setSelectedMonth(`${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`);
  };

  const getMonthLabel = (mStr: string) => {
    const [year, month] = mStr.split("-").map(Number);
    const d = new Date(year, month - 1, 1);
    return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  };

  const buildPnlCardUrl = (scope: CaptureScope) => {
    const params = new URLSearchParams({
      status: "closed",
      format: captureFormat,
      concept: pnlConcept,
      result: "all",
    });
    if (solPrice?.priceUsd) params.set("solUsd", String(solPrice.priceUsd));
    if (scope === "month") params.set("month", selectedMonth);
    if (scope === "date") params.set("date", customDate);
    return dashboardApiUrl(`/api/charon/paper/pnl-card?${params.toString()}`);
  };

  const downloadPnlPng = async (scope: CaptureScope) => {
    setDownloadBusy(true);
    setCaptureError(null);
    try {
      const response = await dashboardFetch(buildPnlCardUrl(scope), { headers: { accept: "image/png" } });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || `PnL export failed (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = scope === "month"
        ? `lumyn-monthly-pnl-${selectedMonth}.png`
        : `lumyn-daily-pnl-${customDate}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (error) {
      setCaptureError(error instanceof Error ? error.message : "Unable to export PnL card");
    } finally {
      setDownloadBusy(false);
    }
  };

  const closed = useMemo(() => (positions?.positions || [])
    .filter((position) => position.status.toUpperCase() === "CLOSED")
    .sort((a, b) => closedTime(b) - closedTime(a)), [positions]);

  const filtered = useMemo(() => closed.filter((position) => {
    const haystack = `${position.name} ${position.strategyName || position.strategy || ""} ${position.exitReason || ""}`.toLowerCase();
    const matchesQuery = haystack.includes(query.toLowerCase());
    const matchesFilter = filter === "all" || (filter === "runner" ? isRunnerMiss(position) : outcome(position) === filter);
    return matchesQuery && matchesFilter;
  }), [closed, filter, query]);

  const rows = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const activePosition = rows.find((position) => position.id === activeMenu) || null;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const wins = closed.filter((position) => position.pnlSol > 0);
  const totalRealized = Number(summary?.realizedPnlSol || 0);
  const avgPnlSol = closed.length ? totalRealized / closed.length : 0;
  const avgPnlPct = closed.length ? closed.reduce((total, position) => total + Number(position.pnlPct || 0), 0) / closed.length : 0;
  const sortedAscending = [...closed].reverse();
  const cumulative = sortedAscending.reduce<Array<{ label: string; value: number }>>((points, position, index) => {
    points.push({ label: `W${index + 1}`, value: (points.at(-1)?.value || 0) + Number(position.pnlSol || 0) });
    return points;
  }, []);
  const rangeSize: Record<ChartRange, number> = { weekly: 28, daily: 22, "12h": 18, "4h": 12, "1h": 8 };
  const chartData = cumulative.slice(-rangeSize[range]).map((point, index) => ({ ...point, label: `W${index + 1}` }));
  const chartValues = chartData.map((point) => point.value);
  const chartMin = chartValues.length ? Math.min(...chartValues) : 0;
  const chartMax = chartValues.length ? Math.max(...chartValues) : 1;
  const chartPad = Math.max((chartMax - chartMin) * .08, .0001);
  const topPairs = [...closed].sort((a, b) => b.pnlSol - a.pnlSol).slice(0, 5);
  const maxTopPnl = Math.max(...topPairs.map((position) => Math.max(0, position.pnlSol)), .0001);

  const changeFilter = (next: HistoryFilter) => {
    setFilter(next);
    setPage(0);
  };

  const closeActiveMenu = () => {
    setActiveMenu(null);
    setActiveMenuPosition(null);
  };

  const openTradeInspect = (position: PaperPosition) => {
    closeActiveMenu();
    setInspectTrade(position);
  };

  const saveInspectNote = async () => {
    if (!inspectTrade || inspectNoteState === "saving") return;
    setInspectNoteState("saving");
    try {
      const saved = await agentApi.saveTradeNote(inspectTrade.id, inspectNote, inspectTrade.name);
      setInspectNote(saved.note || "");
      setInspectNoteState("saved");
    } catch {
      setInspectNoteState("error");
    }
  };

  const downloadTokenPnlPng = async (position: PaperPosition, format: TokenPnlFormat) => {
    closeActiveMenu();
    try {
      const params = new URLSearchParams({ positionId: String(position.id), format });
      if (solPrice?.priceUsd) params.set("solUsd", String(solPrice.priceUsd));
      const response = await dashboardFetch(dashboardApiUrl(`/api/charon/paper/pnl-card?${params.toString()}`), { headers: { accept: "image/png" } });
      if (!response.ok) throw new Error("Failed to fetch token PnL card image.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `token-pnl-${position.name || "token"}-${format}-${position.id}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to export token PnL card");
    }
  };

  const exportCsv = (source: PaperPosition[]) => {
    const header = ["Pair", "Strategy", "Entry MCap", "Exit MCap", "PnL SOL", "PnL %", "MAE %", "Duration Minutes", "ATH MCap", "Exit Reason", "Closed At", "Result"];
    const csv = [header, ...source.map((position) => [
      position.name,
      position.strategyName || position.strategy || position.entryMethod || "",
      position.entryMcap || "",
      position.exitMcap || position.currentMcap || "",
      position.pnlSol,
      position.pnlPct,
      position.maxAdverseExcursionPct || "",
      position.holdMinutes || 0,
      getOverallAthMcap(position) || "",
      position.exitReason || "",
      position.closedAt || "",
      outcome(position).toUpperCase(),
    ])].map((line) => line.map((item) => `"${String(item).replaceAll('"', '""')}"`).join(",")).join("\n");

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timeStr = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

    const activeStratName = status?.strategy?.kind || status?.strategy?.id;
    const sourceStrats = Array.from(
      new Set(source.map((p) => p.strategyName || p.strategy || p.entryMethod).filter(Boolean))
    );

    const rawStratName = (sourceStrats.length === 1 && sourceStrats[0])
      ? sourceStrats[0]
      : (activeStratName || (sourceStrats.length > 0 ? sourceStrats[0] : "lumyn-history"));

    const cleanStratName = String(rawStratName)
      .trim()
      .replace(/[/\\?%*:|"<>]/g, "")
      .replace(/\s+/g, "-");

    const filename = `${cleanStratName}_${dateStr}_${timeStr}.csv`;
    downloadFile(csv, filename, "text/csv");
  };

  const exportReport = () => {
    const escapeHtml = (str: unknown) => String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

    const generatedAt = new Date().toLocaleString("en-GB", { timeZone: "Asia/Jakarta" });
    const winCount = closed.filter((p) => p.pnlSol > 0).length;
    const lossCount = closed.filter((p) => p.pnlSol < 0).length;
    const winRate = closed.length ? (winCount / closed.length) * 100 : 0;

    const rowsHtml = closed.map((position, index) => {
      const tone = position.pnlSol > 0 ? "win" : position.pnlSol < 0 ? "loss" : "flat";
      const ath = position.postCloseObservedAthMcap || position.highWaterMcap || 0;
      return `<tr>
        <td>${index + 1}</td>
        <td><strong>${escapeHtml(position.name)}</strong><small>${escapeHtml(position.tokenAddress || position.ca || "")}</small></td>
        <td>${escapeHtml(position.strategyName || position.strategy || position.entryMethod || "—")}</td>
        <td>${escapeHtml(mcap(position.entryMcap))}</td>
        <td>${escapeHtml(mcap(position.exitMcap || position.currentMcap))}</td>
        <td>${escapeHtml(mcap(ath))}</td>
        <td class="${tone}"><strong>${escapeHtml(sol(position.pnlSol, true))}</strong><small>${escapeHtml(pct(position.pnlPct, true))}</small></td>
        <td>${position.holdMinutes ? `${position.holdMinutes}m` : "—"}</td>
        <td>${escapeHtml(closedLabel(position.closedAt))}</td>
        <td><span class="badge ${tone}">${outcome(position).toUpperCase()}</span></td>
        <td>${escapeHtml(readableExitReason(position.exitReason))}</td>
      </tr>`;
    }).join("\n");

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lumyn Trade History Report</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root {
      color-scheme: dark;
      --bg: #070c14;
      --panel: #0d1522;
      --panel-border: rgba(148, 163, 184, 0.15);
      --text-main: #f1f5f9;
      --text-muted: #94a3b8;
      --green: #10b981;
      --green-bg: rgba(16, 185, 129, 0.12);
      --red: #f43f5e;
      --red-bg: rgba(244, 63, 94, 0.12);
      --cyan: #38bdf8;
      --cyan-bg: rgba(56, 189, 248, 0.12);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 24px;
      background: var(--bg);
      color: var(--text-main);
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      line-height: 1.5;
    }
    .container { max-width: 1320px; margin: 0 auto; }
    header {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      border: 1px solid var(--panel-border);
      padding: 24px 28px;
      border-radius: 16px;
      margin-bottom: 20px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3);
    }
    .brand { font-size: 12px; font-weight: 800; letter-spacing: 0.1em; color: var(--cyan); text-transform: uppercase; margin-bottom: 4px; }
    h1 { margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.02em; }
    .sub { color: var(--text-muted); margin-top: 6px; font-size: 13px; font-weight: 500; }
    
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 24px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--panel-border);
      border-radius: 14px;
      padding: 16px;
    }
    .card .label { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.05em; margin-bottom: 6px; }
    .card .val { font-size: 22px; font-weight: 800; color: var(--text-main); }
    .card .val.win { color: var(--green); }
    .card .val.loss { color: var(--red); }
    .card .subval { font-size: 12px; color: var(--text-muted); margin-top: 2px; font-weight: 500; }

    .table-container {
      background: var(--panel);
      border: 1px solid var(--panel-border);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 10px 30px -10px rgba(0,0,0,0.5);
    }
    table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
    th, td { padding: 14px 16px; border-bottom: 1px solid rgba(148, 163, 184, 0.08); }
    th {
      background: rgba(15, 23, 42, 0.6);
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: rgba(255, 255, 255, 0.02); }
    small { display: block; color: var(--text-muted); font-size: 11px; margin-top: 2px; font-weight: 400; font-family: monospace; }
    .win { color: var(--green); }
    .loss { color: var(--red); }
    .flat { color: var(--cyan); }
    .badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .badge.win { background: var(--green-bg); color: var(--green); }
    .badge.loss { background: var(--red-bg); color: var(--red); }
    .badge.flat { background: var(--cyan-bg); color: var(--cyan); }
    footer {
      margin-top: 24px;
      text-align: center;
      color: var(--text-muted);
      font-size: 12px;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">LUMYN AI TRADING AGENT</div>
      <h1>Trade History Report</h1>
      <div class="sub">Generated: ${escapeHtml(generatedAt)} · Total Closed Positions: ${closed.length}</div>
    </header>

    <div class="summary-grid">
      <div class="card">
        <div class="label">Total Closed</div>
        <div class="val">${closed.length}</div>
        <div class="subval">Trades</div>
      </div>
      <div class="card">
        <div class="label">Win / Loss</div>
        <div class="val">${winCount} / ${lossCount}</div>
        <div class="subval">Trades</div>
      </div>
      <div class="card">
        <div class="label">Win Rate</div>
        <div class="val">${winRate.toFixed(1)}%</div>
        <div class="subval">Overall</div>
      </div>
      <div class="card">
        <div class="label">Total Realized PnL</div>
        <div class="val ${totalRealized >= 0 ? "win" : "loss"}">${escapeHtml(sol(totalRealized, true))}</div>
        <div class="subval">SOL</div>
      </div>
      <div class="card">
        <div class="label">Average PnL</div>
        <div class="val ${avgPnlSol >= 0 ? "win" : "loss"}">${escapeHtml(sol(avgPnlSol, true))}</div>
        <div class="subval">${escapeHtml(pct(avgPnlPct, true))} per trade</div>
      </div>
    </div>

    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Pair / CA</th>
            <th>Strategy</th>
            <th>Entry MCap</th>
            <th>Exit MCap</th>
            <th>ATH MCap</th>
            <th>PnL</th>
            <th>Duration</th>
            <th>Closed Date</th>
            <th>Result</th>
            <th>Exit Reason</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="11" style="text-align:center; padding: 32px; color: var(--text-muted);">No closed trades found.</td></tr>'}
        </tbody>
      </table>
    </div>

    <footer>
      Generated from Lumyn Trading Agent Dashboard · ${escapeHtml(generatedAt)} UTC+7
    </footer>
  </div>
</body>
</html>`;

    downloadFile(html, `lumyn-readable-report-${new Date().toISOString().slice(0, 10)}.html`, "text/html");
  };

  return (
    <>
      <PageIntro kicker="AI TRADING AGENT" title="Trade History" description="Closed positions, realized P&L, and performance analytics." />

      <div className="history-dashboard-top">
        <Panel className="history-ledger-panel" title="TRADE HISTORY" icon={<History size={17} />}>
          <div className="history-toolbar">
            <div className="history-filter-tabs">
              {(["all", "loss", "win", "runner"] as HistoryFilter[]).map((item) => (
                <button key={item} className={filter === item ? "active" : ""} onClick={() => changeFilter(item)}>{item === "runner" ? "Runner Miss" : item}</button>
              ))}
              <div className="pnl-card-container" onClick={(event) => event.stopPropagation()}>
                <button className={`pnl-card-jump ${pnlCardOpen ? "active" : ""}`} aria-expanded={pnlCardOpen} onClick={(event) => {
                  setCaptureError(null);
                  if (pnlCardOpen) {
                    setPnlCardOpen(false);
                    setPnlCardPosition(null);
                    return;
                  }
                  const rect = event.currentTarget.getBoundingClientRect();
                  const width = Math.min(360, window.innerWidth - 24);
                  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
                  const top = rect.bottom + 8;
                  setPnlCardPosition({
                    top,
                    left,
                    maxHeight: Math.max(240, window.innerHeight - top - 12),
                  });
                  setPnlCardOpen(true);
                }}>
                  <FileChartColumn />PnL Card
                </button>
                {pnlCardOpen && pnlCardPosition ? createPortal(
                  <div
                    className="pnl-card-popover pnl-card-popover-portal"
                    role="dialog"
                    aria-label="PnL card export options"
                    style={pnlCardPosition}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="popover-section">
                      <span className="popover-section-label">Capture Format</span>
                      <div className="popover-tabs">
                        {(["usd", "sol", "pct", "both"] as const).map((format) => (
                          <button key={format} className={captureFormat === format ? "active" : ""} onClick={() => setCaptureFormat(format)}>
                            {format === "usd" ? "USD Only" : format === "sol" ? "SOL Only" : format === "pct" ? "% Only" : "USD & %"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">PnL Concept</span>
                      <div className="concept-grid">
                        {([
                          ["cumulative", "Cumulative %", "Total PnL periode"],
                          ["avg", "Avg %", "Rata-rata trade"],
                          ["real_daily", "Real Daily %", "PnL relatif ke modal"],
                        ] as const).map(([value, title, description]) => (
                          <button key={value} className={`concept-card ${pnlConcept === value ? "active" : ""}`} onClick={() => setPnlConcept(value)}>
                            <span className="concept-title">{title}</span><small className="concept-desc">{description}</small>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">Capture Month</span>
                      <div className="month-picker-row">
                        <button className="month-nav-btn" onClick={handlePrevMonth} aria-label="Previous month"><ChevronLeft /></button>
                        <strong className="month-display-label">{getMonthLabel(selectedMonth)}<small>Calendar PNG</small></strong>
                        <button className="month-nav-btn" onClick={handleNextMonth} aria-label="Next month"><ChevronRight /></button>
                      </div>
                      <button className="popover-action-btn popover-action-btn--general" disabled={downloadBusy} onClick={() => void downloadPnlPng("month")}>
                        {downloadBusy ? "Preparing PNG…" : "Capture Monthly PnL"}<small>{getMonthLabel(selectedMonth)} · {pnlConcept === "cumulative" ? "cumulative" : pnlConcept === "avg" ? "average" : "real daily"}</small>
                      </button>
                    </div>

                    <div className="popover-section">
                      <span className="popover-section-label">Custom Date</span>
                      <input type="date" value={customDate} onChange={(event) => setCustomDate(event.target.value)} className="popover-date-input" />
                      <button className="popover-action-btn" disabled={downloadBusy} onClick={() => void downloadPnlPng("date")}>
                        {downloadBusy ? "Preparing PNG…" : "Capture Custom Date"}<small>{customDate || "Select a date"}</small>
                      </button>
                    </div>

                    {captureError ? <p className="pnl-card-popover-error">{captureError}</p> : null}
                  </div>,
                  document.body,
                ) : null}
              </div>
            </div>
            <label className="history-search"><Search /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder="Search pair or strategy…" /></label>
            <div className="history-toolbar-actions">
              <button className="history-report" onClick={() => setShowAllHistoryModal(true)}><Eye />View All<br />Ledger</button>
              <button className="history-export" onClick={() => exportCsv(filtered)}><Download />Export Filtered<br />CSV</button>
              <button className="history-export" onClick={() => exportCsv(closed)}><Download />Export All<br />CSV</button>
              <button className="history-report" onClick={exportReport}><ArrowDownToLine />Readable<br />Report</button>
            </div>
          </div>

          <div className="data-table history-ledger-table">
            <div className="table-row table-head"><span>PAIR</span><span>STRATEGY</span><span>ENTRY MCAP</span><span>EXIT MCAP</span><span>PNL (SOL)</span><span>MAE</span><span>DURATION</span><span>ATH MCAP</span><span>CLOSED AT</span><span>RESULT</span><span /></div>
            {rows.map((position) => (
              <div className="table-row" key={position.id}>
                <span className="token-cell"><TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} /><b title={position.name}>{position.name}</b></span>
                <span title={text(position.strategyName || position.strategy || position.entryMethod)} className="strategy-cell">{shortenStrategy(position.strategyName || position.strategy || position.entryMethod)}</span>
                <span><b>{mcap(position.entryMcap)}</b><small>{position.entryMcap ? `$${Math.round(position.entryMcap).toLocaleString("en-US")} USD` : "—"}</small></span>
                <span><b>{mcap(position.exitMcap || position.currentMcap)}</b><small>{position.exitMcap || position.currentMcap ? `$${Math.round(Number(position.exitMcap || position.currentMcap)).toLocaleString("en-US")} USD` : "—"}</small></span>
                <span className={pnlClass(position.pnlSol)}><b>{sol(position.pnlSol, true)}</b><small>{usd(position.pnlSol, solPrice?.priceUsd)} · {pct(position.pnlPct, true)}</small></span>
                <span><b className={Number(position.maxAdverseExcursionPct || 0) <= -15 ? "text-negative" : ""}>{pct(position.maxAdverseExcursionPct)}</b><small>max drawdown</small></span>
                <span><b>{duration(position.holdMinutes)}</b></span>
                <span><b>{mcap(getOverallAthMcap(position))}</b><small>{getOverallAthMcap(position) ? `$${Math.round(Number(getOverallAthMcap(position))).toLocaleString("en-US")} USD` : "—"}</small></span>
                <span><b>{closedLabel(position.closedAt)}</b><small>{relativeDate(position.closedAt)}</small></span>
                <span><Badge tone={position.pnlSol > 0 ? "green" : position.pnlSol < 0 ? "red" : "neutral"}>{outcome(position).toUpperCase()}</Badge></span>
                <span>
                  <div className="history-menu-container">
                    <button className="history-more" aria-label={`Actions for ${position.name}`} onClick={(event) => {
                      event.stopPropagation();
                      if (activeMenu === position.id) {
                        closeActiveMenu();
                        return;
                      }
                      const anchor = event.currentTarget.getBoundingClientRect();
                      setActiveMenu(position.id);
                      setActiveMenuPosition({
                        top: Math.max(12, Math.min(anchor.top - 7, window.innerHeight - 198)),
                        left: Math.max(12, anchor.left - 246),
                      });
                    }}><MoreVertical /></button>
                  </div>
                </span>
              </div>
            ))}
            {!rows.length ? <EmptyState loading={loading} title="No matching closed trades" /> : null}
          </div>

          <div className="history-pagination">
            <span>Showing {filtered.length ? page * PAGE_SIZE + 1 : 0} to {Math.min(filtered.length, (page + 1) * PAGE_SIZE)} of {filtered.length} paper trades</span>
            <div>
              <button disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft /></button>
              {getPaginationRange(page, pageCount).map((item, index) => {
                if (item === "dots") {
                  return <i key={`dots-${index}`}>…</i>;
                }
                return (
                  <button
                    key={item}
                    className={page === item ? "active" : ""}
                    onClick={() => setPage(item)}
                  >
                    {item + 1}
                  </button>
                );
              })}
              <button disabled={page >= pageCount - 1} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}><ChevronRight /></button>
              <button
                type="button"
                className="pagination-view-all-btn"
                onClick={() => setShowAllHistoryModal(true)}
              >
                View All ({closed.length}) ↗
              </button>
            </div>
          </div>
        </Panel>

        <Panel className="history-summary-panel" title="HISTORY SUMMARY" icon={<CalendarDays size={17} />}>
          <div className="history-summary-grid">
            <div><span>Total Closed Trades</span><strong>{summary?.closedCount || closed.length}</strong><small>{positions?.total || 0} total paper</small></div>
            <div><span>Win Rate</span><strong className="text-positive">{pct(summary?.winRatePct)}</strong><small>{summary?.winCount || wins.length} wins</small></div>
            <div><span>Avg PnL per Trade</span><strong className={pnlClass(avgPnlSol)}>{sol(avgPnlSol, true)}</strong><small className={pnlClass(avgPnlSol)}>{usd(avgPnlSol, solPrice?.priceUsd)} · {pct(avgPnlPct, true)}</small></div>
            <div><span>Best Trade</span><strong className={pnlClass(summary?.bestPosition?.pnlSol)}>{summary?.bestPosition ? pct(summary.bestPosition.pnlPct, true) : "—"}</strong><small>{summary?.bestPosition?.name || "No trades"} · <i className={pnlClass(summary?.bestPosition?.pnlSol)}>{summary?.bestPosition ? sol(summary.bestPosition.pnlSol, true) : "—"}</i></small></div>
            <div><span>Worst Trade</span><strong className={pnlClass(summary?.worstPosition?.pnlSol)}>{summary?.worstPosition ? pct(summary.worstPosition.pnlPct, true) : "—"}</strong><small>{summary?.worstPosition?.name || "No trades"} · <i className={pnlClass(summary?.worstPosition?.pnlSol)}>{summary?.worstPosition ? sol(summary.worstPosition.pnlSol, true) : "—"}</i></small></div>
            <div><span>Trading Costs</span><strong className="text-cyan">+0 SOL</strong><small>$0.00</small></div>
          </div>

          <div className="history-realized-card" id="realized-summary">
            <div className="realized-card-head"><span>TOTAL REALIZED PNL</span><div><button className={currency === "sol" ? "active" : ""} onClick={() => setCurrency("sol")}>SOL</button><button className={currency === "usd" ? "active" : ""} onClick={() => setCurrency("usd")}>USD</button></div><small>Avg trade <b className={avgPnlPct >= 0 ? "text-positive" : "text-negative"}>{pct(avgPnlPct, true)}</b><em>{closed.length} closed</em></small></div>
            <div className="realized-value"><strong className={pnlClass(totalRealized)}>{currency === "sol" ? sol(totalRealized, true) : usd(totalRealized, solPrice?.priceUsd)}</strong>{totalRealized !== 0 ? <Badge tone={totalRealized > 0 ? "green" : "red"}>{totalRealized > 0 ? "+ PROFIT" : "LOSS"}</Badge> : null}</div>
            <span className="recent-exits-label">RECENT EXITS</span>
            <div className="history-mini-bars">
              {(() => {
                const exits = closed.slice(0, 20).reverse();
                const maxAbsPct = Math.max(...exits.map((p) => Math.abs(p.pnlPct || 0)), 1);
                return exits.map((position) => {
                  const heightPct = Math.max(15, Math.min(100, Math.sqrt(Math.abs(position.pnlPct || 0) / maxAbsPct) * 100));
                  const isWin = position.pnlSol >= 0;
                  const pnlSolText = sol(position.pnlSol, true);
                  const pnlPctText = pct(position.pnlPct, true);
                  const tokenName = position.name || 'Token';
                  const dateLabel = closedLabel(position.closedAt);
                  return (
                    <div key={position.id} className="mini-bar-col">
                      <div className="mini-bar-top">
                        {position.pnlSol > 0 && (
                          <i className="positive" style={{ height: `${heightPct}%` }} />
                        )}
                      </div>
                      <div className="mini-bar-bottom">
                        {position.pnlSol < 0 && (
                          <i className="negative" style={{ height: `${heightPct}%` }} />
                        )}
                        {position.pnlSol === 0 && (
                          <i className="neutral" />
                        )}
                      </div>
                      <div className={`mini-bar-tooltip ${isWin ? 'win' : 'loss'}`}>
                        <div className="tooltip-title">{tokenName}</div>
                        <div className={`tooltip-pnl ${isWin ? 'text-positive' : 'text-negative'}`}>
                          {pnlSolText} ({pnlPctText})
                        </div>
                        <div className="tooltip-meta">{dateLabel}</div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </Panel>
      </div>

      {activePosition && activeMenuPosition ? createPortal(
        <div className="history-dropdown-menu history-dropdown-menu-portal" style={activeMenuPosition} onClick={(event) => event.stopPropagation()}>
          <button onClick={() => openTradeInspect(activePosition)}>Inspect</button>
          <div className="token-pnl-capture">
            <span>Capture Token PnL</span>
            <div>
              {([
                ["usd", "USD"],
                ["sol", "SOL"],
                ["pct", "%"],
                ["sol_pct", "SOL + %"],
                ["usd_sol", "USD + SOL"],
                ["usd_pct", "USD + %"],
              ] as const).map(([format, label]) => (
                <button key={format} onClick={() => void downloadTokenPnlPng(activePosition, format)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {inspectTrade ? createPortal(
        <TradeInspectModal
          position={inspectTrade}
          solPrice={solPrice?.priceUsd || 0}
          note={inspectNote}
          noteState={inspectNoteState}
          onClose={() => setInspectTrade(null)}
          onNoteChange={(value) => { setInspectNote(value); setInspectNoteState("idle"); }}
          onSaveNote={() => void saveInspectNote()}
        />,
        document.body,
      ) : null}

      {showRecentActivityModal ? createPortal(
        <RecentActivityModal
          positions={closed}
          onClose={() => setShowRecentActivityModal(false)}
          onInspect={(pos) => openTradeInspect(pos)}
        />,
        document.body,
      ) : null}

      {showTopPerformersModal ? createPortal(
        <TopPerformersModal
          positions={closed}
          onClose={() => setShowTopPerformersModal(false)}
          onInspect={(pos) => openTradeInspect(pos)}
        />,
        document.body,
      ) : null}

      {showAllHistoryModal ? createPortal(
        <AllTradeHistoryModal
          positions={closed}
          solPrice={solPrice?.priceUsd || 0}
          onClose={() => setShowAllHistoryModal(false)}
          onInspect={(pos) => openTradeInspect(pos)}
        />,
        document.body,
      ) : null}

      <div className="history-dashboard-bottom">
        <Panel className="recent-activity-panel" title="RECENT ACTIVITY" icon={<CircleDashed size={17} />} action={<button className="history-view-all" onClick={() => setShowRecentActivityModal(true)}>View all <ChevronRight size={12} /></button>}>
          <div className="recent-activity-list">
            <article><span><RefreshCw /></span><div><b>History Sync Completed</b><p>Indexed {closed.length} paper position records from API bridge</p></div><time>{clock(new Date().toISOString())} WIB</time><em>SYNC</em></article>
            {closed.slice(0, 4).map((position) => <article key={position.id}><span><Clock3 /></span><div><b>Position Closed: {position.name}</b><p>Exit: {text(position.exitReason)} · PnL: <strong className={pnlClass(position.pnlSol)}>{sol(position.pnlSol, true)} ({pct(position.pnlPct, true)})</strong></p></div><time>{closedLabel(position.closedAt)} {clock(position.closedAt)}</time><em>CLOSED</em></article>)}
          </div>
        </Panel>

        <Panel className="top-pairs-panel" title="TOP PERFORMING PAIRS" icon={<ArrowUpRight size={17} />} action={<Badge tone="neutral">By Realized PnL</Badge>}>
          <div className="top-pairs-list">
            <div className="top-pairs-head"><span>#</span><span>Pair</span><span>Realized PnL</span><span>PnL %</span></div>
            {topPairs.map((position, index) => <article key={position.id}><span>{index + 1}</span><span className="token-cell"><TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} /><b>{position.name}</b></span><strong className={pnlClass(position.pnlSol)}>{sol(position.pnlSol, true)}</strong><span className={`pair-pct ${pnlClass(position.pnlSol)}`}>{pct(position.pnlPct, true)}<i><b style={{ width: `${Math.max(5, Math.max(0, position.pnlSol) / maxTopPnl * 100)}%` }} /></i></span></article>)}
            {!topPairs.length ? <EmptyState loading={loading} title="No performers yet" /> : null}
          </div>
          <button type="button" className="top-pairs-view-btn" onClick={() => setShowTopPerformersModal(true)}>View full performance <ChevronRight size={13} /></button>
        </Panel>

        <Panel className="realized-chart-panel" title="REALIZED PNL" icon={<TrendingUp size={17} />} action={<div className="chart-range-tabs">{(["weekly", "daily", "12h", "4h", "1h"] as ChartRange[]).map((item) => <button key={item} className={range === item ? "active" : ""} onClick={() => setRange(item)}>{item === "weekly" ? "Weekly" : item === "daily" ? "Daily" : item.toUpperCase()}</button>)}</div>}>
          <div className="realized-history-chart">
              {chartData.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 10, right: 5, bottom: 0, left: -10 }}><defs><linearGradient id="historyFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#21d4fd" stopOpacity={0.35} /><stop offset="1" stopColor="#21d4fd" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="rgba(118,160,201,.07)" vertical={false} /><XAxis dataKey="label" interval="preserveStartEnd" minTickGap={18} tick={{ fill: "#71839a", fontSize: 8 }} axisLine={false} tickLine={false} /><YAxis domain={[chartMin - chartPad, chartMax + chartPad]} tick={{ fill: "#71839a", fontSize: 8 }} axisLine={false} tickLine={false} tickFormatter={(value) => Number(value).toFixed(3)} /><Tooltip contentStyle={{ background: "#07111f", border: "1px solid #1e3853", borderRadius: 8 }} formatter={(value) => sol(Number(value), true)} /><Area isAnimationActive={!REDUCED_MOTION} animationBegin={0} animationDuration={520} animationEasing="ease-out" type="monotone" dataKey="value" stroke="#24d6ff" strokeWidth={2.4} fill="url(#historyFill)" activeDot={{ r: 3.5, strokeWidth: 0 }} /></AreaChart></ResponsiveContainer> : <EmptyState loading={loading} title="No realized curve yet" />}
          </div>
          <div className="realized-chart-stats">
            <div><span>Net Realized PnL</span><strong className={pnlClass(totalRealized)}>{sol(totalRealized, true)}</strong><small className={pnlClass(totalRealized)}>{usd(totalRealized, solPrice?.priceUsd)}</small></div>
            <div><span>Closed Trades</span><strong className="text-positive">{summary?.closedCount || closed.length}</strong><small>paper exits</small></div>
            <div><span>Profitable Trades</span><strong className="text-positive">{summary?.winCount || wins.length}</strong><small>{pct(summary?.winRatePct)}</small></div>
          </div>
        </Panel>
      </div>

    </>
  );
}

export function TradeInspectModal({
  position,
  solPrice,
  note,
  noteState,
  onClose,
  onNoteChange,
  onSaveNote,
}: {
  position: PaperPosition;
  solPrice: number;
  note: string;
  noteState: "idle" | "loading" | "saving" | "saved" | "error";
  onClose: () => void;
  onNoteChange: (value: string) => void;
  onSaveNote: () => void;
}) {
  const [hidePnl, setHidePnl] = useState(false);
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  const isOpen = String(position.status || "").toUpperCase() === "OPEN";
  const entryMcap = firstPositive(position.entryMcap);
  // `highWaterMcap` is a legacy overall-ATH alias and may include the
  // post-close runner window. Prefer the dedicated open-position high-water
  // so a later runner cannot be mistaken for an ATH reached before exit.
  const inTradeAthMcap = firstPositive(position.openHighWaterMcap, position.highWaterMcap, position.entryMcap);
  const athMcap = inTradeAthMcap > 0 ? inTradeAthMcap : getOverallAthMcap(position);
  const actualExitMcap = firstPositive(position.exitMcap, position.currentMcap);
  const currentMcap = firstPositive(position.currentMcap, position.exitMcap, position.entryMcap);
  const trailingPct = Math.max(0, Number(position.trailingPercent || 0));
  const trailingTriggerMcap = athMcap > 0 && trailingPct > 0 ? athMcap * (1 - trailingPct / 100) : 0;
  const athDrawdownPct = athMcap > 0 && actualExitMcap > 0 ? (actualExitMcap / athMcap - 1) * 100 : null;
  const distanceToTrailingPct = trailingTriggerMcap > 0 && currentMcap > 0 ? (currentMcap / trailingTriggerMcap - 1) * 100 : null;
  const stopLossPct = Number(position.slPct);
  const stopLossBufferPct = Number.isFinite(stopLossPct) && stopLossPct < 0
    ? Number(position.pnlPct || 0) - stopLossPct
    : null;
  const exitSlippagePct = trailingTriggerMcap > 0 && actualExitMcap > 0 ? (actualExitMcap / trailingTriggerMcap - 1) * 100 : null;
  const exitSlippageMcap = trailingTriggerMcap > 0 && actualExitMcap > 0 ? actualExitMcap - trailingTriggerMcap : null;
  const athGainPct = entryMcap > 0 && athMcap > 0 ? (athMcap / entryMcap - 1) * 100 : null;
  const triggerAtMs = new Date(position.exitTriggeredAt || "").getTime();
  const closedAtMs = new Date(position.closedAt || "").getTime();
  const triggerDelayMs = Number.isFinite(triggerAtMs) && Number.isFinite(closedAtMs)
    ? Math.max(0, closedAtMs - triggerAtMs)
    : null;
  const postExitHighMcap = firstPositive(position.postCloseObservedAthMcap);
  const postExitLowMcap = firstPositive(position.postCloseObservedLowMcap);
  const isNewAthPostExit = postExitHighMcap > 0 && postExitHighMcap > (inTradeAthMcap > 0 ? inTradeAthMcap : entryMcap);
  const postExitLowPct = postExitLowMcap > 0 && actualExitMcap > 0 ? (postExitLowMcap / actualExitMcap - 1) * 100 : null;
  const totalPostExitHighPctVsEntry = entryMcap > 0 && postExitHighMcap > 0 ? (postExitHighMcap / entryMcap - 1) * 100 : null;
  const postExitObservationComplete = position.postCloseObservationComplete === true;
  const missedTrigger = exitSlippagePct != null && exitSlippagePct < -0.25;
  const quality = trailingTriggerMcap <= 0
    ? "No trailing data"
    : missedTrigger ? "Lewat trigger" : "Exit on trigger";
  const qualityTone = trailingTriggerMcap <= 0 ? "neutral" : missedTrigger ? "negative" : "positive";
  const signedMcap = (value: number | null) => {
    if (value == null) return "—";
    return `${value > 0 ? "+" : value < 0 ? "-" : ""}${mcap(Math.abs(value))}`;
  };
  const jupiterUrl = position.tokenAddress ? `https://jup.ag/tokens/${encodeURIComponent(position.tokenAddress)}` : "";

  const isLossTrade = outcome(position) === "loss" || Number(position.pnlSol || 0) < 0 || Number(position.pnlPct || 0) < 0;

  const postExitTrailingPnlPct = entryMcap > 0 && postExitHighMcap > 0
    ? (((postExitHighMcap * (1 - (trailingPct > 0 ? trailingPct : 5) / 100)) / entryMcap) - 1) * 100
    : null;

  const metricHelp: Record<string, { title: string; desc: string; humanSummary: string }> = {
    "ATH DRAWDOWN": {
      title: "Penurunan dari Puncak (ATH)",
      desc: isOpen
        ? "Persentase pergerakan harga saat ini dibanding puncak selama posisi masih terbuka."
        : "Persentase penurunan harga dari puncaknya (ATH) sampai posisi resmi di-close.",
      humanSummary: athDrawdownPct != null
        ? isOpen
          ? `Posisi saat ini ${Math.abs(athDrawdownPct).toFixed(1)}% di bawah puncak yang sudah tercatat.`
          : `Kamu kehilangan ${Math.abs(athDrawdownPct).toFixed(1)}% potensi profit dari puncak sebelum eksekusi jual berhasil.`
        : "Posisi ini tidak memiliki catatan puncak ATH.",
    },
    "TRAILING TRIGGER": {
      title: "Target Harga Trigger Bot",
      desc: "Level Market Cap di mana sistem Trailing Stop bot memicu eksekusi jual.",
      humanSummary: athGainPct != null && athGainPct < 30
        ? isOpen
          ? `Trailing belum armed karena puncak gain (+${athGainPct.toFixed(1)}%) belum menyentuh syarat aktivasi.`
          : `Trailing Stop 5% belum aktif karena puncak gain (+${athGainPct.toFixed(1)}%) belum menyentuh syarat armed (> 30%). Posisi ditutup via ${exitReasonLabel(position.exitReason)}.`
        : trailingPct > 0
        ? `Trailing Stop 5% sudah aktif (gain > 30%). Bot siap jual otomatis begitu token turun ${trailingPct.toFixed(1)}% dari puncaknya (${mcap(trailingTriggerMcap)}).`
        : "Trailing stop tidak diaktifkan untuk posisi ini.",
    },
    "EXIT SLIPPAGE": {
      title: "Slippage / Selisih Harga Exit",
      desc: "Selisih antara harga trigger bot dengan harga eksekusi jual riil.",
      humanSummary: exitSlippagePct != null
        ? exitSlippagePct < 0
          ? `Hasil exit berkurang ${Math.abs(exitSlippagePct).toFixed(1)}% (${signedMcap(exitSlippageMcap)}) dari target trigger gara-gara slippage/delay pasar.`
          : `Eksekusi exit berhasil mulus pas di harga target trigger!`
        : "Slippage tidak terdeteksi pada trade ini.",
    },
    "TRIGGER DELAY": {
      title: "Waktu Tunda Eksekusi",
      desc: "Lama waktu tunda dari saat sinyal jual terdeteksi hingga transaksi dieksekusi.",
      humanSummary: triggerDelayMs != null
        ? `Bot cuma butuh waktu ${elapsedLabel(triggerDelayMs)} dari sinyal terdeteksi sampai trade selesai dijual.`
        : "Waktu tunda eksekusi tidak tercatat.",
    },
    "ACTUAL EXIT": {
      title: "Harga & Waktu Exit Riil",
      desc: "Market Cap dan tanggal/jam pasti ketika posisi trade ini resmi dijual.",
      humanSummary: `Kamu resmi jual & tutup posisi ini di Market Cap ${actualExitMcap ? mcap(actualExitMcap) : "—"}.`,
    },
    "ATH MCAP": {
      title: "Puncak Market Cap (ATH)",
      desc: "Market Cap tertinggi yang sempat dicapai token selama posisi terbuka.",
      humanSummary: athGainPct != null
        ? `Token ini sempat terbang sampai +${athGainPct.toFixed(1)}% dari harga kamu pertama kali masuk (entry)!`
        : "Perbandingan ATH terhadap entry tidak tersedia.",
    },
    "EXIT REASON": {
      title: "Alasan Bot Exit",
      desc: "Penyebab utama bot menutup trade ini.",
      humanSummary: `Trade ini ditutup otomatis karena menyentuh aturan ${exitReasonLabel(position.exitReason)}.`,
    },
    "POST-EXIT HIGH": {
      title: "Puncak Pasca-Exit (Runner)",
      desc: "Harga/MCap tertinggi yang dicapai token dalam 3 jam SETELAH di-exit.",
      humanSummary: isNewAthPostExit && isLossTrade && totalPostExitHighPctVsEntry != null
        ? `Sayang banget! Position di-cutloss/SL di ${actualExitMcap ? mcap(actualExitMcap) : "—"}, padahal token kemudian terbang ke ${mcap(postExitHighMcap)} (+${totalPostExitHighPctVsEntry.toFixed(1)}% di ATH).`
        : isNewAthPostExit && totalPostExitHighPctVsEntry != null && totalPostExitHighPctVsEntry > 0
        ? `Token lanjut terbang bikin ATH baru (${mcap(postExitHighMcap)}) pasca-exit! Exit kamu kecepetan. Kalau ditahan & exit TS 5% di puncak, potensi PnL bersih dapet +${postExitTrailingPnlPct != null ? postExitTrailingPnlPct.toFixed(1) : totalPostExitHighPctVsEntry.toFixed(1)}% (puncak ATH +${totalPostExitHighPctVsEntry.toFixed(1)}%).`
        : !postExitObservationComplete
        ? `Observasi 3 jam masih berjalan. Untuk sementara token belum membuat ATH baru di atas puncak saat posisi terbuka (${inTradeAthMcap > 0 ? mcap(inTradeAthMcap) : "—"}), jadi kualitas exit belum bisa disimpulkan.`
        : isLossTrade
        ? `Observasi 3 jam selesai dan token tidak membuat ATH baru di atas puncak saat posisi terbuka (${inTradeAthMcap > 0 ? mcap(inTradeAthMcap) : "—"}) setelah posisi ditutup.`
        : `Exit kamu udah pas banget! Token tidak pernah bikin ATH baru lagi melebihi puncaknya (${inTradeAthMcap > 0 ? mcap(inTradeAthMcap) : "—"}) setelah kamu keluar.`,
    },
    "POST-EXIT LOW": {
      title: "Titik Terendah Pasca-Exit",
      desc: "Harga/MCap terendah yang dicapai token dalam 3 jam SETELAH di-exit.",
      humanSummary: postExitLowPct != null && postExitLowPct < -2
        ? `Untung kamu udah exit! Token ini langsung anjlok ${Math.abs(postExitLowPct).toFixed(1)}% setelah kamu jual!`
        : `Harga token cenderung stabil setelah kamu keluar dari posisi ini.`,
    },
    "DISTANCE TO TRIGGER": {
      title: "Jarak ke Trailing Trigger",
      desc: "Jarak harga/MCap saat ini terhadap level trailing yang akan memicu exit.",
      humanSummary: distanceToTrailingPct == null
        ? "Trailing trigger belum tersedia untuk posisi ini."
        : distanceToTrailingPct > 0
          ? `Harga masih ${distanceToTrailingPct.toFixed(1)}% di atas level trailing trigger.`
          : `Harga sudah melewati trigger sebesar ${Math.abs(distanceToTrailingPct).toFixed(1)}%; bot sedang memproses aturan exit.`,
    },
    "HOLD TIME": {
      title: "Durasi Posisi Berjalan",
      desc: "Waktu sejak posisi dibuka sampai pembaruan dashboard terakhir.",
      humanSummary: `Posisi ${position.name} masih terbuka sejak ${closedLabel(position.openedAt)} ${clock(position.openedAt)}.`,
    },
    "CURRENT MCAP": {
      title: "Market Cap Saat Ini",
      desc: "Market cap terbaru yang diterima monitor posisi.",
      humanSummary: `Nilai terkini yang dipantau adalah ${currentMcap ? mcap(currentMcap) : "belum tersedia"}.`,
    },
    "POSITION STATUS": {
      title: "Status Posisi",
      desc: "Status runtime trade pada database paper/live.",
      humanSummary: "Posisi masih OPEN dan terus dipantau oleh bot; membuka inspector tidak menutup trade.",
    },
    "UNREALIZED PNL": {
      title: "PnL Belum Direalisasikan",
      desc: "Keuntungan atau kerugian berjalan yang belum dikunci lewat exit.",
      humanSummary: `PnL berjalan saat ini ${sol(position.pnlSol, true)} (${pct(position.pnlPct, true)}).`,
    },
    "SL BUFFER": {
      title: "Jarak ke Stop Loss",
      desc: "Selisih PnL saat ini terhadap batas stop loss posisi.",
      humanSummary: stopLossBufferPct == null
        ? "Posisi ini belum memiliki stop loss yang valid."
        : `Masih ada buffer ${stopLossBufferPct.toFixed(1)}% sebelum menyentuh stop loss ${pct(stopLossPct)}.`,
    },
  };

  const openMetrics = [
    ["ATH DRAWDOWN", <strong key="val" className={athDrawdownPct != null && athDrawdownPct < 0 ? "text-negative" : ""}>{athDrawdownPct == null ? "—" : pct(athDrawdownPct, true)}</strong>, <small key="sub">ATH → current</small>],
    ["TRAILING TRIGGER", <strong key="val">{trailingTriggerMcap ? mcap(trailingTriggerMcap) : "—"}</strong>, <small key="sub">{trailingPct ? `-${trailingPct.toFixed(1)}% dari ATH` : "Trailing tidak tersedia"}</small>],
    ["DISTANCE TO TRIGGER", <strong key="val" className={distanceToTrailingPct != null && distanceToTrailingPct <= 0 ? "text-negative" : "text-positive"}>{distanceToTrailingPct == null ? "—" : pct(distanceToTrailingPct, true)}</strong>, <small key="sub">Current vs trailing trigger</small>],
    ["HOLD TIME", <strong key="val">{relativeDate(position.openedAt)}</strong>, <small key="sub">Opened {closedLabel(position.openedAt)} {clock(position.openedAt)}</small>],
    ["CURRENT MCAP", <strong key="val">{currentMcap ? mcap(currentMcap) : "—"}</strong>, <small key="sub">Live monitored value</small>],
    ["ATH MCAP", <strong key="val">{athMcap ? mcap(athMcap) : "—"}</strong>, <small key="sub">{athGainPct == null ? "No entry comparison" : `${pct(athGainPct, true)} vs entry`}</small>],
    ["POSITION STATUS", <strong key="val" className="trade-inspect-quality positive">OPEN</strong>, <small key="sub">Monitoring active</small>],
    ["UNREALIZED PNL", <strong key="val" className={pnlClass(position.pnlSol)}>{pct(position.pnlPct, true)}</strong>, <small key="sub">{sol(position.pnlSol, true)} running</small>],
    ["SL BUFFER", <strong key="val" className={stopLossBufferPct != null && stopLossBufferPct <= 0 ? "text-negative" : "text-positive"}>{stopLossBufferPct == null ? "—" : pct(stopLossBufferPct)}</strong>, <small key="sub">{Number.isFinite(stopLossPct) ? `${pct(stopLossPct)} stop loss` : "No stop loss"}</small>],
  ] as const;

  const closedMetrics = [
    ["ATH DRAWDOWN", <strong key="val" className={athDrawdownPct != null && athDrawdownPct < 0 ? "text-negative" : ""}>{athDrawdownPct == null ? "—" : pct(athDrawdownPct, true)}</strong>, <small key="sub">ATH → actual exit</small>],
    ["TRAILING TRIGGER", <strong key="val">{trailingTriggerMcap ? mcap(trailingTriggerMcap) : "—"}</strong>, <small key="sub">{trailingPct ? `-${trailingPct.toFixed(1)}% dari ATH` : "Trailing tidak tersedia"}</small>],
    ["EXIT SLIPPAGE", <strong key="val" className={exitSlippagePct != null && exitSlippagePct < 0 ? "text-negative" : ""}>{exitSlippagePct == null ? "—" : pct(exitSlippagePct, true)}</strong>, <small key="sub">{exitSlippageMcap == null ? "Bandingkan ke trigger" : `${signedMcap(exitSlippageMcap)} vs trigger`}</small>],
    ["TRIGGER DELAY", <strong key="val">{elapsedLabel(triggerDelayMs)}</strong>, <small key="sub">{triggerDelayMs == null ? "Belum terlacak" : "Detected trigger → close"}</small>],
    ["ACTUAL EXIT", <strong key="val">{actualExitMcap ? mcap(actualExitMcap) : "—"}</strong>, <small key="sub">{closedLabel(position.closedAt)} {clock(position.closedAt)}</small>],
    ["ATH MCAP", <strong key="val">{athMcap ? mcap(athMcap) : "—"}</strong>, <small key="sub">{athGainPct == null ? "No entry comparison" : `${pct(athGainPct, true)} vs entry`}</small>],
    ["EXIT REASON", <strong key="val" className={`trade-inspect-quality ${qualityTone}`}>{exitReasonLabel(position.exitReason)}</strong>, <small key="sub">{quality}</small>],
    ["POST-EXIT HIGH", <strong key="val" className={totalPostExitHighPctVsEntry != null && totalPostExitHighPctVsEntry > 0 ? "text-positive" : ""}>{totalPostExitHighPctVsEntry == null ? "—" : pct(totalPostExitHighPctVsEntry, true)}</strong>, <small key="sub">{postExitHighMcap ? `${mcap(postExitHighMcap)} after close` : "Belum ada observasi"}</small>],
    ["POST-EXIT LOW", <strong key="val" className={postExitLowPct != null && postExitLowPct < 0 ? "text-negative" : ""}>{postExitLowPct == null ? "—" : pct(postExitLowPct, true)}</strong>, <small key="sub">{postExitLowMcap ? `${mcap(postExitLowMcap)} after close` : "Belum ada observasi"}</small>],
  ] as const;

  const metrics = isOpen ? openMetrics : closedMetrics;

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal" role="dialog" aria-modal="true" aria-labelledby="trade-inspect-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close trade inspect" onClick={onClose}><X /></button>
        <div className="trade-inspect-heading">
          <div>
            <span>{isOpen ? "OPEN TRADE INSPECT" : "TRADE INSPECT"}</span>
            <h2 id="trade-inspect-title">{position.name}</h2>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "3px", fontSize: "12px", color: "var(--cyan)", fontWeight: 600 }}>
              <span>Entry at: <strong>{mcap(position.entryMcap)} MCap</strong> {position.openedAt ? `(${closedLabel(position.openedAt)} ${clock(position.openedAt)})` : ""}</span>
            </div>
          </div>
          <TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} />
        </div>

        <p className={`trade-inspect-result ${pnlClass(position.pnlSol)}`} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <span>• {isOpen ? "OPEN · RUNNING" : `${outcome(position).toUpperCase()} · ${exitReasonLabel(position.exitReason)}`} · {hidePnl ? "•••• SOL" : sol(position.pnlSol, true)} ({pct(position.pnlPct, true)})</span>
          <button
            type="button"
            className="pnl-inspect-hide-btn"
            onClick={() => setHidePnl(!hidePnl)}
            title={hidePnl ? "Show PnL" : "Hide PnL"}
            style={{
              background: "transparent",
              border: "none",
              padding: "2px",
              cursor: "pointer",
              color: "inherit",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: 0.6,
              transition: "opacity 0.2s"
            }}
            onMouseEnter={(e) => e.currentTarget.style.opacity = "1"}
            onMouseLeave={(e) => e.currentTarget.style.opacity = "0.6"}
          >
            {hidePnl ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>
        </p>
        <div className="trade-inspect-meta" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", margin: "8px 0 14px", minHeight: "auto" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 9px", borderRadius: "5px", background: "rgba(32, 215, 255, 0.12)", border: "1px solid rgba(32, 215, 255, 0.25)", color: "#80e5ff", fontSize: "11px", fontWeight: 600 }}>
            Entry at: <strong>{mcap(position.entryMcap)} MCap</strong> {position.openedAt ? `(${closedLabel(position.openedAt)} ${clock(position.openedAt)})` : ""}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 9px", borderRadius: "5px", background: "rgba(157, 104, 255, 0.12)", border: "1px solid rgba(157, 104, 255, 0.25)", color: "#d2b3ff", fontSize: "11px", fontWeight: 600 }}>
            {text(position.strategyName || position.strategy || position.entryMethod)}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 9px", borderRadius: "5px", background: "rgba(255, 255, 255, 0.05)", border: "1px solid rgba(255, 255, 255, 0.1)", color: "#9fb1c6", fontSize: "11px" }}>
            {isOpen ? `Running · opened ${closedLabel(position.openedAt)} ${clock(position.openedAt)}` : `Closed ${closedLabel(position.closedAt)} ${clock(position.closedAt)}`}
          </span>
        </div>

        <div className="trade-inspect-metrics">
          {metrics.map(([label, mainEl, subEl], idx) => {
            const isTopRow = idx < 3;
            const colIndex = idx % 3;
            const alignClass = colIndex === 0 ? "align-left" : colIndex === 1 ? "align-center" : "align-right";
            const placeClass = isTopRow ? "place-bottom" : "place-top";

            return (
              <article
                key={label}
                onMouseEnter={() => setActiveTooltip(label)}
                onMouseLeave={() => setActiveTooltip(null)}
              >
                <span>{label} <Info size={11} className="metric-info-icon" /></span>
                {mainEl}
                {subEl}
                {activeTooltip === label && metricHelp[label] ? (
                  <div className={`inspect-metric-tooltip ${placeClass} ${alignClass}`} role="tooltip">
                    <strong><Info size={13} /> {metricHelp[label].title}</strong>
                    <p>{metricHelp[label].desc}</p>
                    <div className="human-note">
                      💡 {metricHelp[label].humanSummary}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        <div className="trade-inspect-ca">
          <span>TOKEN CA</span>
          {jupiterUrl ? <a href={jupiterUrl} target="_blank" rel="noreferrer" title={position.tokenAddress}>Open Jup ↗</a> : null}
          <p>{position.tokenAddress || "—"}</p>
        </div>

        <div className="trade-inspect-notes">
          <label htmlFor="trade-inspect-note">NOTES</label>
          <textarea id="trade-inspect-note" value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder="Tulis catatan untuk trade ini…" />
          <div>
            <small>{noteState === "loading" ? "Loading note…" : noteState === "saving" ? "Saving…" : noteState === "saved" ? "Note saved" : noteState === "error" ? "Note could not be saved" : "Saved per trade"}</small>
            <button type="button" disabled={noteState === "loading" || noteState === "saving"} onClick={onSaveNote}>{noteState === "saving" ? "Saving…" : "Save note"}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

function RecentActivityModal({
  positions,
  onClose,
  onInspect,
}: {
  positions: PaperPosition[];
  onClose: () => void;
  onInspect: (position: PaperPosition) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "win" | "loss">("all");

  const filtered = useMemo(() => {
    return positions.filter((pos) => {
      if (filter === "win" && pos.pnlSol <= 0) return false;
      if (filter === "loss" && pos.pnlSol >= 0) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const matchName = pos.name.toLowerCase().includes(q);
        const matchExit = (pos.exitReason || "").toLowerCase().includes(q);
        const matchStrat = (pos.strategyName || pos.strategy || "").toLowerCase().includes(q);
        if (!matchName && !matchExit && !matchStrat) return false;
      }
      return true;
    });
  }, [positions, filter, query]);

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>ACTIVITY LOG</span>
          <h2>Recent Activity History</h2>
          <small>{positions.length} total closed trade records</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search by token or exit reason..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All ({positions.length})</button>
            <button className={filter === "win" ? "active" : ""} onClick={() => setFilter("win")}>Wins</button>
            <button className={filter === "loss" ? "active" : ""} onClick={() => setFilter("loss")}>Losses</button>
          </div>
        </div>

        <div className="position-events-modal-list">
          <article className="event-modal-item">
            <div className="event-modal-left">
              <span className="event-badge-icon open">
                <RefreshCw size={14} />
              </span>
              <div>
                <div className="event-modal-title">
                  <b>History Sync Completed</b>
                  <Badge tone="violet">SYSTEM</Badge>
                </div>
                <div className="event-modal-sub">
                  <span>Indexed {positions.length} paper position records from API bridge</span>
                  <em>·</em>
                  <time>{clock(new Date().toISOString())} WIB</time>
                </div>
              </div>
            </div>
          </article>
          {filtered.map((pos) => (
            <article key={pos.id} className="event-modal-item">
              <div className="event-modal-left">
                <span className={`event-badge-icon ${pos.pnlSol >= 0 ? "win" : "loss"}`}>
                  {pos.pnlSol >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                </span>
                <div>
                  <div className="event-modal-title">
                    <b>Position Closed: {pos.name}</b>
                    <Badge tone={pos.pnlSol >= 0 ? "green" : "red"}>{text(pos.exitReason)}</Badge>
                  </div>
                  <div className="event-modal-sub">
                    <span>{text(pos.strategyName || pos.strategy || pos.entryMethod)}</span>
                    <em>·</em>
                    <time>{closedLabel(pos.closedAt)} {clock(pos.closedAt)} WIB</time>
                  </div>
                </div>
              </div>
              <div className="event-modal-right">
                <strong className={pnlClass(pos.pnlSol)}>
                  {sol(pos.pnlSol, true)} ({pct(pos.pnlPct, true)})
                </strong>
                <button
                  type="button"
                  className="event-inspect-btn"
                  onClick={() => {
                    onInspect(pos);
                    onClose();
                  }}
                >
                  Inspect
                </button>
              </div>
            </article>
          ))}
          {!filtered.length ? <EmptyState loading={false} title="No matching activities" detail="Try clearing search query or filter tabs." /> : null}
        </div>
      </section>
    </div>
  );
}

function TopPerformersModal({
  positions,
  onClose,
  onInspect,
}: {
  positions: PaperPosition[];
  onClose: () => void;
  onInspect: (position: PaperPosition) => void;
}) {
  const [query, setQuery] = useState("");
  const [sortMode, setSortMode] = useState<"pnl_sol" | "pnl_pct" | "worst">("pnl_sol");

  const sortedAndFiltered = useMemo(() => {
    let list = [...positions];
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.strategyName || p.strategy || "").toLowerCase().includes(q));
    }
    if (sortMode === "pnl_sol") {
      list.sort((a, b) => b.pnlSol - a.pnlSol);
    } else if (sortMode === "pnl_pct") {
      list.sort((a, b) => (b.pnlPct || 0) - (a.pnlPct || 0));
    } else if (sortMode === "worst") {
      list.sort((a, b) => a.pnlSol - b.pnlSol);
    }
    return list;
  }, [positions, query, sortMode]);

  const maxPnl = useMemo(() => {
    return Math.max(...sortedAndFiltered.map((p) => Math.abs(p.pnlSol)), 0.001);
  }, [sortedAndFiltered]);

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>LEADERBOARD</span>
          <h2>Full Performance Ranking</h2>
          <small>Ranked list of all {positions.length} closed trades</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search pair or strategy..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={sortMode === "pnl_sol" ? "active" : ""} onClick={() => setSortMode("pnl_sol")}>Top PnL (SOL)</button>
            <button className={sortMode === "pnl_pct" ? "active" : ""} onClick={() => setSortMode("pnl_pct")}>Top PnL (%)</button>
            <button className={sortMode === "worst" ? "active" : ""} onClick={() => setSortMode("worst")}>Worst Losses</button>
          </div>
        </div>

        <div className="position-events-modal-list">
          {sortedAndFiltered.map((pos, index) => (
            <article key={pos.id} className="event-modal-item">
              <div className="event-modal-left">
                <span style={{ minWidth: 28, fontSize: 13, fontWeight: 700, color: index < 3 ? "var(--cyan)" : "#809bb7" }}>
                  #{index + 1}
                </span>
                <TokenMark name={pos.name} logo={pos.tokenLogoUrl || pos.logoUrl} seed={pos.tokenAddress} mint={pos.tokenAddress} />
                <div>
                  <div className="event-modal-title">
                    <b>{pos.name}</b>
                    <Badge tone={pos.pnlSol >= 0 ? "green" : "red"}>{pct(pos.pnlPct, true)}</Badge>
                  </div>
                  <div className="event-modal-sub">
                    <span>{text(pos.strategyName || pos.strategy || pos.entryMethod)}</span>
                    <em>·</em>
                    <time>Closed {closedLabel(pos.closedAt)}</time>
                  </div>
                </div>
              </div>
              <div className="event-modal-right">
                <div style={{ textAlign: "right" }}>
                  <strong className={pnlClass(pos.pnlSol)} style={{ display: "block" }}>
                    {sol(pos.pnlSol, true)}
                  </strong>
                  <div style={{ width: 80, height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 2, overflow: "hidden", marginTop: 4, marginLeft: "auto" }}>
                    <div style={{ width: `${Math.max(4, Math.min(100, (Math.abs(pos.pnlSol) / maxPnl) * 100))}%`, height: "100%", background: pos.pnlSol >= 0 ? "#00e699" : "#ff4d6a" }} />
                  </div>
                </div>
                <button
                  type="button"
                  className="event-inspect-btn"
                  onClick={() => {
                    onInspect(pos);
                    onClose();
                  }}
                >
                  Inspect
                </button>
              </div>
            </article>
          ))}
          {!sortedAndFiltered.length ? <EmptyState loading={false} title="No matching trades" detail="Try clearing search query." /> : null}
        </div>
      </section>
    </div>
  );
}

function AllTradeHistoryModal({
  positions,
  solPrice,
  onClose,
  onInspect,
}: {
  positions: PaperPosition[];
  solPrice: number;
  onClose: () => void;
  onInspect: (position: PaperPosition) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [pageSize, setPageSize] = useState<number>(0); // 0 = view all in a long scrollable table
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    return positions.filter((position) => {
      const matchFilter =
        filter === "all" ||
        (filter === "win" && position.pnlSol > 0) ||
        (filter === "loss" && position.pnlSol < 0) ||
        (filter === "runner" && Number(position.postCloseObservedAthMcap || 0) > Number(position.exitMcap || position.currentMcap || 0));

      if (!matchFilter) return false;

      if (query.trim()) {
        const q = query.toLowerCase();
        const matchName = position.name.toLowerCase().includes(q);
        const matchStrat = (position.strategyName || position.strategy || position.entryMethod || "").toLowerCase().includes(q);
        const matchExit = (position.exitReason || "").toLowerCase().includes(q);
        if (!matchName && !matchStrat && !matchExit) return false;
      }

      return true;
    });
  }, [positions, filter, query]);

  const displayed = useMemo(() => {
    if (pageSize === 0) return filtered;
    return filtered.slice(page * pageSize, (page + 1) * pageSize);
  }, [filtered, page, pageSize]);

  const pageCount = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));

  return (
    <div className="trade-inspect-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="trade-inspect-modal position-events-modal all-trade-history-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <button className="trade-inspect-close" type="button" aria-label="Close modal" onClick={onClose}>
          <X />
        </button>
        <div className="position-events-modal-head">
          <span>COMPLETE LEDGER</span>
          <h2>All Closed Trades History</h2>
          <small>{positions.length} total closed paper positions recorded</small>
        </div>

        <div className="position-events-modal-toolbar">
          <div className="events-search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search pair, strategy, or exit reason..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </div>
          <div className="events-filter-tabs">
            <button className={filter === "all" ? "active" : ""} onClick={() => { setFilter("all"); setPage(0); }}>All ({positions.length})</button>
            <button className={filter === "win" ? "active" : ""} onClick={() => { setFilter("win"); setPage(0); }}>Wins</button>
            <button className={filter === "loss" ? "active" : ""} onClick={() => { setFilter("loss"); setPage(0); }}>Losses</button>
            <button className={filter === "runner" ? "active" : ""} onClick={() => { setFilter("runner"); setPage(0); }}>Runner Miss</button>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>View:</span>
            <button className={`history-view-toggle ${pageSize === 0 ? "active" : ""}`} onClick={() => { setPageSize(0); setPage(0); }}>View All ({filtered.length})</button>
            <button className={`history-view-toggle ${pageSize === 50 ? "active" : ""}`} onClick={() => { setPageSize(50); setPage(0); }}>50/page</button>
          </div>
        </div>

        <div className="all-history-table-container">
          <table className="all-history-table">
            <thead>
              <tr>
                <th>PAIR</th>
                <th>STRATEGY</th>
                <th>ENTRY MCAP</th>
                <th>EXIT MCAP</th>
                <th>PNL (SOL)</th>
                <th>MAE</th>
                <th>DURATION</th>
                <th>ATH MCAP</th>
                <th>CLOSED AT</th>
                <th>RESULT</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {displayed.map((position) => (
                <tr key={position.id}>
                  <td>
                    <div className="token-cell" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <TokenMark name={position.name} logo={position.tokenLogoUrl || position.logoUrl} seed={position.tokenAddress} mint={position.tokenAddress} />
                      <b>{position.name}</b>
                    </div>
                  </td>
                  <td>{shortenStrategy(position.strategyName || position.strategy || position.entryMethod)}</td>
                  <td>
                    <b>{mcap(position.entryMcap)}</b>
                  </td>
                  <td>
                    <b>{mcap(position.exitMcap || position.currentMcap)}</b>
                  </td>
                  <td className={pnlClass(position.pnlSol)}>
                    <b>{sol(position.pnlSol, true)}</b>
                    <small style={{ color: "var(--muted)" }}> ({pct(position.pnlPct, true)})</small>
                  </td>
                  <td className={Number(position.maxAdverseExcursionPct || 0) <= -15 ? "text-negative" : ""}>
                    {pct(position.maxAdverseExcursionPct)}
                  </td>
                  <td>{duration(position.holdMinutes)}</td>
                  <td>{mcap(getOverallAthMcap(position))}</td>
                  <td>
                    <span>{closedLabel(position.closedAt)}</span>
                    <small style={{ color: "var(--muted)" }}> {clock(position.closedAt)}</small>
                  </td>
                  <td>
                    <Badge tone={position.pnlSol > 0 ? "green" : position.pnlSol < 0 ? "red" : "neutral"}>
                      {outcome(position).toUpperCase()}
                    </Badge>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="event-inspect-btn"
                      onClick={() => {
                        onInspect(position);
                        onClose();
                      }}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!displayed.length ? <EmptyState loading={false} title="No matching trades" detail="Try clearing search query or category filters." /> : null}
        </div>

        {pageSize > 0 && pageCount > 1 ? (
          <div className="history-pagination" style={{ marginTop: 14 }}>
            <span>Showing {page * pageSize + 1} to {Math.min(filtered.length, (page + 1) * pageSize)} of {filtered.length} paper trades</span>
            <div>
              <button disabled={page === 0} onClick={() => setPage((v) => Math.max(0, v - 1))}><ChevronLeft /></button>
              {getPaginationRange(page, pageCount).map((item, index) => {
                if (item === "dots") return <i key={`dots-${index}`}>…</i>;
                return (
                  <button key={item} className={page === item ? "active" : ""} onClick={() => setPage(item)}>
                    {item + 1}
                  </button>
                );
              })}
              <button disabled={page >= pageCount - 1} onClick={() => setPage((v) => Math.min(pageCount - 1, v + 1))}><ChevronRight /></button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
