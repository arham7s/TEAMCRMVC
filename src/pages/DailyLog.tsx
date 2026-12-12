import { mimeFor } from "../logic/decks";
import { formatBytes } from "../logic/files";
import { AwayBanner, AwayModal } from "../ui/AwayBits";
import { awayOn } from "../logic/away";
import type { AwayEntry } from "../domain/types";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AnyEntry, Company, CountKind, EntryKind, Followup, OutreachChannel, OutreachStatus } from "../domain/types";
import { KIND_META, PRIORITIES, optionLabel, optionTone } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { useLogDraft, type Draft } from "../state/useLogDraft";
import { blankForm, entryFromForm, formFromEntry, rememberDefaults, validateForm, type EntryForm } from "../logic/entryForm";
import { countsForLog, knownSectors, missedDays, previousLogWithPriorities, recentCompanies } from "../logic/selectors";
import {
  addDays, formatDate, formatLong, isValidISO, nextWorkingDay, nowTime, relativeDue, todayISO, weekdayLong,
} from "../lib/dates";
import { cleanText, uid } from "../lib/text";
import { EntryEditor } from "./log/EntryEditor";
import { EntryRow } from "./log/EntryRow";
import { QuickAddOutreach } from "./log/QuickAddOutreach";
import { CalendarPanel } from "../ui/CalendarPanel";
import { DraftDayModal } from "../ui/DraftDay";
import { applyDayDraft, type DraftItem } from "../logic/dayDraft";
import { guessKind, type CalEvent } from "../data/calendar";
import { FollowupForm, type FollowupFormValue } from "../ui/FollowupForm";
import { Icon } from "../ui/Icon";
import { CompanyAvatar, KIND_ICON, Pill, RowMenu } from "../ui/primitives";

type EditorState = { kind: EntryKind; entryId: string | null; initial: EntryForm; afterId?: string; calendarEventId?: string; key: number } | null;
type FuEditor = { id: string | null; initial: FollowupFormValue; key: number } | null;

const SECTION_KINDS: EntryKind[] = ["calls", "ics", "outreach", "preIc", "postIc", "other"];

/** Pure helper: add or replace an entry in a draft. */
function applyEntry(d: Draft, kind: EntryKind, entry: AnyEntry, companies: Record<string, Company>, afterId?: string): Draft {
  const list = [...(d.log[kind] as AnyEntry[])];
  const i = list.findIndex((x) => x.id === entry.id);
  if (i >= 0) list[i] = entry;
  else if (afterId) list.splice(list.findIndex((x) => x.id === afterId) + 1, 0, entry);
  else list.push(entry);
  return { ...d, companies, log: { ...d.log, [kind]: list, updatedAt: new Date().toISOString() } };
}

