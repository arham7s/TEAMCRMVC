import type { AppData, DailyLog } from "../domain/types";

/**
 * What each person sees. Deal Desk is one workspace, but most of it is personal:
 *
 *  Shared with the whole team — Sourcing tracker, Ideas, Pipeline and companies, IC,
 *  Evaluations, comments, the Templates library, files attached to a deal, the Team page,
 *  action items given to someone (Team tab), and any note marked "Shared with team".
 *
 *  Private to you — Today, Daily Log and everything logged in it, Focus, Calendar,
 *  Follow-ups, Outreach Sheet, Brain dump, Notes, files not attached to a deal, your own
 *  reminders, Activity and the weekly / monthly reports (built from your own log).
 *
 * Records made before the team layer (no "createdBy") count as everyone's, except a day's
 * key work / priorities / quick counts, which belong to the admin who brought them in.
 */
export const LOG_KINDS = ["calls", "ics", "outreach", "preIc", "postIc", "other"] as const;
type Owned = { createdBy?: string };
const mine = (me: string) => (x: Owned) => !x.createdBy || x.createdBy === me;

export function privateView(d: AppData, me: string, isAdmin: boolean): AppData {
  const m = mine(me);
  const logs: Record<string, DailyLog> = {};
  for (const [date, l] of Object.entries(d.logs)) {
    const own = l.byMember?.[me];
    const day: DailyLog = {
      ...l,
      quickCounts: own?.quickCounts ?? (isAdmin ? l.quickCounts : {}),
      keyWork: own?.keyWork ?? (isAdmin ? l.keyWork : undefined),
      priorities: own?.priorities ?? (isAdmin ? l.priorities : []),
    };
    let any = !!(day.keyWork || day.priorities.length || Object.values(day.quickCounts).some(Boolean));
    for (const k of LOG_KINDS) {
      const kept = (l[k] as Owned[]).filter(m);
      (day as unknown as Record<string, Owned[]>)[k] = kept;
      if (kept.length) any = true;
    }
    if (any) logs[date] = day;
  }
  const keep = <T extends Owned>(r: Record<string, T> | undefined, extra?: (x: T) => boolean) =>
    Object.fromEntries(Object.entries(r ?? {}).filter(([, x]) => m(x) || (extra ? extra(x) : false)));
  return {
    ...d,
    logs,
    followups: keep(d.followups),
    prospects: keep(d.prospects),
    notes: keep(d.notes, (n) => !!n.shared),
    reminders: keep(d.reminders, (r) => !!r.assigneeId || !!r.shared),
    files: keep(d.files, (f) => !!f.companyId),
  };
}
