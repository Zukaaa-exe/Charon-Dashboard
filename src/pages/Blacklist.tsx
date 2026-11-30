import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ban, ChevronLeft, ChevronRight, Clock3, Copy, Eye, Plus, RefreshCw, ShieldAlert, ShieldCheck, UserRoundSearch, X } from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { relativeDate, text } from "../lib/format";
import { MASKED_SOL, maskSolInText } from "../lib/privacy";
import { useHidePnl } from "../lib/useHidePnl";
import { Badge, Button, EmptyState, InfoPopover, PageIntro, Panel, SearchBox, TokenMark } from "../components/ui";

type BlacklistScope = "token" | "deployer" | "wallet_cluster" | "pair" | "symbol" | "name" | "image" | "social";
type BlacklistStatus = "permanent_blacklist" | "temporary_cooldown" | "manual_review";

const PAGE_SIZE = 7;

type AddDraft = {
  scope: BlacklistScope;
  subject: string;
  reasonCode: string;
  reason: string;
  status: BlacklistStatus;
  hours: string;
};

const EMPTY_DRAFT: AddDraft = {
  scope: "token",
  subject: "",
  reasonCode: "MANUAL_BLOCK",
  reason: "",
  status: "temporary_cooldown",
  hours: "24",
};

const REASON_INFO: Record<string, { label: string; short: string; detail: string }> = {
  STOP_LOSS: {
    label: "Stop-loss terkena",
    short: "Token baru saja ditutup rugi oleh stop-loss.",
    detail: "Bot memberi jeda agar tidak langsung membeli token yang sama setelah posisi sebelumnya menyentuh batas kerugian.",
  },
  ANTI_PUCUK: {
    label: "Risiko beli di pucuk",
    short: "Harga dinilai terlalu dekat dengan puncak atau sudah terlalu memanjang.",
    detail: "Proteksi ini menghindari entry saat potensi mengejar harga tinggi lebih besar daripada peluang entry yang sehat.",
  },
  REPEATED_STOP_LOSS: {
    label: "Stop-loss berulang",
    short: "Token sudah beberapa kali menghasilkan exit stop-loss.",
    detail: "Riwayat rugi berulang menaikkan risiko re-entry, sehingga proteksinya biasanya lebih ketat.",
  },
  MANUAL_BLOCK: {
    label: "Diblokir manual",
    short: "Operator menambahkan target ini secara manual.",
    detail: "Perlindungan manual tetap aktif sesuai status dan durasi yang dipilih operator.",
  },
  LATE_ENTRY: {
    label: "Entry terlalu terlambat",
    short: "Momentum sudah berjalan terlalu jauh saat sinyal tiba.",
    detail: "Bot menahan pembelian agar tidak masuk setelah sebagian besar pergerakan harga selesai.",
  },
  SUSPICIOUS_WALLET: {
    label: "Wallet mencurigakan",
    short: "Aktivitas wallet terkait dinilai berisiko.",
    detail: "Target ditahan sampai hubungan wallet dan distribusi token dapat dinilai dengan lebih aman.",
  },
  LIQUIDITY_REMOVED: {
    label: "Likuiditas berkurang",
    short: "Likuiditas token hilang atau turun secara tidak wajar.",
    detail: "Likuiditas yang lemah dapat membuat posisi sulit dijual dan berisiko mengalami slippage besar.",
  },
  RUGPULL_FLASH_DUMP: {
    label: "Rugpull / flash dump",
    short: "Token mengalami dump parah (<= -40%) atau indikasi rugpull.",
    detail: "Token diblokir permanen agar bot tidak pernah masuk lagi ke mint yang sama.",
  },
  RUGPULL_DEPLOYER_BLOCK: {
    label: "Deployer rugpull diblokir",
    short: "Wallet pembuat token ini pernah meluncurkan token rugpull.",
    detail: "Semua token baru dari wallet deployer yang sama akan otomatis ditahan.",
  },
  RUGPULL_FUNDER_COOLDOWN: {
    label: "Funder wallet rugpull (7 hari)",
    short: "Wallet sumber dana deployer terkait dengan rugpull.",
    detail: "Wallet pendana pribadi dijeda 7 hari dan akan diblokir permanen jika terulang.",
  },
  RUGPULL_FUNDER_BLOCK: {
    label: "Funder wallet diblokir permanen",
    short: "Wallet sumber dana terdeteksi mendanai rugpull berulang.",
    detail: "Token baru dari deployer yang didanai wallet ini akan langsung ditolak.",
  },
  RUGPULL_FLASH_DUMP_SYMBOL_COOLDOWN: {
    label: "Simbol rugpull (jeda copycat)",
    short: "Simbol ini baru saja terkait rugpull.",
    detail: "Menahan token kloningan dengan simbol yang sama setelah rugpull.",
  },
  RUGPULL_FLASH_DUMP_NAME_COOLDOWN: {
    label: "Nama token rugpull (jeda)",
    short: "Nama token ini baru saja terkait rugpull.",
    detail: "Menahan kloningan dengan nama yang sama setelah rugpull.",
  },
  RUGPULL_FLASH_DUMP_IMAGE_COOLDOWN: {
    label: "Logo rugpull (jeda 48 jam)",
    short: "Logo token ini pernah dipakai oleh token rugpull.",
    detail: "Mencegah bot masuk ke re-launch kloningan yang memakai gambar logo yang sama.",
  },
  RUGPULL_SOCIAL_COOLDOWN: {
    label: "Akun sosial X rugpull",
    short: "Akun atau tautan X ini terkait dengan token rugpull.",
    detail: "Menahan token baru yang memakai profil X atau tautan tweet rugpull yang sama.",
  },
  POST_RUNNER_SYMBOL_QUARANTINE: {
    label: "Karantina simbol pasca-runner",
    short: "Simbol dikarantina sementara setelah runner untuk cegah clone.",
    detail: "Mint asli runner tetap diizinkan masuk kembali, sedangkan token kloningan diblokir.",
  },
  POST_RUNNER_NAME_QUARANTINE: {
    label: "Karantina nama pasca-runner",
    short: "Nama token dikarantina sementara setelah runner untuk cegah clone.",
    detail: "Mencegah bot mengejar tiruan nama dari token yang baru saja naik tinggi.",
  },
  POST_RUNNER_IMAGE_QUARANTINE: {
    label: "Karantina logo pasca-runner",
    short: "Gambar logo dikarantina 3 jam setelah runner.",
    detail: "Menahan token kloningan yang memakai ulang logo token runner.",
  },
  STOP_LOSS_SYMBOL_COOLDOWN: {
    label: "Jeda simbol pasca stop-loss",
    short: "Simbol dijeda 3 jam setelah posisi menyentuh stop-loss.",
    detail: "Mencegah bot terkena meta-dump berulang pada simbol yang sama.",
  },
};

