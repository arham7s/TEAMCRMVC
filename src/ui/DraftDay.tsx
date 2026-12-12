import { useMemo, useState } from "react";
import type { DailyLog, ISODate } from "../domain/types";
import { hiddenEvents, useCalendarDay } from "../data/calendar";
import { useData, useUI } from "../state/AppState";
import { applyDayDraft, buildDayDraft, type DraftItem } from "../logic/dayDraft";
import { isOffDay } from "../logic/away";
import { formatLong, formatTime, fromISO, todayISO } from "../lib/dates";
import { KIND_META } from "../domain/options";
import { Check, KIND_ICON, Modal, Skeleton } from "./primitives";
import { Icon } from "./Icon";

/**
 * CHANGED: end-of-day auto-log. Shows the day's log drafted from your calendar, evaluations,
 * completed follow-ups and decks; tick what to keep and it's added in one go.
 */

const SOURCE: Record<DraftItem["source"], string> = { calendar: "Calendar", evaluation: "Evaluation", followup: "Follow-up", deck: "Deck", reminder: "Reminder" };

export function useDayDraft(date: ISODate, log?: DailyLog) {
  const { data } = useData();
  const cal = useCalendarDay(date);
  const items = useMemo(() => buildDayDraft(data, date, cal.status === "ready" || cal.events.length ? cal.events : [], { hidden: hiddenEvents(), log }), [data, date, cal.status, cal.events, log]);
  return { items, loading: cal.status === "loading", calOff: cal.status === "off" || cal.status === "error" };
}

export function DraftDayModal({ date = todayISO(), onClose, onApply, log }: { date?: ISODate; onClose: () => void; onApply?: (items: DraftItem[]) => void; log?: DailyLog }) {
  const { data, appendToLog, upsertEval } = useData();
  const ui = useUI();
  const { items, loading, calOff } = useDayDraft(date, log);
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const isOn = (i: DraftItem) => (i.id in off ? !off[i.id] : i.on);
  const chosen = items.filter(isOn).map((i) => ({ ...i, on: true }));
  const label = date === todayISO() ? "today’s" : `${formatLong(date)}’s`;

  const add = async () => {
    if (!chosen.length) return;
    if (onApply) { onApply(chosen); onClose(); return; }
    setBusy(true);
    try {
      const { apply, companies, evalIds } = applyDayDraft(data, chosen);
      await appendToLog(date, apply, companies);
      const now = new Date().toISOString();
      for (const id of evalIds) { const e = data.evals?.[id]; if (e) await upsertEval({ ...e, loggedCall: true, updatedAt: now }); }
      onClose();
      ui.toast(`Added ${chosen.length} ${chosen.length === 1 ? "item" : "items"} to ${label} log`, { action: { label: "Review", run: () => ui.navigate({ page: "log", date }) } });
    } catch (e) { ui.toast((e as Error).message || "Couldn’t add to the log"); }
    finally { setBusy(false); }
  };

  return (
    <Modal title={<span className="row" style={{ gap: 8 }}><Icon name="quick" size={16} />Draft of {label} log</span>} onClose={onClose} footer={<>
      {items.length === 0 && !loading && <button className="btn ghost" onClick={() => { onClose(); window.dispatchEvent(new Event("vcworklog:braindump")); }}>Brain dump instead</button>}
      <span style={{ flex: 1 }} />
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!chosen.length || busy} onClick={add}><Icon name="check" size={14} />{busy ? "Adding…" : `Add ${chosen.length || ""} to log`}</button>
    </>}>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Built from what already happened{calOff ? "" : " — your calendar,"} evaluations, completed follow-ups and decks. Untick anything that isn’t work.</p>
      {loading && <><Skeleton h={44} /><Skeleton h={44} /></>}
      {!loading && items.length === 0 && <div className="dd-empty"><Icon name="check" size={18} /><div><b>Nothing new to add.</b><div className="faint">Everything from {date === todayISO() ? "today" : "that day"} is already in the log{calOff ? " (calendar not connected)" : ""}.</div></div></div>}
      <div className="dd-list">
        {items.map((i) => (
          <label key={i.id} className={`dd-item ${isOn(i) ? "on" : ""} k-${i.kind}`}>
            <Check on={isOn(i)} onClick={() => setOff((o) => ({ ...o, [i.id]: isOn(i) }))} label={`Include ${i.title}`} />
            <span className="dd-icon"><Icon name={KIND_ICON[i.kind]} size={14} /></span>
            <span className="dd-main">
              <span className="dd-title">{i.title}</span>
              <span className="dd-sub">{KIND_META[i.kind].singular} · {i.sub}</span>
            </span>
            <span className="dd-meta">{i.time && <span className="num">{formatTime(i.time)}</span>}<span className="dd-src">{SOURCE[i.source]}</span></span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

/** Today page: from 5 pm on working days, offer the drafted log. */
export function EndOfDayCard() {
  const { data } = useData();
  const today = todayISO();
  const { items } = useDayDraft(today);
  const [open, setOpen] = useState(false);
  const hour = new Date().getHours();
  const working = data.settings.workingDays.includes(fromISO(today).getDay()) && !isOffDay(data, today);
  const on = items.filter((i) => i.on);
  if (hour < 17 || !working || !on.length) return null;
  return (
    <>
      <section className="eod card" aria-label="End of day">
        <span className="eod-icon"><Icon name="quick" size={18} /></span>
        <div className="eod-main">
          <div className="eod-title">Your log for today is drafted</div>
          <div className="eod-sub">{on.length} {on.length === 1 ? "item" : "items"} ready — {[...new Set(on.map((i) => i.title))].slice(0, 3).join(", ")}{on.length > 3 ? "…" : ""}</div>
        </div>
        <button className="btn primary" onClick={() => setOpen(true)}>Review &amp; add</button>
      </section>
      {open && <DraftDayModal onClose={() => setOpen(false)} />}
    </>
  );
}
