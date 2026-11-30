import { useCallback, useEffect, useState } from "react";
import {
  applyThemeToDocument,
  computeNextToggleTheme,
  DARK_MEDIA_QUERY,
  getSystemPrefersDark,
  readStoredThemePreference,
  resolveTheme,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  transitionTheme,
  type ResolvedTheme,
  type ThemeOrigin,
  type ThemePreference,
} from "./theme";

export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>(() => readStoredThemePreference());
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(readStoredThemePreference(), getSystemPrefersDark()),
  );

  useEffect(() => {
    const currentPref = readStoredThemePreference();
    const currentResolved = applyThemeToDocument(currentPref);
    setPreference(currentPref);
    setResolved(currentResolved);

    const handleThemeEvent = () => {
      const nextPref = readStoredThemePreference();
      setPreference(nextPref);
      setResolved(resolveTheme(nextPref, getSystemPrefersDark()));
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key && event.key !== THEME_STORAGE_KEY) return;
      const nextPref = readStoredThemePreference();
      const nextResolved = applyThemeToDocument(nextPref);
      setPreference(nextPref);
      setResolved(nextResolved);
    };

    const mql = typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(DARK_MEDIA_QUERY)
      : null;

    const handleMediaChange = () => {
      const activePref = readStoredThemePreference();
      if (activePref === "system") {
        const nextResolved = transitionTheme("system");
        setPreference("system");
        setResolved(nextResolved);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    window.addEventListener("storage", handleStorage);
    if (mql) {
      if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", handleMediaChange);
      } else if (typeof mql.addListener === "function") {
        mql.addListener(handleMediaChange);
      }
    }

    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
      window.removeEventListener("storage", handleStorage);
      if (mql) {
        if (typeof mql.removeEventListener === "function") {
          mql.removeEventListener("change", handleMediaChange);
        } else if (typeof mql.removeListener === "function") {
          mql.removeListener(handleMediaChange);
        }
      }
    };
  }, []);

  const setTheme = useCallback((nextPref: ThemePreference, origin?: ThemeOrigin) => {
    const nextResolved = transitionTheme(nextPref, origin);
    setPreference(nextPref);
    setResolved(nextResolved);
  }, []);

  const toggleTheme = useCallback((origin?: ThemeOrigin) => {
    const currentResolved = resolveTheme(readStoredThemePreference(), getSystemPrefersDark());
    const nextPref = computeNextToggleTheme(currentResolved);
    const nextResolved = transitionTheme(nextPref, origin);
    setPreference(nextPref);
    setResolved(nextResolved);
  }, []);

  return { preference, resolved, setTheme, toggleTheme };
}
