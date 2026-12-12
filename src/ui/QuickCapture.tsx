/**
 * CHANGED: three quick-capture flows.
 *  - QuickAddModal: add a company from any website / LinkedIn page (bookmarklet → ?add=1&…).
 *  - QuickCallSheet: phone-first "log a call" in one screen.
 *  - WeeklyDigest: a short look back + what needs you this week, once per week.
 */
import { useEffect, useMemo, useState } from "react";
import type { CallOutcome, Company, DealStage, MeetingType } from "../domain/types";
import { CALL_OUTCOMES, MEETING_TYPES } from "../domain/options";
import { ROUNDS, SOURCES, STAGES } from "../domain/pipeline";
import { useData, useUI } from "../state/AppState";
import { findCompanyByName, knownSectors, recentCompanies, suggestCompanies, summarize } from "../logic/selectors";
import { dealRows, similarCompanies } from "../logic/deals";
import { staleDeals } from "../logic/stale";
import { addDays, formatDayMonth, nowTime, startOfWeek, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { findDue } from "../logic/emailParse";
import { Field, Modal } from "./primitives";
import { Icon } from "./Icon";
import { ago, dueLabel } from "./DealBits";

/* ------------------------------------------------------------ quick add */

export interface Captured { name: string; website?: string; founder?: string; linkedin?: string; notes?: string; source?: string }

/** Turn a page title + URL (from the bookmarklet) into a company guess. */
export function parseCapture(p: URLSearchParams): Captured {
  const url = (p.get("url") ?? "").trim();
  const title = (p.get("title") ?? "").replace(/\s+/g, " ").trim();
  const sel = (p.get("sel") ?? "").trim();
  const clean = (s: string) => s.replace(/\s*[|–—-]\s*(LinkedIn|Home|Official Site|Homepage).*$/i, "").trim();
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* not a URL */ }
  if (/linkedin\.com$/.test(host)) {
    if (/\/in\//.test(url)) {
      // "Ananya Rao - Co-founder - Kiranaflow | LinkedIn"  /  "Ananya Rao – Co-founder at Kiranaflow | LinkedIn"
      const parts = title.replace(/\s*\|\s*LinkedIn.*$/i, "").split(/\s+[-–—]\s+/);
      const at = title.match(/\bat\s+([^|–—-]+)/i)?.[1]?.trim();
      return { name: (at || parts[2] || "").trim(), founder: parts[0]?.replace(/^\(\d+\)\s*/, "").trim(), linkedin: url.split("?")[0], notes: sel || undefined, source: "LinkedIn" };
    }
    return { name: clean(title.replace(/\s*\|\s*LinkedIn.*$/i, "").replace(/^\(\d+\)\s*/, "")), linkedin: url.split("?")[0], notes: sel || undefined, source: "LinkedIn" };
  }
  const fromTitle = clean(title.split(/\s+[|–—:·]\s+|\s+-\s+/)[0] ?? "");
  const fromHost = host ? host.split(".")[0].replace(/^\w/, (c) => c.toUpperCase()) : "";
  return { name: fromTitle && fromTitle.length <= 40 ? fromTitle : fromHost, website: host || undefined, notes: sel || undefined, source: "Outbound" };
}

/** The bookmarklet: sends the page's title, URL and selected text to the app. */
export function bookmarkletCode(origin: string): string {
  return `javascript:(()=>{const u=new URLSearchParams({add:'1',url:location.href,title:document.title,sel:String(getSelection()||'').slice(0,600)});window.open('${origin}/?'+u.toString()+'#companies','_blank');})()`;
}

