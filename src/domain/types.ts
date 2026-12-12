import type { Evaluation } from "./evaluation";
import type { Claim, Comment, FounderContact, ICInfo, ICMember, Idea, Member, WaitingOn } from "../team/types";
import type { SourcingRow, SourcingSheet } from "../team/sourcing";
/**
 * Domain model for VCats Deal Desk.
 *
 * Every activity references a Company by id. A DailyLog is the aggregate for
 * one calendar date and owns that day's activity records. Follow-ups live on
 * their own because they outlive the day they were created on.
 */

export type ISODate = string; // "YYYY-MM-DD"
export type ISODateTime = string; // new Date().toISOString()

export interface Company {
  id: string;
  name: string;
  sector?: string;
  founder?: string;
  /** Founder contact details (filled from the Outreach Sheet or company page). */
  phone?: string;
  email?: string;
  linkedin?: string;
  /** Pipeline stage set by hand. When absent the stage is derived from logged activity. */
  stage?: DealStage;
  /** Why we passed (required when moving to "passed"); kept as pass memory. */
  passReason?: string;
  /** Round being raised, e.g. "Seed", "Pre-Series A". */
  round?: string;
  /** Who/where this deal came from (referral, inbound, Tracxn…). */
  source?: string;
  stageUpdatedAt?: ISODateTime;
  /** CHANGED: every stage move, so the funnel can measure time spent in each stage. */
  stageLog?: { stage: DealStage; at: ISODateTime }[];
  /** CHANGED: the activity the pass was decided at ("passed after the IC meeting on 26 Oct"). */
  passedAfter?: { date: ISODate; what: string } | null;
  /** CHANGED: what happens next on this deal, and by when. */
  nextStep?: string;
  nextStepDue?: ISODate;
  /** CHANGED: company website (quick-add from the browser fills it). */
  website?: string;
  /** CHANGED: values for your own fields (Settings → Custom fields), keyed by field id. */
  custom?: Record<string, string>;
  /** CHANGED (Deal Desk): IC record (date, presenter, votes, checklist, decision). */
  ic?: ICInfo;
  /** CHANGED (Deal Desk): who owns the deal, whose move it is, and who follows it. */
  ownerId?: string;
  waitingOn?: WaitingOn | "";
  watchers?: string[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

/** CHANGED: a field you add to every company (e.g. TRL, ARR, cheque size). */
export interface CustomField { id: string; label: string; type: "text" | "number" | "select"; options?: string[] }

/** CHANGED: a saved Pipeline filter, shown as a tab. */
export interface SavedView {
  id: string;
  name: string;
  q?: string;
  stages?: DealStage[];
  sector?: string;
  round?: string;
  source?: string;
  /** Only deals with no contact for at least this many days. */
  quietDays?: number;
  /** Only active deals with no next step. */
  noNext?: boolean;
  /** Custom field id → value to match. */
  custom?: Record<string, string>;
}

/** VC pipeline stages (OpenDealflow-style board). */
export type DealStage = "sourced" | "contacted" | "call" | "evaluation" | "ic" | "termsheet" | "invested" | "passed";

interface EntryBase {
  id: string;
  /** "HH:MM" local time the activity happened / was logged. Optional. */
  time?: string;
  notes?: string;
  /** Google Calendar event this entry was created from, if any. */
  calendarEventId?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

export type MeetingType = "intro" | "followup" | "discussion" | "diligence" | "other";
export type CallOutcome = "interesting" | "followup" | "evaluating" | "pass" | "other";
export interface InvestmentCall extends EntryBase {
  companyId: string;
  meetingType: MeetingType;
  outcome?: CallOutcome;
}

export type ICType = "pre_ic" | "ic" | "followup_ic" | "other";
export type ICDecision = "proceed" | "further" | "hold" | "pass" | "pending";
export interface ICMeeting extends EntryBase {
  companyId: string;
  icType: ICType;
  decision?: ICDecision;
}

export type OutreachChannel = "email" | "linkedin" | "whatsapp" | "call" | "other";
export type OutreachStatus = "sent" | "replied" | "scheduled" | "followup" | "no_response" | "not_interested";
export interface Outreach extends EntryBase {
  companyId: string;
  channel: OutreachChannel;
  status: OutreachStatus;
}

export type NoteStatus = "started" | "in_progress" | "completed" | "review";
export interface EvaluationNote extends EntryBase {
  companyId: string;
  status: NoteStatus;
  docLink?: string;
  /** CHANGED: the note itself uploaded from your computer (a file in Files). */
  docFileId?: string;
}
export type PreICNote = EvaluationNote;
export type PostICNote = EvaluationNote;

export type TaskCategory =
  | "research" | "market" | "sector" | "competitor" | "founder" | "financial"
  | "deck" | "internal" | "data" | "other";
export type TaskStatus = "completed" | "in_progress" | "pending";
export interface OtherTask extends EntryBase {
  title: string;
  companyId?: string;
  category: TaskCategory;
  status: TaskStatus;
}

/** The five countable activity kinds plus "other". */
export type EntryKind = "calls" | "ics" | "outreach" | "preIc" | "postIc" | "other";
export type CountKind = Exclude<EntryKind, "other">;

export interface EntryByKind {
  calls: InvestmentCall;
  ics: ICMeeting;
  outreach: Outreach;
  preIc: PreICNote;
  postIc: PostICNote;
  other: OtherTask;
}
export type AnyEntry = EntryByKind[EntryKind];

export interface DailyLog {
  date: ISODate;
  calls: InvestmentCall[];
  ics: ICMeeting[];
  outreach: Outreach[];
  preIc: PreICNote[];
  postIc: PostICNote[];
  other: OtherTask[];
  /** Bulk counts for busy days, added on top of individual records. */
  quickCounts: Partial<Record<CountKind, number>>;
  keyWork?: string;
  priorities: string[];
  /** CHANGED (Deal Desk): each person's key work, priorities and quick counts for the day. */
  byMember?: Record<string, { keyWork?: string; priorities?: string[]; quickCounts?: Partial<Record<CountKind, number>> }>;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

export type Priority = "low" | "medium" | "high";
export type FollowupStatus = "pending" | "completed" | "cancelled";
export interface Followup {
  id: string;
  companyId?: string;
  task: string;
  dueDate: ISODate;
  priority: Priority;
  status: FollowupStatus;
  /** Daily log date this follow-up was created from. */
  sourceDate: ISODate;
  completedAt?: ISODateTime;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

/**
 * Outreach Sheet row: a company/founder you might contact. Lives outside the
 * daily logs until you decide to reach out, which then logs an Outreach entry.
 */
export type ProspectStatus = "new" | "shortlisted" | "contacted" | "skip";
/** How strongly you believe in the company before reaching out. */
export type Conviction = "high" | "medium" | "low";
export interface Prospect {
  id: string;
  company: string;
  founder?: string;
  phone?: string;
  email?: string;
  linkedin?: string;
  sector?: string;
  /** "Something relevant": why this company is interesting. */
  notes?: string;
  status: ProspectStatus;
  conviction?: Conviction;
  /** Company record once reached out (or matched by name). */
  companyId?: string;
  contactedOn?: ISODate;
  /** NEW: the event this company came from; absent = Direct outreach. */
  eventId?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

export type ThemePref = "system" | "light" | "dark";
export type DateFormatPref = "d MMM yyyy" | "MMM d, yyyy" | "dd/MM/yyyy" | "yyyy-MM-dd";
export type DefaultView = "dashboard" | "log";
export interface Settings {
  name: string;
  /** 0 = Sunday … 6 = Saturday */
  workingDays: number[];
  defaultView: DefaultView;
  dateFormat: DateFormatPref;
  theme: ThemePref;
  /** NEW: colour theme used in light mode (see src/theme/palettes.ts). Defaults to "lotus". */
  lightTheme?: string;
  /** NEW: colour theme used in dark mode. Defaults to "boardroom". */
  darkTheme?: string;
  /** NEW: events you collect startups from (Outreach Sheet → Events). */
  outreachEvents?: OutreachEvent[];
  /** When a backup file was last downloaded (any device). Drives the weekly reminder. */
  lastBackupAt?: ISODateTime;
  /** Data layout version, so future changes can upgrade old data instead of breaking it. */
  schemaVersion?: number;
  /** Outreach message templates; defaults are used when absent. */
  templates?: MessageTemplate[];
  /** CHANGED: saved Pipeline views and your own company fields. */
  savedViews?: SavedView[];
  customFields?: CustomField[];
}

/** NEW: an event (demo day, conference, meetup) that companies on the Outreach Sheet came from. */
export interface OutreachEvent {
  id: string;
  name: string;
  date?: ISODate;
  location?: string;
  notes?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

export interface MessageTemplate {
  id: string;
  name: string;
  channel: OutreachChannel;
  /** Email subject (email templates only). */
  subject?: string;
  /** Placeholders: {founder} {first} {company} {sector} {why} {me} */
  body: string;
}

export const DEFAULT_SETTINGS: Settings = {
  name: "",
  workingDays: [1, 2, 3, 4, 5],
  defaultView: "dashboard",
  dateFormat: "d MMM yyyy",
  theme: "system",
};

/** A note to raise with someone on the team. */
/** CHANGED: Templates library — reusable outreach drafts, founder questions, note formats. */
export interface LibTemplate {
  id: string;
  title: string;
  /** Outreach, Meeting, Diligence, Investment… (free text, so you can add your own). */
  category: string;
  /** Placeholders like {{company}} {{founder}} get filled in; [square brackets] are spots to write yourself. */
  body: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

/** CHANGED: personal reminders / checklist — not tied to a company (e.g. "Follow up with Kevin on the MIS"). */
export interface Reminder {
  id: string;
  text: string;
  /** Who it involves, e.g. "Kevin", "Reshma". */
  person?: string;
  due?: ISODate;
  /** "HH:MM" — a notification fires at this time on the due day. */
  time?: string;
  companyId?: string;
  done?: boolean;
  doneAt?: ISODateTime;
  /** Set once the due-time notification has been shown. */
  notifiedAt?: ISODateTime;
  /** CHANGED (Deal Desk): teammate this is assigned to (an action item); absent = the creator's own reminder. */
  assigneeId?: string;
  /** CHANGED (Deal Desk): last "Remind" nudge from the assigner. */
  nudgedAt?: ISODateTime;
  /** CHANGED (Deal Desk): visible to the whole team on the Team tab (assigned items always are). */
  shared?: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

export interface TeamNote {
  id: string;
  /** CHANGED: optional title shown on the note card (falls back to the first line). */
  title?: string;
  text: string;
  /** Who to discuss it with (free text, e.g. "Manager", "Rahul"). */
  with?: string;
  /** CHANGED: companies this note is about; shown on those companies (hover, preview, page). */
  companyIds?: string[];
  /** CHANGED: pinned notes stay at the top (and show on Today). */
  pinned?: boolean;
  pinnedAt?: string;
  done?: boolean;
  /** CHANGED (Deal Desk): notes are private unless shared with the team. */
  shared?: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

/**
 * Something kept in the Files section. Uploaded files and pasted Sheets/Docs
 * content are stored as chunks under blobs/{id}/c/{i}; this record is the
 * small description shown in lists. Links have no stored content.
 */
export type StoredFileKind = "file" | "sheet" | "doc" | "link";
export interface StoredFile {
  id: string;
  kind: StoredFileKind;
  name: string;
  mime?: string;
  /** Bytes of the stored content. */
  size?: number;
  /** Number of stored chunks (used to verify a download is complete). */
  chunks?: number;
  url?: string;
  companyId?: string;
  /** CHANGED: "deck" = the company's pitch deck (shown on the company and its log entries). */
  tag?: "deck" | "preIc" | "postIc";
  /** CHANGED: folder on the Files page (none = Unfiled). */
  folderId?: string;
  /** Pasted sheet dimensions, for the list. */
  rows?: number;
  cols?: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** CHANGED (Deal Desk): team member who created / last changed this. */
  createdBy?: string;
  updatedBy?: string;
}

/** Whole application state held in memory. */
export interface AppData {
  logs: Record<ISODate, DailyLog>;
  companies: Record<string, Company>;
  followups: Record<string, Followup>;
  prospects: Record<string, Prospect>;
  notes?: Record<string, TeamNote>;
  reminders?: Record<string, Reminder>;
  /** CHANGED: undefined until the library is first created (then defaults are seeded once). */
  libTemplates?: Record<string, LibTemplate>;
  files?: Record<string, StoredFile>;
  /** CHANGED: leave, holidays and work trips (date ranges). */
  away?: Record<string, AwayEntry>;
  /** CHANGED: folders for organising Files. */
  folders?: Record<string, FileFolder>;
  /** CHANGED: call evaluations (Evaluation – Master Format). */
  evals?: Record<string, Evaluation>;
  /** CHANGED: written by the nightly GitHub backup (read-only in the app). */
  backupStatus?: { at: string; days?: number; companies?: number; notes?: number; files?: number; newFiles?: number };
  /** CHANGED (Deal Desk): team members, Ideas tracker rows and company comments. */
  members?: Record<string, Member>;
  ideas?: Record<string, Idea>;
  comments?: Record<string, Comment>;
  /** CHANGED (Deal Desk): the sourcing tracker workbook (Outbound, Inbound, Startup Meeting…). */
  sourcingSheets?: Record<string, SourcingSheet>;
  sourcing?: Record<string, SourcingRow>;
  /** CHANGED (Deal Desk): hand-typed founder contact details, and the IC members directory. */
  founderContacts?: Record<string, FounderContact>;
  icMembers?: Record<string, ICMember>;
  claims?: Record<string, Claim>;
  settings: Settings;
}

export interface FileFolder { id: string; name: string; color?: number; createdAt: string; updatedAt: string }

/** CHANGED: a day or range of days off work, or away on a work trip. */
export type AwayKind = "leave" | "holiday" | "trip";
export interface AwayEntry {
  id: string;
  kind: AwayKind;
  from: ISODate;
  /** Inclusive; same as `from` for a single day. */
  to: ISODate;
  reason?: string;
  createdAt: string;
  updatedAt: string;
}
