/** NEW: Settings → Appearance. Eight colour themes as preview cards, plus Match device / Light / Dark. */
import type { Settings, ThemePref } from "../domain/types";
import { Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import lotus from "../assets/lotus.png";
import { DEFAULT_DARK, DEFAULT_LIGHT, PALETTES, currentMode, paletteTokens, type Palette } from "./palettes";

export function ThemePicker({ s, update }: { s: Settings; update: (patch: Partial<Settings>, msg?: string) => void }) {
  const light = s.lightTheme ?? DEFAULT_LIGHT;
  const dark = s.darkTheme ?? DEFAULT_DARK;
  const shown = currentMode();
  const pick = (p: Palette) => {
    const patch: Partial<Settings> = p.mode === "light" ? { lightTheme: p.id } : { darkTheme: p.id };
    // Switch to that mode so the choice is visible straight away (unless Match device already shows it).
    if (p.mode !== shown) patch.theme = p.mode;
    update(patch, `${p.name} theme on`);
  };
  const group = (mode: "light" | "dark") => (
    <div className="theme-grid" role="radiogroup" aria-label={`${mode === "light" ? "Light" : "Dark"} themes`}>
      {PALETTES.filter((p) => p.mode === mode).map((p) => {
        const on = (mode === "light" ? light : dark) === p.id;
        const t = paletteTokens(p);
        return (
          <button key={p.id} type="button" role="radio" aria-checked={on} className={`theme-card ${on ? "on" : ""}`} onClick={() => pick(p)}
            style={{ background: t["--bg"], color: t["--text"], borderColor: on ? t["--brand"] : t["--border-strong"] }}>
            <span className="theme-preview" style={{ background: t["--surface"], borderColor: t["--border"] }}>
              <span className="theme-mini-btn" style={{ background: t["--brand"], color: t["--on-brand"] }}><img src={lotus} alt="" />Log</span>
              <span className="theme-lines"><i style={{ background: t["--text"] }} /><i style={{ background: t["--text-3"] }} /></span>
            </span>
            <span className="theme-name">{p.name}{on && <Icon name="check" size={13} />}</span>
            <span className="theme-feel" style={{ color: t["--text-2"] }}>{p.feel}</span>
            <span className="theme-swatches" aria-hidden>{[p.bg, p.panel, p.text, p.accent].map((c) => <i key={c} style={{ background: c }} />)}</span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 12 }}>
        <Segmented<ThemePref> value={s.theme} onChange={(v) => update({ theme: v }, "Mode updated")}
          options={[{ value: "system", label: "Match device" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
        <span className="faint" style={{ fontSize: 12.5 }}>Match device uses your light theme by day and your dark theme at night.</span>
      </div>
      <div className="field-label">Light themes</div>
      {group("light")}
      <div className="field-label">Dark themes</div>
      {group("dark")}
    </div>
  );
}