const RULE_INFO: Record<string, {
  label: string;
  detail: string;
  trigger: string;
  effect: string;
  duration: string;
  mode: string;
  tone: string;
}> = {
  "Fee Collapse Detection": {
    label: "Deteksi fee anjlok",
    detail: "Mendeteksi penurunan aktivitas fee yang menandakan minat trading melemah.",
    trigger: "Aktivitas fee token terdeteksi jatuh menurut aturan strategi.",
    effect: "Pembelian token yang sama ditahan sementara.",
    duration: "12 jam",
    mode: "Jeda otomatis",
    tone: "green",
  },
  "Organic Drop Analysis": {
    label: "Analisis aktivitas organik",
    detail: "Mengawasi penurunan partisipasi trader organik pada token.",
    trigger: "Kualitas atau aktivitas organik memburuk.",
    effect: "Token masuk masa jeda agar bot tidak mengejar aktivitas semu.",
    duration: "12 jam",
    mode: "Jeda otomatis",
    tone: "green",
  },
  "Stale Volume Filter": {
    label: "Filter volume basi",
    detail: "Menahan token yang volumenya tidak lagi cukup segar untuk entry.",
    trigger: "Volume terbaru dinilai stale atau kehilangan momentum.",
    effect: "Entry baru pada token ditunda.",
    duration: "6 jam",
    mode: "Jeda otomatis",
    tone: "green",
  },
  "Danger Exit Guard": {
    label: "Proteksi exit berbahaya",
    detail: "Menyimpan bukti rug, scam, atau bahaya serius sebagai blokir permanen.",
    trigger: "Exit membawa bukti bahaya tingkat tinggi.",
    effect: "Target tidak dapat dibeli lagi sampai dibuka manual.",
    duration: "Permanen",
    mode: "Blokir permanen",
    tone: "red",
  },
  "Deployer Reputation Guard": {
    label: "Reputasi deployer",
    detail: "Mencegah token baru dari pembuat yang sudah memiliki riwayat buruk.",
    trigger: "Alamat deployer masuk daftar perlindungan.",
    effect: "Token lain dari deployer yang sama ikut tertahan.",
    duration: "Mengikuti status deployer",
    mode: "Cakupan deployer",
    tone: "violet",
  },
  "Temporary Cooldown Guard": {
    label: "Pengelola masa jeda",
    detail: "Memastikan cooldown berhenti memblokir setelah waktunya habis.",
    trigger: "TTL atau batas waktu perlindungan tercapai.",
    effect: "Riwayat tetap terlihat, tetapi pembelian tidak lagi diblokir.",
    duration: "Sesuai TTL",
    mode: "Sadar TTL",
    tone: "cyan",
  },
};

