/**
 * Brain dump → structured log.
 *
 * Turns free-text end-of-day notes ("Call with Kiranaflow, interesting.
 * Emailed Docuwise and Farmlink. Follow up with Ledgerline on data room by
 * Friday") into typed draft entries. Pure and offline: keyword rules plus
 * matching against companies you already track, no AI service needed.
 */
import type { AppData, CallOutcome, EntryKind, ICDecision, ISODate, MeetingType, OutreachChannel, OutreachStatus, Priority, TaskCategory } from "../domain/types";
import { addDays, fromISO, parseLooseDate, todayISO } from "../lib/dates";

export type DumpKind = EntryKind | "followup";

export interface DumpItem {
  key: string;
  kind: DumpKind;
  company?: string;
  /** Original clause, used as notes / task text. */
  text: string;
  meetingType?: MeetingType;
  outcome?: CallOutcome;
  decision?: ICDecision;
  channel?: OutreachChannel;
  status?: OutreachStatus;
  category?: TaskCategory;
  dueDate?: ISODate;
  priority?: Priority;
}

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_SHORT = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** "tomorrow", "by friday", "next week", "in 3 days", "on 14 oct" → ISO date. */
export function parseDue(s: string, today: ISODate = todayISO()): ISODate | undefined {
  const t = s.toLowerCase();
  if (/\btoday\b|\beod\b|tonight/.test(t)) return today;
  if (/\btomorrow\b|\btmrw?\b/.test(t)) return addDays(today, 1);
  if (/\bday after tomorrow\b/.test(t)) return addDays(today, 2);
  if (/\bnext week\b/.test(t)) return addDays(today, 7 - ((fromISO(today).getDay() + 6) % 7));
  const inN = t.match(/\bin (\d{1,2}) (day|days|week|weeks)\b/);
  if (inN) return addDays(today, +inN[1] * (inN[2].startsWith("week") ? 7 : 1));
  for (let i = 0; i < 7; i++) {
    const re = new RegExp(`\\b(?:next )?(${DAY_NAMES[i]}|${DAY_SHORT[i]})\\b`);
    if (re.test(t)) {
      const cur = fromISO(today).getDay();
      let delta = (i - cur + 7) % 7;
      if (delta === 0 || /\bnext\b/.test(t.match(re)![0])) delta = delta || 7;
      return addDays(today, delta);
    }
  }
  const dm = t.match(/\b(\d{1,2}\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*\d{1,2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/);
  if (dm) {
    const d = parseLooseDate(dm[1]);
    if (d) return d < today ? addDays(d, 365) : d;
  }
  return undefined;
}

const has = (t: string, re: RegExp) => re.test(t);

function detectKind(t: string): DumpKind {
  if (has(t, /\bfollow[\s-]?up\b|\bremind\b|\bchase\b|\bcircle back\b|\bping .* (by|on|next|tomorrow)|\bneed to\b|\bto do\b|\btodo\b/)) return "followup";
  if (has(t, /\bpost[\s-]?ic\b/)) return "postIc";
  if (has(t, /\bpre[\s-]?ic\b|\bic note\b|\binvestment memo\b|\bmemo\b/)) return "preIc";
  if (has(t, /\bic\b|\binvestment committee\b|\bpresented\b/)) return "ics";
  if (has(t, /\bemail(ed)?\b|\bmailed\b|\breached out\b|\breach out\b|\boutreach\b|\bdm'?d?\b|\bmessaged\b|\bpinged\b|\bcold\b|\bsent (a |an )?(mail|message|note|connection)|\bwhatsapp(ed)?\b|\blinkedin\b|\bconnected with\b/)) return "outreach";
  if (has(t, /\bcall\b|\bcalled\b|\bspoke\b|\bspoken\b|\bmet\b|\bmeeting\b|\bzoom\b|\bintro\b|\bdiscussion\b|\bdiligence\b|\bdd\b|\bpitch\b/)) return "calls";
  return "other";
}

function detectChannel(t: string): OutreachChannel {
  if (/linkedin|connection request|\bdm\b/.test(t)) return "linkedin";
  if (/whatsapp|\bwa\b/.test(t)) return "whatsapp";
  if (/\bcalled\b|\bcall\b|phone/.test(t)) return "call";
  return "email";
}
function detectOutreachStatus(t: string): OutreachStatus {
  if (/replied|responded|got back/.test(t)) return "replied";
  if (/scheduled|booked|set up a call|lined up/.test(t)) return "scheduled";
  if (/no response|no reply|ghosted/.test(t)) return "no_response";
  if (/not interested|declined/.test(t)) return "not_interested";
  return "sent";
}
function detectOutcome(t: string): CallOutcome | undefined {
  if (/\bpass(ed|ing)?\b|not a fit|not for us|too early|\bno go\b/.test(t)) return "pass";
  if (/interesting|promising|strong|great|liked|impressive|good team|excited/.test(t)) return "interesting";
  if (/evaluat|diligence|thinking|unsure|on the fence/.test(t)) return "evaluating";
  if (/follow[\s-]?up|next call|second call/.test(t)) return "followup";
  return undefined;
}
function detectMeeting(t: string): MeetingType {
  if (/diligence|\bdd\b/.test(t)) return "diligence";
  if (/follow[\s-]?up|second call|next call/.test(t)) return "followup";
  if (/discussion|deep dive|partner/.test(t)) return "discussion";
  return "intro";
}
function detectDecision(t: string): ICDecision {
  if (/proceed|approved|go ahead|moving forward|green ?light|yes\b/.test(t)) return "proceed";
  if (/\bpass(ed)?\b|rejected|declined/.test(t)) return "pass";
  if (/\bhold\b|parked|on hold/.test(t)) return "hold";
  if (/further|more (data|info|diligence)|revisit/.test(t)) return "further";
  return "pending";
}
function detectCategory(t: string): TaskCategory {
  if (/sector|thesis|landscape|market map/.test(t)) return "sector";
  if (/market (size|research)|tam\b/.test(t)) return "market";
  if (/compet/.test(t)) return "competitor";
  if (/founder|background|reference/.test(t)) return "founder";
  if (/financial|model|unit economics|valuation|cap table/.test(t)) return "financial";
  if (/deck|pitch deck/.test(t)) return "deck";
  if (/tracxn|crm|data|sheet|excel|database/.test(t)) return "data";
  if (/research/.test(t)) return "research";
  return "other";
}

const STOP = new Set(["I", "We", "Had", "Call", "Calls", "Meeting", "Met", "Spoke", "Sent", "Emailed", "Follow", "Followed", "Did", "The", "A", "An", "IC", "Pre", "Post", "Note", "Notes", "Today", "Tomorrow", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Also", "Then", "Need", "Reached", "Pinged", "Messaged", "Intro", "LinkedIn", "WhatsApp", "Email", "Zoom", "Partner", "Team", "Founder", "Founders", "CEO", "Data", "Room", "Deck", "Shared", "Worked", "Finished", "Started", "Reviewed", "Prepared", "Updated", "Interesting", "Passed", "Pass", "Proceed", "On", "By", "For", "With", "To", "And", "Next", "Week", "Remind", "Chase", "Ping"]);

/** Companies mentioned in a clause: known names first, then capitalised names after with/to/on/for. */
function companiesIn(clause: string, known: string[], unknownToo = true): string[] {
  const found: { name: string; at: number }[] = [];
  const lower = clause.toLowerCase();
  const esc = (k: string) => k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Full names, then a distinctive first word ("Gridwise" for "Gridwise Energy").
  const firstWords = new Map<string, string>();
  for (const k of known) { const w = k.split(/\s+/)[0]; if (k.includes(" ") && w.length >= 5) firstWords.set(w, firstWords.has(w) ? "" : k); }
  const lookups: [string, string][] = [...known.map((k) => [k, k] as [string, string]), ...[...firstWords].filter(([, k]) => k).map(([w, k]) => [w, k] as [string, string])];
  for (const [needle, name] of lookups) {
    const m = lower.match(new RegExp(`(^|[^a-z0-9])${esc(needle)}($|[^a-z0-9])`));
    if (m && m.index !== undefined && !found.some((f) => f.name === name)) found.push({ name, at: m.index });
  }
  if (found.length) return dedupe(found.sort((a, b) => a.at - b.at).map((f) => f.name));
  if (!unknownToo) return [];
  // Unknown companies: "with Acme", "to Acme, Beta and Gamma", "on Acme".
  const m = clause.match(/\b(?:[Ww]ith|[Tt]o|[Oo]n|[Ff]or|[Aa]t|[Ff]rom|[Ee]mailed|[Pp]inged|[Mm]essaged|[Cc]alled|[Mm]et|[Rr]emind|[Cc]hase|[Pp]ing)\s+((?:[A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*)(?:\s*(?:,|and|&)\s*[A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*)*)/);
  if (!m) return [];
  return dedupe(m[1].split(/\s*(?:,|\band\b|&)\s*/).map((s) => s.trim()).filter((s) => s && !STOP.has(s.split(/\s+/)[0])));
}
const dedupe = (a: string[]) => [...new Set(a)];

/** Split notes into clauses: lines, bullets, sentences and semicolons. */
function clauses(text: string): string[] {
  return text
    .split(/\n|;|(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.replace(/^[\s\-•*\d.)]+/, "").trim())
    .filter((s) => s.length > 2);
}

export function parseBrainDump(text: string, d: AppData, today: ISODate = todayISO()): DumpItem[] {
  const known = [...new Set([
    ...Object.values(d.companies).map((c) => c.name),
    ...Object.values(d.prospects).map((p) => p.company),
  ])].sort((a, b) => b.length - a.length);
  const out: DumpItem[] = [];
  let n = 0;
  for (const raw of clauses(text)) {
    const t = raw.toLowerCase();
    const kind = detectKind(t);
    const cos = companiesIn(raw, known, kind !== "other");
    const base = { text: raw.replace(/[.]+$/, "") };
    if (kind === "followup") {
      const due = parseDue(t, today) ?? addDays(today, 1);
      out.push({ key: "b" + n++, kind, company: cos[0], ...base, dueDate: due, priority: /urgent|asap|important|high/.test(t) ? "high" : "medium" });
      continue;
    }
    if (kind === "other") {
      out.push({ key: "b" + n++, kind, company: cos[0], ...base, category: detectCategory(t) });
      continue;
    }
    const targets = kind === "outreach" ? (cos.length ? cos : [undefined]) : [cos[0]];
    for (const c of targets) {
      const item: DumpItem = { key: "b" + n++, kind, company: c, ...base };
      if (kind === "calls") { item.meetingType = detectMeeting(t); item.outcome = detectOutcome(t); }
      if (kind === "ics") item.decision = detectDecision(t);
      if (kind === "outreach") { item.channel = detectChannel(t); item.status = detectOutreachStatus(t); }
      out.push(item);
    }
    // "Call with X, interesting — follow up Friday" → also a follow-up.
    if (kind !== "outreach" && /follow[\s-]?up|send .* by|next step/.test(t)) {
      const due = parseDue(t, today);
      if (due) out.push({ key: "b" + n++, kind: "followup", company: cos[0], text: base.text, dueDate: due, priority: "medium" });
    }
  }
  return out;
}

export const DUMP_EXAMPLE = `Intro call with Kiranaflow, strong founder, interesting.
Emailed Docuwise, Farmlink and Stackops on LinkedIn.
IC on Voltpath Mobility - proceed.
Started Pre-IC note for Agrisense Labs.
Worked on EV fleet sector map.
Follow up with Ledgerline on data room by Friday.`;
