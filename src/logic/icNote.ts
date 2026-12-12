import { currentMemberName } from "../team/session";
/**
 * CHANGED: IC one-pager — turns an evaluation (plus the company record) into a formatted note
 * for your manager / IC, as a PDF (jsPDF) or a Word file (.docx built here, no extra library).
 * Only answered fields are included; unanswered ones are listed as open questions.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import JSZip from "jszip";
import type { AppData } from "../domain/types";
import { EVAL_CALL_TYPES, EVAL_FIELDS, EVAL_VERDICTS, type Evaluation } from "../domain/evaluation";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";
import { companyStats } from "./selectors";
import { formatLong } from "../lib/dates";
import { pdfSafe } from "./export";

export interface NoteSection { heading: string; rows?: [string, string][]; paras?: string[]; bullets?: string[] }
export interface NoteModel { title: string; subtitle: string; snapshot: [string, string][]; sections: NoteSection[]; footer: string }

const GROUPS: { heading: string; keys: string[] }[] = [
  { heading: "The business", keys: ["problem", "solution", "valueProp", "market", "audience"] },
  { heading: "Traction & business model", keys: ["clients", "revenueModel", "lastFyRevenue", "ytdRevenue", "mrr", "customerGrowth", "unitEconomics", "acv", "repeatRate", "gtm", "geo"] },
  { heading: "Edge & competition", keys: ["usp", "ip", "competition"] },
  { heading: "Team", keys: ["pedigree", "teamSize", "incubated"] },
  { heading: "Financial health & projections", keys: ["grossMargin", "burn", "runway", "projThisYear", "projNextYear"] },
  { heading: "Funding history", keys: ["prevRound", "prevValuation", "investors"] },
  { heading: "The round", keys: ["roundSize", "roundValuation", "commitment", "valuationRationale", "fundUse", "exit"] },
  { heading: "Documents", keys: ["captable", "founderCapital", "mis"] },
];
const LABEL = Object.fromEntries(EVAL_FIELDS.map((f) => [f.k, f.label]));
LABEL.prevValuation = "Previous valuation"; LABEL.roundValuation = "Round valuation";

export function buildIcModel(d: AppData, e: Evaluation): NoteModel {
  const v = (k: string) => (e.values?.[k] ?? "").trim();
  const n = (k: string) => (e.notes?.[k] ?? "").trim();
  const cell = (k: string) => [v(k), n(k) && `Note: ${n(k)}`].filter(Boolean).join("\n");
  const co = e.companyId ? d.companies[e.companyId] : undefined;
  const stats = co ? companyStats(d)[co.id] : undefined;
  const stage = co ? STAGE_LABEL[stageOf(co, stats).stage] : "";
  const verdict = EVAL_VERDICTS.find((x) => x.value === e.verdict)?.label ?? "";
  const snapshot: [string, string][] = ([
    ["Sector", co?.sector ?? ""], ["Stage", stage], ["Location", v("location")], ["Founded", v("incorporated")],
    ["Team", v("teamSize")], ["Raising", v("roundSize")], ["Valuation", v("roundValuation")], ["Committed", v("commitment")],
    ["Verdict", verdict], ["Founders", e.attendees ?? co?.founder ?? ""],
  ] as [string, string][]).filter(([, x]) => x.trim());
  const sections: NoteSection[] = [];
  for (const g of GROUPS) {
    const rows = g.keys.filter((k) => v(k) || n(k)).map((k) => [LABEL[k], cell(k)] as [string, string]);
    if (rows.length) sections.push({ heading: g.heading, rows });
  }
  const view: NoteSection = { heading: "Analyst view", rows: [] };
  if (verdict) view.rows!.push(["Verdict", verdict]);
  if (e.nextSteps?.trim()) view.rows!.push(["Next steps", e.nextSteps.trim()]);
  if (e.scratch?.trim()) view.rows!.push(["Call notes", e.scratch.trim()]);
  if (view.rows!.length) sections.push(view);
  const open = EVAL_FIELDS.filter((f) => !v(f.k)).map((f) => f.label);
  if (open.length) sections.push({ heading: "Open questions for the next call", bullets: open });
  const callType = EVAL_CALL_TYPES.find((c) => c.value === e.callType)?.label ?? "Call";
  return {
    title: `${e.companyName} — IC note`,
    subtitle: `${callType} · ${formatLong(e.date)}${e.duration ? ` · ${Math.max(1, Math.round(e.duration / 60))} min` : ""}`,
    snapshot, sections,
    footer: `${currentMemberName()} · Venture Catalysts · Confidential`,
  };
}

/* ------------------------------------------------------------------- PDF */
export function icNotePdf(model: NoteModel): ArrayBuffer {
  const S = (r: [string, string][]) => r.map(([a, b]) => [pdfSafe(a), pdfSafe(b)] as [string, string]);
  const m: NoteModel = { ...model, title: pdfSafe(model.title), subtitle: pdfSafe(model.subtitle), footer: pdfSafe(model.footer), snapshot: S(model.snapshot),
    sections: model.sections.map((s) => ({ ...s, heading: pdfSafe(s.heading), rows: s.rows && S(s.rows), bullets: s.bullets?.map(pdfSafe), paras: s.paras?.map(pdfSafe) })) };
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 44;
  const crimson: [number, number, number] = [192, 32, 48], ink: [number, number, number] = [29, 24, 25], muted: [number, number, number] = [110, 100, 102];
  let y = M;
  doc.setFont("helvetica", "bold"); doc.setFontSize(19); doc.setTextColor(...ink); doc.text(m.title, M, y + 10);
  y += 28; doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...muted); doc.text(m.subtitle, M, y);
  y += 10; doc.setDrawColor(...crimson); doc.setLineWidth(1.2); doc.line(M, y, W - M, y); y += 14;
  const base = {
    margin: { left: M, right: M },
    styles: { font: "helvetica", fontSize: 9.5, cellPadding: 5, textColor: ink, lineColor: [234, 226, 227] as [number, number, number], lineWidth: 0.5, overflow: "linebreak" as const, valign: "top" as const },
    headStyles: { fillColor: [248, 240, 241] as [number, number, number], textColor: ink, fontStyle: "bold" as const },
  };
  const after = () => { y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16; };
  if (m.snapshot.length) {
    // Snapshot as a 4-column grid (label, value, label, value).
    const body: string[][] = [];
    for (let i = 0; i < m.snapshot.length; i += 2) body.push([m.snapshot[i][0], m.snapshot[i][1], m.snapshot[i + 1]?.[0] ?? "", m.snapshot[i + 1]?.[1] ?? ""]);
    autoTable(doc, { ...base, startY: y, body, theme: "grid", columnStyles: { 0: { fontStyle: "bold", textColor: muted, cellWidth: 70, fillColor: [252, 248, 248] }, 2: { fontStyle: "bold", textColor: muted, cellWidth: 70, fillColor: [252, 248, 248] } } });
    after();
  }
  const heading = (t: string) => {
    if (y > H - 90) { doc.addPage(); y = M; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(...crimson); doc.text(t.toUpperCase(), M, y); y += 7;
  };
  for (const s of m.sections) {
    heading(s.heading);
    if (s.rows) { autoTable(doc, { ...base, startY: y, body: s.rows, columnStyles: { 0: { cellWidth: 130, fontStyle: "bold", textColor: muted } } }); after(); }
    // CHANGED: plain paragraphs (used by the founder brief).
    if (s.paras?.length) { autoTable(doc, { ...base, startY: y, body: s.paras.map((p) => [p]), theme: "plain" }); after(); }
    if (s.bullets) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...ink);
      y += 8;
      const colW = (W - 2 * M) / 2;
      for (let i = 0; i < s.bullets.length; i += 2) {
        if (y > H - 56) { doc.addPage(); y = M; doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...ink); }
        doc.text(`•  ${s.bullets[i]}`, M, y);
        if (s.bullets[i + 1]) doc.text(`•  ${s.bullets[i + 1]}`, M + colW, y);
        y += 14;
      }
      y += 8;
    }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...muted); doc.text(`${m.footer} · Page ${i} of ${pages}`, W / 2, H - 22, { align: "center" }); }
  return doc.output("arraybuffer");
}

