/**
 * Google Calendar (read-only) through the claude.ai `mcp` capability.
 * The page calls the viewer's own Google Calendar connector; no tokens or
 * calendar data are stored by the app — events are fetched when shown.
 */
import { useEffect, useRef, useState } from "react";
import type { Company, EntryKind, ISODate } from "../domain/types";
import { addDays, toISO } from "../lib/dates";
import { IS_WEB } from "./web";

export const CAL_SERVER = "Google Calendar";
const TOOL = "list_events";

export interface CalAttendee { email: string; self?: boolean; organizer?: boolean; name?: string }
export interface CalEvent {
  id: string;
  /** Local day the meeting starts on (all-day events: their first day). */
  date: ISODate;
  title: string;
  allDay: boolean;
  /** "HH:MM" local start/end (empty for all-day). */
  start: string;
  end: string;
  attendees: CalAttendee[];
  link?: string;
}
export type CalStatus = "off" | "loading" | "ready" | "error";
export interface CalState {
  status: CalStatus;
  events: CalEvent[];
  errorCode?: string;
  /** Calendar the connector reads (usually the Google account's address). */
  account?: string;
  storedAt?: number;
}

interface McpErr { code: string; message?: string }
interface McpApi {
  watchTool(server: string, tool: string, input: unknown, handler: (ev: { type: "data"; result: { payload?: unknown; cache?: { storedAt: number } } } | { type: "error"; error: McpErr }) => void, options?: { cache?: { staleTime?: number }; refetchInterval?: number }): () => void;
  invalidate?(server?: string, tool?: string): Promise<void>;
}

let mcpPromise: Promise<McpApi | null> | null = null;
export function getMcp(): Promise<McpApi | null> {
  if (!mcpPromise) {
    const host = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
    mcpPromise = host && typeof host.use === "function" ? host.use("mcp").then((m) => (m as McpApi) ?? null).catch(() => null) : Promise.resolve(null);
  }
  return mcpPromise;
}

