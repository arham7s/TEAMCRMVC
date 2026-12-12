/**
 * CHANGED: end-of-day auto-log. Builds a draft of the day's log from what already happened:
 * calendar meetings (that have started), evaluations filled that day, follow-ups completed and
 * decks added. Nothing is written until you tick what to keep.
 */
import type { AnyEntry, AppData, Company, DailyLog, EntryKind, ICMeeting, InvestmentCall, ISODate, MeetingType, OtherTask } from "../domain/types";
import { EVAL_VERDICTS, type Evaluation } from "../domain/evaluation";
import { guessCompany, guessKind, type CalEvent } from "../data/calendar";
import { emptyLog } from "./selectors";
import { normName, uid } from "../lib/text";
import { todayISO } from "../lib/dates";

export type DraftKind = "calls" | "ics" | "other";
export interface DraftItem {
  id: string;
  kind: DraftKind;
  /** Shown in the list. */
  title: string;
  sub: string;
  time?: string;
  on: boolean;
  /** Company to link (created if new). */
  companyName?: string;
  /** Entry without companyId (filled in when applied). */
  entry: Omit<InvestmentCall, "companyId"> | Omit<ICMeeting, "companyId"> | Omit<OtherTask, "companyId">;
  evalId?: string;
  source: "calendar" | "evaluation" | "followup" | "deck" | "reminder";
}

const OUTCOME = { strong: "interesting", maybe: "evaluating", pass: "pass" } as const;
const MT: Record<string, MeetingType> = { intro: "intro", followup: "followup", dd: "diligence", other: "discussion" };
const LOG_KINDS: EntryKind[] = ["calls", "ics", "outreach", "preIc", "postIc", "other"];

export function evalSummary(e: Evaluation): string {
  return [
    EVAL_VERDICTS.find((v) => v.value === e.verdict)?.label,
    e.nextSteps?.trim() && `Next: ${e.nextSteps.trim().replace(/\s*\n\s*/g, "; ")}`,
    e.duration ? `${Math.max(1, Math.round(e.duration / 60))} min call` : "",
  ].filter(Boolean).join(" · ");
}

