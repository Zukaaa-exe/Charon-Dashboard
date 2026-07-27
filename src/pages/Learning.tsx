import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BarChart3,
  Bot,
  BrainCircuit,
  Check,
  CheckCircle2,
  Clock3,
  Database,
  GitBranch,
  LoaderCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { agentApi, type LearningLesson, type LearningPreview, type LearningRun, useDashboardData } from "../lib/data";
import { pct, relativeDate, sol } from "../lib/format";
import { Badge, Button, EmptyState, InfoPopover, PageIntro, Panel } from "../components/ui";

type LearningWindow = "6h" | "12h" | "24h" | "3d" | "7d";
type LessonFilter = "pending" | "active" | "dismissed";
type Tone = "cyan" | "green" | "violet" | "amber" | "red";

const WINDOW_OPTIONS: Array<{ value: LearningWindow; label: string }> = [
  { value: "6h", label: "6 jam" },
  { value: "12h", label: "12 jam" },
  { value: "24h", label: "24 jam" },
  { value: "3d", label: "3 hari" },
  { value: "7d", label: "7 hari" },
];

const LESSON_FILTERS: Array<{ value: LessonFilter; label: string }> = [
  { value: "pending", label: "Perlu review" },
  { value: "active", label: "Aktif" },
  { value: "dismissed", label: "Diarsipkan" },
];

function windowLabel(value: string) {
  return WINDOW_OPTIONS.find((item) => item.value === value)?.label || value;
}

function lessonTone(status: string): Tone {
  if (status === "active") return "green";
  if (status === "pending") return "amber";
  if (status === "dismissed") return "red";
  return "violet";
}

function lessonStatusLabel(status: string) {
  if (status === "active") return "AKTIF";
  if (status === "pending") return "MENUNGGU REVIEW";
  if (status === "dismissed") return "DIARSIPKAN";
  return status.toUpperCase();
}

function evidenceLabel(key: string) {
  const labels: Record<string, string> = {
    route: "Rute signal",
    count: "Trade selesai",
    wins: "Menang",
    losses: "Kalah",
    pnlPercent: "Total PnL",
    pnlSol: "PnL SOL",
    winRate: "Win rate",
    avgPnlPercent: "Rata-rata PnL",
    slWorstCount: "SL pada sampel terburuk",
    closed: "Trade selesai",
  };
  return labels[key] || key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
}

function evidenceValue(key: string, value: unknown) {
  if (typeof value === "number") {
    if (/Percent|winRate/i.test(key)) return pct(value);
    if (/Sol$/i.test(key)) return sol(value, true);
    return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value);
  }
  if (typeof value === "string") return value.replace(/_/g, " ");
  if (Array.isArray(value)) return `${value.length} item`;
  if (value && typeof value === "object") return "Rincian tersedia";
  return "—";
}

function LearningStatCard({ icon, label, value, detail, tone, helpTitle, children }: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail: ReactNode;
  tone: Tone;
  helpTitle: string;
  children: ReactNode;
}) {
  return (
    <Panel className={`learning-stat-card tone-${tone}`}>
      <div className="learning-stat-icon">{icon}</div>
      <div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>
      <InfoPopover title={helpTitle}>{children}</InfoPopover>
    </Panel>
  );
}

function LearningLoading() {
  return <span className="learning-loading-value" aria-label="Memuat" />;
}

