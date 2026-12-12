import { isOffDay } from "./away";
/**
 * Pure business logic: counts, activity feeds, company timelines, summaries.
 * No React, no storage — everything derives from AppData so every view stays
 * consistent with the same underlying records.
 */
import type {
  AnyEntry, AppData, Company, CountKind, DailyLog, EntryKind, Followup, ISODate, OtherTask, Outreach,
} from "../domain/types";
import {
  CALL_OUTCOMES, COUNT_KINDS, IC_DECISIONS, IC_TYPES, KIND_META, MEETING_TYPES, NOTE_STATUSES, OUTREACH_CHANNELS,
  OUTREACH_STATUSES, TASK_CATEGORIES, TASK_STATUSES, optionLabel, optionTone, type Tone,
} from "../domain/options";
import {
  addDays, eachDay, endOfMonth, formatDate, formatDayMonth, fromISO, inRange, startOfMonth, startOfWeek, todayISO,
} from "../lib/dates";
import { matchScore, normName } from "../lib/text";
import { parseLooseDate } from "../lib/dates";

export function emptyLog(date: ISODate): DailyLog {
  const now = new Date().toISOString();
  return { date, calls: [], ics: [], outreach: [], preIc: [], postIc: [], other: [], quickCounts: {}, priorities: [], createdAt: now, updatedAt: now };
}

export function logHasContent(l: DailyLog | undefined): boolean {
  if (!l) return false;
  return l.calls.length + l.ics.length + l.outreach.length + l.preIc.length + l.postIc.length + l.other.length > 0
    || Object.values(l.quickCounts).some((n) => (n ?? 0) > 0)
    || !!l.keyWork?.trim() || l.priorities.some((p) => p.trim());
}

export type Counts = Record<CountKind, number> & { otherTotal: number; otherCompleted: number };
export const zeroCounts = (): Counts => ({ calls: 0, ics: 0, outreach: 0, preIc: 0, postIc: 0, otherTotal: 0, otherCompleted: 0 });

export function countsForLog(l: DailyLog | undefined): Counts {
  const c = zeroCounts();
  if (!l) return c;
  for (const k of COUNT_KINDS) c[k] = l[k].length + (l.quickCounts[k] ?? 0);
  c.otherTotal = l.other.length;
  c.otherCompleted = l.other.filter((t) => t.status === "completed").length;
  return c;
}
export function addCounts(a: Counts, b: Counts): Counts {
  const o = zeroCounts();
  (Object.keys(o) as (keyof Counts)[]).forEach((k) => (o[k] = a[k] + b[k]));
  return o;
}
export function logsInRange(d: AppData, from: ISODate, to: ISODate): DailyLog[] {
  return Object.values(d.logs).filter((l) => inRange(l.date, from, to)).sort((a, b) => a.date.localeCompare(b.date));
}
export function countsForRange(d: AppData, from: ISODate, to: ISODate): Counts {
  return logsInRange(d, from, to).reduce((acc, l) => addCounts(acc, countsForLog(l)), zeroCounts());
}

export const companyName = (d: AppData, id?: string) => (id ? d.companies[id]?.name ?? "Unknown company" : "");

/* ---------------------------------------------------------------- events */

export interface ActivityEvent {
  key: string;
  date: ISODate;
  time?: string;
  kind: EntryKind | "followup" | "quick";
  countKind?: CountKind;
  label: string; // "Investment Call"
  headline: string; // "Intro Call" / "Pre-IC Note completed"
  status?: string;
  tone?: Tone;
  companyId?: string;
  companyName?: string;
  notes?: string;
  docLink?: string;
  docFileId?: string;
  entryId?: string;
  /** CHANGED (Deal Desk): team member who logged it. */
  by?: string;
  quantity?: number;
}

