import { useMemo, useState } from "react";
import type { AwayEntry, AwayKind, ISODate } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { AWAY_KINDS, AWAY_META, awayOn, awaySummary, awayWorkingDays } from "../logic/away";
import { eachDay, formatDayMonth, fromISO, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Field, Modal } from "./primitives";
import { Icon } from "./Icon";

export const awayRange = (a: Pick<AwayEntry, "from" | "to">) =>
  a.from === a.to ? formatDayMonth(a.from) : `${formatDayMonth(a.from)} – ${formatDayMonth(a.to)}${a.to.slice(0, 4) !== a.from.slice(0, 4) ? ` ${a.to.slice(0, 4)}` : ""}`;

/** CHANGED: add / edit leave, a holiday or a work trip (single day or range) with a reason. */
export function AwayModal({ initial, date, onClose }: { initial?: AwayEntry; date?: ISODate; onClose: () => void }) {
  const { data, upsertAway, deleteAway } = useData();
  const ui = useUI();
  const [kind, setKind] = useState<AwayKind>(initial?.kind ?? "leave");
  const [from, setFrom] = useState(initial?.from ?? date ?? todayISO());
  const [to, setTo] = useState(initial?.to ?? date ?? todayISO());
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const bad = !from || !to || to < from;
  const days = bad ? 0 : eachDay(from, to).length;
  const working = bad ? 0 : eachDay(from, to).filter((x) => data.settings.workingDays.includes(fromISO(x).getDay())).length;
  const overlap = useMemo(() => bad ? [] : Object.values(data.away ?? {}).filter((a) => a.id !== initial?.id && a.from <= to && from <= a.to), [data.away, from, to, bad, initial?.id]);

  const save = async () => {
    if (bad || busy) return;
    setBusy(true);
    const now = new Date().toISOString();
    try {
      await upsertAway({ id: initial?.id ?? uid("a"), kind, from, to, reason: reason.trim() || undefined, createdAt: initial?.createdAt ?? now, updatedAt: now });
      ui.toast(`${AWAY_META[kind].label} saved · ${awayRange({ from, to })}`);
      onClose();
    } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!initial) return;
    if (!(await ui.confirm({ title: `Remove this ${AWAY_META[initial.kind].label.toLowerCase()}?`, body: `${awayRange(initial)}${initial.reason ? ` — ${initial.reason}` : ""}`, confirmLabel: "Remove", danger: true }))) return;
    await deleteAway(initial.id); ui.toast("Removed"); onClose();
  };

  return (
    <Modal title={initial ? "Edit day off / trip" : "Add leave, holiday or work trip"} onClose={onClose} footer={<>
      {initial && <button className="btn ghost danger-text" style={{ marginRight: "auto" }} onClick={remove}><Icon name="trash" size={14} />Remove</button>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={bad || busy} onClick={save}>{initial ? "Save" : `Add ${AWAY_META[kind].label.toLowerCase()}`}</button>
    </>}>
      <div className="stack">
        <div className="away-kinds" role="radiogroup" aria-label="Type">
          {AWAY_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`away-kind ak-${k} ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>
              <Icon name={AWAY_META[k].icon} size={16} /><span>{AWAY_META[k].label}</span>
            </button>
          ))}
        </div>
        <div className="row wrap" style={{ gap: 12 }}>
          <Field label="From" htmlFor="aw-from"><input id="aw-from" type="date" className="input" value={from} onChange={(e) => { const v = e.target.value; setFrom(v); if (v && (!to || to < v)) setTo(v); }} /></Field>
          <Field label="To" htmlFor="aw-to"><input id="aw-to" type="date" className="input" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <div className="faint" style={{ fontSize: 12.5, marginTop: -4 }}>
          {bad ? "“To” must be on or after “From”." : `${days} ${days === 1 ? "day" : "days"}${working !== days ? ` · ${working} working ${working === 1 ? "day" : "days"}` : ""}`}
          {kind === "trip" ? " · you can still log work on trip days" : " · these days won’t count as missed logs"}
        </div>
        <Field label="Reason" htmlFor="aw-reason">
          <textarea id="aw-reason" className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={kind === "trip" ? "e.g. Bengaluru — founder meetings at Ather, IISc incubator visit" : kind === "holiday" ? "e.g. Diwali" : "e.g. Family function, sick leave"} />
        </Field>
        {overlap.length > 0 && <div className="notice warn"><Icon name="info" /><div>Overlaps {overlap.map((a) => `${AWAY_META[a.kind].label.toLowerCase()} ${awayRange(a)}`).join(", ")}.</div></div>}
      </div>
    </Modal>
  );
}

/** Banner on the Daily Log for a day that falls in leave / a holiday / a trip. */
export function AwayBanner({ date, onEdit }: { date: ISODate; onEdit: (a: AwayEntry) => void }) {
  const { data } = useData();
  const a = awayOn(data, date);
  if (!a) return null;
  return (
    <div className={`away-banner ak-${a.kind}`}>
      <Icon name={AWAY_META[a.kind].icon} size={18} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>{a.kind === "trip" ? "On a work trip" : a.kind === "holiday" ? "Holiday" : "On leave"}</b> · {awayRange(a)}
        {a.reason && <div className="away-reason">{a.reason}</div>}
      </div>
      <button className="btn sm" onClick={() => onEdit(a)}><Icon name="edit" size={13} />Edit</button>
    </div>
  );
}

/** Leave & trips tracker: yearly totals and every entry with its reason. */
export function AwayTracker() {
  const { data } = useData();
  const [year, setYear] = useState(Number(todayISO().slice(0, 4)));
  const [editing, setEditing] = useState<AwayEntry | "new" | null>(null);
  const sum = awaySummary(data, year);
  const list = Object.values(data.away ?? {}).filter((a) => a.from.startsWith(String(year)) || a.to.startsWith(String(year))).sort((a, b) => b.from.localeCompare(a.from));
  const today = todayISO();
  return (
    <div className="card away-tracker">
      <div className="card-head">
        <div><h2>Leave &amp; work trips</h2><div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>Counted in working days</div></div>
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn bordered" aria-label="Previous year" onClick={() => setYear(year - 1)}><Icon name="left" /></button>
          <b className="num" style={{ fontSize: 13.5 }}>{year}</b>
          <button className="icon-btn bordered" aria-label="Next year" onClick={() => setYear(year + 1)}><Icon name="right" /></button>
          <button className="btn primary sm" onClick={() => setEditing("new")}><Icon name="plus" size={13} />Add</button>
        </div>
      </div>
      <div className="card-body" style={{ paddingTop: 4 }}>
        <div className="away-totals">
          {AWAY_KINDS.map((k) => (
            <div key={k} className={`away-total ak-${k}`}><Icon name={AWAY_META[k].icon} size={15} /><b className="num">{sum[k]}</b><span>{AWAY_META[k].label.toLowerCase()} {sum[k] === 1 ? "day" : "days"}</span></div>
          ))}
        </div>
        {list.length === 0 ? <p className="faint" style={{ fontSize: 13, margin: "10px 2px 2px" }}>Nothing in {year} yet. Add leave or a trip from here or from the Daily Log.</p> : (
          <div className="away-list">
            {list.map((a) => {
              const n = awayWorkingDays(data, a);
              const when = a.to < today ? "" : a.from > today ? "upcoming" : "now";
              return (
                <button key={a.id} className="away-row" onClick={() => setEditing(a)}>
                  <span className={`away-pill ak-${a.kind}`}><Icon name={AWAY_META[a.kind].icon} size={12} />{AWAY_META[a.kind].short}</span>
                  <span className="away-dates">{awayRange(a)}{when && <span className={`away-when ${when}`}>{when === "now" ? "Now" : "Upcoming"}</span>}</span>
                  <span className="away-why">{a.reason || <span className="faint">No reason added</span>}</span>
                  <span className="away-n num">{n} {n === 1 ? "day" : "days"}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {editing && <AwayModal initial={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
