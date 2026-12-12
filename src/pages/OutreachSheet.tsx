import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Company, Conviction, OutreachChannel, OutreachEvent, Prospect, ProspectStatus } from "../domain/types";
import { OUTREACH_CHANNELS, optionLabel, optionTone } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { companyStats, findCompanyByName } from "../logic/selectors";
import { CONVICTIONS, CONVICTION_RANK, PROSPECT_STATUSES, sectorGroups, sectorKey, findProspectByCompany, linkedinUrl, newProspect, parseProspectRows, prospectsCsv, type ProspectDraft } from "../logic/prospects";
import { rememberedDefaults } from "../logic/entryForm";
import { formatDayMonth, nowTime, todayISO } from "../lib/dates";
import { matchScore, uid } from "../lib/text";
import { saveFile } from "../lib/download";
import { ChipGroup, CompanyAvatar, EmptyState, Field, Modal, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import { EditProspectModal, EventBoard, EventModal, MoveModal, ProspectBoard, ProspectDrawer, SectorBoard } from "./outreach/ProspectCards";
import { MessageComposer } from "../ui/MessageComposer";

type Tab = ProspectStatus | "all";
type EditableField = keyof ProspectDraft;
const COLS: { key: EditableField; label: string; width: number; placeholder: string }[] = [
  { key: "company", label: "Company", width: 190, placeholder: "Company name" },
  { key: "founder", label: "Founder", width: 160, placeholder: "Founder" },
  { key: "phone", label: "Phone", width: 150, placeholder: "+91…" },
  { key: "email", label: "Email", width: 200, placeholder: "name@company.com" },
  { key: "linkedin", label: "LinkedIn", width: 190, placeholder: "linkedin.com/in/…" },
  { key: "sector", label: "Sector", width: 130, placeholder: "Sector" },
  { key: "notes", label: "Why relevant", width: 260, placeholder: "Why it's interesting" },
];

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

type Section = "direct" | "events";

export function OutreachSheetPage() {
  const { data, upsertProspects, deleteProspects, appendToLog, saveSettings } = useData();
  const ui = useUI();
  // NEW: two sections — Direct outreach (rows you add yourself) and Events (companies grouped by the event you met them at).
  const [section, setSection] = useState<Section>(() => { try { return (localStorage.getItem("vcworklog.sheetSection") as Section) || "direct"; } catch { return "direct"; } });
  const pickSection = (v: Section) => { setSection(v); setSector(null); try { localStorage.setItem("vcworklog.sheetSection", v); } catch { /* ignore */ } };
  const events = useMemo(() => data.settings.outreachEvents ?? [], [data.settings.outreachEvents]);
  const eventIds = useMemo(() => new Set(events.map((e) => e.id)), [events]);
  const eventName = (id?: string) => (id ? events.find((e) => e.id === id)?.name : undefined);
  const [eventModal, setEventModal] = useState<{ ev?: OutreachEvent; thenMove?: Prospect } | null>(null);
  const [addTo, setAddTo] = useState<OutreachEvent | null>(null);
  const [pasteEvent, setPasteEvent] = useState<string | undefined>(undefined);
  const [moving, setMoving] = useState<Prospect | null>(null);
  const [reveal, setReveal] = useState<{ id: string }>();
  const [openId, setOpenId] = useState<string | null>(null); // NEW: details panel
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<ProspectDraft>({ company: "" });
  const [pasteOpen, setPasteOpen] = useState<string | false>(false);
  const [editing, setEditing] = useState<Prospect | null>(null);
  const [view, setView] = useState<"cards" | "sheet">(() => { try { return (localStorage.getItem("vcworklog.sheetView") as "cards" | "sheet") || "cards"; } catch { return "cards"; } });
  const pickView = (v: "cards" | "sheet") => { setView(v); try { localStorage.setItem("vcworklog.sheetView", v); } catch { /* ignore */ } };
  // CHANGED: group cards by sector (default) or conviction; filter to one sector with a chip.
  const [groupBy, setGroupBy] = useState<"sector" | "conviction">(() => { try { return (localStorage.getItem("vcworklog.sheetGroup") as "sector" | "conviction") || "sector"; } catch { return "sector"; } });
  const pickGroup = (v: "sector" | "conviction") => { setGroupBy(v); try { localStorage.setItem("vcworklog.sheetGroup", v); } catch { /* ignore */ } };
  const [sector, setSector] = useState<string | null>(null);
  const [allChips, setAllChips] = useState(false);
  const [renaming, setRenaming] = useState<{ key: string; label: string; items: Prospect[] } | null>(null);

  // Paste anywhere on the page (outside a text field) opens the paste preview with those rows.
  useEffect(() => {
    const fn = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) || document.querySelector(".overlay")) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      e.preventDefault();
      setPasteEvent(sectionRef.current.section === "events" ? sectionRef.current.latest : undefined);
      setPasteOpen(text);
    };
    window.addEventListener("paste", fn);
    return () => window.removeEventListener("paste", fn);
  }, []);
  const [reachOut, setReachOut] = useState<Prospect | null>(null);
  const firstInput = useRef<HTMLInputElement>(null);
  const stats = useMemo(() => companyStats(data), [data]);

  const everything = Object.values(data.prospects);
  /** A company belongs to Events only if its event still exists; anything else is Direct outreach. */
  const inEvent = (p: Prospect) => !!p.eventId && eventIds.has(p.eventId);
  const all = useMemo(() => everything.filter((p) => (section === "events" ? inEvent(p) : !inEvent(p))), [everything, section, eventIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const directCount = everything.filter((p) => !inEvent(p)).length;
  const latestEvent = [...events].sort((a, b) => (b.date ?? b.createdAt).localeCompare(a.date ?? a.createdAt))[0]?.id;
  const sectionRef = useRef({ section, latest: latestEvent });
  sectionRef.current = { section, latest: latestEvent };
  const counts = { all: all.length, new: 0, shortlisted: 0, contacted: 0, skip: 0 } as Record<Tab, number>;
  all.forEach((p) => counts[p.status]++);
  const filtered = useMemo(() => {
    let l = tab === "all" ? all : all.filter((p) => p.status === tab);
    if (q.trim()) l = l.filter((p) => [p.company, p.founder, p.sector, p.notes, p.email].some((v) => v && matchScore(v, q)));
    const rank: Record<ProspectStatus, number> = { shortlisted: 0, new: 1, contacted: 2, skip: 3 };
    return l.sort((a, b) => CONVICTION_RANK[a.conviction ?? "none"] - CONVICTION_RANK[b.conviction ?? "none"] || (tab === "all" ? rank[a.status] - rank[b.status] : 0) || b.createdAt.localeCompare(a.createdAt));
  }, [all, tab, q]);
  const sectors = useMemo(() => sectorGroups(filtered), [filtered]);
  const rows = useMemo(() => (sector ? filtered.filter((p) => sectorKey(p.sector) === sector) : filtered), [filtered, sector]);
  const sectorLabel = sector ? sectorGroups(all).find((g) => g.key === sector)?.label : undefined;
  const renameSector = async (name: string) => {
    if (!renaming) return;
    const v = name.trim().replace(/\s+/g, " ");
    const now = new Date().toISOString();
    await upsertProspects(renaming.items.map((p) => ({ ...p, sector: v || undefined, updatedAt: now })));
    ui.toast(v ? `${renaming.items.length} companies moved to “${v}”` : "Sector cleared");
    if (sector === renaming.key) setSector(v ? sectorKey(v) : null);
    setRenaming(null);
  };

  const dupe = draft.company.trim() ? findProspectByCompany(data, draft.company) : undefined;
  /** Where an existing company already sits, for duplicate messages. */
  const whereIs = (p: Prospect) => (inEvent(p) ? `under ${eventName(p.eventId)}` : "in Direct outreach");

  /* ----------------------------------------------------------- NEW: events */
  const saveEvent = async (v: Pick<OutreachEvent, "name" | "date" | "location" | "notes">) => {
    const now = new Date().toISOString();
    const cur = eventModal?.ev;
    const ev: OutreachEvent = cur ? { ...cur, ...v, updatedAt: now } : { id: uid("ev"), ...v, createdAt: now, updatedAt: now };
    await saveSettings({ ...data.settings, outreachEvents: cur ? events.map((e) => (e.id === cur.id ? ev : e)) : [...events, ev] });
    const move = eventModal?.thenMove;
    setEventModal(null);
    if (move) { await moveTo(move, ev.id); return; }
    ui.toast(cur ? "Event saved" : `Event “${ev.name}” created`);
    if (!cur) { pickSection("events"); setReveal({ id: ev.id }); }
  };
  const deleteEvent = async (ev: OutreachEvent) => {
    const items = everything.filter((p) => p.eventId === ev.id);
    const ok = await ui.confirm({
      title: `Delete “${ev.name}”?`,
      body: items.length ? `The event is removed. Its ${items.length} ${items.length === 1 ? "company moves" : "companies move"} to Direct outreach with all their details, so nothing is lost.` : "The event is removed. It has no companies.",
      confirmLabel: "Delete event", danger: true,
    });
    if (!ok) return;
    const now = new Date().toISOString();
    if (items.length) await upsertProspects(items.map((p) => ({ ...p, eventId: undefined, updatedAt: now })));
    await saveSettings({ ...data.settings, outreachEvents: events.filter((e) => e.id !== ev.id) });
    setEventModal(null);
    ui.toast(items.length ? `Event deleted · ${items.length} moved to Direct outreach` : "Event deleted");
  };
  const moveTo = async (p: Prospect, eventId: string | undefined) => {
    await upsertProspects([{ ...p, eventId, updatedAt: new Date().toISOString() }]);
    setMoving(null);
    if (eventId) setReveal({ id: eventId });
    ui.toast(`${p.company} → ${eventId ? eventName(eventId) ?? "event" : "Direct outreach"}`);
  };
  const addToEvent = async (ev: OutreachEvent, d: ProspectDraft) => {
    const clash = findProspectByCompany(data, d.company);
    if (clash) { ui.toast(`${clash.company} is already ${whereIs(clash)} — use ⋯ › Move to bring it here`); return; }
    const clean = (v?: string) => (v && v.trim() ? v.trim() : undefined);
    const p = newProspect({ ...d, company: d.company.trim(), founder: clean(d.founder), phone: clean(d.phone), email: clean(d.email), linkedin: clean(d.linkedin), sector: clean(d.sector), notes: clean(d.notes) });
    p.eventId = ev.id;
    const co = findCompanyByName(data, p.company);
    if (co) { p.companyId = co.id; p.sector = p.sector ?? co.sector; p.founder = p.founder ?? co.founder; }
    await upsertProspects([p]);
    setAddTo(null);
    ui.toast(`${p.company} added to ${ev.name}`);
  };

  const addRow = async () => {
    if (!draft.company.trim()) { firstInput.current?.focus(); return; }
    if (dupe) { ui.toast(`${dupe.company} is already ${whereIs(dupe)}`); return; }
    const p = newProspect(draft);
    const co = findCompanyByName(data, p.company);
    if (co) { p.companyId = co.id; p.sector = p.sector ?? co.sector; p.founder = p.founder ?? co.founder; }
    await upsertProspects([p]);
    setDraft({ company: "" });
    firstInput.current?.focus();
  };

  const updateField = async (p: Prospect, key: EditableField, value: string) => {
    const v = value.trim();
    if ((p[key] ?? "") === v) return;
    if (key === "company") {
      if (!v) { ui.toast("Company name can't be empty"); return; }
      const clash = findProspectByCompany(data, v, p.id);
      if (clash) { ui.toast(`${clash.company} is already in the sheet`); return; }
    }
    await upsertProspects([{ ...p, [key]: v || undefined, updatedAt: new Date().toISOString() }]);
  };
  const setStatus = (p: Prospect, s: ProspectStatus) => upsertProspects([{ ...p, status: s, updatedAt: new Date().toISOString() }]);
  const setConviction = async (p: Prospect, c: Conviction | undefined) => {
    await upsertProspects([{ ...p, conviction: c, updatedAt: new Date().toISOString() }]);
    ui.toast(c ? `${p.company} → ${CONVICTIONS.find((x) => x.value === c)!.label}` : `${p.company} conviction cleared`);
  };
  const saveEdit = async (p: Prospect, d: ProspectDraft) => {
    const name = d.company.trim();
    const clash = findProspectByCompany(data, name, p.id);
    if (clash) { ui.toast(`${clash.company} is already in the sheet`); return; }
    const clean = (v?: string) => (v && v.trim() ? v.trim() : undefined);
    await upsertProspects([{ ...p, company: name, founder: clean(d.founder), phone: clean(d.phone), email: clean(d.email), linkedin: clean(d.linkedin), sector: clean(d.sector), notes: clean(d.notes), conviction: d.conviction, updatedAt: new Date().toISOString() }]);
    setEditing(null); ui.toast("Saved");
  };
  const remove = async (p: Prospect) => {
    if (await ui.confirm({ title: `Remove ${p.company} from the sheet?`, body: "The row and its contact details are deleted. Anything already logged in your daily logs stays.", confirmLabel: "Remove", danger: true })) {
      await deleteProspects([p.id]); ui.toast("Removed from sheet");
    }
  };

  /** Mark reached out: logs an Outreach entry in today's log and saves contact details on the company. */
  const logReachOut = async (p: Prospect, channel: OutreachChannel, note: string) => {
    const now = new Date().toISOString();
    const today = todayISO();
    const existing = (p.companyId && data.companies[p.companyId]) || findCompanyByName(data, p.company);
    const company: Company = existing
      ? { ...existing, founder: existing.founder ?? p.founder, sector: existing.sector ?? p.sector, phone: p.phone ?? existing.phone, email: p.email ?? existing.email, linkedin: p.linkedin ?? existing.linkedin, updatedAt: now }
      : { id: uid("c"), name: p.company, founder: p.founder, sector: p.sector, phone: p.phone, email: p.email, linkedin: p.linkedin, createdAt: now, updatedAt: now };
    const entry = { id: uid("e"), companyId: company.id, channel, status: "sent" as const, time: nowTime(), notes: note.trim() || undefined, createdAt: now, updatedAt: now };
    await appendToLog(today, (l) => ({ ...l, outreach: [...l.outreach, entry] }), [company]);
    await upsertProspects([{ ...p, status: "contacted", companyId: company.id, contactedOn: today, updatedAt: now }]);
    setReachOut(null);
    ui.toast(`Logged outreach to ${p.company} in today's log`);
  };

  /** CHANGED: empty the whole sheet (all tabs, sectors and filters) before pasting a fresh list. */
  const clearAll = async () => {
    const n = all.length;
    // CHANGED: only empties the section you're in (Direct outreach or Events); event names are kept.
    const where = section === "events" ? "from all events" : "from Direct outreach";
    if (!(await ui.confirm({ title: `Remove all ${n} companies ${where}?`, body: `Every row ${where} is deleted, whatever tab or sector filter is showing. ${section === "events" ? "The events themselves stay. " : "Companies under events stay. "}Your daily logs, outreach already logged and Companies stay as they are. Export CSV first if you want a copy.`, confirmLabel: `Remove ${n}`, danger: true }))) return;
    await deleteProspects(all.map((p) => p.id));
    setSector(null); setQ(""); setTab("all");
    ui.toast(`Removed ${n} companies — paste your updated list`);
  };

  const exportCsv = async () => {
    const r = await saveFile(`outreach-${section === "events" ? "events" : "direct"}_${todayISO()}.csv`, prospectsCsv(rows, eventName), "text/csv;charset=utf-8");
    ui.toast(r === "saved" ? "Sheet exported" : r === "declined" ? "Export cancelled" : "Export failed");
  };

  const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); void addRow(); } };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Outreach Sheet</h1>
          <div className="sub">{section === "events"
            ? <>Companies grouped by the event you met them at — tap an event to open it. Pasting on this page adds to the most recent event; pick another in the preview.</>
            : <>Companies you might contact, grouped by {groupBy === "sector" && view === "cards" ? "sector — tap a sector to open it" : "conviction"}. Copy rows in Excel or Sheets and press {navigator.platform?.includes("Mac") ? "⌘V" : "Ctrl+V"} anywhere on this page.</>}</div>
        </div>
        <div className="row wrap">
          {section === "events" && <button className="btn primary" onClick={() => setEventModal({})}><Icon name="plus" size={14} />New event</button>}
          {section === "direct" && <div className="seg" role="tablist" aria-label="View">
            <button className={view === "cards" ? "on" : ""} aria-selected={view === "cards"} onClick={() => pickView("cards")}><Icon name="dashboard" size={13} /> Cards</button>
            <button className={view === "sheet" ? "on" : ""} aria-selected={view === "sheet"} onClick={() => pickView("sheet")}><Icon name="sheet" size={13} /> Sheet</button>
          </div>}
          <button className={`btn ${section === "events" ? "" : "primary"}`} onClick={() => { setPasteEvent(section === "events" ? latestEvent : undefined); setPasteOpen(""); }} disabled={section === "events" && !events.length}><Icon name="paste" size={14} />Paste from Excel / Sheets</button>
          <button className="btn" onClick={exportCsv} disabled={!rows.length}><Icon name="download" size={14} />Export CSV</button>
          {all.length > 0 && <button className="btn ghost danger-text" onClick={clearAll}><Icon name="trash" size={14} />Remove all</button>}
        </div>
      </div>

      {/* NEW: section switch */}
      <div className="section-tabs" role="tablist" aria-label="Outreach section">
        <button role="tab" aria-selected={section === "direct"} className={section === "direct" ? "on" : ""} onClick={() => pickSection("direct")}>
          <Icon name="outreach" size={15} /><span>Direct outreach</span><span className="num">{directCount}</span>
        </button>
        <button role="tab" aria-selected={section === "events"} className={section === "events" ? "on" : ""} onClick={() => pickSection("events")}>
          <Icon name="calendar" size={15} /><span>Events</span><span className="num" title={`${events.length} events · ${everything.length - directCount} companies`}>{everything.length - directCount}</span>
        </button>
      </div>

      {section === "events" && !events.length ? (
        <div className="card"><EmptyState icon="calendar" title="No events yet" action={<button className="btn primary" onClick={() => setEventModal({})}><Icon name="plus" size={14} />Create your first event</button>}>
          Create an event — a demo day, conference or meetup — then add or paste the companies you met there. Each event becomes a card you can open.
        </EmptyState></div>
      ) : <>
      <div className="row wrap" style={{ gap: 12, marginBottom: 14 }}>
        <Segmented value={tab} onChange={setTab} options={[
          { value: "all", label: `All ${counts.all}` }, { value: "new", label: `New ${counts.new}` }, { value: "shortlisted", label: `Shortlisted ${counts.shortlisted}` },
          { value: "contacted", label: `Contacted ${counts.contacted}` }, { value: "skip", label: `Not a fit ${counts.skip}` },
        ]} />
        <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 360 }}>
          <span style={{ position: "absolute", left: 12, top: 11, color: "var(--text-3)" }}><Icon name="search" /></span>
          <input className="input" style={{ paddingLeft: 36 }} placeholder="Search the sheet" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the sheet" />
        </div>
          {view === "cards" && section === "direct" && (
            <div className="seg" role="tablist" aria-label="Group cards by" style={{ marginLeft: "auto" }}>
              <button className={groupBy === "sector" ? "on" : ""} aria-selected={groupBy === "sector"} onClick={() => pickGroup("sector")}>By sector</button>
              <button className={groupBy === "conviction" ? "on" : ""} aria-selected={groupBy === "conviction"} onClick={() => pickGroup("conviction")}>By conviction</button>
            </div>
          )}
      </div>

      {section === "direct" && all.length > 0 && sectors.length > 0 && (
        <div className="sector-filter" role="group" aria-label="Filter by sector">
          <button className={`chip ${!sector ? "on" : ""}`} onClick={() => setSector(null)}>All sectors<span className="num">{filtered.length}</span></button>
          {(allChips || sectors.length <= 14 ? sectors : sectors.slice(0, 12)).map((g) => (
            <button key={g.key} className={`chip ${sector === g.key ? "on" : ""}`} aria-pressed={sector === g.key} onClick={() => setSector(sector === g.key ? null : g.key)}>{g.label}<span className="num">{g.items.length}</span></button>
          ))}
          {sectors.length > 14 && <button className="chip" onClick={() => setAllChips((v) => !v)}>{allChips ? "Fewer" : `+${sectors.length - 12} more`}</button>}
          {sector && !sectors.some((g) => g.key === sector) && <button className="chip on" onClick={() => setSector(null)}>{sectorLabel ?? "Sector"}<span className="num">0</span></button>}
        </div>
      )}

      {section === "events" && (() => {
        const filtering = tab !== "all" || !!q.trim();
        const props = {
          rows: filtered, onConviction: setConviction, onStatus: setStatus, onReachOut: setReachOut, onEdit: setEditing, onRemove: remove, onMove: setMoving, onOpen: (p: Prospect) => setOpenId(p.id),
          onHistory: (p: Prospect) => { if (p.companyId) ui.navigate({ page: "company", companyId: p.companyId }); },
          onCopy: async (label: string, v: string) => ui.toast((await copy(v)) ? `${label} copied` : v),
          priorOutreach: (p: Prospect) => { const st = p.companyId ? stats[p.companyId] : undefined; return p.status !== "contacted" && st?.kinds.outreach ? st.lastDate : undefined; },
        };
        return filtering && !filtered.length
          ? <div className="card"><EmptyState icon="search" title="No companies match" /></div>
          : <EventBoard {...props} events={events} filtering={filtering} reveal={reveal} onAdd={setAddTo} onPaste={(ev) => { setPasteEvent(ev.id); setPasteOpen(""); }} onEditEvent={(ev) => setEventModal({ ev })} />;
      })()}

      {section === "direct" && view === "cards" && (all.length === 0 ? (
        <div className="card paste-drop" role="button" tabIndex={0} onClick={() => setPasteOpen("")} onKeyDown={(e) => { if (e.key === "Enter") setPasteOpen(""); }}>
          <EmptyState icon="paste" title="Paste your list here">Copy rows in Excel or Google Sheets, then press {navigator.platform?.includes("Mac") ? "⌘V" : "Ctrl+V"} on this page. Each company becomes a card you can rate High, Medium or Low conviction.</EmptyState>
        </div>
      ) : rows.length === 0 ? <div className="card"><EmptyState icon="search" title="No companies match" /></div> : (
        (() => {
          const props = {
            rows, onConviction: setConviction, onStatus: setStatus, onReachOut: setReachOut, onEdit: setEditing, onRemove: remove, onMove: setMoving, onOpen: (p: Prospect) => setOpenId(p.id),
            onHistory: (p: Prospect) => { if (p.companyId) ui.navigate({ page: "company", companyId: p.companyId }); },
            onCopy: async (label: string, v: string) => ui.toast((await copy(v)) ? `${label} copied` : v),
            priorOutreach: (p: Prospect) => { const st = p.companyId ? stats[p.companyId] : undefined; return p.status !== "contacted" && st?.kinds.outreach ? st.lastDate : undefined; },
          };
          return groupBy === "sector"
            ? <SectorBoard {...props} focus={sector ?? undefined} onRenameSector={(key, label, items) => setRenaming({ key, label, items })} />
            : <ProspectBoard {...props} />;
        })()
      ))}
      {renaming && <RenameSectorModal label={renaming.label} count={renaming.items.length} options={sectorGroups(all).filter((g) => g.key !== renaming.key && g.label !== "No sector").map((g) => g.label)} onClose={() => setRenaming(null)} onSave={renameSector} />}

      {section === "direct" && view === "sheet" && <>
      <div className="card sheet-card">
        <div className="sheet-scroll">
          <table className="sheet">
            <thead>
              <tr>
                <th style={{ minWidth: COLS[0].width }}>{COLS[0].label}</th>
                <th style={{ minWidth: 130 }}>Status</th>
                <th style={{ minWidth: 120 }}>Conviction</th>
                <th style={{ minWidth: 140 }} />
                {COLS.slice(1).map((c) => <th key={c.key} style={{ minWidth: c.width }}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr className="sheet-new">
                {COLS.map((c, i) => [
                  i === 1 ? (
                    <td colSpan={3} key="add">
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn primary sm" onClick={addRow} disabled={!draft.company.trim()}><Icon name="plus" size={14} />Add row</button>
                        {dupe && <span className="faint" style={{ fontSize: 12 }}>Already in sheet</span>}
                      </div>
                    </td>
                  ) : null,
                  <td key={c.key}>
                    <input ref={i === 0 ? firstInput : undefined} size={1} className={`cell ${i === 0 && dupe ? "invalid" : ""}`} placeholder={i === 0 ? "+ Add company" : c.placeholder}
                      value={draft[c.key] ?? ""} onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value })} onKeyDown={onDraftKey}
                      aria-label={`New row ${c.label}`} list={c.key === "company" ? "sheet-companies" : c.key === "sector" ? "sheet-sectors" : undefined} />
                  </td>,
                ])}
              </tr>
              {rows.map((p) => {
                const st = p.companyId ? stats[p.companyId] : undefined;
                const priorOutreach = p.status !== "contacted" && st?.kinds.outreach ? st.lastDate : undefined;
                const statusCells = renderStatus();
                return (
                  <tr key={p.id} className={`sheet-row st-${p.status}`}>
                    {COLS.map((c, ci) => [ci === 1 ? statusCells : null, (
                      <td key={c.key}>
                        <div className="cell-wrap">
                          {c.key === "company" && <CompanyAvatar name={p.company} size="sm" />}
                          <CellInput value={p[c.key] ?? ""} placeholder={c.key === "company" ? "" : "—"} bold={c.key === "company"} label={`${p.company} ${c.label}`}
                            onCommit={(v) => updateField(p, c.key, v)} />
                          {c.key === "phone" && p.phone && <button className="icon-btn cell-act" aria-label="Copy phone" title="Copy" onClick={async () => ui.toast((await copy(p.phone!)) ? "Phone copied" : p.phone!)}><Icon name="copy" size={13} /></button>}
                          {c.key === "email" && p.email && <button className="icon-btn cell-act" aria-label="Copy email" title="Copy" onClick={async () => ui.toast((await copy(p.email!)) ? "Email copied" : p.email!)}><Icon name="copy" size={13} /></button>}
                          {c.key === "linkedin" && p.linkedin && <a className="icon-btn cell-act" href={linkedinUrl(p.linkedin)} target="_blank" rel="noreferrer noopener" aria-label="Open LinkedIn" title="Open LinkedIn"><Icon name="arrow" size={13} /></a>}
                        </div>
                        {c.key === "company" && priorOutreach && <div className="cell-note">Reached out before · {formatDayMonth(priorOutreach)}</div>}
                      </td>
                    )])}
                  </tr>
                );
                function renderStatus() { return (<Fragment key="status">
                    <td key="st">
                      <select className={`status-select tone-${optionTone(PROSPECT_STATUSES, p.status)}`} value={p.status} onChange={(e) => setStatus(p, e.target.value as ProspectStatus)} aria-label={`${p.company} status`}>
                        {PROSPECT_STATUSES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      {p.contactedOn && <div className="cell-note">on {formatDayMonth(p.contactedOn)}</div>}
                    </td>
                    <td key="cv">
                      <select className={`status-select cv-sel cv-${p.conviction ?? "none"}`} value={p.conviction ?? ""} onChange={(e) => setConviction(p, (e.target.value || undefined) as Conviction | undefined)} aria-label={`${p.company} conviction`}>
                        <option value="">Not rated</option>{CONVICTIONS.map((c) => <option key={c.value} value={c.value}>{c.short}</option>)}
                      </select>
                    </td>
                    <td key="act">
                      <div className="row" style={{ gap: 4 }}>
                        {p.status === "contacted" && p.companyId
                          ? <button className="btn ghost sm" onClick={() => ui.navigate({ page: "company", companyId: p.companyId })}>History<Icon name="right" size={13} /></button>
                          : <button className="btn soft sm" onClick={() => setReachOut(p)} disabled={p.status === "skip"}><Icon name="outreach" size={13} />Reach out</button>}
                        <button className="icon-btn" aria-label={`Remove ${p.company}`} onClick={() => remove(p)}><Icon name="trash" size={14} /></button>
                      </div>
                    </td>
                </Fragment>); }
              })}
            </tbody>
          </table>
          <datalist id="sheet-companies">{Object.values(data.companies).slice(0, 300).map((c) => <option key={c.id} value={c.name} />)}</datalist>
          <datalist id="sheet-sectors">{[...new Set(Object.values(data.companies).map((c) => c.sector).filter(Boolean))].map((s) => <option key={s} value={s!} />)}</datalist>
        </div>
        {all.length === 0 && (
          <EmptyState icon="paste" title="Start your outreach list" action={<button className="btn soft" onClick={() => setPasteOpen("")}><Icon name="paste" size={14} />Paste rows from Excel or Sheets</button>}>
            Type a company in the first row and press Enter, or paste many rows at once. Decide later who to contact.
          </EmptyState>
        )}
        {all.length > 0 && rows.length === 0 && <EmptyState icon="search" title="No rows match" />}
      </div>
      <p className="faint" style={{ fontSize: 12.5, marginTop: 10 }}>Click any cell to edit it; changes save when you leave the cell. “Reach out” adds an Outreach entry to today’s log and keeps the founder’s contact details on the company.</p>
      </>}
      </>}

      {openId && data.prospects[openId] && (() => {
        // NEW: details panel; ←/→ walk the companies currently shown (sector filter, search and tab respected).
        const list = section === "events" ? filtered : rows;
        const i = list.findIndex((x) => x.id === openId);
        const p = data.prospects[openId];
        const st = p.companyId ? stats[p.companyId] : undefined;
        return <ProspectDrawer p={p} eventName={inEvent(p) ? eventName(p.eventId) : undefined}
          prior={p.status !== "contacted" && st?.kinds.outreach ? st.lastDate : undefined}
          index={Math.max(0, i)} total={list.length}
          onPrev={i > 0 ? () => setOpenId(list[i - 1].id) : undefined}
          onNext={i >= 0 && i < list.length - 1 ? () => setOpenId(list[i + 1].id) : undefined}
          onClose={() => setOpenId(null)}
          onConviction={setConviction} onStatus={setStatus} onReachOut={setReachOut} onEdit={setEditing} onMove={setMoving}
          onRemove={remove}
          onHistory={(x) => { if (x.companyId) { setOpenId(null); ui.navigate({ page: "company", companyId: x.companyId }); } }}
          onCopy={async (label, v) => ui.toast((await copy(v)) ? `${label} copied` : v)} />;
      })()}
      {eventModal && <EventModal ev={eventModal.ev} count={eventModal.ev ? everything.filter((p) => p.eventId === eventModal.ev!.id).length : 0}
        onClose={() => setEventModal(null)} onSave={saveEvent} onDelete={eventModal.ev ? () => deleteEvent(eventModal.ev!) : undefined} />}
      {addTo && <EditProspectModal p={{ id: "", company: "", status: "new", createdAt: "", updatedAt: "" } as Prospect} title={`Add a company to ${addTo.name}`} saveLabel="Add company"
        onClose={() => setAddTo(null)} onSave={(d) => addToEvent(addTo, d)} />}
      {moving && <MoveModal p={moving} events={events} onClose={() => setMoving(null)} onMove={(id) => moveTo(moving, id)} onNewEvent={() => { setEventModal({ thenMove: moving }); setMoving(null); }} />}

      {editing && <EditProspectModal p={editing} onClose={() => setEditing(null)} onSave={(d) => saveEdit(editing, d)} />}
      {pasteOpen !== false && <PasteModal initial={pasteOpen} events={events} target={pasteEvent} onTarget={setPasteEvent} onClose={() => setPasteOpen(false)} onAdd={async (list) => {
        const fresh = list.filter((d, i) => !findProspectByCompany(data, d.company) && list.findIndex((x) => x.company.toLowerCase() === d.company.toLowerCase()) === i);
        const target = pasteEvent && eventIds.has(pasteEvent) ? pasteEvent : undefined; // NEW: paste straight into an event
        const ps = fresh.map((d) => { const p = newProspect(d); const co = findCompanyByName(data, p.company); if (co) p.companyId = co.id; if (target) p.eventId = target; return p; });
        if (ps.length) await upsertProspects(ps);
        setPasteOpen(false);
        if (ps.length && view === "sheet" && !target) pickView("cards");
        if (ps.length) pickSection(target ? "events" : "direct");
        if (target && ps.length) setReveal({ id: target });
        ui.toast(`Added ${ps.length} ${ps.length === 1 ? "company" : "companies"}${target ? ` to ${eventName(target)}` : ""}${list.length - ps.length ? ` · ${list.length - ps.length} already in sheet` : ""}`);
      }} />}
      {reachOut && <ReachOutModal p={reachOut} onClose={() => setReachOut(null)} onConfirm={logReachOut} />}
    </div>
  );
}

