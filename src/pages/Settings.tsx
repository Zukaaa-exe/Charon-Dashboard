import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Eye,
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  DollarSign,
  Filter,
  Gauge,
  Layers,
  Lock,
  MessageSquare,
  Minus,
  PlugZap,
  Plus,
  Radar,
  RotateCcw,
  Save,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Target,
  TrendingUp,
  Unlock,
  Wifi,
  Zap,
} from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { formatFiatFromUsd } from "../lib/currency";
import { useFiatCurrency } from "../lib/useFiatCurrency";
import { Button, PageIntro, Panel } from "../components/ui";

type Draft = Record<string, unknown>;
type SettingsTab = "overrides" | "strategy" | "system" | "notifications";

const DASHBOARD_OVERRIDE_KEYS = new Set(["maxPositionSizeSol", "maxOpenPositions", "maxDailyLossPct"]);

const NUMERIC_SETTING_KEYS = new Set([
  "maxPositionSizeSol", "maxOpenPositions", "maxDailyLossPct", "stopLossPct", "takeProfitPct",
  "trailingPercent", "trailingActivationPercent", "profitProtectPercent", "profitProtectActivationPercent",
  "earlyTimeDecayExitMinutes", "earlyTimeDecayMaxCurrentPnlPercent",
  "timeDecayExitMinutes", "timeDecayTriggerPercent", "timeDecayMaxCurrentPnlPercent", "entryConfidence", "maxHoldMinutes",
  "compoundRatePercent", "compoundRiskPerTradePct", "compoundMinPositionSizeSol",
  "compoundMaxPositionSizeSol", "compoundFreezeDrawdownPct", "dashboardRefreshSec", "maxPaperTrades",
  "defaultPaperBalanceSol", "slippageTolerancePct", "minMarketCapUsd", "maxMarketCapUsd",
  "liquidityThresholdUsd", "minHolders", "minSourceCount", "minFeeClaimSol", "minGmgnTotalFeeSol",
  "minTrendingVolumeUsd", "minTrendingSwaps", "riskScoreThreshold", "maxTopHolderPercent",
  "maxTop20HolderPercent", "maxRugRatioPct", "maxBundlerRatePct", "reconnectMaxRetries",
  "reconnectBackoffSec",
]);

function numericInputValue(raw: string) {
  return raw.replace(/,/g, ".").replace(/\s/g, "");
}

function draftForSave(draft: Draft) {
  const normalized: Draft = { ...draft };
  for (const key of NUMERIC_SETTING_KEYS) {
    if (!(key in normalized)) continue;
    const raw = numericInputValue(String(normalized[key] ?? ""));
    const parsed = Number(raw);
    if (raw === "" || !Number.isFinite(parsed)) throw new Error(`Nilai ${key} belum valid.`);
    normalized[key] = parsed;
  }
  return normalized;
}

function isErrorMessage(message: string) {
  const normalized = message.toLowerCase();
  return ["unable", "lock", "gagal", "belum valid", "error"].some((part) => normalized.includes(part));
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<any> }> = [
  { id: "overrides", label: "Runtime Overrides", icon: SlidersHorizontal },
  { id: "strategy", label: "Strategy & Rules", icon: Bot },
  { id: "system", label: "System & Network", icon: Settings },
  { id: "notifications", label: "Notifications", icon: Bell },
];

