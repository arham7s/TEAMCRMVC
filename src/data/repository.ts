import type { Evaluation } from "../domain/evaluation";
import type { AnyEntry, AppData, Company, DailyLog, EntryKind, Followup, ISODate, Prospect, Settings, StoredFile, TeamNote, Reminder, LibTemplate, AwayEntry, FileFolder } from "../domain/types";
import { DEFAULT_SETTINGS } from "../domain/types";
import type { CollectionSnapshot, DocStore, Unsubscribe } from "./docStore";
import type { Claim, Comment, FounderContact, ICMember, Idea, Member } from "../team/types";
import type { SourcingRow, SourcingSheet } from "../team/sourcing";
import { currentMemberId, stamp } from "../team/session";
/** CHANGED (Deal Desk): every saved record carries who created / last changed it. */
const st = <T extends object>(list: T[]) => list.map(stamp);

/**
 * Repository — translates between domain entities and storage documents.
 *
 * Document layout (kept small enough for per-artifact document caps):
 *   logs/<YYYY-MM-DD>        one DailyLog aggregate per day
 *   companies/b<x>           { items: { [companyId]: Company | null } }  16–36 buckets
 *   followups/b<x>           { items: { [followupId]: Followup | null } }
 *   prospects/b<x>           { items: { [prospectId]: Prospect | null } }  Outreach Sheet
 *   meta/settings            Settings
 * A `null` item is a tombstone (deep-merge cannot remove keys).
 */
const COLS = ["logs", "companies", "followups", "prospects", "files", "evals", "ideas", "comments", "sourcing", "meta"] as const;

/** Raw bytes per stored chunk. Base64 makes it ~800 KB, safely under Firestore's 1 MiB document limit. */
export const CHUNK_BYTES = 600 * 1024;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
type Col = (typeof COLS)[number];

export const bucketOf = (id: string) => "b" + (id.charAt(1) || "0").toLowerCase().replace(/[^0-9a-z]/, "0");

function flattenBuckets<T>(snap: CollectionSnapshot): Record<string, T> {
  const out: Record<string, T> = {};
  for (const body of Object.values(snap)) {
    const items = (body.items ?? {}) as Record<string, T | null>;
    for (const [id, v] of Object.entries(items)) if (v) out[id] = v;
  }
  return out;
}

const LOG_KINDS: EntryKind[] = ["calls", "ics", "outreach", "preIc", "postIc", "other"];
/** Entry ids removed from a day, per kind (written as tombstones). */
export type RemovedEntries = Partial<Record<EntryKind, string[]>>;

/**
 * A day's entries are stored as a map keyed by entry id ({ calls: { e1: {...}, e2: null } }),
 * not an array. Saves merge into the map, so two devices adding to the same day keep both
 * sets of entries; a removed entry is a null tombstone. Older array-form days are read as-is
 * and converted on their next save.
 */
function entriesOf<T extends AnyEntry>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[];
  if (!v || typeof v !== "object") return [];
  type Stored = T & { _o?: number };
  return (Object.values(v as Record<string, Stored | null>).filter(Boolean) as Stored[])
    .sort((a, b) => (a._o ?? 0) - (b._o ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)))
    .map(({ _o, ...e }) => { void _o; return e as unknown as T; });
}

function normaliseLog(date: string, b: Record<string, unknown>): DailyLog {
  const l = b as Partial<DailyLog>;
  return {
    date,
    calls: entriesOf(l.calls), ics: entriesOf(l.ics), outreach: entriesOf(l.outreach),
    preIc: entriesOf(l.preIc), postIc: entriesOf(l.postIc), other: entriesOf(l.other),
    quickCounts: l.quickCounts ?? {}, keyWork: l.keyWork ?? undefined, priorities: l.priorities ?? [],
    byMember: (b.byMember as DailyLog["byMember"]) ?? undefined,
    createdAt: l.createdAt ?? new Date().toISOString(), updatedAt: l.updatedAt ?? new Date().toISOString(),
  };
}

