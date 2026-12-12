import { useMemo, useState } from "react";
import type { Followup, ISODate } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { FOCUS_META, focusQueue, type FocusItem } from "../logic/focus";
import { addDays, formatLong, nextWorkingDay, nowTime, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { CompanyAvatar, EmptyState, Pill } from "../ui/primitives";
import { MessageComposer } from "../ui/MessageComposer";
import { Icon } from "../ui/Icon";
import { IS_WEB } from "../data/web";

const SNOOZE_KEY = "vcworklog.snooze";
const DONE_KEY = "vcworklog.focusDone";
function readJSON<T>(k: string, fallback: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
function writeJSON(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

/** "What should I do next?" — one ranked queue built from follow-ups, pipeline, outreach and notes. */
export function FocusPage() {
  const { data, upsertFollowup, appendToLog } = useData();
  const ui = useUI();
  const today = todayISO();
  const [snoozed, setSnoozed] = useState<Record<string, ISODate>>(() => readJSON(SNOOZE_KEY, {}));
  const [done, setDone] = useState<{ date: string; n: number }>(() => { const d = readJSON(DONE_KEY, { date: today, n: 0 }); return d.date === today ? d : { date: today, n: 0 }; });
  const [open, setOpen] = useState<string | null>(null);
  const queue = useMemo(() => focusQueue(data, snoozed, today, undefined, { backupReminder: IS_WEB }), [data, snoozed, today]);
  const next = nextWorkingDay(today, data.settings.workingDays);

  const cleared = () => { const v = { date: today, n: done.n + 1 }; setDone(v); writeJSON(DONE_KEY, v); };
  const snooze = (it: FocusItem, days: number) => {
    const v = { ...snoozed, [it.id]: addDays(today, days) }; setSnoozed(v); writeJSON(SNOOZE_KEY, v);
    ui.toast(`Hidden until ${days === 1 ? "tomorrow" : formatLong(addDays(today, days)).split(",")[0]}`);
  };
  const completeFu = async (f: Followup) => {
    const now = new Date().toISOString();
    await upsertFollowup({ ...f, status: "completed", completedAt: now, updatedAt: now }); cleared(); ui.toast("Done ✓");
  };
  const pushFu = async (f: Followup) => { await upsertFollowup({ ...f, dueDate: next, updatedAt: new Date().toISOString() }); ui.toast("Moved to next working day"); };
  const addFu = async (it: FocusItem, task: string) => {
    const now = new Date().toISOString();
    await upsertFollowup({ id: uid("f"), companyId: it.companyId, task, dueDate: next, priority: "medium", status: "pending", sourceDate: today, createdAt: now, updatedAt: now });
    cleared(); ui.toast("Follow-up added for next working day");
  };
  const logNudge = async (it: FocusItem) => {
    const c = it.companyId && data.companies[it.companyId];
    if (!c) return;
    const now = new Date().toISOString();
    const e = { id: uid("e"), companyId: c.id, channel: "email" as const, status: "followup" as const, time: nowTime(), notes: "Follow-up nudge", createdAt: now, updatedAt: now };
    await appendToLog(today, (l) => ({ ...l, outreach: [...l.outreach, e] }), []);
    setOpen(null); snooze(it, 5); cleared(); ui.toast(`Nudge to ${c.name} logged`);
  };

  const top = queue.slice(0, 3);
  const rest = queue.slice(3);
  return (
    <div className="focus-page">
      <div className="page-head">
        <div>
          <h1>Focus</h1>
          <div className="sub">{queue.length ? `${queue.length} ${queue.length === 1 ? "thing needs" : "things need"} you, most important first.` : "Nothing needs you right now."} Built from your follow-ups, pipeline, outreach and notes.</div>
        </div>
        <div className="focus-score"><b className="num">{done.n}</b><span>cleared today</span></div>
      </div>

      {queue.length === 0 ? (
        <div className="card"><EmptyState icon="check" title="You’re all caught up" action={<button className="btn soft" onClick={() => window.dispatchEvent(new Event("vcworklog:braindump"))}><Icon name="quick" size={14} />Brain dump today</button>}>No overdue follow-ups, cold deals or unanswered outreach. Nice.</EmptyState></div>
      ) : (
        <>
          <div className="eyebrow" style={{ margin: "4px 0 10px" }}>Do these first</div>
          <div className="focus-top">{top.map((it, i) => item(it, i + 1))}</div>
          {rest.length > 0 && <>
            <div className="eyebrow" style={{ margin: "22px 0 10px" }}>Then</div>
            <div className="focus-list">{rest.map((it) => item(it))}</div>
          </>}
        </>
      )}
    </div>
  );

  function item(it: FocusItem, rank?: number) {
    const m = FOCUS_META[it.kind];
    const c = it.companyId ? data.companies[it.companyId] : undefined;
    const expanded = open === it.id;
    return (
      <article key={it.id} className={`focus-item fk-${it.kind} ${rank ? "top" : ""}`}>
        <div className="focus-row">
          {rank ? <span className="focus-rank num">{rank}</span> : <span className="focus-icon"><Icon name={m.icon} size={15} /></span>}
          {c ? <CompanyAvatar name={c.name} size="sm" /> : it.prospect ? <CompanyAvatar name={it.prospect.company} size="sm" /> : null}
          <div className="focus-main">
            <div className="row wrap" style={{ gap: 6 }}><Pill tone={m.tone}>{m.label}</Pill><b className="focus-title">{it.title}</b></div>
            <div className="focus-why">{it.why}</div>
          </div>
          <div className="focus-actions">
            {it.followup && <>
              <button className="btn primary sm" onClick={() => completeFu(it.followup!)}><Icon name="check" size={13} />Done</button>
              <button className="btn sm" onClick={() => pushFu(it.followup!)}>Push</button>
            </>}
            {it.kind === "cold" && <>
              <button className="btn primary sm" onClick={() => addFu(it, `Check in with ${it.title}`)}><Icon name="flag" size={13} />Follow up</button>
              <button className="btn sm" onClick={() => ui.navigate({ page: "log", open: "calls", prefill: it.title })}>Log call</button>
            </>}
            {it.kind === "nudge" && <button className="btn primary sm" onClick={() => setOpen(expanded ? null : it.id)}><Icon name="mail" size={13} />{expanded ? "Hide" : "Write nudge"}</button>}
            {it.kind === "prospect" && <button className="btn primary sm" onClick={() => ui.navigate({ page: "prospects" })}><Icon name="outreach" size={13} />Reach out</button>}
            {it.kind === "note" && <button className="btn primary sm" onClick={() => ui.navigate({ page: "log", date: it.date })}><Icon name="edit" size={13} />Open note</button>}
            {it.kind === "missed" && <button className="btn primary sm" onClick={() => ui.navigate({ page: "log", date: it.date })}><Icon name="calendar" size={13} />Fill in</button>}
            {it.kind === "backup" && <button className="btn primary sm" onClick={() => ui.navigate({ page: "settings" })}><Icon name="download" size={13} />Go to backup</button>}
            {it.kind === "log" && <button className="btn primary sm" onClick={() => window.dispatchEvent(new Event("vcworklog:braindump"))}><Icon name="quick" size={13} />Brain dump</button>}
            {c && <button className="icon-btn" title="Open company" aria-label={`Open ${c.name}`} onClick={() => ui.navigate({ page: "company", companyId: c.id })}><Icon name="arrow" size={14} /></button>}
            {!it.followup && it.kind !== "log" && <button className="icon-btn" title="Hide for a week" aria-label="Snooze for a week" onClick={() => snooze(it, 7)}><Icon name="clock" size={14} /></button>}
          </div>
        </div>
        {expanded && c && (
          <div className="focus-expand">
            <MessageComposer channel="email" preferId="t-nudge" to={c.email} vars={{ founder: c.founder, company: c.name, sector: c.sector }} />
            <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary sm" onClick={() => logNudge(it)}><Icon name="check" size={13} />I sent it — log the nudge</button></div>
          </div>
        )}
      </article>
    );
  }
}

/** Count for the sidebar badge. */
export function focusCount(data: Parameters<typeof focusQueue>[0]): number {
  const snoozed = readJSON<Record<string, ISODate>>(SNOOZE_KEY, {});
  return focusQueue(data, snoozed, undefined, undefined, { backupReminder: IS_WEB }).filter((i) => i.kind === "overdue" || i.kind === "due" || i.score >= 60).length;
}

/** Compact "Next up" card for the Today page. */
export function NextUpCard() {
  const { data } = useData();
  const ui = useUI();
  const queue = useMemo(() => focusQueue(data, readJSON(SNOOZE_KEY, {}), undefined, undefined, { backupReminder: IS_WEB }), [data]);
  if (!queue.length) return null;
  return (
    <div className="card">
      <div className="card-head"><h2>Next up <span className="badge brand" style={{ marginLeft: 6 }}>{queue.length}</span></h2><button className="btn ghost sm" onClick={() => ui.navigate({ page: "focus" })}>Open Focus<Icon name="right" size={14} /></button></div>
      <div className="card-body" style={{ paddingTop: 6 }}>
        {queue.slice(0, 3).map((it, i) => (
          <button key={it.id} className="nextup-row" onClick={() => ui.navigate({ page: "focus" })}>
            <span className="focus-rank num" style={{ width: 22, height: 22, fontSize: 11.5 }}>{i + 1}</span>
            <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}><b style={{ fontSize: 13 }}>{it.title}</b><span className="faint" style={{ display: "block", fontSize: 12 }}>{it.why}</span></span>
            <Pill tone={FOCUS_META[it.kind].tone} plain>{FOCUS_META[it.kind].label}</Pill>
          </button>
        ))}
      </div>
    </div>
  );
}