/** Spreadsheet cell: edits locally, saves on blur or Enter, Esc reverts. */
function CellInput({ value, onCommit, placeholder, bold, label }: { value: string; onCommit: (v: string) => void; placeholder?: string; bold?: boolean; label: string }) {
  const [v, setV] = useState(value);
  const [focused, setFocused] = useState(false);
  const shown = focused ? v : value;
  return (
    <input className={`cell ${bold ? "bold" : ""}`} size={1} value={shown} placeholder={placeholder} aria-label={label} title={value || undefined}
      onFocus={() => { setV(value); setFocused(true); }}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { setFocused(false); if (v !== value) onCommit(v); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") { setV(value); setTimeout(() => (e.target as HTMLInputElement).blur(), 0); }
      }} />
  );
}

function PasteModal({ initial, onClose, onAdd, events, target, onTarget }: { initial: string; onClose: () => void; onAdd: (l: ProspectDraft[]) => void; events: OutreachEvent[]; target?: string; onTarget: (id: string | undefined) => void }) {
  const [text, setText] = useState(initial);
  const parsed = useMemo(() => parseProspectRows(text), [text]);
  // Conviction chosen in the preview, keyed by row index; falls back to a pasted Conviction column.
  const [cv, setCv] = useState<Record<number, Conviction | undefined>>({});
  const convictionOf = (i: number) => (i in cv ? cv[i] : parsed[i].conviction);
  const setAll = (c: Conviction | undefined) => setCv(Object.fromEntries(parsed.map((_, i) => [i, c])));
  const final = parsed.map((d, i) => ({ ...d, conviction: convictionOf(i) }));
  return (
    <Modal title={parsed.length ? `${parsed.length} ${parsed.length === 1 ? "company" : "companies"} ready to add` : "Paste from Excel or Google Sheets"} wide onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!parsed.length} onClick={() => onAdd(final)}>Add {parsed.length || ""} {parsed.length === 1 ? "company" : "companies"}</button>
    </>}>
      <div className="stack">
        {/* NEW: choose where pasted companies go */}
        {events.length > 0 && (
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="field-label">Add to</span>
            <select className="select" style={{ maxWidth: 320 }} value={target ?? ""} onChange={(e) => onTarget(e.target.value || undefined)} aria-label="Add pasted companies to">
              <option value="">Direct outreach</option>
              {[...events].sort((a, b) => (b.date ?? b.createdAt).localeCompare(a.date ?? a.createdAt)).map((ev) => <option key={ev.id} value={ev.id}>Event · {ev.name}</option>)}
            </select>
          </div>
        )}
        {!initial && <p className="muted" style={{ fontSize: 13 }}>Copy rows and paste below. First column is the company. Emails, phone numbers, LinkedIn links and a High/Medium/Low column are picked up wherever they are; other columns fill Founder, Sector and Why relevant in that order.</p>}
        <textarea className="textarea" rows={parsed.length ? 3 : 8} autoFocus={!initial} value={text} onChange={(e) => { setText(e.target.value); setCv({}); }} aria-label="Rows to paste"
          placeholder={"Company\tFounder\tPhone\tEmail\tLinkedIn\tSector\tWhy relevant\tConviction"} style={{ fontFamily: "var(--mono)", fontSize: 12.5 }} />
        {parsed.length > 0 && (
          <>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="field-label">Set conviction for all</span>
              <div className="cv-picker">
                {CONVICTIONS.map((c) => <button key={c.value} type="button" className={`cv-opt cv-${c.value} ${final.every((d) => d.conviction === c.value) ? "on" : ""}`} onClick={() => setAll(c.value)}>{c.short}</button>)}
                <button type="button" className="cv-opt" onClick={() => setAll(undefined)}>Clear</button>
              </div>
            </div>
            <div className="paste-preview">
              {final.slice(0, 60).map((d, i) => (
                <div key={i} className={`p-card mini cv-${d.conviction ?? "none"}`}>
                  <div className="p-head">
                    <CompanyAvatar name={d.company} size="sm" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="p-name" style={{ fontSize: 14 }}>{d.company}</div>
                      <div className="p-sub">{[d.founder, d.sector].filter(Boolean).join(" · ") || "—"}</div>
                    </div>
                  </div>
                  {d.notes && <p className="p-why">{d.notes}</p>}
                  <div className="p-contacts">
                    {d.email && <span className="p-chip"><Icon name="mail" size={12} /><span>{d.email}</span></span>}
                    {d.phone && <span className="p-chip"><Icon name="calls" size={12} /><span>{d.phone}</span></span>}
                    {d.linkedin && <span className="p-chip"><Icon name="link" size={12} /><span>LinkedIn</span></span>}
                  </div>
                  <div className="cv-picker">
                    {CONVICTIONS.map((c) => <button key={c.value} type="button" className={`cv-opt cv-${c.value} ${d.conviction === c.value ? "on" : ""}`} onClick={() => setCv({ ...cv, [i]: d.conviction === c.value ? undefined : c.value })}>{c.short}</button>)}
                  </div>
                </div>
              ))}
            </div>
            {parsed.length > 60 && <div className="faint" style={{ fontSize: 12 }}>Showing 60 of {parsed.length}; all will be added.</div>}
          </>
        )}
      </div>
    </Modal>
  );
}

