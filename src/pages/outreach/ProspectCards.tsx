import { useEffect, useState } from "react";
import type { Conviction, OutreachEvent, Prospect, ProspectStatus } from "../../domain/types";
import { optionTone } from "../../domain/options";
import { CONVICTIONS, NO_SECTOR, PROSPECT_STATUSES, linkedinUrl, sectorGroups, type ProspectDraft } from "../../logic/prospects";
import { formatDate, formatDayMonth } from "../../lib/dates";
import { CompanyAvatar, Field, Modal, Pill } from "../../ui/primitives";
import { Icon } from "../../ui/Icon";

type Lane = Conviction | "none";
const LANES: { value: Lane; title: string; hint: string }[] = [
  ...CONVICTIONS.map((c) => ({ value: c.value as Lane, title: c.label, hint: c.hint })),
  { value: "none", title: "Not rated yet", hint: "Pick a conviction on each card" },
];

type CardProps = Parameters<typeof ProspectBoard>[0];

const OPEN_KEY = "vcworklog.sectorOpen";
function readOpen(): Record<string, boolean> { try { return JSON.parse(localStorage.getItem(OPEN_KEY) || "{}"); } catch { return {}; } }

/**
 * CHANGED: one collapsible section per sector (largest first). Sections start closed so
 * 200+ companies stay scannable; open state is remembered on this device.
 */
export function SectorBoard({ rows, focus, onRenameSector, ...card }: CardProps & { focus?: string; onRenameSector: (key: string, label: string, items: Prospect[]) => void }) {
  const groups = sectorGroups(rows);
  const [open, setOpen] = useState<Record<string, boolean>>(readOpen);
  const save = (v: Record<string, boolean>) => { setOpen(v); try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); } catch { /* ignore */ } };
  const single = groups.length === 1 || !!focus;
  const anyOpen = groups.some((g) => open[g.key]);
  return (
    <div className="lanes">
      {!single && (
        <div className="row" style={{ gap: 6, marginBottom: -8 }}>
          <span className="faint" style={{ fontSize: 12.5 }}>{groups.length} sectors · tap a sector to open it</span>
          <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => save(anyOpen ? {} : Object.fromEntries(groups.map((g) => [g.key, true])))}>{anyOpen ? "Collapse all" : "Expand all"}</button>
        </div>
      )}
      {groups.map((g) => {
        const shut = single ? false : !open[g.key];
        const high = g.items.filter((p) => p.conviction === "high").length;
        const contacted = g.items.filter((p) => p.status === "contacted").length;
        const fresh = g.items.filter((p) => p.status === "new" || p.status === "shortlisted").length;
        return (
          <section key={g.key} className={`lane sector-lane ${shut ? "shut" : ""}`} aria-label={g.label}>
            <div className="sector-bar">
              <button className="lane-head" onClick={() => !single && save({ ...open, [g.key]: shut })} aria-expanded={!shut}>
                <Icon name={shut ? "right" : "down"} size={15} className="sector-chev" />
                <h2>{g.label}</h2>
                <span className="lane-count sector-count num">{g.items.length}</span>
                <span className="sector-stats">
                  {high > 0 && <span className="cv-high-text">{high} high</span>}
                  {fresh > 0 && <span>{fresh} to contact</span>}
                  {contacted > 0 && <span>{contacted} contacted</span>}
                </span>
              </button>
              {g.key !== NO_SECTOR && <button className="icon-btn" title="Rename sector" aria-label={`Rename ${g.label}`} onClick={() => onRenameSector(g.key, g.label, g.items)}><Icon name="edit" size={14} /></button>}
            </div>
            {!shut && <div className="p-grid">{g.items.map((p) => <ProspectCard key={p.id} p={p} prior={card.priorOutreach(p)} {...card} />)}</div>}
          </section>
        );
      })}
    </div>
  );
}

