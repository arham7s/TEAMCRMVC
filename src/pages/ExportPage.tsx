import { useMemo, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { countsForRange } from "../logic/selectors";
import { buildPdf, buildRows, toCSV } from "../logic/export";
import { addMonths, endOfMonth, endOfWeek, formatLong, formatRange, isValidISO, monthYear, startOfMonth, startOfWeek, todayISO } from "../lib/dates";
import { saveFile } from "../lib/download";
import { Field, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import lotus from "../assets/lotus.png";

type Kind = "daily" | "weekly" | "monthly" | "custom";
type Format = "csv" | "excel" | "pdf";

export function ExportPage() {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const [kind, setKind] = useState<Kind>("weekly");
  const [format, setFormat] = useState<Format>("pdf");
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [custom, setCustom] = useState<[string, string]>([startOfMonth(today), today]);
  const [busy, setBusy] = useState(false);

  const [from, to, label, title] = useMemo((): [string, string, string, string] => {
    if (kind === "daily") return [day, day, formatLong(day), `Daily Report — ${formatLong(day)}`];
    if (kind === "weekly") { const a = startOfWeek(day), b = endOfWeek(day); return [a, b, formatRange(a, b), `Weekly Report — ${formatRange(a, b)}`]; }
    if (kind === "monthly") { const a = `${month}-01`; return [a, endOfMonth(a), monthYear(a), `Monthly Report — ${monthYear(a)}`]; }
    const [a, b] = custom[0] <= custom[1] ? custom : [custom[1], custom[0]];
    return [a, b, formatRange(a, b), `Work Report — ${formatRange(a, b)}`];
  }, [kind, day, month, custom]);
  const valid = isValidISO(from) && isValidISO(to);
  const counts = valid ? countsForRange(data, from, to) : null;
  const rows = valid ? buildRows(data, from, to).length : 0;

  const run = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const slug = `deal-desk_${kind}_${from}${from !== to ? `_to_${to}` : ""}`;
      let res;
      if (format === "pdf") res = await saveFile(`${slug}.pdf`, buildPdf(data, from, to, title, lotus), "application/pdf");
      else res = await saveFile(`${slug}${format === "excel" ? "_excel" : ""}.csv`, toCSV(buildRows(data, from, to), format === "excel"), "text/csv;charset=utf-8");
      ui.toast(res === "saved" ? "Export ready" : res === "declined" ? "Export cancelled" : "Export failed — try again");
    } finally { setBusy(false); }
  };

  return (
    <div className="page-narrow">
      <div className="page-head"><div><button className="linklike back-link" onClick={() => ui.navigate({ page: "settings" })}>← Settings</button><h1>Export</h1><div className="sub">Download your work history as a spreadsheet or a shareable PDF summary.</div></div></div>
      <div className="card card-pad stack lg">
        <div className="field"><span className="field-label">Report</span>
          <Segmented value={kind} onChange={setKind} options={[{ value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }, { value: "custom", label: "Custom range" }]} />
        </div>
        {kind === "daily" && <Field label="Day" htmlFor="ex-day"><input id="ex-day" type="date" className="input" style={{ maxWidth: 220 }} value={day} onChange={(e) => setDay(e.target.value)} /></Field>}
        {kind === "weekly" && <Field label="Any day in the week" htmlFor="ex-week"><input id="ex-week" type="date" className="input" style={{ maxWidth: 220 }} value={day} onChange={(e) => setDay(e.target.value)} /></Field>}
        {kind === "monthly" && (
          <Field label="Month" htmlFor="ex-month">
            <select id="ex-month" className="select" style={{ maxWidth: 220 }} value={month} onChange={(e) => setMonth(e.target.value)}>
              {Array.from({ length: 18 }, (_, i) => addMonths(today, -i).slice(0, 7)).map((m) => <option key={m} value={m}>{monthYear(m + "-01")}</option>)}
            </select>
          </Field>
        )}
        {kind === "custom" && (
          <div className="grid-2">
            <Field label="From" htmlFor="ex-from"><input id="ex-from" type="date" className="input" value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} /></Field>
            <Field label="To" htmlFor="ex-to"><input id="ex-to" type="date" className="input" value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} /></Field>
          </div>
        )}
        <div className="field"><span className="field-label">Format</span>
          <Segmented value={format} onChange={setFormat} options={[{ value: "pdf", label: "PDF summary" }, { value: "excel", label: "Excel-compatible CSV" }, { value: "csv", label: "CSV" }]} />
        </div>
        <hr className="divider" />
        <div className="row between wrap">
          <div>
            <div style={{ fontWeight: 650 }}>{label}</div>
            {counts && <div className="muted" style={{ fontSize: 13 }}>{rows} activities · {counts.outreach} outreach · {counts.calls} calls · {counts.ics} IC · {counts.preIc + counts.postIc} notes</div>}
          </div>
          <button className="btn primary lg" disabled={!valid || busy} onClick={run}><Icon name="download" size={16} />{busy ? "Preparing…" : `Export ${format === "pdf" ? "PDF" : "CSV"}`}</button>
        </div>
      </div>
      <p className="faint" style={{ fontSize: 12.5, marginTop: 12 }}>Exports are generated in your browser. Nothing is uploaded or shared.</p>
    </div>
  );
}
