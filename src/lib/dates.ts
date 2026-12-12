import type { DateFormatPref, ISODate } from "../domain/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const pad = (n: number) => String(n).padStart(2, "0");

export function toISO(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Parse "YYYY-MM-DD" as a local date (no timezone shift). */
export function fromISO(s: ISODate): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export const todayISO = (): ISODate => toISO(new Date());
export function nowTime(): string {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function addDays(s: ISODate, n: number): ISODate {
  const d = fromISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((fromISO(a).getTime() - fromISO(b).getTime()) / 86400000);
}
export function isValidISO(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(fromISO(s).getTime());
}

/** Monday-based week start. */
export function startOfWeek(s: ISODate): ISODate {
  const d = fromISO(s);
  const dow = (d.getDay() + 6) % 7;
  return addDays(s, -dow);
}
export const endOfWeek = (s: ISODate) => addDays(startOfWeek(s), 6);
export const startOfMonth = (s: ISODate) => s.slice(0, 8) + "01";
export function endOfMonth(s: ISODate): ISODate {
  const d = fromISO(startOfMonth(s));
  return toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
export function addMonths(s: ISODate, n: number): ISODate {
  const d = fromISO(startOfMonth(s));
  return toISO(new Date(d.getFullYear(), d.getMonth() + n, 1));
}
export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
export const inRange = (d: ISODate, from: ISODate, to: ISODate) => d >= from && d <= to;

export function formatDate(s: ISODate, fmt: DateFormatPref = "d MMM yyyy"): string {
  if (!s) return "";
  const d = fromISO(s);
  const dd = d.getDate(), mm = d.getMonth(), yy = d.getFullYear();
  switch (fmt) {
    case "MMM d, yyyy": return `${MONTHS[mm]} ${dd}, ${yy}`;
    case "dd/MM/yyyy": return `${pad(dd)}/${pad(mm + 1)}/${yy}`;
    case "yyyy-MM-dd": return s;
    default: return `${dd} ${MONTHS[mm]} ${yy}`;
  }
}
/** "25 September 2026" */
export function formatLong(s: ISODate): string {
  const d = fromISO(s);
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}
/** "Fri, 25 Sep" */
export function formatShort(s: ISODate): string {
  const d = fromISO(s);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export const formatDayMonth = (s: ISODate) => { const d = fromISO(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const weekdayLong = (s: ISODate) => DAYS_LONG[fromISO(s).getDay()];
export const monthName = (s: ISODate) => MONTHS_LONG[fromISO(s).getMonth()];
export const monthYear = (s: ISODate) => `${MONTHS_LONG[fromISO(s).getMonth()]} ${fromISO(s).getFullYear()}`;
export const DAY_LABELS = DAYS;
export const DAY_LABELS_LONG = DAYS_LONG;

/** "Week of 21–27 September" (crosses months gracefully) */
export function formatRange(from: ISODate, to: ISODate): string {
  const a = fromISO(from), b = fromISO(to);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear())
    return `${a.getDate()}–${b.getDate()} ${MONTHS_LONG[a.getMonth()]} ${a.getFullYear()}`;
  if (a.getFullYear() === b.getFullYear())
    return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** "Today", "Tomorrow", "Yesterday", "In 3 days", "2 days overdue" style relative label. */
export function relativeDue(due: ISODate, today: ISODate = todayISO()): string {
  const n = diffDays(due, today);
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n === -1) return "1 day overdue";
  if (n < 0) return `${-n} days overdue`;
  if (n < 7) return `Due ${DAYS[fromISO(due).getDay()]}, ${formatDayMonth(due)}`;
  return `Due ${formatDayMonth(due)}`;
}

/** "7:05 PM" from "19:05" */
export function formatTime(t?: string): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${pad(m)} ${ap}`;
}

/** Next working day after `s` given allowed weekdays. */
export function nextWorkingDay(s: ISODate, workingDays: number[]): ISODate {
  let d = addDays(s, 1);
  for (let i = 0; i < 7; i++) {
    if (workingDays.includes(fromISO(d).getDay())) return d;
    d = addDays(d, 1);
  }
  return addDays(s, 1);
}

/** Try to read a date out of free text such as "25 sep", "sep 25", "25/09/2026", "2026-09-25". */
export function parseLooseDate(q: string, refYear = new Date().getFullYear()): ISODate | null {
  const s = q.trim().toLowerCase();
  if (isValidISO(s)) return s;
  let m = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : refYear;
    const d = new Date(y, +m[2] - 1, +m[1]);
    return isNaN(d.getTime()) ? null : toISO(d);
  }
  const mi = (w: string) => MONTHS.findIndex((x) => w.startsWith(x.toLowerCase()));
  m = s.match(/^(\d{1,2})\s*([a-z]{3,})\.?\s*(\d{4})?$/);
  if (m && mi(m[2]) >= 0) return toISO(new Date(m[3] ? +m[3] : refYear, mi(m[2]), +m[1]));
  m = s.match(/^([a-z]{3,})\.?\s*(\d{1,2}),?\s*(\d{4})?$/);
  if (m && mi(m[1]) >= 0) return toISO(new Date(m[3] ? +m[3] : refYear, mi(m[1]), +m[2]));
  return null;
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
