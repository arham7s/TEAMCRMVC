import type { Evaluation } from "../domain/evaluation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { LibTemplate, Reminder, AwayEntry, FileFolder, AppData, Company, DailyLog, EntryKind, Followup, ISODate, Prospect, Settings, StoredFile, TeamNote } from "../domain/types";
import { DEFAULT_SETTINGS } from "../domain/types";
import { connectStore } from "../data/connect";
import { Repository, type RemovedEntries } from "../data/repository";
import { todayISO } from "../lib/dates";
import { emptyLog } from "../logic/selectors";
import type { Claim, Comment, FounderContact, ICMember, Idea, Member } from "../team/types";
import type { SourcingRow, SourcingSheet } from "../team/sourcing";
import { currentMemberId, currentRole, onMemberChange } from "../team/session";
import { privateView, LOG_KINDS as LOG_KINDS_ALL } from "../team/privacy";

/* ------------------------------------------------------------------ data */

type Status = "loading" | "ready" | "error";

export interface DataApi {
  status: Status;
  error?: string;
  mode: "cloud" | "local" | "firebase" | null;
  data: AppData;
  saveDailyLog(input: { log: DailyLog; companies: Company[]; followups: Followup[]; removedFollowupIds: string[]; removedEntries?: RemovedEntries }): Promise<void>;
  deleteDailyLog(date: ISODate): Promise<void>;
  upsertFollowup(f: Followup): Promise<void>;
  deleteFollowup(id: string): Promise<void>;
  updateCompany(c: Company): Promise<void>;
  /** CHANGED: fold a duplicate into `keep` — every log entry, follow-up, note, file, evaluation and reminder moves over, then the duplicate is removed. */
  mergeCompanies(keep: Company, dropId: string): Promise<void>;
  upsertProspects(list: Prospect[]): Promise<void>;
  deleteProspects(ids: string[]): Promise<void>;
  /** CHANGED: call evaluations. */
  upsertEval(e: Evaluation): Promise<void>;
  deleteEval(id: string): Promise<void>;
  upsertNote(n: TeamNote): Promise<void>;
  /** Save content + description. Resolves with the stored record. */
  putFile(meta: StoredFile, bytes: Uint8Array, onProgress?: (done: number, total: number) => void): Promise<StoredFile>;
  readFile(meta: StoredFile): Promise<Uint8Array>;
  updateFile(meta: StoredFile): Promise<void>;
  deleteFile(meta: StoredFile): Promise<void>;
  deleteNote(id: string): Promise<void>;
  /** CHANGED: templates library */
  upsertTemplate(t: LibTemplate | LibTemplate[]): Promise<void>;
  deleteTemplate(id: string): Promise<void>;
  /** CHANGED: reminders / checklist */
  upsertReminder(r: Reminder): Promise<void>;
  deleteReminder(id: string): Promise<void>;
  /** CHANGED: leave / holiday / work trip ranges. */
  upsertAway(a: AwayEntry): Promise<void>;
  /** CHANGED: Files folders. Deleting one moves its files to Unfiled. */
  upsertFolder(f: FileFolder): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  deleteAway(id: string): Promise<void>;
  /** Write straight into a stored day log (used by quick actions outside the Daily Log page). */
  appendToLog(date: ISODate, fn: (l: DailyLog) => DailyLog, companies: Company[]): Promise<void>;
  saveSettings(s: Settings): Promise<void>;
  /** CHANGED (Deal Desk): team roster, Ideas tracker and company comments. */
  upsertMembers(list: Member[]): Promise<void>;
  upsertIdeas(list: Idea[]): Promise<void>;
  deleteIdeas(ids: string[]): Promise<void>;
  upsertComment(c: Comment): Promise<void>;
  upsertFounderContact(c: FounderContact): Promise<void>;
  upsertClaim(c: Claim): Promise<void>;
  upsertICMembers(list: ICMember[]): Promise<void>;
  deleteICMembers(ids: string[]): Promise<void>;
  upsertSourcingSheets(list: SourcingSheet[]): Promise<void>;
  deleteSourcingSheet(id: string): Promise<void>;
  upsertSourcingRows(list: SourcingRow[]): Promise<void>;
  deleteSourcingRows(ids: string[]): Promise<void>;
  deleteComment(id: string): Promise<void>;
  importBackup(d: AppData): Promise<void>;
  /** CHANGED (Deal Desk): everyone's data, for team counts and merges. `data` is what the signed-in person may see. */
  teamData: AppData;
  /** CHANGED (Deal Desk): add a VC WorkLog backup on top of what's here; nothing is deleted. */
  mergeBackup(d: AppData): Promise<void>;
  eraseAll(): Promise<void>;
}

