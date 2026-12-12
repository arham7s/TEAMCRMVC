import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnyEntry, Company, DailyLog, EntryKind, Followup, ISODate } from "../domain/types";
import { emptyLog } from "../logic/selectors";
import { cleanText, normName, uid } from "../lib/text";
import { useData } from "./AppState";

/**
 * Working copy of one day's log. Edits stay local (and are mirrored to
 * localStorage as a crash-safe draft) until "Save Daily Log" writes them.
 */
export interface Draft {
  log: DailyLog;
  /** Companies created or updated while editing this day. */
  companies: Record<string, Company>;
  /** Follow-ups created from this day. */
  followups: Followup[];
  /** The stored day when this draft started; used to tell "I deleted it" from "another device added it". */
  base?: DailyLog | null;
}

const draftKey = (d: ISODate) => `vcworklog.draft.${d}`;
const readDraft = (d: ISODate): Draft | null => {
  try { const s = localStorage.getItem(draftKey(d)); return s ? JSON.parse(s) : null; } catch { return null; }
};
const writeDraft = (d: ISODate, v: Draft | null) => {
  try { v ? localStorage.setItem(draftKey(d), JSON.stringify(v)) : localStorage.removeItem(draftKey(d)); } catch { /* ignore */ }
};

export function useLogDraft(date: ISODate) {
  const { data, status, saveDailyLog } = useData();

  const fromStore = useCallback((): Draft => ({
    log: data.logs[date] ? structuredClone(data.logs[date]) : emptyLog(date),
    base: data.logs[date] ? structuredClone(data.logs[date]) : null,
    companies: {},
    followups: Object.values(data.followups).filter((f) => f.sourceDate === date).map((f) => ({ ...f })),
  }), [data, date]);

  const [draft, setDraft] = useState<Draft>(() => readDraft(date) ?? fromStore());
  const [baseline, setBaseline] = useState<string>(() => JSON.stringify(fromStore()));
  const [restored, setRestored] = useState<boolean>(() => !!readDraft(date));
  const [saving, setSaving] = useState(false);
  const loadedDate = useRef(date);

  const dirty = useMemo(() => JSON.stringify(draft) !== baseline, [draft, baseline]);

  // Switch dates: load the saved draft for that day, or the stored log.
  useEffect(() => {
    if (loadedDate.current === date) return;
    loadedDate.current = date;
    const saved = readDraft(date);
    const base = fromStore();
    setDraft(saved ?? base);
    setBaseline(JSON.stringify(base));
    setRestored(!!saved);
  }, [date, fromStore]);

  // When the stored data changes (e.g. saved from another device) and we have no local edits, follow it.
  useEffect(() => {
    if (status !== "ready") return;
    const base = fromStore();
    const b = JSON.stringify(base);
    setBaseline((prev) => {
      if (prev === b) return prev;
      setDraft((cur) => (JSON.stringify(cur) === prev ? base : cur));
      return b;
    });
  }, [fromStore, status]);

  // Mirror unsaved edits to localStorage.
  useEffect(() => {
    if (dirty) writeDraft(date, draft); else writeDraft(date, null);
  }, [draft, dirty, date]);

  const allCompanies = useMemo(() => ({ ...data.companies, ...draft.companies }), [data.companies, draft.companies]);

  /** Find-or-create a company by name; updates sector/founder when newly provided. Returns id. */
  const resolveCompany = useCallback((name: string, sector?: string, founder?: string): { id: string; companies: Record<string, Company> } => {
    const now = new Date().toISOString();
    const key = normName(name);
    const existing = Object.values(allCompanies).find((c) => normName(c.name) === key);
    const s = cleanText(sector), f = cleanText(founder);
    if (existing) {
      if ((s && s !== existing.sector) || (f && f !== existing.founder)) {
        const upd = { ...existing, sector: s ?? existing.sector, founder: f ?? existing.founder, updatedAt: now };
        return { id: existing.id, companies: { ...draft.companies, [existing.id]: upd } };
      }
      return { id: existing.id, companies: draft.companies };
    }
    const c: Company = { id: uid("c"), name: name.trim().replace(/\s+/g, " "), sector: s, founder: f, createdAt: now, updatedAt: now };
    return { id: c.id, companies: { ...draft.companies, [c.id]: c } };
  }, [allCompanies, draft.companies]);

  const touch = (log: DailyLog): DailyLog => ({ ...log, updatedAt: new Date().toISOString() });

  const upsertEntry = useCallback((kind: EntryKind, entry: AnyEntry, companies: Record<string, Company>, afterId?: string) => {
    setDraft((d) => {
      const list = [...(d.log[kind] as AnyEntry[])];
      const i = list.findIndex((x) => x.id === entry.id);
      if (i >= 0) list[i] = entry;
      else if (afterId) list.splice(list.findIndex((x) => x.id === afterId) + 1, 0, entry);
      else list.push(entry);
      return { ...d, companies, log: touch({ ...d.log, [kind]: list }) };
    });
  }, []);

  const addEntries = useCallback((kind: EntryKind, entries: AnyEntry[], companies: Record<string, Company>) => {
    setDraft((d) => ({ ...d, companies, log: touch({ ...d.log, [kind]: [...(d.log[kind] as AnyEntry[]), ...entries] }) }));
  }, []);

  const removeEntry = useCallback((kind: EntryKind, id: string) => {
    setDraft((d) => ({ ...d, log: touch({ ...d.log, [kind]: (d.log[kind] as AnyEntry[]).filter((x) => x.id !== id) }) }));
  }, []);

  const updateLog = useCallback((fn: (l: DailyLog) => DailyLog) => {
    setDraft((d) => ({ ...d, log: touch(fn(d.log)) }));
  }, []);

  const setFollowups = useCallback((fn: (f: Followup[]) => Followup[], companies?: Record<string, Company>) => {
    setDraft((d) => ({ ...d, followups: fn(d.followups), companies: companies ?? d.companies }));
  }, []);

  const discard = useCallback(() => {
    const base = fromStore();
    setDraft(base);
    setBaseline(JSON.stringify(base));
    writeDraft(date, null);
    setRestored(false);
  }, [fromStore, date]);

  const save = useCallback(async (current?: Draft) => {
    const d = current ?? draft;
    if (saving) return false;
    setSaving(true);
    try {
      // Persist only companies that something references.
      const used = new Set<string>();
      for (const k of ["calls", "ics", "outreach", "preIc", "postIc", "other"] as EntryKind[])
        for (const e of d.log[k] as AnyEntry[]) { const cid = (e as { companyId?: string }).companyId; if (cid) used.add(cid); }
      d.followups.forEach((f) => f.companyId && used.add(f.companyId));
      const companies = Object.values(d.companies).filter((c) => used.has(c.id) || data.companies[c.id]);
      const before = new Set(Object.values(data.followups).filter((f) => f.sourceDate === date).map((f) => f.id));
      const now = new Set(d.followups.map((f) => f.id));
      const removed = [...before].filter((id) => !now.has(id));
      const log = { ...d.log, priorities: d.log.priorities.map((p) => p.trim()).filter(Boolean), keyWork: cleanText(d.log.keyWork), updatedAt: new Date().toISOString() };
      // Only entries that were there when editing started and are gone now count as deleted.
      // Entries another device added meanwhile aren't in the base, so they're kept.
      const removedEntries: Partial<Record<EntryKind, string[]>> = {};
      if (d.base) for (const k of ["calls", "ics", "outreach", "preIc", "postIc", "other"] as EntryKind[]) {
        const mine = new Set((d.log[k] as AnyEntry[]).map((e) => e.id));
        const gone = (d.base[k] as AnyEntry[]).map((e) => e.id).filter((id) => !mine.has(id));
        if (gone.length) removedEntries[k] = gone;
      }
      await saveDailyLog({ log, companies, followups: d.followups, removedFollowupIds: removed, removedEntries });
      const next: Draft = { log, companies: {}, followups: d.followups, base: log };
      setDraft(next);
      setBaseline(JSON.stringify(next));
      writeDraft(date, null);
      setRestored(false);
      return true;
    } finally {
      setSaving(false);
    }
  }, [draft, saving, data.companies, data.followups, date, saveDailyLog]);

  return {
    draft, setDraft, dirty, saving, restored, setRestored, allCompanies,
    resolveCompany, upsertEntry, addEntries, removeEntry, updateLog, setFollowups, discard, save,
  };
}
export type LogDraftApi = ReturnType<typeof useLogDraft>;
