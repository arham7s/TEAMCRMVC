/**
 * Team layer for VCats Deal Desk. The VC WorkLog engine (companies, logs, notes, files,
 * evaluations, reminders) is shared by the whole team; these types add who is who,
 * the Ideas tracker, comments and IC voting on top.
 */

export type Role = "admin" | "member" | "viewer";
export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", member: "Member", viewer: "Viewer" };

export interface Member {
  id: string;
  name: string;
  email?: string;
  role: Role;
  /** Salted SHA-256 of the password (preview and local mode only; the hosted app signs in with Google). */
  pwHash?: string;
  salt?: string;
  active?: boolean;
  /** Notifications newer than this have not been seen. */
  seenAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_TEAM: Omit<Member, "createdAt" | "updatedAt">[] = [
  // The admin's sign-in email comes from VITE_ADMIN_EMAIL so it isn't written into the public repo.
  { id: "m-arham", name: "Arham", email: (import.meta.env.VITE_ADMIN_EMAIL as string | undefined) || undefined, role: "admin", active: true },
  { id: "m-reshma", name: "Reshma", role: "member", active: true },
  { id: "m-kevin", name: "Kevin", role: "member", active: true },
];

/** No longer on the team: hidden from sign-in and pickers; their past work keeps their name. */
export const FORMER_MEMBERS = /^(raunak|hargun|sujal)\b/i;

/** Who created and last changed a record. Added to every record the team saves. */
export interface Stamp { createdBy?: string; updatedBy?: string }

/* ------------------------------------------------------------------ Ideas */

/** The two tabs of the team's Ideas tracker workbook. */
export type IdeaSheet = "inbound" | "mails";
export const IDEA_SHEETS: { value: IdeaSheet; label: string }[] = [
  { value: "inbound", label: "Inbound" },
  { value: "mails", label: "Mails" },
];
export const DECK_STATUSES = ["Requested", "Received", "N/A", "Awaited"];
export const MAIL_STATUSES = ["Under Evaluation", "Deck Requested", "Passed for Now", "Call arranged"];
export const INBOUND_STATUSES = ["Idea", "Pre-revenue", "Early revenue", "Growth Stage", "Passed"];

export interface Idea extends Stamp {
  id: string;
  sheet: IdeaSheet;
  srNo?: number;
  date?: string; // YYYY-MM-DD
  startup: string;
  oneLiner?: string;
  status?: string;
  sector?: string;
  location?: string;
  website?: string;
  linkedin?: string;
  founder?: string;
  comment?: string;
  competitors?: string;
  notes?: string;
  /** Requested / Received / N/A / Awaited (Inbound) or Yes / No (Mails). */
  pitchDeck?: string;
  repliedBy?: string;
  evaluatedBy?: string;
  /** Set once moved to the pipeline. */
  companyId?: string;
  passReason?: string;
  createdAt: string;
  updatedAt: string;
}

/** Columns of each tab, in the workbook's order. */
export const IDEA_COLUMNS: Record<IdeaSheet, { key: keyof Idea; label: string; width?: number; options?: string[] | "team" }[]> = {
  inbound: [
    { key: "srNo", label: "Sr. No.", width: 56 }, { key: "date", label: "Date", width: 104 }, { key: "startup", label: "Startup", width: 160 },
    { key: "oneLiner", label: "One liner", width: 240 }, { key: "status", label: "Status", width: 120 }, { key: "sector", label: "Sector", width: 160 },
    { key: "location", label: "Location", width: 130 }, { key: "website", label: "Website", width: 150 }, { key: "founder", label: "Founder", width: 140 },
    { key: "comment", label: "Comment", width: 220 }, { key: "competitors", label: "Competitors (if any)", width: 160 }, { key: "notes", label: "Additional Notes", width: 220 },
    { key: "pitchDeck", label: "Pitch Deck", width: 110, options: DECK_STATUSES }, { key: "repliedBy", label: "Replied by", width: 110, options: "team" },
    { key: "evaluatedBy", label: "Evaluated by", width: 110, options: "team" },
  ],
  mails: [
    { key: "srNo", label: "S.No", width: 56 }, { key: "date", label: "Date", width: 104 }, { key: "startup", label: "Startup", width: 160 },
    { key: "oneLiner", label: "One liner", width: 240 }, { key: "sector", label: "Sector", width: 160 }, { key: "location", label: "Location", width: 130 },
    { key: "website", label: "Website", width: 150 }, { key: "linkedin", label: "LinkedIn", width: 150 }, { key: "pitchDeck", label: "Pitch Deck", width: 90, options: ["Yes", "No"] },
    { key: "status", label: "Status", width: 140, options: MAIL_STATUSES }, { key: "repliedBy", label: "Reply", width: 110, options: "team" },
    { key: "evaluatedBy", label: "Evaluation", width: 110, options: "team" },
  ],
};

/* ------------------------------------------------------- Contacts (shared) */

/** Contact details typed in by hand on the Founders page (they win over what's on the company). */
export interface FounderContact { key: string; email?: string; phone?: string; linkedin?: string; updatedAt: string; updatedBy?: string; createdBy?: string }

/** IC members the team reaches out to. */
export interface ICMember {
  id: string;
  name: string;
  firm?: string;
  role?: string;
  phone?: string;
  email?: string;
  linkedin?: string;
  focus?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}

/** "I'm reaching out": one person owns first contact with a startup for 14 days. */
export interface Claim { key: string; name: string; by: string; at: string; note?: string; createdBy?: string; updatedBy?: string }
export const CLAIM_DAYS = 14;
export const claimLive = (c: Claim | undefined, now = Date.now()) => !!c && !!c.by && now - new Date(c.at).getTime() < CLAIM_DAYS * 864e5;

export type WaitingOn = "us" | "founder" | "ic";
export const WAITING_LABEL: Record<WaitingOn, string> = { us: "Our move", founder: "Waiting on founder", ic: "Waiting on IC" };

/* --------------------------------------------------------------- Comments */

export interface Comment extends Stamp {
  id: string;
  companyId: string;
  text: string;
  /** Member ids @mentioned in the text. */
  mentions?: string[];
  createdAt: string;
  updatedAt: string;
}

/* --------------------------------------------------------------------- IC */

export type Vote = "yes" | "no" | "maybe";
export const VOTE_LABEL: Record<Vote, string> = { yes: "Invest", maybe: "Need more", no: "Pass" };

/** IC record kept on the company (Company.ic). */
export interface ICInfo {
  date?: string;
  presenterId?: string;
  /** Amount asked / proposed, free text ("Rs 2 Cr of a Rs 8 Cr round"). */
  amount?: string;
  /** Votes stay hidden from others until you vote (or the decision is recorded). */
  votes?: Record<string, { vote: Vote; note?: string; at: string }>;
  checklist?: Record<string, boolean>;
  conditions?: string;
  /** IC members this deal was sent to, and whether they replied. */
  outreach?: Record<string, { sentAt: string; by?: string; reply?: "yes" | "no" | "maybe" | ""; note?: string }>;
  decision?: "approved" | "rejected" | "deferred";
  decidedAt?: string;
}

export const DD_CHECKLIST = [
  "Pitch deck reviewed", "Financials / MIS received", "Cap table received", "Founder references", "Customer calls",
  "Market sizing checked", "Competition mapped", "Legal / compliance check", "Pre-IC note written", "Term sheet draft",
];
