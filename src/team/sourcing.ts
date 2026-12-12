import type { Company } from "../domain/types";
import { normName, uid } from "../lib/text";
import { parseIdeaDate } from "./ideasIO";
import type { Idea } from "./types";

/**
 * Sourcing tracker (the team's "SOURCING TRACKER - H2" workbook) as shared, live sheets.
 * Every tab of the workbook becomes a sheet with its own columns, so nothing is lost;
 * a few columns get a role (startup, date, manager, status, website…) so the app can
 * check duplicates, filter, count per person and move a row to the pipeline.
 */

export type Role = "startup" | "date" | "manager" | "status" | "website" | "sector" | "oneLiner" | "location" | "linkedin" | "source" | "sr" | "founder" | "email" | "phone";
export interface SCol { key: string; label: string; options?: string[]; width?: number }
export interface SourcingSheet {
  id: string;
  name: string;
  order: number;
  columns: SCol[];
  roles: Partial<Record<Role, string>>;
  /** Remembered column matches for imports into this sheet (incoming header, lower case → column key; "" = skip). */
  importMap?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}
export interface SourcingRow {
  id: string;
  sheetId: string;
  cells: Record<string, string>;
  companyId?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}

const ROLE_RX: [Role, RegExp][] = [
  ["sr", /^(s\.?\s*no\.?|sr\.?\s*no\.?|sno|sr|s\.?\s*no)$/i],
  ["startup", /^(startup( name)?|name of the startup|company( name)?|startup name)$/i],
  ["date", /^(date|inbound date|date of event|date added)$/i],
  ["manager", /^(sourcing manager|poc|bdd poc|vcats poc|attended by|owner)$/i],
  ["status", /^(status|bdd status|decision)$/i],
  ["website", /^(website|url|web)$/i],
  ["sector", /^(sector|industry)$/i],
  ["oneLiner", /^(one ?liner|description)$/i],
  ["location", /^(location|city|place of event)$/i],
  ["linkedin", /linkedin/i],
  ["source", /^source$/i],
  ["founder", /^(founder( name)?s?|co-?founders?|founder & ceo|contact person)$/i],
  ["email", /^(e-?mail( id)?|founder e-?mail|contact e-?mail)$/i],
  ["phone", /^(phone|mobile|contact( no\.?| number)?|phone number)$/i],
];
const HEADER_HINT = /(name|date|status|s\.?\s?no|sr|startup|poc|source|sector|location|particulars|incubator|organisation|website)/i;
const colLetter = (i: number) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

export function detectRoles(cols: SCol[]): SourcingSheet["roles"] {
  const roles: SourcingSheet["roles"] = {};
  for (const [role, rx] of ROLE_RX) {
    const c = cols.find((x) => rx.test(x.label.trim()) && !Object.values(roles).includes(x.key));
    if (c) roles[role] = c.key;
  }
  return roles;
}

export interface ParsedSourcingSheet { name: string; columns: SCol[]; roles: SourcingSheet["roles"]; rows: Record<string, string>[] }