const EMPTY: AppData = { logs: {}, companies: {}, followups: {}, prospects: {}, notes: {}, reminders: {}, files: {}, away: {}, folders: {}, evals: {}, members: {}, ideas: {}, comments: {}, sourcingSheets: {}, sourcing: {}, settings: DEFAULT_SETTINGS };
const DataCtx = createContext<DataApi | null>(null);

export function DataProvider({ children, uid }: { children: ReactNode; uid?: string }) {
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>();
  const [data, setData] = useState<AppData>(EMPTY);
  const [repo, setRepo] = useState<Repository | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    connectStore(uid).then((store) => {
      if (cancelled) return;
      const r = new Repository(store);
      setRepo(r);
      unsub = r.watch(
        (d) => { setData(d); setStatus("ready"); },
        (e) => { setError((e as { message?: string })?.message ?? "Could not load your data."); setStatus((s) => (s === "loading" ? "error" : s)); },
      );
    }).catch((e) => { setError(String(e)); setStatus("error"); });
    return () => { cancelled = true; unsub?.(); };
  }, []);

  // Never write before the real data has loaded: a save built on an empty screen would overwrite it.
  const ready = () => { if (!repo || statusRef.current !== "ready") throw new Error("Your data is still loading. Try again in a moment."); return repo; };
  // CHANGED (Deal Desk): Viewers can look at everything but not change it.
  const need = () => { const r = ready(); if (currentRole() === "viewer") throw new Error("Viewers can look at everything but can't make changes. Ask an admin to change your role."); return r; };
  const patch = (fn: (d: AppData) => AppData) => setData((d) => fn(d));

  // CHANGED (Deal Desk): each person sees the shared areas plus only their own private work.
  const meId = useSyncExternalStore(onMemberChange, currentMemberId, currentMemberId);
  const meRole = useSyncExternalStore(onMemberChange, currentRole, currentRole);
  const view = useMemo(() => (meId ? privateView(data, meId, meRole === "admin") : data), [data, meId, meRole]);
  const api: DataApi = {
    status, error, data: view, teamData: data, mode: repo?.mode ?? null,
    async saveDailyLog({ log, companies, followups, removedFollowupIds, removedEntries }) {
      const r = need();
      patch((d) => {
        const fu = { ...d.followups };
        removedFollowupIds.forEach((id) => delete fu[id]);
        followups.forEach((f) => (fu[f.id] = f));
        const co = { ...d.companies };
        companies.forEach((c) => (co[c.id] = c));
        return { ...d, logs: { ...d.logs, [log.date]: log }, companies: co, followups: fu };
      });
      if (companies.length) await r.upsertCompanies(companies);
      await r.saveLog(log, removedEntries);
      if (followups.length) await r.upsertFollowups(followups);
      if (removedFollowupIds.length) await r.deleteFollowups(removedFollowupIds);
    },
    async deleteDailyLog(date) {
      const r = need();
      const fus = Object.values(dataRef.current.followups).filter((f) => f.sourceDate === date).map((f) => f.id);
      // CHANGED (Deal Desk): a day is shared by the team — remove only your entries and day notes.
      const full = dataRef.current.logs[date];
      const me = currentMemberId();
      const others = !!full && !!me && (LOG_KINDS_ALL.some((k) => (full[k] as { createdBy?: string }[]).some((e) => e.createdBy && e.createdBy !== me)) || Object.keys(full.byMember ?? {}).some((id) => id !== me));
      if (others && full && me) {
        const removed = Object.fromEntries(LOG_KINDS_ALL.map((k) => [k, (full[k] as { id: string; createdBy?: string }[]).filter((e) => !e.createdBy || e.createdBy === me).map((e) => e.id)]));
        const kept = { ...full, ...Object.fromEntries(LOG_KINDS_ALL.map((k) => [k, (full[k] as { createdBy?: string }[]).filter((e) => e.createdBy && e.createdBy !== me)])), keyWork: undefined, priorities: [], quickCounts: {} } as DailyLog;
        await r.saveLog(kept, removed);
        return;
      }
      patch((d) => { const logs = { ...d.logs }; delete logs[date]; return { ...d, logs }; });
      await r.deleteLog(date);
      void fus; // follow-ups intentionally kept: they outlive the day they came from
    },
    async upsertFollowup(f) {
      patch((d) => ({ ...d, followups: { ...d.followups, [f.id]: f } }));
      await need().upsertFollowups([f]);
    },
    async deleteFollowup(id) {
      patch((d) => { const fu = { ...d.followups }; delete fu[id]; return { ...d, followups: fu }; });
      await need().deleteFollowups([id]);
    },
    async updateCompany(c) {
      patch((d) => ({ ...d, companies: { ...d.companies, [c.id]: c } }));
      await need().upsertCompanies([c]);
    },
    async mergeCompanies(keep, dropId) {
      const r = need();
      const d0 = dataRef.current;
      const now = new Date().toISOString();
      const mv = <T extends { companyId?: string }>(x: T): T => (x.companyId === dropId ? { ...x, companyId: keep.id } : x);
      const KINDS = ["calls", "ics", "outreach", "preIc", "postIc", "other"] as const;
      const logs = Object.values(d0.logs).filter((l) => KINDS.some((k) => (l[k] as { companyId?: string }[]).some((e) => e.companyId === dropId)))
        .map((l) => { const n = { ...l, updatedAt: now } as DailyLog; for (const k of KINDS) (n as unknown as Record<string, unknown>)[k] = (l[k] as { companyId?: string }[]).map(mv); return n; });
      const fus = Object.values(d0.followups).filter((f) => f.companyId === dropId).map((f) => ({ ...mv(f), updatedAt: now }));
      const pros = Object.values(d0.prospects).filter((x) => x.companyId === dropId).map((x) => ({ ...mv(x), updatedAt: now }));
      const notes = Object.values(d0.notes ?? {}).filter((n) => n.companyIds?.includes(dropId)).map((n) => ({ ...n, companyIds: [...new Set(n.companyIds!.map((c) => (c === dropId ? keep.id : c)))], updatedAt: now }));
      const files = Object.values(d0.files ?? {}).filter((f) => f.companyId === dropId).map((f) => ({ ...mv(f), updatedAt: now }));
      const evals = Object.values(d0.evals ?? {}).filter((e) => e.companyId === dropId).map((e) => ({ ...e, companyId: keep.id, companyName: keep.name, updatedAt: now }));
      const rems = Object.values(d0.reminders ?? {}).filter((x) => x.companyId === dropId).map((x) => ({ ...mv(x), updatedAt: now }));
      const k = { ...keep, updatedAt: now };
      patch((d) => {
        const by = <T extends { id: string }>(m: Record<string, T> | undefined, list: T[]) => ({ ...(m ?? {}), ...Object.fromEntries(list.map((x) => [x.id, x])) });
        const companies = { ...d.companies, [k.id]: k }; delete companies[dropId];
        const lg = { ...d.logs }; logs.forEach((l) => (lg[l.date] = l));
        return { ...d, companies, logs: lg, followups: by(d.followups, fus), prospects: by(d.prospects, pros), notes: by(d.notes, notes), files: by(d.files, files), evals: by(d.evals, evals), reminders: by(d.reminders, rems) };
      });
      await r.upsertCompanies([k]);
      for (const l of logs) await r.saveLog(l);
      if (fus.length) await r.upsertFollowups(fus);
      if (pros.length) await r.upsertProspects(pros);
      if (notes.length) await r.upsertNotes(notes);
      if (files.length) await r.upsertFileMeta(files);
      if (evals.length) await r.upsertEvals(evals);
      if (rems.length) await r.upsertReminders(rems);
      await r.deleteCompanies([dropId]);
    },
    async upsertProspects(list) {
      patch((d) => { const p = { ...d.prospects }; list.forEach((x) => (p[x.id] = x)); return { ...d, prospects: p }; });
      await need().upsertProspects(list);
    },
    async upsertEval(e) {
      patch((d) => ({ ...d, evals: { ...(d.evals ?? {}), [e.id]: e } }));
      await need().upsertEvals([e]);
    },
    async deleteEval(id) {
      patch((d) => { const v = { ...(d.evals ?? {}) }; delete v[id]; return { ...d, evals: v }; });
      await need().deleteEvals([id]);
    },
    async deleteProspects(ids) {
      patch((d) => { const p = { ...d.prospects }; ids.forEach((id) => delete p[id]); return { ...d, prospects: p }; });
      await need().deleteProspects(ids);
    },
    async putFile(meta, bytes, onProgress) {
      const full = await need().putFile(meta, bytes, onProgress);
      patch((d) => ({ ...d, files: { ...(d.files ?? {}), [full.id]: full } }));
      return full;
    },
    readFile(meta) { return ready().readFile(meta); },
    async updateFile(meta) {
      patch((d) => ({ ...d, files: { ...(d.files ?? {}), [meta.id]: meta } }));
      await need().upsertFileMeta([meta]);
    },
    async deleteFile(meta) {
      patch((d) => { const fs = { ...(d.files ?? {}) }; delete fs[meta.id]; return { ...d, files: fs }; });
      await need().deleteFile(meta);
    },
    async upsertNote(n) {
      patch((d) => ({ ...d, notes: { ...(d.notes ?? {}), [n.id]: n } }));
      await need().upsertNotes([n]);
    },
    async upsertTemplate(t) {
      const list = Array.isArray(t) ? t : [t];
      patch((d) => ({ ...d, libTemplates: { ...(d.libTemplates ?? {}), ...Object.fromEntries(list.map((x) => [x.id, x])) } }));
      await need().upsertTemplates(list);
    },
    async deleteTemplate(id) {
      patch((d) => { const ts = { ...(d.libTemplates ?? {}) }; delete ts[id]; return { ...d, libTemplates: ts }; });
      await need().deleteTemplates([id]);
    },
    async upsertReminder(r) {
      patch((d) => ({ ...d, reminders: { ...(d.reminders ?? {}), [r.id]: r } }));
      await need().upsertReminders([r]);
    },
    async deleteReminder(id) {
      patch((d) => { const rs = { ...(d.reminders ?? {}) }; delete rs[id]; return { ...d, reminders: rs }; });
      await need().deleteReminders([id]);
    },
    async deleteNote(id) {
      patch((d) => { const ns = { ...(d.notes ?? {}) }; delete ns[id]; return { ...d, notes: ns }; });
      await need().deleteNotes([id]);
    },
    async upsertAway(a) {
      patch((d) => ({ ...d, away: { ...(d.away ?? {}), [a.id]: a } }));
      await need().upsertAway([a]);
    },
    async upsertFolder(f) {
      patch((d) => ({ ...d, folders: { ...(d.folders ?? {}), [f.id]: f } }));
      await need().upsertFolders([f]);
    },
    async deleteFolder(id) {
      const now = new Date().toISOString();
      const moved = Object.values(dataRef.current.files ?? {}).filter((f) => f.folderId === id).map((f) => ({ ...f, folderId: null as unknown as undefined, updatedAt: now }));
      patch((d) => { const v = { ...(d.folders ?? {}) }; delete v[id]; const files = { ...(d.files ?? {}) }; for (const f of moved) files[f.id] = { ...f, folderId: undefined }; return { ...d, folders: v, files }; });
      if (moved.length) await need().upsertFileMeta(moved);
      await need().deleteFolders([id]);
    },
    async deleteAway(id) {
      patch((d) => { const v = { ...(d.away ?? {}) }; delete v[id]; return { ...d, away: v }; });
      await need().deleteAway([id]);
    },
    async appendToLog(date, fn, companies) {
      const r = need();
      const cur = dataRef.current.logs[date] ?? emptyLog(date);
      const log = { ...fn(cur), updatedAt: new Date().toISOString() };
      patch((d) => {
        const co = { ...d.companies };
        companies.forEach((c) => (co[c.id] = c));
        return { ...d, companies: co, logs: { ...d.logs, [date]: log } };
      });
      if (companies.length) await r.upsertCompanies(companies);
      await r.saveLog(log);
      // Keep an unsaved Daily Log draft for that day in step, so saving it later doesn't drop this entry.
      try {
        const k = `dealdesk.draft.${date}`;
        const raw = localStorage.getItem(k);
        if (raw) {
          const dr = JSON.parse(raw);
          dr.log = fn(dr.log);
          companies.forEach((c) => { dr.companies = { ...(dr.companies ?? {}), [c.id]: c }; });
          localStorage.setItem(k, JSON.stringify(dr));
        }
      } catch { /* ignore */ }
    },
    async saveSettings(s) {
      patch((d) => ({ ...d, settings: s }));
      try { localStorage.setItem("dealdesk.theme", s.theme); } catch { /* ignore */ }
      await need().saveSettings(s);
    },
    async upsertMembers(list) {
      // Anyone may update their own record (password, last seen); the roster itself is admin-only.
      const own = list.every((m) => m.id === currentMemberId());
      const r = own ? ready() : need();
      if (!own && currentRole() !== "admin" && Object.keys(dataRef.current.members ?? {}).length) throw new Error("Only an admin can change the team.");
      patch((d) => ({ ...d, members: { ...(d.members ?? {}), ...Object.fromEntries(list.map((m) => [m.id, m])) } }));
      await r.upsertMembers(list);
    },
    async upsertIdeas(list) {
      patch((d) => ({ ...d, ideas: { ...(d.ideas ?? {}), ...Object.fromEntries(list.map((x) => [x.id, x])) } }));
      await need().upsertIdeas(list);
    },
    async deleteIdeas(ids) {
      patch((d) => { const v = { ...(d.ideas ?? {}) }; ids.forEach((id) => delete v[id]); return { ...d, ideas: v }; });
      await need().deleteIdeas(ids);
    },
    async upsertClaim(c) {
      patch((d) => ({ ...d, claims: { ...(d.claims ?? {}), [c.key]: c } }));
      await need().upsertClaim(c);
    },
    async upsertFounderContact(c) {
      patch((d) => ({ ...d, founderContacts: { ...(d.founderContacts ?? {}), [c.key]: c } }));
      await need().upsertFounderContacts([c]);
    },
    async upsertICMembers(list) {
      patch((d) => ({ ...d, icMembers: { ...(d.icMembers ?? {}), ...Object.fromEntries(list.map((x) => [x.id, x])) } }));
      await need().upsertICMembers(list);
    },
    async deleteICMembers(ids) {
      patch((d) => { const v = { ...(d.icMembers ?? {}) }; ids.forEach((id) => delete v[id]); return { ...d, icMembers: v }; });
      await need().deleteICMembers(ids);
    },
    async upsertSourcingSheets(list) {
      patch((d) => ({ ...d, sourcingSheets: { ...(d.sourcingSheets ?? {}), ...Object.fromEntries(list.map((x) => [x.id, x])) } }));
      await need().upsertSourcingSheets(list);
    },
    async deleteSourcingSheet(id) {
      const rows = Object.values(dataRef.current.sourcing ?? {}).filter((r) => r.sheetId === id).map((r) => r.id);
      patch((d) => { const s = { ...(d.sourcingSheets ?? {}) }; delete s[id]; const v = { ...(d.sourcing ?? {}) }; rows.forEach((r) => delete v[r]); return { ...d, sourcingSheets: s, sourcing: v }; });
      const r = need();
      await r.deleteSourcingRows(rows);
      await r.deleteSourcingSheet(id);
    },
    async upsertSourcingRows(list) {
      patch((d) => ({ ...d, sourcing: { ...(d.sourcing ?? {}), ...Object.fromEntries(list.map((x) => [x.id, x])) } }));
      await need().upsertSourcingRows(list);
    },
    async deleteSourcingRows(ids) {
      patch((d) => { const v = { ...(d.sourcing ?? {}) }; ids.forEach((id) => delete v[id]); return { ...d, sourcing: v }; });
      await need().deleteSourcingRows(ids);
    },
    async upsertComment(c) {
      patch((d) => ({ ...d, comments: { ...(d.comments ?? {}), [c.id]: c } }));
      await need().upsertComments([c]);
    },
    async deleteComment(id) {
      patch((d) => { const v = { ...(d.comments ?? {}) }; delete v[id]; return { ...d, comments: v }; });
      await need().deleteComments([id]);
    },
    async importBackup(d) { await need().importAll(d, dataRef.current); },
    async mergeBackup(d) {
      // Team data (sourcing, ideas, roster, comments) isn't part of a WorkLog backup — leave it untouched.
      const rest: AppData = { ...d, sourcing: undefined, sourcingSheets: undefined, ideas: undefined, members: undefined, comments: undefined };
      await need().importAll(rest, rest);
    },
    async eraseAll() { await need().eraseAll(dataRef.current); },
  };
  return <DataCtx.Provider value={api}>{children}</DataCtx.Provider>;
}

