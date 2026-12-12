/**
 * CHANGED: deals going cold — active-stage companies with no activity (log entries,
 * evaluations, follow-ups, stage changes) for 14+ days and nothing scheduled.
 */
import type { AppData, Company, DealStage, ISODate } from "../domain/types";
import { stageOf } from "../domain/pipeline";
import { companyStats } from "./selectors";
import { diffDays, todayISO } from "../lib/dates";

export const STALE_DAYS = 14;
const ACTIVE: DealStage[] = ["contacted", "call", "evaluation", "ic", "termsheet"];
const WEIGHT: Partial<Record<DealStage, number>> = { termsheet: 40, ic: 30, evaluation: 20, call: 10, contacted: 0 };
const KEY = "vcworklog.staleSnooze";

export interface StaleDeal { company: Company; stage: DealStage; days: number; last: ISODate; what: string }

export function readStaleSnooze(): Record<string, ISODate> { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } }
export function snoozeStale(companyId: string, until: ISODate) {
  const v = readStaleSnooze(); v[companyId] = until;
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* ignore */ }
  window.dispatchEvent(new Event("vcworklog:stale"));
}

export function staleDeals(d: AppData, today: ISODate = todayISO(), snoozed: Record<string, ISODate> = readStaleSnooze(), min = STALE_DAYS): StaleDeal[] {
  const stats = companyStats(d);
  const pending = new Set(Object.values(d.followups).filter((f) => f.status === "pending").map((f) => f.companyId).filter(Boolean));
  const lastTouch = new Map<string, { date: ISODate; what: string }>();
  const touch = (id: string | undefined, date: ISODate | undefined, what: string) => {
    if (!id || !date) return;
    const cur = lastTouch.get(id);
    if (!cur || date > cur.date) lastTouch.set(id, { date, what });
  };
  for (const s of Object.values(stats)) touch(s.company.id, s.lastDate, s.latest?.label ?? "Activity");
  for (const e of Object.values(d.evals ?? {})) touch(e.companyId, e.date, "Evaluation");
  for (const f of Object.values(d.followups)) touch(f.companyId, f.completedAt?.slice(0, 10), "Follow-up done");
  for (const c of Object.values(d.companies)) touch(c.id, c.stageUpdatedAt?.slice(0, 10), "Stage changed");

  const out: StaleDeal[] = [];
  for (const s of Object.values(stats)) {
    const { stage } = stageOf(s.company, s);
    if (!ACTIVE.includes(stage) || pending.has(s.company.id)) continue;
    if (snoozed[s.company.id] && snoozed[s.company.id] > today) continue;
    const t = lastTouch.get(s.company.id);
    if (!t) continue;
    const days = diffDays(today, t.date);
    if (days >= min) out.push({ company: s.company, stage, days, last: t.date, what: t.what });
  }
  return out.sort((a, b) => (WEIGHT[b.stage] ?? 0) + b.days - ((WEIGHT[a.stage] ?? 0) + a.days));
}