function entryHeadline(kind: EntryKind, e: AnyEntry): { headline: string; status?: string; tone?: Tone } {
  switch (kind) {
    case "calls": {
      const c = e as import("../domain/types").InvestmentCall;
      return { headline: optionLabel(MEETING_TYPES, c.meetingType), status: optionLabel(CALL_OUTCOMES, c.outcome), tone: optionTone(CALL_OUTCOMES, c.outcome) };
    }
    case "ics": {
      const c = e as import("../domain/types").ICMeeting;
      return { headline: c.icType === "other" ? "IC meeting" : `${optionLabel(IC_TYPES, c.icType)} meeting`, status: optionLabel(IC_DECISIONS, c.decision), tone: optionTone(IC_DECISIONS, c.decision) };
    }
    case "outreach": {
      const o = e as Outreach;
      const ch = optionLabel(OUTREACH_CHANNELS, o.channel);
      const h: Record<Outreach["status"], string> = {
        sent: `Outreach sent via ${ch}`, replied: `Founder replied (${ch})`, scheduled: "Meeting scheduled",
        followup: `Outreach via ${ch} · follow-up required`, no_response: `No response (${ch})`, not_interested: "Not interested",
      };
      return { headline: h[o.status], status: optionLabel(OUTREACH_STATUSES, o.status), tone: optionTone(OUTREACH_STATUSES, o.status) };
    }
    case "preIc":
    case "postIc": {
      const n = e as import("../domain/types").EvaluationNote;
      const st = optionLabel(NOTE_STATUSES, n.status);
      return { headline: `${KIND_META[kind].singular} ${st.toLowerCase()}`, status: st, tone: optionTone(NOTE_STATUSES, n.status) };
    }
    case "other": {
      const t = e as OtherTask;
      return { headline: t.title, status: optionLabel(TASK_STATUSES, t.status), tone: optionTone(TASK_STATUSES, t.status) };
    }
  }
}

export function eventsForLog(d: AppData, l: DailyLog): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  for (const kind of ["calls", "ics", "outreach", "preIc", "postIc", "other"] as EntryKind[]) {
    for (const e of l[kind] as AnyEntry[]) {
      const cid = (e as { companyId?: string }).companyId;
      const h = entryHeadline(kind, e);
      out.push({
        key: `${l.date}:${kind}:${e.id}`, date: l.date, time: e.time, kind,
        countKind: kind === "other" ? undefined : kind,
        label: kind === "other" ? optionLabel(TASK_CATEGORIES, (e as OtherTask).category) : KIND_META[kind].singular,
        ...h, companyId: cid, companyName: cid ? companyName(d, cid) : undefined,
        notes: e.notes, docLink: (e as { docLink?: string }).docLink, docFileId: (e as { docFileId?: string }).docFileId, entryId: e.id, by: (e as { createdBy?: string }).createdBy,
      });
    }
  }
  for (const k of COUNT_KINDS) {
    const q = l.quickCounts[k] ?? 0;
    if (q > 0) out.push({ key: `${l.date}:quick:${k}`, date: l.date, kind: "quick", countKind: k, label: KIND_META[k].label, headline: `${q} logged via quick count`, quantity: q });
  }
  return out;
}

const timeKey = (e: ActivityEvent) => e.time ?? "99:99";
export function eventsInRange(d: AppData, from: ISODate, to: ISODate): ActivityEvent[] {
  return logsInRange(d, from, to).flatMap((l) => eventsForLog(d, l))
    .sort((a, b) => b.date.localeCompare(a.date) || timeKey(a).localeCompare(timeKey(b)));
}
export function allEvents(d: AppData): ActivityEvent[] {
  return eventsInRange(d, "0000-01-01", "9999-12-31");
}

export function followupEvent(d: AppData, f: Followup): ActivityEvent {
  return {
    key: `fu:${f.id}`, date: f.sourceDate, kind: "followup", label: "Follow-up",
    headline: `Follow-up: ${f.task}`, status: f.status === "pending" ? `Due ${formatDayMonth(f.dueDate)}` : f.status === "completed" ? "Completed" : "Cancelled",
    tone: f.status === "completed" ? "good" : f.status === "cancelled" ? "neutral" : "warn",
    companyId: f.companyId, companyName: f.companyId ? companyName(d, f.companyId) : undefined,
  };
}

/* ------------------------------------------------------------- companies */

export interface CompanyStats {
  company: Company;
  total: number;
  lastDate?: ISODate;
  firstDate?: ISODate;
  kinds: Partial<Record<EntryKind, number>>;
  latest?: ActivityEvent;
  openFollowups: number;
}

