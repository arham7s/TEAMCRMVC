/**
 * CHANGED (Affinity-style features): last touch / next step per deal, saved views,
 * funnel + source analytics, duplicate detection and the founder directory.
 */
import type { AppData, Company, DealStage, ISODate, SavedView } from "../domain/types";
import { STAGES, stageOf } from "../domain/pipeline";
import { companyStats, type CompanyStats } from "./selectors";
import { diffDays, todayISO } from "../lib/dates";
import { matchScore, normName } from "../lib/text";

export const ACTIVE_STAGES: DealStage[] = ["sourced", "contacted", "call", "evaluation", "ic", "termsheet"];
const PROGRESS: DealStage[] = ["sourced", "contacted", "call", "evaluation", "ic", "termsheet", "invested"];

/* ------------------------------------------------------------ last touch */

export interface Touch { date: ISODate; what: string }
/** Latest contact per company: log entries, evaluations, completed follow-ups, stage moves. */
export function lastTouches(d: AppData, stats: Record<string, CompanyStats> = companyStats(d)): Map<string, Touch> {
  const m = new Map<string, Touch>();
  const touch = (id: string | undefined, date: ISODate | undefined, what: string) => {
    if (!id || !date) return;
    const cur = m.get(id);
    if (!cur || date > cur.date) m.set(id, { date, what });
  };
  for (const s of Object.values(stats)) touch(s.company.id, s.lastDate, s.latest?.label ?? "Activity");
  for (const e of Object.values(d.evals ?? {})) touch(e.companyId, e.date, "Evaluation");
  for (const f of Object.values(d.followups)) touch(f.companyId, f.completedAt?.slice(0, 10), "Follow-up done");
  for (const c of Object.values(d.companies)) touch(c.id, c.stageUpdatedAt?.slice(0, 10), "Stage changed");
  return m;
}

/* ------------------------------------------------------------- deal rows */

export interface DealRow {
  company: Company;
  stats: CompanyStats;
  stage: DealStage;
  manual: boolean;
  last?: Touch & { days: number };
  /** The written next step, or else the earliest open follow-up. */
  next?: { text: string; due?: ISODate; overdue: boolean; fromFollowup: boolean };
  /** Active deal with nothing planned. */
  noNext: boolean;
}

export function dealRows(d: AppData, today: ISODate = todayISO()): DealRow[] {
  const stats = companyStats(d);
  const touches = lastTouches(d, stats);
  const fuBy = new Map<string, { task: string; dueDate: ISODate }>();
  for (const f of Object.values(d.followups)) {
    if (f.status !== "pending" || !f.companyId) continue;
    const cur = fuBy.get(f.companyId);
    if (!cur || f.dueDate < cur.dueDate) fuBy.set(f.companyId, f);
  }
  return Object.values(stats).map((s) => {
    const c = s.company;
    const { stage, manual } = stageOf(c, s);
    const t = touches.get(c.id);
    const fu = fuBy.get(c.id);
    const next = c.nextStep?.trim()
      ? { text: c.nextStep.trim(), due: c.nextStepDue || undefined, overdue: !!c.nextStepDue && c.nextStepDue < today, fromFollowup: false }
      : fu ? { text: fu.task, due: fu.dueDate, overdue: fu.dueDate < today, fromFollowup: true } : undefined;
    return {
      company: c, stats: s, stage, manual,
      last: t ? { ...t, days: Math.max(0, diffDays(today, t.date)) } : undefined,
      next, noNext: ACTIVE_STAGES.includes(stage) && stage !== "sourced" && !next,
    };
  });
}

/* ----------------------------------------------------------- saved views */

export const DEFAULT_VIEWS: SavedView[] = [
  { id: "v-nonext", name: "No next step", noNext: true },
  { id: "v-quiet", name: "Quiet 14d+", quietDays: 14, stages: ["contacted", "call", "evaluation", "ic", "termsheet"] },
  { id: "v-late", name: "Late stage", stages: ["evaluation", "ic", "termsheet"] },
];

