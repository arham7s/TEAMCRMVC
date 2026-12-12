import { useEffect, useMemo, useState } from "react";
import type { ISODate } from "../domain/types";
import { EVAL_FIELDS, EVAL_SECTIONS, EVAL_VERDICTS, evalFilled } from "../domain/evaluation";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";
import { guessCompany, guessKind, hiddenEvents, useCalendarDay, type CalEvent } from "../data/calendar";
import { useData, useUI } from "../state/AppState";
import { companyStats, companyTimeline, findCompanyByName } from "../logic/selectors";
import { evalsForCompany, useStartEvaluation } from "../logic/evals";
import { notesForCompany, noteTitleOf } from "../logic/notes";
import { decksForCompany, openPreview } from "../logic/decks";
import { formatDayMonth, formatTime, relativeDue, todayISO } from "../lib/dates";
import { CompanyAvatar, Modal } from "./primitives";
import { Icon } from "./Icon";

/**
 * CHANGED: pre-call brief — before a founder meeting, everything you know about the company on
 * one card: last evaluation, what's still unanswered, key numbers, notes, follow-ups, deck.
 */

const KEY_FACTS = ["roundSize", "roundValuation", "mrr", "lastFyRevenue", "burn", "runway", "teamSize", "location"];
const LABEL = Object.fromEntries(EVAL_FIELDS.map((f) => [f.k, f.label]));
LABEL.roundValuation = "Valuation"; LABEL.mrr = "MRR"; LABEL.lastFyRevenue = "Last FY revenue";
const hm = (d = new Date()) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** The next founder meeting today that starts within `ahead` minutes (or is in progress). */
export function useNextMeeting(ahead = 120): { ev: CalEvent; company: string; startsIn: number; live: boolean } | null {
  const { data } = useData();
  const today = todayISO();
  const cal = useCalendarDay(today);
  const [now, setNow] = useState(hm());
  useEffect(() => { const t = window.setInterval(() => setNow(hm()), 30_000); return () => window.clearInterval(t); }, []);
  return useMemo(() => {
    if (cal.status !== "ready") return null;
    const hidden = hiddenEvents();
    const companies = Object.values(data.companies);
    const n = mins(now);
    for (const ev of cal.events) {
      if (ev.allDay || hidden.has(ev.id) || guessKind(ev).kind === "other") continue;
      const s = mins(ev.start), e = ev.end ? mins(ev.end) : s + 30;
      if (e <= n || s - n > ahead) continue;
      const company = guessCompany(ev, companies);
      if (!company) continue;
      return { ev, company, startsIn: s - n, live: s <= n };
    }
    return null;
  }, [cal.status, cal.events, data.companies, now, ahead]);
}

/** Dashboard card. */
export function PreCallBrief() {
  const next = useNextMeeting();
  if (!next) return null;
  const { ev, company, startsIn, live } = next;
  return (
    <section className="pcb card" aria-label="Pre-call brief">
      <div className="pcb-top">
        <span className={`pcb-when ${live ? "live" : startsIn <= 15 ? "soon" : ""}`}><span className="dot" />{live ? "On now" : startsIn <= 1 ? "Starting now" : `In ${startsIn} min`}</span>
        <span className="pcb-meeting">{formatTime(ev.start)}{ev.end ? `–${formatTime(ev.end)}` : ""} · {ev.title}</span>
        {ev.link && <a className="icon-btn" href={ev.link} target="_blank" rel="noreferrer noopener" title="Open in Google Calendar" aria-label="Open meeting in Google Calendar"><Icon name="arrow" size={13} /></a>}
      </div>
      <BriefBody companyName={company} ev={ev} date={todayISO()} />
    </section>
  );
}