export function useData(): DataApi {
  const v = useContext(DataCtx);
  if (!v) throw new Error("useData outside DataProvider");
  return v;
}

/* -------------------------------------------------------------------- UI */

export type Page =
  | "dashboard" | "focus" | "reminders" | "notes" | "templates" | "files" | "log" | "calendar" | "pipeline" | "companies" | "company" | "founders" | "prospects" | "activity" | "followups" | "evals" | "eval"
  | "analytics" | "map" | "weekly" | "monthly" | "export" | "settings" | "ideas" | "ic" | "team" | "sourcing" | "icmembers" | "weekly-team" | "teamfeed" | "funnel";

export interface Route { page: Page; date?: ISODate; open?: EntryKind | "followup"; companyId?: string; /** Company name to prefill in the opened form. */ prefill?: string; nonce?: number; /** CHANGED: search text to open a page with (Notes, Files). */ q?: string; /** Company page tab to open. */ tab?: "overview" | "timeline" | "notes" | "files" | "followups" | "comments" | "ic"; /** CHANGED: evaluation to open. */ evalId?: string }

interface ConfirmOpts { title: string; body?: string; confirmLabel?: string; danger?: boolean }
interface UIApi {
  route: Route;
  navigate(r: Route): void;
  back(): void;
  /** CHANGED: optional action button (e.g. Undo) — the toast then stays a little longer. */
  toast(msg: string, opts?: { action?: { label: string; run: () => void }; ms?: number }): void;
  confirm(o: ConfirmOpts): Promise<boolean>;
  paletteOpen: boolean;
  setPaletteOpen(v: boolean): void;
  newActivityOpen: boolean;
  setNewActivityOpen(v: boolean): void;
  /** Daily Log registers a guard so we can warn before leaving with unsaved changes. */
  setLeaveGuard(fn: (() => boolean) | null): void;
}
const UICtx = createContext<UIApi | null>(null);

