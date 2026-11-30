import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Clock3,
  Compass,
  EyeOff,
  FlaskConical,
  GitCompare,
  History,
  Layers,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import type {
  LearningTunerResponse,
  TunerBucket,
  TunerChange,
  TunerRecommendation,
  TunerScope,
  TunerTuningAction,
} from "../lib/dashboardClient";
import { pct, relativeDate, sol } from "../lib/format";
import { displaySol, MASKED_SOL, maskSolInText } from "../lib/privacy";
import { useHidePnl } from "../lib/useHidePnl";
import { Badge, Button, EmptyState, InfoPopover, PageIntro, Panel } from "../components/ui";

type TunerTab = "recommendations" | "patterns" | "experiments";
type Tone = "cyan" | "green" | "violet" | "amber";

const SCOPE_OPTIONS: Array<{ value: TunerScope; label: string }> = [
  { value: "experiment", label: "Eksperimen Aktif" },
  { value: "24h", label: "24 Jam" },
  { value: "3d", label: "3 Hari" },
  { value: "7d", label: "7 Hari" },
  { value: "30d", label: "30 Hari" },
  { value: "all", label: "Semua" },
];

function fmtVal(value: unknown, unit = "", hidePnl = false) {
  if (typeof value === "boolean") return value ? "Aktif" : "Nonaktif";
  if (value === null || value === undefined || value === "") return "—";
  if (hidePnl && String(unit).trim().toUpperCase() === "SOL") return MASKED_SOL;
  return `${value}${unit ? ` ${unit}`.replace(" %", "%") : ""}`;
}

function fmtDiffVal(field: string, label: string, value: unknown, hidePnl = false) {
  if (value === null || value === undefined || value === "") return "—";
  if (hidePnl && (/sol/i.test(field) || /\bsol\b/i.test(label))) return MASKED_SOL;
  const raw = String(value);
  return hidePnl ? maskSolInText(raw) : raw;
}

