import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Play, Search, ShieldCheck, Stethoscope, XCircle } from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { relativeDate, text } from "../lib/format";
import { Badge, Button, EmptyState, PageIntro, Panel, SearchBox, StatCard } from "../components/ui";

function field(row: Record<string, unknown>, ...names: string[]) { for (const name of names) if (row[name] != null) return row[name]; return null; }

export function DoctorPage() {
  const { doctor, loading, refresh } = useDashboardData();
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("all");
  const [busy, setBusy] = useState(false);
  const checks = doctor?.checks || [];
  const filtered = useMemo(() => checks.filter((check) => {
    const level = String(field(check, "severity", "status", "level") || "pass").toLowerCase();
    return Object.values(check).join(" ").toLowerCase().includes(query.toLowerCase()) && (severity === "all" || level === severity);
  }), [checks, query, severity]);

  const run = async () => { setBusy(true); try { await agentApi.runDoctor(); await refresh(); } finally { setBusy(false); } };
  const exportReport = () => {
    if (!doctor) return;
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([JSON.stringify(doctor, null, 2)], { type: "application/json" }));
    anchor.download = `charon-doctor-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click(); URL.revokeObjectURL(anchor.href);
  };

  return (
    <>
      <PageIntro title="System Doctor" description="Validate source integrity, API health, data boundaries, and runtime readiness." actions={<div className="doctor-actions"><Button onClick={exportReport} disabled={!doctor}><Download />Export report</Button><Button tone="primary" onClick={() => void run()} disabled={busy}><Play />{busy ? "Running…" : "Run diagnostics"}</Button></div>} />
      <div className="stat-grid four">
        <StatCard icon={<CheckCircle2 />} label="PASS" value={doctor?.summary.pass || 0} detail="Healthy checks" tone="green" />
        <StatCard icon={<AlertTriangle />} label="WARN" value={doctor?.summary.warn || 0} detail="Needs attention" tone="amber" />
        <StatCard icon={<XCircle />} label="FAIL" value={doctor?.summary.fail || 0} detail="Failed checks" tone="red" />
        <StatCard icon={<ShieldCheck />} label="CRITICAL" value={doctor?.summary.critical || 0} detail="Blocking problems" tone="violet" />
      </div>
      <div className="doctor-layout">
        <Panel title="DIAGNOSTIC CHECKS" icon={<Stethoscope size={17} />} action={<div className="table-tools"><SearchBox value={query} onChange={setQuery} placeholder="Search checks…" /><select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All severity</option><option value="pass">Pass</option><option value="warn">Warn</option><option value="fail">Fail</option><option value="critical">Critical</option></select></div>}>
          <div className="doctor-checks">{filtered.map((check, index) => { const level = String(field(check, "severity", "status", "level") || "pass").toLowerCase(); return <article key={index} className={`check-${level}`}><span>{level === "pass" ? <CheckCircle2 /> : level === "warn" ? <AlertTriangle /> : <XCircle />}</span><div><div><Badge tone={level === "pass" ? "green" : level === "warn" ? "amber" : "red"}>{level.toUpperCase()}</Badge><b>{text(field(check, "name", "check", "title"), `Check ${index + 1}`)}</b></div><p>{text(field(check, "message", "detail", "result"))}</p><small>{text(field(check, "suggestion", "source", "path"), "No follow-up required")}</small></div></article>; })}{!filtered.length ? <EmptyState loading={loading} title="No diagnostic checks" /> : null}</div>
        </Panel>
        <div className="doctor-side">
          <Panel className={`doctor-health ${doctor?.ok ? "healthy" : "unhealthy"}`}><div className="health-ring"><Stethoscope /></div><span className="kicker">LAST REPORT</span><h2>{doctor?.ok ? "System healthy" : doctor ? "Attention required" : "No report"}</h2><p>{doctor?.generatedAt ? `Generated ${relativeDate(doctor.generatedAt)}` : "Run diagnostics to assess Charon."}</p></Panel>
          <Panel title="RUNTIME LOGS" icon={<Search size={17} />}><div className="doctor-logs">{(doctor?.logs || []).slice(0, 12).map((log, index) => <p key={index}><span>{text(field(log, "level", "type"), "INFO")}</span>{text(field(log, "message", "detail", "raw"))}</p>)}{!doctor?.logs?.length ? <EmptyState title="No doctor logs" /> : null}</div></Panel>
        </div>
      </div>
    </>
  );
}