const pad = (n: number) => String(n).padStart(2, "0");
function offsetFor(date: ISODate): string {
  const d = new Date(`${date}T12:00:00`);
  const m = -d.getTimezoneOffset();
  return `${m >= 0 ? "+" : "-"}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`;
}
function hhmm(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseEvents(payload: unknown): { events: CalEvent[]; account?: string } {
  const p = (payload ?? {}) as { events?: unknown[]; summary?: string; items?: unknown[] };
  const raw = (Array.isArray(p.events) ? p.events : Array.isArray(p.items) ? p.items : []) as Record<string, unknown>[];
  const events: CalEvent[] = [];
  for (const e of raw) {
    if (e.status === "cancelled") continue;
    // Calendar REST API says "default"/"fromGmail"; the Claude connector says "DEFAULT"/"FROM_GMAIL".
    const type = String(e.eventType ?? "default").toLowerCase().replace(/_/g, "");
    if (!["default", "fromgmail"].includes(type)) continue;
    const start = (e.start ?? {}) as { dateTime?: string; date?: string };
    const end = (e.end ?? {}) as { dateTime?: string; date?: string };
    const attendees = ((e.attendees as Record<string, unknown>[]) ?? []).map((a) => ({ email: String(a.email ?? ""), self: !!a.self, organizer: !!a.organizer, name: a.displayName as string | undefined }));
    const me = attendees.find((a) => a.self);
    if (me && (e.attendees as Record<string, unknown>[]).find((a) => a.self)?.responseStatus === "declined") continue;
    const day = start.dateTime ? toISO(new Date(start.dateTime)) : (start.date ?? "").slice(0, 10);
    events.push({
      id: String(e.id ?? Math.random()), date: day, title: String(e.summary ?? "(No title)").trim(), allDay: !start.dateTime,
      start: hhmm(start.dateTime), end: hhmm(end.dateTime), attendees, link: e.htmlLink as string | undefined,
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.allDay === b.allDay ? a.start.localeCompare(b.start) : a.allDay ? -1 : 1));
  return { events, account: typeof p.summary === "string" ? p.summary : undefined };
}

const AUTHZ = new Set(["needs_reauth", "server_not_connected", "selection_required", "not_in_manifest", "blocked_by_policy", "approval_required", "server_not_found"]);
const OFF = new Set(["not_granted", "capability_disabled", "capability_removed"]);

// CHANGED: several cards on one page ask for the same day; share one request for 30 s.
type Fetched = { ok: boolean; j: { code?: string; summary?: string; events?: unknown[] } };
const inflight = new Map<string, { at: number; p: Promise<Fetched> }>();
function fetchEvents(qs: string): Promise<Fetched> {
  const hit = inflight.get(qs);
  if (hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetch(`/api/calendar/events?${qs}`, { credentials: "same-origin", cache: "no-store" })
    .then(async (r) => ({ ok: r.ok, j: (await r.json().catch(() => ({}))) as Fetched["j"] }));
  p.catch(() => inflight.delete(qs));
  inflight.set(qs, { at: Date.now(), p });
  return p;
}
export function refreshCalendarCache() { inflight.clear(); }

/** Live list of one day's events. `status: "off"` when this view can't reach connectors at all. */
export function useCalendarDay(date: ISODate): CalState & { refresh: () => void } {
  return useCalendarRange(date, 1);
}

/** CHANGED: live list of events for `days` days starting at `date` (e.g. a whole week). */
export function useCalendarRange(date: ISODate, days: number): CalState & { refresh: () => void } {
  const [state, setState] = useState<CalState>({ status: "loading", events: [] });
  const [nonce, setNonce] = useState(0);
  const mcpRef = useRef<McpApi | null>(null);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    setState((s) => ({ ...s, status: s.status === "ready" && s.events.length ? "ready" : "loading", events: [] }));
    if (IS_WEB) {
      // Vercel deployment: our own /api route reads Google Calendar server-side.
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const q = new URLSearchParams({ start: `${date}T00:00:00${offsetFor(date)}`, end: `${addDays(date, days)}T00:00:00${offsetFor(addDays(date, days))}`, tz });
      const load = async () => {
        try {
          const r = await fetchEvents(q.toString());
          const j = r.j;
          if (cancelled) return;
          if (r.ok) { const { events, account } = parseEvents(j); setState({ status: "ready", events, account, storedAt: Date.now() }); return; }
          const code = j.code === "not_connected" ? "server_not_connected" : j.code ?? "upstream_error";
          setState((s) => ({ ...s, status: "error", errorCode: code, events: AUTHZ.has(code) ? [] : s.events }));
        } catch {
          if (!cancelled) setState((s) => ({ ...s, status: "error", errorCode: "server_unavailable" }));
        }
      };
      void load();
      const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5 * 60_000);
      const onFocus = () => void load();
      window.addEventListener("focus", onFocus);
      return () => { cancelled = true; clearInterval(timer); window.removeEventListener("focus", onFocus); };
    }
    getMcp().then((mcp) => {
      if (cancelled) return;
      mcpRef.current = mcp;
      if (!mcp) { setState({ status: "off", events: [] }); return; }
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const input = { startTime: `${date}T00:00:00${offsetFor(date)}`, endTime: `${addDays(date, days)}T00:00:00${offsetFor(addDays(date, days))}`, orderBy: "startTime", pageSize: days > 1 ? 250 : 50, timeZone: tz };
      unsub = mcp.watchTool(CAL_SERVER, TOOL, input, (ev) => {
        if (cancelled) return;
        if (ev.type === "data") {
          const { events, account } = parseEvents(ev.result.payload);
          setState({ status: "ready", events, account, storedAt: ev.result.cache?.storedAt });
        } else {
          const code = ev.error?.code ?? "upstream_error";
          if (OFF.has(code)) setState({ status: "off", events: [] });
          // Access problems retract data; transient failures keep what we had.
          else setState((s) => ({ ...s, status: "error", errorCode: code, events: AUTHZ.has(code) ? [] : s.events }));
        }
      }, { cache: { staleTime: 60_000 }, refetchInterval: 5 * 60_000 });
    });
    return () => { cancelled = true; unsub?.(); };
  }, [date, days, nonce]);

  return { ...state, refresh: () => { inflight.clear(); void mcpRef.current?.invalidate?.(CAL_SERVER, TOOL).catch(() => undefined); setNonce((n) => n + 1); } };
}

export function calendarErrorText(code?: string): string {
  if (IS_WEB) {
    switch (code) {
      case "server_not_connected": return "Google Calendar isn't connected on this device yet.";
      case "needs_reauth": return "Google Calendar access expired or was revoked. Connect it again.";
      case "not_configured": return "Calendar isn't configured on the server yet (missing Vercel environment variables).";
      default: return "Couldn't reach Google Calendar right now. It will try again shortly.";
    }
  }
  switch (code) {
    case "needs_reauth": return "Google Calendar needs to be reconnected. Reconnect it in claude.ai Settings → Connectors.";
    case "server_not_connected": case "server_not_found": return "Google Calendar isn't connected. Add it in claude.ai Settings → Connectors.";
    case "selection_required": return "You have more than one Google Calendar connector. Choose which one this page should use when prompted.";
    case "not_in_manifest": return "Google Calendar is turned off for this page. Allow it from the page's permissions to see your meetings.";
    case "blocked_by_policy": case "approval_required": return "Your organization's settings block calendar access from this page.";
    case "tool_error": return "Google Calendar returned an error for this day.";
    default: return "Couldn't reach Google Calendar right now. It will try again shortly.";
  }
}