/** Conviction lanes of prospect cards: easier to scan than spreadsheet rows. */
export function ProspectBoard({ rows, onConviction, onStatus, onReachOut, onEdit, onRemove, onHistory, onCopy, priorOutreach, onMove, onOpen }: {
  rows: Prospect[];
  onConviction: (p: Prospect, c: Conviction | undefined) => void;
  onStatus: (p: Prospect, s: ProspectStatus) => void;
  onReachOut: (p: Prospect) => void;
  onEdit: (p: Prospect) => void;
  onRemove: (p: Prospect) => void;
  onHistory: (p: Prospect) => void;
  onCopy: (label: string, v: string) => void;
  priorOutreach: (p: Prospect) => string | undefined;
  onMove?: (p: Prospect) => void; // NEW: move between Direct outreach and events
  onOpen?: (p: Prospect) => void; // NEW: tap a card → details panel
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  return (
    <div className="lanes">
      {LANES.map((lane) => {
        const list = rows.filter((p) => (p.conviction ?? "none") === lane.value);
        if (!list.length && lane.value === "none") return null;
        const shut = collapsed[lane.value];
        return (
          <section key={lane.value} className={`lane cv-${lane.value}`} aria-label={lane.title}>
            <button className="lane-head" onClick={() => setCollapsed((c) => ({ ...c, [lane.value]: !shut }))} aria-expanded={!shut}>
              <span className="cv-dot" />
              <h2>{lane.title}</h2>
              <span className="lane-count num">{list.length}</span>
              <span className="faint lane-hint">{lane.hint}</span>
              <Icon name={shut ? "right" : "down"} size={15} className="lane-chev" />
            </button>
            {!shut && (list.length === 0
              ? <div className="lane-empty">No companies here yet. Rate a card {lane.value === "high" ? "High" : lane.value === "medium" ? "Medium" : "Low"} to move it here.</div>
              : (
                <div className="p-grid">
                  {list.map((p) => <ProspectCard key={p.id} p={p} prior={priorOutreach(p)} {...{ onConviction, onStatus, onReachOut, onEdit, onRemove, onHistory, onCopy, onMove, onOpen }} />)}
                </div>
              ))}
          </section>
        );
      })}
    </div>
  );
}

function ProspectCard({ p, prior, onConviction, onStatus, onReachOut, onEdit, onRemove, onHistory, onCopy, onMove, onOpen, collapsible }: {
  p: Prospect; prior?: string;
  onMove?: (p: Prospect) => void;
  onOpen?: (p: Prospect) => void;
  /** NEW: event view — card starts as a one-line header and opens on tap. */
  collapsible?: boolean;
  onConviction: (p: Prospect, c: Conviction | undefined) => void;
  onStatus: (p: Prospect, s: ProspectStatus) => void;
  onReachOut: (p: Prospect) => void;
  onEdit: (p: Prospect) => void;
  onRemove: (p: Prospect) => void;
  onHistory: (p: Prospect) => void;
  onCopy: (label: string, v: string) => void;
}) {
  const status = PROSPECT_STATUSES.find((s) => s.value === p.status)!;
  const [open, setOpen] = useState(false);
  const head = (
    <>
      <CompanyAvatar name={p.company} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <h3 className="p-name">{p.company}</h3>
        <div className="p-sub">{[p.founder, p.sector].filter(Boolean).join(" · ") || "No founder or sector yet"}</div>
      </div>
      <Pill tone={optionTone(PROSPECT_STATUSES, p.status)}>{status.label}{p.contactedOn ? ` · ${formatDayMonth(p.contactedOn)}` : ""}</Pill>
    </>
  );
  // NEW: collapsed company card inside an event.
  if (collapsible && !open) {
    return (
      <article className={`p-card p-fold ps-${p.status} cv-${p.conviction ?? "none"}`}>
        <button className="p-head p-fold-btn" onClick={() => setOpen(true)} aria-expanded={false}>
          {head}
          <Icon name="right" size={15} className="sector-chev" />
        </button>
      </article>
    );
  }
  // NEW: the whole card opens the details panel; buttons, links and menus inside keep their own action.
  const open$ = onOpen ? {
    tabIndex: 0, role: "button" as const, "aria-label": `Open ${p.company}`,
    onClick: (e: { target: EventTarget }) => { if (!(e.target as HTMLElement).closest("button, a, input, select, textarea, [role=menu]")) onOpen(p); },
    onKeyDown: (e: { key: string; target: EventTarget; currentTarget: EventTarget; preventDefault: () => void }) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); onOpen(p); } },
  } : {};
  return (
    <article className={`p-card ps-${p.status} cv-${p.conviction ?? "none"} ${onOpen ? "p-click" : ""} ${collapsible ? "p-fold open" : ""}`} {...open$}>
      {collapsible
        ? <button className="p-head p-fold-btn" onClick={() => setOpen(false)} aria-expanded>{head}<Icon name="down" size={15} className="sector-chev" /></button>
        : <header className="p-head">{head}</header>}

      {p.notes ? <p className="p-why">{p.notes}</p> : <button className="p-why empty linklike" onClick={() => onEdit(p)}>+ Add why it’s interesting</button>}
      {onOpen && <span className="p-open-hint" aria-hidden>View details <Icon name="arrow" size={12} /></span>}
      {prior && <div className="cell-note">Reached out before · {formatDayMonth(prior)}</div>}

      {(p.email || p.phone || p.linkedin) && (
        <div className="p-contacts">
          {p.email && <button className="p-chip" onClick={() => onCopy("Email", p.email!)} title={`Copy ${p.email}`}><Icon name="mail" size={12} /><span>{p.email}</span></button>}
          {p.phone && <button className="p-chip" onClick={() => onCopy("Phone", p.phone!)} title={`Copy ${p.phone}`}><Icon name="calls" size={12} /><span>{p.phone}</span></button>}
          {p.linkedin && <a className="p-chip" href={linkedinUrl(p.linkedin)} target="_blank" rel="noreferrer noopener"><Icon name="link" size={12} /><span>LinkedIn</span></a>}
        </div>
      )}

      <footer className="p-foot">
        <div className="cv-picker" role="radiogroup" aria-label={`${p.company} conviction`}>
          {CONVICTIONS.map((c) => (
            <button key={c.value} role="radio" aria-checked={p.conviction === c.value} className={`cv-opt cv-${c.value} ${p.conviction === c.value ? "on" : ""}`}
              onClick={() => onConviction(p, p.conviction === c.value ? undefined : c.value)} title={c.label}>{c.short}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 2, marginLeft: "auto" }}>
          {p.status === "contacted" && p.companyId
            ? <button className="btn ghost sm" onClick={() => onHistory(p)}>History<Icon name="right" size={13} /></button>
            : <button className="btn soft sm" onClick={() => onReachOut(p)} disabled={p.status === "skip"}><Icon name="outreach" size={13} />Reach out</button>}
          <CardMenu p={p} onEdit={onEdit} onRemove={onRemove} onStatus={onStatus} onMove={onMove} />
        </div>
      </footer>
    </article>
  );
}

