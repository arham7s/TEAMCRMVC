// CHANGED: Excel export / import for evaluations, using the user's own "Evaluation – Master Format"
// workbook as the template. Cells are filled in place, so fonts, fills, borders, merges and column
// widths stay exactly as in the original. Loaded only when exporting or importing.
import JSZip from "jszip";
import tplUrl from "../assets/eval-template.xlsx?url";
import { EVAL_SECTIONS, EVAL_VERDICTS, EVAL_CALL_TYPES, type Evaluation } from "../domain/evaluation";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d: string) => { const [y, m, day] = d.split("-").map(Number); return `${day} ${MONTHS[m - 1]} ${y}`; };

// Template styles (from styles.xml): 3/4 = section header (label / value), 6/7 = field (label / value).
const S_HEAD_A = 3, S_HEAD_B = 4, S_FIELD_A = 6, S_FIELD_B = 7;
const SUMMARY_ROW = 66;

/** Replace (or create) one cell in the sheet XML with an inline string. */
function setCell(xml: string, ref: string, text: string, style?: number): string {
  const re = new RegExp(`<c r="${ref}"( s="(\\d+)")?[^>]*?(/>|>[\\s\\S]*?</c>)`);
  const m = xml.match(re);
  const s = style ?? (m?.[2] ? Number(m[2]) : undefined);
  const cell = `<c r="${ref}"${s !== undefined ? ` s="${s}"` : ""} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
  if (m) return xml.replace(re, cell);
  // Cell missing: append to its row (rows exist for 1..1000 in the template).
  const row = ref.replace(/^[A-Z]+/, "");
  return xml.replace(new RegExp(`(<row r="${row}"[^>]*>)`), `$1${cell}`);
}

/** Taller rows for long answers so nothing is hidden (≈ chars per line in column B/C at 10pt). */
function setRowHeight(xml: string, row: number, texts: [string, number][]) {
  const lines = Math.max(1, ...texts.map(([t, perLine]) => t.split("\n").reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0)));
  if (lines <= 1) return xml;
  const ht = Math.min(409, Math.round(lines * 13.2 + 4));
  return xml.replace(new RegExp(`<row r="${row}"([^>]*?) ht="[\\d.]+"( customHeight="1")?`), `<row r="${row}"$1 ht="${ht}" customHeight="1"`);
}

function fillSheet(tpl: string, e: Evaluation, first: boolean): string {
  let x = tpl;
  const ct = EVAL_CALL_TYPES.find((c) => c.value === e.callType)?.label;
  x = setCell(x, "A1", `${e.companyName} — Evaluation · ${fmtDate(e.date)}${ct ? ` · ${ct}` : ""}`);
  for (const sec of EVAL_SECTIONS) for (const f of sec.fields) {
    const v = (e.values?.[f.k] ?? "").trim(), n = (e.notes?.[f.k] ?? "").trim();
    if (v) x = setCell(x, `B${f.row}`, v);
    if (n) x = setCell(x, `C${f.row}`, n);
    if (v || n) x = setRowHeight(x, f.row, [[v, 44], [n, 30]]);
  }
  // Call summary block, styled like the template's sections.
  const verdict = EVAL_VERDICTS.find((v) => v.value === e.verdict)?.label ?? "";
  const rows: [string, string][] = [["Verdict", verdict], ["Next Steps", e.nextSteps ?? ""], ["Call Notes", e.scratch ?? ""], ["Attendees", e.attendees ?? ""]];
  x = setCell(x, `A${SUMMARY_ROW}`, "Call Summary", S_HEAD_A);
  x = setCell(x, `B${SUMMARY_ROW}`, e.duration ? `Call length: ${Math.round(e.duration / 60)} min` : "", S_HEAD_B);
  x = setCell(x, `C${SUMMARY_ROW}`, "", S_HEAD_B);
  rows.forEach(([label, val], i) => {
    const r = SUMMARY_ROW + 1 + i;
    x = setCell(x, `A${r}`, label, S_FIELD_A);
    x = setCell(x, `B${r}`, val.trim(), S_FIELD_B);
    x = setCell(x, `C${r}`, "", S_FIELD_B);
    x = setRowHeight(x, r, [[val.trim(), 44]]);
  });
  x = x.replace(/<selection [^>]*\/>/, '<selection activeCell="B3" sqref="B3"/>');
  if (!first) x = x.replace(' tabSelected="1"', "").replace(/(<pageSetup[^>]*?) r:id="[^"]*"/, "$1");
  return x;
}

// CHANGED: repeat companies are told apart by call date, then call type, never "(2)" first.
const CALL_SHORT: Record<string, string> = { intro: "Intro", followup: "Follow-up", dd: "DD", other: "Call" };
const DMON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sheetName = (e: Evaluation, used: Set<string>, repeats: boolean) => {
  const base = e.companyName.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 17).trim() || "Evaluation";
  const day = `${Number(e.date.slice(8, 10))} ${DMON[Number(e.date.slice(5, 7)) - 1] ?? ""}`.trim();
  const tries = repeats ? [`${base} · ${day}`, `${base} · ${day} ${CALL_SHORT[e.callType ?? "intro"]}`] : [base, `${base} · ${day}`, `${base} · ${day} ${CALL_SHORT[e.callType ?? "intro"]}`];
  let n = tries.find((t) => !used.has(t.toLowerCase())) ?? tries[tries.length - 1];
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${tries[tries.length - 1].slice(0, 27)} ${i}`;
  used.add(n.toLowerCase());
  return n.slice(0, 31);
};