export function DailyLogPage() {
  const { data, putFile, updateCompany, upsertEval, mode } = useData();
  const [draftOpen, setDraftOpen] = useState(false);
  const ui = useUI();
  const [date, setDate] = useState(ui.route.date && isValidISO(ui.route.date) ? ui.route.date : todayISO());
  const lg = useLogDraft(date);
  const { draft } = lg;
  const [editor, setEditor] = useState<EditorState>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [fuEditor, setFuEditor] = useState<FuEditor>(null);
  const [quickOpen, setQuickOpen] = useState<Partial<Record<CountKind, boolean>>>({});
  const [justSaved, setJustSaved] = useState(false);
  const [showAllOutreach, setShowAllOutreach] = useState(false);
  const editorForm = useRef<EntryForm | null>(null);
  const sectionRefs = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const isToday = date === todayISO();
  // CHANGED: leave / holiday / work trip for this date
  const [awayEdit, setAwayEdit] = useState<AwayEntry | "new" | null>(null);
  const awayToday = awayOn(data, date);

  const companiesList = useMemo(() => Object.values(lg.allCompanies), [lg.allCompanies]);
  const recent = useMemo(() => {
    const fresh = Object.values(draft.companies).filter((c) => !data.companies[c.id]);
    const r = recentCompanies(data, 8);
    return [...fresh.reverse(), ...r].filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i).slice(0, 8);
  }, [data, draft.companies]);
  const sectors = useMemo(() => knownSectors(data), [data]);
  const counts = countsForLog(draft.log);
  const calendarLogged = useMemo(() => new Set(SECTION_KINDS.flatMap((k) => (draft.log[k] as AnyEntry[]).map((e) => e.calendarEventId).filter(Boolean) as string[])), [draft.log]);

  // Keep Daily Log's route date in sync and guard unsaved changes on navigation.
  useEffect(() => {
    ui.setLeaveGuard(() => lg.dirty);
    return () => ui.setLeaveGuard(null);
  }, [lg.dirty, ui]);

  // Arrive with a section to open (from "N" shortcut, dashboard, or palette).
  useEffect(() => {
    const r = ui.route;
    if (r.date && isValidISO(r.date) && r.date !== date) changeDate(r.date);
    if (r.open) {
      const pc = r.prefill ? Object.values(lg.allCompanies).find((c) => c.name === r.prefill) : undefined;
      if (r.open === "followup") openNewFollowup(r.prefill ? { company: r.prefill } : undefined);
      else openNew(r.open, r.prefill ? { company: r.prefill, sector: pc?.sector ?? "", founder: pc?.founder ?? "" } : undefined);
      setTimeout(() => sectionRefs.current[r.open!]?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.route.nonce]);

  // Cmd/Ctrl+S saves.
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void handleSave(); }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  });

  useEffect(() => { if (lg.dirty) setJustSaved(false); }, [lg.dirty]);

  function changeDate(d: string) {
    setDate(d); setJustSaved(false); setEditor(null); setQuickAdd(false); setFuEditor(null);
  }

  /* ---------------------------------------------------------- entry ops */
  function openNew(kind: EntryKind, prefill?: Partial<EntryForm>, calendarEventId?: string) {
    setQuickAdd(false);
    setEditor({ kind, entryId: null, calendarEventId, initial: { ...blankForm(isToday && (kind === "calls" || kind === "ics") ? nowTime() : ""), ...prefill }, key: Date.now() });
  }
  function logFromCalendar(ev: CalEvent, as: "calls" | "ics" | "other", company: string) {
    const known = company ? Object.values(lg.allCompanies).find((c) => c.name.toLowerCase() === company.toLowerCase()) : undefined;
    const g = guessKind(ev);
    // CHANGED: any meeting can be logged as other work (a task), titled after the event.
    if (as === "other") {
      openNew("other", { title: ev.title, company: known?.name ?? "", notes: "" }, ev.id);
      setTimeout(() => sectionRefs.current.other?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
      return;
    }
    openNew(as, {
      company, sector: known?.sector ?? "", founder: known?.founder ?? "", time: ev.start, notes: ev.title,
      ...(as === "calls" && g.meetingType ? { meetingType: g.meetingType } : {}),
      ...(as === "ics" && g.icType ? { icType: g.icType } : {}),
    }, ev.id);
    setTimeout(() => sectionRefs.current[as]?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }
  /** CHANGED: add every unlogged meeting to the draft at once (review, then Save). */
  // CHANGED: "Draft from my day" — add the drafted items into this page's working copy (then Save).
  function addDrafted(items: DraftItem[]) {
    const { apply, companies, evalIds } = applyDayDraft(data, items, draft.companies);
    lg.setDraft({ ...draft, log: apply(draft.log), companies: { ...draft.companies, ...Object.fromEntries(companies.map((c) => [c.id, c])) } });
    const now = new Date().toISOString();
    for (const id of evalIds) { const e = data.evals?.[id]; if (e) void upsertEval({ ...e, loggedCall: true, updatedAt: now }); }
    ui.toast(`Added ${items.length} ${items.length === 1 ? "item" : "items"} — check them, then Save`);
  }
  function logAllFromCalendar(items: { ev: CalEvent; as: "calls" | "ics" | "other"; company: string }[]) {
    let d = draft;
    const now = new Date().toISOString();
    const norm = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");
    for (const { ev, as, company } of items) {
      let companyId: string | undefined;
      const name = company.trim().replace(/\s+/g, " ");
      if (name) {
        const ex = Object.values({ ...lg.allCompanies, ...d.companies }).find((c) => norm(c.name) === norm(name));
        if (ex) companyId = ex.id;
        else if (as !== "other") { const c: Company = { id: uid("c"), name, createdAt: now, updatedAt: now }; d = { ...d, companies: { ...d.companies, [c.id]: c } }; companyId = c.id; }
      }
      const g = guessKind(ev);
      const f: EntryForm = as === "other"
        ? { ...blankForm(ev.start), title: ev.title, company: companyId ? name : "" }
        : { ...blankForm(ev.start), company: name, notes: ev.title, ...(as === "calls" && g.meetingType ? { meetingType: g.meetingType } : {}), ...(as === "ics" && g.icType ? { icType: g.icType } : {}) };
      const entry = entryFromForm(as, f, companyId, undefined);
      entry.calendarEventId = ev.id;
      d = applyEntry(d, as, entry, d.companies);
    }
    lg.setDraft(d);
    ui.toast(`Added ${items.length} ${items.length === 1 ? "meeting" : "meetings"} — check them, then Save`);
  }
  function openEdit(kind: EntryKind, e: AnyEntry) {
    setQuickAdd(false);
    if (kind === "outreach") setShowAllOutreach(true);
    setEditor({ kind, entryId: e.id, initial: formFromEntry(kind, e, lg.allCompanies), key: Date.now() });
  }
  function buildEntry(kind: EntryKind, f: EntryForm, entryId: string | null, base: Draft) {
    let companyId: string | undefined;
    let companies = base.companies;
    if (f.company.trim()) {
      const r = lg.resolveCompany(f.company, kind === "postIc" || kind === "ics" || kind === "other" ? undefined : f.sector, kind === "calls" || kind === "outreach" ? f.founder : undefined);
      companyId = r.id; companies = r.companies;
    }
    const prev = entryId ? (base.log[kind] as AnyEntry[]).find((x) => x.id === entryId) : undefined;
    const entry = entryFromForm(kind, f, companyId, prev);
    if (!prev && editor?.calendarEventId && editor.entryId === entryId) entry.calendarEventId = editor.calendarEventId;
    return { entry, companies };
  }
  function submitEntry(f: EntryForm, another: boolean) {
    if (!editor) return;
    const { entry, companies } = buildEntry(editor.kind, f, editor.entryId, draft);
    // CHANGED: Pre-/Post-IC note uploaded from the computer → saved to Files, linked from the entry.
    const noteFile = (editor.kind === "preIc" || editor.kind === "postIc") && f.docFile instanceof File ? f.docFile : undefined;
    if (noteFile) (entry as { docFileId?: string }).docFileId = uid("f");
    lg.setDraft(applyEntry(draft, editor.kind, entry, companies, editor.afterId));
    const cid = (entry as { companyId?: string }).companyId;
    if (f.deck instanceof File && cid && companies[cid]) void uploadDeck(f.deck, companies[cid]);
    if (noteFile && cid && companies[cid]) void uploadNote(noteFile, (entry as { docFileId: string }).docFileId, editor.kind as "preIc" | "postIc", companies[cid]);
    rememberDefaults(f, editor.kind);
    if (another) {
      const keep: Partial<EntryForm> = { meetingType: f.meetingType, icType: f.icType, channel: f.channel, outreachStatus: f.outreachStatus, noteStatus: f.noteStatus, category: f.category, taskStatus: f.taskStatus };
      openNew(editor.kind, keep);
    } else setEditor(null);
  }
  /** CHANGED: upload a pitch deck to the company right away (the company is saved first if it's new). */
  async function uploadDeck(file: File, company: Company) {
    const max = mode === "firebase" ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
    if (file.size > max) { ui.toast(`“${file.name}” is ${formatBytes(file.size)}. Decks can be up to ${formatBytes(max)}.`); return; }
    try {
      if (!data.companies[company.id]) await updateCompany(company);
      ui.toast(`Uploading ${company.name}’s deck…`);
      const now = new Date().toISOString();
      await putFile({ id: uid("f"), kind: "file", tag: "deck", name: file.name, mime: mimeFor(file.name, file.type), companyId: company.id, createdAt: now, updatedAt: now }, new Uint8Array(await file.arrayBuffer()));
      ui.toast(`Pitch deck saved to ${company.name}`);
    } catch (e) { ui.toast(`Deck upload failed: ${(e as Error).message || "try again"}`); }
  }
  async function uploadNote(file: File, id: string, kind: "preIc" | "postIc", company: Company) {
    const max = mode === "firebase" ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
    const label = kind === "preIc" ? "Pre-IC note" : "Post-IC note";
    if (file.size > max) { ui.toast(`“${file.name}” is ${formatBytes(file.size)}. Files can be up to ${formatBytes(max)}.`); return; }
    try {
      if (!data.companies[company.id]) await updateCompany(company);
      ui.toast(`Uploading ${label.toLowerCase()}…`);
      const now = new Date().toISOString();
      await putFile({ id, kind: "file", tag: kind, name: file.name, mime: mimeFor(file.name, file.type) ?? file.type ?? undefined, companyId: company.id, createdAt: now, updatedAt: now }, new Uint8Array(await file.arrayBuffer()));
      ui.toast(`${label} saved to ${company.name} — remember to Save the log`);
    } catch (e) { ui.toast(`${label} upload failed: ${(e as Error).message || "try again"}`); }
  }
  function duplicate(kind: EntryKind, e: AnyEntry) {
    const now = new Date().toISOString();
    const copy = { ...e, id: uid("e"), createdAt: now, updatedAt: now } as AnyEntry;
    lg.setDraft(applyEntry(draft, kind, copy, draft.companies, e.id));
    setEditor({ kind, entryId: copy.id, initial: formFromEntry(kind, copy, lg.allCompanies), key: Date.now() });
    ui.toast("Duplicated — adjust anything that changed");
  }
  async function remove(kind: EntryKind, e: AnyEntry) {
    const cid = (e as { companyId?: string }).companyId;
    const name = kind === "other" ? (e as { title: string }).title : lg.allCompanies[cid ?? ""]?.name ?? "this entry";
    const ok = await ui.confirm({ title: `Delete ${KIND_META[kind].singular.toLowerCase()}?`, body: `“${name}” will be removed from this day's log when you save.`, confirmLabel: "Delete", danger: true });
    if (ok) { lg.removeEntry(kind, e.id); if (editor?.entryId === e.id) setEditor(null); }
  }
  function quickAddOutreach(names: string[], channel: OutreachChannel, status: OutreachStatus, sector: string) {
    let companies = draft.companies;
    const now = new Date().toISOString();
    const entries: AnyEntry[] = [];
    for (const n of names) {
      // resolveCompany reads from the latest companies map we are building.
      const r = resolveWith(companies, n, sector);
      companies = r.companies;
      entries.push({ id: uid("e"), companyId: r.id, channel, status, createdAt: now, updatedAt: now });
    }
    lg.addEntries("outreach", entries, companies);
    setQuickAdd(false);
    ui.toast(`Added ${names.length} ${names.length === 1 ? "company" : "companies"} to outreach`);
  }
  function resolveWith(companies: Record<string, Company>, name: string, sector: string) {
    const all = { ...data.companies, ...companies };
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const hit = Object.values(all).find((c) => c.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === key);
    const s = cleanText(sector);
    const now = new Date().toISOString();
    if (hit) {
      if (s && !hit.sector) return { id: hit.id, companies: { ...companies, [hit.id]: { ...hit, sector: s, updatedAt: now } } };
      return { id: hit.id, companies };
    }
    const c: Company = { id: uid("c"), name: name.trim(), sector: s, createdAt: now, updatedAt: now };
    return { id: c.id, companies: { ...companies, [c.id]: c } };
  }
  function setQuick(kind: CountKind, v: string) {
    const n = Math.max(0, Math.min(999, parseInt(v || "0", 10) || 0));
    lg.updateLog((l) => ({ ...l, quickCounts: { ...l.quickCounts, [kind]: n || undefined } }));
  }

  /* ------------------------------------------------------- follow-ups */
  function openNewFollowup(prefill?: Partial<FollowupFormValue>) {
    setFuEditor({ id: null, key: Date.now(), initial: { company: "", task: "", dueDate: nextWorkingDay(date, data.settings.workingDays), priority: "medium", status: "pending", ...prefill } });
  }
  function fuFromForm(v: FollowupFormValue, id: string | null, base: Draft): { fu: Followup; companies: Record<string, Company> } {
    let companyId: string | undefined;
    let companies = base.companies;
    if (v.company.trim()) { const r = lg.resolveCompany(v.company); companyId = r.id; companies = r.companies; }
    const now = new Date().toISOString();
    const prev = id ? base.followups.find((f) => f.id === id) : undefined;
    const fu: Followup = {
      id: prev?.id ?? uid("f"), companyId, task: v.task.trim(), dueDate: v.dueDate, priority: v.priority, status: v.status,
      sourceDate: date, createdAt: prev?.createdAt ?? now, updatedAt: now,
      completedAt: v.status === "completed" ? prev?.completedAt ?? now : undefined,
    };
    return { fu, companies };
  }
  function submitFollowup(v: FollowupFormValue) {
    if (!fuEditor) return;
    const { fu, companies } = fuFromForm(v, fuEditor.id, draft);
    lg.setFollowups((list) => (list.some((x) => x.id === fu.id) ? list.map((x) => (x.id === fu.id ? fu : x)) : [...list, fu]), companies);
    setFuEditor(null);
  }

  /* ------------------------------------------------------- priorities */
  const priorities = draft.log.priorities.length ? draft.log.priorities : [""];
  function setPriority(i: number, v: string) {
    lg.updateLog((l) => { const p = [...(l.priorities.length ? l.priorities : [""])]; p[i] = v; return { ...l, priorities: p }; });
  }
  function addPriority() { lg.updateLog((l) => ({ ...l, priorities: [...(l.priorities.length ? l.priorities : [""]), ""].slice(0, 5) })); }
  function removePriority(i: number) { lg.updateLog((l) => ({ ...l, priorities: l.priorities.filter((_, j) => j !== i) })); }
  const prevLog = previousLogWithPriorities(data, date);
  function copyPrevPriorities() {
    if (!prevLog) return;
    lg.updateLog((l) => {
      const cur = l.priorities.map((p) => p.trim()).filter(Boolean);
      const merged = [...cur, ...prevLog.priorities.filter((p) => p.trim() && !cur.includes(p.trim()))].slice(0, 5);
      return { ...l, priorities: merged };
    });
    ui.toast(`Copied priorities from ${formatDate(prevLog.date, data.settings.dateFormat)}`);
  }
  function priorityToFollowup(i: number) {
    const text = priorities[i]?.trim();
    if (!text) return;
    const now = new Date().toISOString();
    const fu: Followup = { id: uid("f"), task: text, dueDate: nextWorkingDay(date, data.settings.workingDays), priority: "medium", status: "pending", sourceDate: date, createdAt: now, updatedAt: now };
    lg.setFollowups((l) => [...l, fu]);
    ui.toast("Added to follow-ups");
  }

  /* -------------------------------------------------------------- save */
  async function handleSave() {
    let d = draft;
    // Include an entry that's typed but not yet added, so nothing is entered twice.
    if (editor && editorForm.current) {
      const f = editorForm.current;
      const started = editor.kind === "other" ? f.title.trim() : f.company.trim();
      if (started) {
        const errs = validateForm(editor.kind, f);
        if (Object.keys(errs).length) { ui.toast("Finish or cancel the open entry first"); return; }
        const { entry, companies } = buildEntry(editor.kind, f, editor.entryId, d);
        d = applyEntry(d, editor.kind, entry, companies, editor.afterId);
      }
      setEditor(null);
    }
    try {
      const ok = await lg.save(d);
      if (ok) { setJustSaved(true); ui.toast("Daily log saved successfully."); }
    } catch (e) {
      ui.toast(`Couldn't save: ${(e as Error)?.message ?? "unknown error"}. Your changes are kept as a draft.`);
    }
  }

  /* ------------------------------------------------------------ render */
  const setDay = (d: string) => { if (isValidISO(d)) changeDate(d); };
  const fmt = data.settings.dateFormat;
  const outreachNames = new Set(draft.log.outreach.map((o) => (lg.allCompanies[o.companyId]?.name ?? "").toLowerCase()));

  return (
    <div className="log-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{isToday ? "Today" : weekdayLong(date)}</div>
          <h1>Daily Log</h1>
          <div className="sub">{formatLong(date)}</div>
        </div>
        <div className="log-head">
          <div className="date-nav">
            <button className="icon-btn" aria-label="Previous day" onClick={() => setDay(addDays(date, -1))}><Icon name="left" /></button>
            <label className="sr-only" htmlFor="log-date">Date</label>
            <input id="log-date" type="date" className="input" max={todayISO()} value={date} onChange={(e) => e.target.value && e.target.value <= todayISO() && setDay(e.target.value)} />
            <button className="icon-btn" aria-label="Next day" disabled={date >= todayISO()} onClick={() => setDay(addDays(date, 1))}><Icon name="right" /></button>
          </div>
          {!isToday && <button className="btn sm" onClick={() => changeDate(todayISO())}>Today</button>}
          {!awayToday && <button className="btn sm" onClick={() => setAwayEdit("new")} title="Mark leave, a holiday or a work trip"><Icon name="sun" size={14} />Leave / trip</button>}
          <button className="btn sm soft" onClick={() => setDraftOpen(true)} title="Draft this day's log from your calendar, evaluations and completed follow-ups"><Icon name="quick" size={14} />Draft from my day</button>
        </div>
      </div>

      <AwayBanner date={date} onEdit={(a) => setAwayEdit(a)} />
      {draftOpen && <DraftDayModal date={date} log={draft.log} onClose={() => setDraftOpen(false)} onApply={addDrafted} />}
      {awayEdit && <AwayModal initial={awayEdit === "new" ? undefined : awayEdit} date={date} onClose={() => setAwayEdit(null)} />}
      {!isToday && <div className="notice warn" style={{ marginBottom: 14 }}><Icon name="calendar" /><div>You’re logging for <b>{formatLong(date)}</b>. Everything you add or save here goes on that day.</div></div>}
      <MissedDays current={date} onPick={(d) => setDay(d)} />

      {lg.restored && lg.dirty && (
        <div className="notice warn" style={{ marginBottom: 14 }}>
          <Icon name="info" />
          <div style={{ flex: 1 }}>Restored unsaved changes for this day from your last session.</div>
          <button className="btn sm" onClick={() => lg.discard()}>Discard</button>
        </div>
      )}
      {justSaved && !lg.dirty && (
        <div className="saved-banner" style={{ marginBottom: 14 }} role="status">
          <Icon name="check" /> Daily log saved successfully.
          <button className="btn sm" style={{ marginLeft: "auto" }} onClick={() => ui.navigate({ page: "dashboard" })}>View dashboard</button>
        </div>
      )}

      {/* CHANGED: two columns on wide screens — the log on the left, today's calendar pinned on the right. */}
      <div className="log-layout">
        <div className="stack lg log-main">
        {SECTION_KINDS.map((kind) => {
          const list = draft.log[kind] as AnyEntry[];
          const isCount = kind !== "other";
          const q = isCount ? draft.log.quickCounts[kind as CountKind] ?? 0 : 0;
          const showQuick = isCount && (quickOpen[kind as CountKind] || q > 0);
          const total = isCount ? counts[kind as CountKind] : list.length;
          const editing = editor?.kind === kind;
          return (
            <section key={kind} className={`section k-${kind}`} ref={(el) => (sectionRefs.current[kind] = el)} aria-labelledby={`sec-${kind}`}>
              <div className="section-head">
                <div className="section-title">
                  <span className="kpi-icon"><Icon name={KIND_ICON[kind]} size={16} /></span>
                  <div style={{ minWidth: 0 }}>
                    <h2 id={`sec-${kind}`}>{KIND_META[kind].label}</h2>
                    <div className="section-count">
                      {isCount ? <>{KIND_META[kind].label} {isToday ? "today" : "this day"}: <b>{total}</b></> : <><b>{counts.otherCompleted}</b> completed · {list.length} logged</>}
                      {q > 0 && <> · {list.length} listed + {q} quick count</>}
                    </div>
                  </div>
                </div>
                <div className="section-actions">
                  {showQuick && (
                    <label className="quick-count">Quick count
                      <input className="input sm num" type="number" min={0} inputMode="numeric" value={q || ""} placeholder="0"
                        autoFocus={!!quickOpen[kind as CountKind] && q === 0} onChange={(e) => setQuick(kind as CountKind, e.target.value)} aria-label={`${KIND_META[kind].label} quick count`} />
                    </label>
                  )}
                  {isCount && !showQuick && (
                    <button className="btn ghost sm" onClick={() => setQuickOpen((s) => ({ ...s, [kind]: true }))} title="Log a number without company details">
                      <Icon name="quick" size={14} />Quick count
                    </button>
                  )}
                  {kind === "outreach" && (
                    <button className="btn sm" onClick={() => { setEditor(null); setQuickAdd(true); }}><Icon name="paste" size={14} />Quick add</button>
                  )}
                  <button className="btn soft sm" onClick={() => openNew(kind)}><Icon name="plus" size={14} />{KIND_META[kind].add}</button>
                </div>
              </div>
              {(list.length > 0 || editing || (kind === "outreach" && quickAdd)) && (
                <div className="section-body">
                  {(kind === "outreach" && list.length > 8 && !showAllOutreach ? list.slice(0, 6) : list).map((e) => editing && editor!.entryId === e.id ? (
                    <EditorWithRef key={editor!.key} formRef={editorForm} kind={kind} initial={editor!.initial} companies={companiesList} recent={recent} sectors={sectors}
                      isEdit onSubmit={submitEntry} onCancel={() => setEditor(null)} />
                  ) : (
                    <EntryRow key={e.id} kind={kind} entry={e} companies={lg.allCompanies}
                      onEdit={() => openEdit(kind, e)} onDuplicate={() => duplicate(kind, e)} onDelete={() => remove(kind, e)}
                      onOpenCompany={data.companies[(e as { companyId?: string }).companyId ?? ""] ? (id) => ui.navigate({ page: "company", companyId: id }) : undefined} />
                  ))}
                  {kind === "outreach" && list.length > 8 && (
                    <button className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => setShowAllOutreach((v) => !v)}>
                      <Icon name={showAllOutreach ? "left" : "down"} size={14} />{showAllOutreach ? "Show fewer" : `Show all ${list.length} companies`}
                    </button>
                  )}
                  {editing && editor!.entryId === null && (
                    <EditorWithRef key={editor!.key} formRef={editorForm} kind={kind} initial={editor!.initial} companies={companiesList} recent={recent} sectors={sectors}
                      isEdit={false} onSubmit={submitEntry} onCancel={() => setEditor(null)} />
                  )}
                  {kind === "outreach" && quickAdd && (
                    <QuickAddOutreach existingNames={outreachNames} onAdd={quickAddOutreach} onCancel={() => setQuickAdd(false)} />
                  )}
                </div>
              )}
            </section>
          );
        })}

        {/* ------------------------------------------------ end of day */}
        <section className="section" ref={(el) => (sectionRefs.current.followup = el)}>
          <div className="section-head">
            <div className="section-title">
              <div>
                <div className="eyebrow">End-of-day summary</div>
                <h2 style={{ fontSize: 19, marginTop: 2 }}>{formatLong(date)}</h2>
              </div>
            </div>
          </div>
          <div className="section-body" style={{ gap: 22 }}>
            <div className="summary-list" aria-label="Automatic totals">
              {(["calls", "ics", "outreach", "preIc", "postIc"] as CountKind[]).map((k) => (
                <div className="summary-row" key={k}><span className={`lbl k-${k}`}><span className="kind-dot" />{KIND_META[k].label}</span><b>{counts[k]}</b></div>
              ))}
              <div className="summary-row"><span className="lbl k-other"><span className="kind-dot" />Other Tasks Completed</span><b>{counts.otherCompleted}</b></div>
            </div>

            <div className="field">
              <label htmlFor="keywork">Key work done {isToday ? "today" : "this day"} <span className="opt">— optional</span></label>
              <textarea id="keywork" className="textarea" rows={3} value={draft.log.keyWork ?? ""} placeholder="The one or two things that mattered most"
                onChange={(e) => lg.updateLog((l) => ({ ...l, keyWork: e.target.value }))} />
            </div>

            <div className="stack sm">
              <div className="row between">
                <span className="field-label">Important follow-ups</span>
                {!fuEditor && <button className="btn soft sm" onClick={() => openNewFollowup()}><Icon name="plus" size={14} />Add follow-up</button>}
              </div>
              {draft.followups.length === 0 && !fuEditor && <div className="faint" style={{ fontSize: 13 }}>No follow-ups added from this day.</div>}
              {draft.followups.map((f) => fuEditor?.id === f.id ? (
                <FollowupForm key={fuEditor.key} compact initial={fuEditor.initial} companies={companiesList} recent={recent} showStatus
                  onSubmit={submitFollowup} onCancel={() => setFuEditor(null)} submitLabel="Save follow-up" />
              ) : (
                <div className="entry" key={f.id}>
                  {f.companyId ? <CompanyAvatar name={lg.allCompanies[f.companyId]?.name ?? "?"} size="sm" /> : <span className="avatar sm" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}><Icon name="flag" size={14} /></span>}
                  <div className="e-main">
                    <div className="e-title">{f.companyId ? lg.allCompanies[f.companyId]?.name : "General"}<Pill tone={optionTone(PRIORITIES, f.priority)}>{optionLabel(PRIORITIES, f.priority)}</Pill>{f.status !== "pending" && <Pill tone={f.status === "completed" ? "good" : "neutral"}>{f.status === "completed" ? "Completed" : "Cancelled"}</Pill>}</div>
                    <div className="e-meta"><span>{f.task}</span><span className="faint">{relativeDue(f.dueDate)} · {formatDate(f.dueDate, fmt)}</span></div>
                  </div>
                  <div className="e-actions">
                    <RowMenu items={[
                      { label: "Edit", icon: "edit", onClick: () => setFuEditor({ id: f.id, key: Date.now(), initial: { company: f.companyId ? lg.allCompanies[f.companyId]?.name ?? "" : "", task: f.task, dueDate: f.dueDate, priority: f.priority, status: f.status } }) },
                      { label: "Duplicate", icon: "copy", onClick: () => openNewFollowup({ company: f.companyId ? lg.allCompanies[f.companyId]?.name ?? "" : "", task: f.task, priority: f.priority }) },
                      { label: "Delete", icon: "trash", danger: true, onClick: async () => { if (await ui.confirm({ title: "Delete follow-up?", body: `“${f.task}” will be removed when you save.`, confirmLabel: "Delete", danger: true })) lg.setFollowups((l) => l.filter((x) => x.id !== f.id)); } },
                    ]} />
                  </div>
                </div>
              ))}
              {fuEditor && fuEditor.id === null && (
                <FollowupForm key={fuEditor.key} compact initial={fuEditor.initial} companies={companiesList} recent={recent}
                  onSubmit={submitFollowup} onCancel={() => setFuEditor(null)} />
              )}
            </div>

            <div className="stack sm">
              <div className="row between wrap">
                <span className="field-label">{isToday ? "Tomorrow's priorities" : "Next day's priorities"}</span>
                {prevLog && <button className="btn ghost sm" onClick={copyPrevPriorities} title={`From ${formatDate(prevLog.date, fmt)}`}><Icon name="repeat" size={14} />Copy from {formatDate(prevLog.date, fmt)}</button>}
              </div>
              {priorities.map((p, i) => (
                <div className="prio-row" key={i}>
                  <span className="prio-num">{i + 1}</span>
                  <input className="input" value={p} placeholder={i === 0 ? "e.g. Complete Company Alpha evaluation note" : "Another priority"} aria-label={`Priority ${i + 1}`}
                    onChange={(e) => setPriority(i, e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && p.trim() && priorities.length < 5) { e.preventDefault(); addPriority(); setTimeout(() => (document.querySelector(`[aria-label="Priority ${i + 2}"]`) as HTMLInputElement | null)?.focus(), 0); } }} />
                  <div className="row" style={{ gap: 2 }}>
                    <button className="icon-btn" title="Turn into a follow-up" aria-label="Turn into a follow-up" disabled={!p.trim()} onClick={() => priorityToFollowup(i)}><Icon name="flag" size={15} /></button>
                    <button className="icon-btn" aria-label="Remove priority" onClick={() => removePriority(i)} disabled={priorities.length === 1 && !p}><Icon name="x" size={15} /></button>
                  </div>
                </div>
              ))}
              {priorities.length < 5 && <button className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={addPriority}><Icon name="plus" size={14} />Add priority</button>}
            </div>
          </div>
        </section>
      </div>
        <aside className="log-aside">
          <CalendarPanel date={date} loggedIds={calendarLogged} companies={companiesList} onLog={logFromCalendar} onLogAll={logAllFromCalendar} />
        </aside>
      </div>

      <div className="log-savebar">
        <div className="savebar-counts num">
          <span><b>{counts.calls}</b> calls</span><span><b>{counts.ics}</b> IC</span><span><b>{counts.outreach}</b> outreach</span>
          <span><b>{counts.preIc}</b> pre-IC</span><span><b>{counts.postIc}</b> post-IC</span>
        </div>
        <div className="row">
          <span className={`save-state ${lg.dirty ? "dirty" : ""}`}>{lg.saving ? "Saving…" : lg.dirty ? "Unsaved changes" : data.logs[date] ? "All changes saved" : "Nothing saved yet"}</span>
          <button className="btn primary lg" onClick={handleSave} disabled={lg.saving || (!lg.dirty && !editor)}>
            <Icon name="save" size={16} />{lg.saving ? "Saving…" : "Save Daily Log"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** EntryEditor that mirrors its live form into a ref so "Save Daily Log" can include an entry still being typed. */
function EditorWithRef(props: React.ComponentProps<typeof EntryEditor> & { formRef: React.MutableRefObject<EntryForm | null> }) {
  const { formRef, ...rest } = props;
  return <EntryEditor {...rest} onChangeForm={(f) => (formRef.current = f)} />;
}

/** Working days in the last two weeks with nothing logged: one tap to fill them in. */
function MissedDays({ current, onPick }: { current: string; onPick: (d: string) => void }) {
  const { data } = useData();
  const days = missedDays(data, 14).filter((d) => d !== current);
  if (!days.length) return null;
  return (
    <div className="missed" role="group" aria-label="Days not logged">
      <Icon name="info" size={15} /><b>Not logged yet:</b>
      {days.slice(0, 8).map((d) => <button key={d} className="chip" onClick={() => onPick(d)}>{weekdayLong(d).slice(0, 3)} {formatDate(d, "d MMM yyyy").split(" ").slice(0, 2).join(" ")}</button>)}
      {days.length > 8 && <span>+{days.length - 8} more</span>}
    </div>
  );
}
