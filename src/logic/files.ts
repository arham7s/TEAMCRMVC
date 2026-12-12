/**
 * Files section helpers: what a paste contains, Google link handling,
 * HTML sanitising for pasted Docs, and export formats.
 */

/* ------------------------------------------------------------ Google links */

export interface GoogleLink { type: "doc" | "sheet" | "slides" | "drive" | "other"; label: string; id?: string; exportUrl?: string; exportExt?: string }

export function googleLink(url: string): GoogleLink {
  const m = (re: RegExp) => url.match(re)?.[1];
  let id: string | undefined;
  if ((id = m(/docs\.google\.com\/document\/d\/([\w-]+)/))) return { type: "doc", label: "Google Doc", id, exportUrl: `https://docs.google.com/document/d/${id}/export?format=docx`, exportExt: "docx" };
  if ((id = m(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/))) return { type: "sheet", label: "Google Sheet", id, exportUrl: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, exportExt: "xlsx" };
  if ((id = m(/docs\.google\.com\/presentation\/d\/([\w-]+)/))) return { type: "slides", label: "Google Slides", id, exportUrl: `https://docs.google.com/presentation/d/${id}/export/pptx`, exportExt: "pptx" };
  if ((id = m(/drive\.google\.com\/file\/d\/([\w-]+)/) ?? m(/drive\.google\.com\/open\?id=([\w-]+)/))) return { type: "drive", label: "Drive file", id, exportUrl: `https://drive.google.com/uc?export=download&id=${id}` };
  return { type: "other", label: "Link" };
}

export const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

/* ------------------------------------------------------------ paste detection */

export type PasteContent =
  | { kind: "files"; files: File[] }
  | { kind: "link"; url: string; title?: string }
  | { kind: "sheet"; rows: string[][] }
  | { kind: "doc"; html: string; text: string };

/** Work out what was pasted: files, a link, spreadsheet cells, or document text. */
export function readPaste(dt: DataTransfer | null): PasteContent | null {
  if (!dt) return null;
  const files = Array.from(dt.files ?? []);
  if (files.length) return { kind: "files", files };
  const html = dt.getData("text/html") ?? "";
  const text = dt.getData("text/plain") ?? "";
  const t = text.trim();
  if (!t && !html) return null;

  if (isUrl(t) && !t.includes("\n")) {
    // A link chip copied from Docs/Drive carries its title as the anchor text.
    const title = html ? new DOMParser().parseFromString(html, "text/html").querySelector("a")?.textContent?.trim() : undefined;
    return { kind: "link", url: t, title: title && title !== t ? title : undefined };
  }
  const fromDocs = /docs-internal-guid/.test(html);
  const sheetHtml = /google-sheets-html-origin|urn:schemas-microsoft-com:office:excel/.test(html) || (/<table/i.test(html) && !fromDocs && !/<p[\s>]/i.test(html));
  if (sheetHtml) {
    const rows = tableRows(html);
    if (rows.length) return { kind: "sheet", rows };
  }
  if (!html && /\t/.test(t)) {
    const rows = parseTsv(text);
    if (rows.length > 1 || (rows[0]?.length ?? 0) > 1) return { kind: "sheet", rows };
  }
  const safe = html ? sanitizeHtml(html) : textToHtml(text);
  return { kind: "doc", html: safe, text: t };
}

function tableRows(html: string): string[][] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return [];
  const rows: string[][] = [];
  table.querySelectorAll("tr").forEach((tr) => {
    const r: string[] = [];
    tr.querySelectorAll("td,th").forEach((c) => {
      const cell = c as HTMLTableCellElement;
      r.push((cell.innerText ?? cell.textContent ?? "").replace(/ /g, " ").trim());
      for (let k = 1; k < (cell.colSpan || 1); k++) r.push("");
    });
    rows.push(r);
  });
  return trimRows(rows);
}

/** TSV as Sheets/Excel put it on the clipboard: quoted cells may hold tabs and newlines. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const s = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"' && cur === "") q = true;
    else if (ch === "\t") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return trimRows(rows);
}

function trimRows(rows: string[][]): string[][] {
  const r = rows.filter((x) => x.some((c) => c.trim()));
  const width = Math.max(0, ...r.map((x) => x.length));
  return r.map((x) => [...x, ...Array(width - x.length).fill("")]);
}

/* ------------------------------------------------------------ HTML sanitising */

const KEEP = new Set(["p", "br", "b", "strong", "i", "em", "u", "s", "h1", "h2", "h3", "h4", "ul", "ol", "li", "a", "table", "thead", "tbody", "tr", "td", "th", "blockquote", "code", "pre", "hr"]);
const DROP = new Set(["script", "style", "title", "meta", "link", "iframe", "object", "embed", "svg", "math", "template", "noscript", "head", "img", "video", "audio", "form", "input", "button", "select", "textarea"]);

/**
 * Keep only plain document structure from pasted HTML. No attributes survive
 * except safe link targets and table spans, so the result is safe to render.
 * Google Docs marks bold/italic with inline styles on <span>; those become tags.
 */
