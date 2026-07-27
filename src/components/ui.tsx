import { useEffect, useMemo, useRef, useState, type CSSProperties, type PropsWithChildren, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, HelpCircle, LoaderCircle, Search, X } from "lucide-react";

export const REDUCED_MOTION = typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
}: PropsWithChildren<{ className?: string; title?: string; icon?: ReactNode; action?: ReactNode }>) {
  return (
    <section className={`panel ${className}`}>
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
    const width = Math.min(340, window.innerWidth - 24);
    const popoverHeight = Math.min(popoverRef.current?.offsetHeight || 260, window.innerHeight - 24);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    const below = rect.bottom + 9;
    const top = below + popoverHeight <= window.innerHeight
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
  tone = "cyan",
  spark,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  tone?: "cyan" | "green" | "violet" | "amber" | "red";
  spark?: number[];
}) {
  return (
    <Panel className={`stat-card tone-${tone}`}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-body">
        <span className="eyebrow">{label}</span>
        <strong>{value}</strong>
        {detail ? <small>{detail}</small> : null}
      </div>
      {spark ? <Sparkline values={spark} /> : null}
    </Panel>
  );
}

export function Sparkline({ values, height = 36 }: { values: number[]; height?: number }) {
  const safe = values.length > 1 ? values : [0, 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const spread = max - min || 1;
  const points = safe.map((value, index) => {
    const x = (index / (safe.length - 1)) * 100;
    const y = height - 4 - ((value - min) / spread) * (height - 8);
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg className="sparkline" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Badge({ children, tone = "neutral" }: PropsWithChildren<{ tone?: string }>) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Metric({ label, value, accent }: { label: string; value: ReactNode; accent?: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong className={accent ? `text-${accent}` : ""}>{value}</strong>
    </div>
  );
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

  return (
    <span className="token-mark" style={avatarStyle} title={`${name} token`}>
      <i aria-hidden="true" />
      <b>{initial}</b>
      {logo ? (
        <img
          key={logo}
          src={logo}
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
    <header className="page-intro">
      <div>
        <span className="kicker">{kicker}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="intro-actions">{actions}</div> : null}
    </header>
  );
}

export function Button({ children, tone = "default", className = "", ...props }: PropsWithChildren<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: string }>) {
  return <button className={`button button-${tone} ${className}`} {...props}>{children}</button>;
}