export function companyStats(d: AppData): Record<string, CompanyStats> {
  const out: Record<string, CompanyStats> = {};
  for (const c of Object.values(d.companies)) out[c.id] = { company: c, total: 0, kinds: {}, openFollowups: 0 };
  const logs = Object.values(d.logs).sort((a, b) => a.date.localeCompare(b.date));
  for (const l of logs) {
    for (const ev of eventsForLog(d, l)) {
      if (!ev.companyId || !out[ev.companyId]) continue;
      const s = out[ev.companyId];
      s.total++;
      s.kinds[ev.kind as EntryKind] = (s.kinds[ev.kind as EntryKind] ?? 0) + 1;
      s.firstDate = s.firstDate ?? l.date;
      s.lastDate = l.date;
      s.latest = ev;
    }
  }
  for (const f of Object.values(d.followups)) if (f.companyId && f.status === "pending" && out[f.companyId]) out[f.companyId].openFollowups++;
  return out;
}

export function companyTimeline(d: AppData, companyId: string): ActivityEvent[] {
  const evs = allEvents(d).filter((e) => e.companyId === companyId);
  const fus = Object.values(d.followups).filter((f) => f.companyId === companyId).map((f) => followupEvent(d, f));
  return [...evs, ...fus].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || timeKey(a).localeCompare(timeKey(b))); // CHANGED: tolerate missing dates
}

export function recentCompanies(d: AppData, n = 8): Company[] {
  const stats = companyStats(d);
  return Object.values(stats)
    .sort((a, b) => (b.lastDate ?? b.company.updatedAt.slice(0, 10)).localeCompare(a.lastDate ?? a.company.updatedAt.slice(0, 10)) || b.company.updatedAt.localeCompare(a.company.updatedAt))
    .slice(0, n).map((s) => s.company);
}
export function frequentCompanies(d: AppData, n = 6): CompanyStats[] {
  return Object.values(companyStats(d)).filter((s) => s.total > 0).sort((a, b) => b.total - a.total || (b.lastDate ?? "").localeCompare(a.lastDate ?? "")).slice(0, n);
}

export function findCompanyByName(d: AppData, name: string): Company | undefined {
  const k = normName(name);
  return Object.values(d.companies).find((c) => normName(c.name) === k);
}

export function suggestCompanies(d: AppData, q: string, n = 6): Company[] {
  if (!q.trim()) return recentCompanies(d, n);
  return Object.values(d.companies)
    .map((c) => ({ c, s: Math.max(matchScore(c.name, q), matchScore(c.founder ?? "", q) * 0.5, matchScore(c.sector ?? "", q) * 0.3) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name)).slice(0, n).map((x) => x.c);
}

export function knownSectors(d: AppData): string[] {
  const set = new Map<string, string>();
  for (const c of Object.values(d.companies)) if (c.sector) set.set(c.sector.toLowerCase(), c.sector);
  return [...set.values()].sort();
}

/* ------------------------------------------------------------- follow-ups */

export function pendingFollowups(d: AppData): Followup[] {
  return Object.values(d.followups).filter((f) => f.status === "pending")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || prioRank(b.priority) - prioRank(a.priority));
}
const prioRank = (p: Followup["priority"]) => (p === "high" ? 3 : p === "medium" ? 2 : 1);
export const isOverdue = (f: Followup, today = todayISO()) => f.status === "pending" && f.dueDate < today;

/* ------------------------------------------------------------ consistency */

