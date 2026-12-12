/**
 * Form model shared by every activity editor, plus conversion to and from
 * typed entities. Keeps UI components free of entity-shape details.
 */
import type {
  AnyEntry, CallOutcome, Company, EntryKind, ICDecision, ICType, MeetingType, NoteStatus, OutreachChannel,
  OutreachStatus, TaskCategory, TaskStatus,
} from "../domain/types";
import { cleanText, isLikelyUrl, normaliseUrl, uid } from "../lib/text";

export interface EntryForm {
  company: string;
  sector: string;
  founder: string;
  time: string;
  notes: string;
  meetingType: MeetingType;
  outcome?: CallOutcome;
  icType: ICType;
  decision?: ICDecision;
  channel: OutreachChannel;
  outreachStatus: OutreachStatus;
  noteStatus: NoteStatus;
  docLink: string;
  title: string;
  category: TaskCategory;
  taskStatus: TaskStatus;
  /** CHANGED: pitch deck picked in the editor; uploaded to the company when the entry is added. Not stored in the log. */
  deck?: File;
  /** CHANGED: Pre-/Post-IC note uploaded as a file (new pick, or the one already attached). */
  docFile?: File;
  docFileId?: string;
}

const DEFAULTS_KEY = "vcworklog.lastUsed";
type Remembered = Partial<Pick<EntryForm, "meetingType" | "icType" | "channel" | "outreachStatus" | "noteStatus" | "category" | "taskStatus">>;

export function rememberedDefaults(): Remembered {
  try { return JSON.parse(localStorage.getItem(DEFAULTS_KEY) || "{}"); } catch { return {}; }
}
export function rememberDefaults(f: EntryForm, kind: EntryKind) {
  const cur = rememberedDefaults();
  const next: Remembered = { ...cur };
  if (kind === "calls") next.meetingType = f.meetingType;
  if (kind === "ics") next.icType = f.icType;
  if (kind === "outreach") { next.channel = f.channel; }
  if (kind === "other") next.category = f.category;
  try { localStorage.setItem(DEFAULTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

export function blankForm(time = ""): EntryForm {
  const r = rememberedDefaults();
  return {
    company: "", sector: "", founder: "", time, notes: "",
    meetingType: r.meetingType ?? "intro", outcome: undefined,
    icType: r.icType ?? "ic", decision: undefined,
    channel: r.channel ?? "email", outreachStatus: "sent",
    noteStatus: "completed", docLink: "",
    title: "", category: r.category ?? "research", taskStatus: "completed",
  };
}

export function formFromEntry(kind: EntryKind, e: AnyEntry, companies: Record<string, Company>): EntryForm {
  const base = blankForm(e.time ?? "");
  const cid = (e as { companyId?: string }).companyId;
  const c = cid ? companies[cid] : undefined;
  const f: EntryForm = { ...base, company: c?.name ?? "", sector: c?.sector ?? "", founder: c?.founder ?? "", notes: e.notes ?? "" };
  const any = e as unknown as Record<string, unknown>;
  switch (kind) {
    case "calls": f.meetingType = any.meetingType as MeetingType; f.outcome = any.outcome as CallOutcome | undefined; break;
    case "ics": f.icType = any.icType as ICType; f.decision = any.decision as ICDecision | undefined; break;
    case "outreach": f.channel = any.channel as OutreachChannel; f.outreachStatus = any.status as OutreachStatus; break;
    case "preIc": case "postIc": f.noteStatus = any.status as NoteStatus; f.docLink = (any.docLink as string) ?? ""; f.docFileId = any.docFileId as string | undefined; break;
    case "other": f.title = any.title as string; f.category = any.category as TaskCategory; f.taskStatus = any.status as TaskStatus; break;
  }
  return f;
}

export type FormErrors = Partial<Record<"company" | "title" | "docLink", string>>;
export function validateForm(kind: EntryKind, f: EntryForm): FormErrors {
  const err: FormErrors = {};
  if (kind !== "other" && !f.company.trim()) err.company = "Add a company name.";
  if (kind === "other" && !f.title.trim()) err.title = "Add a short task title.";
  if ((kind === "preIc" || kind === "postIc") && !isLikelyUrl(f.docLink)) err.docLink = "That doesn't look like a link. Paste the full document URL.";
  return err;
}

export function entryFromForm(kind: EntryKind, f: EntryForm, companyId: string | undefined, prev?: AnyEntry): AnyEntry {
  const now = new Date().toISOString();
  const base = { id: prev?.id ?? uid("e"), time: cleanText(f.time), notes: cleanText(f.notes), calendarEventId: prev?.calendarEventId, createdAt: prev?.createdAt ?? now, updatedAt: now };
  switch (kind) {
    case "calls": return { ...base, companyId: companyId!, meetingType: f.meetingType, outcome: f.outcome };
    case "ics": return { ...base, companyId: companyId!, icType: f.icType, decision: f.decision };
    case "outreach": return { ...base, companyId: companyId!, channel: f.channel, status: f.outreachStatus };
    case "preIc": case "postIc": return { ...base, companyId: companyId!, status: f.noteStatus, docLink: normaliseUrl(f.docLink), docFileId: f.docFileId || "" };
    case "other": return { ...base, companyId, title: f.title.trim(), category: f.category, status: f.taskStatus };
  }
}

/** Split pasted text into company names: one per line (commas/semicolons also accepted), trimmed, de-duplicated, bullets stripped. */
export function parseCompanyList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n;]|,(?=\s*[A-Z0-9])/)) {
    const name = raw.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, "").trim();
    if (!name) continue;
    const k = name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(name);
  }
  return out;
}
