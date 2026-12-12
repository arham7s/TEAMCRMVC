import { useTeam } from "../team/TeamGate";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TeamNote } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { formatDayMonth } from "../lib/dates";
import { uid } from "../lib/text";
import { Icon } from "../ui/Icon";
import { CompanyTagger, NoteText } from "../ui/NoteBits";
import { noteLinks, noteTitleOf } from "../logic/notes";

type Filter = { kind: "company"; id: string } | { kind: "person"; name: string } | { kind: "untagged" } | null;

/**
 * CHANGED: Notes are plain notes now — no "discussed" checkboxes (that's what Reminders is
 * for). Each note is a card showing its title; tap it and the card flips over and opens to
 * the whole note.
 */
export function NotesPage() {
  const { data, upsertNote, deleteNote } = useData();
  const ui = useUI();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [who, setWho] = useState("");
  const [q, setQ] = useState(ui.route.q ?? "");
  useEffect(() => { if (ui.route.q !== undefined) setQ(ui.route.q); }, [ui.route.q, ui.route.nonce]);
  const [filter, setFilter] = useState<Filter>(ui.route.companyId ? { kind: "company", id: ui.route.companyId } : null);
  useEffect(() => { if (ui.route.companyId) setFilter({ kind: "company", id: ui.route.companyId }); }, [ui.route.companyId, ui.route.nonce]);
  const [open, setOpen] = useState<{ id: string; rect: DOMRect } | null>(null);
  const titleBox = useRef<HTMLInputElement>(null);
  const bodyBox = useRef<HTMLTextAreaElement>(null);

  const all = useMemo(() => Object.values(data.notes ?? {}), [data.notes]);
  const matches = (n: TeamNote) => {
    if (filter?.kind === "company" && !n.companyIds?.includes(filter.id)) return false;
    if (filter?.kind === "person" && n.with !== filter.name) return false;
    if (filter?.kind === "untagged" && n.companyIds?.length) return false;
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      const names = (n.companyIds ?? []).map((id) => data.companies[id]?.name ?? "").join(" ");
      if (!`${n.title ?? ""} ${n.text} ${n.with ?? ""} ${names}`.toLowerCase().includes(s)) return false;
    }
    return true;
  };
  const sorted = all.filter(matches).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "") || b.updatedAt.localeCompare(a.updatedAt));
  const pinned = sorted.filter((n) => n.pinned);
  const others = sorted.filter((n) => !n.pinned);
  const people = useMemo(() => [...new Set(all.map((n) => n.with).filter(Boolean) as string[])].sort(), [all]);
  const side = useMemo(() => {
    const co = new Map<string, number>(); const pe = new Map<string, number>(); let untagged = 0;
    for (const n of all) {
      for (const id of n.companyIds ?? []) co.set(id, (co.get(id) ?? 0) + 1);
      if (!n.companyIds?.length) untagged++;
      if (n.with) pe.set(n.with, (pe.get(n.with) ?? 0) + 1);
    }
    return {
      companies: [...co.entries()].filter(([id]) => data.companies[id]).map(([id, c]) => ({ id, name: data.companies[id].name, c })).sort((a, b) => b.c - a.c || a.name.localeCompare(b.name)),
      people: [...pe.entries()].sort((a, b) => b[1] - a[1]), untagged,
    };
  }, [all, data.companies]);

  const add = async () => {
    const body = text.trim(), t = title.trim();
    if (!body && !t) return;
    const now = new Date().toISOString();
    const companyIds = tags.length ? tags : filter?.kind === "company" ? [filter.id] : undefined;
    await upsertNote({ id: uid("n"), title: t || undefined, text: body || t, with: who.trim() || undefined, companyIds, createdAt: now, updatedAt: now });
    setTitle(""); setText(""); setTags([]); setWho("");
    ui.toast("Note saved");
    titleBox.current?.focus();
  };
  const copyAll = async () => {
    const lines = sorted.map((n) => `${noteTitleOf(n)}\n${n.text}`).join("\n\n");
    try { await navigator.clipboard.writeText(lines); ui.toast(`${sorted.length} notes copied`); } catch { ui.toast("Couldn’t copy"); }
  };
  const filterLabel = filter?.kind === "company" ? data.companies[filter.id]?.name ?? "Company" : "";
  const openCard = (n: TeamNote, el: HTMLElement) => setOpen({ id: n.id, rect: el.getBoundingClientRect() });
  const openNote = open ? data.notes?.[open.id] : undefined;

  const team = useTeam();
  const card = (n: TeamNote) => {
    const cos = (n.companyIds ?? []).map((id) => data.companies[id]).filter(Boolean);
    const links = noteLinks(n.text).length;
    return (
      <button key={n.id} type="button" className={`ncard ${n.pinned ? "pinned" : ""} ${open?.id === n.id ? "away" : ""}`} data-id={n.id}
        onClick={(e) => openCard(n, e.currentTarget)} aria-label={`Open note: ${noteTitleOf(n)}`}>
        <span className="ncard-top">
          {n.pinned && <span className="ncard-pin" aria-label="Pinned"><Icon name="pin" size={12} /></span>}
          {links > 0 && <span className="ncard-link"><Icon name="link" size={11} />{links > 1 ? links : ""}</span>}
          {/* CHANGED (Deal Desk): shared notes are marked; a teammate's shows who wrote it. */}
          {n.shared && <span className="ncard-shared">{n.createdBy && n.createdBy !== team.me.id ? team.nameOf(n.createdBy) : "Shared"}</span>}
        </span>
        <span className="ncard-title">{noteTitleOf(n)}</span>
        <span className="ncard-foot">
          {cos.slice(0, 2).map((c) => <span key={c!.id} className="co-tag sm">{c!.name}</span>)}
          {cos.length > 2 && <span className="faint">+{cos.length - 2}</span>}
          {n.with && <span className="note-with">{n.with}</span>}
          <span className="ncard-date">{formatDayMonth(n.updatedAt.slice(0, 10))}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="notes-page">
      <div className="page-head">
        <div><h1>Notes</h1><div className="sub">Your notes — give each a title and tap a card to open it. Tag a company and the note shows up there too.</div></div>
        {sorted.length > 0 && <button className="btn" onClick={copyAll}><Icon name="copy" size={14} />Copy notes</button>}
      </div>

      <div className="card note-compose">
        <input ref={titleBox} className="note-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title — e.g. Data room checklist" aria-label="Note title" autoFocus
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (e.metaKey || e.ctrlKey) void add(); else bodyBox.current?.focus(); } }} />
        <textarea ref={bodyBox} className="note-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write the note… (⌘/Ctrl+Enter to save)" aria-label="New note"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void add(); } }} />
        <div className="row wrap" style={{ gap: 8, alignItems: "flex-start" }}>
          <CompanyTagger value={tags} onChange={setTags} text={`${title}\n${text}`} />
          <input className="input sm" style={{ width: 190 }} value={who} onChange={(e) => setWho(e.target.value)} placeholder="With (optional)" list="note-people" aria-label="Discuss with" />
          <datalist id="note-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
          {!tags.length && filter?.kind === "company" && <span className="faint" style={{ fontSize: 12.5, alignSelf: "center" }}>Will be tagged to {filterLabel}</span>}
          <button className="btn primary sm" style={{ marginLeft: "auto" }} disabled={!text.trim() && !title.trim()} onClick={add}><Icon name="plus" size={14} />Add note</button>
        </div>
      </div>

      <div className="notes-toolbar">
        <div className="notes-search"><Icon name="search" size={14} /><input className="input sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" /></div>
        <span className="faint" style={{ fontSize: 12.5 }}>{sorted.length} {sorted.length === 1 ? "note" : "notes"}</span>
      </div>

      {(side.companies.length > 0 || side.people.length > 0) && (
        <div className="notes-filters" role="group" aria-label="Filter notes">
          <button className={`nf-chip ${!filter ? "on" : ""}`} onClick={() => setFilter(null)}>All</button>
          {side.companies.map((c) => (
            <button key={c.id} className={`nf-chip ${filter?.kind === "company" && filter.id === c.id ? "on" : ""}`} onClick={() => setFilter(filter?.kind === "company" && filter.id === c.id ? null : { kind: "company", id: c.id })}>
              <Icon name="building" size={12} />{c.name}<span className="num">{c.c}</span>
            </button>
          ))}
          {side.people.map(([p, n]) => (
            <button key={p} className={`nf-chip person ${filter?.kind === "person" && filter.name === p ? "on" : ""}`} onClick={() => setFilter(filter?.kind === "person" && filter.name === p ? null : { kind: "person", name: p })}>
              <Icon name="ics" size={12} />{p}<span className="num">{n}</span>
            </button>
          ))}
          {side.untagged > 0 && <button className={`nf-chip ${filter?.kind === "untagged" ? "on" : ""}`} onClick={() => setFilter(filter?.kind === "untagged" ? null : { kind: "untagged" })}>No company<span className="num">{side.untagged}</span></button>}
        </div>
      )}

      {sorted.length === 0 && <p className="faint" style={{ fontSize: 13, padding: "8px 2px" }}>{filter || q ? "No notes match." : "No notes yet — add one above."}</p>}
      {pinned.length > 0 && (
        <section className="ngrid-sec" aria-label="Pinned notes">
          <div className="ngrid-head"><Icon name="pin" size={13} />Pinned<span className="num">{pinned.length}</span></div>
          <div className="ngrid">{pinned.map(card)}</div>
        </section>
      )}
      {others.length > 0 && (
        <section className="ngrid-sec" aria-label="Notes">
          {pinned.length > 0 && <div className="ngrid-head">Notes<span className="num">{others.length}</span></div>}
          <div className="ngrid">{others.map(card)}</div>
        </section>
      )}

      {open && openNote && <NoteFlip key={open.id} note={openNote} from={open.rect} onClose={() => setOpen(null)}
        onSave={(p) => upsertNote({ ...openNote, ...p, updatedAt: new Date().toISOString() })}
        onDelete={async () => { const n = openNote; setOpen(null); await deleteNote(n.id); ui.toast("Note deleted", { action: { label: "Undo", run: () => void upsertNote(n) } }); }}
        onFilterCompany={(id) => { setOpen(null); setFilter({ kind: "company", id }); }} />}
    </div>
  );
}