function deltaStr(val: number | null, suffix = "", digits = 1) {
  if (val == null || !Number.isFinite(val)) return "—";
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toFixed(digits)}${suffix}`;
}

function healthTone(status?: string): "green" | "amber" | "red" | "cyan" {
  if (status === "SEHAT") return "green";
  if (status === "PERLU_TUNING") return "amber";
  if (status === "BERISIKO") return "red";
  return "cyan";
}

function priorityTone(priority: string): "red" | "amber" | "cyan" {
  if (priority === "HIGH") return "red";
  if (priority === "MEDIUM") return "amber";
  return "cyan";
}

function StatCard({
  icon,
  label,
  value,
  detail,
  tone,
  helpTitle,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail: ReactNode;
  tone: Tone;
  helpTitle: string;
  children: ReactNode;
}) {
  return (
    <Panel className={`tuner-stat-card tone-${tone}`}>
      <div className="tuner-stat-icon">{icon}</div>
      <div className="tuner-stat-body">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
      <InfoPopover title={helpTitle}>{children}</InfoPopover>
    </Panel>
  );
}

function BucketList({
  buckets,
  emptyTitle,
  hidePnl = false,
}: {
  buckets: TunerBucket[];
  emptyTitle: string;
  hidePnl?: boolean;
}) {
  const maxAbsSol = Math.max(...buckets.map((b) => Math.abs(b.totalPnlSol || 0)), 0.01);
  if (!buckets.length) return <EmptyState title={emptyTitle} />;
  return (
    <div className="tuner-bucket-list">
      {buckets.map((b) => {
        const isPos = (b.totalPnlSol || 0) > 0;
        const isNeg = (b.totalPnlSol || 0) < 0;
        const barW = b.trades ? Math.max(6, Math.min(100, (Math.abs(b.totalPnlSol || 0) / maxAbsSol) * 100)) : 0;
        return (
          <div key={b.key} className={`tuner-bucket-row ${b.trades === 0 ? "is-empty" : ""}`}>
            <div className="tuner-bucket-meta">
              <b>{b.label}</b>
              <small>{b.trades} trade · WR {b.winRate == null ? "—" : pct(b.winRate)}</small>
            </div>
            <div className="tuner-bucket-bar-wrap">
              <div className="tuner-bucket-bar-track">
                {barW > 0 ? <i className={isNeg ? "neg" : "pos"} style={{ width: `${barW}%` }} /> : null}
              </div>
              <div className="tuner-bucket-nums">
                <strong className={isPos ? "text-positive" : isNeg ? "text-negative" : ""}>
                  {displaySol(b.totalPnlSol || 0, hidePnl, true)}
                </strong>
                <small>{b.avgPnlPct == null ? "—" : `${pct(b.avgPnlPct, true)} avg`}</small>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function LearningPage() {
  const { hidePnl } = useHidePnl();
  const { refresh: refreshGlobal } = useDashboardData();
  const [scope, setScope] = useState<TunerScope>("experiment");
  const [activeTab, setActiveTab] = useState<TunerTab>("recommendations");
  const [tuner, setTuner] = useState<LearningTunerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [confirmRecId, setConfirmRecId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const [expandedExpId, setExpandedExpId] = useState<string | null>(null);

  const loadTuner = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await agentApi.learningTuner(scope, signal);
      setTuner(data);
    } catch (err) {
      if (signal?.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat Strategy Tuner.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadTuner(ctrl.signal);
    return () => ctrl.abort();
  }, [loadTuner]);

  const handleApply = async (rec: TunerRecommendation) => {
    setBusyKey(`apply:${rec.id}`);
    setNotice(null);
    try {
      await agentApi.applyTunerRecommendation({
        recommendationId: rec.id,
        title: rec.title,
        category: rec.category,
        changes: rec.changes,
        evidence: { sampleSize: rec.sampleSize, confidence: rec.confidence, scope },
      });
      setConfirmRecId(null);
      await Promise.all([loadTuner(), refreshGlobal()]);
      setNotice({ tone: "success", text: `"${rec.title}" diterapkan ke Settings. Eksperimen baru otomatis berjalan untuk melacak Before vs After.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Gagal menerapkan tuning ke Settings." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRollback = async (actionId: number, label: string) => {
    setBusyKey(`rollback:${actionId}`);
    setNotice(null);
    try {
      await agentApi.rollbackTunerAction(actionId, "OPERATOR_ROLLBACK");
      await Promise.all([loadTuner(), refreshGlobal()]);
      setNotice({ tone: "info", text: `Rollback selesai untuk "${label}". Nilai Settings kembali ke baseline sebelum tuning.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Gagal rollback tuning." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismiss = async (rec: TunerRecommendation) => {
    setBusyKey(`dismiss:${rec.id}`);
    setNotice(null);
    try {
      await agentApi.dismissTunerRecommendation({
        recommendationId: rec.id,
        title: rec.title,
        category: rec.category,
        evidence: { sampleSize: rec.sampleSize },
      });
      if (confirmRecId === rec.id) setConfirmRecId(null);
      await loadTuner();
      setNotice({ tone: "info", text: `Rekomendasi "${rec.title}" diabaikan. Kamu masih bisa memulihkannya kapan saja.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Gagal mengabaikan rekomendasi." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestore = async (actionId: number) => {
    setBusyKey(`restore:${actionId}`);
    setNotice(null);
    try {
      await agentApi.restoreTunerAction(actionId);
      await loadTuner();
      setNotice({ tone: "success", text: "Rekomendasi dipulihkan ke daftar aktif." });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Gagal memulihkan rekomendasi." });
    } finally {
      setBusyKey(null);
    }
  };

  const allRecs = tuner?.recommendations || [];
  const visibleRecs = allRecs.filter((r) => (showDismissed ? r.dismissed : !r.dismissed));
  const actionableActiveCount = allRecs.filter((r) => !r.dismissed && r.actionable && !r.alreadyApplied).length;
  const dismissedCount = allRecs.filter((r) => r.dismissed).length;
  const appliedCount = (tuner?.tuningHistory || []).filter((h) => h.status === "applied").length;
  const comp = tuner?.experiments.comparison || null;
  const exec = tuner?.executionProfile;
  const ov = tuner?.overview;

  return (
    <>
      <PageIntro
        title="AI Learning · Strategy Tuner"
        description="Diagnosa pola menang/kalah real-time, rekomendasi tuning terukur ke Settings, serta pembanding eksperimen Before vs After."
        actions={
          <div className="tuner-scope-controls">
            <label className="tuner-scope-select-wrap">
              <span>Cakupan Bukti</span>
              <select
                aria-label="Cakupan bukti tuning"
                value={scope}
                onChange={(e) => setScope(e.target.value as TunerScope)}
              >
                {SCOPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
            <Button type="button" onClick={() => void loadTuner()} disabled={loading}>
              <RefreshCw className={loading ? "tuner-spin" : ""} size={15} />
              Refresh
            </Button>
          </div>
        }
      />

      {notice ? (
        <div className={`tuner-notice tone-${notice.tone}`} role="status">
          {notice.tone === "error" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{notice.text}</span>
          <button type="button" aria-label="Tutup pesan" onClick={() => setNotice(null)}><X size={15} /></button>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="tuner-notice tone-error" role="alert">
          <AlertTriangle size={16} />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {tuner?.evidenceFallback?.active ? (
        <div className="tuner-notice tone-info">
          <Sparkles size={16} />
          <span>
            Eksperimen aktif baru mengumpulkan {tuner.evidenceFallback.currentExperimentTrades} trade selesai —
            diagnosa & rekomendasi tetap menampilkan baseline {tuner.evidenceFallback.fallbackTrades} trade ({tuner.evidenceFallback.windowLabel}) serta status tuning aktif.
          </span>
        </div>
      ) : null}

      <div className="tuner-stat-grid">
        <StatCard
          icon={<Activity />}
          label="SKOR KESEHATAN STRATEGI"
          value={tuner ? <span className="tuner-score-val">{tuner.health.score}<small>/100</small></span> : "—"}
          detail={
            tuner ? (
              <span className="tuner-stat-inline">
                <Badge tone={healthTone(tuner.health.status)}>{tuner.health.status}</Badge>
                <span>{tuner.strategy.id}{tuner.strategy.version ? ` v${tuner.strategy.version}` : ""}</span>
              </span>
            ) : "Memuat…"
          }
          tone="cyan"
          helpTitle="Skor Kesehatan Strategi"
        >
          <p>Gabungan 4 indikator: Win Rate, Profit Factor, Disiplin SL/Dump &lt;1m, dan Robustness tanpa best winner.</p>
          {tuner?.health.breakdown.map((b) => (
            <div key={b.id} className="tuner-pop-row"><span>{b.label}</span><b>{b.score}/{b.max} · {hidePnl ? maskSolInText(b.detail) : b.detail}</b></div>
          ))}
        </StatCard>

        <StatCard
          icon={<Sliders />}
          label="REKOMENDASI SIAP TERAPKAN"
          value={actionableActiveCount}
          detail={`${allRecs.filter((r) => !r.dismissed && !r.actionable).length} advisory pola · ${ov?.closedTrades ?? 0} trade teranalisa`}
          tone="amber"
          helpTitle="Rekomendasi Tuning"
        >
          <p>Usulan parameter exit/sizing berbasis bukti historis. Config hanya berubah jika kamu menekan konfirmasi Terapkan.</p>
        </StatCard>

        <StatCard
          icon={<GitCompare />}
          label="EKSPERIMEN AKTIF VS SEBELUMNYA"
          value={ov ? <span className={ov.totalPnlSol >= 0 ? "text-positive" : "text-negative"}>{displaySol(ov.totalPnlSol, hidePnl, true)}</span> : "—"}
          detail={
            comp ? (
              <span className="tuner-stat-inline">
                <span className={(comp.deltas.winRate ?? 0) >= 0 ? "text-positive" : "text-negative"}>
                  WR {deltaStr(comp.deltas.winRate, "%")}
                </span>
                <span>·</span>
                <span className={(comp.deltas.avgPnlPct ?? 0) >= 0 ? "text-positive" : "text-negative"}>
                  Avg {deltaStr(comp.deltas.avgPnlPct, "%", 2)}
                </span>
              </span>
            ) : `Mode ${tuner?.mode || "dry_run"}`
          }
          tone="green"
          helpTitle="Pembanding Eksperimen"
        >
          <p>Membandingkan performa eksperimen aktif saat ini dengan eksperimen sebelumnya yang memiliki data closed trade.</p>
        </StatCard>

        <StatCard
          icon={<ShieldCheck />}
          label="TUNING AKTIF DI SETTINGS"
          value={appliedCount}
          detail={appliedCount > 0 ? "1-klik Rollback tersedia" : "Belum ada override dari Tuner"}
          tone="violet"
          helpTitle="Audit & Rollback"
        >
          <p>Setiap perubahan dari Tuner tercatat di Settings Audit dan dapat dikembalikan persis ke nilai awal dengan 1 klik.</p>
        </StatCard>
      </div>

      <div className="learning-lesson-tabs tuner-nav-tabs" role="tablist" aria-label="Mode Strategy Tuner">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "recommendations"}
          className={activeTab === "recommendations" ? "active" : ""}
          onClick={() => setActiveTab("recommendations")}
        >
          <Sparkles size={15} />
          <span>Rekomendasi Tuning</span>
          <b>{actionableActiveCount}</b>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "patterns"}
          className={activeTab === "patterns" ? "active" : ""}
          onClick={() => setActiveTab("patterns")}
        >
          <BarChart3 size={15} />
          <span>Diagnosa Pola</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "experiments"}
          className={activeTab === "experiments" ? "active" : ""}
          onClick={() => setActiveTab("experiments")}
        >
          <FlaskConical size={15} />
          <span>Experiment Tracker</span>
          <b>{tuner?.experiments.list.length || 0}</b>
        </button>
      </div>

      {activeTab === "recommendations" ? (
        <div className="tuner-main-grid">
          <Panel
            title={showDismissed ? `REKOMENDASI DIABAIKAN (${dismissedCount})` : "REKOMENDASI TUNING BERBASIS BUKTI"}
            icon={<Sliders size={17} />}
            className="tuner-recs-panel"
            action={
              dismissedCount > 0 ? (
                <button
                  type="button"
                  className="tuner-link-toggle"
                  onClick={() => setShowDismissed((v) => !v)}
                >
                  {showDismissed ? "Lihat aktif" : `Diabaikan (${dismissedCount})`}
                </button>
              ) : (
                <Badge tone="cyan">{ov?.closedTrades ?? 0} CLOSED</Badge>
              )
            }
          >
            <div className="tuner-rec-list">
              {visibleRecs.map((rec) => {
                const isConfirming = confirmRecId === rec.id;
                const isBusy = busyKey?.endsWith(`:${rec.id}`) || busyKey === `rollback:${rec.activeActionId}` || busyKey === `restore:${rec.dismissedActionId}`;
                return (
                  <article key={rec.id} className={`tuner-rec-card ${rec.alreadyApplied ? "is-applied" : ""} ${!rec.actionable ? "is-advisory" : ""}`}>
                    <header className="tuner-rec-head">
                      <div className="tuner-rec-badges">
                        <Badge tone={priorityTone(rec.priority)}>{rec.priority}</Badge>
                        <Badge tone={rec.actionable ? "violet" : "neutral"}>{rec.actionable ? "TUNABLE" : "ADVISORY"}</Badge>
                        {rec.alreadyApplied ? <Badge tone="green">TERPAKAI</Badge> : null}
                      </div>
                      <small>Confidence {rec.confidence} · {rec.sampleSize} sampel</small>
                    </header>

                    <h3 className="tuner-rec-title">{hidePnl ? maskSolInText(rec.title) : rec.title}</h3>
                    <p className="tuner-rec-diag">{hidePnl ? maskSolInText(rec.diagnosis) : rec.diagnosis}</p>
                    <p className="tuner-rec-rationale">{hidePnl ? maskSolInText(rec.rationale) : rec.rationale}</p>

                    {rec.changes.length ? (
                      <div className="tuner-diff-table">
                        {rec.changes.map((c: TunerChange) => (
                          <div key={c.field} className="tuner-diff-row">
                            <span className="tuner-diff-label">{c.label}</span>
                            <span className="tuner-diff-vals">
                              <code>{fmtVal(c.currentValue, c.unit, hidePnl)}</code>
                              <ArrowRight size={13} />
                              <strong className="text-positive">{fmtVal(c.recommendedValue, c.unit, hidePnl)}</strong>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div className="tuner-rec-impact">
                      <span><TrendingUp size={13} /> Estimasi:</span>
                      <p>{hidePnl ? maskSolInText(rec.estimatedImpact) : rec.estimatedImpact}</p>
                    </div>

                    {isConfirming ? (
                      <div className="tuner-confirm-box">
                        <p>Konfirmasi tulis perubahan parameter di atas ke Settings <b>{tuner?.strategy.id}</b>? (Aman: mode LIVE otomatis ditolak; rollback 1-klik tetap tersedia.)</p>
                        <div className="tuner-rec-actions">
                          <Button type="button" tone="primary" onClick={() => void handleApply(rec)} disabled={isBusy}>
                            {busyKey === `apply:${rec.id}` ? <LoaderCircle className="tuner-spin" size={14} /> : <Check size={14} />}
                            Konfirmasi Terapkan
                          </Button>
                          <Button type="button" onClick={() => setConfirmRecId(null)} disabled={isBusy}>Batal</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="tuner-rec-actions">
                        {rec.dismissed && rec.dismissedActionId ? (
                          <Button type="button" onClick={() => void handleRestore(rec.dismissedActionId!)} disabled={isBusy}>
                            <RefreshCw size={14} /> Pulihkan
                          </Button>
                        ) : (
                          <>
                            {rec.actionable && !rec.alreadyApplied ? (
                              <Button type="button" tone="primary" onClick={() => setConfirmRecId(rec.id)} disabled={isBusy || tuner?.mode === "live"}>
                                <Check size={14} />
                                {tuner?.mode === "live" ? "Nonaktif di LIVE" : "Terapkan ke Settings"}
                              </Button>
                            ) : null}
                            {rec.alreadyApplied && rec.activeActionId ? (
                              <Button type="button" tone="danger" onClick={() => void handleRollback(rec.activeActionId!, rec.title)} disabled={isBusy}>
                                {busyKey === `rollback:${rec.activeActionId}` ? <LoaderCircle className="tuner-spin" size={14} /> : <RotateCcw size={14} />}
                                Rollback
                              </Button>
                            ) : null}
                            {!rec.actionable ? (
                              <Button type="button" onClick={() => { window.location.hash = "#/history"; }}>
                                <Compass size={14} /> Buka History
                              </Button>
                            ) : null}
                            {!rec.alreadyApplied ? (
                              <Button type="button" onClick={() => void handleDismiss(rec)} disabled={isBusy}>
                                <EyeOff size={14} /> Abaikan
                              </Button>
                            ) : null}
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}

              {!loading && !visibleRecs.length ? (
                <EmptyState
                  title={showDismissed ? "Tidak ada rekomendasi yang diabaikan" : "Belum ada rekomendasi tuning baru"}
                  detail={
                    (ov?.closedTrades || 0) < 10
                      ? "Kumpulkan minimal 10 trade selesai agar detektor pola dapat memberi usulan akurat."
                      : "Parameter eksekusi saat ini dinilai cukup seimbang pada cakupan bukti yang dipilih."
                  }
                />
              ) : null}
            </div>
          </Panel>

          <div className="tuner-side-col">
            <Panel
              title={`PROFIL EKSEKUSI · ${tuner?.strategy.id || "fast_strat"}`}
              icon={<ShieldCheck size={17} />}
              className="tuner-profile-panel"
              action={<Badge tone={tuner?.mode === "live" ? "red" : "green"}>{String(tuner?.mode || "dry_run").toUpperCase()}</Badge>}
            >
              {exec ? (
                <div className="tuner-profile-grid">
                  {[
                    ["Stop Loss", `${exec.stopLossPct}%`, exec.activeOverrides.stopLossPct],
                    ["Take Profit", exec.takeProfitPct ? `${exec.takeProfitPct}%` : "Runner (0%)", exec.activeOverrides.takeProfitPct],
                    ["Trailing", exec.trailingEnabled ? `Aktif @ +${exec.trailingActivationPercent}% (jarak ${exec.trailingPercent}%)` : "Nonaktif", exec.activeOverrides.trailingPercent || exec.activeOverrides.trailingActivationPercent],
                    ["Profit Protect", exec.profitProtectEnabled ? `Aktif @ +${exec.profitProtectActivationPercent}% (lock +${exec.profitProtectPercent}%)` : "Nonaktif", exec.activeOverrides.profitProtectEnabled],
                    ["Max Hold", `${exec.maxHoldMinutes} menit`, exec.activeOverrides.maxHoldMinutes],
                    ["Max Posisi / Size", `${exec.maxPositions} slot · ${hidePnl ? MASKED_SOL : `${exec.deployAmountSol} SOL`}`, exec.activeOverrides.maxPositions || exec.activeOverrides.deployAmountSol],
                  ].map(([k, v, ovr]) => (
                    <div key={String(k)} className={`tuner-profile-row ${ovr ? "is-override" : ""}`}>
                      <span>{String(k)}{ovr ? <em>OVERRIDE</em> : null}</span>
                      <b>{String(v)}</b>
                    </div>
                  ))}
                </div>
              ) : <EmptyState loading={loading} title="Memuat profil..." />}
            </Panel>

            <Panel
              title="RIWAYAT TUNING & ROLLBACK"
              icon={<History size={17} />}
              className="tuner-history-panel"
              action={<Badge tone="violet">{tuner?.tuningHistory.length || 0} AKSI</Badge>}
            >
              <div className="tuner-history-list">
                {(tuner?.tuningHistory || []).map((act: TunerTuningAction) => (
                  <article key={act.id} className={`tuner-history-card status-${act.status}`}>
                    <header>
                      <div className="tuner-rec-badges">
                        <Badge tone={act.status === "applied" ? "green" : act.status === "rolled_back" ? "amber" : "neutral"}>
                          {act.status === "applied" ? "AKTIF" : act.status === "rolled_back" ? "ROLLED BACK" : "DIABAIKAN"}
                        </Badge>
                      </div>
                      <small><Clock3 size={12} /> {relativeDate(new Date(act.createdAtMs).toISOString())}</small>
                    </header>
                    <b>{hidePnl ? maskSolInText(act.title) : act.title}</b>
                    {act.changes.length ? (
                      <div className="tuner-hist-changes">
                        {act.changes.map((c) => (
                          <span key={c.field}>{c.label}: {fmtVal(c.previousValue, c.unit, hidePnl)} → <b>{fmtVal(c.recommendedValue, c.unit, hidePnl)}</b></span>
                        ))}
                      </div>
                    ) : null}
                    {act.status !== "dismissed" ? (
                      <div className="tuner-before-after">
                        <div>
                          <small>BEFORE</small>
                          <span>{act.beforeMetrics.closedTrades ?? 0}t · WR {act.beforeMetrics.winRate == null ? "—" : pct(act.beforeMetrics.winRate)}</span>
                        </div>
                        <div>
                          <small>AFTER</small>
                          <span>
                            {act.afterMetrics?.closedTrades ? `${act.afterMetrics.closedTrades}t · WR ${act.afterMetrics.winRate == null ? "—" : pct(act.afterMetrics.winRate)}` : "Mengumpulkan trade…"}
                          </span>
                        </div>
                      </div>
                    ) : null}
                    {act.status === "applied" ? (
                      <footer>
                        <Button type="button" tone="danger" onClick={() => void handleRollback(act.id, act.title)} disabled={busyKey === `rollback:${act.id}`}>
                          <RotateCcw size={13} /> Rollback ke Nilai Awal
                        </Button>
                      </footer>
                    ) : null}
                  </article>
                ))}
                {!tuner?.tuningHistory.length ? (
                  <EmptyState loading={loading} title="Belum ada perubahan tuning" detail="Klik Terapkan pada rekomendasi untuk mencatat audit & before-after." />
                ) : null}
              </div>
            </Panel>
          </div>
        </div>
      ) : null}

      {activeTab === "patterns" ? (
        <div className="tuner-patterns-grid">
          <Panel title="POLA EXIT, GIVEBACK & SLIPPAGE" icon={<TrendingDown size={17} />}>
            <div className="tuner-exit-list">
              {(tuner?.diagnostics.exitPatterns || []).map((ex) => (
                <article key={ex.exitReason} className="tuner-exit-row">
                  <header>
                    <b>{ex.exitReason}</b>
                    <div className="tuner-exit-pills">
                      <Badge tone={ex.winRate != null && ex.winRate >= 50 ? "green" : "red"}>{ex.count}x · WR {ex.winRate == null ? "—" : pct(ex.winRate)}</Badge>
                      <strong className={ex.totalPnlSol >= 0 ? "text-positive" : "text-negative"}>{displaySol(ex.totalPnlSol, hidePnl, true)}</strong>
                    </div>
                  </header>
                  <div className="tuner-exit-stats">
                    <span>Avg Peak: <b>{ex.avgPeakPct == null ? "—" : pct(ex.avgPeakPct, true)}</b></span>
                    <span>Avg Exit: <b>{ex.avgExitPct == null ? "—" : pct(ex.avgExitPct, true)}</b></span>
                    <span>Giveback: <b>{ex.avgGivebackPct == null ? "—" : pct(ex.avgGivebackPct)}</b></span>
                    <span>Slippage: <b>{ex.avgSlippagePct == null ? "—" : pct(ex.avgSlippagePct, true)}</b></span>
                    <span>Missed +40%: <b>{ex.missedRunners}</b></span>
                  </div>
                </article>
              ))}
              {!tuner?.diagnostics.exitPatterns.length ? <EmptyState title="Belum ada data exit" /> : null}
            </div>
          </Panel>

          <Panel title="KURVA DURASI HOLD" icon={<Clock3 size={17} />}>
            <BucketList buckets={tuner?.diagnostics.holdBuckets || []} emptyTitle="Belum ada data durasi hold" hidePnl={hidePnl} />
          </Panel>

          <Panel title="ZONA MARKET CAP & CONCURRENCY" icon={<Layers size={17} />}>
            <div className="tuner-dual-buckets">
              <div>
                <h4>Entry Market Cap</h4>
                <BucketList buckets={tuner?.diagnostics.mcapBuckets || []} emptyTitle="Belum ada data MCap" hidePnl={hidePnl} />
              </div>
              <div>
                <h4>Posisi Terbuka Serentak Saat Entry</h4>
                <BucketList buckets={tuner?.diagnostics.concurrencyBuckets || []} emptyTitle="Belum ada data concurrency" hidePnl={hidePnl} />
              </div>
            </div>
          </Panel>

          <Panel title="PERFORMA SESI WAKTU (WIB)" icon={<Activity size={17} />}>
            <BucketList buckets={tuner?.diagnostics.sessionBuckets || []} emptyTitle="Belum ada data sesi" hidePnl={hidePnl} />
          </Panel>
        </div>
      ) : null}

      {activeTab === "experiments" ? (
        <div className="tuner-experiments-wrap">
          {comp ? (
            <Panel
              title={`PERBANDINGAN OTOMATIS · ${comp.current.shortId} VS ${comp.previous.shortId}`}
              icon={<GitCompare size={17} />}
              className="tuner-comp-panel"
              action={
                <Badge tone={comp.verdict === "IMPROVED" ? "green" : comp.verdict === "REGRESSED" ? "red" : comp.verdict === "MIXED" ? "amber" : "cyan"}>
                  {comp.verdict}
                </Badge>
              }
            >
              <div className="tuner-comp-grid">
                <div className="tuner-comp-metrics">
                  {[
                    ["Closed Trades", `${comp.previous.metrics.closedTrades}`, `${comp.current.metrics.closedTrades}`, null],
                    ["Win Rate", comp.previous.metrics.winRate == null ? "—" : pct(comp.previous.metrics.winRate), comp.current.metrics.winRate == null ? "—" : pct(comp.current.metrics.winRate), deltaStr(comp.deltas.winRate, "%")],
                    ["Avg PnL %", comp.previous.metrics.avgPnlPct == null ? "—" : pct(comp.previous.metrics.avgPnlPct, true), comp.current.metrics.avgPnlPct == null ? "—" : pct(comp.current.metrics.avgPnlPct, true), deltaStr(comp.deltas.avgPnlPct, "%", 2)],
                    ["Total PnL SOL", displaySol(comp.previous.metrics.totalPnlSol, hidePnl, true), displaySol(comp.current.metrics.totalPnlSol, hidePnl, true), hidePnl ? MASKED_SOL : deltaStr(comp.deltas.totalPnlSol, " SOL", 4)],
                    ["Profit Factor", comp.previous.metrics.profitFactor?.toFixed(2) ?? "—", comp.current.metrics.profitFactor?.toFixed(2) ?? "—", deltaStr(comp.deltas.profitFactor, "", 2)],
                    ["Stop Loss Rate", comp.previous.metrics.slRate == null ? "—" : pct(comp.previous.metrics.slRate), comp.current.metrics.slRate == null ? "—" : pct(comp.current.metrics.slRate), deltaStr(comp.deltas.slRate, "%")],
                  ].map(([lbl, prevV, currV, dV]) => {
                    const isPositiveGood = lbl !== "Stop Loss Rate" ? String(dV || "").startsWith("+") : String(dV || "").startsWith("-");
                    const isNegBad = lbl !== "Stop Loss Rate" ? String(dV || "").startsWith("-") : String(dV || "").startsWith("+");
                    return (
                      <div key={String(lbl)} className="tuner-comp-cell">
                        <small>{String(lbl)}</small>
                        <div className="tuner-comp-pair">
                          <span>{String(prevV)}</span>
                          <ArrowRight size={13} />
                          <b>{String(currV)}</b>
                        </div>
                        {dV ? (
                          <em className={isPositiveGood ? "text-positive" : isNegBad ? "text-negative" : ""}>Delta {dV}</em>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="tuner-comp-diff">
                  <h4>Perubahan Config Terdeteksi</h4>
                  {comp.configDiff.length ? (
                    <ul>
                      {comp.configDiff.map((d) => (
                        <li key={d.field}>
                          <span>{d.label}</span>
                          <b>{fmtDiffVal(d.field, d.label, d.from, hidePnl)} → {fmtDiffVal(d.field, d.label, d.to, hidePnl)}</b>
                        </li>
                      ))}
                    </ul>
                  ) : <p>Tidak ada perbedaan config utama tercatat di snapshot.</p>}
                </div>
              </div>
            </Panel>
          ) : null}

          <Panel title="RIWAYAT EKSPERIMEN STRATEGIS" icon={<FlaskConical size={17} />}>
            <div className="tuner-exp-list">
              {(tuner?.experiments.list || []).map((exp) => {
                const isOpen = expandedExpId === exp.id;
                return (
                  <article key={exp.id} className={`tuner-exp-card ${exp.status === "active" ? "is-active" : ""}`}>
                    <div
                      className="tuner-exp-top"
                      role="button"
                      tabIndex={0}
                      onClick={() => setExpandedExpId(isOpen ? null : exp.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setExpandedExpId(isOpen ? null : exp.id);
                        }
                      }}
                    >
                      <div className="tuner-exp-id">
                        <Badge tone={exp.status === "active" ? "green" : "neutral"}>{exp.status === "active" ? "AKTIF" : "ARSIP"}</Badge>
                        <b>#{exp.shortId}</b>
                        <small>{exp.strategyId} · hash {exp.strategyHash || "—"}</small>
                      </div>
                      <div className="tuner-exp-kpis">
                        <span><b>{exp.metrics.closedTrades}</b> closed</span>
                        <span>WR <b>{exp.metrics.winRate == null ? "—" : pct(exp.metrics.winRate)}</b></span>
                        <span>Avg <b>{exp.metrics.avgPnlPct == null ? "—" : pct(exp.metrics.avgPnlPct, true)}</b></span>
                        <strong className={exp.metrics.totalPnlSol >= 0 ? "text-positive" : "text-negative"}>{displaySol(exp.metrics.totalPnlSol, hidePnl, true)}</strong>
                      </div>
                    </div>
                    {exp.configDiff.length ? (
                      <div className="tuner-exp-diff-chips">
                        {exp.configDiff.map((d) => (
                          <span key={d.field}>{d.label}: {fmtDiffVal(d.field, d.label, d.from, hidePnl)} → {fmtDiffVal(d.field, d.label, d.to, hidePnl)}</span>
                        ))}
                      </div>
                    ) : null}
                    {isOpen ? (
                      <pre className="tuner-exp-json">{JSON.stringify(exp.keyConfig, null, 2)}</pre>
                    ) : null}
                  </article>
                );
              })}
              {!tuner?.experiments.list.length ? <EmptyState title="Belum ada experiment run" /> : null}
            </div>
          </Panel>
        </div>
      ) : null}
    </>
  );
}
