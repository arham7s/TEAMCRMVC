/**
 * NEW: colour themes from the Deal Desk playbook (§4.2). Each theme is four base
 * colours (background, panel, text, accent); every other token is derived here so
 * one function keeps all themes consistent. Status colours (good/warn/bad/info)
 * are NOT themed — they stay fixed per light/dark mode in styles.css.
 * Derived text and accent colours are nudged until they meet WCAG AA (4.5:1).
 */
export type PaletteMode = "light" | "dark";
export interface Palette { id: string; name: string; mode: PaletteMode; feel: string; bg: string; panel: string; text: string; accent: string }

export const PALETTES: Palette[] = [
  { id: "lotus", name: "Lotus", mode: "light", feel: "Rose mist, ink, crimson", bg: "#F4EEEC", panel: "#F2EBE9", text: "#2A2123", accent: "#C02030" },
  { id: "ledger", name: "Ledger", mode: "light", feel: "Parchment, navy ink, deep crimson", bg: "#F2EFE7", panel: "#ECE7DC", text: "#1E2836", accent: "#A61E2D" },
  { id: "monsoon", name: "Monsoon", mode: "light", feel: "Rain-grey, slate, deep teal", bg: "#E9EEF0", panel: "#E2E9EB", text: "#172328", accent: "#17666F" },
  { id: "tea-garden", name: "Tea Garden", mode: "light", feel: "Leaf-grey, moss, forest", bg: "#ECEFE7", panel: "#E4E9DD", text: "#1F2A1E", accent: "#3E5A35" },
  { id: "sandstone", name: "Sandstone", mode: "light", feel: "Warm sand, espresso, terracotta", bg: "#F1E9DF", panel: "#EADFD1", text: "#2E2420", accent: "#9E3B22" },
  { id: "boardroom", name: "Boardroom", mode: "dark", feel: "Charcoal, bone, coral crimson", bg: "#141213", panel: "#242021", text: "#EFE9E6", accent: "#EE5A6E" },
  { id: "midnight", name: "Midnight", mode: "dark", feel: "Navy, mist, rose", bg: "#0E131D", panel: "#1C2433", text: "#E7ECF4", accent: "#F26B7C" },
  { id: "espresso", name: "Espresso", mode: "dark", feel: "Roast brown, cream, amber", bg: "#16110E", panel: "#28201B", text: "#F0E7DC", accent: "#E3A548" },
];
export const DEFAULT_LIGHT = "lotus";
export const DEFAULT_DARK = "boardroom";
export const paletteById = (id: string | undefined, mode: PaletteMode): Palette =>
  PALETTES.find((p) => p.id === id && p.mode === mode) ?? PALETTES.find((p) => p.id === (mode === "light" ? DEFAULT_LIGHT : DEFAULT_DARK))!;