/** One worksheet → columns (from its header row, or Column A, B… when it has none) and rows. */
export function parseSheet(name: string, grid: string[][]): ParsedSourcingSheet | null {
  const rows = grid.map((r) => r.map((c) => (c ?? "").trim()));
  const nonEmpty = (r: string[]) => r.filter(Boolean).length;
  let hi = rows.slice(0, 6).findIndex((r) => nonEmpty(r) >= 2 && r.some((c) => c && HEADER_HINT.test(c)) && r.filter((c) => c.length > 40).length === 0);
  const width = Math.max(0, ...rows.map((r) => { let w = r.length; while (w > 0 && !r[w - 1]) w--; return w; }));
  if (!width) return null;
  const header = hi >= 0 ? rows[hi] : [];
  const body = rows.slice(hi >= 0 ? hi + 1 : 0).filter((r) => nonEmpty(r) > 0);
  if (!body.length && hi < 0) return null;
  const used = (j: number) => !!header[j] || body.some((r) => r[j]);
  const seen = new Set<string>();
  const columns: SCol[] = [];
  const idx: number[] = [];
  for (let j = 0; j < width; j++) {
    if (!used(j)) continue;
    let label = header[j] || `Column ${colLetter(j)}`;
    while (seen.has(label.toLowerCase())) label += " (2)";
    seen.add(label.toLowerCase());
    columns.push({ key: `c${j}`, label });
    idx.push(j);
  }
  const roles = detectRoles(columns);
  if (!roles.startup && columns.length) roles.startup = columns.find((c) => c.key !== roles.sr)?.key;
  const out = body.map((r) => {
    const cells: Record<string, string> = {};
    idx.forEach((j, n) => { const v = r[j]; if (v) cells[columns[n].key] = v; });
    if (roles.date && cells[roles.date]) cells[roles.date] = parseIdeaDate(cells[roles.date]) ?? cells[roles.date];
    return cells;
  }).filter((c) => (roles.startup ? c[roles.startup] : Object.keys(c).length));
  // Columns with a handful of repeated values become dropdowns (free text still allowed).
  for (const c of columns) {
    if (c.key === roles.startup || c.key === roles.sr || c.key === roles.date || c.key === roles.website || c.key === roles.linkedin) continue;
    const vals = out.map((r) => r[c.key]).filter(Boolean) as string[];
    if (vals.length < 8) continue;
    const freq = new Map<string, number>();
    for (const v of vals) freq.set(v, (freq.get(v) ?? 0) + 1);
    const avg = vals.reduce((s, v) => s + v.length, 0) / vals.length;
    if (freq.size <= 15 && avg < 32) c.options = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
  }
  return { name: name.trim(), columns, roles, rows: out };
}

/* ------------------------------------------------------------ duplicates */

export const domainOf = (u?: string) => (u ?? "").toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0];

export interface Hit {
  kind: "sourcing" | "idea" | "company";
  id: string;
  name: string;
  where: string;
  date?: string;
  who?: string;
  status?: string;
  exact: boolean;
  sheetId?: string;
  domain?: string;
}

export interface LookupIndex { hits: Hit[]; byName: Map<string, Hit[]> }

export function buildIndex(sheets: SourcingSheet[], rows: SourcingRow[], ideas: Idea[], companies: Company[]): LookupIndex {
  const sheetById = new Map(sheets.map((s) => [s.id, s]));
  const hits: Hit[] = [];
  for (const r of rows) {
    const s = sheetById.get(r.sheetId); if (!s?.roles.startup) continue;
    const name = r.cells[s.roles.startup]; if (!name) continue;
    hits.push({ kind: "sourcing", id: r.id, sheetId: s.id, name, where: s.name, date: s.roles.date ? r.cells[s.roles.date] : undefined, who: s.roles.manager ? r.cells[s.roles.manager] : undefined, status: s.roles.status ? r.cells[s.roles.status] : undefined, exact: false, domain: s.roles.website ? domainOf(r.cells[s.roles.website]) || undefined : undefined });
  }
  for (const i of ideas) hits.push({ kind: "idea", id: i.id, name: i.startup, where: `Ideas · ${i.sheet === "inbound" ? "Inbound" : "Mails"}`, date: i.date, who: i.repliedBy || i.evaluatedBy, status: i.passReason ? "Passed" : i.status, exact: false });
  for (const c of companies) hits.push({ kind: "company", id: c.id, name: c.name, where: "Pipeline", date: c.createdAt.slice(0, 10), status: c.stage, exact: false, domain: domainOf(c.website) || undefined });
  const byName = new Map<string, Hit[]>();
  for (const h of hits) { const k = normName(h.name); if (!k) continue; (byName.get(k) ?? byName.set(k, []).get(k)!).push(h); }
  return { hits, byName };
}

/** Everything that matches a typed name or website, exact matches first. */
export function lookup(ix: LookupIndex, q: string, limit = 30): Hit[] {
  const n = normName(q);
  const d = domainOf(q);
  if (n.length < 2 && d.length < 4) return [];
  const out: Hit[] = [];
  for (const h of ix.hits) {
    const hn = normName(h.name);
    const hd = h.domain;
    const exact = hn === n || (!!hd && hd === d && d.includes("."));
    const partial = !exact && n.length >= 3 && (hn.includes(n) || (hn.length >= 4 && n.includes(hn)));
    if (exact || partial) out.push({ ...h, exact });
  }
  return out.sort((a, b) => Number(b.exact) - Number(a.exact) || (b.date ?? "").localeCompare(a.date ?? "")).slice(0, limit);
}

