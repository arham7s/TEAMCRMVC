/** Outreach Sheet helpers: parsing pasted rows, matching, CSV. */
import type { AppData, Conviction, Prospect, ProspectStatus } from "../domain/types";
import type { Option } from "../domain/options";
import { normName, uid } from "../lib/text";

export const PROSPECT_STATUSES: Option<ProspectStatus>[] = [
  { value: "new", label: "New", tone: "neutral" },
  { value: "shortlisted", label: "Shortlisted", tone: "info" },
  { value: "contacted", label: "Contacted", tone: "good" },
  { value: "skip", label: "Not a fit", tone: "neutral" },
];

export const CONVICTIONS: (Option<Conviction> & { short: string; hint: string })[] = [
  { value: "high", label: "High conviction", short: "High", tone: "good", hint: "Reach out first" },
  { value: "medium", label: "Medium conviction", short: "Medium", tone: "warn", hint: "Worth a look" },
  { value: "low", label: "Low conviction", short: "Low", tone: "neutral", hint: "Long shot" },
];
export const CONVICTION_RANK: Record<Conviction | "none", number> = { high: 0, medium: 1, low: 2, none: 3 };

/** "High", "med", "low conviction", "H"… from a pasted cell. */
function parseConviction(s: string): Conviction | undefined {
  const t = s.trim().toLowerCase().replace(/\s*conviction$/, "");
  if (/^(high|hi|h|strong)$/.test(t)) return "high";
  if (/^(medium|med|mid|m)$/.test(t)) return "medium";
  if (/^(low|lo|l|weak)$/.test(t)) return "low";
  return undefined;
}

export type ProspectDraft = Pick<Prospect, "company" | "founder" | "phone" | "email" | "linkedin" | "sector" | "notes" | "conviction">;

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const isLinkedIn = (s: string) => /linkedin\.com\//i.test(s);
const isPhone = (s: string) => /^\+?[\d\s()./-]{7,}$/.test(s) && (s.match(/\d/g)?.length ?? 0) >= 7;

/**
 * Parse rows pasted from Excel / Google Sheets (tab separated) or CSV.
 * First column is the company. Email, LinkedIn and phone are recognised by
 * their shape wherever they sit; remaining text fills founder, sector, notes.
 */
/** Map a header cell to a field ("Founder name" → founder, "Why relevant" → notes…). */
function headerField(h: string): keyof ProspectDraft | undefined {
  const t = h.trim().toLowerCase();
  if (/^(company|startup|name|company name|startup name)$/.test(t)) return "company";
  if (/founder|ceo|contact person|^contact$/.test(t)) return "founder";
  if (/phone|mobile|whatsapp|number/.test(t)) return "phone";
  if (/e-?mail/.test(t)) return "email";
  if (/linkedin/.test(t)) return "linkedin";
  if (/sector|industry|category|vertical/.test(t)) return "sector";
  if (/conviction|priority|rating/.test(t)) return "conviction";
  if (/why|note|relevant|comment|description|thesis|remark/.test(t)) return "notes";
  return undefined;
}

/**
 * Parse rows pasted from Excel / Google Sheets (tab separated) or CSV.
 * With a header row, columns are mapped by name. Without one, the first
 * column is the company; email, LinkedIn, phone and High/Medium/Low are
 * recognised by shape and the remaining text fills founder, sector, notes.
 */