/* ---------------------------------------------------------- colour maths */
type RGB = [number, number, number];
const hex = (h: string): RGB => { const n = parseInt(h.replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (c: RGB) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
/** a → b by t (0 = a, 1 = b). */
const mix = (a: string, b: string, t: number) => { const x = hex(a), y = hex(b); return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB); };
const lum = (h: string) => { const c = hex(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** Move `fg` toward `toward` until it reaches `min` contrast against every background. */
function ensure(fg: string, bgs: string[], toward: string, min = 4.5): string {
  let c = fg;
  for (let i = 0; i < 40 && bgs.some((b) => contrast(c, b) < min); i++) c = mix(c, toward, 0.06);
  return c;
}
const alpha = (h: string, a: number) => h + Math.round(a * 255).toString(16).padStart(2, "0");

/** All CSS custom properties for one theme. */
export function paletteTokens(p: Palette): Record<string, string> {
  const light = p.mode === "light";
  const ink = light ? "#000000" : "#ffffff";
  // Cards sit slightly lighter than the page in light themes (no pure white), and lift above it in dark ones.
  const surface = light ? mix(p.bg, "#ffffff", 0.55) : mix(p.bg, p.panel, 0.5);
  const surface2 = light ? p.panel : p.panel;
  const surface3 = mix(p.panel, p.text, light ? 0.06 : 0.07);
  const bgs = [p.bg, surface, surface2];
  const text = ensure(p.text, [...bgs, surface3], ink, 7);
  const text2 = ensure(mix(p.text, p.bg, 0.3), bgs, ink);
  const text3 = ensure(mix(p.text, p.bg, 0.46), bgs, ink);
  const brand = ensure(p.accent, bgs, ink);
  const brandSoft = mix(surface, brand, light ? 0.1 : 0.18);
  const brandSoft2 = mix(surface, brand, light ? 0.18 : 0.28);
  const onBrand = contrast("#ffffff", brand) >= contrast(p.bg, brand) ? "#ffffff" : (light ? "#ffffff" : p.bg);
  const k = (t: number) => mix(brand, surface, t);
  // CHANGED: one distinct hue per activity (same in every theme, contrast-checked) instead of brand shades.
  const kc = light
    ? { calls: ensure("#3f5fcf", bgs, ink), ics: ensure("#8a4fc9", bgs, ink), outreach: ensure("#237f9e", bgs, ink), preIc: ensure("#a86d10", bgs, ink), postIc: ensure("#178a7b", bgs, ink), other: text3 }
    : { calls: ensure("#8ea6f5", bgs, ink), ics: ensure("#c39af0", bgs, ink), outreach: ensure("#6cc3e0", bgs, ink), preIc: ensure("#e8b45a", bgs, ink), postIc: ensure("#5fd0c0", bgs, ink), other: text3 };
  void k;
  const tokens: Record<string, string> = {
    "--bg": p.bg, "--surface": surface, "--surface-2": surface2, "--surface-3": surface3,
    "--border": mix(surface2, p.text, light ? 0.1 : 0.13), "--border-strong": mix(surface2, p.text, light ? 0.18 : 0.22),
    "--text": text, "--text-2": text2, "--text-3": text3,
    "--brand": brand, "--brand-hover": mix(brand, ink, light ? 0.14 : 0.16), "--brand-soft": brandSoft, "--brand-soft-2": brandSoft2,
    "--on-brand": onBrand, "--focus": alpha(brand, light ? 0.33 : 0.4),
    "--chart-a": brand, "--grid": mix(surface, p.text, light ? 0.07 : 0.1),
    "--scrim": light ? "rgba(24, 14, 16, 0.38)" : "rgba(0, 0, 0, 0.55)",
  };
  for (const [name, c] of Object.entries(kc)) {
    tokens[`--k-${name}`] = c;
    tokens[`--k-${name}-soft`] = mix(surface, c, light ? 0.1 : 0.16);
  }
  if (light) {
    const [r, g, b] = hex(p.text);
    tokens["--shadow-sm"] = `0 1px 2px rgba(${r}, ${g}, ${b}, 0.05)`;
    tokens["--shadow-md"] = `0 6px 24px -8px rgba(${r}, ${g}, ${b}, 0.16), 0 2px 6px -2px rgba(${r}, ${g}, ${b}, 0.06)`;
    tokens["--shadow-lg"] = `0 24px 60px -16px rgba(${r}, ${g}, ${b}, 0.28)`;
  }
  return tokens;
}

let applied: string[] = [];
/** Write a theme's tokens onto <html>; inline values win over the stylesheet defaults. */
export function applyPalette(p: Palette) {
  const el = document.documentElement;
  applied.forEach((n) => el.style.removeProperty(n));
  const t = paletteTokens(p);
  Object.entries(t).forEach(([n, v]) => el.style.setProperty(n, v));
  applied = Object.keys(t);
  el.setAttribute("data-palette", p.id);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", p.bg);
}

/** Light or dark as currently shown (data-theme wins, otherwise the device setting). */
export function currentMode(): PaletteMode {
  const t = document.documentElement.getAttribute("data-theme");
  if (t === "light" || t === "dark") return t;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