/* ------------------------------------------------------------------ DOCX */
const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const run = (t: string, o: { b?: boolean; color?: string; sz?: number } = {}) => {
  const pr = `${o.b ? "<w:b/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}${o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : ""}`;
  return t.split("\n").map((line, i) => `${i ? "<w:r><w:br/></w:r>" : ""}<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${x(line)}</w:t></w:r>`).join("");
};
const para = (inner: string, style?: string, extra = "") => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>` : ""}${inner}</w:p>`;
const tcell = (inner: string, w: number, shade?: string) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>` : ""}</w:tcPr>${inner}</w:tc>`;
const table = (rows: string[][], widths: number[], labelCols: number[]) => {
  const border = `<w:top w:val="single" w:sz="4" w:color="EAE2E3"/><w:left w:val="single" w:sz="4" w:color="EAE2E3"/><w:bottom w:val="single" w:sz="4" w:color="EAE2E3"/><w:right w:val="single" w:sz="4" w:color="EAE2E3"/><w:insideH w:val="single" w:sz="4" w:color="EAE2E3"/><w:insideV w:val="single" w:sz="4" w:color="EAE2E3"/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows.map((r) => `<w:tr>${r.map((c, i) => tcell(para(run(c, labelCols.includes(i) ? { b: true, color: "6E6466", sz: 19 } : { sz: 19 })), widths[i], labelCols.includes(i) ? "FCF8F8" : undefined)).join("")}</w:tr>`).join("")}</w:tbl>`;
};

export async function icNoteDocx(m: NoteModel): Promise<Uint8Array> {
  const body: string[] = [];
  body.push(para(run(m.title), "Title"));
  body.push(para(run(m.subtitle, { color: "6E6466" }), undefined, `<w:pBdr><w:bottom w:val="single" w:sz="10" w:space="6" w:color="C02030"/></w:pBdr><w:spacing w:after="200"/>`));
  if (m.snapshot.length) {
    const rows: string[][] = [];
    for (let i = 0; i < m.snapshot.length; i += 2) rows.push([m.snapshot[i][0], m.snapshot[i][1], m.snapshot[i + 1]?.[0] ?? "", m.snapshot[i + 1]?.[1] ?? ""]);
    body.push(table(rows, [1500, 3200, 1500, 3200], [0, 2]));
  }
  for (const s of m.sections) {
    body.push(para(run(s.heading.toUpperCase()), "Heading1"));
    if (s.rows) body.push(table(s.rows.map(([a, b]) => [a, b]), [2600, 6800], [0]));
    if (s.paras) s.paras.forEach((p) => body.push(para(run(p))));
    if (s.bullets) s.bullets.forEach((b) => body.push(para(run(`•  ${b}`), undefined, `<w:spacing w:after="40"/>`)));
  }
  body.push(para(run(m.footer, { color: "6E6466", sz: 16 }), undefined, `<w:spacing w:before="300"/><w:jc w:val="center"/>`));
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:color w:val="1D1819"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-IN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="C02030"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style></w:styles>`;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file("word/document.xml", doc);
  zip.file("word/styles.xml", styles);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