/** One workbook; one sheet per evaluation, each in the Master Format. */
export async function evaluationsToXlsx(evals: Evaluation[]): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await (await fetch(tplUrl)).arrayBuffer());
  const tpl = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  let wb = await zip.file("xl/workbook.xml")!.async("string");
  let rels = await zip.file("xl/_rels/workbook.xml.rels")!.async("string");
  let types = await zip.file("[Content_Types].xml")!.async("string");
  const used = new Set<string>();
  const count = new Map<string, number>();
  evals.forEach((e) => count.set(e.companyName.trim().toLowerCase(), (count.get(e.companyName.trim().toLowerCase()) ?? 0) + 1));
  const sheets: string[] = [];
  evals.forEach((e, i) => {
    const n = i + 1;
    zip.file(`xl/worksheets/sheet${n}.xml`, fillSheet(tpl, e, i === 0));
    sheets.push(`<sheet name="${esc(sheetName(e, used, (count.get(e.companyName.trim().toLowerCase()) ?? 0) > 1))}" sheetId="${n}" r:id="${n === 1 ? "rId1" : `rIdS${n}`}"/>`);
    if (n > 1) {
      rels = rels.replace("</Relationships>", `<Relationship Id="rIdS${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`);
      types = types.replace("</Types>", `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    }
  });
  wb = wb.replace(/<sheets>[\s\S]*?<\/sheets>/, `<sheets>${sheets.join("")}</sheets>`)
    .replace(/<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/, ""); // drop the original author's local file path
  zip.file("xl/workbook.xml", wb);
  zip.file("xl/_rels/workbook.xml.rels", rels);
  zip.file("[Content_Types].xml", types);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/* ------------------------------------------------------------------ import */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const colRow = (ref: string) => { const m = ref.match(/^([A-Z]+)(\d+)$/)!; return [m[1], Number(m[2])] as const; };

/** Read every sheet of a filled Master Format workbook back into evaluations (one per sheet). */
/* CHANGED: reads Master Format sheets saved by any app, not just Excel:
   - tags with a namespace prefix (<x:sheet>, <x:c> — Google Sheets/.NET exports)
   - a byte-order mark before the XML declaration
   - titles like "VGENOMICS | EVALUATION MASTER", the call date anywhere in rows 1–2
   - answers that spill onto the next rows (blank column A) are kept with that field
   - small label differences ("Client/ cutomer growth" vs "Client/ customer growth") */
const parseXml = (s: string) => {
  const doc = new DOMParser().parseFromString(s.replace(/^\uFEFF/, "").replace(/^\s+/, ""), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("the file looks damaged");
  return doc;
};
const tags = (el: Document | Element, name: string) => Array.from(el.getElementsByTagNameNS("*", name));
const relAttr = (el: Element) => el.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? el.getAttribute("r:id") ?? "";
function lev(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
const sameLabel = (a: string, b: string) => a === b || (a.length >= 8 && lev(a, b) <= 2);
const titleCase = (s: string) => (s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()) : s);
function findDate(texts: string[]): string | undefined {
  for (const t of texts) {
    let m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3})[a-z]*[\s,-]+(\d{4})\b/);
    if (m) { const mo = MONTHS.findIndex((x) => x.toLowerCase() === m![2].toLowerCase()); if (mo >= 0) return `${m[3]}-${String(mo + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
    m = t.match(/\b([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/);
    if (m) { const mo = MONTHS.findIndex((x) => x.toLowerCase() === m![1].toLowerCase()); if (mo >= 0) return `${m[3]}-${String(mo + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`; }
    m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return undefined;
}

export async function xlsxToEvaluations(bytes: ArrayBuffer, fallbackName: string): Promise<Omit<Evaluation, "id" | "createdAt" | "updatedAt">[]> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error("it isn’t an .xlsx file (old .xls? open it and Save As .xlsx)"); }
  const read = async (p: string) => { const f = zip.file(p) ?? zip.file(p.replace(/^\//, "")); return f ? f.async("string") : null; };
  const ss: string[] = [];
  const sst = await read("xl/sharedStrings.xml");
  if (sst) for (const si of tags(parseXml(sst), "si")) ss.push(tags(si, "t").filter((t) => (t.parentNode as Element | null)?.localName !== "rPh").map((t) => t.textContent ?? "").join(""));
  const wbXml = await read("xl/workbook.xml");
  if (!wbXml) throw new Error("no workbook inside the file");
  const wbDoc = parseXml(wbXml);
  const relXml = await read("xl/_rels/workbook.xml.rels");
  const rels = relXml ? tags(parseXml(relXml), "Relationship") : [];
  const target = (rid: string) => rels.find((r) => r.getAttribute("Id") === rid)?.getAttribute("Target") ?? "";
  const allFields = EVAL_SECTIONS.flatMap((s) => s.fields);
  const out: Omit<Evaluation, "id" | "createdAt" | "updatedAt">[] = [];
  const sheets = tags(wbDoc, "sheet");
  for (const [idx, sh] of sheets.entries()) {
    let t = target(relAttr(sh)).replace(/^\//, "");
    if (t && !t.startsWith("xl/")) t = "xl/" + t;
    const sheetXml = (t && (await read(t))) || (await read(`xl/worksheets/sheet${idx + 1}.xml`));
    if (!sheetXml) continue;
    const cells = new Map<string, string>();
    for (const c of tags(parseXml(sheetXml), "c")) {
      const ty = c.getAttribute("t"), v = tags(c, "v")[0]?.textContent ?? "";
      const val = ty === "s" ? ss[Number(v)] ?? "" : ty === "inlineStr" ? tags(c, "t").map((x) => x.textContent ?? "").join("") : ty === "b" ? (v === "1" ? "Yes" : "No") : v;
      const ref = c.getAttribute("r");
      if (ref && val.trim()) cells.set(ref, val);
    }
    const rows = [...new Set([...cells.keys()].map((r) => colRow(r)[1]))].sort((a, b) => a - b);
    const e: Omit<Evaluation, "id" | "createdAt" | "updatedAt"> = { companyName: "", date: new Date().toISOString().slice(0, 10), values: {}, notes: {} };
    // Title (A1): "Company — Evaluation · 19 Nov 2026 · Intro call" or "COMPANY | EVALUATION MASTER".
    const a1 = (cells.get("A1") ?? "").trim();
    const name = a1.split(/\s+[—–-]\s+Evaluation|\s*[|:]\s*|\s+[—–-]\s+/i)[0].replace(/\b(evaluation( master)?|master format)\b/gi, "").trim();
    if (name && !EVAL_SECTIONS.some((s) => norm(s.title) === norm(a1))) e.companyName = titleCase(name);
    const d = findDate([a1, cells.get("B1") ?? "", cells.get("B2") ?? "", cells.get("C1") ?? ""]);
    if (d) e.date = d;
    const ct = EVAL_CALL_TYPES.find((x) => new RegExp(`\\b${x.label}\\b`, "i").test(`${a1} ${cells.get("B2") ?? ""}`));
    if (ct) e.callType = ct.value;
    let section = EVAL_SECTIONS[0];
    let inSummary = false;
    let last: string | undefined;
    const add = (rec: Record<string, string>, k: string, v: string) => { rec[k] = rec[k] ? `${rec[k]}\n${v}` : v; };
    for (const r of rows) {
      if (r === 1) continue;
      const a = norm(cells.get(`A${r}`) ?? "");
      const b = (cells.get(`B${r}`) ?? "").trim(), c = (cells.get(`C${r}`) ?? "").trim();
      const sec = a && EVAL_SECTIONS.find((s) => sameLabel(norm(s.title), a));
      if (sec) { section = sec; inSummary = false; last = undefined; continue; }
      if (a === "callsummary") { inSummary = true; continue; }
      if (inSummary) {
        if (a === "verdict") e.verdict = EVAL_VERDICTS.find((v) => norm(v.label) === norm(b) || norm(b).startsWith(v.value))?.value ?? "";
        else if (a === "nextsteps") e.nextSteps = b;
        else if (a === "callnotes") e.scratch = b;
        else if (a === "attendees") e.attendees = b;
        continue;
      }
      if (!a) {
        // Blank label: the template's own row for a field, or a continuation of the field above.
        const byRow = allFields.find((x) => x.row === r);
        const k = byRow && !e.values[byRow.k] && !last ? byRow.k : last;
        if (k) { if (b) add(e.values, k, b); if (c) add(e.notes, k, c); }
        continue;
      }
      const field = section.fields.find((x) => sameLabel(norm(x.label), a)) ?? allFields.find((x) => sameLabel(norm(x.label), a));
      last = field?.k;
      if (!field) continue;
      if (b) add(e.values, field.k, b);
      if (c) add(e.notes, field.k, c);
    }
    if (!e.companyName) e.companyName = (sh.getAttribute("name") && !/^sheet\d+$/i.test(sh.getAttribute("name")!) ? sh.getAttribute("name")! : fallbackName).trim();
    if (Object.keys(e.values).length || Object.keys(e.notes).length || e.scratch) out.push(e);
  }
  return out;
}
