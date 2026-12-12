import { useMemo, useState } from "react";
import type { Reminder } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { BUCKETS, bucketOfReminder, knownPeople, sortReminders } from "../logic/reminders";
import { BulkAddModal, ReminderAdd, ReminderRow } from "../ui/ReminderBits";
import { CompanyAvatar, EmptyState, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import { todayISO } from "../lib/dates";
import { isMine } from "../logic/reminders";
import { useTeam } from "../team/TeamGate";

/**
 * CHANGED: Reminders — a personal checklist for things that aren't about a company:
 * "Follow up with Kevin on the MIS", "Ask Reshma for the IC deck Friday". Grouped by when
 * they're due or by person; alerts at the set time.
 */
type View = "date" | "person";
/** CHANGED (Deal Desk): whose items — yours, ones you gave to others, or every open item on the team. */
type Scope = "mine" | "given" | "team";

export function RemindersPage() {
  const { data, deleteReminder, upsertReminder } = useData();
  const ui = useUI();
  const today = todayISO();
  const [view, setView] = useState<View>("date");
  const [who, setWho] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const team = useTeam();
  const [scope, setScope] = useState<Scope>("mine");
  const everything = useMemo(() => Object.values(data.reminders ?? {}), [data.reminders]);
  const inScope = (r: Reminder) => scope === "mine" ? isMine(r, team.me.id) : scope === "given" ? !!r.assigneeId && r.assigneeId !== team.me.id && r.createdBy === team.me.id : !!r.assigneeId || !!r.shared;
  const all = useMemo(() => everything.filter(inScope), [everything, scope, team.me.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const givenOpen = everything.filter((r) => !r.done && r.assigneeId && r.assigneeId !== team.me.id && r.createdBy === team.me.id).length;
  const teamOpen = everything.filter((r) => !r.done && (r.assigneeId || r.shared)).length;
  const mineOpen = everything.filter((r) => !r.done && isMine(r, team.me.id)).length;
  const people = useMemo(() => knownPeople(data).filter((p) => all.some((r) => !r.done && r.person?.toLowerCase() === p.toLowerCase())), [data, all]);
  const open = all.filter((r) => !r.done && (!who || r.person?.toLowerCase() === who.toLowerCase())).sort(sortReminders);
  const done = all.filter((r) => r.done && (!who || r.person?.toLowerCase() === who.toLowerCase())).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  const overdue = open.filter((r) => r.due && r.due < today).length;
  const dueToday = open.filter((r) => r.due === today).length;
  const countFor = (p: string) => all.filter((r) => !r.done && r.person?.toLowerCase() === p.toLowerCase()).length;

  const clearDone = async () => {
    const gone = done;
    for (const r of gone) await deleteReminder(r.id);
    ui.toast(`Cleared ${gone.length} completed`, { action: { label: "Undo", run: () => gone.forEach((r) => void upsertReminder(r)) } });
  };

  // In "Assigned by me" and "Team", By person means who the item is given to.
  const pk = (r: Reminder) => (scope === "mine" ? r.person?.trim() || "" : team.nameOf(r.assigneeId || r.createdBy));
  const groups: { key: string; label: string; items: Reminder[]; tone?: string; avatar?: boolean }[] = view === "date"
    ? BUCKETS.map((b) => ({ key: b.key, label: b.label, items: open.filter((r) => bucketOfReminder(r, today) === b.key), tone: b.key })).filter((g) => g.items.length)
    : [...new Set(open.map(pk))].sort((a, b) => (a ? (b ? a.localeCompare(b) : -1) : 1))
        .map((p) => ({ key: p || "_none", label: p || "Just me", items: open.filter((r) => pk(r) === p), avatar: !!p }));

  return (
    <div className="rm-page">
      <div className="page-head">
        <div>
          <h1>Action items</h1>
          <p className="sub">{scope === "mine" ? "Your action items and reminders." : scope === "given" ? "Items you've given to teammates — use Remind to nudge them." : "Every open item given to someone on the team."} {open.length ? <><b>{open.length}</b> open{overdue ? <> · <span className="rm-late-txt">{overdue} overdue</span></> : null}{dueToday ? ` · ${dueToday} today` : ""}</> : "All clear."}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setBulkOpen(true)} title="Paste many reminders at once — one per line"><Icon name="paste" size={14} />Paste a list</button>
          <Segmented<View> value={view} onChange={setView} options={[{ value: "date", label: "By date" }, { value: "person", label: "By person" }]} />
        </div>
      </div>

      <div className="rm-scope" role="tablist" aria-label="Whose action items">
        {([["mine", "Mine", mineOpen], ["given", "Assigned by me", givenOpen], ["team", "Team", teamOpen]] as const).map(([k, l, n]) => (
          <button key={k} role="tab" aria-selected={scope === k} className={scope === k ? "on" : ""} onClick={() => { setScope(k); setWho(null); }}>{l}<span className="num">{n}</span></button>
        ))}
      </div>
      <div className="card rm-add-card"><ReminderAdd autoFocus focusKey={ui.route.nonce} /></div>
      {bulkOpen && <BulkAddModal onClose={() => setBulkOpen(false)} />}

      {people.length > 0 && (
        <div className="chips rm-people" role="group" aria-label="Filter by person">
          <button className={`chip ${!who ? "on" : ""}`} onClick={() => setWho(null)}>Everyone <span className="num">{all.filter((r) => !r.done).length}</span></button>
          {people.map((p) => (
            <button key={p} className={`chip rm-chip ${who === p ? "on" : ""}`} onClick={() => setWho(who === p ? null : p)}>
              <CompanyAvatar name={p} size="sm" />{p} <span className="num">{countFor(p)}</span>
            </button>
          ))}
        </div>
      )}

      {open.length === 0 && (
        <EmptyState icon="bell" title={who ? `Nothing open with ${who}` : "Nothing on your list"}>
          Add things like “Follow up with Kevin on the Kiranaflow MIS tomorrow 5pm” — the person, day and time are picked up as you type.
        </EmptyState>
      )}

      <div className="rm-groups">
        {groups.map((g) => (
          <section key={g.key} className={`card rm-group t-${g.tone ?? ""}`} aria-label={g.label}>
            <div className="rm-group-head">
              {g.avatar ? <CompanyAvatar name={g.label} size="sm" /> : <Icon name={g.tone === "overdue" ? "info" : g.key === "_none" ? "check" : "calendar"} size={14} />}
              <span>{g.label}</span><span className="num faint">{g.items.length}</span>
            </div>
            <div className="rm-list">{g.items.map((r) => <ReminderRow key={r.id} r={r} showPerson={view === "date"} />)}</div>
          </section>
        ))}
      </div>

      {done.length > 0 && (
        <div className="rm-done">
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost sm" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}><Icon name={showDone ? "down" : "right"} size={13} />Completed · {done.length}</button>
            {showDone && <button className="btn ghost sm" onClick={() => void clearDone()}>Clear completed</button>}
          </div>
          {showDone && <div className="card rm-group"><div className="rm-list">{done.slice(0, 100).map((r) => <ReminderRow key={r.id} r={r} />)}</div></div>}
        </div>
      )}
    </div>
  );
}
