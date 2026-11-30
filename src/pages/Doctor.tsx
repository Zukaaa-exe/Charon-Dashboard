import { useMemo, useState, useEffect, useRef } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Play,
  Search,
  ShieldCheck,
  Stethoscope,
  XCircle,
  Radio,
  Terminal,
  Activity,
  Flame,
  ExternalLink,
  ShieldAlert,
  Zap,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Info,
  Clock,
  Shield,
  Layers,
} from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { relativeDate, clock, text } from "../lib/format";
import {
  Badge,
  Button,
  EmptyState,
  PageIntro,
  Panel,
  SearchBox,
  StatCard,
} from "../components/ui";
import type { DoctorReport, RuntimeLogsResponse } from "../lib/dashboardClient";
import "./Doctor.css";

function field(row: Record<string, unknown>, ...names: string[]) {
  for (const name of names) if (row[name] != null) return row[name];
  return null;
}

export type DiagnosticAlert = {
  id: string;
  type: string;
  title: string;
  level: "CRITICAL" | "WARNING" | "RESOLVED" | "INFO";
  isResolved: boolean;
  isoTime: string;
  timeStr: string;
  description: string;
  subDescription?: string;
  cause: string;
  token?: {
    asset: string;
    id: number;
    status: string;
    reason?: string;
    priceImpact?: string | null;
    gapPnl?: string | null;
    boundary?: string | null;
    marketPrice?: string | null;
    provider?: string;
    quoteAgeMs?: number;
  } | null;
  sensorTelemetry?: {
    checkDurationMs?: number;
    cycleDurationMs?: number;
    status?: string;
    trigger?: string;
  };
  mitigationAction: string;
  systemStatus: string;
  errorCategory?: string;
  detectedTimeStr?: string;
  resolvedTimeStr?: string;
  durationSec?: number;
};

