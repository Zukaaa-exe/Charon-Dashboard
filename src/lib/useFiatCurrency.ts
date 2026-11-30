import { useCallback, useEffect, useState } from "react";
import {
  applyFiatCurrencyToDocument,
  FIAT_CURRENCY_CHANGE_EVENT,
  FIAT_CURRENCY_STORAGE_KEY,
  normalizeFiatCurrency,
  readStoredFiatCurrency,
  setFiatCurrencyPreference,
  toggleFiatCurrencyPreference,
  type FiatCurrency,
} from "./currency";

export function useFiatCurrency() {
  const [fiatCurrency, setState] = useState<FiatCurrency>(() => readStoredFiatCurrency());

  useEffect(() => {
    applyFiatCurrencyToDocument(fiatCurrency);
  }, [fiatCurrency]);

  useEffect(() => {
    const sync = () => {
      setState(readStoredFiatCurrency());
    };
    const handleCustom = (event: Event) => {
      const detail = (event as CustomEvent<{ currency?: FiatCurrency }>).detail;
      if (detail?.currency) {
        setState(normalizeFiatCurrency(detail.currency));
      } else {
        sync();
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === FIAT_CURRENCY_STORAGE_KEY) {
        sync();
      }
    };
    window.addEventListener(FIAT_CURRENCY_CHANGE_EVENT, handleCustom as EventListener);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(FIAT_CURRENCY_CHANGE_EVENT, handleCustom as EventListener);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const setFiatCurrency = useCallback((next: FiatCurrency) => {
    const updated = setFiatCurrencyPreference(next);
    setState(updated);
  }, []);

  const toggleFiatCurrency = useCallback(() => {
    const updated = toggleFiatCurrencyPreference();
    setState(updated);
  }, []);

  return {
    fiatCurrency,
    setFiatCurrency,
    toggleFiatCurrency,
    isIdr: fiatCurrency === "idr",
  };
}
