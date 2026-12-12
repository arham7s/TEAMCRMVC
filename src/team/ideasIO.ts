import type { Company } from "../domain/types";
import { normName, uid } from "../lib/text";
import { IDEA_COLUMNS, type Idea, type IdeaSheet } from "./types";

/** Read the Ideas tracker workbook (or rows pasted from it) into Idea records. */

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
/** "6 Jan 2026", "23/07/2026" (day first), "2026-01-06", "2026-01-06 00:00:00" → YYYY-MM-DD. */
export function parseIdeaDate(raw: string | undefined): string | undefined {
  const s = (raw ?? "").trim();
  if (!s) return undefined;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})/);
  if (m) { const mo = MON[m[2].slice(0, 4).toLowerCase()] ?? MON[m[2].slice(0, 3).toLowerCase()]; if (mo) return `${m[3]}-${pad(mo)}-${pad(+m[1])}`; }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return undefined;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const ALIASES: Record<string, keyof Idea> = {
  srno: "srNo", sno: "srNo", no: "srNo", serial: "srNo", date: "date", startup: "startup", company: "startup", startupname: "startup",
  oneliner: "oneLiner", description: "oneLiner", status: "status", sector: "sector", location: "location", city: "location",
  website: "website", url: "website", linkedin: "linkedin", founder: "founder", founders: "founder", comment: "comment", comments: "comment",
  competitorsifany: "competitors", competitors: "competitors", additionalnotes: "notes", notes: "notes", pitchdeck: "pitchDeck", deck: "pitchDeck",
  repliedby: "repliedBy", reply: "repliedBy", evaluatedby: "evaluatedBy", evaluation: "evaluatedBy",
};

export interface ParsedSheet { sheet: IdeaSheet; name: string; ideas: Omit<Idea, "id" | "createdAt" | "updatedAt">[] }

/** Which tab a sheet belongs to: by its name first, then by its columns. */
function sheetKind(name: string, header: string[]): IdeaSheet {
  if (/mail|rishabh/i.test(name)) return "mails";
  if (/inbound/i.test(name)) return "inbound";
  const h = header.map(norm);
  return h.includes("reply") && !h.includes("founder") ? "mails" : "inbound";
}

/** Rows of one sheet → ideas. Finds the header row (the one with "Startup"); without one, uses the tab's column order. */
export function rowsToIdeas(rows: string[][], name: string, fallback: IdeaSheet): ParsedSheet | null {
  const hi = rows.slice(0, 12).findIndex((r) => r.some((c) => /^\s*(startup|company)\s*(name)?\s*$/i.test(c ?? "")));
  let keys: (keyof Idea | null)[];
  let body: string[][];
  let sheet: IdeaSheet;
  if (hi >= 0) {
    keys = rows[hi].map((c) => ALIASES[norm(c ?? "")] ?? null);
    body = rows.slice(hi + 1);
    sheet = sheetKind(name, rows[hi]);
  } else {
    sheet = fallback;
    keys = IDEA_COLUMNS[sheet].map((c) => c.key);
    body = rows;
  }
  if (!keys.includes("startup")) return null;
  const ideas: ParsedSheet["ideas"] = [];
  for (const r of body) {
    const it: Record<string, unknown> = { sheet };
    keys.forEach((k, i) => { const v = (r[i] ?? "").trim(); if (k && v) it[k] = v; });
    if (!it.startup) continue;
    if (it.srNo !== undefined) { const n = parseInt(String(it.srNo), 10); it.srNo = Number.isFinite(n) ? n : undefined; }
    if (it.date) it.date = parseIdeaDate(String(it.date)) ?? undefined;
    ideas.push(it as ParsedSheet["ideas"][number]);
  }
  return { sheet, name, ideas };
}

/**
 * New ideas only: a row already in the tracker (same tab, startup and date) is skipped, so
 * importing the same workbook twice adds nothing. Repeats inside the file are kept, as in Excel.
 */
export function splitNew(parsed: ParsedSheet["ideas"], existing: Idea[]) {
  const key = (i: { sheet: string; startup: string; date?: string }) => `${i.sheet}|${normName(i.startup)}|${i.date ?? ""}`;
  const seen = new Set(existing.map(key));
  const fresh: ParsedSheet["ideas"] = [], dupes: ParsedSheet["ideas"] = [];
  for (const p of parsed) (seen.has(key(p)) ? dupes : fresh).push(p);
  return { fresh, dupes };
}

export function materialise(list: ParsedSheet["ideas"], existing: Idea[]): Idea[] {
  const now = new Date().toISOString();
  const next: Record<IdeaSheet, number> = {
    inbound: Math.max(0, ...existing.filter((i) => i.sheet === "inbound").map((i) => i.srNo ?? 0)),
    mails: Math.max(0, ...existing.filter((i) => i.sheet === "mails").map((i) => i.srNo ?? 0)),
  };
  return list.map((p) => ({ ...p, id: uid("i"), srNo: p.srNo ?? ++next[p.sheet], createdAt: now, updatedAt: now }));
}

/** Company to create (or the existing one to link) when an idea moves to the pipeline. */
export function companyForIdea(idea: Idea, companies: Record<string, Company>): { company: Company; created: boolean } {
  const existing = Object.values(companies).find((c) => normName(c.name) === normName(idea.startup));
  const now = new Date().toISOString();
  if (existing) return { company: existing, created: false };
  return {
    created: true,
    company: {
      id: uid("c"), name: idea.startup.trim(), sector: idea.sector, founder: idea.founder, website: idea.website, linkedin: idea.linkedin,
      source: idea.sheet === "inbound" ? "Inbound" : "Referral", stage: "sourced", stageUpdatedAt: now, stageLog: [{ stage: "sourced", at: now }],
      nextStep: idea.comment ? undefined : "First call with the founder", createdAt: now, updatedAt: now,
    },
  };
}

export const isPassedIdea = (i: Idea) => /pass/i.test(i.status ?? "") || !!i.passReason;