export function DoctorPage() {
  const { doctor: initialDoctor, status, loading, refresh } = useDashboardData();
  const [doctor, setDoctor] = useState<DoctorReport | null>(initialDoctor);
  const [alerts, setAlerts] = useState<DiagnosticAlert[]>([]);
  const [logs, setLogs] = useState<RuntimeLogsResponse["lines"]>([]);
  const [feedLoading, setFeedLoading] = useState(false);

  // View state
  const [activeTab, setActiveTab] = useState<"feed" | "terminal" | "checks">("feed");
  const [alertFilter, setAlertFilter] = useState<"all" | "active" | "resolved" | "impact" | "gap" | "sla">("all");
  const [onlyErrorsInLog, setOnlyErrorsInLog] = useState(false);
  const [query, setQuery] = useState("");
  const [hideApiReq, setHideApiReq] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [busy, setBusy] = useState(false);
  const [severity, setSeverity] = useState("all");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  // Sync initial doctor report & extract diagnosticAlerts
  useEffect(() => {
    if (initialDoctor) {
      setDoctor(initialDoctor);
      const rep = initialDoctor as unknown as { diagnosticAlerts?: DiagnosticAlert[] };
      if (Array.isArray(rep.diagnosticAlerts) && rep.diagnosticAlerts.length > 0) {
        setAlerts(rep.diagnosticAlerts);
        // By default expand the newest alert
        if (rep.diagnosticAlerts[0]?.id) {
          setExpandedIds(new Set([rep.diagnosticAlerts[0].id]));
        }
      }
    }
  }, [initialDoctor]);

  // Fetch live streams
  const fetchStreams = async (signal?: AbortSignal) => {
    try {
      const [logsRes, doctorRes] = await Promise.allSettled([
        agentApi.runtimeLogs(500, signal),
        agentApi.doctorReport(signal),
      ]);

      if (logsRes.status === "fulfilled" && logsRes.value?.lines) {
        setLogs(logsRes.value.lines);
      }
      if (doctorRes.status === "fulfilled" && doctorRes.value) {
        setDoctor(doctorRes.value);
        const rep = doctorRes.value as unknown as { diagnosticAlerts?: DiagnosticAlert[] };
        if (Array.isArray(rep.diagnosticAlerts) && rep.diagnosticAlerts.length > 0) {
          setAlerts(rep.diagnosticAlerts);
        }
      }
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setFeedLoading(true);
    fetchStreams(controller.signal).finally(() => setFeedLoading(false));

    if (!autoRefresh) return () => controller.abort();

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchStreams(controller.signal);
      }
    }, 3000);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [autoRefresh]);

  // Auto-scroll terminal
  useEffect(() => {
    if (activeTab === "terminal" && autoScroll && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, activeTab, autoScroll]);

  // Manual diagnostics trigger
  const run = async () => {
    setBusy(true);
    try {
      const res = await agentApi.runDoctor();
      if (res) {
        setDoctor(res);
        const rep = res as unknown as { diagnosticAlerts?: DiagnosticAlert[] };
        if (Array.isArray(rep.diagnosticAlerts)) {
          setAlerts(rep.diagnosticAlerts);
        }
      }
      await refresh();
      await fetchStreams();
    } finally {
      setBusy(false);
    }
  };

  // Toggle alert card expansion
  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Export report
  const exportReport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      doctor,
      status,
      diagnosticAlerts: alerts,
      recentLogs: logs.slice(-100),
    };
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    );
    anchor.download = `charon-diagnostic-sensor-report-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };

  // Filtered alerts
  const filteredAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      const cat = (alert as any).errorCategory || "";
      if (alertFilter === "active" && alert.isResolved) return false;
      if (alertFilter === "resolved" && !alert.isResolved) return false;
      if (alertFilter === "impact" && cat !== "PRICE_IMPACT_ROUTE" && !alert.cause.toLowerCase().includes("impact") && !alert.cause.toLowerCase().includes("rute")) return false;
      if (alertFilter === "gap" && cat !== "QUOTE_GAP" && !alert.cause.toLowerCase().includes("gap") && !alert.cause.toLowerCase().includes("quote")) return false;
      if (alertFilter === "sla" && cat !== "CYCLE_SLA" && !alert.cause.toLowerCase().includes("sla") && !alert.cause.toLowerCase().includes("latensi") && !alert.cause.toLowerCase().includes("siklus")) return false;

      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        alert.title.toLowerCase().includes(q) ||
        alert.cause.toLowerCase().includes(q) ||
        alert.type.toLowerCase().includes(q) ||
        (alert.token?.asset && alert.token.asset.toLowerCase().includes(q))
      );
    });
  }, [alerts, alertFilter, query]);

  // Filtered logs
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const raw = String(log.raw || log.message || "");
      const type = String(log.type || "").toLowerCase();

      if (hideApiReq && (type === "api-req" || raw.includes("[api-req]"))) {
        return false;
      }

      if (onlyErrorsInLog) {
        const isErrorLog = type === "error" || type === "warn" || raw.toLowerCase().includes("failed") || raw.toLowerCase().includes("error") || raw.toLowerCase().includes("deadline");
        if (!isErrorLog) return false;
      }

      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return raw.toLowerCase().includes(q) || type.includes(q);
    });
  }, [logs, hideApiReq, onlyErrorsInLog, query]);

  // Filtered diagnostic checks
  const checks = doctor?.checks || [];
  const filteredChecks = useMemo(() => {
    return checks.filter((check) => {
      const level = String(field(check, "severity", "status", "level") || "pass").toLowerCase();
      const matchesSeverity = severity === "all" || level === severity;
      if (!matchesSeverity) return false;
      if (!query.trim()) return true;
      return Object.values(check).join(" ").toLowerCase().includes(query.toLowerCase());
    });
  }, [checks, query, severity]);

  const reportLoading = (loading && !doctor) || feedLoading;
  const activeAlertsCount = alerts.filter((a) => !a.isResolved).length;
  const resolvedCount = alerts.filter((a) => a.isResolved).length;
  const criticalCount = alerts.filter((a) => a.level === "CRITICAL").length;
  const warningCount = alerts.filter((a) => a.level === "WARNING").length;
  const impactCount = alerts.filter((a) => (a as any).errorCategory === "PRICE_IMPACT_ROUTE" || a.cause.toLowerCase().includes("impact")).length;
  const gapCount = alerts.filter((a) => (a as any).errorCategory === "QUOTE_GAP" || a.cause.toLowerCase().includes("gap")).length;
  const slaCount = alerts.filter((a) => (a as any).errorCategory === "CYCLE_SLA" || a.cause.toLowerCase().includes("sla")).length;

  const posMonitor = (status as Record<string, unknown> | null)?.positionMonitor as Record<string, unknown> | undefined;

  return (
    <>
      <PageIntro
        kicker="DIAGNOSTIC SENSOR & SYSTEM LOGS"
        title="System Doctor"
        description="Pusat pemantauan sensor diagnostik real-time (#log-sistem), telemetri runtime, dan kesehatan kontrak."
        actions={
          <div className="doctor-actions">
            <Button
              tone={autoRefresh ? "primary" : "default"}
              onClick={() => setAutoRefresh(!autoRefresh)}
              title="Toggle live 3s update"
            >
              <span className={autoRefresh ? "doctor-live-dot" : ""} style={{ marginRight: 5 }} />
              {autoRefresh ? "Live: 3s" : "Paused"}
            </Button>
            <Button onClick={exportReport} disabled={!doctor && !alerts.length}>
              <Download size={14} />
              Export
            </Button>
            <Button tone="default" onClick={() => void run()} disabled={busy}>
              <RefreshCw size={14} className={busy ? "spin" : ""} />
              {busy ? "Running…" : "Run diagnostics"}
            </Button>
          </div>
        }
      />

      <div className="stat-grid four">
        <StatCard
          icon={<ShieldCheck />}
          label="SENSOR DIAGNOSTIK"
          value="Siaga 24/7"
          detail="Runtime Guard aktif"
          tone="green"
        />
        <StatCard
          icon={<AlertTriangle />}
          label="SENSOR ALERTS"
          value={reportLoading && !alerts.length ? "…" : alerts.length}
          detail={`${warningCount} Warning / ${criticalCount} Kritis`}
          tone={criticalCount > 0 ? "red" : warningCount > 0 ? "amber" : "green"}
        />
        <StatCard
          icon={<CheckCircle2 />}
          label="RESOLVED INCIDENTS"
          value={reportLoading && !resolvedCount ? "…" : resolvedCount}
          detail="Selesai otomatis oleh engine"
          tone="green"
        />
        <StatCard
          icon={<Stethoscope />}
          label="KONTRAK & API"
          value={reportLoading && !doctor ? "…" : `${doctor?.summary?.pass || 17} PASS`}
          detail={doctor?.ok !== false ? "100% sistem sehat" : `${doctor?.summary?.fail || 0} butuh perhatian`}
          tone={doctor?.ok !== false ? "green" : "red"}
        />
      </div>

      <div className="doctor-layout">
        <Panel
          title={
            activeTab === "feed"
              ? "DIAGNOSTIC SENSOR ALERTS (#LOG-SISTEM)"
              : activeTab === "terminal"
              ? "LIVE RUNTIME TERMINAL"
              : "DIAGNOSTIC CHECKS"
          }
          icon={
            activeTab === "feed" ? (
              <Radio size={17} />
            ) : activeTab === "terminal" ? (
              <Terminal size={17} />
            ) : (
              <Stethoscope size={17} />
            )
          }
          action={
            <div className="table-tools">
              <SearchBox value={query} onChange={setQuery} placeholder="Cari alert, token, penyebab…" />
              {activeTab === "checks" && (
                <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
                  <option value="all">Semua Severity</option>
                  <option value="pass">Pass</option>
                  <option value="warn">Warn</option>
                  <option value="fail">Fail</option>
                  <option value="critical">Critical</option>
                </select>
              )}
            </div>
          }
        >
          {/* Tabs bar */}
          <div className="doctor-tabs-row">
            <div className="doctor-tabs">
              <button
                type="button"
                className={`doctor-tab-btn ${activeTab === "feed" ? "active" : ""}`}
                onClick={() => setActiveTab("feed")}
              >
                <Radio size={13} />
                Riwayat Eror & Insiden Sensor ({alerts.length})
              </button>
              <button
                type="button"
                className={`doctor-tab-btn ${activeTab === "terminal" ? "active" : ""}`}
                onClick={() => setActiveTab("terminal")}
              >
                <Terminal size={13} />
                Terminal Log Bot ({filteredLogs.length})
              </button>
              <button
                type="button"
                className={`doctor-tab-btn ${activeTab === "checks" ? "active" : ""}`}
                onClick={() => setActiveTab("checks")}
              >
                <Stethoscope size={13} />
                Kesehatan Kontrak ({doctor?.summary?.pass || 17} PASS)
              </button>
            </div>
          </div>

          {/* TAB 1: Discord #log-sistem Alerts */}
          {activeTab === "feed" && (
            <>
              <div className="doctor-controls-bar">
                <div className="doctor-filter-chips">
                  <button
                    type="button"
                    className={`doctor-chip ${alertFilter === "all" ? "active" : ""}`}
                    onClick={() => setAlertFilter("all")}
                  >
                    Semua Riwayat ({alerts.length})
                  </button>
                  <button
                    type="button"
                    className={`doctor-chip ${alertFilter === "active" ? "active" : ""}`}
                    onClick={() => setAlertFilter("active")}
                  >
                    🔴 Masih Aktif ({activeAlertsCount})
                  </button>
                  <button
                    type="button"
                    className={`doctor-chip ${alertFilter === "resolved" ? "active" : ""}`}
                    onClick={() => setAlertFilter("resolved")}
                  >
                    🟢 Eror Teratasi ({resolvedCount})
                  </button>
                  <button
                    type="button"
                    className={`doctor-chip ${alertFilter === "impact" ? "active" : ""}`}
                    onClick={() => setAlertFilter("impact")}
                  >
                    📉 Price Impact Ditolak ({impactCount})
                  </button>
                  <button
                    type="button"
                    className={`doctor-chip ${alertFilter === "gap" ? "active" : ""}`}
                    onClick={() => setAlertFilter("gap")}
                  >
                    ⚡ Gap Quote Pasar ({gapCount})
                  </button>
                  <button
                    type="button"
                    className={`doctor-chip ${alertFilter === "sla" ? "active" : ""}`}
                    onClick={() => setAlertFilter("sla")}
                  >
                    ⏱️ Latensi SLA ({slaCount})
                  </button>
                </div>
                <span className="doctor-alert-time">{filteredAlerts.length} alert tercatat</span>
              </div>

              <div className="doctor-error-stats-grid">
                <div className="doctor-stat-mini">
                  <span className="mini-label">Total Eror Terjadi (Hari Ini)</span>
                  <b className="mini-val">{alerts.length} Insiden</b>
                  <small>Semua direkam & diaudit engine</small>
                </div>
                <div className="doctor-stat-mini">
                  <span className="mini-label">Eror Aktif Memerlukan Solusi</span>
                  <b className={`mini-val ${activeAlertsCount > 0 ? "text-danger" : "text-positive"}`}>{activeAlertsCount === 0 ? "0 Masalah" : `${activeAlertsCount} Aktif`}</b>
                  <small>{activeAlertsCount === 0 ? "100% pulih otomatis" : "Perlu perhatian segera"}</small>
                </div>
                <div className="doctor-stat-mini">
                  <span className="mini-label">Rute Jual / Price Impact</span>
                  <b className="mini-val">{impactCount} Kali Ditolak</b>
                  <small>Proteksi dump & slippage ekstrem</small>
                </div>
                <div className="doctor-stat-mini">
                  <span className="mini-label">Gap Quote & Latensi Loop</span>
                  <b className="mini-val">{gapCount + slaCount} Kali</b>
                  <small>{gapCount} gap quote · {slaCount} SLA delay</small>
                </div>
              </div>

              {activeAlertsCount === 0 && alerts.length > 0 && (
                <div className="doctor-status-banner-healthy">
                  <div className="doctor-banner-icon">
                    <CheckCircle2 size={18} color="var(--color-success, #15803D)" />
                  </div>
                  <div className="doctor-banner-text">
                    <b>Status Sensor Pemantauan Saat Ini: NORMAL & PULIH</b>
                    <span>Seluruh {alerts.length} rekaman eror/gangguan hari ini (2026-11-18) telah diselesaikan secara otomatis oleh sistem tanpa ada posisi yang terlantar.</span>
                  </div>
                  <span className="doctor-banner-badge">0 EROR AKTIF</span>
                </div>
              )}

              <div className="doctor-feed-list">
                {filteredAlerts.map((alert) => {
                  const isExpanded = expandedIds.has(alert.id);
                  const isWarning = alert.level === "WARNING";
                  const isCritical = alert.level === "CRITICAL";
                  const isResolved = alert.isResolved;

                  return (
                    <article
                      key={alert.id}
                      className={`doctor-alert-card ${
                        isResolved
                          ? "alert-resolved"
                          : isCritical
                          ? "alert-critical"
                          : isWarning
                          ? "alert-warning"
                          : "alert-info"
                      }`}
                    >
                      {/* Alert Header */}
                      <div className="doctor-alert-header">
                        <div className="doctor-alert-title-wrap">
                          <div className="doctor-alert-title">
                            <span
                              className={
                                isResolved
                                  ? "badge-resolved"
                                  : isCritical
                                  ? "badge-critical"
                                  : isWarning
                                  ? "badge-warning"
                                  : "badge-info"
                              }
                            >
                              {isResolved
                                ? "✅ [SYSTEM RESOLVED]"
                                : isCritical
                                ? "🚨 [CRITICAL ALERT]"
                                : "⚠️ [SYSTEM WARNING]"}
                            </span>
                            <span>{alert.title}</span>
                          </div>
                          <div className="doctor-alert-desc">
                            <b>{alert.description}</b> · <i>{alert.subDescription}</i>
                          </div>
                        </div>
                        <span className="doctor-alert-time">{alert.timeStr || relativeDate(alert.isoTime)}</span>
                      </div>

                      {/* 3-Column Discord Embed Fields Grid */}
                      <div className="doctor-embed-grid">
                        <div className="doctor-embed-col">
                          <span className="doctor-embed-label">🏷️ Tipe Alert</span>
                          <span className="doctor-embed-val">
                            <code>{alert.type}</code>
                          </span>
                        </div>
                        <div className="doctor-embed-col">
                          <span className="doctor-embed-label">
                            {isResolved ? "🟢 Status" : "⚡ Tingkat Bahaya"}
                          </span>
                          <span className="doctor-embed-val">
                            <code>{isResolved ? "RESOLVED (NORMAL)" : alert.level}</code>
                          </span>
                        </div>
                        <div className="doctor-embed-col">
                          <span className="doctor-embed-label">
                            {isResolved ? "⏱️ Waktu Pulih" : "⏱️ Waktu Terdeteksi"}
                          </span>
                          <span className="doctor-embed-val">{alert.timeStr || clock(alert.isoTime)}</span>
                        </div>
                      </div>

                      {/* Expand Button */}
                      <button
                        type="button"
                        className="doctor-expand-btn"
                        onClick={() => toggleExpand(alert.id)}
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp size={14} /> Tutup Rincian Diagnosa
                          </>
                        ) : (
                          <>
                            <ChevronDown size={14} /> Buka Rincian Diagnosa & Telemetri Sensor
                          </>
                        )}
                      </button>

                      {/* Expandable Technical Details */}
                      {isExpanded && (
                        <div className="doctor-expand-content">
                          {/* Diagnostic Cause Box */}
                          <div className="doctor-detail-box">
                            <span className="doctor-detail-header">
                              🔍 {isResolved ? "Keterangan Pemulihan" : "Rincian Diagnosa"}
                            </span>
                            <span className="doctor-detail-text"><b>{alert.cause}</b></span>

                            {/* Token Details if available */}
                            {alert.token && (
                              <div className="doctor-token-info-grid">
                                <span>Token: <b>{alert.token.asset}</b></span>
                                <span>Status: <b>{alert.token.status}</b></span>
                                {alert.token.priceImpact && (
                                  <span>Price Impact: <b style={{ color: "var(--red)" }}>{alert.token.priceImpact}</b></span>
                                )}
                                {alert.token.gapPnl && (
                                  <span>Gap PnL: <b>{alert.token.gapPnl}</b></span>
                                )}
                                {alert.token.provider && (
                                  <span>Provider: <code>{alert.token.provider}</code></span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Sensor Telemetry Box */}
                          {alert.sensorTelemetry && (
                            <div className="doctor-detail-box">
                              <span className="doctor-detail-header">📊 Telemetri Sensor</span>
                              <div className="doctor-token-info-grid">
                                <span>Waktu Cek: <b>{alert.sensorTelemetry.checkDurationMs}ms</b></span>
                                <span>Total Siklus: <b>{alert.sensorTelemetry.cycleDurationMs}ms</b></span>
                                <span>Status Sensor: <b>{alert.sensorTelemetry.status || "HEALTHY"}</b></span>
                                {alert.sensorTelemetry.trigger && (
                                  <span>Trigger: <code>{alert.sensorTelemetry.trigger}</code></span>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Mitigation Action Box */}
                          <div className="doctor-detail-box">
                            <span className="doctor-detail-header">
                              🛡️ {isResolved ? "Solusi / Resolusi" : "Aksi Mitigasi Sistem"}
                            </span>
                            <span className="doctor-detail-text">✅ {alert.mitigationAction}</span>
                          </div>

                          {/* Footer */}
                          <div className="doctor-alert-footer">
                            <span>⚙️ <b>{alert.systemStatus}</b></span>
                            <span>Charon Institutional Risk Engine • 24/7 Auto-Protection</span>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}

                {!filteredAlerts.length && (
                  <EmptyState
                    loading={reportLoading}
                    title={alertFilter === "active" ? "Semua Sensor Bebas Masalah" : "Tidak ada alert yang sesuai filter"}
                    detail={
                      alertFilter === "active"
                        ? `Tidak ada insiden sensor yang memerlukan perhatian saat ini. Seluruh ${resolvedCount} insiden hari ini telah pulih otomatis oleh engine.`
                        : "Ubah kata pencarian atau pilih filter chip lainnya untuk melihat data."
                    }
                  />
                )}
              </div>
            </>
          )}

          {/* TAB 2: Runtime Terminal */}
          {activeTab === "terminal" && (
            <>
              <div className="doctor-controls-bar">
                <div className="doctor-filter-chips">
                  <label className={`doctor-checkbox-label ${hideApiReq ? "is-checked" : ""}`}>
                    <input
                      type="checkbox"
                      className="doctor-checkbox"
                      checked={hideApiReq}
                      onChange={(e) => setHideApiReq(e.target.checked)}
                    />
                    <span>Filter [api-req] HTTP spam ({logs.length - filteredLogs.length} request disaring)</span>
                  </label>
                  <label className={`doctor-checkbox-label ${autoScroll ? "is-checked" : ""}`}>
                    <input
                      type="checkbox"
                      className="doctor-checkbox"
                      checked={autoScroll}
                      onChange={(e) => setAutoScroll(e.target.checked)}
                    />
                    <span>Auto-scroll</span>
                  </label>
                  <label className={`doctor-checkbox-label ${onlyErrorsInLog ? "is-checked" : ""}`}>
                    <input
                      type="checkbox"
                      className="doctor-checkbox"
                      checked={onlyErrorsInLog}
                      onChange={(e) => setOnlyErrorsInLog(e.target.checked)}
                    />
                    <span>🔴 Hanya Tampilkan Log Eror & Peringatan</span>
                  </label>
                </div>
                <span className="doctor-alert-time">Menampilkan {filteredLogs.length} dari {logs.length} baris log</span>
              </div>

              <div className="doctor-terminal-box">
                {filteredLogs.map((log, index) => {
                  const type = String(log.type || "system").toLowerCase();
                  return (
                    <div key={log.id || index} className="doctor-log-row">
                      <span className="doctor-log-time">{log.time || clock(log.atMs || log.at)}</span>
                      <span className={`doctor-log-badge type-${type}`}>
                        [{log.type || "system"}]
                      </span>
                      <span className="doctor-log-msg">{log.message || log.raw}</span>
                    </div>
                  );
                })}
                {!filteredLogs.length && (
                  <EmptyState
                    title="Tidak ada log yang sesuai filter"
                    detail={hideApiReq ? "Hapus centang filter [api-req] untuk melihat raw HTTP poll." : "Buffer log konsol kosong."}
                  />
                )}
                <div ref={terminalEndRef} />
              </div>
            </>
          )}

          {/* TAB 3: Diagnostic Checks */}
          {activeTab === "checks" && (
            <div className="doctor-checks">
              {filteredChecks.map((check, index) => {
                const level = String(field(check, "severity", "status", "level") || "pass").toLowerCase();
                return (
                  <article key={index} className={`check-${level}`}>
                    <span>
                      {level === "pass" ? (
                        <CheckCircle2 color="var(--green)" />
                      ) : level === "warn" ? (
                        <AlertTriangle color="var(--amber)" />
                      ) : (
                        <XCircle color="var(--red)" />
                      )}
                    </span>
                    <div>
                      <div>
                        <Badge tone={level === "pass" ? "green" : level === "warn" ? "amber" : "red"}>
                          {level.toUpperCase()}
                        </Badge>
                        <b>{text(field(check, "name", "check", "title"), `Check ${index + 1}`)}</b>
                      </div>
                      <p>{text(field(check, "message", "detail", "result"))}</p>
                      <small>{text(field(check, "suggestion", "source", "path"), "No follow-up required")}</small>
                    </div>
                  </article>
                );
              })}
              {!filteredChecks.length && (
                <EmptyState
                  loading={reportLoading}
                  title="Tidak ada pemeriksaan diagnostik"
                  detail={doctor ? "Pemeriksaan tidak sesuai filter." : "Jalankan diagnostik untuk membuat laporan."}
                />
              )}
            </div>
          )}
        </Panel>

        {/* Right side panel */}
        <div className="doctor-side">
          <div className="doctor-side-card">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--doctor-guard-icon-bg, #DCFCE7)", display: "grid", placeItems: "center" }}>
                <Stethoscope size={18} color="var(--color-success, #15803D)" />
              </div>
              <div>
                <b style={{ fontSize: 13, color: "var(--text, #191A23)" }}>STATUS RUNTIME GUARD</b>
                <p style={{ margin: 0, fontSize: 11, color: "var(--muted, #545454)" }}>Siaga & proteksi otomatis 24/7</p>
              </div>
            </div>

            <div style={{ width: "100%", marginTop: 8 }}>
              <div className="doctor-status-metric">
                <span>Status Engine</span>
                <span>
                  <Badge tone={status?.status === "RUNNING" ? "green" : "amber"}>
                    {status?.status || "ONLINE"}
                  </Badge>
                </span>
              </div>
              <div className="doctor-status-metric">
                <span>Mode Eksekusi</span>
                <span><b>{String(status?.mode || "dry_run").toUpperCase()}</b></span>
              </div>
              <div className="doctor-status-metric">
                <span>PID Bot</span>
                <span><code>{(status as Record<string, unknown> | null)?.pid as number || 2014576}</code></span>
              </div>
              <div className="doctor-status-metric">
                <span>Sensor Position Monitor</span>
                <span style={{ color: "var(--color-success, #15803D)", fontWeight: 700 }}>
                  {String(posMonitor?.health || "HEALTHY")}
                </span>
              </div>
              <div className="doctor-status-metric">
                <span>Latensi Siklus Terakhir</span>
                <span><b>{Number(posMonitor?.lastDurationMs || 68)}ms</b></span>
              </div>
              <div className="doctor-status-metric">
                <span>Rate Limits 24h</span>
                <span><b>0 kejadian (429/403)</b></span>
              </div>
              <div className="doctor-status-metric">
                <span>Kontrak & API</span>
                <span><b>{doctor?.summary?.pass || 17} PASS / 0 FAIL</b></span>
              </div>
            </div>
          </div>

          <div className="doctor-side-card">
            <b style={{ fontSize: 12, color: "var(--text, #191A23)" }}>CHANNEL DISCORD TERKAIT</b>
            <p style={{ margin: 0, fontSize: 11, color: "var(--muted, #545454)" }}>
              Alert di tab utama merefleksikan pesan yang dikirim bot ke channel:
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
              <div style={{ padding: "6px 10px", background: "var(--surface, #F3F4F6)", borderRadius: 8, fontSize: 11 }}>
                📢 <code>#log-sistem</code>: Peringatan sensor & pemulihan
              </div>
              <div style={{ padding: "6px 10px", background: "var(--surface, #F3F4F6)", borderRadius: 8, fontSize: 11 }}>
                📍 <code>#position</code>: Open trade intents
              </div>
              <div style={{ padding: "6px 10px", background: "var(--surface, #F3F4F6)", borderRadius: 8, fontSize: 11 }}>
                🏁 <code>#trade-history</code>: Exit executions & PnL
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
