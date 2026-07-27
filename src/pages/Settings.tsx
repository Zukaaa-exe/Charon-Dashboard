import { useEffect, useMemo, useState } from "react";
import { Bell, Bot, Filter, Gauge, PlugZap, RotateCcw, Save, Settings, Shield, SlidersHorizontal } from "lucide-react";
import { agentApi, useDashboardData } from "../lib/data";
import { Button, PageIntro, Panel, Toggle } from "../components/ui";

type Draft = Record<string, unknown>;
type SettingsTab = "general" | "trading" | "risk" | "filters" | "notifications" | "integrations" | "system";
type SelectOption = { value: string; label: string };
type Field = {
  key: string;
  label: string;
  type: "text" | "number" | "toggle" | "select";
  suffix?: string;
  hint?: string;
  options?: SelectOption[];
  disabled?: boolean;
};
type Group = { title: string; icon: React.ReactNode; fields: Field[]; profile?: boolean; className?: string };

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

const STRATEGY_SETTING_KEYS = new Set([
  "entryConfidence",
  "maxPositionSizeSol", "maxOpenPositions", "maxHoldMinutes",
  "stopLossPct", "takeProfitPct",
  "trailingEnabled", "trailingPercent", "trailingActivationPercent",
  "profitProtectEnabled", "profitProtectPercent", "profitProtectActivationPercent",
  "earlyTimeDecayExitMinutes", "earlyTimeDecayMaxCurrentPnlPercent",
  "timeDecayExitMinutes", "timeDecayTriggerPercent", "timeDecayMaxCurrentPnlPercent",
  "minMarketCapUsd", "maxMarketCapUsd", "liquidityThresholdUsd", "minHolders",
  "minSourceCount", "requireFeeClaim", "minFeeClaimSol", "minGmgnTotalFeeSol",
  "minTrendingVolumeUsd", "minTrendingSwaps", "riskScoreThreshold",
  "maxTopHolderPercent", "maxTop20HolderPercent", "maxRugRatioPct", "maxBundlerRatePct",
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
  return ["unable", "lock", "gagal", "belum valid"].some((part) => normalized.includes(part));
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finiteValue(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function strategyDefaultsForDraft(strategy: Record<string, unknown> | null): Draft {
  if (!strategy) return {};
  const provided = recordValue(strategy.dashboardDefaults);
  if (Object.keys(provided).length) return { ...provided };

  // Compatibility fallback for an API process that has not reloaded yet.
  const config = recordValue(strategy.config);
  const maxHoldMinutes = config.max_hold_ms != null
    ? finiteValue(config.max_hold_ms, 0) / 60_000
    : finiteValue(config.max_hold_minutes, 0);
  const thresholds = recordValue(config.thresholds);
  return {
    entryConfidence: config.use_llm
      ? finiteValue(config.llm_min_confidence, 75)
      : finiteValue(thresholds.paperTrade, 0),
    maxPositionSizeSol: Math.max(0, finiteValue(config.position_size_sol, 0.1)),
    maxOpenPositions: Math.max(0, Math.floor(finiteValue(config.max_open_positions, 3))),
    maxHoldMinutes: Math.max(0, Math.floor(maxHoldMinutes)),
    stopLossPct: Math.abs(finiteValue(config.sl_percent, -25)),
    takeProfitPct: Math.abs(finiteValue(config.tp_percent, 50)),
    trailingEnabled: config.trailing_enabled == null ? true : Boolean(config.trailing_enabled),
    trailingPercent: Math.max(0, finiteValue(config.trailing_percent, 20)),
    trailingActivationPercent: Math.max(0, finiteValue(config.trailing_activation_percent, 10)),
    profitProtectEnabled: config.profit_protect_enabled == null ? false : Boolean(config.profit_protect_enabled),
    profitProtectPercent: Math.max(0, finiteValue(config.profit_protect_percent ?? config.breakeven_lock_percent, 0)),
    profitProtectActivationPercent: Math.max(0, finiteValue(
      config.profit_protect_trigger_percent ?? config.profit_protect_activation_percent,
      20,
    )),
    earlyTimeDecayExitMinutes: Math.max(0, Math.floor(finiteValue(config.early_time_decay_exit_minutes, 0))),
    earlyTimeDecayMaxCurrentPnlPercent: finiteValue(config.early_time_decay_max_current_pnl_percent, 0),
    timeDecayExitMinutes: Math.max(0, Math.floor(finiteValue(config.time_decay_exit_minutes, 0))),
    timeDecayTriggerPercent: finiteValue(config.time_decay_trigger_percent, 10),
    timeDecayMaxCurrentPnlPercent: finiteValue(config.time_decay_max_current_pnl_percent, 0),
    minMarketCapUsd: finiteValue(config.min_mcap_usd, 0),
    maxMarketCapUsd: finiteValue(config.max_mcap_usd, 0),
    liquidityThresholdUsd: finiteValue(config.min_liquidity_usd, 0),
    minHolders: finiteValue(config.min_holders, 0),
    minSourceCount: finiteValue(config.min_source_count, 0),
    requireFeeClaim: Boolean(config.require_fee_claim),
    minFeeClaimSol: finiteValue(config.min_fee_claim_sol, 0),
    minGmgnTotalFeeSol: finiteValue(config.min_gmgn_total_fee_sol, 0),
    minTrendingVolumeUsd: finiteValue(config.trending_min_volume_usd, 0),
    minTrendingSwaps: finiteValue(config.trending_min_swaps, 0),
    riskScoreThreshold: finiteValue(config.max_risk_score, 0),
    maxTopHolderPercent: finiteValue(config.max_top_holder_percent, 0),
    maxTop20HolderPercent: finiteValue(config.max_top20_holder_percent, 100),
    maxRugRatioPct: finiteValue(config.trending_max_rug_ratio, 0) * 100,
    maxBundlerRatePct: finiteValue(config.trending_max_bundler_rate, 0) * 100,
  };
}

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<any> }> = [
  { id: "general", label: "General", icon: Bot },
  { id: "trading", label: "Trading", icon: SlidersHorizontal },
  { id: "risk", label: "Risk Management", icon: Shield },
  { id: "filters", label: "Filters", icon: Filter },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "integrations", label: "Integrations", icon: PlugZap },
  { id: "system", label: "System", icon: Settings },
];

const MODE_OPTIONS: SelectOption[] = [
  { value: "DRY_RUN", label: "Dry run" },
  { value: "CONFIRM", label: "Confirm before live" },
  { value: "LIVE", label: "Live" },
];
const TIMEZONE_OPTIONS: SelectOption[] = [
  { value: "Asia/Jakarta", label: "Asia/Jakarta" },
  { value: "UTC", label: "UTC" },
];

function fieldGroups(tab: SettingsTab, strategyOptions: SelectOption[], strategyInfo: Record<string, unknown> | null): Group[] {
  const ruleBased = strategyInfo?.useLlm === false;
  const strategyOwned = (field: Field): Field => ({
    ...field,
    disabled: true,
    hint: "Nilai tetap dari strategy aktif; tidak dapat diubah dari Dashboard.",
  });
  const strategyOwnedFields = (fields: Field[]) => fields.map(strategyOwned);
  const agent: Group = { title: "Agent configuration", icon: <Bot size={17} />, profile: true, fields: [
    { key: "agentName", label: "Agent name", type: "text" },
    { key: "strategy", label: "Strategy", type: "select", options: strategyOptions },
    { key: "mode", label: "Mode", type: "select", options: MODE_OPTIONS },
    { key: "timezone", label: "Timezone", type: "select", options: TIMEZONE_OPTIONS },
  ] };
  const risk: Group = { title: "Risk management", icon: <Shield size={17} />, fields: [
    { key: "maxPositionSizeSol", label: "Max position size", type: "number", suffix: "SOL", hint: "Nilai entry baru sebelum compound sizing." },
    { key: "maxOpenPositions", label: "Max open positions", type: "number", suffix: "positions", hint: "0 = tanpa batas kapasitas." },
    { key: "maxDailyLossPct", label: "Max daily loss", type: "number", suffix: "%", hint: "0 = circuit breaker tidak dibatasi." },
    { key: "stopLossPct", label: "Stop loss", type: "number", suffix: "%" },
    { key: "takeProfitPct", label: "Take profit", type: "number", suffix: "%", hint: "Dipakai bila trailing dimatikan." },
    { key: "trailingEnabled", label: "Trailing stop", type: "toggle" },
    { key: "trailingPercent", label: "Trailing distance", type: "number", suffix: "%" },
    { key: "trailingActivationPercent", label: "Trailing activation", type: "number", suffix: "% profit" },
    { key: "profitProtectEnabled", label: "Profit protect", type: "toggle" },
    { key: "profitProtectPercent", label: "Profit protect lock", type: "number", suffix: "% profit" },
    { key: "profitProtectActivationPercent", label: "Profit protect activation", type: "number", suffix: "% profit" },
    { key: "earlyTimeDecayExitMinutes", label: "Early time decay", type: "number", suffix: "min", hint: "0 = nonaktif." },
    { key: "earlyTimeDecayMaxCurrentPnlPercent", label: "Early decay max current PnL", type: "number", suffix: "%" },
    { key: "timeDecayExitMinutes", label: "Time decay", type: "number", suffix: "min", hint: "0 = nonaktif." },
    { key: "timeDecayTriggerPercent", label: "Time decay target", type: "number", suffix: "% high-water" },
    { key: "timeDecayMaxCurrentPnlPercent", label: "Time decay max current PnL", type: "number", suffix: "%", hint: "Exit hanya bila current PnL berada di bawah atau sama dengan nilai ini." },
    { key: "emergencyStop", label: "Emergency stop", type: "toggle", hint: "Hentikan entry baru; posisi terbuka tetap dimonitor." },
  ] };
  const trading: Group = { title: "Trading preferences", icon: <SlidersHorizontal size={17} />, fields: [
    { key: "entryEnabled", label: "Allow new entries", type: "toggle", hint: "Posisi terbuka tetap dimonitor untuk exit." },
    {
      key: "entryConfidence",
      label: ruleBased ? "Rule entry threshold" : "LLM minimum decision score",
      type: "number",
      suffix: "%",
      disabled: true,
      hint: "Nilai tetap dari strategy aktif; tidak dapat diubah dari Dashboard.",
    },
    { key: "maxHoldMinutes", label: "Max hold", type: "number", suffix: "min", hint: "0 = tanpa batas waktu." },
    { key: "compoundProfits", label: "Compound profits", type: "toggle" },
    { key: "compoundRatePercent", label: "Compound rate", type: "number", suffix: "% realized profit" },
    { key: "compoundRiskPerTradePct", label: "Compound risk / trade", type: "number", suffix: "% capital" },
    { key: "compoundMinPositionSizeSol", label: "Compound min size", type: "number", suffix: "SOL" },
    { key: "compoundMaxPositionSizeSol", label: "Compound max size", type: "number", suffix: "SOL" },
    { key: "compoundFreezeDrawdownPct", label: "Compound freeze drawdown", type: "number", suffix: "%" },
  ] };
  const system: Group = { title: "Appearance & system", icon: <Settings size={17} />, fields: [
    { key: "dashboardRefreshSec", label: "Dashboard refresh", type: "number", suffix: "sec", hint: "Interval refresh data dashboard." },
    { key: "maxPaperTrades", label: "Auto-stop sample", type: "number", suffix: "trades", hint: "Entry Search berhenti otomatis saat versi strategi aktif mengisi target ini." },
    { key: "defaultPaperBalanceSol", label: "Paper balance", type: "number", suffix: "SOL" },
    { key: "slippageTolerancePct", label: "Slippage tolerance", type: "number", suffix: "%", hint: "Dipakai simulasi paper dan batas transaksi." },
  ] };
  const entryFilters: Group = { title: "Entry filters · from strategy", icon: <Filter size={17} />, fields: strategyOwnedFields([
    { key: "minMarketCapUsd", label: "Minimum market cap", type: "number", suffix: "USD" },
    { key: "maxMarketCapUsd", label: "Maximum market cap", type: "number", suffix: "USD", hint: "0 = tanpa batas atas." },
    { key: "liquidityThresholdUsd", label: "Minimum liquidity", type: "number", suffix: "USD" },
    { key: "minHolders", label: "Minimum holders", type: "number" },
    { key: "minSourceCount", label: "Minimum signal sources", type: "number", hint: "0 = tidak mensyaratkan sumber sinyal." },
    { key: "requireFeeClaim", label: "Require fee-claim signal", type: "toggle" },
    { key: "minFeeClaimSol", label: "Minimum fee claim", type: "number", suffix: "SOL" },
    { key: "minGmgnTotalFeeSol", label: "Minimum GMGN total fees", type: "number", suffix: "SOL" },
    { key: "minTrendingVolumeUsd", label: "Minimum trending volume", type: "number", suffix: "USD" },
    { key: "minTrendingSwaps", label: "Minimum trending swaps", type: "number" },
  ]) };
  const safety: Group = { title: "Safety filters · from strategy", icon: <Gauge size={17} />, fields: strategyOwnedFields([
    { key: "riskScoreThreshold", label: "Maximum risk score", type: "number", suffix: "%", hint: "0 = tidak membatasi skor risiko." },
    { key: "maxTopHolderPercent", label: "Maximum largest holder", type: "number", suffix: "%", hint: "0 = tidak dibatasi." },
    { key: "maxTop20HolderPercent", label: "Maximum top-20 holders", type: "number", suffix: "%" },
    { key: "maxRugRatioPct", label: "Maximum rug ratio", type: "number", suffix: "%" },
    { key: "maxBundlerRatePct", label: "Maximum bundler rate", type: "number", suffix: "%" },
  ]) };
  const notifications: Group = { title: "Notification rules", icon: <Bell size={17} />, fields: [
    { key: "notifyTradeExecutions", label: "Trade executions", type: "toggle" },
    { key: "notifyRiskAlerts", label: "Risk alerts", type: "toggle" },
    { key: "notifySignalAlerts", label: "Signal alerts", type: "toggle" },
    { key: "notifySystemAlerts", label: "System alerts", type: "toggle" },
    { key: "notificationChannel", label: "Notification channel", type: "select", options: [
      { value: "Discord", label: "Discord" }, { value: "Telegram", label: "Telegram" }, { value: "Both", label: "Both" }, { value: "None", label: "None" },
    ] },
  ] };
  const integrations: Group = { title: "Execution integrations", icon: <PlugZap size={17} />, fields: [
    { key: "slippageTolerancePct", label: "Slippage tolerance", type: "number", suffix: "%" },
    { key: "autoReconnect", label: "Auto reconnect", type: "toggle" },
    { key: "reconnectMaxRetries", label: "Reconnect retries", type: "number", hint: "0 = mencoba kembali tanpa batas." },
    { key: "reconnectBackoffSec", label: "Reconnect backoff", type: "number", suffix: "sec" },
  ] };

  if (tab === "general") return [agent, risk, trading, system];
  if (tab === "trading") return [trading, risk, system];
  if (tab === "risk") return [risk, safety];
  if (tab === "filters") return [entryFilters, safety];
  if (tab === "notifications") return [notifications];
  if (tab === "integrations") return [integrations, system];
  return [agent, system, integrations];
}

export function SettingsPage() {
  const { settings, refresh, clearPaperData, applySettings } = useDashboardData();
  const source = useMemo(() => (settings?.settings || settings || {}) as Draft, [settings]);
  const strategyOptions = useMemo<SelectOption[]>(() => {
    const values = Array.isArray(settings?.strategies) ? settings.strategies : [];
    return values.map((strategy) => ({ value: String(strategy.id || ""), label: String(strategy.name || strategy.id || "Strategy") })).filter((strategy) => strategy.value);
  }, [settings]);
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [draft, setDraft] = useState<Draft>({});
  const [dirtyKeys, setDirtyKeys] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = dirtyKeys.size > 0;
  const strategyInfo = useMemo(() => {
    const selected = (Array.isArray(settings?.strategies) ? settings.strategies : []).find((item) => String(item.id) === String(draft.strategy || source.strategy));
    return selected || null;
  }, [draft.strategy, settings?.strategies, source.strategy]);
  const groups = useMemo(() => fieldGroups(activeTab, strategyOptions, strategyInfo), [activeTab, strategyOptions, strategyInfo]);

  useEffect(() => {
    // Background polling may refresh Settings while the user is typing. Never
    // replace unsaved input with that response.
    if (!dirty && !busy) setDraft(source);
  }, [source, dirty, busy]);

  const update = (key: string, value: unknown) => {
    if (key === "strategy") {
      const selected = (Array.isArray(settings?.strategies) ? settings.strategies : [])
        .find((item) => String(item.id) === String(value)) || null;
      const strategyDefaults = strategyDefaultsForDraft(selected);
      setDraft((current) => ({ ...current, ...strategyDefaults, strategy: value }));
      setDirtyKeys((current) => {
        const next = new Set(Array.from(current).filter((dirtyKey) => !STRATEGY_SETTING_KEYS.has(dirtyKey) && dirtyKey !== "strategy"));
        next.add("strategy");
        return next;
      });
    } else {
      setDraft((current) => ({ ...current, [key]: value }));
      setDirtyKeys((current) => new Set(current).add(key));
    }
    setMessage("");
  };
  const save = async () => {
    setBusy(true);
    try {
      const patch = Object.fromEntries(Array.from(dirtyKeys, (key) => [key, draft[key]]));
      const updated = await agentApi.updateSettings(draftForSave(patch));
      const saved = (updated.settings || updated) as Draft;
      applySettings(updated, updated.paperAccount || null);
      setDraft(saved);
      setDirtyKeys(new Set());
      await refresh();
      setMessage("Settings tersimpan, terverifikasi, dan langsung diterapkan ke runtime agent.");
    }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save settings"); }
    finally { setBusy(false); }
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

  return <section className="settings-page">
    <PageIntro title="Settings" description="Agent configuration, trading preferences, and risk management." />
    <nav className="settings-tabs" aria-label="Settings sections">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        return (
          <button key={tab.id} disabled={busy} className={activeTab === tab.id ? "active" : ""} onClick={() => setActiveTab(tab.id)}>
            <Icon size={16} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
    {message ? <div className={`settings-message ${isErrorMessage(message) ? "error" : ""}`}>{message}</div> : null}
    <div className={`settings-layout settings-layout-${activeTab}`}>
      {groups.map((group) => <SettingsGroup key={`${activeTab}-${group.title}`} group={group} draft={draft} update={update} strategyInfo={strategyInfo} busy={busy} />)}
    </div>
    <div className="settings-bottom-bar">
      <div className="settings-bottom-actions"><Button onClick={() => { setDraft(source); setDirtyKeys(new Set()); }} disabled={!dirty || busy}><RotateCcw />Discard changes</Button><Button tone="danger" onClick={() => void resetPaperTrade()} disabled={busy}><RotateCcw />Reset paper trade</Button></div>
      {message ? <span className={`settings-save-status ${isErrorMessage(message) ? "error" : ""}`}>{message}</span> : null}
      <Button tone="primary" onClick={() => void save()} disabled={!dirty || busy}><Save />{busy ? "Saving…" : "Save changes"}</Button>
    </div>
  </section>;
}

function SettingsGroup({ group, draft, update, strategyInfo, busy }: { group: Group; draft: Draft; update: (key: string, value: unknown) => void; strategyInfo: Record<string, unknown> | null; busy: boolean }) {
  return <Panel className={`settings-card ${group.className || ""}`} title={group.title.toUpperCase()} icon={group.icon}>
    <div className="settings-fields">
      {group.fields.map((field) => <SettingsField key={`${group.title}-${field.key}`} field={field} draft={draft} update={update} busy={busy} />)}
      {group.profile ? <StrategyProfile strategy={strategyInfo} draft={draft} /> : null}
    </div>
  </Panel>;
}

function SettingsField({ field, draft, update, busy }: { field: Field; draft: Draft; update: (key: string, value: unknown) => void; busy: boolean }) {
  const value = draft[field.key];
  const disabled = Boolean(field.disabled || busy);
  return <label className={`setting-field ${field.hint ? "has-hint" : ""} ${disabled ? "is-disabled" : ""}`}><span>{field.label}</span>{field.type === "toggle"
    ? <Toggle checked={Boolean(value)} onChange={(next) => update(field.key, next)} label={field.label} disabled={disabled} />
    : field.type === "select"
      ? <select disabled={disabled} value={String(value ?? field.options?.[0]?.value ?? "")} onChange={(event) => update(field.key, event.target.value)}>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      : <span className="input-suffix"><input
          disabled={disabled}
          type="text"
          inputMode={field.type === "number" ? "decimal" : undefined}
          value={String(value ?? "")}
          onChange={(event) => {
            if (field.type !== "number") return update(field.key, event.target.value);
            const next = numericInputValue(event.target.value);
            if (/^-?(?:\d+(?:\.\d*)?|\.\d*)?$/.test(next)) update(field.key, next);
          }}
        />{field.suffix ? <i>{field.suffix}</i> : null}</span>}
    {field.hint ? <small className="setting-hint">{field.hint}</small> : null}
  </label>;
}

function StrategyProfile({ strategy, draft }: { strategy: Record<string, unknown> | null; draft?: Record<string, unknown> }) {
  const label = String(strategy?.name || strategy?.id || "Microcap Evolve v.0");
  const version = String(strategy?.version || ".0 (Base Strat)");
  const config = recordValue(strategy?.config);
  const defaults = recordValue(strategy?.dashboardDefaults);

  const minMcap = Number(draft?.minMarketCapUsd ?? defaults.minMarketCapUsd ?? config.min_mcap_usd ?? 5000);
  const maxMcap = Number(draft?.maxMarketCapUsd ?? defaults.maxMarketCapUsd ?? config.max_mcap_usd ?? 750000);
  const minLiq = Number(draft?.liquidityThresholdUsd ?? defaults.liquidityThresholdUsd ?? config.min_liquidity_usd ?? 5000);
  const maxTop20 = Number(draft?.maxTop20HolderPercent ?? defaults.maxTop20HolderPercent ?? config.max_top20_holder_percent ?? 85);
  const maxRisk = Number(draft?.riskScoreThreshold ?? defaults.riskScoreThreshold ?? config.max_risk_score ?? 70);
  const maxRug = Number(draft?.maxRugRatioPct ?? defaults.maxRugRatioPct ?? (config.trending_max_rug_ratio ? Number(config.trending_max_rug_ratio) * 100 : 65));
  const maxBundler = Number(draft?.maxBundlerRatePct ?? defaults.maxBundlerRatePct ?? (config.trending_max_bundler_rate ? Number(config.trending_max_bundler_rate) * 100 : 65));
  const confidence = Number(draft?.entryConfidence ?? defaults.entryConfidence ?? 42);

  const sl = Number(draft?.stopLossPct ?? defaults.stopLossPct ?? config.sl_percent ?? -20);
  const tp = Number(draft?.takeProfitPct ?? defaults.takeProfitPct ?? config.tp_percent ?? 0);
  const trailingDist = Number(draft?.trailingPercent ?? defaults.trailingPercent ?? config.trailing_percent ?? 5);
  const trailingAct = Number(draft?.trailingActivationPercent ?? defaults.trailingActivationPercent ?? config.trailing_activation_percent ?? 10);
  const trailingEnabled = draft?.trailingEnabled !== undefined
    ? Boolean(draft.trailingEnabled)
    : defaults.trailingEnabled !== undefined
      ? Boolean(defaults.trailingEnabled)
      : config.trailing_enabled !== undefined
        ? Boolean(config.trailing_enabled)
        : true;

  return (
    <article className="strategy-profile">
      <div className="strategy-profile-header">
        <div>
          <b>{label}</b>
          <em>{version}</em>
        </div>
        <div className="strategy-tags">
          <span className="tag-chip badge-purple">DUMMY LOOSE SCORE</span>
          <span className="tag-chip badge-blue">RULE BASED</span>
          <span className="tag-chip badge-green">AUTO PAPER</span>
        </div>
      </div>

      <p className="strategy-desc">
        Runtime strategy &amp; filter logic aktif. Semua signal diverifikasi terhadap aturan ambang batas berikut sebelum order eksekusi.
      </p>

      <div className="strategy-section">
        <div className="strategy-section-title">
          <span>🎯 Entry &amp; Confidence Logic</span>
        </div>
        <div className="strategy-metric-grid">
          <div className="strategy-metric">
            <small>Paper Threshold</small>
            <strong className="text-cyan">{confidence}%</strong>
          </div>
          <div className="strategy-metric">
            <small>Ignore Below</small>
            <span>&lt; 20%</span>
          </div>
          <div className="strategy-metric">
            <small>Watch Level</small>
            <span>25%</span>
          </div>
          <div className="strategy-metric">
            <small>Score Mode</small>
            <span>Loose Relative</span>
          </div>
        </div>
      </div>

      <div className="strategy-section">
        <div className="strategy-section-title">
          <span>🛡️ Safety Filters &amp; Limits</span>
        </div>
        <div className="strategy-filter-list">
          <div className="filter-pill">
            <span>Market Cap:</span>
            <b>${Number(minMcap).toLocaleString()} – ${Number(maxMcap).toLocaleString()}</b>
          </div>
          <div className="filter-pill">
            <span>Min Liquidity:</span>
            <b>${Number(minLiq).toLocaleString()}</b>
          </div>
          <div className="filter-pill">
            <span>Max Top 20 Holders:</span>
            <b>{maxTop20}%</b>
          </div>
          <div className="filter-pill">
            <span>Max Risk Score:</span>
            <b>{maxRisk} / 100</b>
          </div>
          <div className="filter-pill">
            <span>Max Rug Ratio:</span>
            <b>{maxRug}%</b>
          </div>
          <div className="filter-pill">
            <span>Max Bundler Rate:</span>
            <b>{maxBundler}%</b>
          </div>
        </div>
      </div>

      <div className="strategy-section">
        <div className="strategy-section-title">
          <span>⚡ Policy Bypass &amp; Chase Rules</span>
        </div>
        <div className="policy-chips">
          <span className="policy-chip">Anti-Late Entry: <b>Disabled (Free Chase)</b></span>
          <span className="policy-chip">Anti-Pucuk Block: <b>Disabled (Free Chase)</b></span>
          <span className="policy-chip">Watch Policy Block: <b>Disabled (Free Chase)</b></span>
        </div>
      </div>

      <div className="strategy-section">
        <div className="strategy-section-title">
          <span>🏁 Exit &amp; Trailing Rules</span>
        </div>
        <div className="strategy-metric-grid">
          <div className="strategy-metric">
            <small>Stop Loss</small>
            <strong className="text-red">{sl}%</strong>
          </div>
          <div className="strategy-metric">
            <small>Take Profit</small>
            <span>{Number(tp) > 0 ? `+${tp}%` : 'Trailing Only'}</span>
          </div>
          <div className="strategy-metric">
            <small>Trailing Distance</small>
            <strong className="text-cyan">{trailingEnabled ? `${trailingDist}%` : 'Off'}</strong>
          </div>
          <div className="strategy-metric">
            <small>Trailing Trigger</small>
            <span>+{trailingAct}% Profit</span>
          </div>
        </div>
      </div>
    </article>
  );
}
