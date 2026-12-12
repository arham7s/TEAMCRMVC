import type { ISODate } from "./types";

/**
 * CHANGED: the "Evaluation – Master Format" sheet as data. Each field maps to its row in the
 * Excel template (column B = answer, column C = extra notes), so export fills the exact cells.
 */
export type EvalFieldKind = "short" | "long" | "money";
export interface EvalField { k: string; label: string; row: number; kind: EvalFieldKind; hint?: string; placeholder?: string; suggest?: string[] }
export interface EvalSection { id: string; title: string; row: number; icon: string; blurb: string; fields: EvalField[] }

export const EVAL_SECTIONS: EvalSection[] = [
  { id: "profile", title: "Company Profile", row: 2, icon: "building", blurb: "Who they are", fields: [
    { k: "location", label: "Location of Company", row: 3, kind: "short", placeholder: "e.g. Bengaluru, Karnataka" },
    { k: "incorporated", label: "Year of Incorporation", row: 4, kind: "short", placeholder: "e.g. 2022" },
    { k: "launch", label: "Date of Commercial Launch", row: 5, kind: "short", placeholder: "e.g. Mar 2024" },
    { k: "incubated", label: "Incubated/Accelerated", row: 6, kind: "short", placeholder: "e.g. IIT Madras Incubation Cell", suggest: ["No"] },
    { k: "pedigree", label: "Founder's Pedigree", row: 7, kind: "long", placeholder: "Education, past roles, prior startups, domain depth" },
    { k: "teamSize", label: "Team Size", row: 9, kind: "short", placeholder: "e.g. 14 (6 engineering)" },
  ] },
  { id: "product", title: "Product", row: 11, icon: "target", blurb: "What they build and for whom", fields: [
    { k: "market", label: "Market", row: 12, kind: "long", placeholder: "Market, size (TAM/SAM), tailwinds" },
    { k: "problem", label: "Problem Statement", row: 13, kind: "long" },
    { k: "solution", label: "Solution", row: 14, kind: "long" },
    { k: "valueProp", label: "Main Value proposition", row: 18, kind: "long" },
    { k: "ip", label: "Patents/License/IP", row: 19, kind: "short", suggest: ["None", "Filed", "Granted"] },
    { k: "audience", label: "Target Audience", row: 20, kind: "short" },
    { k: "revenueModel", label: "Revenue Model", row: 21, kind: "short", suggest: ["SaaS subscription", "Transaction fee", "Hardware + service", "D2C", "B2B contracts"] },
    { k: "clients", label: "Current Clients/Pilots", row: 22, kind: "long" },
    { k: "usp", label: "USP/ MOAT", row: 23, kind: "long" },
    { k: "gtm", label: "Go to Market Strategy", row: 24, kind: "long" },
    { k: "geo", label: "Geographical Presence", row: 25, kind: "short" },
    { k: "unitEconomics", label: "Unit Economics", row: 26, kind: "long", placeholder: "CAC, LTV, contribution margin per unit" },
    { k: "acv", label: "ACV/AOV", row: 27, kind: "money" },
    { k: "repeatRate", label: "Repeat rate", row: 29, kind: "short" },
    { k: "competition", label: "Competition", row: 30, kind: "long", placeholder: "Who else, and why they win" },
  ] },
  { id: "financials", title: "Financials", row: 32, icon: "chart", blurb: "Revenue so far and ahead", fields: [
    { k: "lastFyRevenue", label: "Last FY Revenue", row: 33, kind: "money" },
    { k: "ytdRevenue", label: "Current FY YTD Revenue", row: 34, kind: "money" },
    { k: "projThisYear", label: "Projection for this year", row: 35, kind: "money" },
    { k: "projNextYear", label: "Next year rev projection", row: 36, kind: "money" },
    { k: "mrr", label: "Last few months/ MRR", row: 37, kind: "money", placeholder: "e.g. Aug ₹18L · Sep ₹22L · Oct ₹25L" },
    { k: "customerGrowth", label: "Client/ cutomer growth", row: 39, kind: "short" },
  ] },
  { id: "health", title: "Financial Health", row: 42, icon: "activity", blurb: "Margins, burn, runway", fields: [
    { k: "grossMargin", label: "Gross Margins", row: 43, kind: "short", placeholder: "e.g. 42%" },
    { k: "burn", label: "Burn Rate", row: 44, kind: "money", placeholder: "e.g. ₹30L / month" },
    { k: "runway", label: "Runway", row: 45, kind: "short", placeholder: "e.g. 9 months" },
  ] },
  { id: "funding", title: "Funding History", row: 47, icon: "repeat", blurb: "What they've raised", fields: [
    { k: "prevRound", label: "Previous Round Size", row: 48, kind: "money" },
    { k: "prevValuation", label: "Valuation", row: 49, kind: "money" },
    { k: "investors", label: "Investors", row: 50, kind: "long" },
  ] },
  { id: "round", title: "Round Details", row: 52, icon: "flag", blurb: "The raise on the table", fields: [
    { k: "roundSize", label: "Current Round Size", row: 53, kind: "money" },
    { k: "roundValuation", label: "Valuation", row: 54, kind: "money", placeholder: "Pre / post-money" },
    { k: "commitment", label: "Commitment for the Current Round", row: 55, kind: "short" },
    { k: "valuationRationale", label: "Rationale for Valuation", row: 56, kind: "long" },
    { k: "fundUse", label: "Fund Utilization", row: 57, kind: "long", placeholder: "e.g. 40% tech · 35% GTM · 25% team" },
    { k: "exit", label: "Exit to investors", row: 59, kind: "long" },
  ] },
  { id: "others", title: "Others", row: 61, icon: "folder", blurb: "Documents to collect", fields: [
    { k: "captable", label: "Captable", row: 62, kind: "short", suggest: ["Received", "Requested", "Pending"] },
    { k: "founderCapital", label: "Founder's capital", row: 63, kind: "short" },
    { k: "mis", label: "Detailed MIS/Projections", row: 64, kind: "short", suggest: ["Received", "Requested", "Pending"] },
  ] },
];
export const EVAL_FIELDS: EvalField[] = EVAL_SECTIONS.flatMap((s) => s.fields);