/** The card flies to the middle of the screen and flips over to show the whole note. */
function NoteFlip({ note, from, onClose, onSave, onDelete, onFilterCompany }: {
  note: TeamNote; from: DOMRect; onClose: () => void;
  onSave: (p: Partial<TeamNote>) => Promise<void> | void; onDelete: () => void; onFilterCompany: (id: string) => void;
}) {
  const { data } = useData();
  const ui = useUI();
  const [phase, setPhase] = useState<"start" | "open" | "closing">("start");
  const [editing, setEditing] = useState(false);
  const [t, setT] = useState(note.title ?? "");
  const [body, setBody] = useState(note.text);
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  useLayoutEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setPhase("open"))); return () => cancelAnimationFrame(r); }, []);
  const close = () => { if (phase === "closing") return; setPhase("closing"); window.setTimeout(onClose, reduce ? 0 : 430); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); if (editing) setEditing(false); else close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(780, vw - 24), h = Math.min(Math.round(vh * 0.84), 720);
  const target = { left: (vw - w) / 2, top: Math.max(12, (vh - h) / 2), width: w, height: h };
  const at = phase === "open" ? target : { left: from.left, top: from.top, width: from.width, height: from.height };
  const flipped = phase === "open";
  const cos = (note.companyIds ?? []).map((id) => data.companies[id]).filter(Boolean);
  const save = async () => {
    const b = body.trim(), tt = t.trim();
    if (!b && !tt) return;
    await onSave({ title: tt || "", text: b || tt });
    setEditing(false);
    ui.toast("Note saved");
  };
  const copy = async () => { try { await navigator.clipboard.writeText(`${noteTitleOf(note)}\n\n${note.text}`); ui.toast("Note copied"); } catch { ui.toast("Couldn’t copy"); } };
  const pin = () => void onSave(note.pinned ? { pinned: false, pinnedAt: "" } : { pinned: true, pinnedAt: new Date().toISOString() });
  // CHANGED (Deal Desk): notes are private; the writer can share one with the team.
  const team = useTeam();
  const own = !note.createdBy || note.createdBy === team.me.id;
  const share = () => { void onSave({ shared: !note.shared }); ui.toast(note.shared ? "Note is private again" : "Shared with the team"); };

  return createPortal(
    <div className={`nflip-layer ${phase}`} role="dialog" aria-modal="true" aria-label={noteTitleOf(note)}>
      <div className="nflip-backdrop" onClick={close} />
      <div className="nflip" style={{ left: at.left, top: at.top, width: at.width, height: at.height }}>
        <div className={`nflip-inner ${flipped ? "flipped" : ""} ${reduce ? "reduce" : ""}`}>
          <div className="nflip-face front ncard">
            <span className="ncard-title">{noteTitleOf(note)}</span>
          </div>
          <div className="nflip-face back">
            <div className="nflip-head">
              {editing
                ? <input className="note-title-input" value={t} onChange={(e) => setT(e.target.value)} placeholder="Title" aria-label="Edit title" autoFocus />
                : <h2 className="nflip-title">{noteTitleOf(note)}</h2>}
              <div className="nflip-actions">
                {!editing && <>
                  {own && <button className={`icon-btn ${note.shared ? "on" : ""}`} onClick={share} aria-pressed={!!note.shared} aria-label={note.shared ? "Make private" : "Share with team"} title={note.shared ? "Shared with the team — click to make private" : "Share with the team"}><Icon name="user" size={15} /></button>}
                  <button className={`icon-btn ${note.pinned ? "on" : ""}`} onClick={pin} aria-pressed={!!note.pinned} aria-label={note.pinned ? "Unpin note" : "Pin note"} title={note.pinned ? "Unpin" : "Pin"}><Icon name="pin" size={15} /></button>
                  <button className="icon-btn" onClick={() => void copy()} aria-label="Copy note" title="Copy"><Icon name="copy" size={15} /></button>
                  <button className="icon-btn" onClick={() => { setT(note.title ?? ""); setBody(note.text); setEditing(true); }} aria-label="Edit note" title="Edit"><Icon name="edit" size={15} /></button>
                  <button className="icon-btn" onClick={onDelete} aria-label="Delete note" title="Delete"><Icon name="trash" size={15} /></button>
                </>}
                <button className="icon-btn" onClick={close} aria-label="Close note" title="Close (Esc)"><Icon name="x" size={16} /></button>
              </div>
            </div>
            <div className="nflip-meta">
              {cos.map((c) => <button key={c!.id} className="co-tag sm" onClick={() => onFilterCompany(c!.id)} title={`Show notes for ${c!.name}`}>{c!.name}</button>)}
              {note.with && <span className="note-with">{note.with}</span>}
              <span className="faint">Updated {formatDayMonth(note.updatedAt.slice(0, 10))}</span>
            </div>
            <div className="nflip-body">
              {editing ? (
                <textarea className="textarea nflip-edit" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Edit note"
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); } }} />
              ) : (
                <div onDoubleClick={() => { setT(note.title ?? ""); setBody(note.text); setEditing(true); }}><NoteText text={note.text} className="note-text nflip-text" /></div>
              )}
            </div>
            <div className="nflip-foot">
              {editing ? <>
                <span className="faint" style={{ fontSize: 12 }}>⌘/Ctrl+Enter to save · Esc to cancel</span>
                <span style={{ flex: 1 }} />
                <button className="btn ghost sm" onClick={() => setEditing(false)}>Cancel</button>
                <button className="btn primary sm" onClick={() => void save()}>Save</button>
              </> : <CompanyTagger compact value={note.companyIds ?? []} text={note.text} onChange={(ids) => void onSave({ companyIds: ids })} />}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
