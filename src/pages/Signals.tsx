import { useMemo, useState, type ReactNode } from "react";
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
  ShieldCheck,
  Sparkles,
  Target,
  WifiOff,
  XCircle,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Badge, EmptyState, InfoPopover, PageIntro, Panel, ProgressBar, SearchBox, TokenMark } from "../components/ui";
import { type CharonSignal, useDashboardData } from "../lib/data";
import { clock, pct, text } from "../lib/format";

type FeedView = "actionable" | "scanner" | "decisions";
type Tone = "cyan" | "green" | "violet" | "amber" | "red";

const STAGE_COLOURS: Record<string, string> = {
  qualified: "#20d7ff",
  watchlist: "#ff9e24",
  monitor: "#9d68ff",
  entered: "#17e5a1",
  rejected: "#ff5364",
};

const VIEW_OPTIONS: Array<{ id: FeedView; label: string }> = [
  { id: "actionable", label: "Peluang sekarang" },
  { id: "scanner", label: "Scanner sekarang" },
  { id: "decisions", label: "Riwayat 24 jam" },
];

function lifecycle(signal: CharonSignal) {
  const value = String(signal.lifecycle || signal.status || "monitor").toLowerCase();
  if (value === "accepted") return "entered";
  return STAGE_COLOURS[value] ? value : "monitor";
}

function summaryLifecycle(status: string) {
  if (status === "accepted") return "entered";
  return STAGE_COLOURS[status] ? status : "monitor";
}

function lifecycleLabel(value: string) {
  return ({
    qualified: "SIAP DITINJAU",
    watchlist: "PANTAU",
    monitor: "INFO AWAL",
    entered: "ENTRY PAPER",
    rejected: "DITOLAK",
  } as Record<string, string>)[value] || "INFO AWAL";
}

function lifecycleDescription(value: string) {
  return ({
    qualified: "Kandidat lolos pemeriksaan awal dan layak ditinjau lebih lanjut.",
    watchlist: "Kandidat cukup menarik, tetapi masih menunggu konfirmasi yang lebih kuat.",
    monitor: "Temuan awal scanner. Belum menjadi rekomendasi entry.",
    entered: "Strategi menerima kandidat dan membuka posisi paper.",
    rejected: "Strategi menolak kandidat setelah menerapkan filter dan batas risiko.",
  } as Record<string, string>)[value] || "Status pemantauan scanner.";
}

