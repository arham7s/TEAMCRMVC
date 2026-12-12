import type { ThemePref } from "../domain/types";

/** Each person's theme lives on their own device so one person's dark mode doesn't change it for the team. */
export type LocalTheme = { theme: ThemePref; lightTheme?: string; darkTheme?: string };
const KEY = "dealdesk.theme";
export function readLocalTheme(): LocalTheme | null {
  try { const raw = localStorage.getItem(KEY); return raw && raw.startsWith("{") ? (JSON.parse(raw) as LocalTheme) : null; } catch { return null; }
}
export function writeLocalTheme(t: LocalTheme) {
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* ignore */ }
}