function ReachOutModal({ p, onClose, onConfirm }: { p: Prospect; onClose: () => void; onConfirm: (p: Prospect, ch: OutreachChannel, note: string) => void }) {
  const guess: OutreachChannel = p.email ? "email" : p.linkedin ? "linkedin" : p.phone ? "whatsapp" : rememberedDefaults().channel ?? "email";
  const [channel, setChannel] = useState<OutreachChannel>(guess);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const contact = channel === "email" ? p.email : channel === "linkedin" ? p.linkedin : channel === "whatsapp" || channel === "call" ? p.phone : undefined;
  return (
    <Modal wide title={`Reach out to ${p.company}`} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(p, channel, note); } finally { setBusy(false); } }}><Icon name="check" size={14} />Log outreach today</button>
    </>}>
      <div className="stack">
        {p.founder && <div className="muted">Founder: <b style={{ color: "var(--text)" }}>{p.founder}</b></div>}
        <div className="field"><span className="field-label">Channel</span><ChipGroup label="Channel" options={OUTREACH_CHANNELS} value={channel} onChange={(v) => v && setChannel(v)} /></div>
        {contact ? (
          <div className="notice"><Icon name={channel === "linkedin" ? "link" : "info"} />
            <div style={{ flex: 1, userSelect: "all", wordBreak: "break-all" }}>{contact}</div>
            {channel === "linkedin"
              ? <a className="btn sm" href={linkedinUrl(contact)} target="_blank" rel="noreferrer noopener">Open</a>
              : <button className="btn sm" onClick={() => copy(contact)}>Copy</button>}
          </div>
        ) : <div className="faint" style={{ fontSize: 13 }}>No {optionLabel(OUTREACH_CHANNELS, channel).toLowerCase()} contact saved for this row.</div>}
        {channel !== "call" && channel !== "other" && <MessageComposer channel={channel} to={channel === "email" ? p.email : undefined} vars={{ founder: p.founder, company: p.company, sector: p.sector, why: p.notes }} />}
        <Field label="Short note" optional htmlFor="ro-note"><input id="ro-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Sent intro deck request" /></Field>
        <div className="faint" style={{ fontSize: 12.5 }}>Adds an Outreach entry (status Sent) to today’s Daily Log and marks this row Contacted. You can change the status later in the log.</div>
      </div>
    </Modal>
  );
}

/** CHANGED: rename a sector everywhere, or merge it into another (pick an existing name). */
function RenameSectorModal({ label, count, options, onClose, onSave }: { label: string; count: number; options: string[]; onClose: () => void; onSave: (name: string) => void }) {
  const [v, setV] = useState(label);
  return (
    <Modal title={`Rename “${label}”`} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={v.trim() === label} onClick={() => onSave(v)}>Rename {count} {count === 1 ? "company" : "companies"}</button>
    </>}>
      <div className="stack">
        <Field label="Sector name" htmlFor="rs-name">
          <input id="rs-name" className="input" value={v} autoFocus onChange={(e) => setV(e.target.value)} list="rs-options" onKeyDown={(e) => { if (e.key === "Enter" && v.trim() !== label) onSave(v); }} />
        </Field>
        <div className="faint" style={{ fontSize: 12.5 }}>Pick an existing sector below to merge into it.</div>
        <datalist id="rs-options">{options.map((o) => <option key={o} value={o} />)}</datalist>
        {options.length > 0 && <div className="chips">{options.slice(0, 12).map((o) => <button key={o} type="button" className={`chip ${v === o ? "on" : ""}`} onClick={() => setV(o)}>{o}</button>)}</div>}
      </div>
    </Modal>
  );
}