function field(row: Record<string, unknown>, ...names: string[]) {
  for (const name of names) if (row[name] != null && row[name] !== "") return row[name];
  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function finiteValue(value: unknown) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function shortAddress(value: string, left = 7, right = 6) {
  if (!value || value.length <= left + right + 2) return value || "—";
  return `${value.slice(0, left)}…${value.slice(-right)}`;
}

function scopeLabel(value: unknown) {
  return ({
    token: "Token",
    deployer: "Deployer",
    wallet_cluster: "Kelompok wallet",
    pair: "Pair",
    symbol: "Simbol",
    name: "Nama token",
    image: "Logo / gambar",
    social: "Akun sosial X",
  } as Record<string, string>)[String(value || "token").toLowerCase()] || "Target";
}

function sourceLabel(value: unknown) {
  return ({
    "Loss Cooldown Guard": "Proteksi setelah rugi",
    "Anti-Rugpull Guard": "Proteksi anti-rugpull",
    "Anti-Copycat Guard": "Proteksi anti-copycat",
    "Critical Exit Guard": "Proteksi exit kritis",
    "Strategy Gate": "Filter strategi",
    "Manual": "Ditambahkan manual",
  } as Record<string, string>)[String(value || "")] || text(value, "Sistem proteksi");
}

function reasonInfo(entry: Record<string, unknown>) {
  const code = String(field(entry, "reasonCode", "reason") || "OTHER")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_");
  return REASON_INFO[code] || {
    label: text(field(entry, "reason", "reasonCode"), "Aturan risiko"),
    short: "Target memenuhi salah satu aturan perlindungan bot.",
    detail: text(field(entry, "evidenceText"), "Buka detail untuk melihat sumber dan bukti yang tersimpan."),
  };
}

function exactDate(value: unknown) {
  const date = new Date(String(value || ""));
  if (Number.isNaN(date.getTime())) return "Waktu tidak tersedia";
  return `${date.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })} WIB`;
}

function durationLabel(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return "Selesai";
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} menit lagi`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 48) return `${hours} jam lagi`;
  return `${Math.ceil(hours / 24)} hari lagi`;
}

function expiryLabel(entry: Record<string, unknown>) {
  const group = statusGroup(entry);
  if (group === "blocked") return "Tidak kedaluwarsa";
  if (group === "review") return "Menunggu keputusan";
  if (group === "unblocked") return "Dibuka manual";
  if (group === "expired") return "Masa jeda selesai";
  const ttlMs = Number(field(entry, "ttlMs"));
  if (Number.isFinite(ttlMs)) return durationLabel(ttlMs);
  const expiresAt = new Date(String(field(entry, "expiresAt") || "")).getTime();
  return durationLabel(expiresAt - Date.now());
}

function ruleInfo(rule: { title: string; detail: string; mode: string }) {
  return RULE_INFO[rule.title] || {
    label: rule.title,
    detail: rule.detail,
    trigger: "Aturan aktif saat kondisi strategi yang terkait terpenuhi.",
    effect: rule.detail,
    duration: "Mengikuti konfigurasi",
    mode: rule.mode,
    tone: "cyan",
  };
}

function actionLabel(value: unknown) {
  return ({
    auto_add: "Ditambahkan otomatis",
    auto_update: "Diperbarui otomatis",
    manual_add: "Ditambahkan manual",
    permanent: "Diblokir permanen",
    review: "Ditandai untuk dicek",
    extend: "Masa jeda diperpanjang",
    unblock: "Proteksi dibuka",
    candidate_prefilter_blocked: "Diblokir di pre-filter",
    candidate_pre_enrichment_blocked: "Diblokir sebelum enrichment",
    candidate_filter_blocked: "Diblokir di filter entry",
    paper_entry_blocked: "Entry paper diblokir",
    trade_blocked: "Transaksi diblokir",
  } as Record<string, string>)[String(value || "").toLowerCase()] || text(value, "Aksi proteksi");
}

async function copyToClipboard(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  document.execCommand("copy");
  area.remove();
}

function BlacklistStatCard({ icon, label, value, detail, tone, help }: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail: ReactNode;
  tone: "cyan" | "green" | "violet" | "amber" | "red";
  help: ReactNode;
}) {
  return (
    <Panel className={`stat-card blacklist-stat-card tone-${tone}`}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-body">
        <span className="eyebrow">{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
      <InfoPopover title={label}>{help}</InfoPopover>
    </Panel>
  );
}

function statusGroup(entry: Record<string, unknown>) {
  const raw = String(field(entry, "status") || "").toLowerCase();
  if (raw === "permanent_blacklist") return "blocked";
  if (raw === "temporary_cooldown") return "cooldown";
  if (raw === "manual_review") return "review";
  if (raw === "unblocked") return "unblocked";
  if (raw === "expired") return "expired";
  return "blocked";
}

function statusLabel(group: string) {
  return ({
    blocked: "DIBLOKIR",
    cooldown: "JEDA",
    review: "PERLU DICEK",
    unblocked: "DIBUKA",
    expired: "SELESAI",
  } as Record<string, string>)[group] || "AKTIF";
}

function statusTone(group: string) {
  if (group === "blocked") return "red";
  if (group === "cooldown") return "amber";
  if (group === "review") return "violet";
  if (group === "unblocked" || group === "expired") return "neutral";
  return "cyan";
}

function subjectPlaceholder(scope: BlacklistScope) {
  if (scope === "deployer") return "Alamat wallet pembuat token";
  if (scope === "wallet_cluster") return "Nama atau alamat kelompok wallet";
  if (scope === "pair") return "Contoh: TOKEN-SOL";
  if (scope === "symbol") return "Contoh: PEPE";
  if (scope === "name") return "Nama token yang akan diblokir";
  if (scope === "image") return "URL gambar logo token";
  if (scope === "social") return "Contoh: @akun_x atau https://x.com/akun_x";
  return "Alamat token (mint)";
}

export function BlacklistPage() {
  const { hidePnl } = useHidePnl();
  const { blacklist, loading, refresh } = useDashboardData();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | BlacklistScope>("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState<AddDraft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState("");
  const [actionMessage, setActionMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [activeSideTab, setActiveSideTab] = useState<"rules" | "actions">("rules");
  const [selectedEntry, setSelectedEntry] = useState<Record<string, unknown> | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  const entries = useMemo(() => {
    const storedEntries = blacklist?.entries || [];
    if (storedEntries.length) return storedEntries;
    return (blacklist?.token.entries || []).map((entry, index) => ({
      id: `token-${index}`,
      subject: entry.mint,
      tokenMint: entry.mint,
      reason: entry.reason,
      createdAt: entry.at,
      status: "temporary_cooldown",
      severity: "warning",
      scope: "token",
    }));
  }, [blacklist]);
  const filtered = useMemo(() => entries.filter((entry) => {
    const haystack = Object.values(entry).join(" ").toLowerCase();
    return haystack.includes(query.toLowerCase())
      && (scope === "all" || String(field(entry, "scope") || "token").toLowerCase() === scope)
      && (status === "all" || statusGroup(entry) === status);
  }), [entries, query, scope, status]);
  const summary = useMemo(() => {
    const activeEntries = entries.filter((entry) => {
      const group = statusGroup(entry);
      return group !== "unblocked" && group !== "expired";
    });
    return {
      active: activeEntries.length,
      blocked: activeEntries.filter((entry) => statusGroup(entry) === "blocked").length,
      cooldown: activeEntries.filter((entry) => statusGroup(entry) === "cooldown").length,
      review: activeEntries.filter((entry) => statusGroup(entry) === "review").length,
      history: Math.max(0, entries.length - activeEntries.length),
    };
  }, [entries]);
  const recentActionGroups = useMemo(() => {
    const grouped = new Map<string, Record<string, unknown> & { count: number }>();
    for (const action of blacklist?.recentActions || []) {
      const key = [
        field(action, "entryId"),
        field(action, "action", "type"),
        field(action, "pair", "subject", "token", "mint"),
        field(action, "reasonCode", "reason"),
      ].join(":");
      const current = grouped.get(key);
      if (current) {
        current.count += 1;
      } else {
        grouped.set(key, { ...action, count: 1 });
      }
    }
    return [...grouped.values()].slice(0, 10);
  }, [blacklist?.recentActions]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleEntries = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const visibleStart = filtered.length ? ((currentPage - 1) * PAGE_SIZE) + 1 : 0;
  const visibleEnd = Math.min(currentPage * PAGE_SIZE, filtered.length);

  const mutate = async (id: string, successMessage: string, action: () => Promise<unknown>) => {
    setBusyId(id);
    setActionMessage(null);
    try {
      await action();
      setActionMessage({ tone: "success", text: successMessage });
      await refresh();
      return true;
    } catch (error) {
      setActionMessage({ tone: "error", text: error instanceof Error ? error.message : "Aksi gagal disimpan. Coba lagi." });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const confirmAction = (message: string) => window.confirm(message);

  const copyValue = async (value: string) => {
    try {
      await copyToClipboard(value);
      setCopiedValue(value);
      window.setTimeout(() => setCopiedValue((current) => current === value ? null : current), 1600);
    } catch {
      setActionMessage({ tone: "error", text: "Alamat gagal disalin. Pilih alamat lalu salin secara manual." });
    }
  };

  useEffect(() => {
    if (!selectedEntry) return;
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedEntry(null);
    };
    document.addEventListener("keydown", closeEscape);
    return () => document.removeEventListener("keydown", closeEscape);
  }, [selectedEntry]);

  const handleAddManual = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.subject.trim()) {
      setFormError("Alamat atau nama target harus diisi.");
      return;
    }
    setFormError("");
    try {
      await agentApi.addBlacklist({
        subject: draft.subject.trim(),
        scope: draft.scope,
        reasonCode: draft.reasonCode,
        reason: draft.reason.trim() || undefined,
        status: draft.status,
        hours: draft.status === "temporary_cooldown" ? Number(draft.hours) : undefined,
      });
      setDraft(EMPTY_DRAFT);
      setShowAdd(false);
      setPage(1);
      setActionMessage({ tone: "success", text: "Perlindungan baru sudah disimpan." });
      await refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Gagal menyimpan blacklist.");
    }
  };

  return (
    <div className={`blacklist-page-wrapper${showAdd ? " has-add-form" : ""}`}>
      <PageIntro
        title="Blacklist Control"
        description="Hentikan token berbahaya dan beri jeda pada token yang baru rugi, supaya bot tidak masuk berulang."
      />

      {showAdd ? (
        <Panel className="blacklist-add-panel" title="TAMBAH PERLINDUNGAN" icon={<ShieldCheck size={17} />}>
          <form className="blacklist-add-form" onSubmit={handleAddManual}>
            <label><span>Yang ingin dijaga</span><select value={draft.scope} onChange={(event) => setDraft((value) => ({ ...value, scope: event.target.value as BlacklistScope }))}><option value="token">Token tertentu</option><option value="deployer">Pembuat token</option><option value="wallet_cluster">Kelompok wallet</option><option value="pair">Pair</option><option value="symbol">Simbol</option><option value="name">Nama token</option><option value="image">Logo / gambar</option><option value="social">Akun sosial X</option></select></label>
            <label><span>Alamat / nama</span><input value={draft.subject} onChange={(event) => setDraft((value) => ({ ...value, subject: event.target.value }))} placeholder={subjectPlaceholder(draft.scope)} /></label>
            <label><span>Alasan</span><select value={draft.reasonCode} onChange={(event) => setDraft((value) => ({ ...value, reasonCode: event.target.value }))}><option value="MANUAL_BLOCK">Blokir manual</option><option value="REPEATED_STOP_LOSS">Rugi berulang</option><option value="LATE_ENTRY">Masuk terlalu telat</option><option value="SUSPICIOUS_WALLET">Wallet mencurigakan</option><option value="LIQUIDITY_REMOVED">Likuiditas hilang</option><option value="OTHER">Lainnya</option></select></label>
            <label><span>Jenis perlindungan</span><select value={draft.status} onChange={(event) => setDraft((value) => ({ ...value, status: event.target.value as BlacklistStatus }))}><option value="temporary_cooldown">Jeda sementara</option><option value="permanent_blacklist">Blokir selamanya</option><option value="manual_review">Perlu dicek dulu</option></select></label>
            {draft.status === "temporary_cooldown" ? <label><span>Lama jeda</span><select value={draft.hours} onChange={(event) => setDraft((value) => ({ ...value, hours: event.target.value }))}><option value="0.5">30 menit</option><option value="6">6 jam</option><option value="12">12 jam</option><option value="24">24 jam</option></select></label> : <p className="blacklist-form-note">{draft.status === "manual_review" ? "Perlu dicek tidak memblokir pembelian secara otomatis." : "Blokir selamanya hanya untuk token atau pembuat token yang terbukti berbahaya."}</p>}
            <label className="blacklist-note-field"><span>Catatan tambahan</span><input value={draft.reason} onChange={(event) => setDraft((value) => ({ ...value, reason: event.target.value }))} placeholder="Opsional" /></label>
            {formError ? <p className="blacklist-form-error">{formError}</p> : null}
            <div className="blacklist-form-actions"><Button type="button" onClick={() => setShowAdd(false)}>Batal</Button><Button type="submit" tone="primary"><ShieldCheck />Simpan perlindungan</Button></div>
          </form>
        </Panel>
      ) : null}

      <div className="stat-grid four">
        <BlacklistStatCard
          icon={<Ban />}
          label="BLOKIR PERMANEN"
          value={summary.blocked}
          detail="Tidak bisa dibeli sampai dibuka manual"
          tone="red"
          help={<>
            <p>Target di kategori ini ditolak sebelum proses entry. Statusnya tidak memiliki waktu kedaluwarsa.</p>
            <dl><div><dt>Dampak</dt><dd>Memblokir pembelian</dd></div><div><dt>Berakhir</dt><dd>Hanya jika dibuka manual</dd></div></dl>
          </>}
        />
        <BlacklistStatCard
          icon={<Clock3 />}
          label="SEDANG JEDA"
          value={summary.cooldown}
          detail="Diblokir sementara sampai waktunya habis"
          tone="amber"
          help={<>
            <p>Cooldown mencegah bot langsung masuk lagi setelah rugi atau setelah sinyal risiko sementara.</p>
            <dl><div><dt>Dampak</dt><dd>Memblokir sementara</dd></div><div><dt>Berakhir</dt><dd>Otomatis saat TTL habis</dd></div></dl>
          </>}
        />
        <BlacklistStatCard
          icon={<UserRoundSearch />}
          label="PERLU DICEK"
          value={summary.review}
          detail="Ditandai, tetapi belum memblokir entry"
          tone="violet"
          help={<>
            <p>Target ini membutuhkan keputusan operator. Penandaan review sendiri tidak menghentikan pembelian.</p>
            <dl><div><dt>Dampak</dt><dd>Informasi saja</dd></div><div><dt>Tindakan</dt><dd>Periksa lalu blokir atau buka</dd></div></dl>
          </>}
        />
        <BlacklistStatCard
          icon={<ShieldAlert />}
          label="PROTEKSI AKTIF"
          value={summary.active}
          detail={summary.history ? `${summary.history} target sudah menjadi riwayat` : "Token dan wallet sedang dipantau"}
          tone="cyan"
          help={<>
            <p>Total semua perlindungan yang belum selesai: blokir permanen, cooldown, dan target yang masih menunggu pemeriksaan.</p>
            <dl><div><dt>Aktif sekarang</dt><dd>{summary.active} target</dd></div><div><dt>Riwayat</dt><dd>{summary.history} target</dd></div></dl>
          </>}
        />
      </div>

      <div className="blacklist-layout">
        <Panel
          className="blacklist-table-panel"
          title="DAFTAR PROTEKSI"
          icon={<Ban size={17} />}
          action={(
            <div className="blacklist-panel-actions">
              <Button tone="primary" onClick={() => { setFormError(""); setShowAdd((visible) => !visible); }}><Plus />{showAdd ? "Tutup" : "Tambah"}</Button>
              <div className="table-tools">
                <SearchBox value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Cari token atau alasan…" />
                <select aria-label="Saring jenis target" value={scope} onChange={(event) => { setScope(event.target.value as "all" | BlacklistScope); setPage(1); }}><option value="all">Semua jenis</option><option value="token">Token</option><option value="deployer">Pembuat</option><option value="wallet_cluster">Kelompok wallet</option><option value="pair">Pair</option><option value="symbol">Simbol</option><option value="name">Nama token</option><option value="image">Logo / gambar</option><option value="social">Akun sosial X</option></select>
                <select aria-label="Saring status blacklist" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="all">Semua status</option><option value="blocked">Diblokir</option><option value="cooldown">Jeda sementara</option><option value="review">Perlu dicek</option><option value="unblocked">Sudah dibuka</option><option value="expired">Selesai</option></select>
              </div>
            </div>
          )}
        >
          <div className="blacklist-read-guide">
            <ShieldCheck />
            <div>
              <b>Cara baca cepat</b>
              <span><strong>Jeda</strong> memblokir sementara · <strong>Permanen</strong> harus dibuka manual · klik <strong>Lihat detail</strong> untuk bukti dan tindakan.</span>
            </div>
            <InfoPopover title="Cara kerja daftar proteksi">
              <p>Satu baris mewakili satu token, deployer, pair, atau kelompok wallet yang pernah terkena aturan perlindungan.</p>
              <dl>
                <div><dt>Aktif</dt><dd>Sedang memengaruhi keputusan entry</dd></div>
                <div><dt>Riwayat</dt><dd>Tetap disimpan, tetapi tidak memblokir</dd></div>
                <div><dt>Lihat detail</dt><dd>Menampilkan alasan, bukti, TTL, dan tombol pengelolaan</dd></div>
              </dl>
            </InfoPopover>
          </div>
          {actionMessage ? <p className={`blacklist-action-message ${actionMessage.tone}`} role="status">{actionMessage.text}</p> : null}
          <div className="data-table blacklist-table">
            <div className="table-row table-head"><span>Target</span><span>Mengapa dilindungi</span><span>Ditambahkan</span><span>Status & durasi</span><span>Detail</span></div>
            <div className="table-body-scroll">
              {visibleEntries.map((entry, index) => {
                const id = String(field(entry, "id") ?? index);
                const subject = text(field(entry, "subject", "tokenMint", "mint", "pair"), "Target tidak dikenal");
                const pair = text(field(entry, "pair"), scopeLabel(field(entry, "scope")));
                const group = statusGroup(entry);
                const severity = String(field(entry, "severity") || "warning").toLowerCase();
                const reason = reasonInfo(entry);
                const blocks = Boolean(field(entry, "blocks"));
                return (
                  <div className={`table-row blacklist-entry-row ${blocks ? "is-blocking" : "is-history"}`} key={id}>
                    <span className="token-cell" data-label="Target">
                      <TokenMark name={pair} seed={subject} mint={subject} />
                      <span className="blacklist-target-copy">
                        <b>{pair}</b>
                        <small><Badge tone="neutral">{scopeLabel(field(entry, "scope"))}</Badge>{shortAddress(subject)}</small>
                      </span>
                    </span>
                    <span className="blacklist-reason-cell" data-label="Alasan">
                      <b>{reason.label}</b>
                      <small>{reason.short}</small>
                      <em className={`risk-dot risk-${severity}`}>{severity === "critical" || severity === "blocked" ? "Risiko tinggi" : "Perlu perhatian"}</em>
                    </span>
                    <span className="blacklist-time-cell" data-label="Ditambahkan"><b>{relativeDate(String(field(entry, "createdAt", "at") || ""))}</b><small>{sourceLabel(field(entry, "source"))}</small></span>
                    <span className="blacklist-status-cell" data-label="Status"><Badge tone={statusTone(group)}>{statusLabel(group)}</Badge><small>{expiryLabel(entry)}</small></span>
                    <span className="blacklist-detail-cell" data-label="Detail"><button type="button" className="blacklist-detail-button" onClick={() => setSelectedEntry(entry)}><Eye />Lihat detail</button></span>
                  </div>
                );
              })}
              {!filtered.length ? <EmptyState loading={loading} title="Belum ada data perlindungan" detail="Token yang dijeda atau diblokir akan muncul di sini." /> : null}
            </div>
            <div className="blacklist-pagination">
              <span>{filtered.length > 0 ? `Menampilkan ${visibleStart}–${visibleEnd} dari ${filtered.length} target` : "0 target ditemukan"}</span>
              {totalPages > 1 ? (
                <div>
                  <button type="button" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                    <ChevronLeft size={13} />
                    Sebelumnya
                  </button>
                  <b>{currentPage} / {totalPages}</b>
                  <button type="button" disabled={currentPage === totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>
                    Berikutnya
                    <ChevronRight size={13} />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </Panel>

        <Panel
          className="blacklist-side-panel"
          title={activeSideTab === "rules" ? "ATURAN SAAT INI" : "AKSI TERBARU"}
          icon={activeSideTab === "rules" ? <ShieldCheck size={17} /> : <RefreshCw size={17} />}
          action={
            <div className="segmented">
              <button className={activeSideTab === "rules" ? "active" : ""} onClick={() => setActiveSideTab("rules")}>
                Aturan ({blacklist?.rules?.length || 0})
              </button>
              <button className={activeSideTab === "actions" ? "active" : ""} onClick={() => setActiveSideTab("actions")}>
                Aksi ({blacklist?.recentActions?.length || 0})
              </button>
            </div>
          }
        >
          {activeSideTab === "rules" ? (
            <div className="rule-list">
              {(blacklist?.rules || []).map((rule, index) => {
                const info = ruleInfo(rule);
                return (
                  <article key={rule.title}>
                    <span className={`rule-number tone-${info.tone}`}>{String(index + 1).padStart(2, "0")}</span>
                    <div>
                      <b>{info.label}</b>
                      <p>{info.detail}</p>
                      <Badge tone={info.tone}>{info.mode}</Badge>
                    </div>
                    <InfoPopover title={info.label}>
                      <p>{info.detail}</p>
                      <dl>
                        <div><dt>Pemicu</dt><dd>{info.trigger}</dd></div>
                        <div><dt>Dampak</dt><dd>{info.effect}</dd></div>
                        <div><dt>Durasi</dt><dd>{info.duration}</dd></div>
                      </dl>
                    </InfoPopover>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="recent-actions">
              {recentActionGroups.map((action, index) => {
                const actionName = actionLabel(field(action, "action", "type"));
                const actionTone = String(field(action, "action", "type")).toLowerCase().includes("unblock") ? "green" : "cyan";
                const target = text(field(action, "pair", "subject", "token", "mint"), "Target tidak dikenal");
                return (
                  <article key={`${field(action, "id") || index}`}>
                    <div className="recent-action-topline">
                      <Badge tone={actionTone}>{actionName}</Badge>
                      {action.count > 1 ? <span className="action-count">×{action.count}</span> : null}
                      <time>{relativeDate(String(field(action, "at") || ""))}</time>
                    </div>
                    <b>{target}</b>
                    <span>{reasonInfo({ reasonCode: field(action, "reasonCode", "reason") }).label}</span>
                    <InfoPopover title={`${actionName}: ${target}`}>
                      <p>{hidePnl ? maskSolInText(text(field(action, "summary"), `${actionName} untuk ${target}.`)) : text(field(action, "summary"), `${actionName} untuk ${target}.`)}</p>
                      <dl>
                        <div><dt>Waktu terakhir</dt><dd>{exactDate(field(action, "at"))}</dd></div>
                        <div><dt>Alasan</dt><dd>{reasonInfo({ reasonCode: field(action, "reasonCode", "reason") }).label}</dd></div>
                        <div><dt>Jumlah event</dt><dd>{action.count}</dd></div>
                      </dl>
                    </InfoPopover>
                  </article>
                );
              })}
              {!blacklist?.recentActions?.length ? <EmptyState title="Belum ada aksi" detail="Aksi blacklist akan muncul di sini." /> : null}
            </div>
          )}
        </Panel>
      </div>

      {selectedEntry ? (() => {
        const id = String(field(selectedEntry, "id") || "");
        const subject = text(field(selectedEntry, "subject", "tokenMint", "mint", "pair"), "Target tidak dikenal");
        const pair = text(field(selectedEntry, "pair"), scopeLabel(field(selectedEntry, "scope")));
        const group = statusGroup(selectedEntry);
        const reason = reasonInfo(selectedEntry);
        const evidence = asRecord(field(selectedEntry, "evidence"));
        const pnlPct = finiteValue(field(evidence, "pnlPct"));
        const pnlSol = finiteValue(field(evidence, "pnlSol"));
        const entryMcap = finiteValue(field(evidence, "entryMcap"));
        const exitMcap = finiteValue(field(evidence, "exitMcap"));
        const editable = /^\d+$/.test(id);
        const isBusy = busyId === id;
        return createPortal(
          <div className="blacklist-detail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedEntry(null); }}>
            <section className="blacklist-detail-modal" role="dialog" aria-modal="true" aria-labelledby="blacklist-detail-title">
              <header>
                <div>
                  <span className="detail-kicker">{scopeLabel(field(selectedEntry, "scope"))} · {statusLabel(group)}</span>
                  <h2 id="blacklist-detail-title">{pair}</h2>
                  <p>{reason.short}</p>
                </div>
                <button type="button" aria-label="Tutup detail" onClick={() => setSelectedEntry(null)}><X /></button>
              </header>

              <div className="blacklist-detail-body">
                <div className="blacklist-address-box">
                  <span><small>Alamat target</small><code>{subject}</code></span>
                  <button type="button" onClick={() => void copyValue(subject)}><Copy />{copiedValue === subject ? "Tersalin" : "Salin alamat"}</button>
                </div>

                <div className="blacklist-detail-summary">
                  <article>
                    <small>Status sekarang</small>
                    <Badge tone={statusTone(group)}>{statusLabel(group)}</Badge>
                    <p>{Boolean(field(selectedEntry, "blocks")) ? "Saat ini memblokir pembelian." : "Tidak sedang memblokir pembelian."}</p>
                  </article>
                  <article>
                    <small>Sisa perlindungan</small>
                    <strong>{expiryLabel(selectedEntry)}</strong>
                    <p>{field(selectedEntry, "expiresAt") ? `Berakhir ${exactDate(field(selectedEntry, "expiresAt"))}` : "Tidak memiliki waktu berakhir otomatis."}</p>
                  </article>
                  <article>
                    <small>Terpicu</small>
                    <strong>{Number(field(selectedEntry, "hitCount")) || 1}×</strong>
                    <p>Terakhir terlihat {relativeDate(String(field(selectedEntry, "lastSeenAt", "updatedAt", "createdAt") || ""))}.</p>
                  </article>
                </div>

                <article className="blacklist-reason-explainer">
                  <div><ShieldAlert /><span><small>Alasan perlindungan</small><strong>{reason.label}</strong></span></div>
                  <p>{hidePnl ? maskSolInText(reason.detail) : reason.detail}</p>
                  <dl>
                    <div><dt>Sumber</dt><dd>{sourceLabel(field(selectedEntry, "source"))}</dd></div>
                    <div><dt>Dibuat</dt><dd>{exactDate(field(selectedEntry, "createdAt", "at"))}</dd></div>
                    <div><dt>Ditambahkan</dt><dd>{field(selectedEntry, "manuallyAdded") ? "Manual" : "Otomatis oleh bot"}</dd></div>
                  </dl>
                </article>

                {pnlPct != null || pnlSol != null || entryMcap != null || exitMcap != null ? (
                  <article className="blacklist-evidence-card">
                    <div><b>Bukti dari posisi terakhir</b><small>Data ini menjelaskan kenapa cooldown dibuat.</small></div>
                    <dl>
                      {pnlPct != null ? <div><dt>Hasil posisi</dt><dd className={pnlPct < 0 ? "text-negative" : "text-positive"}>{pnlPct > 0 ? "+" : ""}{pnlPct.toFixed(2)}%</dd></div> : null}
                      {pnlSol != null ? <div><dt>PnL</dt><dd className={pnlSol < 0 ? "text-negative" : "text-positive"}>{hidePnl ? MASKED_SOL : `${pnlSol > 0 ? "+" : ""}${pnlSol.toFixed(4)} SOL`}</dd></div> : null}
                      {entryMcap != null ? <div><dt>Entry market cap</dt><dd>${Math.round(entryMcap).toLocaleString("en-US")}</dd></div> : null}
                      {exitMcap != null ? <div><dt>Exit market cap</dt><dd>${Math.round(exitMcap).toLocaleString("en-US")}</dd></div> : null}
                    </dl>
                  </article>
                ) : field(selectedEntry, "evidenceText") ? (
                  <article className="blacklist-evidence-card">
                    <div><b>Bukti yang tersimpan</b><small>Ringkasan dari rule engine.</small></div>
                    <p>{hidePnl ? maskSolInText(text(field(selectedEntry, "evidenceText"))) : text(field(selectedEntry, "evidenceText"))}</p>
                  </article>
                ) : null}
              </div>

              <footer>
                <div>
                  <b>Kelola perlindungan</b>
                  <span>Perubahan ini langsung memengaruhi keputusan entry bot.</span>
                </div>
                <div className="blacklist-detail-actions">
                  <button type="button" disabled={!editable || isBusy} onClick={() => void mutate(id, "Target ditandai untuk dicek.", () => agentApi.blacklistAction(id, "review")).then((saved) => { if (saved) setSelectedEntry(null); })}><UserRoundSearch />Perlu dicek</button>
                  <button type="button" disabled={!editable || isBusy} onClick={() => void mutate(id, "Target dijeda selama 24 jam.", () => agentApi.blacklistAction(id, "extend", { hours: 24 })).then((saved) => { if (saved) setSelectedEntry(null); })}><RefreshCw className={isBusy ? "spin" : ""} />Jeda 24 jam</button>
                  <button type="button" className="danger" disabled={!editable || isBusy} onClick={() => { if (confirmAction(`Blokir ${pair} selamanya? Target ini tidak akan bisa dibeli sampai dibuka lagi secara manual.`)) void mutate(id, "Target diblokir selamanya.", () => agentApi.blacklistAction(id, "permanent")).then((saved) => { if (saved) setSelectedEntry(null); }); }}><Ban />Blokir permanen</button>
                  <button type="button" className="success" disabled={!editable || isBusy} onClick={() => { if (confirmAction(`Buka proteksi untuk ${pair}? Bot bisa mempertimbangkan target ini lagi jika syarat lain terpenuhi.`)) void mutate(id, "Proteksi target sudah dibuka.", () => agentApi.blacklistAction(id, "unblock")).then((saved) => { if (saved) setSelectedEntry(null); }); }}><ShieldCheck />Buka proteksi</button>
                </div>
              </footer>
            </section>
          </div>,
          document.body,
        );
      })() : null}
    </div>
  );
}