export class Repository {
  /** Latest stored form of each day, so a save can fold in entries from an older array-form doc. */
  private rawLogs: CollectionSnapshot = {};
  constructor(private store: DocStore) {}
  get mode() { return this.store.mode; }

  /** Live-load everything. `onData` fires once all collections have reported, then on each change. */
  watch(onData: (d: AppData) => void, onError: (e: unknown) => void): Unsubscribe {
    const snaps: Partial<Record<Col, CollectionSnapshot>> = {};
    const emit = () => {
      if (COLS.some((c) => !snaps[c])) return;
      const logs: Record<ISODate, DailyLog> = {};
      this.rawLogs = snaps.logs!;
      for (const [date, body] of Object.entries(snaps.logs!)) logs[date] = normaliseLog(date, body);
      const settingsBody = snaps.meta!["settings"] as Partial<Settings> | undefined;
      onData({
        logs,
        companies: flattenBuckets<Company>(snaps.companies!),
        followups: flattenBuckets<Followup>(snaps.followups!),
        prospects: flattenBuckets<Prospect>(snaps.prospects!),
        evals: flattenBuckets<Evaluation>(snaps.evals!),
        files: flattenBuckets<StoredFile>(snaps.files!),
        notes: flattenBuckets<TeamNote>({ notes: (snaps.meta!["notes"] ?? {}) as Record<string, unknown> }),
        reminders: flattenBuckets<Reminder>({ reminders: (snaps.meta!["reminders"] ?? {}) as Record<string, unknown> }),
        libTemplates: snaps.meta!["templates"] ? flattenBuckets<LibTemplate>({ templates: snaps.meta!["templates"] as Record<string, unknown> }) : undefined,
        away: flattenBuckets<AwayEntry>({ away: (snaps.meta!["away"] ?? {}) as Record<string, unknown> }),
        folders: flattenBuckets<FileFolder>({ folders: (snaps.meta!["folders"] ?? {}) as Record<string, unknown> }),
        backupStatus: (snaps.meta!["backupStatus"] as AppData["backupStatus"]) ?? undefined,
        members: flattenBuckets<Member>({ team: (snaps.meta!["team"] ?? {}) as Record<string, unknown> }),
        ideas: flattenBuckets<Idea>(snaps.ideas!),
        comments: flattenBuckets<Comment>(snaps.comments!),
        sourcingSheets: flattenBuckets<SourcingSheet>({ s: (snaps.meta!["sourcingSheets"] ?? {}) as Record<string, unknown> }),
        sourcing: flattenBuckets<SourcingRow>(snaps.sourcing!),
        founderContacts: flattenBuckets<FounderContact>({ f: (snaps.meta!["founderContacts"] ?? {}) as Record<string, unknown> }),
        claims: flattenBuckets<Claim>({ c: (snaps.meta!["claims"] ?? {}) as Record<string, unknown> }),
        icMembers: flattenBuckets<ICMember>({ m: (snaps.meta!["icMembers"] ?? {}) as Record<string, unknown> }),
        settings: { ...DEFAULT_SETTINGS, ...(settingsBody ?? {}) },
      });
    };
    const unsubs = COLS.map((c) => this.store.subscribe(c, (d) => { snaps[c] = d; emit(); }, onError));
    return () => unsubs.forEach((u) => u());
  }

