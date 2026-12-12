import { PersonDot } from "../team/Person";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ISODate, Reminder } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { BUCKETS, bucketOfReminder, dueNow, fmtTime, isMine, knownPeople, parseList, parseReminder, sortReminders, type BulkRow } from "../logic/reminders";
import { useTeam } from "../team/TeamGate";
import { notificationsSupported, showNotification } from "../logic/reminder";
import { addDays, diffDays, formatDayMonth, fromISO, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Check, Modal } from "./primitives";
import { MoreMenu } from "./MoreMenu";
import { Icon } from "./Icon";

/**
 * CHANGED: reminders / checklist building blocks — the quick-add box (understands
 * "Follow up with Kevin on the MIS tomorrow 5pm"), a reminder row, the Today card, and the
 * due-time alerts.
 */

export function dueLabel(r: Reminder, today: ISODate = todayISO()): { text: string; tone: "" | "late" | "today" } {
  if (!r.due) return { text: "", tone: "" };
  const t = r.time ? ` · ${fmtTime(r.time)}` : "";
  if (r.due < today) { const n = diffDays(today, r.due); return { text: `${n === 1 ? "Yesterday" : `${n} days late`}${t}`, tone: "late" }; }
  if (r.due === today) return { text: `Today${t}`, tone: "today" };
  if (r.due === addDays(today, 1)) return { text: `Tomorrow${t}`, tone: "" };
  const d = fromISO(r.due);
  return { text: `${diffDays(r.due, today) <= 6 ? d.toLocaleDateString("en-IN", { weekday: "short" }) : formatDayMonth(r.due)}${t}`, tone: "" };
}

/** Next Monday (or a week today). */
const nextMonday = (today: ISODate) => { let d = addDays(today, 1); while (fromISO(d).getDay() !== 1) d = addDays(d, 1); return d; };

