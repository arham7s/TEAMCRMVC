import { currentMemberName } from "../team/session";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { AppData, ISODate } from "../domain/types";
import { KIND_META, PRIORITIES, optionLabel } from "../domain/options";
import { companyStats, eventsInRange, summarize } from "./selectors";
import { STAGES, STAGE_LABEL, stageOf } from "../domain/pipeline";
import { EVAL_VERDICTS, evalProgress } from "../domain/evaluation";

export interface ReportOpts { pipeline?: boolean; evals?: boolean; companies?: boolean }
/** Standard PDF fonts (WinAnsi) can't draw ₹, arrows or emoji. */
export const pdfSafe = (s: string) => s.replace(/₹\s?/g, "Rs ").replace(/→/g, "->").replace(/[✓✔]/g, "").replace(/[^\x00-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/gu, "");
import { formatDate, formatLong, formatTime } from "../lib/dates";

export interface ExportRow {
  Date: string; Time: string; Type: string; Company: string; Sector: string; Founder: string;
  Activity: string; Status: string; "Document Link": string; Notes: string;
}

export function buildRows(d: AppData, from: ISODate, to: ISODate): ExportRow[] {
  return eventsInRange(d, from, to).slice().sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99")).map((e) => {
    const c = e.companyId ? d.companies[e.companyId] : undefined;
    return {
      Date: e.date, Time: e.time ?? "",
      Type: e.kind === "quick" ? `${KIND_META[e.countKind!].label} (quick count)` : e.kind === "other" ? `Other Work — ${e.label}` : KIND_META[e.kind as keyof typeof KIND_META]?.singular ?? e.label,
      Company: c?.name ?? "", Sector: c?.sector ?? "", Founder: c?.founder ?? "",
      Activity: e.headline, Status: e.status ?? "", "Document Link": e.docLink ?? "", Notes: e.notes ?? "",
    };
  });
}