export function buildDayDraft(d: AppData, date: ISODate, events: CalEvent[], opts: { hidden?: Set<string>; now?: Date; log?: DailyLog } = {}): DraftItem[] {
  const now = opts.now ?? new Date();
  const nowHM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const stamp = now.toISOString();
  const log = opts.log ?? d.logs[date] ?? emptyLog(date);
  const all = LOG_KINDS.flatMap((k) => (log[k] as AnyEntry[]).map((e) => ({ k, e })));
  const loggedCal = new Set(all.map((x) => x.e.calendarEventId).filter(Boolean));
  const loggedCo = (k: EntryKind) => new Set((log[k] as AnyEntry[]).map((e) => (e as { companyId?: string }).companyId).filter(Boolean));
  const callsCo = loggedCo("calls"), icsCo = loggedCo("ics");
  const otherTitles = new Set(log.other.map((o) => normName(o.title)));
  const companies = Object.values(d.companies);
  const byName = (n: string) => companies.find((c) => normName(c.name) === normName(n));
  const evals = Object.values(d.evals ?? {}).filter((e) => e.date === date && !e.loggedCall);
  const usedEvals = new Set<string>();
  const out: DraftItem[] = [];

  for (const ev of events) {
    if (ev.allDay || opts.hidden?.has(ev.id) || loggedCal.has(ev.id)) continue;
    if (date === todayISO() && ev.start > nowHM) continue; // hasn't happened yet
    const g = guessKind(ev);
    const name = guessCompany(ev, companies);
    const co = name ? byName(name) : undefined;
    const linked = evals.find((e) => e.calendarEventId === ev.id) ?? (co ? evals.find((e) => e.companyId === co.id && !e.calendarEventId) : undefined);
    if (g.kind === "other" || !name) {
      if (otherTitles.has(normName(ev.title))) continue;
      out.push({ id: "cal:" + ev.id, kind: "other", title: ev.title, sub: `Calendar · ${ev.start}–${ev.end}`, time: ev.start, on: true, companyName: co?.name, source: "calendar",
        entry: { id: uid("e"), title: ev.title, category: "internal", status: "completed", time: ev.start, calendarEventId: ev.id, createdAt: stamp, updatedAt: stamp } });
      continue;
    }
    if (g.kind === "ics") {
      if (co && icsCo.has(co.id)) continue;
      out.push({ id: "cal:" + ev.id, kind: "ics", title: name, sub: `IC meeting · ${ev.start}–${ev.end}`, time: ev.start, on: true, companyName: name, source: "calendar",
        entry: { id: uid("e"), icType: g.icType ?? "ic", notes: ev.title, time: ev.start, calendarEventId: ev.id, createdAt: stamp, updatedAt: stamp } });
      continue;
    }
    if (co && callsCo.has(co.id)) continue;
    if (linked) usedEvals.add(linked.id);
    const notes = linked ? [ev.title, evalSummary(linked)].filter(Boolean).join(" · ") : ev.title;
    out.push({ id: "cal:" + ev.id, kind: "calls", title: name, sub: `Call · ${ev.start}–${ev.end}${linked ? " · with your evaluation" : ""}`, time: ev.start, on: true, companyName: name, evalId: linked?.id, source: "calendar",
      entry: { id: uid("e"), meetingType: linked?.callType ? MT[linked.callType] : g.meetingType ?? "intro", outcome: linked?.verdict ? OUTCOME[linked.verdict] : undefined, notes, time: ev.start, calendarEventId: ev.id, createdAt: stamp, updatedAt: stamp } });
  }

  for (const e of evals) {
    if (usedEvals.has(e.id) || (e.companyId && callsCo.has(e.companyId))) continue;
    if (e.calendarEventId && loggedCal.has(e.calendarEventId)) continue;
    out.push({ id: "ev:" + e.id, kind: "calls", title: e.companyName, sub: `Evaluation call${e.verdict ? ` · ${EVAL_VERDICTS.find((v) => v.value === e.verdict)?.label.split(" — ")[0]}` : ""}`, on: true, companyName: e.companyName, evalId: e.id, source: "evaluation",
      entry: { id: uid("e"), meetingType: MT[e.callType ?? "intro"] ?? "intro", outcome: e.verdict ? OUTCOME[e.verdict] : undefined, notes: evalSummary(e) || "Evaluation call", calendarEventId: e.calendarEventId, createdAt: stamp, updatedAt: stamp } });
  }

  for (const f of Object.values(d.followups)) {
    if (f.status !== "completed" || f.completedAt?.slice(0, 10) !== date) continue;
    const title = `Follow-up: ${f.task}`;
    if (otherTitles.has(normName(title))) continue;
    const cn = f.companyId ? d.companies[f.companyId]?.name : undefined;
    out.push({ id: "fu:" + f.id, kind: "other", title, sub: `Completed follow-up${cn ? ` · ${cn}` : ""}`, on: true, companyName: cn, source: "followup",
      entry: { id: uid("e"), title, category: "other", status: "completed", createdAt: stamp, updatedAt: stamp } });
  }

  // CHANGED: reminders ticked off that day (offered, unticked — you choose which were work).
  for (const r of Object.values(d.reminders ?? {})) {
    if (!r.done || r.doneAt?.slice(0, 10) !== date) continue;
    const title = r.person ? `${r.text} (${r.person})` : r.text;
    if (otherTitles.has(normName(title))) continue;
    out.push({ id: "rm:" + r.id, kind: "other", title, sub: "Reminder done", on: false, source: "reminder",
      entry: { id: uid("e"), title, category: "other", status: "completed", createdAt: stamp, updatedAt: stamp } });
  }
  for (const f of Object.values(d.files ?? {})) {
    if (f.tag !== "deck" || f.createdAt.slice(0, 10) !== date || !f.companyId) continue;
    const cn = d.companies[f.companyId]?.name;
    if (!cn) continue;
    const title = `Pitch deck review — ${cn}`;
    if (otherTitles.has(normName(title))) continue;
    out.push({ id: "deck:" + f.id, kind: "other", title, sub: `Deck added · ${f.name}`, on: false, companyName: cn, source: "deck",
      entry: { id: uid("e"), title, category: "deck", status: "completed", createdAt: stamp, updatedAt: stamp } });
  }
  return out.sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));
}

/** Turns the ticked items into a log update + any new companies to create. */
export function applyDayDraft(d: AppData, items: DraftItem[], extraCompanies: Record<string, Company> = {}): { companies: Company[]; apply: (l: DailyLog) => DailyLog; evalIds: string[] } {
  const now = new Date().toISOString();
  const known = { ...d.companies, ...extraCompanies };
  const made: Company[] = [];
  const idFor = (name?: string): string | undefined => {
    const n = name?.trim();
    if (!n) return undefined;
    const hit = Object.values(known).find((c) => normName(c.name) === normName(n)) ?? made.find((c) => normName(c.name) === normName(n));
    if (hit) return hit.id;
    const c: Company = { id: uid("c"), name: n, createdAt: now, updatedAt: now };
    made.push(c);
    return c.id;
  };
  const chosen = items.filter((i) => i.on).map((i) => ({ i, entry: { ...i.entry, companyId: idFor(i.companyName) } as AnyEntry }));
  return {
    companies: made,
    evalIds: chosen.map((x) => x.i.evalId).filter(Boolean) as string[],
    apply: (l) => {
      let next: DailyLog = { ...l };
      for (const { i, entry } of chosen) {
        if (i.kind !== "other" && !(entry as { companyId?: string }).companyId) continue;
        next = { ...next, [i.kind]: [...(next[i.kind] as AnyEntry[]), entry] } as DailyLog;
      }
      return { ...next, updatedAt: now };
    },
  };
}