export function ReminderAdd({ compact, autoFocus, focusKey }: { compact?: boolean; autoFocus?: boolean; focusKey?: number }) {
  const { data, upsertReminder } = useData();
  const ui = useUI();
  const people = useMemo(() => knownPeople(data), [data]);
  const [text, setText] = useState("");
  const [person, setPerson] = useState("");
  const [due, setDue] = useState("");
  const [time, setTime] = useState("");
  const [touched, setTouched] = useState<{ person?: boolean; due?: boolean; time?: boolean }>({});
  // CHANGED (Deal Desk): give it to a teammate — it becomes their action item and they're notified.
  const team = useTeam();
  const [assignee, setAssignee] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [bulk, setBulk] = useState<string | null>(null);
  useEffect(() => { if (focusKey) input.current?.focus(); }, [focusKey]);
  // CHANGED: pasting several lines opens the list importer instead of squashing them into one reminder.
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const t = e.clipboardData.getData("text/plain");
    if (t.split(/\r?\n/).filter((l) => l.trim()).length >= 2) { e.preventDefault(); setBulk(t); }
  };
  const parsed = useMemo(() => parseReminder(text, people), [text, people]);
  // Fields follow what you type until you change them yourself.
  useEffect(() => {
    if (!touched.person) setPerson(parsed.person ?? "");
    if (!touched.due) setDue(parsed.due ?? "");
    if (!touched.time) setTime(parsed.time ?? "");
  }, [parsed.person, parsed.due, parsed.time]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!text.trim()) return;
    const now = new Date().toISOString();
    const r: Reminder = { id: uid("r"), text: parsed.text || text.trim(), person: person.trim() || undefined, due: due || (time ? todayISO() : undefined), time: time || undefined, ...(assignee && assignee !== team.me.id ? { assigneeId: assignee } : {}), createdAt: now, updatedAt: now };
    setText(""); setPerson(""); setDue(""); setTime(""); setTouched({}); setAssignee("");
    await upsertReminder(r);
    if (r.time && notificationsSupported() && Notification.permission === "default") void Notification.requestPermission();
    ui.toast(r.assigneeId ? `Given to ${team.nameOf(r.assigneeId)}${r.due ? ` · ${dueLabel(r).text}` : ""} — they'll be notified` : `Added${r.due ? ` · ${dueLabel(r).text}` : ""}`);
    input.current?.focus();
  };
  return (
    <form className={`rm-add ${compact ? "compact" : ""}`} onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <div className="rm-add-main">
        <Icon name="plus" size={15} />
        <input ref={input} id={compact ? "rm-quick" : "rm-new"} className="rm-add-input" value={text} autoFocus={autoFocus} onChange={(e) => setText(e.target.value)} onPaste={onPaste} aria-label="New reminder"
          placeholder={compact ? "Add a reminder — e.g. Ask Reshma for the IC deck Friday" : "e.g. Follow up with Kevin on the Kiranaflow MIS tomorrow 5pm"} />
        <button type="submit" className="btn primary sm" disabled={!text.trim()}>Add</button>
      </div>
      {bulk !== null && <BulkAddModal initial={bulk} onClose={() => setBulk(null)} />}
      {(text.trim() || !compact) && (
        <div className="rm-add-fields">
          {/* CHANGED (Deal Desk): pick the person from a list (teammates and people you've used before). */}
          <label className="rm-field"><Icon name="user" size={13} />
            <PersonSelect value={person} people={people} onChange={(v) => { setTouched((t) => ({ ...t, person: true })); setPerson(v); }} />
          </label>
          <label className="rm-field rm-assign"><Icon name="flag" size={13} />
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assign to">
              <option value="">For me</option>{team.members.filter((m) => m.id !== team.me.id).map((m) => <option key={m.id} value={m.id}>Assign to {m.name}</option>)}
            </select>
          </label>
          <label className="rm-field"><Icon name="calendar" size={13} />
            <input type="date" value={due} onChange={(e) => { setTouched((t) => ({ ...t, due: true })); setDue(e.target.value); }} aria-label="Due date" />
          </label>
          <label className="rm-field"><Icon name="clock" size={13} />
            <input type="time" value={time} onChange={(e) => { setTouched((t) => ({ ...t, time: true })); setTime(e.target.value); }} aria-label="Remind at" />
          </label>
          {!compact && <span className="rm-hint">Type naturally — names, “tomorrow”, “Friday”, “5pm” are picked up · paste a list to add many at once</span>}
          <datalist id="rm-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
      )}
    </form>
  );
}