export function LearningPage() {
  const { lessons, learningHistory, loading, refresh } = useDashboardData();
  const [windowValue, setWindowValue] = useState<LearningWindow>("24h");
  const [preview, setPreview] = useState<LearningPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [filter, setFilter] = useState<LessonFilter>("pending");
  const [message, setMessage] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const loadPreview = useCallback(async (signal?: AbortSignal) => {
    setPreviewLoading(true);
    setPreviewError("");
    try {
      const next = await agentApi.learningPreview(windowValue, signal);
      setPreview(next);
    } catch (error) {
      if (signal?.aborted) return;
      setPreviewError(error instanceof Error ? error.message : "Preview learning belum dapat dimuat.");
    } finally {
      if (!signal?.aborted) setPreviewLoading(false);
    }
  }, [windowValue]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPreview(controller.signal);
    return () => controller.abort();
  }, [loadPreview]);

  const runtime = preview?.runtime || null;
  const positions = preview?.summary.positions;
  const llmReady = runtime?.llm.ready === true;
  const strategyUsesLlm = runtime?.strategy.useLlm === true;
  const entryMisconfigured = strategyUsesLlm && !llmReady;
  const pendingLessons = lessons.filter((lesson) => lesson.status === "pending");
  const activeLessons = lessons.filter((lesson) => lesson.status === "active");
  const dismissedLessons = lessons.filter((lesson) => lesson.status === "dismissed");
  const lessonsByFilter = filter === "pending" ? pendingLessons : filter === "active" ? activeLessons : dismissedLessons;
  const closedEvidence = Number(positions?.closed || 0);
  const canRun = closedEvidence > 0 && !previewLoading && !busyAction;

  const run = async () => {
    setBusyAction("run");
    setMessage(null);
    try {
      const result = await agentApi.runLearning(windowValue);
      await refresh();
      await loadPreview();
      const engine = String(result.engine || "statistical") === "llm" ? "LLM" : "analisis statistik";
      setFilter("pending");
      setMessage({ tone: "success", text: `Learning run selesai dengan ${engine}. Lesson baru masuk antrean review dan belum memengaruhi keputusan bot.` });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Learning run gagal dijalankan." });
    } finally {
      setBusyAction(null);
    }
  };

  const approve = async (lesson: LearningLesson) => {
    setBusyAction(`approve-${lesson.id}`);
    setMessage(null);
    try {
      await agentApi.approveLesson(lesson.id);
      await refresh();
      setMessage({
        tone: "success",
        text: strategyUsesLlm
          ? "Lesson disetujui dan dapat dipakai pada prompt screening LLM berikutnya."
          : "Lesson disetujui dan disimpan. Karena entry masih rule-based, lesson belum mengubah keputusan entry.",
      });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Lesson gagal disetujui." });
    } finally {
      setBusyAction(null);
    }
  };

  const dismiss = async (lesson: LearningLesson) => {
    if (!window.confirm("Arsipkan lesson ini? Lesson tidak akan digunakan oleh prompt LLM.")) return;
    setBusyAction(`dismiss-${lesson.id}`);
    setMessage(null);
    try {
      await agentApi.dismissLesson(lesson.id);
      await refresh();
      setExpanded((current) => current === lesson.id ? null : current);
      setMessage({ tone: "info", text: "Lesson diarsipkan dan tidak akan digunakan oleh prompt LLM." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Lesson gagal diarsipkan." });
    } finally {
      setBusyAction(null);
    }
  };

  const engineDescription = entryMisconfigured
    ? "Strategi meminta LLM, tetapi layanan atau API key belum siap. Jangan jalankan mode ini untuk entry."
    : strategyUsesLlm
      ? "Entry dipilih LLM. Hanya lesson yang kamu setujui yang dapat masuk ke prompt screening."
      : llmReady
        ? "Entry tetap memakai aturan strategi; LLM hanya dipakai untuk menyusun lesson."
        : "Entry dan lesson memakai analisis deterministik. Sistem tetap dapat belajar dari statistik trade.";

  return (
    <>
      <PageIntro
        title="Learning Lab"
        description="Ubah bukti trade menjadi lesson yang dapat direview—tanpa mengubah aturan atau prompt secara diam-diam."
      />

      {message ? <div className={`learning-message ${message.tone}`} role="status">{message.tone === "error" ? <AlertTriangle /> : <CheckCircle2 />}<span>{message.text}</span><button type="button" aria-label="Tutup pesan" onClick={() => setMessage(null)}><X /></button></div> : null}

      <section className={`learning-engine-banner ${entryMisconfigured ? "critical" : ""}`}>
        <div className="learning-engine-intro">
          <span className="learning-engine-orb"><BrainCircuit /></span>
          <div>
            <span className="eyebrow">ENGINE MAP</span>
            <h2>{strategyUsesLlm ? "LLM-assisted strategy" : "Rule-based strategy"}</h2>
            <p>{engineDescription}</p>
          </div>
        </div>
        <div className="learning-engine-flow">
          <div className={strategyUsesLlm ? "mode-llm" : "mode-rule"}><Bot /><span><small>ENTRY ENGINE</small><b>{strategyUsesLlm ? "LLM Assisted" : "Rule-based"}</b><em>{runtime?.strategy.name || "Memuat strategi…"}</em></span></div>
          <i>→</i>
          <div className={llmReady ? "mode-llm" : "mode-rule"}><BrainCircuit /><span><small>LESSON ENGINE</small><b>{llmReady ? runtime?.llm.model : "Statistical"}</b><em>{llmReady ? runtime?.llm.provider : "Fallback deterministik"}</em></span></div>
          <i>→</i>
          <div className="mode-review"><ShieldCheck /><span><small>REVIEW GATE</small><b>Persetujuan manual</b><em>{strategyUsesLlm ? "Hanya approved → prompt" : "Belum memengaruhi entry"}</em></span></div>
        </div>
        <div className="learning-engine-health">
          <div className="learning-engine-status-row"><span className={llmReady ? "ready" : "offline"}><i />{llmReady ? "LLM SIAP" : "LLM NONAKTIF"}</span><InfoPopover title="Kesiapan LLM"><p>LLM siap jika <b>ENABLE_LLM=true</b> dan <b>LLM_API_KEY</b> tersedia saat proses agent dimulai.</p><dl><div><dt>Entry</dt><dd>Ditentukan oleh <code>strategy.useLlm</code></dd></div><div><dt>Learning</dt><dd>Dapat memakai LLM walau entry tetap rule-based</dd></div><div><dt>Keamanan</dt><dd>Lesson baru selalu menunggu review manual</dd></div></dl></InfoPopover></div>
          <div className="learning-run-v2 learning-engine-run">
            <label>
              <span>Jendela bukti</span>
              <select aria-label="Jendela bukti" value={windowValue} onChange={(event) => setWindowValue(event.target.value as LearningWindow)}>
                {WINDOW_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <Button tone="primary" onClick={() => void run()} disabled={!canRun}>
              {busyAction === "run" ? <LoaderCircle className="learning-spin" /> : llmReady ? <Sparkles /> : <Play />}
              {busyAction === "run" ? "Menganalisis…" : llmReady ? "Analisis dengan LLM" : "Buat lesson statistik"}
            </Button>
          </div>
          <ul>
            <li className={runtime?.llm.enabled ? "pass" : ""}><Check />Layanan diaktifkan</li>
            <li className={runtime?.llm.configured ? "pass" : ""}><Check />API key tersedia</li>
            <li className="pass"><Check />Review gate aktif</li>
          </ul>
        </div>
      </section>

      <div className="learning-stats-v2">
        <LearningStatCard icon={<Database />} label={`EVIDENCE · ${windowLabel(windowValue).toUpperCase()}`} value={previewLoading ? <LearningLoading /> : closedEvidence} detail={`${positions?.opened || 0} dibuka · ${positions?.open || 0} masih open`} tone="cyan" helpTitle="Evidence yang dianalisis">
          <p>Hanya posisi <b>dry-run</b> yang dibuka dalam jendela terpilih. Lesson menjadi lebih kredibel setelah tersedia beberapa trade selesai.</p>
        </LearningStatCard>
        <LearningStatCard icon={<BarChart3 />} label="HASIL SAMPEL" value={previewLoading ? <LearningLoading /> : positions?.winRate == null ? "—" : pct(positions.winRate)} detail={`${positions?.wins || 0} menang · ${positions?.losses || 0} kalah · ${sol(positions?.totalPnlSol || 0, true)}`} tone={Number(positions?.totalPnlSol || 0) >= 0 ? "green" : "red"} helpTitle="Hasil sampel learning">
          <p>Win rate dan PnL dipakai sebagai evidence. Nilai ini bukan jaminan performa berikutnya dan tidak langsung mengubah filter strategi.</p>
        </LearningStatCard>
        <LearningStatCard icon={<Clock3 />} label="PERLU REVIEW" value={loading ? <LearningLoading /> : pendingLessons.length} detail="Belum masuk prompt LLM" tone="amber" helpTitle="Antrean review">
          <p>Lesson hasil run masuk ke sini terlebih dahulu. Baca evidence lalu pilih <b>Setujui</b> atau <b>Arsipkan</b>.</p>
        </LearningStatCard>
        <LearningStatCard icon={<CheckCircle2 />} label="LESSON AKTIF" value={loading ? <LearningLoading /> : activeLessons.length} detail={strategyUsesLlm ? "Maksimal 6 lesson terbaru ke prompt" : "Tersimpan; entry masih rule-based"} tone="violet" helpTitle="Lesson aktif">
          <p>Jika entry engine memakai LLM, maksimal enam lesson aktif terbaru disertakan dalam prompt kandidat. Pada mode rule-based, lesson hanya menjadi catatan evaluasi.</p>
        </LearningStatCard>
      </div>

      {previewError ? <div className="learning-preview-error"><AlertTriangle /><span>{previewError}</span><button type="button" onClick={() => void loadPreview()}><RefreshCw /> Coba lagi</button></div> : null}

      <div className="learning-dashboard-v2">
        <Panel
          title="LESSON REVIEW"
          icon={<BrainCircuit size={17} />}
          className="learning-review-panel"
          action={<div className="learning-lesson-tabs">{LESSON_FILTERS.map((item) => {
            const count = item.value === "pending" ? pendingLessons.length : item.value === "active" ? activeLessons.length : dismissedLessons.length;
            return <button type="button" key={item.value} className={filter === item.value ? "active" : ""} onClick={() => { setFilter(item.value); setExpanded(null); }}>{item.label}<b>{count}</b></button>;
          })}</div>}
        >
          <div className="learning-review-note"><ShieldCheck /><span><b>Human-in-the-loop aktif.</b> Hasil analisis tidak digunakan sampai kamu menyetujuinya.</span><InfoPopover title="Alur lesson"><p><b>Run → Pending → Review → Active/Archived.</b> Status Active baru memengaruhi screening jika strategi juga menggunakan LLM.</p></InfoPopover></div>
          <div className="lesson-list-v2">
            {lessonsByFilter.map((lesson, index) => {
              const isExpanded = expanded === lesson.id;
              const isBusy = busyAction?.endsWith(`-${lesson.id}`) === true;
              return (
                <article key={lesson.id} className={`${isExpanded ? "expanded" : ""} status-${lesson.status}`} style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}>
                  <button type="button" className="lesson-main-v2" onClick={() => setExpanded(isExpanded ? null : lesson.id)}>
                    <span className="lesson-number-v2">{String(lesson.id).padStart(2, "0")}</span>
                    <span className="lesson-copy-v2"><span><Badge tone={lessonTone(lesson.status)}>{lessonStatusLabel(lesson.status)}</Badge><small><Clock3 />{relativeDate(new Date(lesson.createdAtMs).toISOString())}</small></span><strong>{lesson.lesson}</strong><em>{isExpanded ? "Tutup evidence" : "Lihat evidence dan tindakan"}</em></span>
                  </button>
                  {isExpanded ? (
                    <div className="lesson-evidence-v2">
                      <header><span><GitBranch /> Evidence run #{lesson.runId}</span><small>Lesson tidak mengubah parameter TP, SL, atau filter.</small></header>
                      <div className="lesson-evidence-grid">{Object.entries(lesson.evidence || {}).filter(([, value]) => !Array.isArray(value) && !(value && typeof value === "object")).map(([key, value]) => <div key={key}><span>{evidenceLabel(key)}</span><b>{evidenceValue(key, value)}</b></div>)}</div>
                      {Object.values(lesson.evidence || {}).some((value) => Array.isArray(value) || value && typeof value === "object") ? <details><summary>Data evidence lengkap</summary><pre>{JSON.stringify(lesson.evidence, null, 2)}</pre></details> : null}
                      <div className="lesson-actions-v2">
                        {lesson.status !== "active" && lesson.status !== "dismissed" ? <Button tone="primary" onClick={() => void approve(lesson)} disabled={isBusy}>{isBusy ? <LoaderCircle className="learning-spin" /> : <Check />}Setujui lesson</Button> : null}
                        {lesson.status === "dismissed" ? <Button onClick={() => void approve(lesson)} disabled={isBusy}>{isBusy ? <LoaderCircle className="learning-spin" /> : <RefreshCw />}Aktifkan kembali</Button> : null}
                        {lesson.status !== "dismissed" ? <Button tone="danger" onClick={() => void dismiss(lesson)} disabled={isBusy}><X />Arsipkan</Button> : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
            {!lessonsByFilter.length ? <EmptyState loading={loading} title={filter === "pending" ? "Tidak ada lesson yang menunggu review" : filter === "active" ? "Belum ada lesson aktif" : "Belum ada lesson yang diarsipkan"} detail={filter === "pending" ? closedEvidence ? "Jalankan learning window untuk membuat lesson dari evidence terbaru." : "Kumpulkan trade selesai terlebih dahulu." : filter === "active" ? "Lesson yang kamu setujui akan muncul di sini." : "Lesson yang tidak dipakai akan tersimpan di sini."} /> : null}
          </div>
        </Panel>

        <div className="learning-side-v2">
          <Panel title={`EVIDENCE SNAPSHOT · ${windowLabel(windowValue).toUpperCase()}`} icon={<Database size={17} />} className="learning-evidence-panel" action={<InfoPopover title="Snapshot evidence"><p>Preview ini bersifat read-only dan selalu mengikuti jendela yang dipilih. Menjalankan learning tidak membuka atau menutup posisi.</p></InfoPopover>}>
            {previewLoading ? <div className="learning-evidence-skeleton"><i /><i /><i /><i /></div> : positions ? (
              <div className="learning-evidence-body">
                <div className="learning-evidence-summary"><div><span>Trade selesai</span><b>{positions.closed}</b></div><div><span>Rata-rata PnL</span><b className={Number(positions.avgPnlPercent || 0) >= 0 ? "text-positive" : "text-negative"}>{positions.avgPnlPercent == null ? "—" : pct(positions.avgPnlPercent, true)}</b></div><div><span>Total PnL</span><b className={positions.totalPnlSol >= 0 ? "text-positive" : "text-negative"}>{sol(positions.totalPnlSol, true)}</b></div></div>
                <div className="learning-readiness"><span className={positions.closed >= 5 ? "ready" : "limited"}><i />{positions.closed >= 5 ? "EVIDENCE CUKUP" : "SAMPEL TERBATAS"}</span><p>{positions.closed >= 5 ? "Cukup untuk membandingkan pola awal, tetap review sebelum dipakai." : "Kumpulkan sedikitnya 5 trade selesai agar lesson lebih representatif."}</p></div>
                <div className="learning-route-list"><header><b>Performa per rute</b><span>{positions.byRoute.length} rute · menampilkan 3 teratas</span></header>{positions.byRoute.slice(0, 3).map((route, index) => <div key={route.route} className={index === 0 ? "top-route" : ""}><span><b>{route.route.replace(/_/g, " ")}{index === 0 ? <small className="top-route-label"><Sparkles /> Teratas</small> : null}</b><small>{route.count} trade · WR {route.winRate == null ? "—" : pct(route.winRate)}</small></span><em className={route.pnlPercent >= 0 ? "positive" : "negative"}>{pct(route.avgPnlPercent || 0, true)} avg</em></div>)}{!positions.byRoute.length ? <p>Belum ada rute dengan trade selesai.</p> : null}</div>
              </div>
            ) : <EmptyState title="Evidence belum tersedia" detail="Coba muat ulang preview learning." />}
          </Panel>

          <Panel title="RIWAYAT LEARNING" icon={<Clock3 size={17} />} className="learning-history-panel" action={<Badge tone="violet">{learningHistory.length} RUN</Badge>}>
            <div className="learning-history-v2">
              {learningHistory.map((run) => <LearningHistoryRow key={run.id} run={run} />)}
              {!learningHistory.length ? <EmptyState loading={loading} title="Belum ada learning run" detail="Run pertama akan tersimpan lengkap dengan engine, window, dan hasil sampelnya." /> : null}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

function LearningHistoryRow({ run }: { run: LearningRun }) {
  const summary = run.summary as { positions?: { closed?: number; wins?: number; losses?: number; winRate?: number | null; totalPnlSol?: number } };
  const positions = summary.positions || {};
  return (
    <article>
      <header><span><b>Run #{run.id}</b><Badge tone={run.engine === "llm" ? "violet" : "cyan"}>{run.engine === "llm" ? "LLM" : "STATISTIK"}</Badge></span><time>{relativeDate(new Date(run.createdAtMs).toISOString())}</time></header>
      <div><span><small>WINDOW</small><b>{Math.round(run.windowMs / 3_600_000)}h</b></span><span><small>SELESAI</small><b>{positions.closed || 0}</b></span><span><small>WIN RATE</small><b>{positions.winRate == null ? "—" : pct(positions.winRate)}</b></span></div>
      <footer><span>{run.lessons.length} lesson dibuat</span><b className={Number(positions.totalPnlSol || 0) >= 0 ? "text-positive" : "text-negative"}>{sol(positions.totalPnlSol || 0, true)}</b></footer>
    </article>
  );
}