export function viewMatches(r: DealRow, v: SavedView): boolean {
  const c = r.company;
  if (v.q?.trim() && !(matchScore(c.name, v.q) || matchScore(c.sector ?? "", v.q) || matchScore(c.founder ?? "", v.q))) return false;
  if (v.stages?.length && !v.stages.includes(r.stage)) return false;
  const eq = (a?: string, b?: string) => !b || (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
  if (!eq(c.sector, v.sector) || !eq(c.round, v.round) || !eq(c.source, v.source)) return false;
  if (v.quietDays && (!r.last || r.last.days < v.quietDays)) return false;
  if (v.noNext && !r.noNext) return false;
  for (const [k, val] of Object.entries(v.custom ?? {})) if (val && !eq(c.custom?.[k], val)) return false;
  return true;
}

export function viewSummary(v: SavedView, label: (s: DealStage) => string): string {
  const bits: string[] = [];
  if (v.q) bits.push(`“${v.q}”`);
  if (v.stages?.length) bits.push(v.stages.map(label).join(" / "));
  if (v.sector) bits.push(v.sector);
  if (v.round) bits.push(v.round);
  if (v.source) bits.push(`via ${v.source}`);
  if (v.quietDays) bits.push(`quiet ${v.quietDays}d+`);
  if (v.noNext) bits.push("no next step");
  for (const [, val] of Object.entries(v.custom ?? {})) if (val) bits.push(val);
  return bits.join(" · ") || "Everything";
}

/* ---------------------------------------------------------------- funnel */

export interface DealJourney { company: Company; reached: Partial<Record<DealStage, ISODate>>; furthest: DealStage; passed: boolean; passedAt?: DealStage; sourcedOn: ISODate }

/** When each company reached each stage: from logged activity, evaluations and stage moves. */
export function journeys(d: AppData): DealJourney[] {
  const stats = companyStats(d);
  const reached = new Map<string, Partial<Record<DealStage, ISODate>>>();
  const mark = (id: string | undefined, st: DealStage, date: ISODate | undefined) => {
    if (!id || !date || !d.companies[id]) return;
    const r = reached.get(id) ?? {};
    if (!r[st] || date < r[st]!) r[st] = date;
    reached.set(id, r);
  };
  for (const l of Object.values(d.logs)) {
    l.outreach.forEach((e) => mark(e.companyId, "contacted", l.date));
    l.calls.forEach((e) => mark(e.companyId, "call", l.date));
    l.preIc.forEach((e) => mark(e.companyId, "evaluation", l.date));
    l.ics.forEach((e) => mark(e.companyId, "ic", l.date));
    l.postIc.forEach((e) => mark(e.companyId, "ic", l.date));
  }
  for (const e of Object.values(d.evals ?? {})) mark(e.companyId, "evaluation", e.date);
  for (const c of Object.values(d.companies)) for (const h of c.stageLog ?? []) if (h.stage !== "passed") mark(c.id, h.stage, h.at.slice(0, 10));

  return Object.values(d.companies).map((c) => {
    const s = stats[c.id];
    const { stage } = stageOf(c, s);
    const r = { ...(reached.get(c.id) ?? {}) };
    const sourcedOn = [c.createdAt.slice(0, 10), s?.firstDate, ...Object.values(r)].filter(Boolean).sort()[0] as ISODate;
    r.sourced = sourcedOn;
    // The current stage counts as reached (with the date it was set, if known).
    if (stage !== "passed" && !r[stage]) r[stage] = c.stageUpdatedAt?.slice(0, 10) ?? s?.lastDate ?? sourcedOn;
    let furthest: DealStage = "sourced";
    for (const st of PROGRESS) if (r[st]) furthest = st;
    // Reaching a later stage implies the earlier ones.
    for (let i = PROGRESS.indexOf(furthest); i > 0; i--) { const st = PROGRESS[i - 1]; if (!r[st]) r[st] = r[PROGRESS[i]]; }
    return { company: c, reached: r, furthest, passed: stage === "passed", passedAt: stage === "passed" ? furthest : undefined, sourcedOn };
  });
}

export interface FunnelStep { stage: DealStage; label: string; count: number; pctOfTop: number; pctOfPrev: number | null; medianDaysToNext: number | null; passedHere: number }
export interface FunnelReport { steps: FunnelStep[]; total: number; passReasons: { reason: string; count: number; companies: string[] }[] }

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const LABEL = Object.fromEntries(STAGES.map((s) => [s.value, s.label])) as Record<DealStage, string>;

export function funnel(d: AppData, from?: ISODate, to?: ISODate): FunnelReport {
  const js = journeys(d).filter((j) => (!from || j.sourcedOn >= from) && (!to || j.sourcedOn <= to));
  const steps: FunnelStep[] = PROGRESS.map((st, i) => {
    const hit = js.filter((j) => j.reached[st]);
    const next = PROGRESS[i + 1];
    const gaps = next ? js.filter((j) => j.reached[st] && j.reached[next]).map((j) => Math.max(0, diffDays(j.reached[next]!, j.reached[st]!))) : [];
    return { stage: st, label: LABEL[st], count: hit.length, pctOfTop: 0, pctOfPrev: null, medianDaysToNext: median(gaps), passedHere: js.filter((j) => j.passed && j.passedAt === st).length };
  });
  const top = steps[0].count || 1;
  steps.forEach((s, i) => { s.pctOfTop = Math.round((s.count / top) * 100); s.pctOfPrev = i && steps[i - 1].count ? Math.round((s.count / steps[i - 1].count) * 100) : null; });
  const reasons = new Map<string, { reason: string; count: number; companies: string[] }>();
  for (const j of js) {
    if (!j.passed) continue;
    const raw = j.company.passReason?.trim() || "No reason logged";
    const key = raw.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
    const cur = reasons.get(key) ?? { reason: raw, count: 0, companies: [] };
    cur.count++; cur.companies.push(j.company.name);
    reasons.set(key, cur);
  }
  return { steps, total: js.length, passReasons: [...reasons.values()].sort((a, b) => b.count - a.count) };
}

export interface SourceRow { source: string; deals: number; call: number; evaluation: number; ic: number; invested: number; passed: number; callRate: number; icRate: number }
export function sourceReport(d: AppData, from?: ISODate, to?: ISODate): SourceRow[] {
  const js = journeys(d).filter((j) => (!from || j.sourcedOn >= from) && (!to || j.sourcedOn <= to));
  const eventName = new Map((d.settings.outreachEvents ?? []).map((e) => [e.id, e.name]));
  const prospectSource = new Map<string, string>();
  for (const p of Object.values(d.prospects)) if (p.companyId) prospectSource.set(p.companyId, p.eventId ? `Event · ${eventName.get(p.eventId) ?? "event"}` : "Outreach sheet");
  const by = new Map<string, SourceRow>();
  for (const j of js) {
    const src = j.company.source?.trim() || prospectSource.get(j.company.id) || "Not set";
    const key = src.toLowerCase();
    const r = by.get(key) ?? { source: src, deals: 0, call: 0, evaluation: 0, ic: 0, invested: 0, passed: 0, callRate: 0, icRate: 0 };
    r.deals++;
    if (j.reached.call) r.call++;
    if (j.reached.evaluation) r.evaluation++;
    if (j.reached.ic) r.ic++;
    if (j.reached.invested) r.invested++;
    if (j.passed) r.passed++;
    by.set(key, r);
  }
  const rows = [...by.values()];
  rows.forEach((r) => { r.callRate = Math.round((r.call / r.deals) * 100); r.icRate = Math.round((r.ic / r.deals) * 100); });
  return rows.sort((a, b) => (a.source === "Not set" ? 1 : 0) - (b.source === "Not set" ? 1 : 0) || b.ic - a.ic || b.call - a.call || b.deals - a.deals);
}

/* ------------------------------------------------------------ duplicates */

const SUFFIX = /\b(private|pvt|limited|ltd|llp|inc|corp|corporation|co|company|technologies|technology|tech|labs?|solutions|systems|ventures|india|global|ai|hq|app|the)\b/g;
export function coreName(name: string): string {
  return name.toLowerCase().replace(/\.(com|ai|io|in|co|app|tech)\b/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").replace(SUFFIX, " ").replace(/\s+/g, "");
}
function lev(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 9;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = dp[j]; dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return dp[b.length];
}
const host = (u?: string) => (u ? u.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0] : "");

/** Is `b` probably the same company as `a`? Returns a short reason, or null. */
export function sameCompany(a: { name: string; website?: string; email?: string }, b: { name: string; website?: string; email?: string }): string | null {
  if (normName(a.name) === normName(b.name)) return "Same name";
  const ha = host(a.website), hb = host(b.website);
  if (ha && ha === hb) return "Same website";
  const da = a.email?.split("@")[1]?.toLowerCase(), db = b.email?.split("@")[1]?.toLowerCase();
  if (da && da === db && !/gmail|yahoo|outlook|hotmail|icloud|proton/.test(da)) return "Same email domain";
  const ca = coreName(a.name), cb = coreName(b.name);
  if (ca.length >= 3 && ca === cb) return "Same name apart from suffix";
  if (ca.length >= 6 && cb.length >= 6 && lev(ca, cb) <= (Math.min(ca.length, cb.length) >= 9 ? 2 : 1)) return "Very similar name";
  return null;
}

export interface DupPair { a: Company; b: Company; why: string }
const DISMISS = "dealdesk.dupDismissed";
export function dismissedDups(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(DISMISS) || "[]")); } catch { return new Set(); } }
export function dismissDup(a: string, b: string) {
  const s = dismissedDups(); s.add([a, b].sort().join("|"));
  try { localStorage.setItem(DISMISS, JSON.stringify([...s])); } catch { /* ignore */ }
}
export function duplicatePairs(d: AppData, dismissed = dismissedDups()): DupPair[] {
  const list = Object.values(d.companies);
  const out: DupPair[] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (dismissed.has([a.id, b.id].sort().join("|"))) continue;
    const why = sameCompany(a, b);
    if (why) out.push({ a, b, why });
  }
  return out;
}
export function similarCompanies(d: AppData, probe: { name: string; website?: string; email?: string }, exceptId?: string): { company: Company; why: string }[] {
  if (!probe.name.trim()) return [];
  return Object.values(d.companies).filter((c) => c.id !== exceptId).map((c) => ({ company: c, why: sameCompany(probe, c) })).filter((x): x is { company: Company; why: string } => !!x.why);
}

