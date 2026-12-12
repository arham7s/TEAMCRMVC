import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Company } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { suggestCompanies } from "../logic/selectors";
import { mentionedCompanies, notesForCompany, noteTitleOf } from "../logic/notes";
import { formatDayMonth } from "../lib/dates";
import { uid } from "../lib/text";
import { Icon } from "./Icon";

/** Note text with clickable links (open in a new tab). */
export function NoteText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/g);
  return (
    <div className={className ?? "note-text"}>
      {parts.map((p, i) => (i % 2 === 1
        ? <a key={i} href={p} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>{p}</a>
        : <Fragment key={i}>{p}</Fragment>))}
    </div>
  );
}

/** Company chips for a note, plus "Tag a company" search and one-tap suggestions from the text. */
export function CompanyTagger({ value, onChange, text, compact }: { value: string[]; onChange: (ids: string[]) => void; text: string; compact?: boolean }) {
  const { data } = useData();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const companies = useMemo(() => Object.values(data.companies), [data.companies]);
  const suggested = useMemo(() => mentionedCompanies(text, companies, value), [text, companies, value]);
  const matches = useMemo(() => (q.trim() ? suggestCompanies(data, q, 6) : []).filter((c) => !value.includes(c.id)), [data, q, value]);
  const add = (c: Company) => { onChange([...value, c.id]); setQ(""); setActive(0); input.current?.focus(); };
  const tagged = value.map((id) => data.companies[id]).filter(Boolean) as Company[];

  return (
    <div className={`tagger ${compact ? "compact" : ""}`}>
      {tagged.map((c) => (
        <span key={c.id} className="co-tag"><Icon name="building" size={12} />{c.name}
          <button type="button" aria-label={`Untag ${c.name}`} onClick={() => onChange(value.filter((x) => x !== c.id))}><Icon name="x" size={11} /></button>
        </span>
      ))}
      <span className="tagger-input">
        <input ref={input} className="input sm" value={q} placeholder={tagged.length ? "Tag another company" : "Tag a company"} aria-label="Tag a company"
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(matches.length - 1, a + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === "Enter" && matches[active]) { e.preventDefault(); e.stopPropagation(); add(matches[active]); }
            if (e.key === "Escape") setQ("");
          }} />
        {open && matches.length > 0 && (
          <span className="ac-list tagger-ac">
            {matches.map((c, i) => <button type="button" key={c.id} className={`ac-item ${i === active ? "active" : ""}`} onMouseDown={(e) => { e.preventDefault(); add(c); }}><span className="t">{c.name}</span>{c.sector && <span className="s">{c.sector}</span>}</button>)}
          </span>
        )}
        {open && q.trim() && matches.length === 0 && <span className="ac-list tagger-ac"><span className="faint" style={{ padding: "8px 10px", fontSize: 12.5, display: "block" }}>No company called “{q.trim()}” in Companies yet</span></span>}
      </span>
      {suggested.map((c) => <button type="button" key={c.id} className="chip suggest" onClick={() => add(c)} title="Mentioned in this note"><Icon name="plus" size={11} />{c.name}</button>)}
    </div>
  );
}