function CardMenu({ p, onEdit, onRemove, onStatus, onMove }: { p: Prospect; onEdit: (p: Prospect) => void; onRemove: (p: Prospect) => void; onStatus: (p: Prospect, s: ProspectStatus) => void; onMove?: (p: Prospect) => void }) {
  const [open, setOpen] = useState(false);
  const item = (label: string, icon: string, fn: () => void, danger = false) => (
    <button role="menuitem" className={danger ? "danger" : ""} onClick={() => { setOpen(false); fn(); }}><Icon name={icon} size={15} /> {label}</button>
  );
  return (
    <div style={{ position: "relative" }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button className="icon-btn" aria-label={`More for ${p.company}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="more" /></button>
      {open && (
        <div className="menu" role="menu">
          {item("Edit details", "edit", () => onEdit(p))}
          {p.status !== "shortlisted" && p.status !== "contacted" && item("Shortlist", "flag", () => onStatus(p, "shortlisted"))}
          {p.status !== "new" && p.status !== "contacted" && item("Move back to New", "repeat", () => onStatus(p, "new"))}
          {p.status !== "skip" && item("Not a fit", "x", () => onStatus(p, "skip"))}
          {onMove && item(p.eventId ? "Move to…" : "Move to an event…", "folder", () => onMove(p))}
          {item("Remove", "trash", () => onRemove(p), true)}
        </div>
      )}
    </div>
  );
}

export function EditProspectModal({ p, onClose, onSave, title, saveLabel }: { p: Prospect; onClose: () => void; onSave: (d: ProspectDraft) => void; title?: string; saveLabel?: string }) {
  const [v, setV] = useState<ProspectDraft>({ company: p.company, founder: p.founder, phone: p.phone, email: p.email, linkedin: p.linkedin, sector: p.sector, notes: p.notes, conviction: p.conviction });
  const set = (k: keyof ProspectDraft) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal title={title ?? `Edit ${p.company}`} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!v.company.trim()} onClick={() => onSave(v)}>{saveLabel ?? "Save"}</button>
    </>}>
      <div className="stack">
        <div className="grid-2">
          <Field label="Company" htmlFor="ep-co"><input id="ep-co" className="input" value={v.company} onChange={set("company")} autoFocus={!p.company} /></Field>
          <Field label="Founder" optional htmlFor="ep-f"><input id="ep-f" className="input" value={v.founder ?? ""} onChange={set("founder")} /></Field>
          <Field label="Sector" optional htmlFor="ep-s"><input id="ep-s" className="input" value={v.sector ?? ""} onChange={set("sector")} /></Field>
          <Field label="Phone" optional htmlFor="ep-p"><input id="ep-p" className="input" inputMode="tel" value={v.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="Email" optional htmlFor="ep-e"><input id="ep-e" className="input" inputMode="email" value={v.email ?? ""} onChange={set("email")} /></Field>
          <Field label="LinkedIn" optional htmlFor="ep-l"><input id="ep-l" className="input" value={v.linkedin ?? ""} onChange={set("linkedin")} /></Field>
        </div>
        <Field label="Why it’s interesting" optional htmlFor="ep-n"><textarea id="ep-n" className="textarea" value={v.notes ?? ""} onChange={set("notes")} /></Field>
        <div className="field"><span className="field-label">Conviction</span>
          <div className="cv-picker lg">{CONVICTIONS.map((c) => <button key={c.value} type="button" className={`cv-opt cv-${c.value} ${v.conviction === c.value ? "on" : ""}`} onClick={() => setV({ ...v, conviction: v.conviction === c.value ? undefined : c.value })}>{c.short}</button>)}</div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ NEW: events */

const EVENT_OPEN_KEY = "vcworklog.eventOpen";
function readEventOpen(): Record<string, boolean> { try { return JSON.parse(localStorage.getItem(EVENT_OPEN_KEY) || "{}"); } catch { return {}; } }

/**
 * NEW: one collapsible card per event (newest first). Opening an event shows a
 * collapsible card for every company met there.
 */
export function EventBoard({ rows, events, filtering, reveal, onAdd, onPaste, onEditEvent, ...card }: CardProps & {
  events: OutreachEvent[];
  /** open this event (after creating it or pasting into it) */
  reveal?: { id: string };
  /** a search or status filter is on — hide empty events and open the rest */
  filtering: boolean;
  onAdd: (ev: OutreachEvent) => void;
  onPaste: (ev: OutreachEvent) => void;
  onEditEvent: (ev: OutreachEvent) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>(readEventOpen);
  const save = (v: Record<string, boolean>) => { setOpen(v); try { localStorage.setItem(EVENT_OPEN_KEY, JSON.stringify(v)); } catch { /* ignore */ } };
  useEffect(() => { if (reveal) save({ ...readEventOpen(), [reveal.id]: true }); }, [reveal]);
  const byEvent = new Map<string, Prospect[]>();
  rows.forEach((p) => { if (p.eventId) byEvent.set(p.eventId, [...(byEvent.get(p.eventId) ?? []), p]); });
  const list = [...events]
    .sort((a, b) => (b.date ?? b.createdAt.slice(0, 10)).localeCompare(a.date ?? a.createdAt.slice(0, 10)))
    .filter((ev) => !filtering || byEvent.has(ev.id));
  const anyOpen = list.some((ev) => open[ev.id]);
  if (!list.length) return null;
  return (
    <div className="lanes">
      <div className="row" style={{ gap: 6, marginBottom: -8 }}>
        <span className="faint" style={{ fontSize: 12.5 }}>{list.length} {list.length === 1 ? "event" : "events"} · tap an event to see its companies</span>
        <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => save(anyOpen ? {} : Object.fromEntries(list.map((ev) => [ev.id, true])))}>{anyOpen ? "Collapse all" : "Expand all"}</button>
      </div>
      {list.map((ev) => {
        const items = byEvent.get(ev.id) ?? [];
        const shut = filtering ? false : !open[ev.id];
        const high = items.filter((p) => p.conviction === "high").length;
        const contacted = items.filter((p) => p.status === "contacted").length;
        const shortlisted = items.filter((p) => p.status === "shortlisted").length;
        const meta = [ev.date && formatDate(ev.date), ev.location].filter(Boolean).join(" · ");
        return (
          <section key={ev.id} className={`lane sector-lane event-lane ${shut ? "shut" : ""}`} aria-label={ev.name}>
            <div className="sector-bar">
              <button className="lane-head" onClick={() => !filtering && save({ ...open, [ev.id]: shut })} aria-expanded={!shut}>
                <Icon name={shut ? "right" : "down"} size={15} className="sector-chev" />
                <span className="event-title">
                  <h2>{ev.name}</h2>
                  {meta && <span className="event-meta"><Icon name="calendar" size={12} />{meta}</span>}
                </span>
                <span className="lane-count sector-count num">{items.length}</span>
                <span className="sector-stats">
                  {high > 0 && <span className="cv-high-text">{high} high</span>}
                  {shortlisted > 0 && <span>{shortlisted} shortlisted</span>}
                  {contacted > 0 && <span>{contacted} contacted</span>}
                </span>
              </button>
              <button className="icon-btn" title="Edit event" aria-label={`Edit ${ev.name}`} onClick={() => onEditEvent(ev)}><Icon name="edit" size={14} /></button>
            </div>
            {!shut && (
              <div className="stack" style={{ gap: 10 }}>
                {ev.notes && <p className="faint event-notes">{ev.notes}</p>}
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn soft sm" onClick={() => onAdd(ev)}><Icon name="plus" size={13} />Add company</button>
                  <button className="btn ghost sm" onClick={() => onPaste(ev)}><Icon name="paste" size={13} />Paste list</button>
                </div>
                {items.length === 0
                  ? <div className="lane-empty">No companies from this event yet. Add one, or paste the list you collected.</div>
                  : <div className="p-grid p-fold-grid">{items.map((p) => <ProspectCard key={p.id} p={p} prior={card.priorOutreach(p)} collapsible {...card} />)}</div>}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** NEW: create, rename or delete an event. */
export function EventModal({ ev, count, onClose, onSave, onDelete }: { ev?: OutreachEvent; count: number; onClose: () => void; onSave: (v: Pick<OutreachEvent, "name" | "date" | "location" | "notes">) => void; onDelete?: () => void }) {
  const [v, setV] = useState({ name: ev?.name ?? "", date: ev?.date ?? "", location: ev?.location ?? "", notes: ev?.notes ?? "" });
  const ok = v.name.trim().length > 0;
  const submit = () => ok && onSave({ name: v.name.trim(), date: v.date || undefined, location: v.location.trim() || undefined, notes: v.notes.trim() || undefined });
  return (
    <Modal title={ev ? `Edit ${ev.name}` : "New event"} onClose={onClose} footer={<>
      {ev && onDelete && <button className="btn ghost danger-text" style={{ marginRight: "auto" }} onClick={onDelete}><Icon name="trash" size={14} />Delete event</button>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!ok} onClick={submit}>{ev ? "Save" : "Create event"}</button>
    </>}>
      <div className="stack">
        <Field label="Event name" htmlFor="ev-name">
          <input id="ev-name" className="input" autoFocus value={v.name} placeholder="e.g. TiE Mumbai demo day" onChange={(e) => setV({ ...v, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
        </Field>
        <div className="grid-2">
          <Field label="Date" optional htmlFor="ev-date"><input id="ev-date" type="date" className="input" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
          <Field label="Location" optional htmlFor="ev-loc"><input id="ev-loc" className="input" value={v.location} placeholder="City or venue" onChange={(e) => setV({ ...v, location: e.target.value })} /></Field>
        </div>
        <Field label="Notes" optional htmlFor="ev-notes"><textarea id="ev-notes" className="textarea" rows={3} value={v.notes} placeholder="Who you met, themes, follow-up plan" onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        {ev && count > 0 && <div className="faint" style={{ fontSize: 12.5 }}>{count} {count === 1 ? "company is" : "companies are"} filed under this event.</div>}
      </div>
    </Modal>
  );
}

/** NEW: move a company to Direct outreach, an existing event, or a new one. */
export function MoveModal({ p, events, onClose, onMove, onNewEvent }: { p: Prospect; events: OutreachEvent[]; onClose: () => void; onMove: (eventId: string | undefined) => void; onNewEvent: () => void }) {
  const opt = (id: string | undefined, label: string, sub?: string) => {
    const here = (p.eventId ?? undefined) === id;
    return (
      <button key={id ?? "direct"} className={`move-opt ${here ? "on" : ""}`} disabled={here} onClick={() => onMove(id)}>
        <Icon name={id ? "calendar" : "outreach"} size={15} />
        <span style={{ flex: 1, minWidth: 0 }}><b>{label}</b>{sub && <span className="faint"> · {sub}</span>}</span>
        {here && <span className="faint" style={{ fontSize: 12 }}>Here now</span>}
      </button>
    );
  };
  return (
    <Modal title={`Move ${p.company}`} onClose={onClose} footer={<button className="btn ghost" onClick={onClose}>Cancel</button>}>
      <div className="stack" style={{ gap: 6 }}>
        {opt(undefined, "Direct outreach")}
        {[...events].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).map((ev) => opt(ev.id, ev.name, [ev.date && formatDate(ev.date), ev.location].filter(Boolean).join(" · ") || undefined))}
        <button className="move-opt" onClick={onNewEvent}><Icon name="plus" size={15} /><span style={{ flex: 1 }}><b>New event…</b></span></button>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------- NEW: company details panel */

const STATUS_STEPS: ProspectStatus[] = ["new", "shortlisted", "contacted", "skip"];

/**
 * NEW: side panel with everything about one company. ← / → (or J / K) step
 * through the companies currently shown; Esc closes.
 */
export function ProspectDrawer({ p, eventName, prior, index, total, onPrev, onNext, onClose, onConviction, onStatus, onReachOut, onEdit, onRemove, onHistory, onCopy, onMove }: {
  p: Prospect; eventName?: string; prior?: string; index: number; total: number;
  onPrev?: () => void; onNext?: () => void; onClose: () => void;
  onConviction: (p: Prospect, c: Conviction | undefined) => void;
  onStatus: (p: Prospect, s: ProspectStatus) => void;
  onReachOut: (p: Prospect) => void;
  onEdit: (p: Prospect) => void;
  onRemove: (p: Prospect) => void;
  onHistory: (p: Prospect) => void;
  onCopy: (label: string, v: string) => void;
  onMove?: (p: Prospect) => void;
}) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (document.querySelectorAll(".overlay").length > 1) return; // a modal is open on top
      if (e.key === "Escape") onClose();
      else if ((e.key === "ArrowLeft" || e.key === "k") && onPrev) onPrev();
      else if ((e.key === "ArrowRight" || e.key === "j") && onNext) onNext();
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [onClose, onPrev, onNext]);
  const wa = p.phone ? p.phone.replace(/[^0-9]/g, "") : "";
  const contacted = p.status === "contacted" && p.companyId;
  return (
    <div className="overlay right" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={`drawer pd cv-${p.conviction ?? "none"}`} role="dialog" aria-modal="true" aria-label={p.company}>
        <div className="drawer-head pd-nav">
          <div className="row" style={{ gap: 4 }}>
            <button className="icon-btn" onClick={onPrev} disabled={!onPrev} aria-label="Previous company" title="Previous (←)"><Icon name="left" /></button>
            <button className="icon-btn" onClick={onNext} disabled={!onNext} aria-label="Next company" title="Next (→)"><Icon name="right" /></button>
            <span className="faint num" style={{ fontSize: 12.5, marginLeft: 4 }}>{index + 1} of {total}</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)"><Icon name="x" /></button>
        </div>

        <div className="pd-hero" key={p.id}>
          <div className="pd-avatar"><CompanyAvatar name={p.company} size="lg" /></div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="pd-name">{p.company}</h2>
            {p.founder && <div className="pd-founder">{p.founder}</div>}
            <div className="pd-tags">
              {p.sector && <span className="pd-tag">{p.sector}</span>}
              <span className="pd-tag"><Icon name={eventName ? "calendar" : "outreach"} size={12} />{eventName ?? "Direct outreach"}</span>
              <Pill tone={optionTone(PROSPECT_STATUSES, p.status)}>{PROSPECT_STATUSES.find((s) => s.value === p.status)!.label}{p.contactedOn ? ` · ${formatDayMonth(p.contactedOn)}` : ""}</Pill>
            </div>
          </div>
        </div>

        <div className="drawer-body pd-body" key={p.id + "b"}>
          <div className="pd-actions">
            {contacted
              ? <button className="btn primary" onClick={() => onHistory(p)}><Icon name="activity" size={14} />View history</button>
              : <button className="btn primary" onClick={() => onReachOut(p)} disabled={p.status === "skip"}><Icon name="outreach" size={14} />Reach out</button>}
            <button className="btn" onClick={() => onEdit(p)}><Icon name="edit" size={14} />Edit</button>
            {onMove && <button className="btn" onClick={() => onMove(p)}><Icon name="folder" size={14} />Move</button>}
            <button className="btn ghost danger-text" style={{ marginLeft: "auto" }} onClick={() => onRemove(p)} aria-label={`Remove ${p.company}`}><Icon name="trash" size={14} /></button>
          </div>

          <section className="pd-sec">
            <h3>Conviction</h3>
            <div className="cv-picker lg pd-cv" role="radiogroup" aria-label="Conviction">
              {CONVICTIONS.map((c) => (
                <button key={c.value} role="radio" aria-checked={p.conviction === c.value} className={`cv-opt cv-${c.value} ${p.conviction === c.value ? "on" : ""}`}
                  onClick={() => onConviction(p, p.conviction === c.value ? undefined : c.value)} title={c.label}>{c.short}</button>
              ))}
            </div>
          </section>

          <section className="pd-sec">
            <h3>Status</h3>
            <div className="pd-steps">
              {STATUS_STEPS.map((st) => {
                const o = PROSPECT_STATUSES.find((x) => x.value === st)!;
                const on = p.status === st;
                // Contacted is set by logging outreach, so it isn't clickable here.
                const lock = st === "contacted" && !on;
                return <button key={st} className={`pd-step tone-${o.tone ?? "neutral"} ${on ? "on" : ""}`} disabled={lock} title={lock ? "Use Reach out to log outreach" : undefined} onClick={() => !on && onStatus(p, st)}>{on && <Icon name="check" size={13} />}{o.label}</button>;
              })}
            </div>
          </section>

          <section className="pd-sec">
            <h3>Why it’s interesting</h3>
            {p.notes ? <p className="pd-why">{p.notes}</p> : <button className="linklike faint" onClick={() => onEdit(p)}>+ Add a note</button>}
            {prior && <div className="notice" style={{ marginTop: 10 }}><Icon name="info" />You reached out to them before, on {formatDayMonth(prior)}.</div>}
          </section>

          <section className="pd-sec">
            <h3>Contact</h3>
            {!(p.email || p.phone || p.linkedin) && <button className="linklike faint" onClick={() => onEdit(p)}>+ Add email, phone or LinkedIn</button>}
            <div className="pd-contacts">
              {p.email && (
                <div className="pd-contact"><span className="pd-ic"><Icon name="mail" size={15} /></span><span className="pd-val">{p.email}</span>
                  <button className="btn sm ghost" onClick={() => onCopy("Email", p.email!)}><Icon name="copy" size={13} />Copy</button>
                  <a className="btn sm soft" href={`mailto:${p.email}`}>Email</a></div>
              )}
              {p.phone && (
                <div className="pd-contact"><span className="pd-ic"><Icon name="calls" size={15} /></span><span className="pd-val">{p.phone}</span>
                  <button className="btn sm ghost" onClick={() => onCopy("Phone", p.phone!)}><Icon name="copy" size={13} />Copy</button>
                  {wa.length >= 10 && <a className="btn sm soft" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer noopener">WhatsApp</a>}</div>
              )}
              {p.linkedin && (
                <div className="pd-contact"><span className="pd-ic"><Icon name="link" size={15} /></span><span className="pd-val">{p.linkedin.replace(/^https?:\/\/(www\.)?/, "")}</span>
                  <button className="btn sm ghost" onClick={() => onCopy("LinkedIn", p.linkedin!)}><Icon name="copy" size={13} />Copy</button>
                  <a className="btn sm soft" href={linkedinUrl(p.linkedin)} target="_blank" rel="noreferrer noopener">Open</a></div>
              )}
            </div>
          </section>

          <div className="pd-meta faint">
            Added {formatDate(p.createdAt.slice(0, 10))}{p.updatedAt && p.updatedAt !== p.createdAt ? ` · updated ${formatDate(p.updatedAt.slice(0, 10))}` : ""}
            {p.companyId && <> · <button className="linklike" onClick={() => onHistory(p)}>Company page</button></>}
          </div>
          <div className="pd-keys faint"><kbd>←</kbd><kbd>→</kbd> next company · <kbd>Esc</kbd> close</div>
        </div>
      </aside>
    </div>
  );
}
