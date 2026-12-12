import { AwayTracker, awayRange } from "../ui/AwayBits";
import { AWAY_KINDS, AWAY_META, awayMap } from "../logic/away";
import { useMemo, useState } from "react";
import type { CountKind } from "../domain/types";
import { COUNT_KINDS, KIND_META } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { countsForLog, eventsForLog, logHasContent } from "../logic/selectors";
import { DAY_LABELS, addDays, addMonths, endOfMonth, formatLong, fromISO, monthYear, startOfMonth, startOfWeek, todayISO, weekdayLong } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { EmptyState, KindDot } from "../ui/primitives";
import { KpiDrawer } from "./Dashboard";
import { WeekMeetings } from "../ui/CalendarPanel";

export function CalendarPage() {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const [month, setMonth] = useState(startOfMonth(today));
  const [sel, setSel] = useState(today);
  const [drawer, setDrawer] = useState<CountKind | null>(null);

  const first = startOfWeek(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const lastRowNeeded = days.findIndex((d) => d > endOfMonth(month));
  const cells = lastRowNeeded > 35 || lastRowNeeded === -1 ? days : days.slice(0, 35);
  const workingDays = data.settings.workingDays;
  const monthLogged = Object.values(data.logs).filter((l) => l.date.startsWith(month.slice(0, 7)) && logHasContent(l)).length;

  const away = useMemo(() => awayMap(data), [data]); // CHANGED: leave / trips on the grid
  const selAway = away.get(sel);
  const log = data.logs[sel];
  const c = countsForLog(log);
  const evs = log ? eventsForLog(data, log) : [];
  const companies = [...new Set(evs.filter((e) => e.companyName).map((e) => e.companyName!))];

  return (
    <div>
      <div className="page-head">
        <div><h1>Calendar</h1><div className="sub">{monthLogged} {monthLogged === 1 ? "day" : "days"} logged in {monthYear(month)}</div></div>
        <div className="legend">{COUNT_KINDS.map((k) => <span key={k}><KindDot kind={k} />{KIND_META[k].short}</span>)}{AWAY_KINDS.map((k) => <span key={k}><span className={`away-sw ak-${k}`} />{AWAY_META[k].short}</span>)}</div>
      </div>
      <div style={{ marginBottom: 16 }}><WeekMeetings mode="week" /></div>
      <div className="cal-wrap">
        <div className="card cal">
          <div className="cal-head">
            <button className="icon-btn bordered" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><Icon name="left" /></button>
            <h2>{monthYear(month)}</h2>
            <div className="row" style={{ gap: 6 }}>
              {month !== startOfMonth(today) && <button className="btn sm" onClick={() => { setMonth(startOfMonth(today)); setSel(today); }}>Today</button>}
              <button className="icon-btn bordered" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}><Icon name="right" /></button>
            </div>
          </div>
          <div className="cal-grid">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="cal-dow">{DAY_LABELS[d]}</div>)}
            {cells.map((d) => {
              const l = data.logs[d];
              const has = logHasContent(l);
              const cc = countsForLog(l);
              const total = cc.calls + cc.ics + cc.outreach + cc.preIc + cc.postIc + cc.otherTotal;
              const aw = away.get(d);
              const cls = ["cal-day", aw && `away ak-${aw.kind}`, d.slice(0, 7) !== month.slice(0, 7) && "out", !workingDays.includes(fromISO(d).getDay()) && "weekend", has && "logged", d === today && "today", d === sel && "sel"].filter(Boolean).join(" ");
              return (
                <button key={d} className={cls} onClick={() => { setSel(d); if (d.slice(0, 7) !== month.slice(0, 7)) setMonth(startOfMonth(d)); }}
                  onDoubleClick={() => ui.navigate({ page: "log", date: d })} aria-label={`${formatLong(d)}${aw ? `, ${AWAY_META[aw.kind].label}` : ""}${has ? `, ${total} activities logged` : ""}`} aria-pressed={d === sel}>
                  <span className="n">{fromISO(d).getDate()}</span>
                  {aw && <span className="cal-away" title={aw.reason ?? AWAY_META[aw.kind].label}><Icon name={AWAY_META[aw.kind].icon} size={11} />{AWAY_META[aw.kind].short}</span>}
                  {has && (
                    <>
                      <span className="dots">{COUNT_KINDS.filter((k) => cc[k] > 0).map((k) => <KindDot key={k} kind={k} />)}</span>
                      <span className="tot">{total} {total === 1 ? "item" : "items"}</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div><div className="eyebrow">{sel === today ? "Today" : weekdayLong(sel)}</div><h2 style={{ fontSize: 17, marginTop: 2 }}>{formatLong(sel)}</h2></div>
          </div>
          <div className="card-body">
            {selAway && <div className={`away-banner ak-${selAway.kind}`} style={{ marginBottom: 12 }}><Icon name={AWAY_META[selAway.kind].icon} size={16} /><div style={{ minWidth: 0 }}><b>{AWAY_META[selAway.kind].label}</b> · {awayRange(selAway)}{selAway.reason && <div className="away-reason">{selAway.reason}</div>}</div></div>}
            {!logHasContent(log) ? (
              <EmptyState icon="calendar" title="Nothing logged" action={<button className="btn soft" onClick={() => ui.navigate({ page: "log", date: sel })}><Icon name="plus" size={14} />Log this day</button>} />
            ) : (
              <div className="stack">
                <div className="summary-list">
                  {COUNT_KINDS.map((k) => (
                    <button key={k} className="summary-row linklike" style={{ width: "100%" }} disabled={!c[k]} onClick={() => setDrawer(k)}>
                      <span className={`lbl k-${k}`}><span className="kind-dot" />{KIND_META[k].label}</span><b>{c[k]}</b>
                    </button>
                  ))}
                  <div className="summary-row"><span className="lbl k-other"><span className="kind-dot" />Other tasks</span><b>{c.otherTotal}</b></div>
                </div>
                {companies.length > 0 && (
                  <div>
                    <div className="field-label" style={{ marginBottom: 6 }}>Companies</div>
                    <div className="faint" style={{ fontSize: 13, color: "var(--text-2)" }}>{companies.slice(0, 12).join(", ")}{companies.length > 12 ? ` +${companies.length - 12} more` : ""}</div>
                  </div>
                )}
                {log?.keyWork && <div><div className="field-label" style={{ marginBottom: 4 }}>Key work</div><div style={{ fontSize: 13.5, whiteSpace: "pre-wrap" }}>{log.keyWork}</div></div>}
                <button className="btn primary" onClick={() => ui.navigate({ page: "log", date: sel })}><Icon name="edit" size={14} />Open &amp; edit this day</button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div style={{ marginTop: 16 }}><AwayTracker /></div>
      {drawer && <KpiDrawer kind={drawer} date={sel} onClose={() => setDrawer(null)} />}
    </div>
  );
}