export type EvalCallType = "intro" | "followup" | "dd" | "other";
export const EVAL_CALL_TYPES: { value: EvalCallType; label: string }[] = [
  { value: "intro", label: "Intro call" }, { value: "followup", label: "Follow-up" }, { value: "dd", label: "Due diligence" }, { value: "other", label: "Other" },
];
export type EvalVerdict = "strong" | "maybe" | "pass";
export const EVAL_VERDICTS: { value: EvalVerdict; label: string; tone: string }[] = [
  { value: "strong", label: "Strong — move ahead", tone: "good" }, { value: "maybe", label: "Maybe — dig deeper", tone: "warn" }, { value: "pass", label: "Pass", tone: "bad" },
];

export interface Evaluation {
  id: string;
  companyId?: string;
  companyName: string;
  date: ISODate;
  callType?: EvalCallType;
  /** Who joined from their side. */
  attendees?: string;
  calendarEventId?: string;
  /** Answers (column B) and extra notes (column C), keyed by field. */
  values: Record<string, string>;
  notes: Record<string, string>;
  /** Free notes taken during the call. */
  scratch?: string;
  verdict?: EvalVerdict | "";
  nextSteps?: string;
  /** Seconds on the call timer. */
  duration?: number;
  /** Set once this call has been added to the Daily Log. */
  loggedCall?: boolean;
  /** CHANGED: set once the post-call wrap-up (log, follow-ups, stage) has been done. */
  wrappedUp?: boolean;
  createdAt: string;
  createdBy?: string;
  updatedBy?: string;
  updatedAt: string;
}

export const evalFilled = (e: Evaluation) => EVAL_FIELDS.filter((f) => (e.values?.[f.k] ?? "").trim()).length;
export const evalProgress = (e: Evaluation) => evalFilled(e) / EVAL_FIELDS.length;