export function ReminderRow({ r, showPerson = true }: { r: Reminder; showPerson?: boolean }) {
  const { data, upsertReminder, deleteReminder } = useData();
  const ui = useUI();
  const team = useTeam();
  const fromOther = r.assigneeId === team.me.id && r.createdBy && r.createdBy !== team.me.id;
  const toOther = r.assigneeId && r.assigneeId !== team.me.id;
  const nudge = async () => { await upsertReminder({ ...r, nudgedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }); ui.toast(`${team.nameOf(r.assigneeId)} has been reminded`); };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(r);
  const today = todayISO();
  const dl = dueLabel(r, today);
  const save = (p: Partial<Reminder>) => upsertReminder({ ...r, ...p, updatedAt: new Date().toISOString() });
  const toggle = async () => {
    const done = !r.done;
    await save({ done, doneAt: done ? new Date().toISOString() : "" });
    if (done) ui.toast("Done ✓", { action: { label: "Undo", run: () => void save({ done: false, doneAt: "" }) } });
  };
  const remove = async () => { await deleteReminder(r.id); ui.toast("Reminder deleted", { action: { label: "Undo", run: () => void upsertReminder(r) } }); };
  const snooze = (due: ISODate | "", label: string) => { void save({ due: due || "", time: due ? r.time : "", notifiedAt: "" }); ui.toast(`Moved to ${label}`); };
  const company = r.companyId ? data.companies[r.companyId] : undefined;

  if (editing) {
    const commit = () => { if (!draft.text.trim()) return; void save({ text: draft.text.trim(), person: draft.person?.trim() || "", due: draft.due || "", time: draft.time || "", notifiedAt: draft.time !== r.time || draft.due !== r.due ? "" : r.notifiedAt }); setEditing(false); };
    return (
      <form className="rm-row editing" onSubmit={(e) => { e.preventDefault(); commit(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(false); } }}>
        <input className="input sm rm-edit-text" autoFocus value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} aria-label="Reminder" />
        <span className="input sm rm-person-sel"><PersonSelect value={draft.person ?? ""} people={knownPeople(data)} onChange={(v) => setDraft({ ...draft, person: v })} /></span>
        <input className="input sm" type="date" value={draft.due ?? ""} onChange={(e) => setDraft({ ...draft, due: e.target.value })} aria-label="Due date" />
        <input className="input sm" type="time" value={draft.time ?? ""} onChange={(e) => setDraft({ ...draft, time: e.target.value })} aria-label="Time" />
        <button type="button" className="btn ghost sm" onClick={() => setEditing(false)}>Cancel</button>
        <button type="submit" className="btn primary sm">Save</button>
      </form>
    );
  }
  return (
    <div className={`rm-row ${r.done ? "done" : ""} ${dl.tone}`}>
      <Check on={!!r.done} onClick={() => void toggle()} label={r.done ? `Mark “${r.text}” not done` : `Mark “${r.text}” done`} />
      <button className="rm-text linklike" onClick={() => { setDraft(r); setEditing(true); }} title="Edit">{r.text}</button>
      <span className="rm-meta">
        {toOther && <span className="rm-assignee" title={`Assigned to ${team.nameOf(r.assigneeId)}`}>→ {team.nameOf(r.assigneeId)}</span>}
        {fromOther && <span className="rm-from">from {team.nameOf(r.createdBy)}</span>}
        {r.nudgedAt && !r.done && (toOther || fromOther) && <span className="rm-nudged" title={`Reminded ${new Date(r.nudgedAt).toLocaleString("en-IN")}`}><Icon name="bell" size={11} />reminded</span>}
        {showPerson && r.person && <span className="rm-person"><PersonDot name={r.person} size={18} />{r.person}</span>}
        {company && <span className="rm-co">{company.name}</span>}
        {dl.text && <span className={`rm-due ${dl.tone}`}>{r.time && !r.done && <Icon name="bell" size={11} />}{dl.text}</span>}
        {r.done && r.doneAt && <span className="rm-due">Done {formatDayMonth(r.doneAt.slice(0, 10))}</span>}
      </span>
      <MoreMenu label={`Reminder actions for ${r.text}`} items={[
        { label: "Edit", icon: "edit", onClick: () => { setDraft(r); setEditing(true); } },
        ...(toOther && !r.done ? [{ label: `Remind ${team.nameOf(r.assigneeId)} now`, icon: "bell", onClick: () => void nudge() }] : []),
        ...(!r.done ? [{ section: "Assign to" }, ...team.members.filter((m) => m.id !== (r.assigneeId ?? r.createdBy ?? team.me.id)).map((m) => ({ label: m.id === team.me.id ? "Me" : m.name, icon: "user", onClick: () => { void upsertReminder({ ...r, assigneeId: m.id === (r.createdBy ?? team.me.id) ? "" : m.id, nudgedAt: "", updatedAt: new Date().toISOString() }); ui.toast(m.id === team.me.id ? "Taken back" : `Given to ${m.name}`); } }))] : []),
        ...(!r.done ? [
          { section: "Move to" },
          { label: "Today", icon: "calendar", onClick: () => snooze(today, "today") },
          { label: "Tomorrow", icon: "calendar", onClick: () => snooze(addDays(today, 1), "tomorrow") },
          { label: "Next Monday", icon: "calendar", onClick: () => snooze(nextMonday(today), "next Monday") },
          { label: "No date", icon: "calendar", onClick: () => snooze("", "no date") },
        ] : []),
        { label: "Delete", icon: "trash", danger: true, onClick: () => void remove() },
      ]} />
    </div>
  );
}