export function parseProspectRows(text: string): ProspectDraft[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const out: ProspectDraft[] = [];
  let map: (keyof ProspectDraft | undefined)[] | null = null;
  for (const [i, line] of lines.entries()) {
    const cells = (line.includes("\t") ? line.split("\t") : splitCsv(line)).map((c) => c.trim());
    if (i === 0) {
      const fields = cells.map(headerField);
      if (fields[0] === "company" || (fields.includes("company") && fields.filter(Boolean).length >= 2)) { map = fields; continue; }
    }
    if (map) {
      const d: ProspectDraft = { company: "" };
      const extra: string[] = [];
      cells.forEach((c, j) => {
        if (!c) return;
        const f = map![j];
        if (f === "conviction") d.conviction = parseConviction(c);
        else if (f === "notes") d.notes = d.notes ? `${d.notes} · ${c}` : c;
        else if (f && !d[f]) (d as Record<string, string>)[f] = c;
        else if (!f) extra.push(c);
      });
      if (extra.length) d.notes = [d.notes, ...extra].filter(Boolean).join(" · ");
      if (d.company) out.push(d);
      continue;
    }
    const [company, ...rest] = cells;
    if (!company) continue;
    const d: ProspectDraft = { company };
    const text: string[] = [];
    for (const c of rest) {
      if (!c) { text.push(""); continue; }
      if (!d.email && isEmail(c)) d.email = c;
      else if (!d.linkedin && isLinkedIn(c)) d.linkedin = c;
      else if (!d.phone && isPhone(c)) d.phone = c;
      else if (!d.conviction && parseConviction(c)) d.conviction = parseConviction(c);
      else text.push(c);
    }
    const t = text.filter((x, j) => x || j < 2);
    d.founder = t[0] || undefined;
    d.sector = t[1] || undefined;
    d.notes = t.slice(2).filter(Boolean).join(" · ") || undefined;
    out.push(d);
  }
  return out;
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function newProspect(d: ProspectDraft): Prospect {
  const now = new Date().toISOString();
  const clean = (s?: string) => (s && s.trim() ? s.trim() : undefined);
  return {
    id: uid("p"), company: d.company.trim().replace(/\s+/g, " "), founder: clean(d.founder), phone: clean(d.phone),
    email: clean(d.email), linkedin: clean(d.linkedin), sector: clean(d.sector), notes: clean(d.notes),
    conviction: d.conviction, status: "new", createdAt: now, updatedAt: now,
  };
}

export function findProspectByCompany(d: AppData, name: string, exceptId?: string): Prospect | undefined {
  const k = normName(name);
  return Object.values(d.prospects).find((p) => p.id !== exceptId && normName(p.company) === k);
}

export function linkedinUrl(s?: string): string | undefined {
  if (!s) return undefined;
  const t = s.trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/linkedin\.com/i.test(t)) return "https://" + t.replace(/^\/+/, "");
  return `https://www.linkedin.com/in/${t.replace(/^@/, "")}`;
}

const esc = (v: string) => (/[",\r\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""')}"` : v);
export function prospectsCsv(list: Prospect[], eventName?: (id?: string) => string | undefined): string {
  // CHANGED: Event column (blank = Direct outreach) when event names are given.
  const head = ["Company", "Founder", "Phone", "Email", "LinkedIn", "Sector", "Why relevant", "Conviction", "Status", "Contacted on", "Added", ...(eventName ? ["Event"] : [])];
  const label = (s: ProspectStatus) => PROSPECT_STATUSES.find((o) => o.value === s)?.label ?? s;
  const rows = list.map((p) => [p.company, p.founder, p.phone, p.email, p.linkedin, p.sector, p.notes, p.conviction ? p.conviction[0].toUpperCase() + p.conviction.slice(1) : "", label(p.status), p.contactedOn, p.createdAt.slice(0, 10), ...(eventName ? [eventName(p.eventId)] : [])].map((v) => esc(v ?? "")).join(","));
  return "﻿" + [head.join(","), ...rows].join("\r\n") + "\r\n";
}

/* ---------------------------------------------------- CHANGED: sector grouping */

export const NO_SECTOR = "__none__";
/** "FinTech", "fintech ", "Fin-tech" → same group. */
export function sectorKey(s?: string): string {
  const k = (s ?? "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
  return k || NO_SECTOR;
}
export interface SectorGroup { key: string; label: string; items: Prospect[] }
/** Sectors by size (largest first), "No sector" last; label = the most common spelling. */
export function sectorGroups(list: Prospect[]): SectorGroup[] {
  const m = new Map<string, { items: Prospect[]; names: Map<string, number> }>();
  for (const p of list) {
    const k = sectorKey(p.sector);
    const g = m.get(k) ?? { items: [] as Prospect[], names: new Map<string, number>() };
    g.items.push(p);
    const n = (p.sector ?? "").trim().replace(/\s+/g, " ");
    if (n) g.names.set(n, (g.names.get(n) ?? 0) + 1);
    m.set(k, g);
  }
  return [...m.entries()].map(([key, g]) => ({
    key, items: g.items,
    label: key === NO_SECTOR ? "No sector" : [...g.names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
  })).sort((a, b) => (a.key === NO_SECTOR ? 1 : b.key === NO_SECTOR ? -1 : b.items.length - a.items.length || a.label.localeCompare(b.label)));
}
