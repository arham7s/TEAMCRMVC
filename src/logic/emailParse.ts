/**
 * CHANGED: "Follow-up from email" — reads a pasted email (headers + body, as copied from Gmail
 * or Outlook) and proposes a follow-up: who it's from, which company, what they asked for and
 * when it's due. Runs locally; nothing is sent anywhere.
 */
import type { AppData, ISODate, Priority } from "../domain/types";
import { addDays, fromISO, parseLooseDate, todayISO } from "../lib/dates";

export interface EmailFollowup {
  fromName?: string;
  fromEmail?: string;
  subject?: string;
  companyName?: string;
  companyWhy?: string;
  task: string;
  /** Other candidate tasks (asks found in the email). */
  options: string[];
  due: ISODate;
  dueWhy: string;
  priority: Priority;
}

const GENERIC = /^(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|me|proton|protonmail|rediffmail|zoho|aol)\./i;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const first = (s?: string) => s?.trim().split(/\s+/)[0] ?? "";

function nextDow(today: ISODate, dow: number, strictlyAfter = true): ISODate {
  let d = addDays(today, strictlyAfter ? 1 : 0);
  for (let i = 0; i < 8; i++) { if (fromISO(d).getDay() === dow) return d; d = addDays(d, 1); }
  return d;
}

export function findDue(text: string, today: ISODate = todayISO()): { due: ISODate; why: string } | null {
  const t = text.toLowerCase();
  if (/\b(by )?(eod|end of (the )?day|today|tonight|asap|urgent(ly)?)\b/.test(t)) return { due: today, why: "asks for today" };
  if (/\btomorrow\b/.test(t)) return { due: addDays(today, 1), why: "mentions tomorrow" };
  let m = t.match(/\bin (\d{1,2}|a|one|two|three|four|five) (business |working )?days?\b/);
  if (m) { const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1] as "a"] ?? Number(m[1]); return { due: addDays(today, n), why: `in ${n} day${n === 1 ? "" : "s"}` }; }
  m = t.match(/\b(?:by|on|before|this|next|coming)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/);
  if (m) {
    const dow = DAYS.findIndex((d) => d.startsWith(m![1].slice(0, 3)));
    // "by Friday" said on a Friday means today; "next Friday" always means a later one.
    const due = nextDow(today, dow, /^next\s/.test(m[0]));
    return { due, why: `by ${DAYS[dow][0].toUpperCase()}${DAYS[dow].slice(1)}` };
  }
  if (/\b(end of (the )?week|eow|this week)\b/.test(t)) return { due: nextDow(today, 5, false), why: "this week" };
  if (/\bnext week\b/.test(t)) return { due: nextDow(today, 1), why: "next week" };
  if (/\b(end of (the )?month|eom)\b/.test(t)) { const d = fromISO(today); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0); return { due: `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`, why: "end of month" }; }
  const dm = text.match(/\b(?:by|on|before|due)\s+((?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9})|(?:[A-Za-z]{3,9}\s+\d{1,2})(?:st|nd|rd|th)?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/i);
  if (dm) {
    const d = parseLooseDate(dm[1].replace(/(\d)(st|nd|rd|th)/i, "$1"), fromISO(today).getFullYear());
    if (d) return { due: d < today ? d.replace(/^\d{4}/, String(fromISO(today).getFullYear() + 1)) : d, why: `by ${dm[1]}` };
  }
  return null;
}

/** Sentences that ask for something. */
function asks(body: string): string[] {
  const sentences = body.replace(/\r/g, "").split(/(?<=[.?!])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 8 && s.length < 220);
  const ASK = /\b(please|pls|kindly|could you|can you|would you|will you|let (me|us) know|request you|share|send( us| me)?|schedule|set up|confirm|review|sign|fill|revert|get back)\b/i;
  const NOISE = /^(on .* wrote:|from:|sent:|to:|cc:|subject:|regards|thanks|best|cheers)/i;
  return sentences.filter((s) => ASK.test(s) && !NOISE.test(s));
}

const tidyAsk = (s: string) => {
  let t = s.replace(/^(hi|hey|hello|dear)\b[^,]*,\s*/i, "").replace(/^(also|and|so|just|plus)\s*,?\s*/i, "")
    .replace(/^(could|can|would|will) you (please |kindly )?/i, "").replace(/^(please|pls|kindly)\s+/i, "").replace(/\?$/, "").trim();
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t.length > 110 ? t.slice(0, 107).trimEnd() + "…" : t;
};

