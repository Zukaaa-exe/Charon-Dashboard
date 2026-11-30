export const THEME_STORAGE_KEY = "charon_theme";
export const THEME_CHANGE_EVENT = "charon:theme-change";
export const DARK_THEME_COLOR = "#0E1117";
export const LIGHT_THEME_COLOR = "#FFFFFF";
export const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type ThemeOrigin = { x: number; y: number };

type StorageReader = Pick<Storage, "getItem">;
type StorageWriter = Pick<Storage, "setItem">;

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
}

interface ViewTransitionDocument {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
}

let clearTransitionTimer: number | null = null;
let clearFallbackWaveTimer: number | null = null;
let activeViewTransition: ViewTransitionLike | null = null;

export function normalizeThemePreference(raw: unknown): ThemePreference {
  return raw === "light" || raw === "dark" || raw === "system" ? raw : "system";
}

export function resolveTheme(pref: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return systemPrefersDark ? "dark" : "light";
}

export function computeNextToggleTheme(currentResolved: ResolvedTheme): "light" | "dark" {
  return currentResolved === "dark" ? "light" : "dark";
}

export function readStoredThemePreference(storage?: StorageReader | null): ThemePreference {
  try {
    const store = storage === undefined ? (typeof localStorage !== "undefined" ? localStorage : null) : storage;
    return normalizeThemePreference(store?.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function writeStoredThemePreference(pref: ThemePreference, storage?: StorageWriter | null): void {
  try {
    const store = storage === undefined ? (typeof localStorage !== "undefined" ? localStorage : null) : storage;
    store?.setItem(THEME_STORAGE_KEY, normalizeThemePreference(pref));
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function getSystemPrefersDark(): boolean {
  try {
    return typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia(DARK_MEDIA_QUERY).matches;
  } catch {
    return false;
  }
}

export function getReducedMotionPreference(): boolean {
  try {
    return typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia(REDUCED_MOTION_QUERY).matches;
  } catch {
    return false;
  }
}

export function applyThemeToDocument(
  pref: ThemePreference,
  doc?: Document | null,
  systemPrefersDark?: boolean,
): ResolvedTheme {
  const normalized = normalizeThemePreference(pref);
  const sysDark = systemPrefersDark === undefined ? getSystemPrefersDark() : Boolean(systemPrefersDark);
  const resolved = resolveTheme(normalized, sysDark);
  const targetDoc = doc === undefined ? (typeof document !== "undefined" ? document : null) : doc;

  if (targetDoc) {
    const root = targetDoc.documentElement;
    if (root) {
      root.dataset.themePref = normalized;
      root.dataset.theme = resolved;
      root.style.colorScheme = resolved;
    }
    const meta = targetDoc.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", resolved === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
    }
  }

  return resolved;
}

function emitThemeChange(preference: ThemePreference, resolved: ResolvedTheme): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { preference, resolved } }));
  } catch {}
}

function cleanupWaveArtifacts(root: HTMLElement): void {
  if (typeof document !== "undefined") {
    for (const el of document.querySelectorAll(".theme-wave-layer")) {
      el.remove();
    }
  }
  root.classList.remove("theme-view-transition", "theme-wave-to-dark", "theme-wave-to-light");
}

function applyWithCssFade(pref: ThemePreference, nextResolved: ResolvedTheme): ResolvedTheme {
  if (typeof document === "undefined") {
    return applyThemeToDocument(pref, null);
  }
  const root = document.documentElement;
  if (clearTransitionTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(clearTransitionTimer);
    clearTransitionTimer = null;
  }
  if (clearFallbackWaveTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(clearFallbackWaveTimer);
    clearFallbackWaveTimer = null;
  }
  cleanupWaveArtifacts(root);
  root.classList.add("theme-transitioning");
  // Flush styles before flipping dataset.theme so CSS property transitions interpolate cleanly.
  void root.offsetWidth;
  const resolved = applyThemeToDocument(pref, document);
  emitThemeChange(pref, resolved);

  let waveEl: HTMLDivElement | null = null;
  if (document.body) {
    waveEl = document.createElement("div");
    waveEl.className = `theme-wave-layer ${nextResolved === "dark" ? "is-to-dark is-fallback-to-dark" : "is-to-light is-fallback-to-light"}`;
    waveEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(waveEl);
  }

  if (typeof window !== "undefined") {
    clearTransitionTimer = window.setTimeout(() => {
      root.classList.remove("theme-transitioning");
      clearTransitionTimer = null;
    }, 840);
    clearFallbackWaveTimer = window.setTimeout(() => {
      waveEl?.remove();
      clearFallbackWaveTimer = null;
    }, 1100);
  }
  return resolved;
}

export function transitionTheme(nextPref: ThemePreference, _origin?: ThemeOrigin): ResolvedTheme {
  const normalized = normalizeThemePreference(nextPref);
  writeStoredThemePreference(normalized);

  if (typeof document === "undefined" || typeof window === "undefined") {
    return applyThemeToDocument(normalized, null);
  }

  const root = document.documentElement;
  const prevResolved: ResolvedTheme = root.dataset.theme === "dark" ? "dark" : "light";
  const nextResolved = resolveTheme(normalized, getSystemPrefersDark());
  const reducedMotion = getReducedMotionPreference();

  if (reducedMotion || nextResolved === prevResolved) {
    const resolved = applyThemeToDocument(normalized, document);
    emitThemeChange(normalized, resolved);
    return resolved;
  }

  const vtDoc = document as unknown as ViewTransitionDocument;
  if (typeof vtDoc.startViewTransition === "function") {
    try {
      activeViewTransition?.skipTransition?.();
      root.classList.remove("theme-transitioning");
      cleanupWaveArtifacts(root);
      root.classList.add(
        "theme-view-transition",
        nextResolved === "dark" ? "theme-wave-to-dark" : "theme-wave-to-light",
      );

      let resolved: ResolvedTheme = nextResolved;
      let waveEl: HTMLDivElement | null = null;
      const vt = vtDoc.startViewTransition(() => {
        resolved = applyThemeToDocument(normalized, document);
        emitThemeChange(normalized, resolved);
        if (document.body) {
          waveEl = document.createElement("div");
          waveEl.className = `theme-wave-layer ${resolved === "dark" ? "is-to-dark" : "is-to-light"}`;
          waveEl.setAttribute("aria-hidden", "true");
          document.body.appendChild(waveEl);
        }
      });
      activeViewTransition = vt;

      vt.ready.catch(() => {});

      vt.finished
        .catch(() => {})
        .finally(() => {
          waveEl?.remove();
          if (activeViewTransition === vt) {
            activeViewTransition = null;
            cleanupWaveArtifacts(root);
          }
        });

      return resolved;
    } catch {
      cleanupWaveArtifacts(root);
    }
  }

  return applyWithCssFade(normalized, nextResolved);
}
