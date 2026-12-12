import type {
  CallOutcome, CountKind, EntryKind, FollowupStatus, ICDecision, ICType, MeetingType, NoteStatus,
  OutreachChannel, OutreachStatus, Priority, TaskCategory, TaskStatus,
} from "./types";

export interface Option<T extends string> {
  value: T;
  label: string;
  tone?: Tone;
}
/** Semantic tone used by status pills. Kept separate from the brand accent. */
export type Tone = "neutral" | "brand" | "good" | "warn" | "bad" | "info";

export const MEETING_TYPES: Option<MeetingType>[] = [
  { value: "intro", label: "Intro Call" },
  { value: "followup", label: "Follow-up Call" },
  { value: "discussion", label: "Investment Discussion" },
  { value: "diligence", label: "Due Diligence Call" },
  { value: "other", label: "Other" },
];

export const CALL_OUTCOMES: Option<CallOutcome>[] = [
  { value: "interesting", label: "Interesting", tone: "good" },
  { value: "followup", label: "Follow Up", tone: "info" },
  { value: "evaluating", label: "Under Evaluation", tone: "warn" },
  { value: "pass", label: "Pass", tone: "neutral" },
  { value: "other", label: "Other", tone: "neutral" },
];

export const IC_TYPES: Option<ICType>[] = [
  { value: "pre_ic", label: "Pre-IC" },
  { value: "ic", label: "IC" },
  { value: "followup_ic", label: "Follow-up IC" },
  { value: "other", label: "Other" },
];

export const IC_DECISIONS: Option<ICDecision>[] = [
  { value: "proceed", label: "Proceed", tone: "good" },
  { value: "further", label: "Further Evaluation", tone: "warn" },
  { value: "hold", label: "Hold", tone: "info" },
  { value: "pass", label: "Pass", tone: "neutral" },
  { value: "pending", label: "Pending", tone: "neutral" },
];

export const OUTREACH_CHANNELS: Option<OutreachChannel>[] = [
  { value: "email", label: "Email" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "call", label: "Call" },
  { value: "other", label: "Other" },
];

export const OUTREACH_STATUSES: Option<OutreachStatus>[] = [
  { value: "sent", label: "Sent", tone: "neutral" },
  { value: "replied", label: "Replied", tone: "good" },
  { value: "scheduled", label: "Meeting Scheduled", tone: "good" },
  { value: "followup", label: "Follow-up Required", tone: "warn" },
  { value: "no_response", label: "No Response", tone: "neutral" },
  { value: "not_interested", label: "Not Interested", tone: "bad" },
];

export const NOTE_STATUSES: Option<NoteStatus>[] = [
  { value: "started", label: "Started", tone: "neutral" },
  { value: "in_progress", label: "In Progress", tone: "warn" },
  { value: "completed", label: "Completed", tone: "good" },
  { value: "review", label: "Sent for Review", tone: "info" },
];

export const TASK_CATEGORIES: Option<TaskCategory>[] = [
  { value: "research", label: "Research" },
  { value: "market", label: "Market Research" },
  { value: "sector", label: "Sector Research" },
  { value: "competitor", label: "Competitor Analysis" },
  { value: "founder", label: "Founder Research" },
  { value: "financial", label: "Financial Analysis" },
  { value: "deck", label: "Pitch Deck Review" },
  { value: "internal", label: "Internal Work" },
  { value: "data", label: "Data Work" },
  { value: "other", label: "Other" },
];

export const TASK_STATUSES: Option<TaskStatus>[] = [
  { value: "completed", label: "Completed", tone: "good" },
  { value: "in_progress", label: "In Progress", tone: "warn" },
  { value: "pending", label: "Pending", tone: "neutral" },
];

export const PRIORITIES: Option<Priority>[] = [
  { value: "low", label: "Low", tone: "neutral" },
  { value: "medium", label: "Medium", tone: "warn" },
  { value: "high", label: "High", tone: "bad" },
];

export const FOLLOWUP_STATUSES: Option<FollowupStatus>[] = [
  { value: "pending", label: "Pending", tone: "warn" },
  { value: "completed", label: "Completed", tone: "good" },
  { value: "cancelled", label: "Cancelled", tone: "neutral" },
];

export function optionLabel<T extends string>(opts: Option<T>[], v: T | undefined): string {
  if (!v) return "";
  return opts.find((o) => o.value === v)?.label ?? v;
}
export function optionTone<T extends string>(opts: Option<T>[], v: T | undefined): Tone {
  if (!v) return "neutral";
  return opts.find((o) => o.value === v)?.tone ?? "neutral";
}

/** Display metadata for each activity kind. */
export const KIND_META: Record<EntryKind, { label: string; singular: string; short: string; add: string }> = {
  calls: { label: "Investment Calls", singular: "Investment Call", short: "Calls", add: "Add Investment Call" },
  ics: { label: "IC Meetings", singular: "IC Meeting", short: "IC", add: "Add IC Meeting" },
  outreach: { label: "Companies Reached Out", singular: "Outreach", short: "Outreach", add: "Add Company" },
  preIc: { label: "Pre-IC Notes", singular: "Pre-IC Note", short: "Pre-IC", add: "Add Pre-IC Note" },
  postIc: { label: "Post-IC Notes", singular: "Post-IC Note", short: "Post-IC", add: "Add Post-IC Note" },
  other: { label: "Other Work", singular: "Task", short: "Other", add: "Add Task" },
};

export const COUNT_KINDS: CountKind[] = ["calls", "ics", "outreach", "preIc", "postIc"];
export const ALL_KINDS: EntryKind[] = ["calls", "ics", "outreach", "preIc", "postIc", "other"];
