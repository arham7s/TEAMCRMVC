import type { AppData, AwayEntry, AwayKind, ISODate } from "../domain/types";
import { eachDay, fromISO } from "../lib/dates";

export const AWAY_META: Record<AwayKind, { label: string; short: string; icon: string }> = {
  leave: { label: "Leave", short: "Leave", icon: "sun" },
  holiday: { label: "Holiday", short: "Holiday", icon: "star" },
  trip: { label: "Work trip", short: "Trip", icon: "plane" },
};
export const AWAY_KINDS: AwayKind[] = ["leave", "trip", "holiday"];

/** The entry covering this date, if any (latest-created wins on overlap). */
export function awayOn(d: AppData, date: ISODate): AwayEntry | undefined {
  let hit: AwayEntry | undefined;
  for (const a of Object.values(d.away ?? {})) if (a.from <= date && date <= a.to && (!hit || a.createdAt > hit.createdAt)) hit = a;
  return hit;
}

/** Dates → entry, for quick lookups over a range (calendar grid). */
export function awayMap(d: AppData): Map<ISODate, AwayEntry> {
  const m = new Map<ISODate, AwayEntry>();
  const list = Object.values(d.away ?? {}).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const a of list) for (const x of eachDay(a.from, a.to)) m.set(x, a);
  return m;
}

/** Working days an entry covers (weekends per Settings are not counted). */
export function awayWorkingDays(d: AppData, a: AwayEntry): number {
  return eachDay(a.from, a.to).filter((x) => d.settings.workingDays.includes(fromISO(x).getDay())).length;
}

/** Days off (leave + holiday) don't need a log; trip days are work and still do. */
export const isOffDay = (d: AppData, date: ISODate) => { const a = awayOn(d, date); return !!a && a.kind !== "trip"; };

/** Totals for a calendar year, in working days. */
export function awaySummary(d: AppData, year: number) {
  const out: Record<AwayKind, number> = { leave: 0, holiday: 0, trip: 0 };
  const lo = `${year}-01-01`, hi = `${year}-12-31`;
  for (const a of Object.values(d.away ?? {})) {
    if (a.to < lo || a.from > hi) continue;
    out[a.kind] += eachDay(a.from < lo ? lo : a.from, a.to > hi ? hi : a.to).filter((x) => d.settings.workingDays.includes(fromISO(x).getDay())).length;
  }
  return out;
}
