/**
 * CHANGED: in-browser readers for the in-app viewer — Excel (.xlsx/.xlsm), CSV/TSV and
 * Word (.docx). Nothing is uploaded; files are read from the bytes already in the app.
 * Works with files saved by Excel, Google Sheets/Docs and other apps (namespaced XML, BOM).
 */
import JSZip from "jszip";

export interface SheetData { name: string; rows: string[][]; cols: number; truncated: boolean; merges: { r: number; c: number; rs: number; cs: number }[]; widths?: number[] }
export type DocBlock =
  | { t: "p"; style?: string; list?: number; runs: { text: string; b?: boolean; i?: boolean; u?: boolean; href?: string }[] }
  | { t: "table"; rows: string[][] }
  | { t: "img"; src: string };

const MAX_ROWS = 3000, MAX_COLS = 80;
const parse = (s: string) => {
  const doc = new DOMParser().parseFromString(s.replace(/^﻿/, "").replace(/^\s+/, ""), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("The file looks damaged");
  return doc;
};
const tags = (el: Document | Element, name: string) => Array.from(el.getElementsByTagNameNS("*", name));
const kids = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);
const relId = (el: Element) => el.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? el.getAttribute("r:id") ?? el.getAttribute("r:embed") ?? el.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed") ?? "";
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const cellRC = (ref: string) => ({ c: colIndex(ref), r: Number(ref.replace(/[A-Z]+/gi, "")) - 1 });
export const colName = (i: number) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