export function parseEmail(raw: string, d: AppData, today: ISODate = todayISO()): EmailFollowup {
  const text = raw.replace(/\r/g, "").trim();
  const lines = text.split("\n");
  const header = (name: string) => lines.find((l) => new RegExp(`^\\s*${name}\\s*:`, "i").test(l))?.replace(new RegExp(`^\\s*${name}\\s*:\\s*`, "i"), "").trim();

  // Sender: "From: Name <mail>" or Gmail's "Name <mail>" line.
  const fromLine = header("From") ?? lines.find((l) => /<[^>@\s]+@[^>\s]+>/.test(l) && !/^\s*(to|cc)\s*:/i.test(l));
  let fromName: string | undefined, fromEmail: string | undefined;
  const fm = fromLine?.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (fm) { fromName = fm[1].trim() || undefined; fromEmail = fm[2].trim().toLowerCase(); }
  else { const e = (fromLine ?? text).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/); fromEmail = e?.[0].toLowerCase(); }
  if (!fromName && fromEmail) { const sig = text.match(/(?:regards|thanks|best|cheers|warmly|sincerely),?\s*\n+\s*([A-Z][a-z]+(?: [A-Z][a-z]+)?)/i); fromName = sig?.[1]; }

  const greet = lines.findIndex((l) => /^\s*(hi|hey|hello|dear|greetings)\b/i.test(l));
  const bodyStart = Math.max(0, greet);
  // Gmail/Outlook copies put the subject above the greeting; skip address and header lines.
  const subjectGuess = lines.slice(0, greet > 0 ? greet : 4).find((l) => l.trim() && !/@/.test(l) && !/^\s*(to|cc|bcc|from|date|sent)\s*:/i.test(l) && !/^\s*to me\b/i.test(l) && l.trim().length < 140);
  const subject = (header("Subject") ?? subjectGuess)?.replace(/^((re|fwd?|fw)\s*:\s*)+/gi, "").trim();
  const body = lines.slice(bodyStart).join("\n").split(/\n\s*On .+ wrote:\s*\n/)[0];

  // Company: email domain → tracked company; else a tracked company named in subject/body; else the domain.
  const companies = Object.values(d.companies);
  const domain = fromEmail?.split("@")[1];
  let companyName: string | undefined, companyWhy: string | undefined;
  if (domain && !GENERIC.test(domain)) {
    const label = domain.split(".").find((x) => !["mail", "email", "team", "hq"].includes(x)) ?? domain;
    const hit = companies.find((c) => squash(c.name) === squash(label) || squash(c.name).startsWith(squash(label)) || (c.email ?? "").toLowerCase().endsWith("@" + domain));
    const pros = Object.values(d.prospects).find((p) => (p.email ?? "").toLowerCase().endsWith("@" + domain));
    if (hit) { companyName = hit.name; companyWhy = `from @${domain}`; }
    else if (pros) { companyName = pros.company; companyWhy = "from your Outreach Sheet"; }
    else { companyName = label.charAt(0).toUpperCase() + label.slice(1); companyWhy = `new · from @${domain}`; }
  }
  if (!companyName || companyWhy?.startsWith("new")) {
    const hay = `${subject ?? ""}\n${body}`;
    const named = companies.filter((c) => c.name.length >= 3 && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(hay)).sort((a, b) => b.name.length - a.name.length)[0];
    const byFounder = fromName ? companies.find((c) => c.founder && c.founder.toLowerCase().includes(fromName!.toLowerCase())) : undefined;
    const pick = named ?? byFounder;
    if (pick) { companyName = pick.name; companyWhy = named ? "named in the email" : "founder’s company"; }
  }

  const found = asks(body).map(tidyAsk);
  const who = first(fromName) || fromEmail?.split("@")[0] || "them";
  const reply = `Reply to ${who}${subject ? ` — ${subject}` : ""}`;
  // Deadlines come from the asks themselves ("share it by Friday"), not from "thanks for the call today".
  const askText = asks(body).join("\n");
  const due = findDue(askText, today) ?? findDue(subject ?? "", today) ?? { due: addDays(today, 2), why: "default: in 2 days" };
  const urgent = /\b(urgent|asap|eod|end of (the )?day|immediately)\b/i.test(`${subject ?? ""} ${askText}`) || due.due <= today;
  return {
    fromName, fromEmail, subject, companyName, companyWhy,
    task: found[0] ?? reply,
    options: [...new Set([...found, reply])].slice(0, 5),
    due: due.due, dueWhy: due.why,
    priority: urgent ? "high" : due.due <= addDays(today, 1) ? "high" : "medium",
  };
}