  /** Merge a day into storage: entries upserted by id, `removed` ids tombstoned, nothing else touched. */
  saveLog(log: DailyLog, removed: RemovedEntries = {}) {
    const raw = this.rawLogs[log.date] ?? {};
    const qc = Object.fromEntries((["calls", "ics", "outreach", "preIc", "postIc"] as const).map((k) => [k, log.quickCounts[k] ?? 0]));
    const me = currentMemberId();
    // CHANGED (Deal Desk): key work, priorities and quick counts are kept per person.
    const body: Record<string, unknown> = me
      ? { date: log.date, byMember: { [me]: { keyWork: log.keyWork ?? null, priorities: log.priorities, quickCounts: qc } }, createdAt: log.createdAt, updatedAt: log.updatedAt, layout: 2 }
      : { date: log.date, keyWork: log.keyWork ?? null, priorities: log.priorities, quickCounts: qc, createdAt: log.createdAt, updatedAt: log.updatedAt, layout: 2 };
    for (const k of LOG_KINDS) {
      const map: Record<string, unknown> = {};
      // CHANGED (Deal Desk): an entry keeps the member who logged it.
      (log[k] as AnyEntry[]).forEach((e, i) => { map[e.id] = { ...e, createdBy: (e as { createdBy?: string }).createdBy ?? currentMemberId() ?? undefined, _o: i }; });
      // Converting an old array-form day: keep its entries this save doesn't know about.
      if (Array.isArray(raw[k])) (raw[k] as AnyEntry[]).forEach((e, i) => { if (!(e.id in map) && !(removed[k] ?? []).includes(e.id)) map[e.id] = { ...e, _o: 1000 + i }; });
      for (const id of removed[k] ?? []) map[id] = null;
      body[k] = map;
    }
    return this.store.merge(`logs/${log.date}`, body);
  }
  /** Replace a day outright (restore from backup). */
  replaceLog(log: DailyLog) {
    const body: Record<string, unknown> = { ...log, keyWork: log.keyWork ?? null, layout: 2 };
    if (body.byMember === undefined) delete body.byMember;
    const me = currentMemberId();
    for (const k of LOG_KINDS) body[k] = Object.fromEntries((log[k] as AnyEntry[]).map((e, i) => [e.id, { ...e, createdBy: (e as { createdBy?: string }).createdBy ?? me ?? undefined, _o: i }]));
    return this.store.set(`logs/${log.date}`, body);
  }
  deleteLog(date: ISODate) { return this.store.delete(`logs/${date}`); }

