import { useUI } from "../state/AppState";

/** CHANGED: one "Reports" area — Week / Month / Analytics switch shared by the three report pages. */
export function ReportsTabs() {
  const ui = useUI();
  const p = ui.route.page;
  const tabs = [{ page: "weekly", label: "Week" }, { page: "monthly", label: "Month" }, { page: "analytics", label: "Analytics" }, { page: "map", label: "Map" }] as const;
  return (
    <div className="seg sm-mode" role="tablist" aria-label="Reports">
      {tabs.map((t) => <button key={t.page} role="tab" className={p === t.page ? "on" : ""} aria-selected={p === t.page} onClick={() => p !== t.page && ui.navigate({ page: t.page })}>{t.label}</button>)}
    </div>
  );
}
