import { useStartEvaluation } from "../logic/evals";
import { useState } from "react";
import type { Company, ISODate } from "../domain/types";
import { calendarErrorText, canConnectCalendar, connectCalendar, guessCompany, guessKind, hiddenEvents, setEventHidden, useCalendarDay, useCalendarRange, type CalEvent } from "../data/calendar";
import { addDays, formatDayMonth, formatRange, formatTime, startOfWeek, todayISO, weekdayLong } from "../lib/dates";
import { useData, useUI } from "../state/AppState";
import { Icon } from "./Icon";
import { Skeleton } from "./primitives";
import { PrepButton } from "./PreCallBrief";

/** "From your calendar" strip on the Daily Log: one tap turns a meeting into a call or IC entry. */
export function CalendarPanel({ date, loggedIds, companies, onLog, onLogAll }: {
  date: ISODate;
  loggedIds: Set<string>;
  companies: Company[];
  onLog: (ev: CalEvent, as: "calls" | "ics" | "other", company: string) => void;
  /** CHANGED: add every unlogged meeting in one go. */
  onLogAll?: (items: { ev: CalEvent; as: "calls" | "ics" | "other"; company: string }[]) => void;
}) {
  const cal = useCalendarDay(date);
  const [hidden, setHidden] = useState(() => hiddenEvents());
  const [showHidden, setShowHidden] = useState(false);
  if (cal.status === "off") return null;

  const timed = cal.events.filter((e) => !e.allDay);
  const visible = timed.filter((e) => showHidden || !hidden.has(e.id));
  const hiddenCount = timed.filter((e) => hidden.has(e.id)).length;
  const toggleHide = (id: string) => { setEventHidden(id, !hidden.has(id)); setHidden(hiddenEvents()); };
  const pendingAll = timed.filter((e) => !hidden.has(e.id) && !loggedIds.has(e.id)).map((ev) => ({ ev, as: (guessKind(ev).kind ?? "calls") as "calls" | "ics" | "other", company: guessCompany(ev, companies) }));

  return (
    <section className="section cal-panel" aria-label="Meetings from Google Calendar">
      <div className="section-head">
        <div className="section-title">
          <span className="kpi-icon" style={{ background: "var(--info-bg)", color: "var(--info)" }}><Icon name="calendar" size={16} /></span>
          <div>
            <h2>From your calendar</h2>
            <div className="section-count">
              {cal.status === "loading" ? "Loading meetings…" : cal.status === "error" && !cal.events.length ? "Calendar unavailable" : `${timed.length} ${timed.length === 1 ? "meeting" : "meetings"} · ${[...loggedIds].filter((id) => timed.some((e) => e.id === id)).length} logged`}
            </div>
          </div>
        </div>
        <div className="section-actions">
          {onLogAll && pendingAll.length > 1 && <button className="btn soft sm" onClick={() => onLogAll(pendingAll)}><Icon name="plus" size={13} />Add all {pendingAll.length} to log</button>}
          {hiddenCount > 0 && <button className="btn ghost sm" onClick={() => setShowHidden((v) => !v)}>{showHidden ? "Hide skipped" : `Show ${hiddenCount} skipped`}</button>}
          <button className="icon-btn" aria-label="Refresh calendar" title="Refresh" onClick={cal.refresh}><Icon name="repeat" size={15} /></button>
        </div>
      </div>
      <div className="section-body">
        {cal.status === "loading" && <><Skeleton h={44} /><Skeleton h={44} /></>}
        {cal.status === "error" && (
          <div className="notice warn"><Icon name="info" /><div style={{ flex: 1 }}>{calendarErrorText(cal.errorCode)}</div>
            {canConnectCalendar(cal.errorCode) && <button className="btn sm primary" onClick={() => connectCalendar()}>Connect Google Calendar</button>}
          </div>
        )}
        {cal.status === "ready" && timed.length === 0 && <div className="faint" style={{ fontSize: 13 }}>No meetings on your calendar for this day.</div>}
        {visible.map((ev) => {
          const logged = loggedIds.has(ev.id);
          const skipped = hidden.has(ev.id);
          const company = guessCompany(ev, companies);
          const g = guessKind(ev);
          return (
            <div key={ev.id} className={`cal-event ${logged ? "logged" : ""} ${skipped ? "skipped" : ""}`}>
              <div className="ce-time mono">{formatTime(ev.start)}<span className="faint">{ev.end ? `–${formatTime(ev.end)}` : ""}</span></div>
              <div className="ce-main">
                <div className="ce-title">{ev.title}</div>
                <div className="ce-sub">{company ? <>Company: <b>{company}</b></> : "Company not detected"}{ev.attendees.length > 1 ? ` · ${ev.attendees.length} attendees` : ""}</div>
              </div>
              <div className="ce-actions">
                {logged ? <span className="pill good">Logged</span> : skipped ? (
                  <button className="btn ghost sm" onClick={() => toggleHide(ev.id)}>Restore</button>
                ) : (
                  <>
                    <button className={`btn sm ${g.kind === "calls" ? "soft" : ""}`} onClick={() => onLog(ev, "calls", company)}><Icon name="calls" size={13} />Log call</button>
                    <button className={`btn sm ${g.kind === "ics" ? "soft" : ""}`} onClick={() => onLog(ev, "ics", company)}><Icon name="ics" size={13} />Log IC</button>
                    <button className={`btn sm ${g.kind === "other" ? "soft" : ""}`} onClick={() => onLog(ev, "other", company)} title="Log as other work (task)"><Icon name="other" size={13} />Other work</button>
                    {company && g.kind !== "other" && <PrepButton ev={ev} company={company} date={date} />}
                    {company && <EvaluateButton ev={ev} company={company} date={date} />}
                    <button className="icon-btn" title="Not work — skip" aria-label="Skip this meeting" onClick={() => toggleHide(ev.id)}><Icon name="x" size={14} /></button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Compact list for the dashboard. */
export function TodayMeetings({ date, loggedIds, onOpenLog }: { date: ISODate; loggedIds: Set<string>; onOpenLog: () => void }) {
  const cal = useCalendarDay(date);
  if (cal.status === "off") return null;
  const hidden = hiddenEvents();
  const timed = cal.events.filter((e) => !e.allDay && !hidden.has(e.id));
  const unlogged = timed.filter((e) => !loggedIds.has(e.id)).length;
  return (
    <div className="card">
      <div className="card-head">
        <h2>Today’s meetings</h2>
        {timed.length > 0 && unlogged > 0 && <button className="btn ghost sm" onClick={onOpenLog}>Log {unlogged}<Icon name="right" size={14} /></button>}
      </div>
      <div className="card-body" style={{ paddingTop: 8 }}>
        {cal.status === "loading" && <Skeleton h={36} />}
        {cal.status === "error" && (
          <div className="stack sm"><div className="faint" style={{ fontSize: 13 }}>{calendarErrorText(cal.errorCode)}</div>
            {canConnectCalendar(cal.errorCode) && <button className="btn sm soft" style={{ alignSelf: "flex-start" }} onClick={() => connectCalendar()}>Connect Google Calendar</button>}
          </div>
        )}
        {cal.status === "ready" && timed.length === 0 && <div className="faint" style={{ fontSize: 13 }}>No meetings today.</div>}
        {timed.slice(0, 6).map((ev) => (
          <div key={ev.id} className="row" style={{ padding: "7px 0", borderBottom: "1px solid var(--border)", alignItems: "flex-start" }}>
            <span className="mono faint" style={{ width: 62, flexShrink: 0, paddingTop: 1 }}>{formatTime(ev.start)}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 550 }}>{ev.title}</span>
            {loggedIds.has(ev.id) && <Icon name="check" size={14} style={{ color: "var(--good)", marginTop: 3 }} />}
            <TodayEvaluate ev={ev} date={date} />
          </div>
        ))}
        {timed.length > 6 && <div className="faint" style={{ fontSize: 12, paddingTop: 6 }}>+{timed.length - 6} more</div>}
      </div>
    </div>
  );
}

/**
 * CHANGED: meetings across several days from Google Calendar.
 * "week": Mon–Sun with ‹ This week › navigation (Calendar page).
 * "upcoming": the next 7 days after today, only days that have meetings (Today page).
 */
export function WeekMeetings({ mode }: { mode: "week" | "upcoming" }) {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const thisWeek = startOfWeek(today);
  const [week, setWeek] = useState(thisWeek);
  const from = mode === "week" ? week : addDays(today, 1);
  const cal = useCalendarRange(from, 7);
  if (cal.status === "off") return null;

  const hidden = hiddenEvents();
  const companies = Object.values(data.companies);
  const timed = cal.events.filter((e) => !e.allDay && !hidden.has(e.id));
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const byDay = new Map(days.map((d) => [d, timed.filter((e) => e.date === d)]));
  const shown = mode === "week" ? days.filter((d) => data.settings.workingDays.includes(new Date(`${d}T12:00:00`).getDay()) || byDay.get(d)!.length) : days.filter((d) => byDay.get(d)!.length);
  const busyDays = days.filter((d) => byDay.get(d)!.length).length;
  const weekLabel = week === thisWeek ? "This week" : week === addDays(thisWeek, 7) ? "Next week" : week === addDays(thisWeek, -7) ? "Last week" : formatRange(week, addDays(week, 6));

  return (
    <div className="card wk-card">
      <div className="card-head">
        <div>
          <h2>{mode === "week" ? "Meetings" : "Coming up"}{cal.status === "ready" && <span className="badge brand" style={{ marginLeft: 6 }}>{timed.length}</span>}</h2>
          <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>
            {mode === "week" ? `${weekLabel} · ${formatRange(week, addDays(week, 6))}` : "Next 7 days, from Google Calendar"}
            {cal.status === "ready" && timed.length > 0 && ` · ${busyDays} ${busyDays === 1 ? "day" : "days"} with meetings`}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {mode === "week" && <>
            <button className="icon-btn bordered" aria-label="Week before" onClick={() => setWeek(addDays(week, -7))}><Icon name="left" /></button>
            {week !== thisWeek && <button className="btn sm" onClick={() => setWeek(thisWeek)}>This week</button>}
            {week === thisWeek && <button className="btn sm" onClick={() => setWeek(addDays(thisWeek, 7))}>Next week</button>}
            <button className="icon-btn bordered" aria-label="Week after" onClick={() => setWeek(addDays(week, 7))}><Icon name="right" /></button>
          </>}
          <button className="icon-btn" aria-label="Refresh calendar" title="Refresh" onClick={cal.refresh}><Icon name="repeat" size={15} /></button>
        </div>
      </div>
      <div className="card-body" style={{ paddingTop: 6 }}>
        {cal.status === "loading" && <><Skeleton h={40} /><Skeleton h={40} /></>}
        {cal.status === "error" && (
          <div className="notice warn"><Icon name="info" /><div style={{ flex: 1 }}>{calendarErrorText(cal.errorCode)}</div>
            {canConnectCalendar(cal.errorCode) && <button className="btn sm primary" onClick={() => connectCalendar()}>Connect Google Calendar</button>}
          </div>
        )}
        {cal.status === "ready" && mode === "upcoming" && timed.length === 0 && <div className="faint" style={{ fontSize: 13 }}>No meetings in the next 7 days.</div>}
        {cal.status !== "loading" && (cal.status === "ready" || cal.events.length > 0) && shown.map((d) => {
          const list = byDay.get(d)!;
          return (
            <div key={d} className={`wk-day ${d === today ? "today" : ""} ${list.length ? "" : "free"}`}>
              <button className="wk-date linklike" onClick={() => ui.navigate({ page: "log", date: d })} title="Open this day in Daily Log">
                <span className="wk-dow">{d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : weekdayLong(d).slice(0, 3)}</span>
                <span className="wk-dm">{formatDayMonth(d)}</span>
              </button>
              <div className="wk-list">
                {list.length === 0 ? <span className="faint" style={{ fontSize: 12.5 }}>No meetings</span> : list.map((ev) => {
                  const company = guessCompany(ev, companies);
                  return (
                    <div key={ev.id} className="wk-ev">
                      <span className="wk-time num">{formatTime(ev.start)}{ev.end ? `–${formatTime(ev.end)}` : ""}</span>
                      <span className="wk-title">{ev.title}{company && !ev.title.toLowerCase().includes(company.toLowerCase()) && <span className="faint"> · {company}</span>}</span>
                      {ev.link && <a className="icon-btn" href={ev.link} target="_blank" rel="noreferrer noopener" title="Open in Google Calendar" aria-label={`Open ${ev.title} in Google Calendar`}><Icon name="arrow" size={13} /></a>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** CHANGED: open (or start) the call evaluation for a meeting. */
function EvaluateButton({ ev, company, date, compact }: { ev: CalEvent; company: string; date: ISODate; compact?: boolean }) {
  const { data } = useData();
  const ui = useUI();
  const start = useStartEvaluation();
  const existing = Object.values(data.evals ?? {}).find((e) => e.calendarEventId === ev.id);
  const others = ev.attendees.filter((a) => !a.self).map((a) => a.email.split("@")[0].replace(/[._]/g, " ")).slice(0, 3).join(", ");
  const go = () => (existing ? ui.navigate({ page: "eval", evalId: existing.id }) : void start({ company, date, calendarEventId: ev.id, attendees: others, callType: /follow/i.test(ev.title) ? "followup" : /\bdd\b|diligence/i.test(ev.title) ? "dd" : "intro" }));
  if (compact) return <button className="icon-btn" onClick={go} title={existing ? "Open evaluation" : `Evaluate ${company}`} aria-label={existing ? `Open evaluation for ${company}` : `Evaluate ${company}`}><Icon name="clipboard" size={14} /></button>;
  return <button className={`btn sm ${existing ? "soft" : ""}`} onClick={go} title="Fill the evaluation sheet during the call"><Icon name="clipboard" size={13} />{existing ? "Evaluation" : "Evaluate"}</button>;
}
function TodayEvaluate({ ev, date }: { ev: CalEvent; date: ISODate }) {
  const { data } = useData();
  const company = guessCompany(ev, Object.values(data.companies));
  if (!company) return null;
  return <>{guessKind(ev).kind !== "other" && <PrepButton ev={ev} company={company} date={date} compact />}<EvaluateButton ev={ev} company={company} date={date} compact /></>;
}