/** "Prep" button for any meeting row. */
export function PrepButton({ ev, company, date, compact }: { ev: CalEvent; company: string; date: ISODate; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {compact
        ? <button className="icon-btn" onClick={() => setOpen(true)} title={`Brief for ${company}`} aria-label={`Pre-call brief for ${company}`}><Icon name="info" size={14} /></button>
        : <button className="btn sm" onClick={() => setOpen(true)} title="What you know before the call"><Icon name="info" size={13} />Brief</button>}
      {open && (
        <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="info" size={16} />Pre-call brief</span>} onClose={() => setOpen(false)}>
          <div className="pcb-meeting" style={{ marginBottom: 12 }}>{formatTime(ev.start)}{ev.end ? `–${formatTime(ev.end)}` : ""} · {ev.title}</div>
          <BriefBody companyName={company} ev={ev} date={date} onDone={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}

export function BriefBody({ companyName, ev, date, onDone }: { companyName: string; ev?: CalEvent; date: ISODate; onDone?: () => void }) {
  const { data } = useData();
  const ui = useUI();
  const start = useStartEvaluation();
  const co = findCompanyByName(data, companyName);
  const stats = useMemo(() => (co ? companyStats(data)[co.id] : undefined), [data, co]);
  const evals = co ? evalsForCompany(data.evals, co.id) : [];
  const last = evals[0];
  const linked = ev ? Object.values(data.evals ?? {}).find((e) => e.calendarEventId === ev.id) : undefined;
  const notes = co ? notesForCompany(data, co.id).filter((n) => !n.done).slice(0, 3) : [];
  const fus = co ? Object.values(data.followups).filter((f) => f.companyId === co.id && f.status === "pending").sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 3) : [];
  const decks = co ? decksForCompany(data, co.id) : [];
  const history = co ? companyTimeline(data, co.id).slice(-3).reverse() : [];
  const facts = last ? KEY_FACTS.filter((k) => last.values?.[k]?.trim()).map((k) => [LABEL[k], last.values[k]]) : [];
  // Unanswered, in sheet order, a few per section so the list stays balanced.
  const toAsk = last
    ? EVAL_SECTIONS.flatMap((s) => s.fields.filter((f) => !last.values?.[f.k]?.trim()).slice(0, 2)).slice(0, 8)
    : EVAL_SECTIONS.flatMap((s) => s.fields.slice(0, 1)).concat(EVAL_FIELDS.filter((f) => ["teamSize", "clients", "roundSize"].includes(f.k)));
  const verdict = EVAL_VERDICTS.find((v) => v.value === last?.verdict);
  const others = ev ? ev.attendees.filter((a) => !a.self).map((a) => a.name || a.email.split("@")[0].replace(/[._]/g, " ")).slice(0, 3).join(", ") : "";
  const go = (r: Parameters<typeof ui.navigate>[0]) => { onDone?.(); ui.navigate(r); };
  const startEval = () => { onDone?.(); void start({ company: companyName, date, calendarEventId: ev?.id, attendees: others, callType: last ? "followup" : ev && /\bdd\b|diligence/i.test(ev.title) ? "dd" : "intro" }); };

  return (
    <div className="pcb-body">
      <div className="pcb-co">
        <CompanyAvatar name={co?.name ?? companyName} size="lg" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="pcb-name">{co?.name ?? companyName}{!co && <span className="pill info" style={{ marginLeft: 8 }}>New company</span>}</div>
          <div className="pcb-sub">{[co?.sector, co && STAGE_LABEL[stageOf(co, stats).stage], co?.round, co?.founder && `Founder: ${co.founder}`].filter(Boolean).join(" · ") || "First conversation — nothing logged yet"}</div>
        </div>
        <div className="pcb-actions">
          <button className="btn primary sm" onClick={linked ? () => go({ page: "eval", evalId: linked.id }) : startEval}><Icon name="clipboard" size={13} />{linked ? "Open evaluation" : "Start evaluation"}</button>
          {decks[0] && <button className="btn sm" onClick={() => openPreview(decks[0])}><Icon name="sheet" size={13} />Deck</button>}
          {co && <button className="btn ghost sm" onClick={() => go({ page: "company", companyId: co.id })}>Company<Icon name="right" size={13} /></button>}
        </div>
      </div>

      <div className="pcb-grid">
        <div className="pcb-col">
          <div className="pcb-h">{last ? <>Still to ask <span className="faint">· from {formatDayMonth(last.date)} evaluation</span></> : "Cover on this call"}</div>
          <div className="pcb-ask">{toAsk.map((f) => <span key={f.k} className="pcb-q">{f.label}</span>)}</div>
          {last && (
            <div className="pcb-last">
              <span className="faint">Last evaluation {formatDayMonth(last.date)}</span>
              <b>{evalFilled(last)}/{EVAL_FIELDS.length} answered</b>
              {verdict && <span className={`ev-verdict v-${verdict.value}`}>{verdict.label.split(" — ")[0]}</span>}
              {last.nextSteps?.trim() && <div className="pcb-next"><Icon name="flag" size={12} />{last.nextSteps.trim()}</div>}
            </div>
          )}
        </div>
        <div className="pcb-col">
          {facts.length > 0 && <>
            <div className="pcb-h">What you know</div>
            <dl className="pcb-facts">{facts.map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>
          </>}
          {(fus.length > 0 || notes.length > 0) && <div className="pcb-h" style={{ marginTop: facts.length ? 10 : 0 }}>Open items</div>}
          {fus.map((f) => <div key={f.id} className="pcb-item"><Icon name="flag" size={12} /><span>{f.task}</span><span className="faint">{relativeDue(f.dueDate)}</span></div>)}
          {notes.map((n) => <button key={n.id} className="pcb-item linklike" onClick={() => go({ page: "notes", q: noteTitleOf(n).slice(0, 30) })}><Icon name={n.pinned ? "pin" : "edit"} size={12} /><span>{noteTitleOf(n)}</span></button>)}
          {history.length > 0 && <>
            <div className="pcb-h" style={{ marginTop: 10 }}>Recent activity</div>
            {history.map((h) => <div key={h.key} className="pcb-item"><span className="faint num">{formatDayMonth(h.date)}</span><span>{h.headline?.toLowerCase().startsWith(h.label.toLowerCase()) ? h.headline : `${h.label} · ${h.headline}`}</span></div>)}
          </>}
          {!facts.length && !fus.length && !notes.length && !history.length && <div className="faint" style={{ fontSize: 13 }}>No notes, follow-ups or numbers yet. The evaluation sheet will guide the call.</div>}
        </div>
      </div>
    </div>
  );
}
