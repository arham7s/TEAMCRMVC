import { currentMemberName } from "../team/session";
/**
 * CHANGED: Templates library — outreach drafts, founder questions and note formats you reuse.
 * {{placeholders}} are filled from the company you pick (founder, sector, round, event…);
 * [square brackets] are spots you write yourself, and are highlighted so you don't miss them.
 */
import type { AppData, Company, LibTemplate } from "../domain/types";
import { formatLong, todayISO } from "../lib/dates";
import { findCompanyByName } from "./selectors";

export const TEMPLATE_CATEGORIES = ["Outreach", "Meeting", "Diligence", "Investment", "Other"];

const T = "2026-12-03T00:00:00.000Z";
const mk = (id: string, category: string, title: string, body: string): LibTemplate => ({ id, category, title, body, createdAt: T, updatedAt: T });

export const DEFAULT_LIB: LibTemplate[] = [
  mk("tpl-linkedin", "Outreach", "LinkedIn outreach",
    "Hi {{founder}}, I’m {{me}} from Venture Catalysts’ Sourcing Team. We back early-stage startups across sectors, from pre-seed to Series A.\n\nI came across {{company}} and was interested in [specific product or technology]. I’d like to understand how it works, where it’s deployed today and how you’re thinking about the next stage of growth.\n\nWould you be open to a short call this week?"),
  mk("tpl-email-fu", "Outreach", "Email follow-up",
    "Subject: Following up with {{company}}\n\nHi {{founder}},\n\nGood connecting at {{event}}. I’d like to pick up on our discussion about [specific point]. Could you share your latest pitch deck and round details, including the target, committed capital and timeline?\n\nHappy to set up a call with the team once we’ve had a look.\n\nBest,\n{{me}}\nVenture Catalysts"),
  mk("tpl-call-notes", "Meeting", "Founder-call notes",
    "{{company}} — {{date}}\n\nAttendees and roles:\nProblem and product:\nCustomer evidence and commercial metrics:\nRound structure and previous investors:\nFounder claims to verify and source documents:\nOpen questions, next action and follow-up date:"),
  mk("tpl-tech-q", "Diligence", "Tough technical questions",
    "1. What can you demonstrate today under an actual customer’s conditions? Which claims are still projections?\n2. Where does your solution fail, and how often have you seen that failure in the field?\n3. What was the baseline in an apples-to-apples benchmark? Who verified it?\n4. Which part gets harder when you go from 10 deployments to 100?\n5. What would a well-funded competitor need to copy this, and how long would it take?"),
  mk("tpl-biz-q", "Diligence", "Business questions",
    "1. Who pays, who uses the product, and who can block a purchase?\n2. Show the last three signed contracts. How many pilots converted to paid recurring work?\n3. What contribution margin remains after delivery, support, discounts and returns?\n4. Why did the last three deals you lost go elsewhere?\n5. What does the sales cycle look like from first meeting to cash in the bank?"),
  mk("tpl-summary", "Investment", "Short internal summary",
    "{{company}} — [one-sentence description]\nSector / stage / geography: {{sector}} / {{round}} / [geography]\nDeal source and founder background: {{founder}} — [background]\nTraction / revenue / key evidence:\nRound structure / prior investors:\nCompetition and differentiation:\nInvestment purview and open risks:\nDecision gate and next action:"),
];

/** Placeholders the app fills automatically, with a friendly label. */
export const KNOWN_VARS: Record<string, string> = {
  company: "Company", founder: "Founder", first: "Founder first name", sector: "Sector", round: "Round / stage",
  event: "Event", email: "Founder email", date: "Date", me: "Your name", owner: "Deal owner",
};

export const varsIn = (body: string): string[] => [...new Set([...body.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)].map((m) => m[1].toLowerCase()))];
export const blanksIn = (text: string): string[] => [...text.matchAll(/\[([^\]\n]{2,80})\]/g)].map((m) => m[1]);

/** Values for a company (blank where unknown). */
export function varsFor(d: AppData, companyName: string): Record<string, string> {
  const co: Company | undefined = companyName.trim() ? findCompanyByName(d, companyName) : undefined;
  const pros = Object.values(d.prospects).find((p) => (co && p.companyId === co.id) || p.company.trim().toLowerCase() === companyName.trim().toLowerCase());
  const event = pros?.eventId ? d.settings.outreachEvents?.find((e) => e.id === pros.eventId)?.name : undefined;
  // CHANGED (Deal Desk): fall back to the Ideas tracker and sourcing sheets for the founder.
  const key = companyName.trim().toLowerCase();
  const idea = Object.values(d.ideas ?? {}).find((i) => (i.startup ?? "").trim().toLowerCase() === key);
  const shs = d.sourcingSheets ?? {};
  const srow = Object.values(d.sourcing ?? {}).find((r) => { const R = shs[r.sheetId]?.roles; return !!R?.startup && (r.cells[R.startup] ?? "").trim().toLowerCase() === key; });
  const sR = srow ? shs[srow.sheetId].roles : undefined;
  const founder = co?.founder || pros?.founder || idea?.founder || (sR?.founder && srow ? srow.cells[sR.founder] : "") || "";
  const owner = co?.ownerId ? (d.members?.[co.ownerId]?.name ?? "") : "";
  return {
    company: co?.name ?? companyName.trim(),
    founder,
    first: founder.split(/\s+/)[0] ?? "",
    sector: co?.sector || pros?.sector || idea?.sector || (sR?.sector && srow ? srow.cells[sR.sector] : "") || "",
    round: co?.round || "",
    event: event ?? "",
    email: co?.email || pros?.email || (sR?.email && srow ? srow.cells[sR.email] : "") || "",
    date: formatLong(todayISO()),
    me: currentMemberName(),
    sender: currentMemberName(),
    owner: owner || currentMemberName(),
  };
}

/** Fill {{placeholders}}; unknown ones stay visible as {{name}} so you notice them. */
export function fillLib(body: string, vals: Record<string, string>): string {
  return body.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (m, k: string) => {
    const v = vals[k.toLowerCase()]?.trim();
    return v ? v : m;
  });
}

/** "Subject: …" on the first line → email subject + body. */
export function splitSubject(text: string): { subject?: string; body: string } {
  const m = text.match(/^\s*subject:\s*(.+)\n+/i);
  return m ? { subject: m[1].trim(), body: text.slice(m[0].length) } : { body: text };
}

export function channelFor(t: LibTemplate): "linkedin" | "email" | "whatsapp" | "other" {
  const s = `${t.title} ${t.body.slice(0, 40)}`.toLowerCase();
  if (s.includes("linkedin")) return "linkedin";
  if (s.includes("whatsapp")) return "whatsapp";
  if (/subject:|email|mail/.test(s)) return "email";
  return "other";
}