/** Field-by-field merge: `keep` wins, gaps are filled from `drop`. */
export function mergedCompany(keep: Company, drop: Company): Company {
  const pick = <K extends keyof Company>(k: K) => (keep[k] !== undefined && keep[k] !== "" ? keep[k] : drop[k]);
  return {
    ...keep,
    sector: pick("sector"), founder: pick("founder"), phone: pick("phone"), email: pick("email"), linkedin: pick("linkedin"),
    round: pick("round"), source: pick("source"), website: pick("website"), nextStep: pick("nextStep"), nextStepDue: pick("nextStepDue"),
    passReason: pick("passReason"), stage: pick("stage"),
    custom: { ...(drop.custom ?? {}), ...Object.fromEntries(Object.entries(keep.custom ?? {}).filter(([, v]) => v)) },
    stageLog: [...(drop.stageLog ?? []), ...(keep.stageLog ?? [])].sort((x, y) => x.at.localeCompare(y.at)),
    createdAt: keep.createdAt < drop.createdAt ? keep.createdAt : drop.createdAt,
  };
}

/* ------------------------------------------------------------- founders */

export interface FounderCompany { company: Company; stage: DealStage; last?: Touch }
export interface Founder { key: string; name: string; email?: string; phone?: string; linkedin?: string; companies: FounderCompany[]; prospectOnly: string[]; last?: Touch }

