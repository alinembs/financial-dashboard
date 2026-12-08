import { useEffect, useState } from "react";

export type AppTheme = "dark" | "light";

const STORAGE_KEY = "app_theme";
const EVENT_NAME = "app-theme-change";

export function getStoredTheme(): AppTheme {
  if (typeof window === "undefined") return "dark";
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === "light" ? "light" : "dark";
}

export function applyTheme(theme: AppTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", theme === "light" ? "#F4F1EA" : "#0D0D0D");
  }
}

export function setAppTheme(theme: AppTheme): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, theme);
    applyTheme(theme);
    window.dispatchEvent(new CustomEvent<AppTheme>(EVENT_NAME, { detail: theme }));
  }
}

export function toggleAppTheme(): AppTheme {
  const next: AppTheme = getStoredTheme() === "dark" ? "light" : "dark";
  setAppTheme(next);
  return next;
}

export function useAppTheme(): [AppTheme, (t: AppTheme) => void, () => void] {
  const [theme, setThemeState] = useState<AppTheme>(() => getStoredTheme());

  useEffect(() => {
    const current = getStoredTheme();
    applyTheme(current);
    setThemeState(current);

    const onCustom = (e: Event) => {
      const next = (e as CustomEvent<AppTheme>).detail;
      if (next === "dark" || next === "light") setThemeState(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next = getStoredTheme();
        applyTheme(next);
        setThemeState(next);
      }
    };
    window.addEventListener(EVENT_NAME, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT_NAME, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return [theme, setAppTheme, () => toggleAppTheme()];
}