/** Today page: what's due now + quick add. */
export function ChecklistCard() {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const due = useMemo(() => dueNow(data, today), [data, today]);
  const upcoming = useMemo(() => Object.values(data.reminders ?? {}).filter((r) => isMine(r) && !r.done && (!r.due || r.due > today)).length, [data, today]);
  const doneToday = useMemo(() => Object.values(data.reminders ?? {}).filter((r) => isMine(r) && r.done && r.doneAt?.slice(0, 10) === today).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")).slice(0, 3), [data, today]);
  return (
    <div className="card rm-card" id="checklist">
      <div className="card-head">
        <h2><Icon name="bell" size={15} />My action items {due.length > 0 && <span className="badge brand" style={{ marginLeft: 6 }}>{due.length}</span>}</h2>
        <button className="btn ghost sm" onClick={() => ui.navigate({ page: "reminders" })}>All action items<Icon name="right" size={13} /></button>
      </div>
      <div className="card-body" style={{ paddingTop: 4 }}>
        <ReminderAdd compact />
        {due.length === 0 && doneToday.length === 0 && <div className="rm-empty">{upcoming ? `Nothing due today · ${upcoming} coming up` : "Nothing on your list. Add people to chase or things to do."}</div>}
        <div className="rm-list">
          {due.slice(0, 8).map((r) => <ReminderRow key={r.id} r={r} />)}
          {doneToday.map((r) => <ReminderRow key={r.id} r={r} />)}
        </div>
        {due.length > 8 && <button className="btn ghost sm" onClick={() => ui.navigate({ page: "reminders" })}>+{due.length - 8} more</button>}
      </div>
    </div>
  );
}

/** Shell: at a reminder's time, a toast (and a notification if allowed). */
export function useReminderAlerts() {
  const { data, upsertReminder } = useData();
  const ui = useUI();
  const ref = useRef(data);
  ref.current = data;
  useEffect(() => {
    const check = () => {
      const now = new Date();
      const today = todayISO();
      const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      for (const r of Object.values(ref.current.reminders ?? {})) {
        if (r.done || !r.time || !r.due || r.notifiedAt || !isMine(r)) continue;
        if (r.due > today || (r.due === today && r.time > hm)) continue;
        if (r.due < addDays(today, -1)) continue; // don't ping for long-past ones
        const stamp = new Date().toISOString();
        void upsertReminder({ ...r, notifiedAt: stamp, updatedAt: stamp });
        const who = r.person ? ` (${r.person})` : "";
        void showNotification(`Reminder${who}`, r.text, "reminder-" + r.id, "/#reminders");
        ui.toast(`⏰ ${r.text}${who}`, { ms: 20000, action: { label: "Done", run: () => void upsertReminder({ ...r, notifiedAt: stamp, done: true, doneAt: new Date().toISOString(), updatedAt: new Date().toISOString() }) } });
      }
    };
    check();
    const t = window.setInterval(check, 30_000);
    return () => window.clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export { sortReminders, BUCKETS, bucketOfReminder };

/** CHANGED: paste a whole list (numbered, bulleted or plain lines) → one reminder each, checked in a preview first. */
export function BulkAddModal({ initial = "", onClose }: { initial?: string; onClose: () => void }) {
  const { data, upsertReminder, deleteReminder } = useData();
  const ui = useUI();
  const [raw, setRaw] = useState(initial);
  const [rows, setRows] = useState<BulkRow[]>(() => (initial ? parseList(initial, data) : []));
  const [allDue, setAllDue] = useState("");
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => knownPeople(data), [data]);
  const companies = useMemo(() => Object.values(data.companies).sort((a, b) => a.name.localeCompare(b.name)), [data.companies]);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } const t = window.setTimeout(() => setRows(parseList(raw, data)), 200); return () => window.clearTimeout(t); }, [raw]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (id: string, p: Partial<BulkRow>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const chosen = rows.filter((r) => r.on && r.text.trim());
  const today = todayISO();
  const add = async () => {
    setBusy(true);
    const now = new Date().toISOString();
    const made: Reminder[] = chosen.map((r, i) => ({
      id: uid("r"), text: r.text.trim(), person: r.person?.trim() || undefined, due: r.due || allDue || undefined, time: r.time || undefined,
      companyId: r.companyId, createdAt: new Date(Date.parse(now) + i).toISOString(), updatedAt: now,
    }));
    try {
      for (const r of made) await upsertReminder(r);
      onClose();
      ui.toast(`Added ${made.length} reminders`, { ms: 6000, action: { label: "Undo", run: () => made.forEach((r) => void deleteReminder(r.id)) } });
    } finally { setBusy(false); }
  };
  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="paste" size={16} />Add a list of reminders</span>} onClose={onClose} footer={<>
      <label className="rm-alldue">Reminders without a date:
        <select className="input sm" value={allDue} onChange={(e) => setAllDue(e.target.value)} aria-label="Default due date">
          <option value="">No date</option><option value={today}>Today</option><option value={addDays(today, 1)}>Tomorrow</option><option value={nextMonday(today)}>Next Monday</option>
        </select>
      </label>
      <span style={{ flex: 1 }} />
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!chosen.length || busy} onClick={() => void add()}><Icon name="check" size={14} />{busy ? "Adding…" : `Add ${chosen.length} reminder${chosen.length === 1 ? "" : "s"}`}</button>
    </>}>
      {rows.length === 0 ? (
        <>
          <label className="field-label" htmlFor="rm-bulk">Paste your list — one reminder per line (numbers and bullets are removed)</label>
          <textarea id="rm-bulk" className="input rm-bulk-raw" autoFocus value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={"1. Text Cyran AI\n2. Follow up with Sumitra (Black Mass Energies)\n3. Call Rishav (Thursday)"} />
        </>
      ) : (
        <>
          <div className="rm-bulk-head">
            <span><b>{rows.length}</b> reminders found · people, dates and companies picked up — fix anything before adding</span>
            <button className="btn ghost sm" onClick={() => { setRows([]); }}>Edit pasted text</button>
          </div>
          <div className="rm-bulk-list">
            <datalist id="rm-bulk-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
            {rows.map((r, i) => (
              <div key={r.id} className={`rm-bulk-row ${r.on ? "" : "off"}`}>
                <Check on={r.on} onClick={() => set(r.id, { on: !r.on })} label={`Include reminder ${i + 1}`} />
                <span className="rm-bulk-n num">{i + 1}</span>
                <input className="input sm rm-bulk-text" value={r.text} onChange={(e) => set(r.id, { text: e.target.value })} aria-label={`Reminder ${i + 1}`} />
                <input className="input sm" list="rm-bulk-people" value={r.person ?? ""} onChange={(e) => set(r.id, { person: e.target.value })} placeholder="Person" aria-label={`Person for reminder ${i + 1}`} />
                <select className="input sm" value={r.companyId ?? ""} onChange={(e) => set(r.id, { companyId: e.target.value || undefined })} aria-label={`Company for reminder ${i + 1}`}>
                  <option value="">No company</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input className="input sm" type="date" value={r.due ?? ""} onChange={(e) => set(r.id, { due: e.target.value || undefined })} aria-label={`Due date for reminder ${i + 1}`} />
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

/** CHANGED (Deal Desk): a dropdown of people — teammates first, then everyone used before — with "Someone else…" for a new name. */
export function PersonSelect({ value, people, onChange }: { value: string; people: string[]; onChange: (v: string) => void }) {
  const [typing, setTyping] = useState(false);
  const opts = [...new Set([...people, ...(value ? [value] : [])])];
  if (typing) {
    return (
      <span className="rm-person-new">
        <input autoFocus value={value} onChange={(e) => onChange(e.target.value)} placeholder="Name" aria-label="Person" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setTyping(false); } }} />
        <button type="button" className="icon-btn" aria-label="Back to the list" onClick={() => setTyping(false)}><Icon name="x" size={12} /></button>
      </span>
    );
  }
  return (
    <select value={value} aria-label="Person" onChange={(e) => { if (e.target.value === "__new") { onChange(""); setTyping(true); } else onChange(e.target.value); }}>
      <option value="">No one</option>
      {opts.map((p) => <option key={p} value={p}>{p}</option>)}
      <option value="__new">Someone else…</option>
    </select>
  );
}