export function QuickAddModal({ initial, onClose }: { initial: Captured; onClose: () => void }) {
  const { data, updateCompany, upsertNote } = useData();
  const ui = useUI();
  const [v, setV] = useState({ name: initial.name, website: initial.website ?? "", founder: initial.founder ?? "", linkedin: initial.linkedin ?? "", sector: "", round: "", source: initial.source ?? "", stage: "sourced" as DealStage, nextStep: "", notes: initial.notes ?? "" });
  const [busy, setBusy] = useState(false);
  const similar = useMemo(() => similarCompanies(data, { name: v.name, website: v.website }), [data, v.name, v.website]);
  const exact = v.name.trim() ? findCompanyByName(data, v.name) : undefined;
  const save = async () => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const c: Company = {
        id: uid("c"), name: v.name.trim(), website: v.website.trim() || undefined, founder: v.founder.trim() || undefined, linkedin: v.linkedin.trim() || undefined,
        sector: v.sector.trim() || undefined, round: v.round.trim() || undefined, source: v.source.trim() || undefined,
        stage: v.stage === "sourced" ? undefined : v.stage, stageLog: [{ stage: v.stage, at: now }],
        nextStep: v.nextStep.trim() || undefined, nextStepDue: v.nextStep.trim() ? findDue(v.nextStep)?.due : undefined,
        createdAt: now, updatedAt: now,
      };
      (Object.keys(c) as (keyof Company)[]).forEach((k) => c[k] === undefined && delete c[k]);
      await updateCompany(c);
      if (v.notes.trim()) await upsertNote({ id: uid("n"), title: `About ${c.name}`, text: v.notes.trim(), companyIds: [c.id], createdAt: now, updatedAt: now });
      ui.toast(`${c.name} added to your pipeline`, { action: { label: "Open", run: () => ui.navigate({ page: "company", companyId: c.id }) } });
      onClose();
    } catch (e) { ui.toast((e as Error).message || "Couldn’t add the company"); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal title={<span className="row" style={{ gap: 8 }}><Icon name="plus" size={16} />Add to pipeline</span>} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      {exact && <button className="btn" onClick={() => { onClose(); ui.navigate({ page: "company", companyId: exact.id }); }}>Open {exact.name}</button>}
      <button className="btn primary" disabled={!v.name.trim() || !!exact || busy} onClick={() => void save()}>{busy ? "Adding…" : "Add company"}</button>
    </>}>
      <div className="stack">
        {exact ? <div className="notice warn"><Icon name="info" /><div><b>{exact.name}</b> is already in your CRM.</div></div>
          : similar.length > 0 && <div className="notice warn"><Icon name="info" /><div>Possible match: {similar.map((x) => <button key={x.company.id} className="linklike" onClick={() => { onClose(); ui.navigate({ page: "company", companyId: x.company.id }); }}>{x.company.name}</button>)} ({similar[0].why.toLowerCase()}).</div></div>}
        <Field label="Company" htmlFor="qa-name"><input id="qa-name" className="input" autoFocus value={v.name} onChange={set("name")} /></Field>
        <div className="grid-2">
          <Field label="Founder" optional htmlFor="qa-founder"><input id="qa-founder" className="input" value={v.founder} onChange={set("founder")} /></Field>
          <Field label="Website" optional htmlFor="qa-web"><input id="qa-web" className="input" value={v.website} onChange={set("website")} /></Field>
        </div>
        <Field label="LinkedIn" optional htmlFor="qa-li"><input id="qa-li" className="input" value={v.linkedin} onChange={set("linkedin")} /></Field>
        <div className="grid-2">
          <Field label="Sector" optional htmlFor="qa-sector"><input id="qa-sector" className="input" list="qa-sectors" value={v.sector} onChange={set("sector")} /><datalist id="qa-sectors">{knownSectors(data).map((s) => <option key={s} value={s} />)}</datalist></Field>
          <Field label="Round" optional htmlFor="qa-round"><input id="qa-round" className="input" list="qa-rounds" value={v.round} onChange={set("round")} /><datalist id="qa-rounds">{ROUNDS.map((s) => <option key={s} value={s} />)}</datalist></Field>
        </div>
        <div className="grid-2">
          <Field label="Source" optional htmlFor="qa-source"><input id="qa-source" className="input" list="qa-sources" value={v.source} onChange={set("source")} /><datalist id="qa-sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist></Field>
          <Field label="Stage" htmlFor="qa-stage"><select id="qa-stage" className="select" value={v.stage} onChange={set("stage")}>{STAGES.filter((s) => !s.closed).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Field>
        </div>
        <Field label="Next step" optional htmlFor="qa-next"><input id="qa-next" className="input" value={v.nextStep} onChange={set("nextStep")} placeholder="e.g. Email founder by Monday" /></Field>
        <Field label="Notes" optional htmlFor="qa-notes"><textarea id="qa-notes" className="textarea" rows={3} value={v.notes} onChange={set("notes")} placeholder="Why it’s interesting" /></Field>
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------- quick call */

export function QuickCallSheet({ onClose, onMore }: { onClose: () => void; onMore: () => void }) {
  const { data, appendToLog, updateCompany } = useData();
  const ui = useUI();
  const [name, setName] = useState("");
  const [type, setType] = useState<MeetingType>("intro");
  const [outcome, setOutcome] = useState<CallOutcome | "">("");
  const [notes, setNotes] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const recent = useMemo(() => recentCompanies(data, 6), [data]);
  const sugg = useMemo(() => (name.trim() ? suggestCompanies(data, name, 4) : []), [data, name]);
  const exact = name.trim() ? findCompanyByName(data, name) : undefined;
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const now = new Date().toISOString(), today = todayISO();
      let co = exact ?? { id: uid("c"), name: name.trim().replace(/\s+/g, " "), createdAt: now, updatedAt: now } as Company;
      if (next.trim()) co = { ...co, nextStep: next.trim(), nextStepDue: findDue(next)?.due ?? "", updatedAt: now };
      const entry = { id: uid("e"), companyId: co.id, meetingType: type, ...(outcome ? { outcome } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}), time: nowTime(), createdAt: now, updatedAt: now };
      await appendToLog(today, (l) => ({ ...l, calls: [...l.calls, entry] }), exact && !next.trim() ? [] : [co]);
      if (exact && next.trim()) await updateCompany(co);
      ui.toast(`Call with ${co.name} logged`);
      onClose();
    } catch (e) { ui.toast((e as Error).message || "Couldn’t save"); } finally { setBusy(false); }
  };
  return (
    <div className="overlay sheet-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Log a call">
        <div className="sheet-grab" />
        <div className="row between" style={{ marginBottom: 10 }}><h2 style={{ margin: 0 }}>Log a call</h2><button className="linklike" onClick={onMore}>Other activity</button></div>
        <input className="input lg" placeholder="Company" value={name} onChange={(e) => setName(e.target.value)} aria-label="Company" autoFocus />
        <div className="chips sheet-chips">
          {(name.trim() ? sugg : recent).map((c) => <button key={c.id} type="button" className={`chip ${exact?.id === c.id ? "on" : ""}`} onClick={() => setName(c.name)}>{c.name}</button>)}
          {name.trim() && !exact && <span className="faint" style={{ fontSize: 12 }}>New company</span>}
        </div>
        <div className="sheet-label">Type</div>
        <div className="chips">{MEETING_TYPES.map((m) => <button key={m.value} type="button" className={`chip ${type === m.value ? "on" : ""}`} onClick={() => setType(m.value)}>{m.label}</button>)}</div>
        <div className="sheet-label">How did it go?</div>
        <div className="chips">{CALL_OUTCOMES.map((m) => <button key={m.value} type="button" className={`chip ${outcome === m.value ? "on" : ""}`} onClick={() => setOutcome(outcome === m.value ? "" : m.value)}>{m.label}</button>)}</div>
        <textarea className="textarea" rows={3} placeholder="Quick notes" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Call notes" />
        <input className="input" placeholder="Next step (e.g. Send MIS by Friday)" value={next} onChange={(e) => setNext(e.target.value)} aria-label="Next step" style={{ marginTop: 8 }} />
        <button className="btn primary lg sheet-save" disabled={!name.trim() || busy} onClick={() => void save()}><Icon name="check" size={16} />{busy ? "Saving…" : "Save call"}</button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- weekly digest */

const DIGEST_KEY = "vcworklog.digestWeek";
export function digestDue(today = todayISO()): boolean {
  try { return localStorage.getItem(DIGEST_KEY) !== startOfWeek(today); } catch { return false; }
}
export function markDigestSeen(today = todayISO()) { try { localStorage.setItem(DIGEST_KEY, startOfWeek(today)); } catch { /* ignore */ } window.dispatchEvent(new Event("vcworklog:digestseen")); }

export function WeeklyDigest({ onClose }: { onClose: () => void }) {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const thisWeek = startOfWeek(today);
  const lastFrom = addDays(thisWeek, -7), lastTo = addDays(thisWeek, -1);
  const s = useMemo(() => summarize(data, lastFrom, lastTo), [data, lastFrom, lastTo]);
  const rows = useMemo(() => dealRows(data, today), [data, today]);
  const cold = useMemo(() => staleDeals(data, today).slice(0, 5), [data, today]);
  const noNext = rows.filter((r) => r.noNext).slice(0, 5);
  const due = rows.filter((r) => r.next?.due && r.next.due <= addDays(thisWeek, 6)).sort((a, b) => a.next!.due!.localeCompare(b.next!.due!)).slice(0, 6);
  const moved = Object.values(data.companies).flatMap((c) => (c.stageLog ?? []).filter((h) => h.at.slice(0, 10) >= lastFrom && h.at.slice(0, 10) <= lastTo).map((h) => ({ c, h })));
  const close = () => { markDigestSeen(today); onClose(); };
  const go = (r: Parameters<typeof ui.navigate>[0]) => { close(); ui.navigate(r); };
  const label = Object.fromEntries(STAGES.map((x) => [x.value, x.label]));
  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="chart" size={16} />Your week · {formatDayMonth(thisWeek)}</span>} onClose={close} footer={<>
      <button className="btn ghost" onClick={() => go({ page: "weekly" })}>Full weekly report</button>
      <button className="btn primary" onClick={close}>Got it</button>
    </>}>
      <div className="digest">
        <div className="digest-h">Last week ({formatDayMonth(lastFrom)}–{formatDayMonth(lastTo)})</div>
        <div className="digest-kpis">
          {([["Outreach", s.counts.outreach], ["Calls", s.counts.calls], ["IC", s.counts.ics], ["Pre-IC", s.counts.preIc], ["Days logged", s.daysLogged], ["Companies", s.companiesWorkedOn.length]] as const).map(([l, n]) => <div key={l}><b className="num">{n}</b><span>{l}</span></div>)}
        </div>
        {moved.length > 0 && <div className="digest-line"><Icon name="pipeline" size={13} />Moved: {moved.slice(0, 6).map(({ c, h }) => `${c.name} → ${label[h.stage]}`).join(" · ")}</div>}
        <div className="digest-grid">
          <section>
            <div className="digest-h">Due this week</div>
            {due.length === 0 ? <p className="faint">Nothing dated this week.</p> : due.map((r) => <button key={r.company.id} className="digest-item" onClick={() => go({ page: "company", companyId: r.company.id })}><b>{r.company.name}</b><span>{r.next!.text}</span><em className={r.next!.overdue ? "late" : ""}>{dueLabel(r.next!.due)}</em></button>)}
          </section>
          <section>
            <div className="digest-h">Going cold</div>
            {cold.length === 0 ? <p className="faint">No active deal has gone quiet.</p> : cold.map((c) => <button key={c.company.id} className="digest-item" onClick={() => go({ page: "company", companyId: c.company.id })}><b>{c.company.name}</b><span>{c.what}</span><em>{ago(c.days)}</em></button>)}
          </section>
          <section>
            <div className="digest-h">No next step</div>
            {noNext.length === 0 ? <p className="faint">Every active deal has a next step.</p> : noNext.map((r) => <button key={r.company.id} className="digest-item" onClick={() => go({ page: "company", companyId: r.company.id })}><b>{r.company.name}</b><span>{label[r.stage]}</span><em>{r.last ? ago(r.last.days) : ""}</em></button>)}
          </section>
        </div>
      </div>
    </Modal>
  );
}