function stageFilterLabel(value: string) {
  return ({
    qualified: "Siap ditinjau",
    watchlist: "Pantau",
    monitor: "Info awal",
    entered: "Entry paper",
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
  return signal.actionable === true || ["qualified", "watchlist"].includes(lifecycle(signal));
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

function humanizeSource(value: unknown) {
  const raw = text(value, "Scanner Lumyn");
  return raw
    .replace(/Scanner Feed/gi, "Scanner")
    .replace(/Trending watch/gi, "Pantauan trending")
    .replace(/Paper entry/gi, "Entry paper")
    .replace(/Decision log/gi, "Keputusan strategi");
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
  };
  const direct = exact[raw.toLowerCase()];
  if (direct) return direct;

  return raw
    .replace(/(\d+) source feeds? confirmed/gi, "Terkonfirmasi oleh $1 sumber")
    .replace(/Trending rank #(\d+)/gi, "Peringkat trending #$1")
    .replace(/Organic score ([\d.]+)\/100/gi, "Skor organik $1/100")
    .replace(/(\d+)m flow ([\d,.]+) buys? \/ ([\d,.]+) sells?/gi, "Arus $1 menit: $2 beli / $3 jual")
    .replace(/Liquidity \$/gi, "Likuiditas $")
    .replace(/Organic score is below 60/gi, "Skor organik masih di bawah 60")
    .replace(/Low liquidity/gi, "Likuiditas rendah")
    .replace(/Buy pressure is not dominant/gi, "Tekanan beli belum dominan")
    .replace(/maxOpenPositions/g, "batas posisi terbuka")
    .replace(/openPositions/g, "posisi terbuka")
    .replace(/reason:\s*/gi, "Alasan: ")
    .replace(/\bDUPLICATE_OPEN_TOKEN\b/g, "token sudah memiliki posisi terbuka")
    .replace(/_/g, " ");
}

function viewCaption(view: FeedView) {
  if (view === "scanner") return "Menampilkan temuan scanner terbaru. INFO AWAL bukan instruksi beli, dan “Belum dinilai” bukan berarti skornya nol.";
  if (view === "decisions") return "Menampilkan keputusan 24 jam terakhir. Data ini tetap tersimpan walaupun signal live sudah kedaluwarsa.";
  return "Menampilkan kandidat aktif yang sudah cukup kuat untuk dipantau atau ditinjau sekarang.";
}

function distributionInsight(stage: string, view: FeedView) {
  if (view === "decisions") {
    if (stage === "entered") return "Mayoritas kandidat berhasil menjadi entry paper.";
    if (stage === "rejected") return "Mayoritas kandidat tertahan oleh aturan strategi.";
    if (stage === "watchlist") return "Mayoritas kandidat masih menunggu konfirmasi.";
    return "Keputusan didominasi oleh tahap pemantauan.";
  }
  if (stage === "qualified") return "Ada kandidat yang sudah layak ditinjau lebih lanjut.";
  if (stage === "watchlist") return "Mayoritas kandidat masih menunggu konfirmasi lebih kuat.";
  if (stage === "monitor") return "Mayoritas data masih berupa temuan awal scanner.";
  if (stage === "entered") return "Mayoritas signal sudah menjadi posisi paper.";
  return "Mayoritas kandidat tidak lolos pemeriksaan strategi.";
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  const actionable = useMemo(() => liveRows.filter(isActionable), [liveRows]);
  const scannerRows = useMemo(() => liveRows.filter((signal) => signal.channel !== "decision"), [liveRows]);
  const feedRows = useMemo(() => {
    if (view === "scanner") return scannerRows;
    if (view === "decisions") return recentDecisions;
    return actionable;
  }, [actionable, recentDecisions, scannerRows, view]);
  const stageOptions = view === "actionable"
    ? ["all", "qualified", "watchlist"]
    : view === "scanner"
      ? ["all", "qualified", "watchlist", "monitor"]
      : ["all", "qualified", "watchlist", "entered", "rejected", "monitor"];
  const filtered = feedRows.filter((signal) => {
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
  });
  const selected = filtered.find((signal) => signal.id === selectedId) || filtered[0] || null;
  const distribution = useMemo(() => {
    if (view === "decisions" && signals?.recentSummary?.items?.length) {
      return signals.recentSummary.items
        .map((item) => ({ name: summaryLifecycle(item.status), value: Number(item.value || 0) }))
        .filter((item) => item.value > 0);
    }
    return stageOptions
      .filter((name) => name !== "all")
      .map((name) => ({ name, value: feedRows.filter((signal) => lifecycle(signal) === name).length }))
      .filter((entry) => entry.value > 0);
  }, [feedRows, signals?.recentSummary?.items, stageOptions, view]);
  const distributionTotal = view === "decisions" ? (signals?.recentSummary?.total || recentDecisions.length) : feedRows.length;
  const dominantDistribution = distribution.reduce<{ name: string; value: number } | null>(
    (best, entry) => !best || entry.value > best.value ? entry : best,
    null,
  );
  const activityLabel = !scannerEnabled
    ? (entriesEnabled ? "SCANNER DIJEDA" : "ENTRY & SCANNER DIJEDA")
    : (entriesEnabled ? "ENTRY AKTIF" : "ENTRY DIJEDA");
  const changeView = (next: FeedView) => {
    setView(next);
    setStage("all");
    setSelectedId(null);
  };

  return (
    <>
      <PageIntro title="Signal" description="Baca alur kandidat dari temuan scanner, peninjauan strategi, sampai keputusan entry atau penolakan." />
      <div className="stat-grid four">
        <SignalStatCard icon={<Radio />} label="PELUANG SEKARANG" value={initialLoading ? loadingValue : unavailable ? "—" : actionable.length} detail={initialLoading ? "Mengambil kandidat terbaru…" : unavailable ? "Data belum tersambung" : "Kandidat aktif untuk dipantau"} tone="cyan" helpTitle="Apa itu Peluang Sekarang?">
          <p>Kandidat live yang berstatus <b>Siap Ditinjau</b> atau <b>Pantau</b>. Angka nol hanya berarti belum ada kandidat aktif pada saat ini.</p>
        </SignalStatCard>
        <SignalStatCard icon={<Eye />} label="TEMUAN SCANNER" value={initialLoading ? loadingValue : unavailable ? "—" : scannerRows.length} detail={initialLoading ? "Menyinkronkan feed scanner…" : unavailable ? "Menunggu respons API" : scannerEnabled ? "Feed scanner sedang aktif" : "Scanner sedang dijeda"} tone="violet" helpTitle="Apa itu Temuan Scanner?">
          <p>Token yang baru terdeteksi oleh sumber data. Ini adalah bahan pemantauan awal, bukan perintah beli dan belum tentu sudah memiliki skor strategi.</p>
        </SignalStatCard>
        <SignalStatCard icon={<CheckCircle2 />} label="ENTRY 24 JAM" value={initialLoading ? loadingValue : unavailable ? "—" : recentSummaryCounts.accepted || 0} detail={initialLoading ? "Menghitung riwayat entry…" : unavailable ? "Riwayat belum tersedia" : "Posisi paper yang dibuka"} tone="green" helpTitle="Apa itu Entry 24 Jam?">
          <p>Jumlah kandidat yang diterima strategi dan dibuka sebagai posisi paper dalam 24 jam terakhir.</p>
        </SignalStatCard>
        <SignalStatCard icon={<XCircle />} label="DITOLAK 24 JAM" value={initialLoading ? loadingValue : unavailable ? "—" : recentSummaryCounts.rejected || 0} detail={initialLoading ? "Menghitung hasil filter…" : unavailable ? "Riwayat belum tersedia" : "Tidak lolos aturan strategi"} tone="red" helpTitle="Apa itu Ditolak 24 Jam?">
          <p>Jumlah kandidat yang tidak lolos filter atau batas risiko. Buka tab Riwayat 24 jam untuk membaca alasan setiap keputusan.</p>
        </SignalStatCard>
      </div>

      <div className="signals-layout">
        <Panel
          title="PUSAT SIGNAL"
          icon={<Radio size={17} />}
          action={<div className="signal-heading-actions">{signalsRefreshing ? <span className="signal-refresh-state"><LoaderCircle /> MEMPERBARUI</span> : null}<span className={`live-label ${entriesEnabled && scannerEnabled ? "" : "paused"}`}><i /> {activityLabel}</span><InfoPopover title="Cara membaca menu Signal"><p>Urutannya adalah <b>Scanner → Peluang → Keputusan</b>. Temuan scanner belum tentu layak entry. Klik satu baris untuk melihat bukti, risiko, dan tindakan yang disarankan.</p></InfoPopover></div>}
          className="signal-stream"
        >
          <div className="stream-tools signal-stream-tools">
            <SearchBox value={query} onChange={setQuery} placeholder="Cari token, mint, alasan, atau risiko…" />
            <div className="segmented signal-view-tabs">
              {VIEW_OPTIONS.map((option) => <button key={option.id} className={view === option.id ? "active" : ""} onClick={() => changeView(option.id)}>{option.label}</button>)}
            </div>
            <div className="segmented status-tabs">
              {stageOptions.map((item) => <button key={item} className={stage === item ? "active" : ""} onClick={() => setStage(item)}>{item === "all" ? "Semua" : stageFilterLabel(item)}</button>)}
            </div>
          </div>
          {signalsError && signals ? <div className="signal-stale-banner"><WifiOff /><span><b>Pembaruan terakhir gagal.</b> Data sebelumnya tetap ditampilkan{signalsRefreshedAt ? ` · terakhir berhasil ${relativeSignalTime(signalsRefreshedAt.toISOString()).toLowerCase()}` : ""}.</span><button type="button" onClick={() => void refresh()}><RefreshCw /> Coba lagi</button></div> : null}
          <div className="signal-feed-caption"><ShieldAlert size={13} /><span>{viewCaption(view)}</span></div>
          <div className="data-table signals-table">
            <div className="table-row table-head"><span>Token / sumber</span><span>Tahap</span><span>Skor</span><span>Kenapa muncul</span><span>Langkah berikutnya</span><span>Waktu</span></div>
            {initialLoading ? <SignalTableSkeleton /> : filtered.slice(0, 40).map((signal, index) => {
              const confidence = Number(signal.confidence ?? signal.score ?? 0);
              const scored = hasSignalScore(signal);
              const signalStage = lifecycle(signal);
              const evidence = signal.conditions || [];
              return (
                <button key={signal.id} className={`table-row signal-row-enter ${selected?.id === signal.id ? "selected" : ""}`} style={{ animationDelay: `${Math.min(index, 10) * 32}ms` }} onClick={() => setSelectedId(signal.id)}>
                  <span className="token-cell">
                    <TokenMark name={signal.name || signal.token} logo={signal.tokenLogoUrl || signal.logoUrl} seed={signal.tokenAddress} mint={signal.tokenAddress} />
                    <span><b>{signal.pair || signal.name || signal.token}</b><small>{humanizeSource(signal.source)}</small></span>
                  </span>
                  <span className="signal-stage"><Badge tone={lifecycleTone(signalStage)}>{lifecycleLabel(signalStage)}</Badge><small>{humanizeSignalType(signal.channel === "decision" ? "decision" : signal.signalType || signal.kind)}</small></span>
                  {scored
                    ? <span className="confidence-cell"><b>{Math.round(confidence)}%</b><ProgressBar value={confidence} tone={confidence >= 75 ? "green" : confidence >= 60 ? "cyan" : "red"} /></span>
                    : <span className="confidence-cell unscored"><b>Belum dinilai</b><small>Temuan awal</small></span>}
                  <span className="signal-evidence"><b>{humanizeSignalText(evidence[0], humanizeSignalText(signal.reason))}</b><small>{humanizeSignalText(evidence[1], signal.channel === "decision" ? humanizeSource(signal.strategyName) : "Klik untuk melihat seluruh konteks")}</small></span>
                  <span className="signal-action">{humanizeSignalText(signal.suggestedAction || signal.action, "Pantau perkembangan signal.")}</span>
                  <span className="signal-time"><b>{relativeSignalTime(signal.detectedAt)}</b><small>{clock(signal.detectedAt)} WIB</small></span>
                </button>
              );
            })}
            {!initialLoading && !filtered.length ? (
              <SignalEmpty
                loading={false}
                view={view}
                entriesEnabled={entriesEnabled}
                scannerEnabled={scannerEnabled}
                lastScannerAt={activity?.lastScannerAt || null}
                lastDecisionAt={activity?.lastDecisionAt || null}
                hasSourceRows={feedRows.length > 0}
                hasScannerRows={scannerRows.length > 0}
                hasDecisionRows={recentDecisions.length > 0}
                onChangeView={changeView}
                error={signalsError}
                onRetry={() => void refresh()}
              />
            ) : null}
          </div>
        </Panel>

        <div className="signals-side">
          <Panel
            title={view === "decisions" ? "RINGKASAN 24 JAM" : "SEBARAN SAAT INI"}
            className="feed-distribution-panel"
            icon={<Target size={17} />}
            action={<InfoPopover title="Arti sebaran status"><p>Grafik menunjukkan komposisi data pada tab yang sedang dibuka. <b>Info Awal</b> adalah temuan mentah, <b>Pantau</b> menunggu konfirmasi, dan <b>Siap Ditinjau</b> sudah lolos pemeriksaan awal.</p></InfoPopover>}
          >
            {initialLoading ? <SignalDistributionSkeleton /> : distribution.length ? (
              <div className="signal-distribution">
                <div className="signal-distribution-main">
                  <div className="signal-donut">
                    <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="value" nameKey="name" innerRadius={43} outerRadius={58} paddingAngle={3} cornerRadius={4} stroke="rgba(4, 15, 28, .9)" strokeWidth={2}>{distribution.map((entry) => <Cell key={entry.name} fill={STAGE_COLOURS[entry.name]} />)}</Pie><Tooltip contentStyle={{ background: "#07111f", border: "1px solid #1e3853", borderRadius: 8, fontSize: 10 }} formatter={(value) => [value, "Jumlah"]} labelFormatter={(label) => lifecycleLabel(String(label))} /></PieChart></ResponsiveContainer>
                    <div className="signal-donut-center"><small>TOTAL</small><strong>{distributionTotal}</strong><span>{view === "decisions" ? "keputusan" : "signal live"}</span></div>
                  </div>
                  <div className="signal-status-list">
                    {distribution.map((entry) => {
                      const percent = distributionTotal ? entry.value / distributionTotal * 100 : 0;
                      return (
                        <div className="signal-status-item" key={entry.name}>
                          <div><span><i style={{ background: STAGE_COLOURS[entry.name], boxShadow: `0 0 8px ${STAGE_COLOURS[entry.name]}66` }} /><em>{lifecycleLabel(entry.name)}</em></span><b>{entry.value}<small>{pct(percent)}</small></b></div>
                          <span className="signal-status-track"><i style={{ width: `${Math.max(3, percent)}%`, background: STAGE_COLOURS[entry.name] }} /></span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                {dominantDistribution ? <div className={`signal-distribution-insight tone-${lifecycleTone(dominantDistribution.name)}`}><Target size={14} /><span><b>Dominan: {lifecycleLabel(dominantDistribution.name)}</b><small>{distributionInsight(dominantDistribution.name, view)}</small></span></div> : null}
              </div>
            ) : <EmptyState title={signalsError ? "Sebaran belum dapat dimuat" : "Belum ada data pada tab ini"} detail={signalsError ? "Coba lagi untuk mengambil ringkasan terbaru." : view === "decisions" ? "Keputusan strategi akan dirangkum di sini." : "Coba buka Scanner sekarang untuk melihat temuan awal."} />}
          </Panel>
          <Panel
            title="RINCIAN SIGNAL"
            className="signal-inspector-panel"
            icon={<Sparkles size={17} />}
            action={selected ? <div className="signal-heading-actions"><Badge tone={lifecycleTone(lifecycle(selected))}>{lifecycleLabel(lifecycle(selected))}</Badge><InfoPopover title={lifecycleLabel(lifecycle(selected))}><p>{lifecycleDescription(lifecycle(selected))}</p></InfoPopover></div> : null}
          >
            {initialLoading ? <SignalInspectorSkeleton /> : selected ? <SignalInspector signal={selected} /> : <SignalInspectorEmpty entriesEnabled={entriesEnabled} scannerEnabled={scannerEnabled} lastDecisionAt={activity?.lastDecisionAt || null} />}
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
    <div className="signal-empty-state"><Clock3 size={23} /><strong>Belum ada keputusan dalam 24 jam</strong><span>Saat strategi menilai kandidat, hasil entry dan penolakannya akan disimpan di sini.</span>{hasScannerRows ? <button type="button" onClick={() => onChangeView("scanner")}>Lihat scanner sekarang</button> : null}</div>
  );
  if (view === "actionable" && (hasScannerRows || hasDecisionRows)) return (
    <div className="signal-empty-state"><Search size={23} /><strong>Belum ada peluang aktif</strong><span>Ini bukan berarti scanner kosong. Kandidat saat ini masih berupa informasi awal atau sudah masuk riwayat keputusan.</span><div>{hasScannerRows ? <button type="button" onClick={() => onChangeView("scanner")}>Lihat temuan scanner</button> : null}{hasDecisionRows ? <button type="button" onClick={() => onChangeView("decisions")}>Buka riwayat 24 jam</button> : null}</div></div>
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
  return <div className="signal-empty-state"><Search size={23} /><strong>{paused ? "Pencarian baru sedang dijeda" : "Belum ada signal live"}</strong><span>{detail}</span>{lastActivity ? <small>Aktivitas terakhir: {clock(lastActivity)} WIB</small> : null}{hasDecisionRows ? <button type="button" onClick={() => onChangeView("decisions")}>Buka riwayat 24 jam</button> : null}{paused ? <a href="#/settings">Buka Pengaturan</a> : null}</div>;
}

function SignalInspectorEmpty({ entriesEnabled, scannerEnabled, lastDecisionAt }: { entriesEnabled: boolean; scannerEnabled: boolean; lastDecisionAt: string | null }) {
  const paused = !entriesEnabled || !scannerEnabled;
  return <div className="signal-inspector-empty"><Sparkles size={22} /><strong>{paused ? "Entry dijeda, bukan data hilang" : "Pilih satu signal"}</strong><span>{paused ? "Gunakan Riwayat 24 jam untuk melihat keputusan sebelumnya, atau buka Pengaturan saat ingin menyalakan entry lagi." : "Klik satu baris untuk membaca alasan kemunculan, bukti yang terlihat, risiko, dan langkah berikutnya."}</span>{lastDecisionAt ? <small>Keputusan terakhir: {clock(lastDecisionAt)} WIB</small> : null}{paused ? <a href="#/settings">Buka Pengaturan</a> : null}</div>;
}

function SignalInspector({ signal }: { signal: CharonSignal }) {
  const [copied, setCopied] = useState(false);
  const confidence = Number(signal.confidence ?? signal.score ?? 0);
  const scored = hasSignalScore(signal);
  const conditions = signal.conditions || [];
  const risks = signal.riskNotes || [];
  const facts = signal.scoreBreakdown || [];
  const mint = signal.tokenAddress || signal.mint || "";
  const chartUrl = mint ? `https://jup.ag/tokens/${encodeURIComponent(mint)}` : "";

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
      <div className="selected-signal-title"><TokenMark name={signal.name || signal.token} logo={signal.tokenLogoUrl || signal.logoUrl} seed={mint} mint={mint} /><div><strong>{signal.pair || signal.name || signal.token}</strong><span>{humanizeSource(signal.source)} · {humanizeSignalType(signal.channel === "decision" ? "decision" : signal.signalType || signal.kind)}</span></div></div>
      {mint ? <div className="signal-mint-row"><span><small>Mint token</small><code>{mint}</code></span><button type="button" onClick={copyMint} aria-label="Salin mint token">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Tersalin" : "Salin"}</button></div> : null}
      <div className="signal-metrics">
        <div><span>Skor strategi</span>{scored ? <><strong className={confidence >= 75 ? "text-positive" : "text-cyan"}>{Math.round(confidence)}%</strong><ProgressBar value={confidence} tone={confidence >= 75 ? "green" : confidence >= 60 ? "cyan" : "red"} /></> : <><strong className="signal-unscored-value">Belum dinilai</strong><small>Masih temuan awal</small></>}</div>
        <div><span>Status</span><strong>{lifecycleLabel(lifecycle(signal))}</strong><small>{lifecycleDescription(lifecycle(signal))}</small></div>
        <div><span>Terdeteksi</span><strong>{relativeSignalTime(signal.detectedAt)}</strong><small>{clock(signal.detectedAt)} WIB</small></div>
      </div>
      {facts.length ? <section className="signal-snapshot"><b>Ringkasan angka</b><div>{facts.map((fact, index) => <span key={`${fact.label}-${index}`}><small>{humanizeSignalText(fact.label, fact.label)}</small><strong>{humanizeSignalText(fact.value, fact.value)}</strong></span>)}</div></section> : null}
      <section><b>Alasan utama</b><p>{humanizeSignalText(signal.reason)}</p></section>
      <div className="inspector-columns">
        <section><b>Bukti yang terlihat</b>{conditions.length ? conditions.map((condition, index) => <p key={`${condition}-${index}`} className="check-line"><CheckCircle2 size={13} />{humanizeSignalText(condition)}</p>) : <p>Belum ada bukti tambahan dari sumber data.</p>}</section>
        <section><b>Catatan risiko</b>{risks.length ? risks.map((risk, index) => <p key={`${risk}-${index}`} className="risk-line"><ShieldAlert size={13} />{humanizeSignalText(risk)}</p>) : <p>Belum ada catatan risiko khusus.</p>}</section>
      </div>
      <section className="suggested-action"><b>Langkah berikutnya</b><p>{humanizeSignalText(signal.suggestedAction || signal.action, "Pantau perkembangan dan tunggu keputusan strategi.")}</p>{chartUrl ? <a href={chartUrl} target="_blank" rel="noreferrer">Buka chart token <ExternalLink size={12} /></a> : null}</section>
    </div>
  );
}
