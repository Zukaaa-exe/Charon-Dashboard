import { Coins } from "lucide-react";
import { useFiatCurrency } from "../lib/useFiatCurrency";

export function FiatCurrencyToggle({
  variant = "pill",
  className = "",
}: {
  variant?: "pill" | "compact";
  className?: string;
}) {
  const { fiatCurrency, isIdr, toggleFiatCurrency } = useFiatCurrency();
  const label = fiatCurrency.toUpperCase();
  const tooltip = isIdr
    ? "Mata uang fiat: IDR (klik untuk ganti ke USD)"
    : "Mata uang fiat: USD (klik untuk ganti ke IDR)";

  if (variant === "compact") {
    return (
      <button
        type="button"
        className={`mobile-fiat-btn ${isIdr ? "is-idr" : ""} ${className}`.trim()}
        onClick={toggleFiatCurrency}
        aria-pressed={isIdr}
        aria-label={`Fiat currency ${label}`}
        title={tooltip}
      >
        {label}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`fiat-toggle-btn ${isIdr ? "is-idr" : ""} ${className}`.trim()}
      onClick={toggleFiatCurrency}
      aria-pressed={isIdr}
      aria-label={`Fiat currency ${label}`}
      title={tooltip}
    >
      <Coins size={12} />
      <span>{label}</span>
    </button>
  );
}
