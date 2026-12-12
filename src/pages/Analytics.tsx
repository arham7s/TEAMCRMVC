import { ReportsTabs } from "../ui/ReportsTabs";
import { useMemo, useState } from "react";
import { COUNT_KINDS, KIND_META } from "../domain/options";
import { useData } from "../state/AppState";
import { countsForRange, dailySeries, notesCompleted, weeklySeries } from "../logic/selectors";
import { addMonths, endOfMonth, endOfWeek, formatRange, isValidISO, startOfMonth, startOfWeek, todayISO, diffDays } from "../lib/dates";
import { KIND_ICON, Segmented } from "../ui/primitives";
import { BarChart, Legend } from "../ui/BarChart";
import { Icon } from "../ui/Icon";
import { funnel, sourceReport } from "../logic/deals";

type Preset = "week" | "month" | "lastMonth" | "custom";

export function rangeFor(p: Preset, custom: [string, string], today = todayISO()): [string, string] {
  if (p === "week") return [startOfWeek(today), endOfWeek(today)];
  if (p === "month") return [startOfMonth(today), endOfMonth(today)];
  if (p === "lastMonth") { const m = addMonths(today, -1); return [startOfMonth(m), endOfMonth(m)]; }
  const [a, b] = custom;
  return a <= b ? [a, b] : [b, a];
}