/** Working days in the last `n` days (before today) with nothing logged, newest first. */
export function missedDays(d: AppData, n = 14, today = todayISO()): ISODate[] {
  const from = toISOAdd(today, -n);
  return eachDay(from, toISOAdd(today, -1))
    .filter((x) => d.settings.workingDays.includes(fromISO(x).getDay()) && !logHasContent(d.logs[x]) && !isOffDay(d, x)) // CHANGED: skip leave/holidays
    .reverse();
}
const toISOAdd = (s: ISODate, k: number) => { const x = fromISO(s); x.setDate(x.getDate() + k); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

export function loggingConsistency(d: AppData, today = todayISO()) {
  const days = eachDay(startOfMonth(today), today);
  const working = days.filter((x) => d.settings.workingDays.includes(fromISO(x).getDay()) && !isOffDay(d, x)); // CHANGED: leave/holidays aren't working days
  const logged = working.filter((x) => logHasContent(d.logs[x])).length;
  return { logged, working: working.length };
}

/** Most recent log strictly before `date` that has priorities. */
export function previousLogWithPriorities(d: AppData, date: ISODate): DailyLog | undefined {
  return Object.values(d.logs).filter((l) => l.date < date && l.priorities.some((p) => p.trim()))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

/* -------------------------------------------------------------- summaries */

export interface PeriodSummary {
  from: ISODate;
  to: ISODate;
  counts: Counts;
  daysLogged: number;
  companiesWorkedOn: { id: string; name: string; touches: number }[];
  completedWork: string[];
  keyWork: { date: ISODate; text: string }[];
  pendingFollowups: Followup[];
  priorities: string[];
}

export function summarize(d: AppData, from: ISODate, to: ISODate): PeriodSummary {
  const logs = logsInRange(d, from, to);
  const counts = logs.reduce((acc, l) => addCounts(acc, countsForLog(l)), zeroCounts());
  const touches = new Map<string, number>();
  const completed: string[] = [];
  for (const l of logs) {
    for (const ev of eventsForLog(d, l)) {
      if (ev.companyId) touches.set(ev.companyId, (touches.get(ev.companyId) ?? 0) + 1);
    }
    for (const n of l.preIc) if (n.status === "completed" || n.status === "review") completed.push(`Pre-IC note ${n.status === "review" ? "sent for review" : "completed"} — ${companyName(d, n.companyId)}`);
    for (const n of l.postIc) if (n.status === "completed" || n.status === "review") completed.push(`Post-IC note ${n.status === "review" ? "sent for review" : "completed"} — ${companyName(d, n.companyId)}`);
    for (const t of l.other) if (t.status === "completed") completed.push(t.companyId ? `${t.title} — ${companyName(d, t.companyId)}` : t.title);
    for (const ic of l.ics) completed.push(`${optionLabel(IC_TYPES, ic.icType)} meeting — ${companyName(d, ic.companyId)}${ic.decision ? ` (${optionLabel(IC_DECISIONS, ic.decision)})` : ""}`);
  }
  const lastLog = logs[logs.length - 1];
  return {
    from, to, counts, daysLogged: logs.filter(logHasContent).length,
    companiesWorkedOn: [...touches.entries()].map(([id, n]) => ({ id, name: companyName(d, id), touches: n }))
      .sort((a, b) => b.touches - a.touches || a.name.localeCompare(b.name)),
    completedWork: completed,
    keyWork: logs.filter((l) => l.keyWork?.trim()).map((l) => ({ date: l.date, text: l.keyWork!.trim() })),
    pendingFollowups: pendingFollowups(d),
    priorities: lastLog?.priorities.filter((p) => p.trim()) ?? [],
  };
}

export function summaryText(d: AppData, s: PeriodSummary, title: string): string {
  const fmt = d.settings.dateFormat;
  const L: string[] = [title, ""];
  L.push(`Companies Reached Out: ${s.counts.outreach}`);
  L.push(`Investment Calls: ${s.counts.calls}`);
  L.push(`IC Meetings: ${s.counts.ics}`);
  L.push(`Pre-IC Notes: ${s.counts.preIc}`);
  L.push(`Post-IC Notes: ${s.counts.postIc}`);
  L.push(`Other Tasks Completed: ${s.counts.otherCompleted}`);
  L.push("");
  L.push(`Companies Worked On (${s.companiesWorkedOn.length}):`);
  s.companiesWorkedOn.length ? s.companiesWorkedOn.forEach((c) => L.push(`• ${c.name}`)) : L.push("• —");
  L.push("");
  L.push("Completed Work:");
  s.completedWork.length ? s.completedWork.forEach((c) => L.push(`• ${c}`)) : L.push("• —");
  if (s.keyWork.length) {
    L.push("", "Key Work:");
    s.keyWork.forEach((k) => L.push(`• ${formatDayMonth(k.date)}: ${k.text.replace(/\s*\n\s*/g, "; ")}`));
  }
  L.push("", "Pending Follow-ups:");
  s.pendingFollowups.length
    ? s.pendingFollowups.forEach((f) => L.push(`• ${f.companyId ? companyName(d, f.companyId) + " — " : ""}${f.task} (due ${formatDate(f.dueDate, fmt)})`))
    : L.push("• None");
  return L.join("\n");
}

/* ------------------------------------------------------------- analytics */

export interface SeriesPoint { key: string; label: string; values: number[] }

export function dailySeries(d: AppData, from: ISODate, to: ISODate, pick: (c: Counts) => number[]): SeriesPoint[] {
  return eachDay(from, to).map((day) => ({ key: day, label: formatDayMonth(day), values: pick(countsForLog(d.logs[day])) }));
}
export function weeklySeries(d: AppData, from: ISODate, to: ISODate, pick: (c: Counts, logs: DailyLog[]) => number[]): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (let w = startOfWeek(from); w <= to; w = addDays(w, 7)) {
    const a = w < from ? from : w;
    const b = addDays(w, 6) > to ? to : addDays(w, 6);
    const logs = logsInRange(d, a, b);
    out.push({ key: w, label: formatDayMonth(w), values: pick(logs.reduce((acc, l) => addCounts(acc, countsForLog(l)), zeroCounts()), logs) });
  }
  return out;
}
export function notesCompleted(logs: DailyLog[]): [number, number] {
  let pre = 0, post = 0;
  for (const l of logs) {
    pre += l.preIc.filter((n) => n.status === "completed" || n.status === "review").length;
    post += l.postIc.filter((n) => n.status === "completed" || n.status === "review").length;
  }
  return [pre, post];
}
export const monthRange = (anyDay: ISODate): [ISODate, ISODate] => [startOfMonth(anyDay), endOfMonth(anyDay)];

/* ---------------------------------------------------------------- search */

export type SearchHit =
  | { type: "company"; id: string; title: string; sub: string }
  | { type: "event"; event: ActivityEvent; title: string; sub: string }
  | { type: "followup"; followup: Followup; title: string; sub: string }
  | { type: "date"; date: ISODate; title: string; sub: string }
  | { type: "prospect"; prospect: import("../domain/types").Prospect; title: string; sub: string };

export function search(d: AppData, q: string, limit = 30): SearchHit[] {
  const query = q.trim();
  if (!query) return [];
  const hits: { h: SearchHit; s: number }[] = [];
  const date = parseLooseDate(query);
  if (date) {
    const c = countsForLog(d.logs[date]);
    hits.push({ s: 200, h: { type: "date", date, title: formatDate(date, d.settings.dateFormat), sub: d.logs[date] ? `${c.calls} calls · ${c.ics} IC · ${c.outreach} outreach · ${c.preIc} pre-IC · ${c.postIc} post-IC` : "Nothing logged — open to log this day" } });
  }
  for (const c of Object.values(d.companies)) {
    const s = Math.max(matchScore(c.name, query) + 50, matchScore(c.sector ?? "", query), matchScore(c.founder ?? "", query));
    if (s > 0 && (matchScore(c.name, query) || matchScore(c.sector ?? "", query) || matchScore(c.founder ?? "", query)))
      hits.push({ s, h: { type: "company", id: c.id, title: c.name, sub: [c.sector, c.founder].filter(Boolean).join(" · ") || "Company" } });
  }
  for (const ev of allEvents(d)) {
    const text = [ev.companyName, ev.headline, ev.notes, ev.label, ev.status].filter(Boolean).join(" ");
    const s = matchScore(text, query);
    if (s) hits.push({ s: s - 10, h: { type: "event", event: ev, title: ev.companyName ? `${ev.companyName} — ${ev.headline}` : ev.headline, sub: `${formatDate(ev.date, d.settings.dateFormat)} · ${ev.label}${ev.notes ? " · " + ev.notes.slice(0, 80) : ""}` } });
  }
  for (const p of Object.values(d.prospects ?? {})) {
    const s = Math.max(matchScore(p.company, query), matchScore(p.founder ?? "", query), matchScore(p.notes ?? "", query) - 20);
    if (s > 0 && !(p.companyId && d.companies[p.companyId] && matchScore(p.company, query))) hits.push({ s: s - 8, h: { type: "prospect", prospect: p, title: p.company, sub: `Outreach Sheet · ${[p.founder, p.sector, p.status].filter(Boolean).join(" · ")}` } });
  }
  for (const f of Object.values(d.followups)) {
    const text = [f.task, f.companyId ? companyName(d, f.companyId) : ""].join(" ");
    const s = matchScore(text, query);
    if (s) hits.push({ s: s - 5, h: { type: "followup", followup: f, title: `${f.companyId ? companyName(d, f.companyId) + " — " : ""}${f.task}`, sub: `Follow-up · due ${formatDate(f.dueDate, d.settings.dateFormat)} · ${f.status}` } });
  }
  return hits.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.h);
}

export function entriesOfKind<K extends EntryKind>(l: DailyLog, k: K) { return l[k]; }
export type { Counts as CountsT };
export function kindTotalLabel(k: CountKind) { return KIND_META[k].label; }
export function outreachCompanies(l: DailyLog): string[] { return l.outreach.map((o) => o.companyId); }
export function isToday(date: ISODate) { return date === todayISO(); }
