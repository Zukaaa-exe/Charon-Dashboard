import { Eye, EyeOff } from "lucide-react";
import { useHidePnl } from "../lib/useHidePnl";

export function HidePnlToggle({
  variant = "pill",
  className = "",
}: {
  variant?: "pill" | "icon";
  className?: string;
}) {
  const { hidePnl, toggleHidePnl } = useHidePnl();
  const label = hidePnl ? "Show PnL" : "Hide PnL";
  const tooltip = hidePnl ? "Tampilkan nominal SOL & USD/IDR" : "Sembunyikan semua nominal SOL & USD/IDR (hanya %)";

  if (variant === "icon") {
    return (
      <button
        type="button"
        className={`mobile-hide-pnl-btn ${hidePnl ? "is-hidden" : ""} ${className}`.trim()}
        onClick={toggleHidePnl}
        aria-pressed={hidePnl}
        aria-label={label}
        title={tooltip}
      >
        {hidePnl ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`hide-pnl-toggle-btn ${hidePnl ? "is-hidden" : ""} ${className}`.trim()}
      onClick={toggleHidePnl}
      aria-pressed={hidePnl}
      aria-label={label}
      title={tooltip}
    >
      {hidePnl ? <EyeOff size={13} /> : <Eye size={13} />}
      <span>{label}</span>
    </button>
  );
}
