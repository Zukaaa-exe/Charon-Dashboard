import { useCallback, useEffect, useState } from "react";
import {
  applyHidePnlToDocument,
  HIDE_PNL_CHANGE_EVENT,
  HIDE_PNL_STORAGE_KEY,
  readStoredHidePnl,
  setHidePnlPreference,
  toggleHidePnlPreference,
} from "./privacy";

export function useHidePnl() {
  const [hidePnl, setHidePnlState] = useState<boolean>(() => readStoredHidePnl());

  useEffect(() => {
    const sync = () => {
      const current = readStoredHidePnl();
      applyHidePnlToDocument(current);
      setHidePnlState(current);
    };

    sync();

    const handleCustomEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ hidden?: boolean }>).detail;
      const next = typeof detail?.hidden === "boolean" ? detail.hidden : readStoredHidePnl();
      applyHidePnlToDocument(next);
      setHidePnlState(next);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === HIDE_PNL_STORAGE_KEY) {
        sync();
      }
    };

    window.addEventListener(HIDE_PNL_CHANGE_EVENT, handleCustomEvent);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(HIDE_PNL_CHANGE_EVENT, handleCustomEvent);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const setHidePnl = useCallback((next: boolean) => {
    const applied = setHidePnlPreference(next);
    setHidePnlState(applied);
  }, []);

  const toggleHidePnl = useCallback(() => {
    const applied = toggleHidePnlPreference();
    setHidePnlState(applied);
  }, []);

  return { hidePnl, setHidePnl, toggleHidePnl };
}
