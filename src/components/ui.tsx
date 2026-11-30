import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PropsWithChildren, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, HelpCircle, LoaderCircle, Search, X } from "lucide-react";
import { isDashboardDemoMode } from "../lib/mockDashboardApi";

const HeaderStatusContext = createContext<ReactNode>(null);

export function HeaderStatusProvider({ children, status }: PropsWithChildren<{ status: ReactNode }>) {
  return <HeaderStatusContext.Provider value={status}>{children}</HeaderStatusContext.Provider>;
}

export function PageHeaderStatus() {
  return <>{useContext(HeaderStatusContext)}</>;
}

export const REDUCED_MOTION = typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Positions an absolute `.sliding-pill-indicator` behind the active button inside
 * a segmented control / tab bar using direct DOM geometry (0 extra re-renders).
 */
export function useSlidingIndicator(
  activeKey: string | number | boolean,
  activeSelector = "button.active, button.is-active",
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const readyRef = useRef(false);

  const update = useCallback(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;
    const activeEl = container.querySelector<HTMLElement>(activeSelector);
    if (!activeEl || activeEl.offsetWidth <= 0 || activeEl.offsetHeight <= 0) {
      indicator.classList.remove("is-visible");
      container.classList.remove("has-indicator-ready");
      return;
    }
    indicator.style.width = `${activeEl.offsetWidth}px`;
    indicator.style.height = `${activeEl.offsetHeight}px`;
    indicator.style.transform = `translate3d(${activeEl.offsetLeft}px, ${activeEl.offsetTop}px, 0)`;
    indicator.classList.add("is-visible");
    container.classList.add("has-indicator-ready");
    if (!readyRef.current && !REDUCED_MOTION) {
      window.requestAnimationFrame(() => {
        readyRef.current = true;
        indicatorRef.current?.classList.add("is-ready");
      });
    }
  }, [activeSelector]);

  useLayoutEffect(() => {
    update();
  }, [activeKey, update]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => update());
      ro.observe(container);
      const activeEl = container.querySelector<HTMLElement>(activeSelector);
      if (activeEl) ro.observe(activeEl);
    }
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [activeKey, activeSelector, update]);

  return { containerRef, indicatorRef };
}


/**
 * Smoothly tweens between numeric values and flashes green/red on change so
 * live PnL updates read as motion instead of teleporting digits.
 */
export function AnimatedValue({
  value,
  format,
  flash = true,
  durationMs = 650,
  className = "",
}: {
  value: number | null | undefined;
  format?: (value: number) => ReactNode;
  flash?: boolean;
  durationMs?: number;
  className?: string;
}) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [display, setDisplay] = useState(target);
  const [flashTone, setFlashTone] = useState<"" | "up" | "down">("");
  const fromRef = useRef(target);
  const frameRef = useRef<number | null>(null);
  const flashTimer = useRef<number | null>(null);

  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;

    if (flash && REDUCED_MOTION === false) {
      setFlashTone(target > from ? "up" : "down");
      if (flashTimer.current != null) window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlashTone(""), 900);
    }

    if (REDUCED_MOTION) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }

    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (target - from) * eased;
      setDisplay(progress >= 1 ? target : next);
      if (progress < 1) frameRef.current = window.requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    if (frameRef.current != null) window.cancelAnimationFrame(frameRef.current);
    frameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (frameRef.current != null) window.cancelAnimationFrame(frameRef.current);
      fromRef.current = target;
    };
  }, [target, durationMs, flash]);

  useEffect(() => () => {
    if (flashTimer.current != null) window.clearTimeout(flashTimer.current);
  }, []);

  const rendered = useMemo(() => (format ? format(display) : display.toLocaleString("en-US")), [display, format]);
  return <span className={`animated-value ${flashTone ? `value-flash-${flashTone}` : ""} ${className}`.trim()}>{rendered}</span>;
}