const PAGES: Page[] = ["weekly-team", "teamfeed", "funnel", "icmembers", "sourcing", "ideas", "ic", "team", "dashboard", "focus", "reminders", "notes", "templates", "files", "log", "calendar", "pipeline", "companies", "founders", "prospects", "evals", "activity", "followups", "analytics", "map", "weekly", "monthly", "export", "settings"];

export function UIProvider({ children, defaultPage }: { children: ReactNode; defaultPage: Page }) {
  const initial = (): Route => {
    const h = (typeof location !== "undefined" ? location.hash.slice(1) : "") as Page;
    // CHANGED: "#eval/<id>" reopens that evaluation after a reload.
    const ev = (h as string).match(/^eval\/([\w-]+)$/);
    if (ev) return { page: "eval", evalId: ev[1], date: todayISO() };
    return { page: PAGES.includes(h) ? h : defaultPage, date: todayISO() };
  };
  const [route, setRoute] = useState<Route>(initial);
  const stack = useRef<Route[]>([]);
  const [toasts, setToasts] = useState<{ id: number; msg: string; action?: { label: string; run: () => void } }[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newActivityOpen, setNewActivityOpen] = useState(false);
  const guard = useRef<(() => boolean) | null>(null);
  const pendingNav = useRef<Route | null>(null);

  const toast = useCallback((msg: string, opts?: { action?: { label: string; run: () => void }; ms?: number }) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, msg, action: opts?.action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts?.ms ?? (opts?.action ? 6000 : 2600));
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirmState({ ...o, resolve })), []);

  const go = useCallback((r: Route, push = true) => {
    setRoute((cur) => { if (push) stack.current.push(cur); return { ...r, nonce: Date.now() }; });
    try { if (r.page !== "company") window.history.replaceState?.(null, "", "#" + (r.page === "eval" && r.evalId ? `eval/${r.evalId}` : r.page)); } catch { /* ignore */ }
    window.scrollTo?.({ top: 0 });
  }, []);

  const navigate = useCallback((r: Route) => {
    if (guard.current && guard.current()) {
      pendingNav.current = r;
      confirm({ title: "Leave without saving?", body: "You have unsaved changes in today's log. They are kept as a draft on this device and will be restored when you come back.", confirmLabel: "Leave" })
        .then((ok) => { if (ok && pendingNav.current) go(pendingNav.current); pendingNav.current = null; });
      return;
    }
    go(r);
  }, [confirm, go]);

  const back = useCallback(() => {
    const prev = stack.current.pop();
    go(prev ?? { page: "dashboard" }, false);
  }, [go]);

  const api = useMemo<UIApi>(() => ({
    route, navigate, back, toast, confirm, paletteOpen, setPaletteOpen, newActivityOpen, setNewActivityOpen,
    setLeaveGuard: (fn) => { guard.current = fn; },
  }), [route, navigate, back, toast, confirm, paletteOpen, newActivityOpen]);

  return (
    <UICtx.Provider value={api}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((t) => (
          <div className={`toast ${t.action ? "has-action" : ""}`} key={t.id}><span className="ok">✓</span>{t.msg}
            {t.action && <button className="toast-action" onClick={() => { t.action!.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
      {confirmState && (
        <ConfirmDialog {...confirmState} onDone={(v) => { confirmState.resolve(v); setConfirmState(null); }} />
      )}
    </UICtx.Provider>
  );
}

function ConfirmDialog({ title, body, confirmLabel = "Confirm", danger, onDone }: ConfirmOpts & { onDone: (v: boolean) => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus(); }, []);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => { if (e.key === "Escape") onDone(false); };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [onDone]);
  return (
    <div className="overlay" style={{ zIndex: 90 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onDone(false); }}>
      <div className="dialog" role="alertdialog" aria-modal="true" style={{ maxWidth: 420 }}>
        <div className="dialog-head"><h2>{title}</h2></div>
        {body && <div className="dialog-body muted">{body}</div>}
        <div className="dialog-foot">
          <button className="btn" onClick={() => onDone(false)}>Cancel</button>
          <button ref={btn} className={`btn ${danger ? "danger solid" : "primary"}`} onClick={() => onDone(true)}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function useUI(): UIApi {
  const v = useContext(UICtx);
  if (!v) throw new Error("useUI outside UIProvider");
  return v;
}