/** Small "2 notes" badge; hover (or tap) shows the notes with working links. */
export function NotesBadge({ companyId, className }: { companyId: string; className?: string }) {
  const { data } = useData();
  const ui = useUI();
  const notes = useMemo(() => notesForCompany(data, companyId), [data, companyId]);
  // Popup is position: fixed so tables/cards with overflow: hidden can't clip it.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>();
  const show = () => {
    window.clearTimeout(timer.current);
    const r = ref.current?.getBoundingClientRect(); if (!r) return;
    const w = Math.min(340, window.innerWidth - 24);
    setPos({ top: Math.min(r.bottom + 6, window.innerHeight - 160), left: Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) });
  };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setPos(null), 180); };
  useEffect(() => { if (!pos) return; const off = () => setPos(null); window.addEventListener("scroll", off, true); return () => window.removeEventListener("scroll", off, true); }, [pos]);
  if (!notes.length) return null;
  return (
    <span ref={ref} className={`notes-badge ${className ?? ""}`} onClick={(e) => e.stopPropagation()} onMouseEnter={show} onMouseLeave={hide} onKeyDown={(e) => { if (e.key === "Escape") setPos(null); }}>
      <button type="button" className="notes-badge-btn" aria-label={`${notes.length} notes`} aria-expanded={!!pos} onClick={() => (pos ? setPos(null) : show())} onFocus={show} onBlur={hide}><Icon name="edit" size={11} />{notes.length}</button>
      {pos && <span className="notes-pop" role="tooltip" style={{ top: pos.top, left: pos.left }} onMouseEnter={show} onMouseLeave={hide}>
        <span className="notes-pop-head">Notes · {data.companies[companyId]?.name}</span>
        {notes.slice(0, 5).map((n) => (
          <span key={n.id} className={`notes-pop-item ${n.done ? "done" : ""}`}>
            <NoteText text={n.text} className="notes-pop-text" />
            <span className="notes-pop-meta">{n.with ? `${n.with} · ` : ""}{formatDayMonth(n.createdAt.slice(0, 10))}{n.done ? " · discussed" : ""}</span>
          </span>
        ))}
        {notes.length > 5 && <span className="faint" style={{ fontSize: 12 }}>+{notes.length - 5} more</span>}
        <button type="button" className="linklike" style={{ fontSize: 12.5, alignSelf: "flex-start" }} onFocus={show} onBlur={hide} onClick={() => ui.navigate({ page: "notes", companyId, nonce: Date.now() })}>Open in Notes</button>
      </span>}
    </span>
  );
}

/** Notes section for a company (preview drawer and company page), with quick add. */
export function CompanyNotes({ company }: { company: Company }) {
  const { data, upsertNote } = useData();
  const ui = useUI();
  const notes = useMemo(() => notesForCompany(data, company.id), [data, company.id]);
  const [text, setText] = useState("");
  const add = async () => {
    const t = text.trim(); if (!t) return;
    const now = new Date().toISOString();
    await upsertNote({ id: uid("n"), text: t, companyIds: [company.id], createdAt: now, updatedAt: now });
    setText(""); ui.toast(`Note added to ${company.name}`);
  };
  return (
    <div className="co-notes">
      {notes.map((n) => (
        <div key={n.id} className="co-note">
          <Icon name={n.pinned ? "pin" : "edit"} size={13} />
          <div style={{ minWidth: 0 }}>
            {n.title?.trim() && <div className="co-note-title">{n.title}</div>}
            <NoteText text={n.text} />
            <div className="note-meta">{n.with && <span className="note-with">{n.with}</span>}<span>{formatDayMonth(n.createdAt.slice(0, 10))}</span></div>
          </div>
        </div>
      ))}
      <div className="row" style={{ gap: 6 }}>
        <input className="input sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Add a note about ${company.name}`} aria-label={`Add a note about ${company.name}`}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
        <button className="btn sm" disabled={!text.trim()} onClick={add}><Icon name="plus" size={13} />Add</button>
      </div>
    </div>
  );
}


/** CHANGED: pinned (still open) notes on the Today page. */
export function PinnedNotesCard() {
  const { data } = useData();
  const ui = useUI();
  const pinned = Object.values(data.notes ?? {}).filter((n) => n.pinned && !n.done).sort((a, b) => (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? ""));
  if (!pinned.length) return null;
  return (
    <div className="card pinned-card">
      <div className="card-head"><h2>Pinned notes <span className="badge brand" style={{ marginLeft: 6 }}>{pinned.length}</span></h2><button className="btn ghost sm" onClick={() => ui.navigate({ page: "notes" })}>Open Notes<Icon name="right" size={14} /></button></div>
      <div className="card-body" style={{ paddingTop: 4 }}>
        {pinned.slice(0, 6).map((n) => (
          <button key={n.id} className="pinned-row" onClick={() => ui.navigate({ page: "notes" })}><Icon name="pin" size={13} /><span>{noteTitleOf(n)}</span></button>
        ))}
      </div>
    </div>
  );
}