const esc = (v: string) => (/[",\r\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""')}"` : v);

/** Excel-compatible = UTF-8 BOM + CRLF so Excel opens it with correct characters. */
export function toCSV(rows: ExportRow[], excel: boolean): string {
  const head: (keyof ExportRow)[] = ["Date", "Time", "Type", "Company", "Sector", "Founder", "Activity", "Status", "Document Link", "Notes"];
  const nl = excel ? "\r\n" : "\n";
  const body = [head.join(","), ...rows.map((r) => head.map((h) => esc(String(r[h] ?? ""))).join(","))].join(nl);
  return (excel ? "﻿" : "") + body + nl;
}

export function buildPdf(d: AppData, from: ISODate, to: ISODate, title: string, logoDataUrl?: string, opts: ReportOpts = {}): ArrayBuffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  // CHANGED: standard PDF fonts can't draw ₹ and some symbols; write them as text instead of garbage.
  const at = (o: Parameters<typeof autoTable>[1]) => autoTable(doc, { ...o, head: o.head?.map((r) => (r as unknown[]).map((c) => (typeof c === "string" ? pdfSafe(c) : c))) as never, body: o.body?.map((r) => (r as unknown[]).map((c) => (typeof c === "string" ? pdfSafe(c) : c))) as never });
  const W = doc.internal.pageSize.getWidth();
  const M = 44;
  const crimson: [number, number, number] = [192, 32, 48];
  const ink: [number, number, number] = [29, 24, 25];
  const muted: [number, number, number] = [110, 100, 102];
  const s = summarize(d, from, to);
  const fmt = d.settings.dateFormat;

  let y = M;
  if (logoDataUrl) { try { doc.addImage(logoDataUrl, "PNG", M, y - 4, 26, 26); } catch { /* ignore */ } }
  doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(...ink);
  doc.text(pdfSafe(title), M + (logoDataUrl ? 36 : 0), y + 14);
  y += 34;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...muted);
  doc.text(`${currentMemberName()} · Deal Sourcing · ${from === to ? formatLong(from) : `${formatDate(from, fmt)} – ${formatDate(to, fmt)}`}`, M, y);
  doc.text(`Generated ${formatDate(new Date().toISOString().slice(0, 10), fmt)}`, W - M, y, { align: "right" });
  y += 10;
  doc.setDrawColor(...crimson); doc.setLineWidth(1.2); doc.line(M, y, W - M, y);
  y += 18;

  const section = (label: string) => {
    if (y > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); y = M; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...crimson);
    doc.text(label.toUpperCase(), M, y); y += 8;
  };
  const tableDefaults = {
    margin: { left: M, right: M },
    styles: { font: "helvetica", fontSize: 9, cellPadding: 5, textColor: ink, lineColor: [234, 226, 227] as [number, number, number], lineWidth: 0.5 },
    headStyles: { fillColor: [248, 240, 241] as [number, number, number], textColor: ink, fontStyle: "bold" as const },
    alternateRowStyles: { fillColor: [252, 250, 250] as [number, number, number] },
  };
  const after = () => { y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY) + 22; };

  section("Summary");
  at({
    ...tableDefaults, startY: y,
    head: [["Companies Reached Out", "Investment Calls", "IC Meetings", "Pre-IC Notes", "Post-IC Notes", "Other Tasks Done"]],
    body: [[s.counts.outreach, s.counts.calls, s.counts.ics, s.counts.preIc, s.counts.postIc, s.counts.otherCompleted].map(String)],
    bodyStyles: { fontSize: 14, fontStyle: "bold", halign: "center" }, headStyles: { ...tableDefaults.headStyles, halign: "center", fontSize: 8 },
  });
  after();
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...muted);
  doc.text(`${s.daysLogged} day(s) logged · ${s.companiesWorkedOn.length} companies worked on`, M, y - 8);
  y += 16;

  if (s.keyWork.length) {
    section("Key work");
    at({ ...tableDefaults, startY: y, head: [["Date", "Key work"]], body: s.keyWork.map((k) => [formatDate(k.date, fmt), k.text]), columnStyles: { 0: { cellWidth: 80 } } });
    after();
  }
  if (s.completedWork.length) {
    section("Completed work");
    at({ ...tableDefaults, startY: y, body: s.completedWork.map((c) => [c]), showHead: "never" });
    after();
  }
  // CHANGED: richer period report — pipeline, evaluations and companies covered.
  if (opts.pipeline) {
    const st = companyStats(d);
    const counts = STAGES.map((g) => [g.label, String(Object.values(st).filter((x) => stageOf(x.company, x).stage === g.value).length)]);
    section("Pipeline today");
    at({ ...tableDefaults, startY: y, head: [counts.map((c) => c[0])], body: [counts.map((c) => c[1])], bodyStyles: { fontSize: 13, fontStyle: "bold", halign: "center" }, headStyles: { ...tableDefaults.headStyles, halign: "center", fontSize: 7.5 } });
    after();
  }
  if (opts.evals) {
    const evs = Object.values(d.evals ?? {}).filter((e) => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date));
    if (evs.length) {
      section(`Call evaluations (${evs.length})`);
      at({ ...tableDefaults, startY: y, head: [["Date", "Company", "Verdict", "Raising", "Next steps", "Filled"]],
        body: evs.map((e) => [formatDate(e.date, fmt), e.companyName, EVAL_VERDICTS.find((v) => v.value === e.verdict)?.label ?? "-", e.values?.roundSize ?? "", e.nextSteps ?? "", `${Math.round(evalProgress(e) * 100)}%`]),
        columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 90 }, 2: { cellWidth: 80 }, 5: { cellWidth: 40, halign: "right" } }, styles: { ...tableDefaults.styles, fontSize: 8.5 } });
      after();
    }
  }
  if (opts.companies) {
    const m = new Map<string, { n: number; kinds: Set<string>; last: string }>();
    for (const ev of eventsInRange(d, from, to)) {
      if (!ev.companyId || ev.kind === "quick") continue;
      const v = m.get(ev.companyId) ?? { n: 0, kinds: new Set<string>(), last: ev.date };
      v.n++; v.kinds.add(ev.label); if (ev.date > v.last) v.last = ev.date; m.set(ev.companyId, v);
    }
    const st = companyStats(d);
    const list = [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 40);
    if (list.length) {
      section(`Companies covered (${m.size})`);
      at({ ...tableDefaults, startY: y, head: [["Company", "Sector", "Stage", "Touches", "Activity", "Last"]],
        body: list.map(([id, v]) => { const c = d.companies[id]; return [c?.name ?? "", c?.sector ?? "", c ? STAGE_LABEL[stageOf(c, st[id]).stage] : "", String(v.n), [...v.kinds].join(", "), formatDate(v.last, fmt)]; }),
        columnStyles: { 3: { halign: "right", cellWidth: 46 }, 5: { cellWidth: 62 } }, styles: { ...tableDefaults.styles, fontSize: 8.5 } });
      after();
    }
  }
  const rows = buildRows(d, from, to);
  if (rows.length) {
    section("Activity log");
    at({
      ...tableDefaults, startY: y,
      head: [["Date", "Type", "Company", "Activity", "Status", "Notes"]],
      body: rows.map((r) => [formatDate(r.Date, fmt) + (r.Time ? `\n${formatTime(r.Time)}` : ""), r.Type, r.Company + (r.Sector ? `\n${r.Sector}` : ""), r.Activity, r.Status, r.Notes + (r["Document Link"] ? `\n${r["Document Link"]}` : "")]),
      columnStyles: { 0: { cellWidth: 60 }, 1: { cellWidth: 66 }, 2: { cellWidth: 80 }, 3: { cellWidth: 112 }, 4: { cellWidth: 58 }, 5: { cellWidth: "auto" } } /* CHANGED: Activity gets a fixed, readable width */,
      styles: { ...tableDefaults.styles, fontSize: 8.5, overflow: "linebreak" },
    });
    after();
  }
  if (s.pendingFollowups.length) {
    section("Pending follow-ups");
    at({
      ...tableDefaults, startY: y, head: [["Company", "Task", "Due", "Priority"]],
      body: s.pendingFollowups.map((f) => [f.companyId ? d.companies[f.companyId]?.name ?? "" : "General", f.task, formatDate(f.dueDate, fmt), optionLabel(PRIORITIES, f.priority)]),
    });
    after();
  }
  if (s.priorities.length) {
    section("Next priorities");
    at({ ...tableDefaults, startY: y, body: s.priorities.map((p, i) => [`${i + 1}.`, p]), showHead: "never", columnStyles: { 0: { cellWidth: 24 } } });
    after();
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...muted);
    doc.text(`VCats Deal Desk · Confidential · Page ${i} of ${pages}`, W / 2, doc.internal.pageSize.getHeight() - 22, { align: "center" });
  }
  return doc.output("arraybuffer");
}