export function SettingsPage() {
  const { settings, refresh, clearPaperData, applySettings, status, account, solPrice } = useDashboardData();
  const source = useMemo(() => (settings?.settings || settings || {}) as Draft, [settings]);
  const notificationChannels = (settings as Record<string, unknown> | null)?.notificationChannels as
    | { telegram?: { enabled?: boolean; chatIdMasked?: string | null }; discord?: { enabled?: boolean } }
    | undefined;
  const [activeTab, setActiveTab] = useState<SettingsTab>("overrides");
  const layoutRef = useRef<HTMLDivElement>(null);

  const resetSettingsScroll = () => {
    if (layoutRef.current) {
      layoutRef.current.scrollTop = 0;
      if (typeof layoutRef.current.scrollTo === "function") {
        layoutRef.current.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      }
    }
    const main = document.querySelector(".main.page-settings");
    if (main) main.scrollTop = 0;
    const pageContent = document.querySelector(".page-content");
    if (pageContent) pageContent.scrollTop = 0;
    const settingsPage = document.querySelector(".settings-page");
    if (settingsPage) settingsPage.scrollTop = 0;
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    }
    if (typeof document !== "undefined") {
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    }
  };

  useLayoutEffect(() => {
    resetSettingsScroll();
  }, [activeTab]);

  useEffect(() => {
    resetSettingsScroll();
    const id = requestAnimationFrame(resetSettingsScroll);
    return () => cancelAnimationFrame(id);
  }, [activeTab]);

  const [draft, setDraft] = useState<Draft>({});
  const [dirtyKeys, setDirtyKeys] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = dirtyKeys.size > 0;

  const strategies = useMemo(() => {
    return Array.isArray(settings?.strategies) ? (settings.strategies as Record<string, unknown>[]) : [];
  }, [settings?.strategies]);

  const activeStrategyId = useMemo(() => {
    if (typeof source.strategy === "string" && source.strategy) return source.strategy;
    if (settings?.strategy && typeof settings.strategy === "object" && "id" in (settings.strategy as Record<string, unknown>)) {
      return String((settings.strategy as Record<string, unknown>).id || "");
    }
    const enabledStrat = strategies.find((s) => Boolean(s.enabled));
    if (enabledStrat?.id) return String(enabledStrat.id);
    return "fast_strat";
  }, [source.strategy, settings?.strategy, strategies]);

  const [inspectedStrategyId, setInspectedStrategyId] = useState<string>("");

  useEffect(() => {
    if (inspectedStrategyId && inspectedStrategyId === activeStrategyId) {
      setInspectedStrategyId("");
    }
  }, [activeStrategyId, inspectedStrategyId]);

  const currentInspectedId = inspectedStrategyId || activeStrategyId;

  const activeStrategyInfo = useMemo(() => {
    return strategies.find((item) => String(item.id) === activeStrategyId) || strategies[0] || null;
  }, [strategies, activeStrategyId]);

  const strategyInfo = useMemo(() => {
    const selected = strategies.find((item) => String(item.id) === currentInspectedId);
    return selected || activeStrategyInfo;
  }, [strategies, currentInspectedId, activeStrategyInfo]);

  useEffect(() => {
    if (!dirty && !busy) setDraft(source);
  }, [source, dirty, busy]);

  const update = (key: string, value: unknown) => {
    if (!DASHBOARD_OVERRIDE_KEYS.has(key)) {
      setMessage("Setting dikunci. Dashboard hanya boleh mengubah Position Size, Max Open Positions, dan Batas Rugi Harian.");
      return;
    }
    setDraft((current) => ({ ...current, [key]: value }));
    setDirtyKeys((current) => new Set(current).add(key));
    setMessage("");
  };

  const save = async () => {
    setBusy(true);
    try {
      const wasLive = String(status?.mode || "").toLowerCase() === "live";
      const patch = Object.fromEntries(Array.from(dirtyKeys, (key) => [key, draft[key]]));
      const updated = await agentApi.updateSettings(draftForSave(patch));
      const saved = (updated.settings || updated) as Draft;
      applySettings(updated, updated.paperAccount || null);
      setDraft(saved);
      setDirtyKeys(new Set());
      if (wasLive && (updated as Record<string, any>)?.runtimeSync?.liveDowngraded) {
        await agentApi.armLive({ activateLiveMode: true });
      }
      await refresh();
      setMessage("Settings tersimpan, terverifikasi, dan langsung diterapkan ke runtime agent.");
    }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save settings"); }
    finally { setBusy(false); }
  };

  const toggleGateBypass = async (nextBypass: boolean) => {
    setBusy(true);
    try {
      await agentApi.setPromotionGateBypass(nextBypass);
      await refresh();
      setMessage(nextBypass
        ? "Bypass Syarat 300 Paper Trade AKTIF. Kamu bisa langsung Arm Live dari tombol Live Execution."
        : "Bypass Promotion Gate dimatikan (syarat penuh kembali aktif).");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal mengubah bypass promotion gate");
    } finally {
      setBusy(false);
    }
  };

  const activateLiveMode = async () => {
    const statusObj = status as Record<string, any> | null;
    const bypassEnabled = Boolean(statusObj?.liveArm?.promotionOperatorBypass ?? source.livePromotionGateBypass);
    const liveBal = Number(statusObj?.liveWalletBalanceSol);
    const lossPct = Number(draft.maxDailyLossPct ?? source.maxDailyLossPct ?? 0);
    const capSol = Number.isFinite(liveBal) && liveBal > 0.02 ? liveBal - 0.02 : 0;
    const lossInfo = lossPct > 0 && capSol > 0
      ? `Batas rugi harian aktif: ${lossPct}% (~-${(capSol * lossPct / 100).toFixed(4)} SOL).`
      : "PERHATIAN: Batas Rugi Harian masih 0% (OFF)!";
    if (!window.confirm(
      `Aktifkan Mode LIVE (UANG ASLI) sekarang?\n\nWallet tersedia: ${Number.isFinite(liveBal) ? liveBal.toFixed(4) : "—"} SOL\n${lossInfo}\n${bypassEnabled ? "Bypass Syarat 300 Trade: AKTIF" : "Syarat 300 Trade: AKTIF"}`,
    )) return;
    setBusy(true);
    try {
      const res = await agentApi.armLive({ activateLiveMode: true, bypassPromotionGate: bypassEnabled });
      await refresh();
      if (res?.armed) {
        setMessage("Mode LIVE berhasil di-ARM dan AKTIF!");
      } else {
        setMessage("Preflight Live belum lengkap; cek status di System & Network.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? `Gagal Arm Live: ${error.message}` : "Gagal mengaktifkan mode Live");
    } finally {
      setBusy(false);
    }
  };

  const deactivateLiveMode = async () => {
    setBusy(true);
    try {
      await agentApi.disarmLive();
      await refresh();
      setMessage("Mode LIVE dimatikan. Bot kembali aman ke mode PAPER (dry_run).");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal mematikan mode Live");
    } finally {
      setBusy(false);
    }
  };

  const resetPaperTrade = async () => {
    if (!window.confirm("Reset paper trade? Semua posisi, riwayat, P&L, catatan, dan grafik equity paper akan dihapus. Pengaturan strategi dan status agent tidak diubah.")) return;
    setBusy(true);
    try {
      const account = await agentApi.resetPaper();
      clearPaperData(account);
      await refresh();
      setMessage("Data paper trade sudah dikosongkan. Dashboard akan memuat data baru dari nol.");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "API tidak dapat dihubungi";
      setMessage(`Reset paper trade gagal: ${detail}`);
    }
    finally { setBusy(false); }
  };

  return (
    <section className="settings-page">
      <PageIntro title="Settings" description="Runtime override terbatas. Strategy tetap memiliki entry, exit, filter, dan safety policy." />
      <div className="settings-lock-warning" role="note">
        <Shield size={18} />
        <div>
          <b>
            {activeTab === "strategy"
              ? "IMMUTABLE STRATEGY POLICY ENGINE"
              : activeTab === "overrides"
              ? "RUNTIME OVERRIDES COCKPIT"
              : activeTab === "system"
              ? "SYSTEM RUNTIME & NETWORK MESH"
              : "OMNI-CHANNEL DISPATCH MATRIX"}
          </b>
          <span>
            {activeTab === "strategy"
              ? "Arsitektur kuantitatif aktif (Dual-Lane Arms, Anti-Rug Gates, Exit Ladder). Diatur ketat oleh model strategi."
              : activeTab === "overrides"
              ? "Hanya Position Size dan Max Open Positions dapat diedit. Nilai baru langsung aktif ke transaksi berikutnya."
              : activeTab === "system"
              ? "Telemetri node Solana RPC, routing aggregator Jupiter v6, PM2 supervisor, dan tata kelola paper treasury."
              : "Router notifikasi realtime multi-channel (Telegram & Discord Webhook) dengan rate limiting dan template simulator."}
          </span>
        </div>
      </div>
      <nav className="settings-tabs" aria-label="Settings sections">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button key={tab.id} disabled={busy} className={activeTab === tab.id ? "active" : ""} onClick={() => { setActiveTab(tab.id); resetSettingsScroll(); }}>
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
      {message ? <div className={`settings-message ${isErrorMessage(message) ? "error" : ""}`}>{message}</div> : null}
      <div ref={layoutRef} key={activeTab} className={`settings-layout settings-tab-body-anim settings-layout-${activeTab}`}>
        {activeTab === "strategy" ? (
          <StrategyRulesInspector
            strategy={strategyInfo}
            strategies={strategies}
            activeStrategyId={activeStrategyId}
            selectedStrategyId={currentInspectedId}
            onSelectStrategy={(id) => setInspectedStrategyId(id)}
            draft={draft}
            source={source}
            onSwitchTab={(tab) => { setActiveTab(tab); resetSettingsScroll(); }}
          />
        ) : activeTab === "overrides" ? (
          <RuntimeOverridesDeck
            strategyInfo={activeStrategyInfo}
            draft={draft}
            source={source}
            update={update}
            busy={busy}
            solPrice={solPrice}
            account={account}
            status={status}
            onSwitchTab={(tab) => { setActiveTab(tab); resetSettingsScroll(); }}
            onActivateLive={activateLiveMode}
            onDeactivateLive={deactivateLiveMode}
            onToggleBypass={toggleGateBypass}
          />
        ) : activeTab === "system" ? (
          <SystemNetworkDeck
            draft={draft}
            source={source}
            strategyInfo={activeStrategyInfo}
            status={status}
            payload={settings}
            onSwitchTab={(tab) => { setActiveTab(tab); resetSettingsScroll(); }}
            resetPaperTrade={resetPaperTrade}
            onActivateLive={activateLiveMode}
            onDeactivateLive={deactivateLiveMode}
            onToggleBypass={toggleGateBypass}
            busy={busy}
          />
        ) : activeTab === "notifications" ? (
          <NotificationsDeck
            draft={draft}
            source={source}
            notificationChannels={notificationChannels}
            strategyInfo={activeStrategyInfo}
          />
        ) : null}
      </div>
      <div className="settings-bottom-bar">
        <div className="settings-bottom-actions">
          {activeTab === "overrides" ? (
            <>
              <Button onClick={() => { setDraft(source); setDirtyKeys(new Set()); }} disabled={!dirty || busy}>
                <RotateCcw size={14} />
                Discard changes
              </Button>
              <Button tone="primary" onClick={() => void save()} disabled={!dirty || busy}>
                <Save size={14} />
                {busy ? "Saving..." : "Save changes"}
              </Button>
              <Button tone="danger" onClick={() => void resetPaperTrade()} disabled={busy}>
                <RotateCcw size={14} />
                Reset paper trade
              </Button>
            </>
          ) : activeTab === "system" ? (
            <Button tone="danger" onClick={() => void resetPaperTrade()} disabled={busy}>
              <RotateCcw size={14} />
              Reset paper trade
            </Button>
          ) : (
            <Button onClick={() => setActiveTab("overrides")}>
              <SlidersHorizontal size={14} />
              Open Runtime Overrides
            </Button>
          )}
        </div>
        {message ? (
          <span className={`settings-save-status ${isErrorMessage(message) ? "error" : ""}`}>
            {isErrorMessage(message) ? <AlertTriangle size={13} /> : <CheckCircle2 size={13} />}
            {message}
          </span>
        ) : activeTab === "strategy" ? (
          <span className="settings-policy-indicator">
            <Shield size={13} /> Active Strategy: {String(strategyInfo?.name || "Fast Strat")} · Ruleset Enforced
          </span>
        ) : activeTab === "overrides" ? (
          <span className="settings-policy-indicator">
            <SlidersHorizontal size={13} /> Live Override Buffer · {dirty ? "Unsaved Changes" : "Synchronized"}
          </span>
        ) : activeTab === "system" ? (
          <span className="settings-policy-indicator">
            <Settings size={13} /> System Architecture Telemetry · Protected Kernel
          </span>
        ) : (
          <span className="settings-policy-indicator">
            <Bell size={13} /> Dispatch Matrix · Telegram {notificationChannels?.telegram?.enabled ? "on" : "off"} / Discord {notificationChannels?.discord?.enabled ? "on" : "off"}
          </span>
        )}
        {activeTab === "overrides" ? (
          <Button tone="primary" onClick={() => void save()} disabled={!dirty || busy}>
            <Save size={14} />
            {busy ? "Saving…" : "Save changes"}
          </Button>
        ) : (
          <Button tone="primary" onClick={() => setActiveTab("overrides")}>
            <SlidersHorizontal size={14} />
            Tune in Overrides
          </Button>
        )}
      </div>
    </section>
  );
}

function RuntimeOverridesDeck({
  strategyInfo,
  draft,
  source,
  update,
  busy,
  solPrice,
  account,
  status,
  onSwitchTab,
  onActivateLive,
  onDeactivateLive,
  onToggleBypass,
}: {
  strategyInfo: Record<string, unknown> | null;
  draft: Draft;
  source: Draft;
  update: (key: string, value: unknown) => void;
  busy: boolean;
  solPrice: { priceUsd?: number; usdIdrRate?: number; priceIdr?: number } | null;
  account: { currentBalanceSol?: number } | null;
  status: Record<string, any> | null;
  onSwitchTab: (tab: SettingsTab) => void;
  onActivateLive: () => Promise<void>;
  onDeactivateLive: () => Promise<void>;
  onToggleBypass: (bypass: boolean) => Promise<void>;
}) {
  const { fiatCurrency, isIdr } = useFiatCurrency();
  const strategyName = String(strategyInfo?.name || strategyInfo?.id || "Fast Strat");
  const posSize = Number(draft.maxPositionSizeSol ?? source.maxPositionSizeSol ?? 0.05);
  const maxPos = Number(draft.maxOpenPositions ?? source.maxOpenPositions ?? 5);
  const liveBal = Number(account?.currentBalanceSol ?? status?.entryGate?.availableSol);
  const paperBal = Number.isFinite(liveBal) && liveBal > 0
    ? liveBal
    : Number(draft.defaultPaperBalanceSol ?? source.defaultPaperBalanceSol ?? 0);

  const dailyLossPct = Math.max(0, Math.min(100, Number(draft.maxDailyLossPct ?? source.maxDailyLossPct ?? 0)));
  const liveWalletSol = Number(status?.liveWalletBalanceSol);
  const currentMode = String(status?.mode || source.mode || "dry_run").toLowerCase();
  const isLiveOrConfirm = currentMode === "live" || currentMode === "confirm";
  const effectiveDailyCapBasis = isLiveOrConfirm && Number.isFinite(liveWalletSol) && liveWalletSol > 0.02
    ? liveWalletSol - 0.02
    : paperBal;
  const liveEffectiveBasis = Number.isFinite(liveWalletSol) && liveWalletSol > 0.02 ? liveWalletSol - 0.02 : 0;
  const dailyLossSol = dailyLossPct > 0 ? Number((effectiveDailyCapBasis * dailyLossPct / 100).toFixed(4)) : 0;
  const liveDailyLossSol = dailyLossPct > 0 && liveEffectiveBasis > 0 ? Number((liveEffectiveBasis * dailyLossPct / 100).toFixed(4)) : 0;
  const bypassEnabled = Boolean(status?.liveArm?.promotionOperatorBypass ?? source.livePromotionGateBypass);
  const liveArmed = Boolean(status?.liveArm?.armed || status?.connectivity?.live?.armed);

  const posSizeModified = draft.maxPositionSizeSol !== undefined && draft.maxPositionSizeSol !== source.maxPositionSizeSol;
  const maxPosModified = draft.maxOpenPositions !== undefined && draft.maxOpenPositions !== source.maxOpenPositions;
  const dailyLossModified = draft.maxDailyLossPct !== undefined && Number(draft.maxDailyLossPct) !== Number(source.maxDailyLossPct ?? 0);

  const stepPosSize = (delta: number) => {
    if (busy) return;
    const current = Number(posSize) || 0.05;
    const next = Math.max(0.005, Math.min(10, Number((current + delta).toFixed(4))));
    update("maxPositionSizeSol", next);
  };

  const stepMaxPos = (delta: number) => {
    if (busy) return;
    const current = Number(maxPos) || 0;
    const next = Math.max(0, Math.min(50, current + delta));
    update("maxOpenPositions", next);
  };

  const stepDailyLoss = (delta: number) => {
    if (busy) return;
    const current = Number(dailyLossPct) || 0;
    const next = Math.max(0, Math.min(100, Number((current + delta).toFixed(2))));
    update("maxDailyLossPct", next);
  };

  const dailyLossPresets = [
    { label: "0% (OFF)", sub: "Tanpa Rem", val: 0 },
    { label: "25%", sub: "Ketat", val: 25 },
    { label: "35%", sub: "Aman H-1", val: 35 },
    { label: "40%", sub: "Seimbang", val: 40 },
    { label: "50%", sub: "Longgar", val: 50 },
  ];

  const posPresets = [
    { label: "0.01 SOL", sub: "Micro Probe", val: 0.01 },
    { label: "0.025 SOL", sub: "Conservative", val: 0.025 },
    { label: "0.05 SOL", sub: "Standard", val: 0.05 },
    { label: "0.10 SOL", sub: "Aggressive", val: 0.1 },
    { label: "0.25 SOL", sub: "Whale Probe", val: 0.25 },
  ];

  const posSlotsPresets = [
    { label: "1 Slot", sub: "Solo Focus", val: 1 },
    { label: "3 Slots", sub: "Tight Basket", val: 3 },
    { label: "5 Slots", sub: "Standard Dual", val: 5 },
    { label: "10 Slots", sub: "Wide Mesh", val: 10 },
    { label: "0 (Uncapped)", sub: "Paper Max", val: 0 },
  ];

  const solUsdRate = Number(solPrice?.priceUsd) > 0 ? Number(solPrice?.priceUsd) : null;
  const posFiat = solUsdRate ? formatFiatFromUsd(posSize * solUsdRate, solPrice, fiatCurrency) : null;
  const effectiveSlots = maxPos === 0 ? 10 : maxPos;
  const maxCommitSol = Number((posSize * effectiveSlots).toFixed(4));
  const maxCommitFiat = solUsdRate ? formatFiatFromUsd(maxCommitSol * solUsdRate, solPrice, fiatCurrency) : null;
  const exposurePct = paperBal > 0 ? Math.min(100, Math.round((maxCommitSol / paperBal) * 100)) : 0;

  return (
    <div className="overrides-view">
      <div className="overrides-hero-card">
        <div className="strategy-hero-header">
          <div className="strategy-hero-identity">
            <div className="strategy-hero-avatar">
              <SlidersHorizontal size={22} />
            </div>
            <div className="strategy-hero-titles">
              <div className="strategy-hero-title-row">
                <h2>RUNTIME EXECUTION COCKPIT</h2>
                <span className="version-tag">ATOMIC OVERLAY</span>
              </div>
              <div className="strategy-hero-meta">
                <span>Kernel Priority: Operator Override</span>
                <span>•</span>
                <span>Active Target: {strategyName}</span>
              </div>
            </div>
          </div>
          <div className="strategy-hero-tags">
            <span className="tag-chip badge-green">
              <span className="tag-pulse-dot" />
              LIVE-TUNING ACTIVE
            </span>
            <span className={`tag-chip ${posSizeModified || maxPosModified ? "badge-amber" : "badge-green"}`}>
              {posSizeModified || maxPosModified ? "UNSAVED DRAFT BUFFER" : "SYNCHRONIZED"}
            </span>
          </div>
        </div>

        <div className="strategy-hero-desc">
          <p>
            Modulasi parameter ukuran posisi dan kapasitas simultan secara realtime. Nilai yang Anda ubah akan mem-bypass nilai default strategi dan langsung dieksekusi pada cycle sinyal berikutnya tanpa merestart kernel atau mengganggu trade terbuka.
          </p>
        </div>

        <div className="strategy-quick-ribbon">
          <div className="strategy-ribbon-item">
            <span>POSITION SIZING</span>
            <strong>{posSize} SOL {posFiat ? <small>(~{posFiat})</small> : null}</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>CONCURRENCY LIMIT</span>
            <strong>{maxPos === 0 ? "UNCAPPED (0)" : `${maxPos} TRADES`}</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>MAX EXPOSURE</span>
            <strong className="text-amber">{maxCommitSol} SOL {maxCommitFiat ? <small>(~{maxCommitFiat})</small> : null}</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>PORTFOLIO LOAD</span>
            <strong className={exposurePct > 75 ? "text-red" : exposurePct > 40 ? "text-amber" : "text-green"}>
              {exposurePct}% of Paper
            </strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>DAILY LOSS LIMIT</span>
            <strong className={dailyLossPct <= 0 ? "text-amber" : "text-green"}>
              {dailyLossPct <= 0 ? "OFF (0%)" : `${dailyLossPct}% (-${dailyLossSol} SOL)`}
            </strong>
          </div>
        </div>
      </div>

      <div className="overrides-tuning-grid">
        <div className={`overrides-tune-card ${posSizeModified ? "is-modified" : ""}`}>
          <div className="overrides-tune-head">
            <div>
              <div className="overrides-tune-badge">
                <DollarSign size={13} /> SIZING POLICY
              </div>
              <h3>TARGET POSITION SIZE</h3>
              <small>Jumlah modal SOL yang dialokasikan per transaksi entry baru.</small>
            </div>
            {posSizeModified ? (
              <span className="overrides-dirty-chip">MODIFIED</span>
            ) : (
              <span className="overrides-synced-chip">SYNCED</span>
            )}
          </div>

          <div className="overrides-stepper-row">
            <button
              type="button"
              className="overrides-stepper-btn"
              disabled={busy || posSize <= 0.01}
              onClick={() => stepPosSize(-0.01)}
              title="Decrease by 0.01 SOL"
            >
              <Minus size={14} /> 0.01
            </button>
            <button
              type="button"
              className="overrides-stepper-btn"
              disabled={busy || posSize <= 0.005}
              onClick={() => stepPosSize(-0.005)}
              title="Decrease by 0.005 SOL"
            >
              <Minus size={12} /> 0.005
            </button>

            <div className="overrides-display-input">
              <input
                type="text"
                inputMode="decimal"
                value={String(posSize)}
                disabled={busy}
                onChange={(e) => {
                  const val = numericInputValue(e.target.value);
                  if (/^-?(?:\d+(?:\.\d*)?|\.\d*)?$/.test(val)) {
                    update("maxPositionSizeSol", val);
                  }
                }}
              />
              <span className="overrides-unit">SOL</span>
            </div>

            <button
              type="button"
              className="overrides-stepper-btn"
              disabled={busy || posSize >= 10}
              onClick={() => stepPosSize(0.005)}
              title="Increase by 0.005 SOL"
            >
              <Plus size={12} /> 0.005
            </button>
            <button
              type="button"
              className="overrides-stepper-btn"
              disabled={busy || posSize >= 10}
              onClick={() => stepPosSize(0.01)}
              title="Increase by 0.01 SOL"
            >
              <Plus size={14} /> 0.01
            </button>
          </div>

          <div className="overrides-preset-pills">
            <span className="overrides-preset-label">QUICK PRESETS:</span>
            {posPresets.map((p) => (
              <button
                key={p.val}
                type="button"
                className={`overrides-preset-btn ${posSize === p.val ? "active" : ""}`}
                disabled={busy}
                onClick={() => update("maxPositionSizeSol", p.val)}
              >
                <b>{p.label}</b>
                <small>{p.sub}</small>
              </button>
            ))}
          </div>

          <div className="overrides-tune-footer">
            <div className="overrides-sub-metric">
              <span>{isIdr ? "Estimated IDR Value:" : "Estimated USD Value:"}</span>
              <strong>{posFiat ? (isIdr ? `~${posFiat}` : `~${posFiat} USD`) : (isIdr ? "IDR n/a" : "USD n/a")}</strong>
            </div>
            <div className="overrides-sub-metric">
              <span>Exposure Rating:</span>
              <span className={`tag-chip ${posSize <= 0.025 ? "badge-green" : posSize <= 0.08 ? "badge-green" : posSize <= 0.2 ? "badge-amber" : "badge-red"}`}>
                {posSize <= 0.025 ? "MICRO PROBE" : posSize <= 0.08 ? "OPTIMAL RUNNER" : posSize <= 0.2 ? "AGGRESSIVE" : "HIGH EXPOSURE"}
              </span>
            </div>
          </div>
        </div>

        <div className={`overrides-tune-card ${maxPosModified ? "is-modified" : ""}`}>
          <div className="overrides-tune-head">
            <div>
              <div className="overrides-tune-badge">
                <Layers size={13} /> CAPACITY POLICY
              </div>
              <h3>MAX CONCURRENT POSITIONS</h3>
              <small>Batas kapasitas maksimum transaksi terbuka yang berjalan simultan.</small>
            </div>
            {maxPosModified ? (
              <span className="overrides-dirty-chip">MODIFIED</span>
            ) : (
              <span className="overrides-synced-chip">SYNCED</span>
            )}
          </div>

          <div className="overrides-stepper-row">
            <button
              type="button"
              className="overrides-stepper-btn big"
              disabled={busy || maxPos <= 0}
              onClick={() => stepMaxPos(-1)}
              title="Decrease by 1"
            >
              <Minus size={16} /> 1 Slot
            </button>

            <div className="overrides-display-input">
              <input
                type="text"
                inputMode="numeric"
                value={maxPos === 0 ? "0" : String(maxPos)}
                disabled={busy}
                onChange={(e) => {
                  const val = numericInputValue(e.target.value);
                  if (/^\d*$/.test(val)) {
                    update("maxOpenPositions", val === "" ? 0 : parseInt(val, 10));
                  }
                }}
              />
              <span className="overrides-unit">{maxPos === 0 ? "UNCAPPED" : "SLOTS"}</span>
            </div>

            <button
              type="button"
              className="overrides-stepper-btn big"
              disabled={busy || maxPos >= 50}
              onClick={() => stepMaxPos(1)}
              title="Increase by 1"
            >
              <Plus size={16} /> 1 Slot
            </button>
          </div>

          <div className="overrides-preset-pills">
            <span className="overrides-preset-label">CAPACITY PRESETS:</span>
            {posSlotsPresets.map((p) => (
              <button
                key={p.val}
                type="button"
                className={`overrides-preset-btn ${maxPos === p.val ? "active" : ""}`}
                disabled={busy}
                onClick={() => update("maxOpenPositions", p.val)}
              >
                <b>{p.label}</b>
                <small>{p.sub}</small>
              </button>
            ))}
          </div>

          <div className="overrides-rack-section">
            <div className="overrides-rack-header">
              <span>CONCURRENCY SLOT RACK VISUALIZATION</span>
              <small>{maxPos === 0 ? "Unlimited Capacity Activated" : maxPos > 10 ? `${maxPos} Slots Armed (rack shows 10)` : `${maxPos} of 10 Slots Armed`}</small>
            </div>
            <div className="overrides-slots-rack">
              {Array.from({ length: 10 }, (_, i) => {
                const slotNum = i + 1;
                const isActive = maxPos === 0 || slotNum <= maxPos;
                return (
                  <div
                    key={slotNum}
                    className={`overrides-slot-cell ${isActive ? (maxPos === 0 ? "uncapped" : "active") : "inactive"}`}
                    title={maxPos === 0 ? `Slot #${slotNum} (Uncapped)` : isActive ? `Slot #${slotNum} Active` : `Slot #${slotNum} Locked`}
                  >
                    <span className="slot-num">#{slotNum}</span>
                    {isActive ? (
                      <CheckCircle2 size={12} className="slot-icon" />
                    ) : (
                      <Lock size={12} className="slot-icon locked" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className={`overrides-tune-card ${dailyLossModified ? "is-modified" : ""}`}>
          <div className="overrides-tune-head">
            <div>
              <div className="overrides-tune-badge">
                <ShieldAlert size={13} /> DAILY CIRCUIT BREAKER
              </div>
              <h3>BATAS RUGI HARIAN (DAILY LOSS)</h3>
              <small>Bot otomatis berhenti entry hari itu jika rugi harian menyentuh batas ini (Paper &amp; Live).</small>
            </div>
            {dailyLossModified ? (
              <span className="overrides-dirty-chip">MODIFIED</span>
            ) : (
              <span className="overrides-synced-chip">{dailyLossPct > 0 ? "ARMED" : "OFF"}</span>
            )}
          </div>

          <div className="overrides-stepper-row">
            <button type="button" className="overrides-stepper-btn big" disabled={busy || dailyLossPct <= 0} onClick={() => stepDailyLoss(-5)}>
              <Minus size={16} /> 5%
            </button>
            <div className="overrides-display-input">
              <input
                type="text"
                inputMode="decimal"
                value={String(draft.maxDailyLossPct ?? source.maxDailyLossPct ?? 0)}
                disabled={busy}
                onChange={(e) => {
                  const val = numericInputValue(e.target.value);
                  if (/^(?:\d+(?:\.\d*)?|\.\d*)?$/.test(val)) update("maxDailyLossPct", val);
                }}
              />
              <span className="overrides-unit">% / HARI</span>
            </div>
            <button type="button" className="overrides-stepper-btn big" disabled={busy || dailyLossPct >= 100} onClick={() => stepDailyLoss(5)}>
              <Plus size={16} /> 5%
            </button>
          </div>

          <div className="overrides-preset-pills">
            <span className="overrides-preset-label">PRESET REM HARIAN:</span>
            {dailyLossPresets.map((p) => (
              <button
                key={p.val}
                type="button"
                className={`overrides-preset-btn ${Math.abs(dailyLossPct - p.val) < 0.01 ? "active" : ""}`}
                disabled={busy}
                onClick={() => update("maxDailyLossPct", p.val)}
              >
                <b>{p.label}</b>
                <small>{p.sub}</small>
              </button>
            ))}
          </div>

          <div className="overrides-tune-footer">
            <div className="overrides-sub-metric">
              <span>Batas Stop Aktif:</span>
              <strong>
                {dailyLossPct <= 0
                  ? "Tidak dibatasi (0%)"
                  : `-${dailyLossSol} SOL${solUsdRate ? ` (~${formatFiatFromUsd(dailyLossSol * solUsdRate, solPrice, fiatCurrency)})` : ""}`}
              </strong>
            </div>
            <div className="overrides-sub-metric">
              <span>Estimasi di Wallet Live:</span>
              <span className={`tag-chip ${dailyLossPct <= 0 ? "badge-amber" : "badge-green"}`}>
                {dailyLossPct <= 0 ? "REM MATI" : liveEffectiveBasis > 0 ? `Stop di -${liveDailyLossSol} SOL` : "Siap Live"}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="overrides-exposure-card" style={{ marginBottom: "14px" }}>
        <div className="overrides-exposure-head">
          <div className="overrides-exposure-title">
            <Zap size={16} />
            <div>
              <strong>LIVE EXECUTION SWITCH &amp; PROMOTION GATE</strong>
              <small>
                Mode aktif: <strong>{currentMode.toUpperCase()}</strong>
                {Number.isFinite(liveWalletSol) ? ` · Wallet Live: ${liveWalletSol.toFixed(4)} SOL` : ""}
                {liveArmed ? " · ARMED" : " · Disarmed"}
              </small>
            </div>
          </div>
          <div className="overrides-exposure-stats" style={{ gap: "8px", flexWrap: "wrap" }}>
            <Button onClick={() => void onToggleBypass(!bypassEnabled)} disabled={busy} tone={bypassEnabled ? "primary" : "default"}>
              {bypassEnabled ? <Unlock size={14} /> : <Lock size={14} />}
              {bypassEnabled ? "Bypass 300 Trade: AKTIF" : "Bypass 300 Trade: MATI"}
            </Button>
            {isLiveOrConfirm ? (
              <Button tone="danger" onClick={() => void onDeactivateLive()} disabled={busy}>
                <Shield size={14} />
                Matikan LIVE (Ke Paper)
              </Button>
            ) : (
              <Button tone="primary" onClick={() => void onActivateLive()} disabled={busy}>
                <Zap size={14} />
                Arm &amp; Aktifkan Mode LIVE
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="overrides-exposure-card">
        <div className="overrides-exposure-head">
          <div className="overrides-exposure-title">
            <Gauge size={16} />
            <div>
              <strong>PORTFOLIO CAPITAL COMMITMENT GAUGE</strong>
              <small>Proyeksi komitmen modal maksimum bila semua slot terisi penuh secara simultan.</small>
            </div>
          </div>
          <div className="overrides-exposure-stats">
            <span>Committed: <strong>{maxCommitSol} SOL</strong>{maxCommitFiat ? ` (~${maxCommitFiat})` : ""}</span>
            <span>•</span>
            <span>Paper Balance: <strong>{paperBal.toFixed(3)} SOL</strong></span>
            <span>•</span>
            <span className={`tag-chip ${exposurePct > 75 ? "badge-red" : exposurePct > 40 ? "badge-amber" : "badge-green"}`}>
              {exposurePct}% DEPLOYED
            </span>
          </div>
        </div>

        <div className="overrides-exposure-bar-track">
          <div
            className={`overrides-exposure-bar-fill ${exposurePct > 75 ? "critical" : exposurePct > 40 ? "warning" : "nominal"}`}
            style={{ width: `${Math.min(100, Math.max(4, exposurePct))}%` }}
          />
        </div>

        <div className="overrides-exposure-footer">
          <span>Min Size: 0.005 SOL</span>
          <span>Recommended Allocation: 5% - 25% of Portfolio</span>
          <span>Max Safe Slots: 10 Positions</span>
        </div>
      </div>

      <div className="strategy-overrides-callout">
        <div className="strategy-overrides-callout-text">
          <Shield size={18} />
          <div>
            <strong>PROTECTED QUANTITATIVE POLICY BOUNDARY</strong>
            <p>
              Rule exit (Take Profit ladder, Trailing Stop, Profit Protect, Time Decay) dan Filter Keamanan (Honeypot, Mint Authority, Bundler Rate) dilindungi oleh arsitektur model kuantitatif aktif. Kunjungi tab Strategy &amp; Rules untuk melihat audit ruleset lengkap.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="strategy-overrides-callout-btn"
          onClick={() => onSwitchTab("strategy")}
        >
          <span>Inspect Active Strategy</span>
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}

function SystemNetworkDeck({
  draft,
  source,
  strategyInfo: _strategyInfo,
  status,
  payload,
  onSwitchTab: _onSwitchTab,
  resetPaperTrade,
  onActivateLive,
  onDeactivateLive,
  onToggleBypass,
  busy,
}: {
  draft: Draft;
  source: Draft;
  strategyInfo: Record<string, unknown> | null;
  status: Record<string, any> | null;
  payload: Record<string, any> | null;
  onSwitchTab: (tab: SettingsTab) => void;
  resetPaperTrade: () => Promise<void>;
  onActivateLive: () => Promise<void>;
  onDeactivateLive: () => Promise<void>;
  onToggleBypass: (bypass: boolean) => Promise<void>;
  busy: boolean;
}) {
  const paperBal = Number(draft.defaultPaperBalanceSol ?? source.defaultPaperBalanceSol ?? 0.338);
  const maxPaperTrades = Number(draft.maxPaperTrades ?? source.maxPaperTrades ?? 1000);
  const refreshSec = Number(draft.dashboardRefreshSec ?? source.dashboardRefreshSec ?? 10);
  const slippage = Number(draft.slippageTolerancePct ?? source.slippageTolerancePct ?? 5);
  const tz = String(draft.timezone || source.timezone || "Asia/Jakarta");
  const mode = String(draft.mode || source.mode || "DRY_RUN");
  const integrity = (status?.runtimeIntegrity || null) as { ok?: boolean; issues?: string[]; code?: { ok?: boolean; reason?: string | null; fileCount?: number; changedFiles?: string[] } } | null;
  const monitor = (status?.positionMonitor || null) as { health?: string; lastDurationMs?: number | null } | null;
  const connectivity = (status?.connectivity || null) as { ok?: boolean; issues?: string[]; gmgn?: { ready?: boolean }; live?: { armed?: boolean } } | null;
  const runnerRunning = Boolean(status?.runnerRunning);
  const rssMb = Number(status?.memoryRssMb) > 0 ? Number(status?.memoryRssMb) : null;
  const uptimeMin = Number(status?.uptimeSec) > 0 ? Math.round(Number(status?.uptimeSec) / 60) : null;
  const autoReconnect = payload?.autoReconnect !== false;
  const reconnectRetries = Number(payload?.reconnectMaxRetries ?? 0);
  const reconnectBackoff = Number(payload?.reconnectBackoffSec ?? 3);
  const isPaper = mode.toLowerCase() === "dry_run";

  return (
    <div className="system-view">
      <div className="system-hero-card">
        <div className="strategy-hero-header">
          <div className="strategy-hero-identity">
            <div className="strategy-hero-avatar">
              <Cpu size={22} />
            </div>
            <div className="strategy-hero-titles">
              <div className="strategy-hero-title-row">
                <h2>SYSTEM RUNTIME &amp; NETWORK MESH</h2>
                <span className="version-tag">{status?.nodeVersion ? `NODE ${String(status.nodeVersion).toUpperCase()}` : "RUNTIME"}</span>
              </div>
              <div className="strategy-hero-meta">
                <span>Daemon Mode: PM2 Supervised Cluster</span>
                <span>•</span>
                <span>Operating Zone: {tz}</span>
              </div>
            </div>
          </div>
          <div className="strategy-hero-tags">
            <span className={`tag-chip ${connectivity?.ok ? "badge-green" : "badge-red"}`}>
              <span className="tag-pulse-dot" />
              {connectivity?.ok ? "CONNECTIVITY OK" : "CONNECTIVITY ISSUES"}
            </span>
            <span className="tag-chip">
              MODE: {mode}
            </span>
            <span className="tag-chip">
              SQLITE WAL ACTIVE
            </span>
          </div>
        </div>

        <div className="strategy-hero-desc">
          <p>
            Telemetri infrastruktur low-level Solana RPC multiplexer, routing swap aggregator (Jupiter v6 + Raydium Direct Pool), daemon supervisor, dan tata kelola akun simulasi paper treasury.
          </p>
        </div>

        <div className="strategy-quick-ribbon">
          <div className="strategy-ribbon-item">
            <span>POSITION MONITOR</span>
            <strong className={monitor?.health === "HEALTHY" ? "text-green" : "text-amber"}>
              {monitor?.lastDurationMs != null ? `${monitor.lastDurationMs}ms tick` : "—"} <small>{monitor?.health || "UNKNOWN"}</small>
            </strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>SLIPPAGE TOLERANCE</span>
            <strong>{slippage}% <small>MEV GUARDED</small></strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>DAEMON AUTO-RECONNECT</span>
            <strong className={autoReconnect ? "text-green" : "text-amber"}>
              {autoReconnect ? "ACTIVE" : "OFF"} <small>({reconnectBackoff}s backoff)</small>
            </strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>PAPER TREASURY</span>
            <strong>{paperBal.toFixed(3)} SOL</strong>
          </div>
        </div>
      </div>

      <div className="system-grid">
        <Panel className="system-panel" title="SOLANA RPC MULTIPLEXER &amp; CLUSTER" icon={<Wifi size={16} />}>
          <div className="system-panel-content">
            <div className="system-metric-rows">
              <div className="system-metric-row">
                <span>Primary Cluster Endpoint</span>
                <strong>Solana Mainnet-Beta (RPC via .env)</strong>
              </div>
              <div className="system-metric-row">
                <span>Commitment Verification</span>
                <strong className="text-green">confirmed</strong>
              </div>
              <div className="system-metric-row">
                <span>Auto-Reconnect Daemon</span>
                <span className={`status-pill ${autoReconnect ? "active" : "quarantined"}`}>
                  {autoReconnect ? `${reconnectRetries === 0 ? "UNLIMITED" : reconnectRetries} RETRIES (${reconnectBackoff}s)` : "DISABLED"}
                </span>
              </div>
              <div className="system-metric-row">
                <span>Connectivity Issues</span>
                <strong className={connectivity?.issues?.length ? "text-amber" : "text-green"}>
                  {connectivity?.issues?.length ? connectivity.issues.join(", ") : "None reported"}
                </strong>
              </div>
            </div>

            <div className="system-ping-meter">
              <div className="system-ping-title">
                <span>CONNECTIVITY SNAPSHOT (LIVE)</span>
                <small>Status koneksi runtime dari status API — bukan benchmark sintetis.</small>
              </div>
              <div className="system-metric-rows">
                <div className="system-metric-row">
                  <span>Overall Connectivity</span>
                  <span className={`status-pill ${connectivity?.ok ? "active" : "quarantined"}`}>{connectivity?.ok ? "OK" : "ISSUES"}</span>
                </div>
                <div className="system-metric-row">
                  <span>GMGN Security Provider</span>
                  <strong>{connectivity?.gmgn?.ready ? "Ready" : "Not ready"}</strong>
                </div>
                <div className="system-metric-row">
                  <span>Live Execution Arm</span>
                  <strong>{connectivity?.live?.armed ? "ARMED" : "Disarmed (paper)"}</strong>
                </div>
                <div className="system-metric-row">
                  <span>Bypass Syarat 300 Trade</span>
                  <Button onClick={() => void onToggleBypass(!Boolean(status?.liveArm?.promotionOperatorBypass ?? source.livePromotionGateBypass))} disabled={busy}>
                    {(status?.liveArm?.promotionOperatorBypass ?? source.livePromotionGateBypass) ? "AKTIF (Klik Matikan)" : "MATI (Klik Aktifkan)"}
                  </Button>
                </div>
                <div className="system-metric-row">
                  <span>Kontrol Mode Live</span>
                  {!isPaper ? (
                    <Button tone="danger" onClick={() => void onDeactivateLive()} disabled={busy}>Matikan LIVE (Paper)</Button>
                  ) : (
                    <Button tone="primary" onClick={() => void onActivateLive()} disabled={busy}>Arm &amp; Aktifkan LIVE</Button>
                  )}
                </div>
                <div className="system-metric-row">
                  <span>Runner Uptime</span>
                  <strong>{uptimeMin != null ? `${uptimeMin} minutes` : "—"}</strong>
                </div>
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="system-panel" title="EXECUTION &amp; ROUTING PARAMETERS" icon={<Zap size={16} />}>
          <div className="system-panel-content">
            <div className="system-metric-rows">
              <div className="system-metric-row">
                <span>Slippage Tolerance Ceiling</span>
                <strong className="text-amber">{slippage}% Max Deviation</strong>
              </div>
              <div className="system-metric-row">
                <span>Priority Fee Mode</span>
                <strong>{String(source.priorityFee ?? "—")}</strong>
              </div>
              <div className="system-metric-row">
                <span>MEV Protection (Jito)</span>
                <span className={`status-pill ${source.mevProtection ? "active" : "quarantined"}`}>{source.mevProtection ? "ENABLED" : "OFF"}</span>
              </div>
              <div className="system-metric-row">
                <span>Swap Routing Protocol</span>
                <strong>Jupiter v6</strong>
              </div>
              <div className="system-metric-row">
                <span>Entry Gate</span>
                <strong className={status?.entryGate?.allowed ? "text-green" : "text-amber"}>
                  {status?.entryGate?.allowed ? "OPEN" : String(status?.entryGate?.reason || "CLOSED")}
                </strong>
              </div>
              <div className="system-metric-row">
                <span>Execution Mode</span>
                <span className={`tag-chip ${isPaper ? "badge-green" : "badge-red"}`}>{isPaper ? "Paper — Zero Capital At Risk" : "LIVE CAPITAL AT RISK"}</span>
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="system-panel" title="PAPER TREASURY &amp; SAMPLE GOVERNANCE" icon={<Database size={16} />}>
          <div className="system-panel-content">
            <div className="system-metric-rows">
              <div className="system-metric-row">
                <span>Default Paper Balance</span>
                <strong>{paperBal.toFixed(4)} SOL</strong>
              </div>
              <div className="system-metric-row">
                <span>Statistical Sample Target</span>
                <strong className="text-green">{maxPaperTrades} Closed Trades</strong>
              </div>
              <div className="system-metric-row">
                <span>Dashboard Poll Cycle</span>
                <strong>{refreshSec} Seconds (polling)</strong>
              </div>
              <div className="system-metric-row">
                <span>Ledger Database Engine</span>
                <strong>charon.sqlite (WAL Mode)</strong>
              </div>
            </div>

            <div className="system-danger-card">
              <div className="danger-card-info">
                <AlertTriangle size={15} />
                <div>
                  <strong>PAPER DATA RESET GOVERNANCE</strong>
                  <small>Menghapus seluruh posisi, ledger riwayat, dan equity curve tanpa merubah setting strategi.</small>
                </div>
              </div>
              <Button tone="danger" disabled={busy} onClick={() => void resetPaperTrade()}>
                <RotateCcw size={13} />
                Reset Paper Data
              </Button>
            </div>
          </div>
        </Panel>

        <Panel className="system-panel" title="KERNEL HEALTH &amp; DAEMON TELEMETRY" icon={<Activity size={16} />}>
          <div className="system-panel-content">
            <div className="system-metric-rows">
              <div className="system-metric-row">
                <span>Daemon Process</span>
                <strong className={runnerRunning ? "text-green" : "text-red"}>
                  {runnerRunning ? `charon (online · PID ${String(status?.pid ?? "—")})` : "OFFLINE"}
                </strong>
              </div>
              <div className="system-metric-row">
                <span>Position Monitor Tick</span>
                <strong className={monitor?.health === "HEALTHY" ? "text-green" : "text-amber"}>
                  {monitor?.lastDurationMs != null ? `${monitor.lastDurationMs}ms (${monitor?.health || "UNKNOWN"})` : "—"}
                </strong>
              </div>
              <div className="system-metric-row">
                <span>Memory Allocation RSS</span>
                <strong>{rssMb != null ? `${rssMb} MB (live)` : "—"}</strong>
              </div>
              <div className="system-metric-row">
                <span>Code Integrity Signature</span>
                <strong className={integrity?.ok ? "text-green" : "text-red"}>
                  {integrity?.ok ? "SHA-256 Verified" : `RESTART REQUIRED${integrity?.code?.reason ? ` (${integrity.code.reason})` : ""}`}
                </strong>
              </div>
              <div className="system-metric-row">
                <span>Integrity File Watcher</span>
                <span className={`status-pill ${integrity?.ok ? "active" : "quarantined"}`}>
                  {integrity?.code?.fileCount != null ? `${integrity.code.fileCount} Files Monitored` : "—"}
                </span>
              </div>
              <div className="system-metric-row">
                <span>Runner Uptime</span>
                <strong>{uptimeMin != null ? `${uptimeMin} minutes` : "—"}</strong>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <div className="strategy-overrides-callout">
        <div className="strategy-overrides-callout-text">
          <Shield size={18} />
          <div>
            <strong>KERNEL INTEGRITY &amp; MUTATION PROTECTION</strong>
            <p>
              Parameter infrastruktur sistem diatur saat inisialisasi boot daemon. Hal ini mencegah modifikasi tak disengaja pada RPC cluster dan pipeline mempool.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function NotificationsDeck({
  draft,
  source,
  notificationChannels,
  strategyInfo,
}: {
  draft: Draft;
  source: Draft;
  notificationChannels?: { telegram?: { enabled?: boolean; chatIdMasked?: string | null }; discord?: { enabled?: boolean } };
  strategyInfo?: Record<string, unknown> | null;
}) {
  const [activePreview, setActivePreview] = useState<"trade" | "risk" | "signal" | "system">("trade");

  const channel = String(draft.notificationChannel || source.notificationChannel || "Both");
  const notifyTrades = source.notifyTradeExecutions !== false;
  const notifyRisks = source.notifyRiskAlerts !== false;
  const notifySignals = source.notifySignalAlerts !== false;
  const telegramOn = Boolean(notificationChannels?.telegram?.enabled);
  const discordOn = Boolean(notificationChannels?.discord?.enabled);
  const armedCount = (telegramOn ? 1 : 0) + (discordOn ? 1 : 0);
  const stratConfig = recordValue(strategyInfo?.config);
  const qualityPolicy = recordValue(stratConfig.entry_quality_policy);
  const top1Cap = Number(qualityPolicy.max_top1_holder_percent ?? 10);
  const minLiqUsd = Number(stratConfig.min_liquidity_usd ?? 0);

  return (
    <div className="notifications-view">
      <div className="notifications-hero-card">
        <div className="strategy-hero-header">
          <div className="strategy-hero-identity">
            <div className="strategy-hero-avatar">
              <Bell size={22} />
            </div>
            <div className="strategy-hero-titles">
              <div className="strategy-hero-title-row">
                <h2>OMNI-CHANNEL DISPATCH MATRIX</h2>
                <span className="version-tag">LIVE STATE</span>
              </div>
              <div className="strategy-hero-meta">
                <span>Gateway Router: {channel}</span>
                <span>•</span>
                <span>Channels armed: {armedCount}/2 (live state)</span>
              </div>
            </div>
          </div>
          <div className="strategy-hero-tags">
            <span className={`tag-chip ${armedCount > 0 ? "badge-green" : "badge-amber"}`}>
              <span className="tag-pulse-dot" />
              {armedCount > 0 ? "DISPATCH ACTIVE" : "NO CHANNEL ARMED"}
            </span>
            <span className="tag-chip">
              GATEWAY: {channel.toUpperCase()}
            </span>
            <span className="tag-chip">
              TELEGRAM {telegramOn ? "ON" : "OFF"} · DISCORD {discordOn ? "ON" : "OFF"}
            </span>
          </div>
        </div>

        <div className="strategy-hero-desc">
          <p>
            Router notifikasi realtime dengan multi-tier dispatch priority ke Telegram Bot dan Discord Webhook. Dilengkapi rate limiting otomatis untuk menghindari spam flood saat volume sinyal tinggi.
          </p>
        </div>

        <div className="strategy-quick-ribbon">
          <div className="strategy-ribbon-item">
            <span>ACTIVE GATEWAY</span>
            <strong>{channel}</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>TRADE EXECUTION PUSH</span>
            <strong className={notifyTrades ? "text-green" : "text-red"}>
              {notifyTrades ? "ENABLED" : "DISABLED"}
            </strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>RISK BREAKER ALERTS</span>
            <strong className={notifyRisks ? "text-green" : "text-red"}>
              {notifyRisks ? "ENABLED (INSTANT)" : "MUTED"}
            </strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>CHANNELS ARMED</span>
            <strong className={armedCount > 0 ? "text-green" : "text-amber"}>{armedCount} / 2</strong>
          </div>
        </div>
      </div>

      <div className="notifications-triggers-grid">
        <div className="notification-trigger-card">
          <div className="trigger-card-head">
            <div className="trigger-card-title">
              <Target size={16} className="text-green" />
              <div>
                <strong>TRADE EXECUTIONS</strong>
                <small>Entry buys, TP ladders, Trailing hits, Stop losses</small>
              </div>
            </div>
            <span className="tag-chip badge-green">CRITICAL PUSH</span>
          </div>
          <div className="trigger-card-body">
            <div className="trigger-meta-row">
              <span>Delivery Protocol</span>
              <strong>Realtime dispatch via armed channels</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Audited Events</span>
              <strong>ENTRY, PARTIAL_TP, TRAILING_STOP, SL, TIME_DECAY</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Payload Data</span>
              <strong>Token, Size, Entry/Exit Price, Realized PnL, Tx Hash</strong>
            </div>
          </div>
          <div className="trigger-card-foot">
            <span className="status-pill active">STATUS: ACTIVE</span>
            <small>Direct link to Solscan included</small>
          </div>
        </div>

        <div className="notification-trigger-card">
          <div className="trigger-card-head">
            <div className="trigger-card-title">
              <ShieldAlert size={16} className="text-red" />
              <div>
                <strong>RISK &amp; SAFETY BREAKER ALERTS</strong>
                <small>Anti-rug blocks, honeypots, bundler flags, dump detection</small>
              </div>
            </div>
            <span className="tag-chip badge-red">HIGH PRIORITY</span>
          </div>
          <div className="trigger-card-body">
            <div className="trigger-meta-row">
              <span>Delivery Protocol</span>
              <strong>Priority dispatch via armed channels</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Trigger Conditions</span>
              <strong>Unrenounced Mint, Top-1 &gt; {top1Cap}%, serial-deployer &amp; fresh-wallet gates</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Payload Data</span>
              <strong>Token Mint, Risk Score, Rejection Reason, Creator</strong>
            </div>
          </div>
          <div className="trigger-card-foot">
            <span className="status-pill active">STATUS: ACTIVE</span>
            <small>Circuit breaker alert sound</small>
          </div>
        </div>

        <div className="notification-trigger-card">
          <div className="trigger-card-head">
            <div className="trigger-card-title">
              <Radar size={16} />
              <div>
                <strong>RUNNER SIGNAL DISCOVERY</strong>
                <small>High score runner candidates discovered in stream</small>
              </div>
            </div>
            <span className="tag-chip">STREAM DIGEST</span>
          </div>
          <div className="trigger-card-body">
            <div className="trigger-meta-row">
              <span>Delivery Protocol</span>
              <strong>Digest dispatch (anti-spam)</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Minimum Threshold</span>
              <strong>{minLiqUsd > 0 ? `Liq ≥ $${minLiqUsd.toLocaleString()} (config)` : "Quality-gated candidates"} — see Strategy &amp; Rules</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Payload Data</span>
              <strong>Ticker, Score, Initial Liquidity, Volume Velocity</strong>
            </div>
          </div>
          <div className="trigger-card-foot">
            <span className={`status-pill ${notifySignals ? "active" : "quarantined"}`}>
              {notifySignals ? "STATUS: ACTIVE" : "STATUS: MUTED"}
            </span>
            <small>Filtered to high-confidence signals only</small>
          </div>
        </div>

        <div className="notification-trigger-card">
          <div className="trigger-card-head">
            <div className="trigger-card-title">
              <Activity size={16} />
              <div>
                <strong>SYSTEM NODE TELEMETRY</strong>
                <small>RPC reconnect, WebSocket drop, disk quota, lock timeouts</small>
              </div>
            </div>
            <span className="tag-chip">OPERATIONAL</span>
          </div>
          <div className="trigger-card-body">
            <div className="trigger-meta-row">
              <span>Delivery Protocol</span>
              <strong>Event-driven dispatch</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Audit Scope</span>
              <strong>RPC Reconnect, Event Loop Starvation, DB WAL Check</strong>
            </div>
            <div className="trigger-meta-row">
              <span>Payload Data</span>
              <strong>Cluster Node ID, Retry Attempt, Error Stack Snippet</strong>
            </div>
          </div>
          <div className="trigger-card-foot">
            <span className="status-pill active">STATUS: ACTIVE</span>
            <small>Operator incident channel</small>
          </div>
        </div>
      </div>

      <div className="notification-channels-grid">
        <div className="notification-channel-card">
          <div className="channel-card-head">
            <div className="channel-identity">
              <Send size={18} />
              <div>
                <strong>TELEGRAM BOT DISPATCHER</strong>
                <small>Bot API dispatcher</small>
              </div>
            </div>
            <span className={`status-pill ${telegramOn ? "active" : "quarantined"}`}>{telegramOn ? "ACTIVE" : "DISABLED"}</span>
          </div>
          <div className="channel-card-details">
            <div className="channel-detail-row">
              <span>Target Chat / Channel</span>
              <strong>{notificationChannels?.telegram?.chatIdMasked ? `Chat ID: ${notificationChannels.telegram.chatIdMasked}` : "Not configured (.env)"}</strong>
            </div>
            <div className="channel-detail-row">
              <span>Message Format</span>
              <strong>MarkdownV2 with PnL badges &amp; Solscan deep-links</strong>
            </div>
            <div className="channel-detail-row">
              <span>Enable Via</span>
              <strong>TELEGRAM_ENABLED=true + bot token + chat ID</strong>
            </div>
          </div>
        </div>

        <div className="notification-channel-card">
          <div className="channel-card-head">
            <div className="channel-identity">
              <MessageSquare size={18} />
              <div>
                <strong>DISCORD BOT GATEWAY</strong>
                <small>Multi-channel bot dispatch</small>
              </div>
            </div>
            <span className={`status-pill ${discordOn ? "active" : "quarantined"}`}>{discordOn ? "READY" : "DISABLED"}</span>
          </div>
          <div className="channel-card-details">
            <div className="channel-detail-row">
              <span>Gateway</span>
              <strong>{discordOn ? "Bot token armed (channels via .env)" : "Not configured (.env)"}</strong>
            </div>
            <div className="channel-detail-row">
              <span>Message Format</span>
              <strong>Rich Color Embeds + DexScreener quick buttons</strong>
            </div>
            <div className="channel-detail-row">
              <span>Enable Via</span>
              <strong>DISCORD_BOT_TOKEN + DISCORD_CHANNEL_ID</strong>
            </div>
          </div>
        </div>
      </div>

      <div className="notifications-preview-deck">
        <div className="preview-deck-head">
          <div className="preview-deck-title">
            <Smartphone size={16} />
            <div>
              <strong>LIVE DISPATCH PREVIEW SIMULATOR</strong>
              <small>Simulasi visual payload notifikasi realtime yang dikirim ke channel operator.</small>
            </div>
          </div>
          <div className="simulated-tabs">
            <button
              type="button"
              className={`simulated-tab-btn ${activePreview === "trade" ? "active" : ""}`}
              onClick={() => setActivePreview("trade")}
            >
              <Target size={12} /> Trade Fill
            </button>
            <button
              type="button"
              className={`simulated-tab-btn ${activePreview === "risk" ? "active" : ""}`}
              onClick={() => setActivePreview("risk")}
            >
              <ShieldAlert size={12} /> Risk Circuit
            </button>
            <button
              type="button"
              className={`simulated-tab-btn ${activePreview === "signal" ? "active" : ""}`}
              onClick={() => setActivePreview("signal")}
            >
              <Radar size={12} /> Signal Runner
            </button>
            <button
              type="button"
              className={`simulated-tab-btn ${activePreview === "system" ? "active" : ""}`}
              onClick={() => setActivePreview("system")}
            >
              <Activity size={12} /> Node Alert
            </button>
          </div>
        </div>

        <div className="simulated-telegram-bubble">
          {activePreview === "trade" && (
            <div className="simulated-bubble-content">
              <div className="bubble-badge green">⚡ CHARON TRADE EXECUTION · FAST STRAT ENTRY</div>
              <div className="bubble-body-text">
                <div className="bubble-row"><b>Asset:</b> <span className="text-cyan">$KOBE (Kobe Bryant Token)</span></div>
                <div className="bubble-row"><b>Size:</b> <span className="text-green">0.030 SOL</span></div>
                <div className="bubble-row"><b>Price:</b> <span>$0.0004128 · Liq: $14,200</span></div>
                <div className="bubble-row"><b>Score:</b> <span className="text-purple">92.4 (GMGN Verified · Mint Renounced)</span></div>
                <div className="bubble-row"><b>Exits:</b> <span>Partial 20% @ trailing trigger · runner trailing 45%/22% · SL: -20%</span></div>
                <div className="bubble-row"><b>Signature:</b> <code className="bubble-code">4vKzX7q...w9Qwe (Confirmed)</code></div>
              </div>
              <div className="bubble-footer-row">
                <span>[View on Solscan]</span>
                <span>[DexScreener Chart]</span>
                <span className="bubble-time">19:56:04 WIB • Charon Core</span>
              </div>
            </div>
          )}

          {activePreview === "risk" && (
            <div className="simulated-bubble-content">
              <div className="bubble-badge red">🛑 CHARON RISK CIRCUIT BREAKER · RUG BLOCKED</div>
              <div className="bubble-body-text">
                <div className="bubble-row"><b>Target:</b> <span className="text-amber">$PUMP_SCAM (Token)</span></div>
                <div className="bubble-row"><b>Severity:</b> <span className="text-red">CRITICAL RISK · ENTRY ABORTED</span></div>
                <div className="bubble-row"><b>Violation:</b> <span>Mint Authority NOT Renounced + Top-1 Holder holds 38.2%</span></div>
                <div className="bubble-row"><b>Policy:</b> <span>Zero-Tolerance Rug Quarantine Gate</span></div>
                <div className="bubble-row"><b>Capital Impact:</b> <span className="text-green">0.00 SOL Preserved (Protected)</span></div>
              </div>
              <div className="bubble-footer-row">
                <span>[Audit Blacklist Entry]</span>
                <span className="bubble-time">19:56:04 WIB • Anti-Rug Guard</span>
              </div>
            </div>
          )}

          {activePreview === "signal" && (
            <div className="simulated-bubble-content">
              <div className="bubble-badge blue">📡 HIGH-CONFIDENCE RUNNER DISCOVERY</div>
              <div className="bubble-body-text">
                <div className="bubble-row"><b>Discovery:</b> <span className="text-cyan">$SOLRUN (Runner Alpha)</span></div>
                <div className="bubble-row"><b>Confidence:</b> <span className="text-green">Quality gates passed (rule entry)</span></div>
                <div className="bubble-row"><b>Metrics:</b> <span>Liq: $28,400 · Holders: 48 · Age: 12m</span></div>
                <div className="bubble-row"><b>Volume Velocity:</b> <span className="text-purple">+$14,200/5m (Surge Detected)</span></div>
                <div className="bubble-row"><b>Status:</b> <span>Pre-Flight Route Checks In Progress</span></div>
              </div>
              <div className="bubble-footer-row">
                <span>[Open Discovery Terminal]</span>
                <span className="bubble-time">19:56:04 WIB • Signal Engine</span>
              </div>
            </div>
          )}

          {activePreview === "system" && (
            <div className="simulated-bubble-content">
              <div className="bubble-badge purple">⚙️ SYSTEM NODE TELEMETRY · RECONNECT EVENT</div>
              <div className="bubble-body-text">
                <div className="bubble-row"><b>Cluster:</b> <span className="text-cyan">Solana Mainnet-Beta Helius RPC</span></div>
                <div className="bubble-row"><b>Event:</b> <span className="text-green">WebSocket Stream Re-synchronized (Tick 0)</span></div>
                <div className="bubble-row"><b>Backoff Time:</b> <span>120ms (Within SLA Threshold)</span></div>
                <div className="bubble-row"><b>Ledger Health:</b> <span>SQLite WAL Checkpoint Nominal</span></div>
                <div className="bubble-row"><b>Active Positions:</b> <span>Monitored without disruption</span></div>
              </div>
              <div className="bubble-footer-row">
                <span>[Node Telemetry]</span>
                <span className="bubble-time">19:56:04 WIB • Kernel Supervisor</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StrategyRulesInspector({
  strategy,
  strategies,
  activeStrategyId,
  selectedStrategyId,
  onSelectStrategy,
  draft,
  source,
  onSwitchTab,
}: {
  strategy?: Record<string, any> | null;
  strategies: Record<string, any>[];
  activeStrategyId: string;
  selectedStrategyId: string;
  onSelectStrategy?: (id: string) => void;
  draft: Draft;
  source: Draft;
  onSwitchTab: (tab: SettingsTab) => void;
}) {
  const [section, setSection] = useState<"all" | "pipeline" | "entry" | "safety" | "exit" | "routes">("all");
  const defaults = recordValue(strategy?.dashboardDefaults);
  const metaCfg = recordValue(strategy?.config);
  // Live runtime config (flat engine shape); strategy meta carries it, settings payload is the fallback.
  const config = Object.keys(metaCfg).length ? metaCfg : recordValue(source?.config);

  const name = String(strategy?.name || config.strategy_label || "Fast Strat");
  const version = String(strategy?.version || config.strategy_version || "2.3.1");
  const family = String(strategy?.strategyFamily || config.strategy_family || "rule_entry_enforced");
  const description = String(
    strategy?.description ||
    "Rule-based entry dengan hard quality gates, partial TP trailing-triggered + runner, dan trailing bertingkat. Keputusan entry murni rule-based (tanpa LLM)."
  );
  const notes = Array.isArray(strategy?.notes) ? strategy!.notes : [];
  const entryMode = String(strategy?.entryMode || config.entry_mode || "immediate");

  const num = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const show = (v: unknown, suffix = "") => (v === undefined || v === null || v === "" ? "—" : `${v}${suffix}`);
  const fracPct = (v: unknown) => (v === undefined || v === null ? "—" : `${Math.round(Number(v) * 100)}%`);

  const posSize = num(draft.positionSizeSol ?? source.positionSizeSol ?? defaults.maxPositionSizeSol ?? config.position_size_sol, 0.03);
  const maxConcurrent = num(draft.maxConcurrent ?? source.maxConcurrent ?? defaults.maxOpenPositions ?? config.max_open_positions, 5);
  const slPercent = Math.abs(num(draft.slPercent ?? source.slPercent ?? defaults.stopLossPct ?? config.sl_percent, -20));
  const trailPercent = num(draft.trailingPercent ?? source.trailingPercent ?? defaults.trailingPercent ?? config.trailing_percent, 16);
  const trailArm = num(config.trailing_activation_percent, 28);
  const trailFloor = num(config.trailing_floor_percent, 10);
  const trailEnabled = config.trailing_enabled !== false;
  const tpPercent = num(draft.tpPercent ?? source.tpPercent ?? defaults.takeProfitPct ?? config.tp_percent, 0);
  const maxHoldSec = Math.round(num(config.max_hold_ms, 900000) / 1000);

  const partialEnabled = config.partial_take_profit_enabled === true;
  const partialOnTrailing = config.partial_take_profit_trigger_on_trailing === true;
  const partialTarget = num(config.partial_take_profit_percent, 0);
  const closeFracPct = Math.round(num(config.partial_take_profit_fraction, 0.2) * 100);
  const runnerPct = Math.max(0, 100 - closeFracPct);
  const runnerFloor = num(config.partial_take_profit_floor_percent, -5);
  const runnerTrailAct = config.partial_take_profit_runner_trailing_activation_percent;
  const runnerTrailDist = config.partial_take_profit_runner_trailing_percent;
  const runnerTightFrom = config.partial_take_profit_runner_tight_from_percent;
  const runnerTightDist = config.partial_take_profit_runner_tightened_percent;

  const profitProtectEnabled = config.profit_protect_enabled === true;
  const ppPercent = config.profit_protect_percent;
  const ppActivation = config.profit_protect_activation_percent;
  const timeDecayEnabled = config.time_decay_enabled === true;

  const ruleEntry = recordValue(config.rule_entry);
  const ruleLlm = recordValue(ruleEntry.llm);
  const collector = recordValue(ruleEntry.collector);
  const quality = recordValue(config.entry_quality_policy);
  const qualityRatio = recordValue(quality.buy_volume_ratio);
  const sellability = recordValue(config.entry_sellability);
  const holderPolicy = recordValue(config.holder_policy);
  const entryChase = recordValue(config.entry_chase);
  const entryConfirmation = recordValue(config.entry_confirmation);
  const entryStabilization = recordValue(config.entry_stabilization);
  const gmgnSkills = recordValue(config.gmgn_skills);
  const gmgnShadow = recordValue(config.gmgn_shadow);
  const sourcePolicy = recordValue(config.source_policy);
  const routes = recordValue(sourcePolicy.routes);
  const routeEntries: Array<{ name: string; state?: unknown; reason?: unknown }> = Object.entries(routes).map(([routeName, routeVal]) => {
    const rv = routeVal && typeof routeVal === "object" ? (routeVal as Record<string, unknown>) : {};
    return { name: routeName, state: rv.state, reason: rv.reason };
  });
  const activeRoutes = routeEntries.filter((r) => String(r.state || "").toUpperCase() === "ACTIVE").map((r) => r.name);
  const disabledRoutes = routeEntries.filter((r) => String(r.state || "").toUpperCase() !== "ACTIVE");
  const observationLedger = recordValue(config.observation_ledger);
  const ledgerSubjects = Array.isArray(observationLedger.subjects) ? observationLedger.subjects : [];
  const ledgerHorizons = Array.isArray(observationLedger.horizons_minutes) ? observationLedger.horizons_minutes : [];
  const requiredData = recordValue(config.required_entry_data);
  const riskByRoute = recordValue(config.required_entry_risk_by_route);
  const riskRequired = Object.values(riskByRoute).some((rv) => {
    const r = recordValue(rv);
    return r.rug_ratio === true || r.bundler_rate === true || r.wash_trading === true;
  });
  const routeAllowlist = Array.isArray(ruleEntry.route_allowlist) ? ruleEntry.route_allowlist : [];
  const gmgnOn = gmgnSkills.enabled === true || gmgnShadow.enabled === true;
  const serialMode = String(config.serial_deployer_mode || "off").toLowerCase();

  const isInspectingStandby = selectedStrategyId !== activeStrategyId;
  const partialLabel = partialEnabled
    ? (partialOnTrailing || partialTarget <= 0 ? `Sell ${closeFracPct}% @ trailing` : `+${partialTarget}% · sell ${closeFracPct}%`)
    : "Disabled";

  return (
    <div className="settings-layout-strategy strategy-rules-view animate-fade">
      {/* 1. STRATEGY SELECTOR & MULTI-STRATEGY BAR */}
      {strategies.length > 0 && (
        <div className="strategy-selector-bar">
          <div className="strategy-selector-label">
            <Layers size={15} />
            <span>Strategies in Workspace ({strategies.length}):</span>
          </div>
          <div className="strategy-selector-pills">
            {strategies.map((strat) => {
              const sId = String(strat.id || "fast_strat");
              const sName = String(strat.name || sId);
              const sVer = String(strat.version || "1.0.0");
              const isActive = sId === activeStrategyId;
              const isSelected = sId === selectedStrategyId;

              return (
                <button
                  type="button"
                  key={sId}
                  className={`strategy-select-pill ${isSelected ? "is-selected" : ""} ${isActive ? "is-runtime-active" : ""}`}
                  onClick={() => onSelectStrategy?.(sId)}
                  title={String(strat.description || sName)}
                >
                  <span className="pill-name">{sName}</span>
                  <span className="pill-version">v{sVer}</span>
                  {isActive ? (
                    <span className="pill-active-badge">⚡ ACTIVE RUNTIME</span>
                  ) : (
                    <span className="pill-standby-badge">STANDBY</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* INSPECTION MODE NOTICE BANNER */}
      {isInspectingStandby && (
        <div className="strategy-inspection-banner">
          <div className="strategy-inspection-text">
            <Eye size={16} className="text-cyan" />
            <span>
              <strong>Inspection Mode:</strong> Viewing rules for <strong>{name} (v{version})</strong>. Active trading engine continues running <strong>{activeStrategyId}</strong>.
            </span>
          </div>
          <button
            type="button"
            className="strategy-inspection-reset-btn"
            onClick={() => onSelectStrategy?.(activeStrategyId)}
          >
            <RotateCcw size={13} />
            <span>Return to Active Strategy ({activeStrategyId})</span>
          </button>
        </div>
      )}

      {/* 2. STRATEGY HERO HEADER CARD */}
      <div className="strategy-hero-card">
        <div className="strategy-hero-header">
          <div className="strategy-hero-identity">
            <div className="strategy-hero-avatar">
              <Bot size={28} />
            </div>
            <div className="strategy-hero-titles">
              <div className="strategy-hero-title-row">
                <h3>{name}</h3>
                <span className="version-tag">v{version}</span>
                <span className="status-pill active">
                  <span className="tag-pulse-dot" />
                  {isInspectingStandby ? "INSPECTING" : "ACTIVE RUNTIME"}
                </span>
              </div>
              <div className="strategy-hero-meta">
                <span>ID: <strong>{String(strategy?.id || selectedStrategyId)}</strong></span>
                <span>•</span>
                <span>Family: <code>{family}</code></span>
              </div>
            </div>
          </div>

          <div className="strategy-hero-tags">
            <span className="tag-chip badge-green">{entryMode.toUpperCase()}</span>
            <span className="tag-chip badge-green">LLM {String(ruleLlm.decision || (config.use_llm ? "USED" : "NOT_USED"))}</span>
          </div>
        </div>

        <p className="strategy-hero-desc">{description}</p>

        {/* QUICK RIBBON PARAMS OVERVIEW */}
        <div className="strategy-quick-ribbon">
          <div className="strategy-ribbon-item">
            <span>TARGET POSITION</span>
            <strong>{posSize.toFixed(3)} SOL</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>MAX CONCURRENT</span>
            <strong>{maxConcurrent} Slots</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>STOP LOSS</span>
            <strong className="text-red">-{slPercent}%</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>TRAILING STOP</span>
            <strong className="text-cyan">{trailEnabled ? `${trailPercent}%` : "OFF"}</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>PARTIAL TP</span>
            <strong className="text-green">{partialLabel}</strong>
          </div>
          <div className="strategy-ribbon-item">
            <span>MAX HOLD TIME</span>
            <strong>{maxHoldSec}s</strong>
          </div>
        </div>

        {/* OVERRIDES CALLOUT */}
        <div className="strategy-overrides-callout">
          <div className="strategy-overrides-callout-text">
            <SlidersHorizontal size={16} className="text-amber" />
            <span>
              <strong>Live Tuning:</strong> Position size, SL, TP, Trailing & Max Hold dapat disesuaikan secara real-time di tab <strong>Runtime Overrides</strong>.
            </span>
          </div>
          <button
            type="button"
            className="strategy-overrides-callout-btn"
            onClick={() => onSwitchTab("overrides")}
          >
            <span>Buka Runtime Overrides</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {/* 3. SUB-NAVIGATION FILTER BAR */}
      <div className="strategy-subnav">
        <button
          type="button"
          className={`strategy-subnav-btn ${section === "all" ? "active" : ""}`}
          onClick={() => setSection("all")}
        >
          Semua Aturan
        </button>
        <button
          type="button"
          className={`strategy-subnav-btn ${section === "pipeline" ? "active" : ""}`}
          onClick={() => setSection("pipeline")}
        >
          Execution Pipeline
        </button>
        <button
          type="button"
          className={`strategy-subnav-btn ${section === "entry" ? "active" : ""}`}
          onClick={() => setSection("entry")}
        >
          Entry Rules (3)
        </button>
        <button
          type="button"
          className={`strategy-subnav-btn ${section === "safety" ? "active" : ""}`}
          onClick={() => setSection("safety")}
        >
          Anti-Rug & Safety (9)
        </button>
        <button
          type="button"
          className={`strategy-subnav-btn ${section === "exit" ? "active" : ""}`}
          onClick={() => setSection("exit")}
        >
          Exit & Trailing Ladder (7)
        </button>
        <button
          type="button"
          className={`strategy-subnav-btn ${section === "routes" ? "active" : ""}`}
          onClick={() => setSection("routes")}
        >
          Route Quarantine ({routeEntries.length})
        </button>
      </div>

      {/* SECTION A: 5-STAGE EXECUTION PIPELINE */}
      {(section === "all" || section === "pipeline") && (
        <Panel
          className="strategy-pipeline-card"
          title="5-STAGE EXECUTION PIPELINE (DISCOVERY ➔ EXECUTION)"
          icon={<Activity size={16} />}
        >
          <div className="strategy-pipeline-steps">
            <div className="strategy-pipeline-step">
              <div className="strategy-pipeline-step-head">
                <span className="step-num">STAGE 01</span>
                <Radar size={16} className="text-cyan" />
              </div>
              <strong>Discovery & Routes</strong>
              <p>{activeRoutes.length} route aktif ({activeRoutes.join(", ") || "—"}). Collector: {show(collector.mode)}.</p>
            </div>

            <div className="strategy-pipeline-step">
              <div className="strategy-pipeline-step-head">
                <span className="step-num">STAGE 02</span>
                <Filter size={16} className="text-green" />
              </div>
              <strong>Filtering & Sellability</strong>
              <p>Round-trip {sellability.enabled ? String(sellability.enforcement || "ON") : "OFF"} (max loss {show(sellability.max_round_trip_loss_percent, "%")}), data holders {requiredData.holder_count ? "wajib" : "opsional"}, konsentrasi LP-exempt.</p>
            </div>

            <div className="strategy-pipeline-step">
              <div className="strategy-pipeline-step-head">
                <span className="step-num">STAGE 03</span>
                <Activity size={16} className="text-amber" />
              </div>
              <strong>Rule Evaluation</strong>
              <p>Mode {show(config.entry_decision_mode)} — quality gates keras, data hilang = {show(quality.missing_data_policy)}. LLM {String(ruleLlm.decision || (config.use_llm ? "USED" : "NOT_USED"))}.</p>
            </div>

            <div className="strategy-pipeline-step">
              <div className="strategy-pipeline-step-head">
                <span className="step-num">STAGE 04</span>
                <Target size={16} className="text-purple" />
              </div>
              <strong>Rule Entry Gates</strong>
              <p>Top-1 ≤ {show(quality.max_top1_holder_percent, "%")}, fresh wallet ≤ {fracPct(quality.max_fresh_wallet_rate)}, creator ≤ {show(quality.max_creator_created_count)}{quality.max_gmgn_total_fees_sol != null ? `, fees ≤ ${show(quality.max_gmgn_total_fees_sol, " SOL")}` : ""}{quality.max_net_buyer_ratio != null ? `, net buyer ≤ ${show(quality.max_net_buyer_ratio)}` : ""}. Chase max {show(entryChase.max_percent, "%")}.</p>
            </div>

            <div className="strategy-pipeline-step">
              <div className="strategy-pipeline-step-head">
                <span className="step-num">STAGE 05</span>
                <Shield size={16} className="text-emerald" />
              </div>
              <strong>Execution & Exit</strong>
              <p>{posSize.toFixed(3)} SOL × {maxConcurrent} slot · SL -{slPercent}% · trailing {trailPercent}% (arm +{trailArm}%) · partial {partialLabel.toLowerCase()} · max hold {maxHoldSec}s.</p>
            </div>
          </div>
        </Panel>
      )}

      {/* SECTION B: ENTRY RULES (ENGINE / QUALITY GATES / COLLECTOR) */}
      {(section === "all" || section === "entry") && (
        <div className="strategy-lanes-grid">
          <Panel
            className="strategy-lane-card"
            title="RULE ENTRY ENGINE"
            icon={<Bot size={16} />}
            action={<span className="status-pill active">{ruleEntry.enabled ? "ENABLED" : "OFF"}</span>}
          >
            <div className="strategy-lane-body">
              <div className="strategy-lane-banner">
                <div>
                  <strong>{show(ruleEntry.mode)} v{show(ruleEntry.version)}</strong>
                  <small>LLM {String(ruleLlm.decision || "NOT_USED")} — keputusan entry murni rule</small>
                </div>
                <span className="tag-chip">RULE-ONLY</span>
              </div>

              <div className="strategy-lane-rows">
                <div className="strategy-lane-row">
                  <span>Decision Mode:</span>
                  <strong>{show(config.entry_decision_mode)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Entry Mode:</span>
                  <strong>{show(config.entry_mode)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Runner Mode:</span>
                  <strong>{show(config.entry_runner_mode)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Graduated Policy:</span>
                  <strong>{show(config.graduated_entry_policy)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Entry Chase Max:</span>
                  <strong>{show(entryChase.max_percent, "%")} (shadow {show(entryChase.shadow_max_percent, "%")})</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Route Allowlist:</span>
                  <strong>{routeAllowlist.length ? routeAllowlist.join(", ") : "—"}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Confirmation / Stabilization:</span>
                  <strong>{entryConfirmation.enabled ? "ON" : "OFF"} / {entryStabilization.enabled ? "ON" : "OFF"}</strong>
                </div>
              </div>
            </div>
          </Panel>

          <Panel
            className="strategy-lane-card"
            title="HARD QUALITY GATES"
            icon={<Target size={16} />}
            action={<span className="status-pill active">{quality.enabled ? "ENFORCED" : "OFF"}</span>}
          >
            <div className="strategy-lane-body">
              <div className="strategy-lane-banner">
                <div>
                  <strong>Missing Data = {show(quality.missing_data_policy)}</strong>
                  <small>Gate keras sebelum entry — tidak ada toleransi data kosong</small>
                </div>
                <span className="tag-chip badge-green">HARD GATES</span>
              </div>

              <div className="strategy-lane-rows">
                <div className="strategy-lane-row">
                  <span>Top-1 Holder:</span>
                  <strong>≤ {show(quality.max_top1_holder_percent, "%")}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Top-10 Holder Rate:</span>
                  <strong>≤ {fracPct(quality.max_top10_holder_rate)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Fresh Wallet Rate:</span>
                  <strong>≤ {fracPct(quality.max_fresh_wallet_rate)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Creator Created Count:</span>
                  <strong>≤ {show(quality.max_creator_created_count)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Buy Volume Ratio:</span>
                  <strong>{qualityRatio.min !== undefined && qualityRatio.max !== undefined ? `${qualityRatio.min} – ${qualityRatio.max}` : "—"}</strong>
                </div>
                {quality.max_gmgn_total_fees_sol != null && (
                  <div className="strategy-lane-row">
                    <span>GMGN Total Fees:</span>
                    <strong>≤ {show(quality.max_gmgn_total_fees_sol, " SOL")}</strong>
                  </div>
                )}
                {quality.max_net_buyer_ratio != null && (
                  <div className="strategy-lane-row">
                    <span>Net Buyer Ratio:</span>
                    <strong>≤ {show(quality.max_net_buyer_ratio)}</strong>
                  </div>
                )}
                {quality.max_rat_trader_rate != null && (
                  <div className="strategy-lane-row">
                    <span>Rat Trader Rate:</span>
                    <strong>≤ {fracPct(quality.max_rat_trader_rate)}</strong>
                  </div>
                )}
                <div className="strategy-lane-row">
                  <span>Holders Preentry:</span>
                  <strong>{quality.require_holders_preentry ? "REQUIRED" : "—"}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>GMGN Concentration:</span>
                  <strong>{quality.enforce_gmgn_concentration ? "ENFORCED" : "OFF"}</strong>
                </div>
              </div>
            </div>
          </Panel>

          <Panel
            className="strategy-lane-card"
            title="COLLECTOR & TRENCHES"
            icon={<Radar size={16} />}
            action={<span className="status-pill active">{collector.enabled ? "ON" : "OFF"}</span>}
          >
            <div className="strategy-lane-body">
              <div className="strategy-lane-banner">
                <div>
                  <strong>{show(collector.mode)}</strong>
                  <small>Wide entry wide exit — band market cap collector</small>
                </div>
                <span className="tag-chip">COLLECTOR</span>
              </div>

              <div className="strategy-lane-rows">
                <div className="strategy-lane-row">
                  <span>Collector:</span>
                  <strong>{collector.enabled ? "ENABLED" : "OFF"}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Mcap Band:</span>
                  <strong>{collector.min_mcap_usd !== undefined && collector.max_mcap_usd !== undefined ? `$${Number(collector.min_mcap_usd).toLocaleString()} – $${Number(collector.max_mcap_usd).toLocaleString()}` : "—"}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Trenches Min Smart Degen:</span>
                  <strong>≥ {show(config.trenches_completed_min_smart_degen_count)}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Min Holders:</span>
                  <strong>{show(config.min_holders)} (data {requiredData.holder_count ? "wajib" : "opsional"})</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Serial Deployer:</span>
                  <strong>{serialMode.toUpperCase()} (warn ≥ {show(config.serial_deployer_warn_threshold)})</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Shadow Filters:</span>
                  <strong>{config.collect_shadow_filters ? "COLLECTING" : "OFF"}</strong>
                </div>
                <div className="strategy-lane-row">
                  <span>Default Route State:</span>
                  <strong>{show(sourcePolicy.default_state)}</strong>
                </div>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {/* SECTION C: ANTI-RUG & SAFETY MATRIX */}
      {(section === "all" || section === "safety") && (
        <Panel
          className="strategy-safety-card"
          title="ANTI-RUG & TOKEN SECURITY SHIELD"
          icon={<Shield size={16} />}
          action={<span className="status-pill active">9 CHECKS</span>}
        >
          <div className="strategy-safety-grid">
            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Shield size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Sellability Round-Trip</b>
                  <span className={`status-pill ${sellability.enabled ? "active" : ""}`}>{sellability.enabled ? String(sellability.enforcement || "ON") : "OFF"}</span>
                </div>
                <small>Anti-honeypot: simulasi beli-jual round-trip sebelum entry (mode {show(sellability.round_trip_mode)}).</small>
                <span className="strategy-safety-item-val">Max {show(sellability.max_round_trip_loss_percent, "%")} Round-Trip Loss</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Filter size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>LP-Exempt Concentration</b>
                  <span className={`status-pill ${holderPolicy.exclude_lp_from_concentration ? "active" : ""}`}>{holderPolicy.exclude_lp_from_concentration ? "ACTIVE" : "OFF"}</span>
                </div>
                <small>Konsentrasi holder dihitung tanpa wallet liquidity pool.</small>
                <span className="strategy-safety-item-val">Liquidity Pool Excluded</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Target size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Single Holder Ceiling</b>
                  <span className="status-pill active">ACTIVE</span>
                </div>
                <small>Batas holder tunggal terbesar (di luar LP).</small>
                <span className="strategy-safety-item-val">Max {show(holderPolicy.max_single_holder_excluding_lp_percent, "%")} Supply</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Layers size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Top 20 Holders Ceiling</b>
                  <span className="status-pill active">ACTIVE</span>
                </div>
                <small>Batas agregat 20 holder teratas (di luar LP).</small>
                <span className="strategy-safety-item-val">Max {show(holderPolicy.max_top20_excluding_lp_percent, "%")} Aggregate</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Bot size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Bot Holder Guard</b>
                  <span className="status-pill active">ACTIVE</span>
                </div>
                <small>Batas kepemilikan oleh wallet bot.</small>
                <span className="strategy-safety-item-val">Max {show(holderPolicy.max_bot_holder_percent, "%")} Bot Holders</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Lock size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Entry Quality Gates</b>
                  <span className={`status-pill ${quality.enabled ? "active" : ""}`}>{quality.enabled ? "ENFORCED" : "OFF"}</span>
                </div>
                <small>Top-1 ≤ {show(quality.max_top1_holder_percent, "%")} · top-10 ≤ {fracPct(quality.max_top10_holder_rate)} · fresh ≤ {fracPct(quality.max_fresh_wallet_rate)} · creator ≤ {show(quality.max_creator_created_count)}{quality.max_gmgn_total_fees_sol != null ? ` · fees ≤ ${show(quality.max_gmgn_total_fees_sol, " SOL")}` : ""}{quality.max_net_buyer_ratio != null ? ` · net buyer ≤ ${show(quality.max_net_buyer_ratio)}` : ""}.</small>
                <span className="strategy-safety-item-val">Missing Data = {show(quality.missing_data_policy)}</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Zap size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>GMGN Intelligence</b>
                  <span className={`status-pill ${gmgnOn ? "active" : ""}`}>{gmgnOn ? "ENFORCED" : "DISABLED"}</span>
                </div>
                <small>Skills: {show(gmgnSkills.mode)} · shadow: {gmgnShadow.enabled ? "ON" : "OFF"} — enrichment dimatikan di config.</small>
                <span className="strategy-safety-item-val">{gmgnOn ? "Enrichment ON" : "Disabled by config"}</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><ShieldAlert size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Serial Deployer Guard</b>
                  <span className={`status-pill ${serialMode !== "off" ? "active" : ""}`}>{serialMode.toUpperCase()}</span>
                </div>
                <small>Deteksi deployer serial — mode saat ini OFF (warn threshold ≥ {show(config.serial_deployer_warn_threshold)}).</small>
                <span className="strategy-safety-item-val">Creator count ≤ {show(quality.max_creator_created_count)} (quality gate)</span>
              </div>
            </div>

            <div className="strategy-safety-item">
              <div className="strategy-safety-item-icon"><Gauge size={18} /></div>
              <div className="strategy-safety-item-body">
                <div className="strategy-safety-item-head">
                  <b>Route Risk Metrics</b>
                  <span className={`status-pill ${riskRequired ? "active" : ""}`}>{riskRequired ? "REQUIRED" : "NOT REQUIRED"}</span>
                </div>
                <small>Rug ratio / bundler / wash tidak menjadi syarat entry di route manapun.</small>
                <span className="strategy-safety-item-val">Optional — not enforced</span>
              </div>
            </div>
          </div>
        </Panel>
      )}

      {/* SECTION D: EXIT & TRAILING LADDER */}
      {(section === "all" || section === "exit") && (
        <Panel
          className="strategy-ladder-card"
          title="EXIT & TRAILING STOP LADDER (7 MECHANISMS)"
          icon={<TrendingUp size={16} />}
        >
          <div className="strategy-ladder-body">
            <div className="strategy-ladder-step">
              <div className="ladder-icon-badge red"><ShieldAlert size={16} /></div>
              <div className="ladder-step-name">
                <b>1. Hard Stop-Loss</b>
                <small>Trigger: Price Drop · Instant Market Dump</small>
              </div>
              <div className="ladder-step-detail">Cut loss otomatis tanpa toleransi jika harga menyentuh batas bawah.</div>
              <div className="ladder-step-value text-red">-{slPercent}%</div>
            </div>

            <div className="strategy-ladder-step" style={{ opacity: partialEnabled ? 1 : 0.55 }}>
              <div className="ladder-icon-badge green"><TrendingUp size={16} /></div>
              <div className="ladder-step-name">
                <b>2. Partial TP + Runner</b>
                <small>Trigger: {partialOnTrailing ? "Trailing Utama" : `Target +${partialTarget}%`} · Scale-Out</small>
              </div>
              <div className="ladder-step-detail">
                {partialEnabled
                  ? `Jual ${closeFracPct}% saat ${partialOnTrailing ? "trailing utama kena" : `+${partialTarget}%`}, sisa ${runnerPct}% jadi runner: floor ${runnerFloor}%, trailing ${show(runnerTrailDist, "%")} (arm +${show(runnerTrailAct, "%")})${runnerTightFrom != null && runnerTightDist != null ? `, tighten ${runnerTightDist}% setelah +${runnerTightFrom}%` : ""}.`
                  : "Partial take-profit dimatikan di config."}
              </div>
              <div className="ladder-step-value text-green">{partialLabel}</div>
            </div>

            <div className="strategy-ladder-step" style={{ opacity: trailEnabled ? 1 : 0.55 }}>
              <div className="ladder-icon-badge cyan"><Activity size={16} /></div>
              <div className="ladder-step-name">
                <b>3. Main Trailing Stop</b>
                <small>Trigger: Peak Retracement · Runner Capture</small>
              </div>
              <div className="ladder-step-detail">Arm +{trailArm}% · floor +{trailFloor}% · tightening tiers {config.disable_inherited_trailing_tightening_tiers ? "OFF" : "inherited"}.</div>
              <div className="ladder-step-value text-cyan">{trailEnabled ? `${trailPercent}%` : "OFF"}</div>
            </div>

            <div className="strategy-ladder-step" style={{ opacity: profitProtectEnabled ? 1 : 0.55 }}>
              <div className="ladder-icon-badge green"><Lock size={16} /></div>
              <div className="ladder-step-name">
                <b>4. Profit Protection</b>
                <small>Trigger: High MFE · Profit Lock</small>
              </div>
              <div className="ladder-step-detail">Kunci profit setelah MFE tinggi — {profitProtectEnabled ? "aktif" : `dimatikan di config (retain ${show(ppPercent, "%")} @ arm +${show(ppActivation, "%")} bila dinyalakan)`}.</div>
              <div className="ladder-step-value text-green">{profitProtectEnabled ? `Retain ${show(ppPercent, "%")}` : "Disabled"}</div>
            </div>

            <div className="strategy-ladder-step" style={{ opacity: timeDecayEnabled ? 1 : 0.55 }}>
              <div className="ladder-icon-badge amber"><Clock size={16} /></div>
              <div className="ladder-step-name">
                <b>5. Time Decay</b>
                <small>Trigger: Hold Duration · Tightening</small>
              </div>
              <div className="ladder-step-detail">Perketat trailing / exit seiring waktu hold — saat ini {timeDecayEnabled ? "aktif" : "dimatikan di config"}.</div>
              <div className="ladder-step-value text-amber">{timeDecayEnabled ? "Active" : "Disabled"}</div>
            </div>

            <div className="strategy-ladder-step">
              <div className="ladder-icon-badge amber"><Clock size={16} /></div>
              <div className="ladder-step-name">
                <b>6. Max Hold Time</b>
                <small>Trigger: Time Limit · Forced Exit</small>
              </div>
              <div className="ladder-step-detail">Auto-exit paksa saat batas waktu hold tercapai ({Math.round(maxHoldSec / 60)} menit).</div>
              <div className="ladder-step-value text-amber">{maxHoldSec}s</div>
            </div>

            <div className="strategy-ladder-step" style={{ opacity: tpPercent > 0 ? 1 : 0.55 }}>
              <div className="ladder-icon-badge violet"><Sparkles size={16} /></div>
              <div className="ladder-step-name">
                <b>7. Fixed Take-Profit</b>
                <small>Trigger: Parabolic Spike · Safety Cap</small>
              </div>
              <div className="ladder-step-detail">{tpPercent > 0 ? "Safety cap untuk lonjakan parabolik." : "tp_percent = 0 — tidak ada target tetap; exit lewat trailing / SL / max hold."}</div>
              <div className="ladder-step-value text-violet">{tpPercent > 0 ? `+${tpPercent}%` : "Disabled"}</div>
            </div>
          </div>
        </Panel>
      )}

      {/* SECTION E: ROUTE QUARANTINE STATUS */}
      {(section === "all" || section === "routes") && (
        <Panel
          className="strategy-routes-card"
          title={`ROUTE QUARANTINE & SOURCE STATUS (${activeRoutes.length} ACTIVE · ${disabledRoutes.length} DISABLED)`}
          icon={<Radar size={16} />}
        >
          <div className="strategy-routes-body">
            <div className="strategy-routes-grid">
              {routeEntries.map((r) => {
                const state = String(r.state || "DISABLED");
                const reason = String(r.reason || "No active reason.");
                return (
                  <div key={r.name} className="strategy-route-card">
                    <div className="strategy-route-head">
                      <strong>{r.name}</strong>
                      <span className={`status-pill ${state.toLowerCase()}`}>{state}</span>
                    </div>
                    <p>{reason}</p>
                  </div>
                );
              })}
            </div>
            <small style={{ display: "block", marginTop: 10, color: "var(--text-muted)" }}>
              Default state: {show(sourcePolicy.default_state)}. Route DISABLED = quarantine (tidak menerima entry). Active: {activeRoutes.join(", ") || "—"}.
            </small>
          </div>
        </Panel>
      )}

      {/* SECTION F: OBSERVATION LEDGER */}
      {(section === "all" || section === "routes") && (
        <Panel
          className="strategy-observation-ledger-card"
          title="OBSERVATION LEDGER (SHADOW VALIDATION)"
          icon={<Activity size={16} />}
          action={<span className={`status-pill ${observationLedger.enabled ? "active" : ""}`}>{observationLedger.enabled ? "ENABLED" : "OFF"}</span>}
        >
          <div className="strategy-lane-body">
            <div className="strategy-lane-banner">
              <div>
                <strong>{ledgerSubjects.length} subjects · horizons {ledgerHorizons.length ? `${ledgerHorizons.join("/")} menit` : "—"}</strong>
                <small>Lane: {show(observationLedger.request_lane)} · entry queue: {observationLedger.entry_queue_enabled ? "ON" : "OFF"}</small>
              </div>
              <span className="tag-chip">SHADOW</span>
            </div>
            <div className="strategy-lane-rows">
              <div className="strategy-lane-row">
                <span>Ledger:</span>
                <strong>{observationLedger.enabled ? "Recording" : "Disabled"}</strong>
              </div>
              <div className="strategy-lane-row">
                <span>Subjects:</span>
                <strong>{ledgerSubjects.length ? ledgerSubjects.join(", ") : "—"}</strong>
              </div>
            </div>
          </div>
        </Panel>
      )}

      {/* STRATEGY NOTES */}
      {notes.length > 0 && (section === "all" || section === "entry") && (
        <div className="strategy-notes">
          <strong>Catatan strategi:</strong>
          <ul>
            {notes.map((note: unknown, idx: number) => (
              <li key={idx}>{String(note)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