  async upsertCompanies(list: Company[]) {
    await Promise.all(groupBy(st(list), (c) => bucketOf(c.id)).map(([b, items]) =>
      this.store.merge(`companies/${b}`, { items: Object.fromEntries(items.map((c) => [c.id, c])) })));
  }
  async deleteCompanies(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`companies/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  async upsertFollowups(list: Followup[]) {
    await Promise.all(groupBy(st(list), (f) => bucketOf(f.id)).map(([b, items]) =>
      this.store.merge(`followups/${b}`, { items: Object.fromEntries(items.map((f) => [f.id, f])) })));
  }
  async deleteFollowups(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`followups/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  async upsertProspects(list: Prospect[]) {
    await Promise.all(groupBy(st(list), (p) => bucketOf(p.id)).map(([b, items]) =>
      this.store.merge(`prospects/${b}`, { items: Object.fromEntries(items.map((p) => [p.id, p])) })));
  }
  async deleteProspects(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`prospects/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  /** CHANGED: evaluations live in evals/b<x> { items: { [id]: Evaluation | null } }. */
  async upsertEvals(list: Evaluation[]) {
    await Promise.all(groupBy(st(list), (p) => bucketOf(p.id)).map(([b, items]) =>
      this.store.merge(`evals/${b}`, { items: Object.fromEntries(items.map((p) => [p.id, p])) })));
  }
  async deleteEvals(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`evals/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  /* ------------------------------------------------------------ files */

  upsertFileMeta(list: StoredFile[]) {
    return Promise.all(groupBy(st(list), (f) => bucketOf(f.id)).map(([b, items]) =>
      this.store.merge(`files/${b}`, { items: Object.fromEntries(items.map((f) => [f.id, f])) })));
  }

  /**
   * Store content, then its description. The description is written last, so a
   * file only appears in the list once every chunk is saved; on failure the
   * chunks already written are removed.
   */
  async putFile(meta: StoredFile, bytes: Uint8Array, onProgress?: (done: number, total: number) => void): Promise<StoredFile> {
    const n = Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES));
    const written: string[] = [];
    try {
      for (let i = 0; i < n; i++) {
        const path = `blobs/${meta.id}/c/${i}`;
        await this.store.set(path, { i, n, data: toBase64(bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES)) });
        written.push(path);
        onProgress?.(i + 1, n);
      }
      const full = { ...meta, size: bytes.length, chunks: n };
      await this.upsertFileMeta([full]);
      return full;
    } catch (e) {
      await Promise.all(written.map((p) => this.store.delete(p).catch(() => undefined)));
      throw e;
    }
  }

  async readFile(meta: StoredFile): Promise<Uint8Array> {
    const snap = await this.store.readCollection(`blobs/${meta.id}/c`);
    const parts = Object.values(snap).sort((a, b) => (a.i as number) - (b.i as number));
    if (parts.length !== (meta.chunks ?? 1)) throw new Error(`“${meta.name}” is incomplete (${parts.length} of ${meta.chunks} parts). Check your connection and try again.`);
    const bufs = parts.map((p) => fromBase64(p.data as string));
    const out = new Uint8Array(bufs.reduce((n, b) => n + b.length, 0));
    let o = 0; for (const b of bufs) { out.set(b, o); o += b.length; }
    if (meta.size !== undefined && out.length !== meta.size) throw new Error(`“${meta.name}” didn't download fully. Try again.`);
    return out;
  }

  /** Remove the description first (so the list never shows a half-deleted file), then the chunks. */
  async deleteFile(meta: StoredFile) {
    await this.store.merge(`files/${bucketOf(meta.id)}`, { items: { [meta.id]: null } });
    for (let i = 0; i < (meta.chunks ?? 0); i++) await this.store.delete(`blobs/${meta.id}/c/${i}`);
  }

  /** Team notes live in one document: meta/notes { items: { [id]: TeamNote | null } }. */
  upsertNotes(list: TeamNote[]) { return this.store.merge("meta/notes", { items: Object.fromEntries(st(list).map((n) => [n.id, n])) }); }
  deleteNotes(ids: string[]) { return this.store.merge("meta/notes", { items: Object.fromEntries(ids.map((id) => [id, null])) }); }
  /** CHANGED: templates library lives in meta/templates { items: { [id]: LibTemplate | null } }. */
  upsertTemplates(list: LibTemplate[]) { return this.store.merge("meta/templates", { items: Object.fromEntries(list.map((n) => [n.id, n])) }); }
  deleteTemplates(ids: string[]) { return this.store.merge("meta/templates", { items: Object.fromEntries(ids.map((id) => [id, null])) }); }
  /** CHANGED: reminders / checklist live in meta/reminders { items: { [id]: Reminder | null } }. */
  upsertReminders(list: Reminder[]) { return this.store.merge("meta/reminders", { items: Object.fromEntries(st(list).map((n) => [n.id, n])) }); }
  deleteReminders(ids: string[]) { return this.store.merge("meta/reminders", { items: Object.fromEntries(ids.map((id) => [id, null])) }); }
  /** CHANGED: leave / holidays / work trips live in meta/away { items: { [id]: AwayEntry | null } }. */
  upsertAway(list: AwayEntry[]) { return this.store.merge("meta/away", { items: Object.fromEntries(list.map((n) => [n.id, n])) }); }
  deleteAway(ids: string[]) { return this.store.merge("meta/away", { items: Object.fromEntries(ids.map((id) => [id, null])) }); }
  /** CHANGED: Files folders live in meta/folders { items: { [id]: FileFolder | null } }. */
  upsertFolders(list: FileFolder[]) { return this.store.merge("meta/folders", { items: Object.fromEntries(list.map((n) => [n.id, n])) }); }
  deleteFolders(ids: string[]) { return this.store.merge("meta/folders", { items: Object.fromEntries(ids.map((id) => [id, null])) }); }
  /** CHANGED (Deal Desk): team roster in meta/team; Ideas tracker rows and company comments in buckets. */
  upsertMembers(list: Member[]) { return this.store.merge("meta/team", { items: Object.fromEntries(list.map((n) => [n.id, n])) }); }
  async upsertIdeas(list: Idea[]) {
    await Promise.all(groupBy(st(list), (p) => bucketOf(p.id)).map(([b, items]) =>
      this.store.merge(`ideas/${b}`, { items: Object.fromEntries(items.map((p) => [p.id, p])) })));
  }
  async deleteIdeas(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`ideas/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  upsertFounderContacts(list: FounderContact[]) { return this.store.merge("meta/founderContacts", { items: Object.fromEntries(st(list).map((n) => [n.key, n])) }); }
  upsertClaim(c: Claim) { return this.store.merge("meta/claims", { items: { [c.key]: stamp(c) } }); }
  upsertICMembers(list: ICMember[]) { return this.store.merge("meta/icMembers", { items: Object.fromEntries(st(list).map((n) => [n.id, n])) }); }
  deleteICMembers(ids: string[]) { return this.store.merge("meta/icMembers", { items: Object.fromEntries(ids.map((id) => [id, null])) }); }
  upsertSourcingSheets(list: SourcingSheet[]) { return this.store.merge("meta/sourcingSheets", { items: Object.fromEntries(st(list).map((n) => [n.id, n])) }); }
  deleteSourcingSheet(id: string) { return this.store.merge("meta/sourcingSheets", { items: { [id]: null } }); }
  async upsertSourcingRows(list: SourcingRow[]) {
    await Promise.all(groupBy(st(list), (p) => bucketOf(p.id)).map(([b, items]) =>
      this.store.merge(`sourcing/${b}`, { items: Object.fromEntries(items.map((p) => [p.id, p])) })));
  }
  async deleteSourcingRows(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`sourcing/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  async upsertComments(list: Comment[]) {
    await Promise.all(groupBy(st(list), (p) => bucketOf(p.id)).map(([b, items]) =>
      this.store.merge(`comments/${b}`, { items: Object.fromEntries(items.map((p) => [p.id, p])) })));
  }
  async deleteComments(ids: string[]) {
    await Promise.all(groupBy(ids, bucketOf).map(([b, items]) =>
      this.store.merge(`comments/${b}`, { items: Object.fromEntries(items.map((id) => [id, null])) })));
  }
  saveSettings(s: Settings) { return this.store.set("meta/settings", s as unknown as Record<string, unknown>); }

  /**
   * Replace everything with a backup (Settings → Restore).
   * CHANGED: non-destructive order. The backup is written first, then only the
   * records that aren't in the backup are removed, so a failure part-way leaves
   * your data merged, never empty.
   */
  async importAll(d: AppData, current: AppData) {
    for (const log of Object.values(d.logs)) await this.replaceLog(log);
    await this.upsertCompanies(Object.values(d.companies));
    await this.upsertFollowups(Object.values(d.followups));
    if (d.prospects) await this.upsertProspects(Object.values(d.prospects));
    if (d.evals && Object.keys(d.evals).length) await this.upsertEvals(Object.values(d.evals));
    if (d.notes && Object.keys(d.notes).length) await this.upsertNotes(Object.values(d.notes));
    if (d.reminders && Object.keys(d.reminders).length) await this.upsertReminders(Object.values(d.reminders));
    if (d.libTemplates && Object.keys(d.libTemplates).length) await this.upsertTemplates(Object.values(d.libTemplates));
    if (d.away && Object.keys(d.away).length) await this.upsertAway(Object.values(d.away));
    if (d.folders && Object.keys(d.folders).length) await this.upsertFolders(Object.values(d.folders));
    if (d.ideas && Object.keys(d.ideas).length) await this.upsertIdeas(Object.values(d.ideas));
    if (d.comments && Object.keys(d.comments).length) await this.upsertComments(Object.values(d.comments));
    if (d.members && Object.keys(d.members).length) await this.upsertMembers(Object.values(d.members));
    if (d.sourcingSheets && Object.keys(d.sourcingSheets).length) await this.upsertSourcingSheets(Object.values(d.sourcingSheets));
    if (d.sourcing && Object.keys(d.sourcing).length) await this.upsertSourcingRows(Object.values(d.sourcing));
    // CHANGED: shared meta docs (IC members, claims, founder contacts) come along too.
    if (d.icMembers && Object.keys(d.icMembers).length) await this.upsertICMembers(Object.values(d.icMembers));
    if (d.founderContacts && Object.keys(d.founderContacts).length) await this.upsertFounderContacts(Object.values(d.founderContacts));
    if (d.claims && Object.keys(d.claims).length) await this.store.merge("meta/claims", { items: d.claims });
    await this.saveSettings(d.settings);
    const gone = <T,>(cur: Record<string, T> | undefined, next: Record<string, T> | undefined) => Object.keys(cur ?? {}).filter((id) => !(next ?? {})[id]);
    for (const date of gone(current.logs, d.logs)) await this.deleteLog(date);
    const co = gone(current.companies, d.companies); if (co.length) await this.deleteCompanies(co);
    const fu = gone(current.followups, d.followups); if (fu.length) await this.deleteFollowups(fu);
    const pr = gone(current.prospects, d.prospects); if (pr.length) await this.deleteProspects(pr);
    if (d.evals) { const ev = gone(current.evals, d.evals); if (ev.length) await this.deleteEvals(ev); }
    const no = gone(current.notes, d.notes); if (no.length) await this.deleteNotes(no);
    if (d.reminders) { const rm = gone(current.reminders, d.reminders); if (rm.length) await this.deleteReminders(rm); }
    if (d.libTemplates) { const tp = gone(current.libTemplates, d.libTemplates); if (tp.length) await this.deleteTemplates(tp); }
    const aw = gone(current.away, d.away); if (aw.length) await this.deleteAway(aw);
    const fo = gone(current.folders, d.folders); if (fo.length) await this.deleteFolders(fo);
  }
  async eraseAll(current: AppData) {
    for (const date of Object.keys(current.logs)) await this.deleteLog(date);
    const cb = new Set(Object.keys(current.companies).map(bucketOf));
    const fb = new Set(Object.keys(current.followups).map(bucketOf));
    await Promise.all([...cb].map((b) => this.store.delete(`companies/${b}`)));
    await Promise.all([...fb].map((b) => this.store.delete(`followups/${b}`)));
    const pb = new Set(Object.keys(current.prospects ?? {}).map(bucketOf));
    await Promise.all([...pb].map((b) => this.store.delete(`prospects/${b}`)));
    const eb = new Set(Object.keys(current.evals ?? {}).map(bucketOf));
    await Promise.all([...eb].map((b) => this.store.delete(`evals/${b}`)));
    if (current.notes && Object.keys(current.notes).length) await this.store.delete("meta/notes");
    if (current.reminders && Object.keys(current.reminders).length) await this.store.delete("meta/reminders");
    if (current.libTemplates) await this.store.delete("meta/templates");
    if (current.away && Object.keys(current.away).length) await this.store.delete("meta/away");
    if (current.folders && Object.keys(current.folders).length) await this.store.delete("meta/folders");
    for (const f of Object.values(current.files ?? {})) await this.deleteFile(f);
    // The team roster is kept so nobody is locked out; Ideas and comments go.
    const ib = new Set(Object.keys(current.ideas ?? {}).map(bucketOf));
    await Promise.all([...ib].map((b) => this.store.delete(`ideas/${b}`)));
    const cb2 = new Set(Object.keys(current.comments ?? {}).map(bucketOf));
    await Promise.all([...cb2].map((b) => this.store.delete(`comments/${b}`)));
    const sb = new Set(Object.keys(current.sourcing ?? {}).map(bucketOf));
    await Promise.all([...sb].map((b) => this.store.delete(`sourcing/${b}`)));
    await this.store.delete("meta/sourcingSheets");
    for (const k of ["icMembers", "claims", "founderContacts"]) await this.store.delete(`meta/${k}`);
  }
}

function groupBy<T>(list: T[], key: (t: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const t of list) { const k = key(t); if (!m.has(k)) m.set(k, []); m.get(k)!.push(t); }
  return [...m.entries()];
}
