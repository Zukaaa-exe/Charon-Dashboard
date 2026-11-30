import type { MouseEvent } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../lib/useTheme";
import { useSlidingIndicator } from "./ui";
import type { ThemeOrigin, ThemePreference } from "../lib/theme";

function getClickOrigin(event: MouseEvent<HTMLElement>): ThemeOrigin | undefined {
  if (typeof window === "undefined") return undefined;
  if (event.clientX > 0 || event.clientY > 0) {
    return { x: event.clientX, y: event.clientY };
  }
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

export function ThemeToggle({
  variant = "pill",
  className = "",
}: {
  variant?: "pill" | "icon" | "segmented";
  className?: string;
}) {
  const { preference, resolved, setTheme, toggleTheme } = useTheme();
  const { containerRef: segRef, indicatorRef: segIndicatorRef } = useSlidingIndicator(preference, "button.is-active");
  const isDark = resolved === "dark";
  const nextLabel = isDark ? "Light" : "Dark";

  if (variant === "segmented") {
    const options: Array<{ id: ThemePreference; label: string; icon: typeof Sun; title: string }> = [
      { id: "system", label: "Auto", icon: Monitor, title: "Ikuti tema sistem / OS" },
      { id: "light", label: "Light", icon: Sun, title: "Mode Terang (Grass)" },
      { id: "dark", label: "Dark", icon: Moon, title: "Mode Gelap (Midnight Grass)" },
    ];
    return (
      <div ref={segRef} className={`theme-segmented has-sliding-pill ${className}`.trim()} role="group" aria-label="Pilihan tema tampilan">
        <span ref={segIndicatorRef} className="sliding-pill-indicator" aria-hidden="true" />
        {options.map(({ id, label, icon: Icon, title }) => {
          const active = preference === id;
          return (
            <button
              key={id}
              type="button"
              className={`theme-seg-btn ${active ? "is-active" : ""}`}
              aria-pressed={active}
              title={title}
              onClick={(e) => setTheme(id, getClickOrigin(e))}
            >
              <Icon size={12} strokeWidth={2.2} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === "icon") {
    return (
      <button
        type="button"
        className={`mobile-theme-btn ${isDark ? "is-dark" : "is-light"} ${className}`.trim()}
        onClick={(e) => toggleTheme(getClickOrigin(e))}
        title={isDark ? `Mode Gelap (${preference === "system" ? "Auto" : "Manual"}) — klik ke Light` : `Mode Terang (${preference === "system" ? "Auto" : "Manual"}) — klik ke Dark`}
        aria-label={`Tema saat ini ${isDark ? "Gelap" : "Terang"}. Ganti ke ${nextLabel}`}
      >
        <span className="theme-icon-swap" aria-hidden="true">
          {isDark ? <Moon size={15} strokeWidth={2.1} /> : <Sun size={15} strokeWidth={2.1} />}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`theme-toggle-btn ${isDark ? "is-dark" : "is-light"} ${className}`.trim()}
      onClick={(e) => toggleTheme(getClickOrigin(e))}
      title={isDark ? `Midnight Grass aktif (${preference === "system" ? "Auto OS" : "Manual"}) — klik untuk Light` : `Grass Light aktif (${preference === "system" ? "Auto OS" : "Manual"}) — klik untuk Dark`}
      aria-label={`Tema saat ini ${isDark ? "Dark" : "Light"}. Klik untuk ubah ke ${nextLabel}`}
    >
      <span className="theme-icon-swap" aria-hidden="true">
        {isDark ? <Moon size={13} strokeWidth={2.2} /> : <Sun size={13} strokeWidth={2.2} />}
      </span>
      <span className="theme-toggle-label">{isDark ? "Dark" : "Light"}</span>
    </button>
  );
}