/** Shimmering placeholder rows shown while a table waits for its first data. */
export function Skeleton({ rows = 4, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`skeleton-group ${className}`.trim()} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-row" key={index} style={{ "--skeleton-i": index } as CSSProperties}>
          <span className="skeleton-block skeleton-avatar" />
          <span className="skeleton-block skeleton-line" style={{ width: `${68 - (index % 3) * 14}%` }} />
          <span className="skeleton-block skeleton-pill" />
        </div>
      ))}
    </div>
  );
}

export function Panel({
  children,
  className = "",
  title,
  icon,
  action,
  onClick,
}: PropsWithChildren<{ className?: string; title?: string; icon?: ReactNode; action?: ReactNode; onClick?: () => void }>) {
  return (
    <section className={`panel quantum-panel ${className}`.trim()} onClick={onClick}>
      {title ? (
        <div className="panel-heading">
          <div className="panel-title">{icon}{title}</div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function InfoPopover({ title, label = "Lihat penjelasan", children }: {
  title: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const positionPopover = () => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportWidth = viewport?.width ?? window.innerWidth;
    const viewportHeight = viewport?.height ?? window.innerHeight;
    const width = Math.min(340, viewportWidth - 24);
    const popoverHeight = Math.min(popoverRef.current?.offsetHeight || 260, viewportHeight - 24);
    const spaceRight = viewportWidth - rect.right - 12;
    const spaceLeft = rect.left - 12;
    const placeRight = spaceRight >= width || spaceRight >= spaceLeft;
    const preferredLeft = placeRight ? rect.right + 8 : rect.left - width - 8;
    const left = Math.max(12, Math.min(preferredLeft, viewportWidth - width - 12));
    const below = rect.bottom + 9;
    const top = below + popoverHeight <= viewportHeight
      ? below
      : Math.max(12, rect.top - popoverHeight - 9);
    setPosition({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    positionPopover();
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (anchorRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", positionPopover);
    window.addEventListener("scroll", positionPopover, true);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      window.removeEventListener("resize", positionPopover);
      window.removeEventListener("scroll", positionPopover, true);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [open]);

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="blacklist-info-trigger"
        aria-label={label}
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
      >
        <HelpCircle />
      </button>
      {open ? createPortal(
        <div
          ref={popoverRef}
          className="blacklist-info-popover"
          role="dialog"
          aria-label={title}
          style={{ top: position.top, left: position.left }}
        >
          <header>
            <div><HelpCircle /><b>{title}</b></div>
            <button type="button" aria-label="Tutup penjelasan" onClick={() => setOpen(false)}><X /></button>
          </header>
          <div className="blacklist-info-content">{children}</div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}

export function StatCard({
  icon,
  label,
  value,
  detail,
  aside,
  tone = "cyan",
  spark,
  sparkVariant = "area",
  className = "",
  onClick,
}: {
  icon: ReactNode;
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  aside?: ReactNode;
  tone?: "cyan" | "green" | "violet" | "amber" | "red";
  spark?: number[];
  sparkVariant?: "area" | "bars";
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Panel className={`stat-card tone-${tone} ${className}`.trim()} onClick={onClick}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-body">
        <span className="eyebrow">{label}</span>
        <strong>{value}</strong>
        {detail ? <small>{detail}</small> : null}
      </div>
      {aside ? <div className="stat-aside">{aside}</div> : null}
      {spark ? <Sparkline values={spark} variant={sparkVariant} /> : null}
    </Panel>
  );
}

function buildSmoothSparkPaths(
  pts: Array<{ x: number; y: number }>,
  baselineY: number,
  minY: number,
  maxY: number,
) {
  const n = pts.length;
  if (n === 0) return { strokePath: "", areaPath: "" };
  if (n === 1) {
    const p = pts[0];
    const strokePath = `M ${p.x.toFixed(2)},${p.y.toFixed(2)} L ${(p.x + 1).toFixed(2)},${p.y.toFixed(2)}`;
    return { strokePath, areaPath: `${strokePath} L ${(p.x + 1).toFixed(2)},${baselineY.toFixed(2)} L ${p.x.toFixed(2)},${baselineY.toFixed(2)} Z` };
  }
  const slopes: number[] = new Array(n).fill(0);
  const segs: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = pts[i + 1].x - pts[i].x || 1;
    segs.push((pts[i + 1].y - pts[i].y) / dx);
  }
  slopes[0] = segs[0];
  slopes[n - 1] = segs[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (segs[i - 1] * segs[i] <= 0) {
      slopes[i] = 0;
    } else {
      const avg = (segs[i - 1] + segs[i]) / 2;
      const limit = 2.5 * Math.min(Math.abs(segs[i - 1]), Math.abs(segs[i]));
      slopes[i] = Math.max(-limit, Math.min(limit, avg));
    }
  }
  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let strokePath = `M ${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const third = (p1.x - p0.x) / 3;
    const c1x = p0.x + third;
    const c1y = clampY(p0.y + slopes[i] * third);
    const c2x = p1.x - third;
    const c2y = clampY(p1.y - slopes[i + 1] * third);
    strokePath += ` C ${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p1.x.toFixed(2)},${p1.y.toFixed(2)}`;
  }
  const last = pts[n - 1];
  const first = pts[0];
  const areaPath = `${strokePath} L ${last.x.toFixed(2)},${baselineY.toFixed(2)} L ${first.x.toFixed(2)},${baselineY.toFixed(2)} Z`;
  return { strokePath, areaPath };
}

export function Sparkline({
  values,
  height = 32,
  variant = "area",
}: {
  values: number[];
  height?: number;
  variant?: "area" | "bars";
}) {
  const uid = useId().replace(/:/g, "");
  const w = 240;
  const padX = 4;

  if (variant === "bars") {
    const clean = (values.length ? values : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).slice(-12);
    const padded = clean.length >= 6 ? clean : [...new Array(6 - clean.length).fill(0), ...clean];
    const maxVal = Math.max(...padded.map((v) => Math.max(0, v)), 1);
    const baselineY = height - 2;
    const maxH = height - 6;
    const innerW = w - padX * 2;
    const step = innerW / padded.length;
    const barW = Math.max(5, Math.min(13, step * 0.58));
    const gradId = `spb-${uid}`;
    return (
      <svg className="sparkline sparkline-bars" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.28" />
          </linearGradient>
        </defs>
        <line x1={padX} y1={baselineY + 0.5} x2={w - padX} y2={baselineY + 0.5} className="sparkline-guide" />
        {padded.map((raw, i) => {
          const val = Math.max(0, Number.isFinite(raw) ? raw : 0);
          const isLast = i === padded.length - 1;
          const bh = val <= 0 ? 3 : Math.max(6, (val / maxVal) * maxH);
          const x = padX + i * step + (step - barW) / 2;
          const y = baselineY - bh;
          return (
            <rect
              key={i}
              x={x.toFixed(2)}
              y={y.toFixed(2)}
              width={barW.toFixed(2)}
              height={bh.toFixed(2)}
              rx="3"
              fill={val <= 0 ? "currentColor" : `url(#${gradId})`}
              fillOpacity={val <= 0 ? (isLast ? 0.35 : 0.18) : (isLast ? 1 : 0.72)}
              className="sparkline-bar"
            />
          );
        })}
      </svg>
    );
  }

  const raw = values.filter((v) => Number.isFinite(v));
  const safe = raw.length >= 2 ? raw : raw.length === 1 ? [raw[0], raw[0]] : [0, 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const isFlat = Math.abs(max - min) < 1e-9;
  const padTop = 5;
  const padBottom = 3;
  const baselineY = height - padBottom;
  const midY = (padTop + baselineY) / 2;

  const pts = safe.map((value, index) => {
    const x = padX + (index / (safe.length - 1)) * (w - padX * 2);
    const y = isFlat
      ? midY
      : baselineY - 2 - ((value - min) / (max - min)) * (baselineY - padTop - 4);
    return { x, y };
  });

  const { strokePath, areaPath } = buildSmoothSparkPaths(pts, baselineY, padTop - 2, baselineY);
  const last = pts[pts.length - 1];
  const gradId = `spa-${uid}`;

  return (
    <svg className="sparkline sparkline-area-svg" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.32" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <line x1={padX} y1={midY.toFixed(2)} x2={w - padX} y2={midY.toFixed(2)} className="sparkline-guide" strokeDasharray="2 3" />
      <path d={areaPath} fill={`url(#${gradId})`} className="sparkline-area" />
      <path d={strokePath} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className="sparkline-stroke" />
      <circle cx={last.x.toFixed(2)} cy={last.y.toFixed(2)} r="5" fill="currentColor" className="sparkline-halo" />
      <circle cx={last.x.toFixed(2)} cy={last.y.toFixed(2)} r="2.5" fill="currentColor" className="sparkline-dot" />
    </svg>
  );
}

export function Badge({ children, tone = "neutral", className = "" }: PropsWithChildren<{ tone?: string; className?: string }>) {
  return <span className={`badge badge-${tone} ${className}`.trim()}>{children}</span>;
}

export function SearchBox({ value, onChange, placeholder = "Search…" }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="search-box">
      <Search size={15} />
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}

export function EmptyState({ loading, title = "No data yet", detail }: { loading?: boolean; title?: string; detail?: string }) {
  return (
    <div className="empty-state">
      {loading ? <LoaderCircle className="spin" size={24} /> : <AlertCircle size={24} />}
      <strong>{loading ? "Loading dashboard data" : title}</strong>
      <span>{loading ? "Connecting to Charon API…" : detail || "Data will appear when Charon starts reporting."}</span>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" className={`toggle ${checked ? "on" : ""}`} onClick={() => onChange(!checked)} aria-label={label} aria-pressed={checked} disabled={disabled}>
      <span>{checked ? <Check size={11} /> : null}</span>
    </button>
  );
}

export function ProgressBar({ value, tone = "cyan" }: { value: number; tone?: string }) {
  return (
    <div className={`progress progress-${tone}`}>
      <span style={{ "--progress": `${Math.max(0, Math.min(100, value))}%` } as CSSProperties} />
    </div>
  );
}

const SOLANA_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function TokenMark({ name, logo, seed, mint }: {
  name: string;
  logo?: string | null;
  seed?: string | null;
  mint?: string | null;
}) {
  const initial = (name || "?").replace(/[^a-z0-9]/gi, "").slice(0, 1).toUpperCase() || "?";
  const tokenSeed = seed || mint || name || "token";
  let hash = 0;
  for (let index = 0; index < tokenSeed.length; index += 1) {
    hash = ((hash << 5) - hash + tokenSeed.charCodeAt(index)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  const avatarStyle = {
    "--token-hue": hue,
    "--token-hue-alt": (hue + 72 + Math.abs(hash % 83)) % 360,
  } as CSSProperties;

  const resolvedLogo = useMemo(() => {
    const raw = typeof logo === "string" ? logo.trim() : "";
    if (raw && (/^(\/|data:image\/)/i.test(raw) || isDashboardDemoMode())) return raw;
    const cleanMint = typeof mint === "string" ? mint.trim() : "";
    if (!isDashboardDemoMode() && SOLANA_MINT_RE.test(cleanMint)) {
      return `/api/charon/token-logo?mint=${encodeURIComponent(cleanMint)}`;
    }
    return null;
  }, [logo, mint]);

  return (
    <span className="token-mark" style={avatarStyle} title={`${name} token`}>
      <i aria-hidden="true" />
      <b>{initial}</b>
      {resolvedLogo ? (
        <img
          key={resolvedLogo}
          src={resolvedLogo}
          alt={`${name} logo`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(event) => { event.currentTarget.style.display = "none"; }}
        />
      ) : null}
    </span>
  );
}

export function PageIntro({ kicker = "AUTONOMOUS TRADING AGENT", title, description, actions }: { kicker?: string; title: string; description: string; actions?: ReactNode }) {
  return (
    <header className="page-intro page-header-card">
      <div className="page-intro-heading">
        <div>
          <span className="kicker">{kicker}</span>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {actions ? <div className="intro-actions">{actions}</div> : null}
      </div>
      <PageHeaderStatus />
    </header>
  );
}

export function Button({ children, tone = "default", className = "", ...props }: PropsWithChildren<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: string }>) {
  return <button className={`button button-${tone} ${className}`} {...props}>{children}</button>;
}