export function AnalyticsPage() {
  const { data } = useData();
  const today = todayISO();
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState<[string, string]>([startOfMonth(today), today]);
  const [from, to] = rangeFor(preset, custom);
  const valid = isValidISO(from) && isValidISO(to);
  const totals = useMemo(() => (valid ? countsForRange(data, from, to) : null), [data, from, to, valid]);
  const span = valid ? diffDays(to, from) + 1 : 0;

  const daily = useMemo(() => (valid && span <= 120 ? dailySeries(data, from, to, (c) => [c.outreach]) : []), [data, from, to, valid, span]);
  const weeklyCalls = useMemo(() => (valid ? weeklySeries(data, from, to, (c) => [c.calls]) : []), [data, from, to, valid]);
  const weeklyNotes = useMemo(() => (valid ? weeklySeries(data, from, to, (_c, logs) => notesCompleted(logs)) : []), [data, from, to, valid]);
  const noteSeries = [{ name: "Pre-IC completed", color: "var(--chart-a)" }, { name: "Post-IC completed", color: "var(--chart-b)" }];
  const allZero = totals && COUNT_KINDS.every((k) => totals[k] === 0);
  // CHANGED: deal funnel + source analytics.
  const [scope, setScope] = useState<"all" | "range">("all");
  const fr = useMemo(() => (scope === "all" || !valid ? funnel(data) : funnel(data, from, to)), [data, scope, from, to, valid]);
  const src = useMemo(() => (scope === "all" || !valid ? sourceReport(data) : sourceReport(data, from, to)), [data, scope, from, to, valid]);

  return (
    <div>
      <div className="page-head">
        <div><h1>Analytics</h1><div className="sub">{valid ? formatRange(from, to) : "Pick a valid date range"}</div></div>
        <ReportsTabs />
      </div>
      <div className="row wrap" style={{ marginBottom: 16, gap: 12 }}>
        <Segmented value={preset} onChange={setPreset} options={[
          { value: "week", label: "This Week" }, { value: "month", label: "This Month" }, { value: "lastMonth", label: "Last Month" }, { value: "custom", label: "Custom" },
        ]} />
        {preset === "custom" && (
          <div className="row wrap" style={{ gap: 6 }}>
            <input type="date" className="input" style={{ width: "auto" }} value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} aria-label="From" />
            <span className="faint">to</span>
            <input type="date" className="input" style={{ width: "auto" }} value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} aria-label="To" />
          </div>
        )}
      </div>

      {totals && (
        <div className="kpis" style={{ marginBottom: 16 }}>
          {(["outreach", "calls", "ics", "preIc", "postIc"] as const).map((k) => (
            <div key={k} className={`kpi static k-${k}`}>
              <div className="kpi-top"><span className="kpi-icon"><Icon name={KIND_ICON[k]} size={16} /></span></div>
              <div className="kpi-value">{totals[k]}</div>
              <div className="kpi-label">{KIND_META[k].label}</div>
            </div>
          ))}
        </div>
      )}

      <DealFunnel fr={fr} src={src} scope={scope} setScope={setScope} />

      {allZero ? (
        <div className="card card-pad faint">No activity logged in this range yet.</div>
      ) : valid && (
        <div className="charts">
          <div className="card chart-card span-all">
            <div className="card-head"><h2>Daily outreach activity</h2><span className="faint" style={{ fontSize: 12 }}>Companies contacted per day</span></div>
            <div className="card-body">{span <= 120 ? <BarChart data={daily} series={[{ name: "Companies", color: "var(--chart-a)" }]} /> : <div className="faint">Pick a range of 120 days or less to see daily bars.</div>}</div>
          </div>
          <div className="card chart-card">
            <div className="card-head"><h2>Investment calls by week</h2></div>
            <div className="card-body"><BarChart data={weeklyCalls} series={[{ name: "Calls", color: "var(--chart-a)" }]} height={200} /></div>
          </div>
          <div className="card chart-card">
            <div className="card-head"><h2>Notes completed</h2><Legend series={noteSeries} /></div>
            <div className="card-body"><BarChart data={weeklyNotes} series={noteSeries} height={200} /></div>
          </div>
          <div className="card chart-card span-all">
            <div className="card-head"><h2>Pre-IC vs Post-IC</h2></div>
            <div className="card-body">
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Week of</th><th>Pre-IC notes (all)</th><th>Pre-IC completed</th><th>Post-IC notes (all)</th><th>Post-IC completed</th></tr></thead>
                  <tbody>
                    {weeklySeries(data, from, to, (c, logs) => [c.preIc, notesCompleted(logs)[0], c.postIc, notesCompleted(logs)[1]]).map((w) => (
                      <tr key={w.key}><td>{w.label}</td>{w.values.map((v, i) => <td key={i} className="num">{v}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DealFunnel({ fr, src, scope, setScope }: { fr: ReturnType<typeof funnel>; src: ReturnType<typeof sourceReport>; scope: "all" | "range"; setScope: (s: "all" | "range") => void }) {
  const max = Math.max(1, fr.steps[0].count);
  return (
    <div className="charts" style={{ marginBottom: 16 }}>
      <div className="card chart-card span-all">
        <div className="card-head"><h2>Deal funnel</h2>
          <Segmented value={scope} onChange={setScope} options={[{ value: "all", label: "All time" }, { value: "range", label: "Sourced in this range" }]} /></div>
        <div className="card-body">
          {fr.total === 0 ? <div className="faint">No companies in this range.</div> : (
            <div className="funnel">
              {fr.steps.map((s) => (
                <div key={s.stage} className={`fn-row st-${s.stage}`}>
                  <span className="fn-label">{s.label}</span>
                  <div className="fn-bar"><span style={{ width: `${Math.max(2, (s.count / max) * 100)}%` }} /><b className="num">{s.count}</b></div>
                  <span className="fn-conv num">{s.pctOfPrev === null ? "" : `${s.pctOfPrev}% from previous`}</span>
                  <span className="fn-time num">{s.medianDaysToNext === null ? "" : `~${s.medianDaysToNext}d to next`}</span>
                  <span className="fn-pass num">{s.passedHere ? `${s.passedHere} passed here` : ""}</span>
                </div>
              ))}
            </div>
          )}
          <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Reached = logged activity at that stage or moved there on the board. Time is the median days from reaching a stage to reaching the next.</div>
        </div>
      </div>
      <div className="card chart-card">
        <div className="card-head"><h2>Why deals were passed</h2></div>
        <div className="card-body">
          {fr.passReasons.length === 0 ? <div className="faint">No passes yet.</div> : (
            <div className="stack sm">{fr.passReasons.slice(0, 8).map((r) => (
              <div key={r.reason} className="pass-row" title={r.companies.join(", ")}><span>{r.reason}</span><span className="pass-bar"><span style={{ width: `${(r.count / fr.passReasons[0].count) * 100}%` }} /></span><b className="num">{r.count}</b></div>
            ))}</div>
          )}
        </div>
      </div>
      <div className="card chart-card">
        <div className="card-head"><h2>Where deals come from</h2></div>
        <div className="card-body">
          {src.length === 0 ? <div className="faint">No companies yet.</div> : (
            <div className="table-wrap">
              <table className="tbl src-tbl">
                <thead><tr><th>Source</th><th className="r">Deals</th><th className="r">Call</th><th className="r">Eval</th><th className="r">IC</th><th className="r">→ Call</th><th className="r">→ IC</th></tr></thead>
                <tbody>{src.map((r) => (
                  <tr key={r.source}><td>{r.source}</td><td className="r num">{r.deals}</td><td className="r num">{r.call}</td><td className="r num">{r.evaluation}</td><td className="r num">{r.ic}</td><td className="r num">{r.callRate}%</td><td className="r num"><b>{r.icRate}%</b></td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Set a company’s source on its page or in the Pipeline table. Outreach Sheet companies use their event.</div>
        </div>
      </div>
    </div>
  );
}