/* ---------------------------------------------------- mapping to entries */

const GENERIC_DOMAINS = /(^|\.)(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|zoho|rediffmail|aol)\.[a-z.]+$/i;
const FIRM = /venture\s*catalysts|vcats|venturecatalysts/i;

/** Best guess of which company a meeting is with. */
/** CHANGED: "Reach out to…", "Prep deck", "Review model" are tasks, not company meetings. */
const TASKY = /^(reach out|email|mail|send|prepare|prep|review|read|draft|write|ping|remind|block|focus|work on|update|research|follow up with|followup with|check|finish|plan|submit|book|ask|text|whatsapp|dm)\b/i;
const taskLike = (ev: CalEvent) => TASKY.test(ev.title.trim()) && ev.attendees.filter((a) => !a.self).length === 0;

export function guessCompany(ev: CalEvent, companies: Company[]): string {
  const title = ev.title;
  // 1. A company you already track, named in the title.
  const known = companies
    .filter((c) => c.name.length >= 3 && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(title))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (known) return known.name;
  // Title prefix: "Acme: intro", "Acme <> VC", "Acme x Venture Catalysts", "Acme - DD call".
  const parts = title.split(/\s*(?::|<>|\/\/|\||\s[x×]\s|\s-\s|\s–\s)\s*/i).map((s) => s.trim()).filter(Boolean);
  const pick = (parts.find((p) => !FIRM.test(p) && !/^(call|meeting|intro|sync|catch ?up|ic|pre-?ic)$/i.test(p)) ?? "")
    .replace(/\b(intro|introduction|call|meeting|sync|catch ?up)\b.*$/i, "").trim();
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  // 2. External attendee's company domain (prefer the title's spelling when they agree).
  const self = ev.attendees.find((a) => a.self)?.email.split("@")[1]?.toLowerCase();
  const ext = ev.attendees.map((a) => a.email.split("@")[1]?.toLowerCase()).find((d) => d && d !== self && !GENERIC_DOMAINS.test(d) && !FIRM.test(d));
  if (ext) {
    const label = ext.split(".").filter((x) => !["co", "com", "in", "io", "ai", "org", "net", "app", "xyz", "tech", "vc"].includes(x))[0] ?? ext.split(".")[0];
    const hit = companies.find((c) => squash(c.name) === label.toLowerCase());
    if (hit) return hit.name;
    if (pick && (squash(pick) === label.toLowerCase() || squash(pick).startsWith(label.toLowerCase()))) return pick;
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  // 3. Title prefix (not for solo task-style events, whose title is the task itself).
  return taskLike(ev) || pick === title.trim() && TASKY.test(pick) ? "" : pick;
}

export function guessKind(ev: CalEvent): { kind: EntryKind; meetingType?: "intro" | "followup" | "discussion" | "diligence"; icType?: "pre_ic" | "ic" | "followup_ic" } {
  const t = ev.title.toLowerCase();
  if (/\bpre[- ]?ic\b/.test(t)) return { kind: "ics", icType: "pre_ic" };
  if (/\b(ic|investment committee)\b/.test(t)) return { kind: "ics", icType: /follow/.test(t) ? "followup_ic" : "ic" };
  if (/\b(dd|diligence)\b/.test(t)) return { kind: "calls", meetingType: "diligence" };
  if (/follow[- ]?up/.test(t)) return { kind: "calls", meetingType: "followup" };
  if (/\bintro|introduct/.test(t)) return { kind: "calls", meetingType: "intro" };
  if (taskLike(ev)) return { kind: "other" };
  return { kind: "calls" };
}

const HIDDEN_KEY = "vcworklog.calHidden";
export function hiddenEvents(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]")); } catch { return new Set(); }
}
export function setEventHidden(id: string, hidden: boolean) {
  const s = hiddenEvents();
  hidden ? s.add(id) : s.delete(id);
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...s].slice(-500))); } catch { /* ignore */ }
}

/* ---------------------------------------------------- web connect/disconnect */
export const canConnectCalendar = (code?: string) => IS_WEB && (code === "server_not_connected" || code === "needs_reauth");
export function connectCalendar(hint?: string) {
  window.location.href = `/api/google/connect${hint ? `?hint=${encodeURIComponent(hint)}` : ""}`;
}
export async function disconnectCalendar(): Promise<boolean> {
  try { const r = await fetch("/api/google/disconnect", { method: "POST", credentials: "same-origin" }); return r.ok; } catch { return false; }
}