async function open(bytes: Uint8Array) {
  try { return await JSZip.loadAsync(bytes); } catch { throw new Error("This doesn’t look like a valid Office file (old .xls/.doc files can’t be previewed — save as .xlsx/.docx)"); }
}
const readText = async (zip: JSZip, p: string) => { const f = zip.file(p.replace(/^\//, "")); return f ? f.async("string") : null; };
const resolve = (base: string, target: string) => {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
  return parts.join("/");
};

/* ---------------------------------------------------------------- Excel */
const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function excelDate(serial: number, withTime: boolean): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  const s = `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return withTime && serial % 1 ? `${s} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` : s;
}
const fmtNum = (v: string) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 1e6) / 1e6);
};

/** CHANGED (Deal Desk): imports pass a higher row cap than the preview. */
export async function readXlsx(bytes: Uint8Array, maxRows = MAX_ROWS): Promise<SheetData[]> {
  const zip = await open(bytes);
  const ss: string[] = [];
  const sst = await readText(zip, "xl/sharedStrings.xml");
  if (sst) for (const si of tags(parse(sst), "si")) ss.push(tags(si, "t").filter((t) => (t.parentNode as Element | null)?.localName !== "rPh").map((t) => t.textContent ?? "").join(""));
  // Which styles are dates
  const dateStyle = new Set<number>();
  const stx = await readText(zip, "xl/styles.xml");
  if (stx) {
    const sd = parse(stx);
    const custom = new Map<number, string>();
    for (const nf of tags(sd, "numFmt")) custom.set(Number(nf.getAttribute("numFmtId")), nf.getAttribute("formatCode") ?? "");
    const xfs = tags(sd, "cellXfs")[0];
    if (xfs) kids(xfs, "xf").forEach((xf, i) => {
      const id = Number(xf.getAttribute("numFmtId") ?? 0);
      const code = custom.get(id)?.replace(/\[[^\]]*\]|"[^"]*"/g, "") ?? "";
      if (DATE_IDS.has(id) || (/[dy]/i.test(code) && /m/i.test(code))) dateStyle.add(i);
    });
  }
  const wbx = await readText(zip, "xl/workbook.xml");
  if (!wbx) throw new Error("No workbook inside this file");
  const relx = await readText(zip, "xl/_rels/workbook.xml.rels");
  const rels = relx ? tags(parse(relx), "Relationship") : [];
  const target = (id: string) => rels.find((r) => r.getAttribute("Id") === id)?.getAttribute("Target") ?? "";
  const out: SheetData[] = [];
  for (const [idx, sh] of tags(parse(wbx), "sheet").entries()) {
    if (sh.getAttribute("state") === "hidden" || sh.getAttribute("state") === "veryHidden") continue;
    const t = target(relId(sh));
    const path = t ? resolve("xl/workbook.xml", t) : `xl/worksheets/sheet${idx + 1}.xml`;
    const xml = (await readText(zip, path)) ?? (await readText(zip, `xl/worksheets/sheet${idx + 1}.xml`));
    if (!xml) continue;
    const doc = parse(xml);
    const grid: string[][] = [];
    let maxC = 0, truncated = false;
    for (const c of tags(doc, "c")) {
      const ref = c.getAttribute("r");
      if (!ref) continue;
      const { r, c: col } = cellRC(ref);
      if (r >= maxRows || col >= MAX_COLS) { truncated = true; continue; }
      const ty = c.getAttribute("t"), v = kids(c, "v")[0]?.textContent ?? "";
      let val: string;
      if (ty === "s") val = ss[Number(v)] ?? "";
      else if (ty === "inlineStr") val = tags(c, "t").map((x) => x.textContent ?? "").join("");
      else if (ty === "b") val = v === "1" ? "TRUE" : "FALSE";
      else if (ty === "str" || ty === "e") val = v;
      else if (v !== "" && dateStyle.has(Number(c.getAttribute("s") ?? -1))) val = excelDate(Number(v), true);
      else val = v === "" ? "" : fmtNum(v); // empty styled cells stay empty
      if (!val) continue;
      (grid[r] ??= [])[col] = val;
      if (col + 1 > maxC) maxC = col + 1;
    }
    const merges = tags(doc, "mergeCell").map((m) => {
      const [a, b] = (m.getAttribute("ref") ?? "").split(":");
      if (!a || !b) return null;
      const s = cellRC(a), e = cellRC(b);
      return { r: s.r, c: s.c, rs: e.r - s.r + 1, cs: e.c - s.c + 1 };
    }).filter(Boolean) as SheetData["merges"];
    // Column widths as set in Excel (character units → px)
    const widths: number[] = [];
    for (const col of tags(doc, "col")) {
      const w = Number(col.getAttribute("width") ?? 0);
      if (!w) continue;
      for (let k = Number(col.getAttribute("min") ?? 1); k <= Math.min(Number(col.getAttribute("max") ?? 1), MAX_COLS); k++) widths[k - 1] = Math.round(Math.min(480, Math.max(48, w * 7 + 10)));
    }
    const rows = Array.from({ length: grid.length }, (_, i) => Array.from({ length: maxC }, (_, j) => grid[i]?.[j] ?? ""));
    out.push({ name: sh.getAttribute("name") ?? `Sheet ${idx + 1}`, rows, cols: maxC, truncated, merges: merges.filter((m) => m.r < rows.length && m.c < maxC), widths });
  }
  return out;
}

/** CSV / TSV → one sheet (handles quoted fields with commas and line breaks). */
export function readDelimited(text: string, name: string): SheetData[] {
  const sep = name.toLowerCase().endsWith(".tsv") || (text.split("\n")[0].split("\t").length > text.split("\n")[0].split(",").length) ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; if (rows.length >= MAX_ROWS) break; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const cols = Math.min(MAX_COLS, Math.max(0, ...rows.map((r) => r.length)));
  return [{ name: "Sheet", rows: rows.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? "")), cols, truncated: rows.length >= MAX_ROWS, merges: [] }];
}

/* ----------------------------------------------------------------- Word */
export async function readDocx(bytes: Uint8Array): Promise<{ blocks: DocBlock[]; urls: string[] }> {
  const zip = await open(bytes);
  const xml = await readText(zip, "word/document.xml");
  if (!xml) throw new Error("No document inside this file");
  const relx = await readText(zip, "word/_rels/document.xml.rels");
  const rels = new Map<string, { target: string; external: boolean }>();
  if (relx) for (const r of tags(parse(relx), "Relationship")) rels.set(r.getAttribute("Id") ?? "", { target: r.getAttribute("Target") ?? "", external: r.getAttribute("TargetMode") === "External" });
  const urls: string[] = [];
  const imgCache = new Map<string, string>();
  const image = async (rid: string) => {
    if (imgCache.has(rid)) return imgCache.get(rid)!;
    const rel = rels.get(rid);
    if (!rel || rel.external) return "";
    const f = zip.file(resolve("word/document.xml", rel.target));
    if (!f) return "";
    const ext = rel.target.split(".").pop()?.toLowerCase() ?? "png";
    if (!["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].includes(ext)) return "";
    const url = URL.createObjectURL(new Blob([await f.async("uint8array") as BlobPart], { type: ext === "svg" ? "image/svg+xml" : `image/${ext === "jpg" ? "jpeg" : ext}` }));
    urls.push(url); imgCache.set(rid, url);
    return url;
  };
  const doc = parse(xml);
  const body = tags(doc, "body")[0];
  if (!body) return { blocks: [], urls };
  const blocks: DocBlock[] = [];
  const paraText = (p: Element) => tags(p, "t").map((t) => t.textContent ?? "").join("");
  const runsOf = (el: Element, href?: string): Extract<DocBlock, { t: "p" }>["runs"] => {
    const out: Extract<DocBlock, { t: "p" }>["runs"] = [];
    for (const ch of Array.from(el.children)) {
      if (ch.localName === "hyperlink") {
        const rel = rels.get(relId(ch));
        out.push(...runsOf(ch, rel?.external ? rel.target : undefined));
      } else if (ch.localName === "r") {
        const pr = kids(ch, "rPr")[0];
        const on = (n: string) => { const x = pr && kids(pr, n)[0]; return !!x && x.getAttribute("w:val") !== "0" && x.getAttributeNS("*", "val") !== "false"; };
        let text = "";
        for (const k of Array.from(ch.children)) {
          if (k.localName === "t") text += k.textContent ?? "";
          else if (k.localName === "tab") text += "\t";
          else if (k.localName === "br" || k.localName === "cr") text += "\n";
        }
        if (text) out.push({ text, b: on("b"), i: on("i"), u: on("u"), href });
      } else if (["ins", "smartTag", "sdt", "sdtContent", "fldSimple"].includes(ch.localName)) out.push(...runsOf(ch, href));
    }
    return out;
  };
  const walk = async (el: Element) => {
    for (const ch of Array.from(el.children)) {
      if (ch.localName === "p") {
        const ppr = kids(ch, "pPr")[0];
        const style = ppr ? kids(ppr, "pStyle")[0]?.getAttributeNS("*", "val") ?? kids(ppr, "pStyle")[0]?.getAttribute("w:val") ?? undefined : undefined;
        const numPr = ppr ? kids(ppr, "numPr")[0] : undefined;
        const lvl = numPr ? Number(kids(numPr, "ilvl")[0]?.getAttribute("w:val") ?? 0) : undefined;
        for (const b of tags(ch, "blip")) { const src = await image(relId(b)); if (src) blocks.push({ t: "img", src }); }
        const runs = runsOf(ch);
        if (runs.length) blocks.push({ t: "p", style, list: numPr ? lvl : undefined, runs });
        else if (!tags(ch, "blip").length) blocks.push({ t: "p", runs: [] });
      } else if (ch.localName === "tbl") {
        const rows = kids(ch, "tr").map((tr) => kids(tr, "tc").map((tc) => kids(tc, "p").map(paraText).filter(Boolean).join("\n")));
        if (rows.length) blocks.push({ t: "table", rows });
      } else if (["sdt", "sdtContent", "customXml"].includes(ch.localName)) await walk(ch);
    }
  };
  await walk(body);
  // collapse runs of empty paragraphs
  return { blocks: blocks.filter((b, i, a) => !(b.t === "p" && !b.runs.length && (i === 0 || (a[i - 1].t === "p" && !(a[i - 1] as { runs: unknown[] }).runs.length)))), urls };
}
