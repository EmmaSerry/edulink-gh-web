/**
 * Light/dark mode - a per-device UI preference stored in localStorage and
 * applied with Bootstrap 5.3's `data-bs-theme` attribute on <html>.
 * Night (black liquid glass) is the default; day mode stays available.
 *
 * A floating toggle is rendered here so it exists on EVERY screen (home,
 * sign-in, registration). Signed-in screens already have the toggle in the
 * top bar, so the floating one hides itself there (see liquid-black.css).
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import "@styles/light-contrast.css";
import "@styles/liquid-black.css";
import { initFx } from "@/lib/fx";
import { ThemeToggle } from "@components/ThemeToggle";

export type ThemeMode = "light" | "dark";
// v2: everyone starts on the new black look once; their choice is remembered from then on.
const STORAGE_KEY = "edulink-gh.theme.v2";

interface ThemeContextValue {
  mode: ThemeMode;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(() => (localStorage.getItem(STORAGE_KEY) as ThemeMode) || "dark");

  useEffect(() => {
    document.documentElement.setAttribute("data-bs-theme", mode);
    localStorage.setItem(STORAGE_KEY, mode);
  }, [mode]);

  useEffect(() => initFx(), []);

  const toggle = () => setMode((m) => (m === "light" ? "dark" : "light"));

  return (
    <ThemeContext.Provider value={{ mode, toggle }}>
      {children}
      <div className="theme-fab-squash no-print">
        <ThemeToggle />
      </div>
    </ThemeContext.Provider>
  );
}

export function useThemeMode(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useThemeMode must be used within a ThemeProvider");
  return ctx;
}
