"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  mounted: boolean;
  setTheme: (next: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = "autosprayer-theme";
const listeners = new Set<() => void>();

function emitThemeChange() {
  for (const l of listeners) l();
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Storage blocked
  }
  return "system";
}

function getResolvedSnapshot(): ResolvedTheme {
  const pref = getStoredPreference();
  return pref === "system" ? getSystemTheme() : pref;
}

function subscribeTheme(cb: () => void) {
  listeners.add(cb);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", cb);
    window.removeEventListener("storage", onStorage);
  };
}

function applyThemeToDom(pref: ThemePreference) {
  const root = document.documentElement;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );

  if (pref === "system") {
    root.removeAttribute("data-theme");
    if (meta) meta.content = "light dark";
  } else {
    root.setAttribute("data-theme", pref);
    if (meta) meta.content = pref;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = useSyncExternalStore<ThemePreference>(
    subscribeTheme,
    getStoredPreference,
    () => "system"
  );
  const resolved = useSyncExternalStore<ResolvedTheme>(
    subscribeTheme,
    getResolvedSnapshot,
    () => "light"
  );
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    applyThemeToDom(preference);
  }, [preference]);

  const setTheme = useCallback((next: ThemePreference) => {
    applyThemeToDom(next);
    try {
      if (next === "system") {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage errors
    }
    emitThemeChange();
  }, []);

  // Two-state toggle per Modern Web Guidance: revert to system when target matches OS
  const toggleTheme = useCallback(() => {
    const sys = getSystemTheme();
    const current = getResolvedSnapshot();
    const target: ResolvedTheme = current === "dark" ? "light" : "dark";
    if (target === sys) {
      setTheme("system");
    } else {
      setTheme(target);
    }
  }, [setTheme]);

  return (
    <ThemeContext.Provider
      value={{ preference, resolved, mounted, setTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return ctx;
}
