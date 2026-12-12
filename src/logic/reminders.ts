import { currentMemberId } from "../team/session";
/**
 * CHANGED: reminders / checklist — personal to-dos not tied to a company
 * ("Follow up with Kevin on the MIS tomorrow 5pm"). Typing a sentence picks out the person,
 * the day and the time; everything stays editable.
 */
import type { AppData, ISODate, Reminder } from "../domain/types";
import { addDays, diffDays, fromISO, todayISO } from "../lib/dates";
import { findDue } from "./emailParse";

export interface ParsedReminder { text: string; person?: string; due?: ISODate; time?: string }

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const VERB = "(?:follow(?:\\s|-)?up with|check(?:\\s|-)?in with|catch up with|reach out to|sync with|talk to|speak to|meet(?:ing)? with|call with|chat with|discuss with|reply to|remind|ask|tell|ping|call|email|mail|text|message|update|send|show|with|to)";

/** People you've used before, most frequent first. */
export function knownPeople(d: AppData): string[] {
  const n = new Map<string, number>();
  // CHANGED (Deal Desk): teammates are always suggested.
  for (const m of Object.values(d.members ?? {})) if (m.active !== false && m.id !== currentMemberId()) n.set(m.name, 0.5);
  for (const r of Object.values(d.reminders ?? {})) if (r.person?.trim()) n.set(r.person.trim(), (n.get(r.person.trim()) ?? 0) + 1);
  for (const t of Object.values(d.notes ?? {})) if (t.with?.trim()) n.set(t.with.trim(), (n.get(t.with.trim()) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
}

const pad = (x: number) => String(x).padStart(2, "0");
function parseTime(t: string): { time: string; match: string } | null {
  let m = t.match(/\b(?:at|@|by)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (m) {
    let h = Number(m[1]) % 12; if (m[3].toLowerCase() === "pm") h += 12;
    return { time: `${pad(h)}:${m[2] ?? "00"}`, match: m[0] };
  }
  m = t.match(/\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\b(?!\s*(?:days?|weeks?|%))/i);
  if (m && Number(m[1]) <= 23) {
    let h = Number(m[1]); if (h >= 1 && h <= 7 && !m[2]) h += 12; // "at 5" during the workday means 5 pm
    return { time: `${pad(h)}:${m[2] ?? "00"}`, match: m[0] };
  }
  m = t.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m && Number(m[1]) <= 23) return { time: `${pad(Number(m[1]))}:${m[2]}`, match: m[0] };
  m = t.match(/\b(?:in the |this )?(morning|afternoon|evening|tonight|eod|end of (?:the )?day)\b/i);
  if (m) {
    const w = m[1].toLowerCase();
    return { time: w === "morning" ? "10:00" : w === "afternoon" ? "14:00" : w === "evening" ? "18:00" : w === "tonight" ? "20:00" : "18:00", match: m[0] };
  }
  return null;
}

/** Remove the date/time words we turned into fields, so the text reads cleanly. */
function strip(text: string, parts: string[]): string {
  let t = text;
  for (const p of parts.filter(Boolean)) t = t.replace(p, " ");
  return t.replace(/\(\s*\)/g, "").replace(/\s+([,.;:!?)])/g, "$1").replace(/\s{2,}/g, " ").replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim();
}

export function parseReminder(raw: string, people: string[] = [], today: ISODate = todayISO()): ParsedReminder {
  let text = raw.trim();
  const removed: string[] = [];
  // Person: @name, a known person, or the name after "follow up with / ask / ping …".
  let person: string | undefined;
  const at = text.match(/(^|\s)@([A-Za-z][\w.-]*)/);
  if (at) { person = at[2].charAt(0).toUpperCase() + at[2].slice(1); removed.push(at[0]); }
  if (!person) person = people.find((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
  if (!person) {
    // Verbs may be capitalised ("Ask Reshma…"); names must be.
    const lowVerbs = text.replace(/\b[A-Z][a-z]*\b/g, (w) => (/^(follow|check|catch|reach|sync|talk|speak|meet|meeting|call|chat|discuss|reply|remind|ask|tell|ping|email|mail|text|message|update|send|show|with|to)$/i.test(w) ? w.toLowerCase() : w));
    const m = lowVerbs.match(new RegExp(`\\b${VERB}\\s+([A-Z][a-z]+(?:\\s(?:[A-Z][a-z]+|[A-Z]{2,3}(?![a-z])))?)\\b`));
    // "Show Reshma Rishabh's mail" → Reshma (a possessive second name belongs to the object)
    if (m && m[1].includes(" ") && /^'s\b/.test(lowVerbs.slice((m.index ?? 0) + m[0].length))) m[1] = m[1].split(" ")[0];
    if (m && !DAYS.includes(m[1].toLowerCase()) && !/^(Monday|Today|Tomorrow|The|My|Our|Their|His|Her|Me|Us|IC|MIS|You|Him|Them|All|Everyone)$/i.test(m[1])) person = m[1];
  }
  // Time first (so "at 5pm" isn't read as a date), then the day.
  let time: string | undefined;
  const tm = parseTime(text);
  if (tm) { time = tm.time; removed.push(tm.match); }
  let due: ISODate | undefined;
  const dm = findDue(text, today);
  const yest = text.match(/\byesterday\b/i);
  if (yest) { due = addDays(today, -1); removed.push(yest[0]); }
  else if (dm && !/default/.test(dm.why)) {
    due = dm.due;
    const phrase = text.match(/\b(?:by |on |before |due |this |next |coming )?(?:today|tonight|tomorrow|eod|end of (?:the )?(?:day|week|month)|this week|next week|eow|eom|asap|in (?:\d{1,2}|a|one|two|three|four|five) (?:business |working )?days?|(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)[a-z]*|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?)\b/i);
    if (phrase) removed.push(phrase[0]);
  } else {
    // Bare weekday ("Kevin Friday") → the coming one (today counts).
    const wd = text.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b/i);
    if (wd) {
      const dow = DAYS.findIndex((d) => d.startsWith(wd[1].slice(0, 3).toLowerCase()));
      let d = today; for (let i = 0; i < 7 && fromISO(d).getDay() !== dow; i++) d = addDays(d, 1);
      due = d; removed.push(wd[0]);
    }
  }
  if (time && !due) due = today;
  text = strip(text, removed) || raw.trim();
  return { text: text.charAt(0).toUpperCase() + text.slice(1), person, due, time };
}

export type Bucket = "overdue" | "today" | "tomorrow" | "week" | "later" | "someday";
export const BUCKETS: { key: Bucket; label: string }[] = [
  { key: "overdue", label: "Overdue" }, { key: "today", label: "Today" }, { key: "tomorrow", label: "Tomorrow" },
  { key: "week", label: "This week" }, { key: "later", label: "Later" }, { key: "someday", label: "No date" },
];
export function bucketOfReminder(r: Reminder, today: ISODate = todayISO()): Bucket {
  if (!r.due) return "someday";
  if (r.due < today) return "overdue";
  if (r.due === today) return "today";
  if (r.due === addDays(today, 1)) return "tomorrow";
  return diffDays(r.due, today) <= 6 ? "week" : "later";
}
export const sortReminders = (a: Reminder, b: Reminder) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") || (a.time ?? "99").localeCompare(b.time ?? "99") || a.createdAt.localeCompare(b.createdAt);

/** CHANGED (Deal Desk): an action item is yours if it's assigned to you, or you made it and gave it to nobody. */
export function isMine(r: Reminder, me: string | null = currentMemberId()): boolean {
  if (!me) return true;
  return r.assigneeId ? r.assigneeId === me : (r.createdBy ?? me) === me;
}
/** Open reminders that need attention today (overdue + due today). */
export function dueNow(d: AppData, today: ISODate = todayISO()): Reminder[] {
  return Object.values(d.reminders ?? {}).filter((r) => isMine(r) && !r.done && r.due && r.due <= today).sort(sortReminders);
}

export function fmtTime(t?: string): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/* CHANGED: paste a whole list → one reminder per line. */
export interface BulkRow extends ParsedReminder { id: string; on: boolean; raw: string; companyId?: string }

const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;
export function splitList(raw: string): string[] {
  let text = raw.replace(INVISIBLE, "").replace(/\u00A0/g, " ").replace(/\r/g, "");
  // "1. a 2. b 3. c" on one line → separate lines
  if (!text.includes("\n") && /\s\d{1,2}[.)]\s/.test(text)) text = text.replace(/\s(?=\d{1,2}[.)]\s)/g, "\n");
  return text.split("\n")
    .map((l) => l.replace(/^\s*(?:\d{1,3}\s*[.)\]:-]|[-*•●▪◦–—]|\[\s?[xX]?\s?\])\s*/, "").replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0 && !/^(reminders?|to-?dos?|checklist)\s*:?$/i.test(l));
}

/** Tracked company named in the text (longest match wins). */
export function companyIn(d: AppData, text: string): { id: string; name: string } | undefined {
  const t = text.toLowerCase();
  let best: { id: string; name: string } | undefined;
  for (const c of Object.values(d.companies)) {
    const n = c.name.trim();
    if (n.length < 3) continue;
    const re = new RegExp(`(^|[^a-z0-9])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    if (re.test(t) && (!best || n.length > best.name.length)) best = { id: c.id, name: n };
  }
  return best;
}

export function parseList(raw: string, d: AppData, today: ISODate = todayISO()): BulkRow[] {
  const people = knownPeople(d);
  return splitList(raw).map((line, i) => {
    const p = parseReminder(line, people, today);
    const co = companyIn(d, line);
    // "Reply to Ikido" — if the "person" is really a tracked company, link the company instead.
    const personIsCompany = p.person && Object.values(d.companies).some((c) => c.name.toLowerCase() === p.person!.toLowerCase());
    // Keep your wording as written (dates stay in the text too); just tidy the first letter.
    return { ...p, text: line.charAt(0).toUpperCase() + line.slice(1), person: personIsCompany ? undefined : p.person, companyId: co?.id, id: `b${i}`, on: true, raw: line };
  });
}