/** "Ananya Rao & Riya Shah" → two founders. */
export function splitFounders(s: string | undefined): string[] {
  if (!s?.trim()) return [];
  return s.split(/\s*(?:,|&|\/|\+|;|\band\b)\s*/i).map((x) => x.replace(/\(.*?\)/g, "").trim()).filter((x) => x.length > 1);
}

export function founderDirectory(d: AppData): Founder[] {
  const stats = companyStats(d);
  const touches = lastTouches(d, stats);
  const by = new Map<string, Founder>();
  const get = (name: string) => {
    const key = name.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
    let f = by.get(key);
    if (!f) { f = { key, name, companies: [], prospectOnly: [] }; by.set(key, f); }
    return f;
  };
  for (const c of Object.values(d.companies)) {
    const names = splitFounders(c.founder);
    names.forEach((n, i) => {
      const f = get(n);
      if (i === 0) { f.email = f.email ?? c.email; f.phone = f.phone ?? c.phone; f.linkedin = f.linkedin ?? c.linkedin; }
      const t = touches.get(c.id);
      f.companies.push({ company: c, stage: stageOf(c, stats[c.id]).stage, last: t });
      if (t && (!f.last || t.date > f.last.date)) f.last = t;
    });
  }
  for (const p of Object.values(d.prospects)) {
    if (p.companyId && d.companies[p.companyId]) continue;
    splitFounders(p.founder).forEach((n, i) => {
      const f = get(n);
      if (i === 0) { f.email = f.email ?? p.email; f.phone = f.phone ?? p.phone; f.linkedin = f.linkedin ?? p.linkedin; }
      if (!f.prospectOnly.includes(p.company)) f.prospectOnly.push(p.company);
    });
  }
  // CHANGED (Deal Desk): one founder record across the Ideas tracker and sourcing sheets too.
  for (const i of Object.values(d.ideas ?? {})) {
    const co = i.startup ?? ""; const fn = i.founder ?? "";
    splitFounders(fn).forEach((n, k) => { const f = get(n); if (k === 0 && i.linkedin && /linkedin\.com\/in\//i.test(i.linkedin)) f.linkedin = f.linkedin ?? i.linkedin; if (co && !f.companies.some((x) => x.company.name.toLowerCase() === co.toLowerCase()) && !f.prospectOnly.includes(co)) f.prospectOnly.push(co); });
  }
  const sheets = d.sourcingSheets ?? {};
  for (const r of Object.values(d.sourcing ?? {})) {
    const R = sheets[r.sheetId]?.roles; if (!R?.founder) continue;
    const co = R.startup ? (r.cells[R.startup] ?? "").trim() : "";
    splitFounders(r.cells[R.founder] ?? "").forEach((n, i) => {
      const f = get(n);
      if (i === 0) { f.email = f.email ?? (R.email ? r.cells[R.email] || undefined : undefined); f.phone = f.phone ?? (R.phone ? r.cells[R.phone] || undefined : undefined); f.linkedin = f.linkedin ?? (R.linkedin ? r.cells[R.linkedin] || undefined : undefined); }
      if (co && !f.companies.some((x) => x.company.name.toLowerCase() === co.toLowerCase()) && !f.prospectOnly.includes(co)) f.prospectOnly.push(co);
    });
  }
  // CHANGED (Deal Desk): details typed in on the Founders page win.
  for (const f of by.values()) {
    const c = d.founderContacts?.[f.key];
    if (c) { if (c.email !== undefined) f.email = c.email || undefined; if (c.phone !== undefined) f.phone = c.phone || undefined; if (c.linkedin !== undefined) f.linkedin = c.linkedin || undefined; }
  }
  return [...by.values()].sort((a, b) => (b.last?.date ?? "").localeCompare(a.last?.date ?? "") || a.name.localeCompare(b.name));
}