/** Fire a browser notification for the digest when allowed (no prompt is shown here). */
export function notifyDigest() {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("VCats Deal Desk — your week", { body: "Last week’s numbers, what’s due and what’s going cold.", tag: "weekly-digest" });
  } catch { /* ignore */ }
}

/** Today page banner: "Your week is ready" until opened or dismissed (once per week). */
export function DigestBanner() {
  const { data } = useData();
  const today = todayISO();
  const [show, setShow] = useState(() => digestDue(today));
  const rows = useMemo(() => (show ? dealRows(data, today) : []), [data, today, show]);
  useEffect(() => {
    if (!show) return;
    try { const k = "vcworklog.digestNotified"; if (localStorage.getItem(k) !== startOfWeek(today)) { localStorage.setItem(k, startOfWeek(today)); notifyDigest(); } } catch { /* ignore */ }
  }, [show, today]);
  useEffect(() => { const fn = () => setShow(digestDue(today)); window.addEventListener("vcworklog:digestseen", fn); return () => window.removeEventListener("vcworklog:digestseen", fn); }, [today]);
  if (!show || !Object.keys(data.companies).length) return null;
  const due = rows.filter((r) => r.next?.due && r.next.due <= addDays(startOfWeek(today), 6)).length;
  const noNext = rows.filter((r) => r.noNext).length;
  const cold = staleDeals(data, today).length;
  return (
    <div className="digest-banner">
      <Icon name="chart" size={16} />
      <div><b>Your week is ready</b><span className="faint"> · {due} due this week · {cold} going cold · {noNext} without a next step</span></div>
      <button className="btn sm primary" onClick={() => window.dispatchEvent(new Event("vcworklog:digest"))}>Open</button>
      <button className="icon-btn" aria-label="Dismiss weekly digest" onClick={() => { markDigestSeen(today); setShow(false); }}><Icon name="x" size={14} /></button>
    </div>
  );
}
