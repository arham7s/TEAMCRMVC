/**
 * Focus queue: "what should I do next?" computed from everything already
 * logged. Each item says why it is here and what the one useful action is.
 */
import type { AppData, DailyLog, Followup, ISODate, Outreach, Prospect } from "../domain/types";
import { stageOf } from "../domain/pipeline";
import { companyStats, missedDays } from "./selectors";
import { diffDays, todayISO } from "../lib/dates";

export type FocusKind = "overdue" | "due" | "cold" | "nudge" | "prospect" | "note" | "log" | "backup" | "missed";
export interface FocusItem {
  id: string;
  kind: FocusKind;
  /** Higher = more urgent. */
  score: number;
  title: string;
  why: string;
  companyId?: string;
  followup?: Followup;
  prospect?: Prospect;
  date?: ISODate;
}

export const FOCUS_META: Record<FocusKind, { label: string; icon: string; tone: "bad" | "warn" | "info" | "good" | "brand" | "neutral" }> = {
  overdue: { label: "Overdue", icon: "flag", tone: "bad" },
  due: { label: "Due today", icon: "flag", tone: "warn" },
  cold: { label: "Going cold", icon: "clock", tone: "info" },
  nudge: { label: "No reply yet", icon: "outreach", tone: "warn" },
  prospect: { label: "High conviction", icon: "target", tone: "good" },
  note: { label: "Unfinished note", icon: "preIc", tone: "brand" },
  log: { label: "Today", icon: "log", tone: "neutral" },
  backup: { label: "Backup", icon: "download", tone: "warn" },
  missed: { label: "Not logged", icon: "calendar", tone: "warn" },
};

const ACTIVE = new Set(["contacted", "call", "evaluation", "ic", "termsheet"]);

export function focusQueue(d: AppData, snoozed: Record<string, ISODate>, today: ISODate = todayISO(), hour = new Date().getHours(), opts: { backupReminder?: boolean } = {}): FocusItem[] {
  const out: FocusItem[] = [];
  const name = (id?: string) => (id && d.companies[id]?.name) || "General";
  const pending = Object.values(d.followups).filter((f) => f.status === "pending");
  const withFollowup = new Set(pending.map((f) => f.companyId).filter(Boolean));
  const pr = { high: 3, medium: 1.5, low: 0.5 };

  for (const f of pending) {
    const late = diffDays(today, f.dueDate);
    if (late > 0) out.push({ id: "fu:" + f.id, kind: "overdue", score: 100 + late * 3 + pr[f.priority] * 5, title: f.task, why: `${name(f.companyId)} · ${late} ${late === 1 ? "day" : "days"} overdue`, companyId: f.companyId, followup: f });
    else if (late === 0) out.push({ id: "fu:" + f.id, kind: "due", score: 80 + pr[f.priority] * 5, title: f.task, why: `${name(f.companyId)} · due today`, companyId: f.companyId, followup: f });
  }

  const stats = companyStats(d);
  for (const s of Object.values(stats)) {
    const { stage } = stageOf(s.company, s);
    if (!ACTIVE.has(stage) || !s.lastDate || withFollowup.has(s.company.id)) continue;
    const quiet = diffDays(today, s.lastDate);
    const limit = stage === "contacted" ? 10 : 7;
    if (quiet >= limit) out.push({ id: "cold:" + s.company.id, kind: "cold", score: 40 + Math.min(quiet, 30) + (stage === "ic" || stage === "termsheet" ? 25 : stage === "evaluation" ? 12 : 0), title: s.company.name, why: `In ${stage === "ic" ? "IC" : stage} stage, no activity for ${quiet} days`, companyId: s.company.id });
  }

  // Latest outreach per company still waiting on a reply after 4+ days.
  const lastOutreach = new Map<string, { o: Outreach; date: ISODate }>();
  const touched = new Map<string, ISODate>();
  const logs = Object.values(d.logs).sort((a, b) => a.date.localeCompare(b.date));
  for (const l of logs) {
    for (const o of l.outreach) lastOutreach.set(o.companyId, { o, date: l.date });
    for (const k of ["calls", "ics", "preIc", "postIc"] as const) for (const e of l[k]) touched.set(e.companyId, l.date);
  }
  for (const [cid, { o, date }] of lastOutreach) {
    if (o.status !== "sent" && o.status !== "no_response" && o.status !== "followup") continue;
    if ((touched.get(cid) ?? "") >= date || withFollowup.has(cid)) continue;
    const wait = diffDays(today, date);
    if (wait >= 4 && wait <= 30) out.push({ id: "nudge:" + cid + ":" + date, kind: "nudge", score: 35 + wait, title: name(cid), why: `Reached out ${wait} days ago, no reply logged`, companyId: cid, date });
  }

  for (const p of Object.values(d.prospects)) {
    if (p.conviction !== "high" || p.status === "contacted" || p.status === "skip") continue;
    const age = diffDays(today, p.createdAt.slice(0, 10));
    out.push({ id: "pr:" + p.id, kind: "prospect", score: 45 + Math.min(age, 20), title: p.company, why: `High conviction, not contacted${age > 0 ? ` · added ${age} ${age === 1 ? "day" : "days"} ago` : ""}`, prospect: p });
  }

  // Latest evaluation note per company that is still not completed.
  const notes = new Map<string, { status: string; date: ISODate; kind: "preIc" | "postIc" }>();
  for (const l of logs) for (const k of ["preIc", "postIc"] as const) for (const n of l[k]) notes.set(n.companyId + k, { status: n.status, date: l.date, kind: k });
  for (const [key, n] of notes) {
    if (n.status !== "started" && n.status !== "in_progress") continue;
    const cid = key.slice(0, -n.kind.length);
    const age = diffDays(today, n.date);
    out.push({ id: "note:" + key, kind: "note", score: 50 + age * 2, title: `${n.kind === "preIc" ? "Pre-IC" : "Post-IC"} note · ${name(cid)}`, why: `${n.status === "started" ? "Started" : "In progress"} ${age === 0 ? "today" : `${age} ${age === 1 ? "day" : "days"} ago`}`, companyId: cid, date: n.date });
  }

  const todayLog: DailyLog | undefined = d.logs[today];
  const empty = !todayLog || !(["calls", "ics", "outreach", "preIc", "postIc", "other"] as const).some((k) => todayLog[k].length);
  const wd = new Date().getDay();
  if (empty && hour >= 16 && d.settings.workingDays.includes(wd)) out.push({ id: "log:" + today, kind: "log", score: 70, title: "Log today’s work", why: "Nothing logged yet today. A 30-second brain dump is enough." });

  // Working days in the last week with nothing logged.
  const missed = missedDays(d, 7, today);
  if (missed.length) out.push({ id: "missed:" + missed.join(","), kind: "missed", score: 58 + missed.length * 4, title: `${missed.length} working ${missed.length === 1 ? "day" : "days"} not logged`, why: "Fill them in while you still remember", date: missed[0] });

  // Free-plan backups: a weekly downloaded copy of everything.
  if (opts.backupReminder && Object.keys(d.logs).length > 0) {
    const last = d.settings.lastBackupAt?.slice(0, 10);
    const age = last ? diffDays(today, last) : Infinity;
    if (age >= 7) out.push({ id: "backup:" + today, kind: "backup", score: age === Infinity ? 60 : 55 + Math.min(age, 30), title: "Download a backup", why: last ? `Last backup was ${age} days ago` : "You haven’t downloaded a backup yet" });
  }

  return out
    .filter((i) => !(snoozed[i.id] && snoozed[i.id] > today))
    .sort((a, b) => b.score - a.score);
}