/* --------------------------------------------------------------- helpers */

/** A row's date: its Date column; only sheets without one fall back to when the row was added (imported rows without a date don't count as "this week"). */
export const rowDate = (s: SourcingSheet, r: SourcingRow) => (s.roles.date ? r.cells[s.roles.date] ?? "" : r.createdAt.slice(0, 10));
export const isISO = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function newRow(sheet: SourcingSheet, cells: Record<string, string>, existing: SourcingRow[]): SourcingRow {
  const now = new Date().toISOString();
  const c = { ...cells };
  if (sheet.roles.sr && !c[sheet.roles.sr]) {
    const max = Math.max(0, ...existing.filter((r) => r.sheetId === sheet.id).map((r) => parseInt(r.cells[sheet.roles.sr!] ?? "", 10)).filter(Number.isFinite));
    c[sheet.roles.sr] = String(max + 1);
  }
  return { id: uid("s"), sheetId: sheet.id, cells: c, createdAt: now, updatedAt: now };
}

export function newSheet(p: ParsedSourcingSheet, order: number): SourcingSheet {
  const now = new Date().toISOString();
  return { id: uid("sh"), name: p.name, order, columns: p.columns, roles: p.roles, createdAt: now, updatedAt: now };
}

/** Rows already in the tracker (same sheet, startup and date) are skipped on import. */
export function rowKey(sheet: Pick<SourcingSheet, "roles">, cells: Record<string, string>) {
  const r = sheet.roles;
  return `${normName((r.startup && cells[r.startup]) || "")}|${(r.date && cells[r.date]) || ""}|${r.startup ? "" : JSON.stringify(cells)}`;
}

/** When an imported sheet matches an existing one, line its columns up by label (new labels are added). */
export function alignColumns(target: SourcingSheet, incoming: ParsedSourcingSheet): { columns: SCol[]; map: Record<string, string> } {
  const columns = [...target.columns];
  const map: Record<string, string> = {};
  for (const c of incoming.columns) {
    const hit = columns.find((x) => x.label.trim().toLowerCase() === c.label.trim().toLowerCase());
    if (hit) { map[c.key] = hit.key; if (!hit.options && c.options) hit.options = c.options; }
    else { const key = `c${columns.length + 100}`; columns.push({ ...c, key }); map[c.key] = key; }
  }
  return { columns, map };
}

/** Standard sheets for a team starting without the workbook. */
export function starterSheets(): ParsedSourcingSheet[] {
  const mk = (name: string, labels: string[], options: Record<string, string[]> = {}): ParsedSourcingSheet => {
    const columns = labels.map((label, j) => ({ key: `c${j}`, label, ...(options[label] ? { options: options[label] } : {}) }));
    return { name, columns, roles: detectRoles(columns), rows: [] };
  };
  return [
    mk("Outbound", ["Sr No", "Date", "Startup Name", "One Liner", "Sector", "Website", "Location", "Sourcing Manager", "Founder linkedin", "Source", "Outcome", "Evaluation"], { Outcome: ["Meeting", "Dropped"], Source: ["LinkedIn", "Tracxn", "Event", "Referral", "Incubator"] }),
    mk("Inbound", ["Sr no", "Date", "Startup Name", "One Liner", "Sector", "Location", "Sourcing Manager", "Referred by", "Status", "Evaluation"], { Status: ["Meeting/Call", "Dropped", "Evaluating"] }),
    mk("Startup Meeting", ["Sr No", "Date", "Startup Name", "Sourcing Manager", "Status", "Reason for drop/ Status", "Reshma Call", "Reshma Feedback", "Sir Meeting/Call", "IC"], { Status: ["Evaluating", "Dropped", "IC Meeting", "Pitch Day", "On Hold", "Passive Review"], "Reshma Call": ["Yes", "No"], "Sir Meeting/Call": ["Yes", "No"], IC: ["Yes", "No"] }),
  ];
}