export function sanitizeHtml(html: string): string {
  const src = new DOMParser().parseFromString(html, "text/html");
  const out = document.implementation.createHTMLDocument("");
  const walk = (node: Node, parent: Node) => {
    node.childNodes.forEach((ch) => {
      if (ch.nodeType === Node.TEXT_NODE) { parent.appendChild(out.createTextNode(ch.textContent ?? "")); return; }
      if (ch.nodeType !== Node.ELEMENT_NODE) return;
      const el = ch as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (DROP.has(tag)) return;
      const style = (el.getAttribute("style") ?? "").toLowerCase();
      // Wrap in formatting implied by inline styles (Docs uses <span style="font-weight:700">).
      let target: Node = parent;
      const wrap = (t: string) => { const w = out.createElement(t); target.appendChild(w); target = w; };
      const plainBold = (tag === "b" || tag === "strong") && /font-weight:\s*(normal|[1-5]00)\b/.test(style);
      if (!KEEP.has(tag) || plainBold) {
        if (/font-weight:\s*(bold|[6-9]00)/.test(style)) wrap("b");
        if (/font-style:\s*italic/.test(style)) wrap("i");
        if (/text-decoration[^;]*underline/.test(style)) wrap("u");
        if (/text-decoration[^;]*line-through/.test(style)) wrap("s");
        if (tag === "div" && target === parent) { const p = out.createElement("p"); parent.appendChild(p); target = p; }
        walk(el, target);
        return;
      }
      const copy = out.createElement(tag);
      if (tag === "a") {
        const href = el.getAttribute("href") ?? "";
        if (/^(https?:|mailto:)/i.test(href)) { copy.setAttribute("href", href); copy.setAttribute("target", "_blank"); copy.setAttribute("rel", "noreferrer noopener"); }
      }
      if (tag === "td" || tag === "th") {
        for (const a of ["colspan", "rowspan"]) { const v = el.getAttribute(a); if (v && /^\d{1,2}$/.test(v)) copy.setAttribute(a, v); }
      }
      target.appendChild(copy);
      walk(el, copy);
    });
  };
  walk(src.body, out.body);
  return out.body.innerHTML.replace(/<p>\s*<\/p>/g, "").trim();
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const textToHtml = (t: string) => t.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
export const htmlToText = (h: string) => new DOMParser().parseFromString(h, "text/html").body.innerText || new DOMParser().parseFromString(h, "text/html").body.textContent || "";

/* ------------------------------------------------------------ exports */

export function rowsToCsv(rows: string[][]): string {
  const esc = (v: string) => (/[",\r\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""')}"` : v);
  return "﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}
export const rowsToTsv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join("\t")).join("\n");
export const rowsToHtml = (rows: string[][]) => `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</table>`;

/** A .doc that Word and Google Docs open with formatting intact. */
export function htmlToWordDoc(title: string, html: string): string {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 6px}</style></head><body>${html}</body></html>`;
}

/** Put rich content on the clipboard so it pastes back into Sheets/Docs with structure. */
export async function copyRich(html: string, text: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      return true;
    }
  } catch { /* fall back to plain text */ }
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/* ------------------------------------------------------------ display */

export function formatBytes(n?: number): string {
  if (n === undefined) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export type FileTone = "sheet" | "doc" | "pdf" | "slides" | "image" | "zip" | "link" | "other";
/** Colour family for an item, from its kind, name or link. */
export function fileTone(f: { kind: string; name: string; mime?: string; url?: string }): FileTone {
  if (f.kind === "sheet") return "sheet";
  if (f.kind === "doc") return "doc";
  if (f.kind === "link") { const g = googleLink(f.url ?? ""); return g.type === "doc" ? "doc" : g.type === "sheet" ? "sheet" : g.type === "slides" ? "slides" : "link"; }
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (["xlsx", "xls", "xlsm", "csv", "tsv", "ods", "numbers"].includes(ext)) return "sheet";
  if (["docx", "doc", "odt", "rtf", "txt", "md", "pages"].includes(ext)) return "doc";
  if (ext === "pdf") return "pdf";
  if (["pptx", "ppt", "key", "odp"].includes(ext)) return "slides";
  if ((f.mime ?? "").startsWith("image/")) return "image";
  if (["zip", "rar", "7z", "gz"].includes(ext)) return "zip";
  return "other";
}
export const TONE_LABEL: Record<FileTone, string> = { sheet: "XLS", doc: "DOC", pdf: "PDF", slides: "PPT", image: "IMG", zip: "ZIP", link: "URL", other: "FILE" };

/** Types the browser can show directly in a new tab. */
export const canOpenInBrowser = (mime?: string) => !!mime && (/^image\//.test(mime) || mime === "application/pdf" || /^text\/plain/.test(mime));

/** Firestore free tier (1 GiB) less base64 overhead: how many raw file bytes fit. */
export const FREE_BYTES = 1024 ** 3 / 1.37;
