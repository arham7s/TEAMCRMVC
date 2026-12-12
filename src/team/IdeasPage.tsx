import { useMemo, useRef, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { IDEA_COLUMNS, IDEA_SHEETS, type Idea, type IdeaSheet } from "./types";
import { companyForIdea, isPassedIdea, materialise, rowsToIdeas, splitNew, type ParsedSheet } from "./ideasIO";
import { writeXlsx } from "./xlsxWrite";
import { parseTsv } from "../logic/files";
import { saveFile } from "../lib/download";
import { formatDate, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Icon } from "../ui/Icon";
import { EmptyState, Modal, Segmented } from "../ui/primitives";
import { MoreMenu } from "../ui/MoreMenu";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";

/**
 * Ideas — the team's Ideas tracker workbook (Inbound and Mails tabs) as a live, shared sheet.
 * Same columns and dropdowns as the Excel file; edit any cell in place, paste rows straight
 * from Excel, import or export the whole workbook, and move an idea to the pipeline or pass
 * on it (a reason is required).
 */
export const PASS_REASONS = ["Too early", "Outside thesis", "Valuation too high", "Weak team", "Small market", "Crowded space", "No response"];

export function IdeasPage() {
  const { data, upsertIdeas, deleteIdeas, updateCompany } = useData();
  const ui = useUI();
  const team = useTeam();
  const [tab, setTab] = useState<IdeaSheet>(() => (sessionStorage.getItem("dd.ideasTab") as IdeaSheet) || "inbound");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [hidePassed, setHidePassed] = useState(false);
  const [mine, setMine] = useState(false);
  const [order, setOrder] = useState<"sheet" | "newest">("sheet");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [imported, setImported] = useState<ParsedSheet[] | null>(null);
  const [passing, setPassing] = useState<Idea | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const all = useMemo(() => Object.values(data.ideas ?? {}), [data.ideas]);
  const cols = IDEA_COLUMNS[tab];
  const memberNames = team.members.map((m) => m.name);
  const pickTab = (t: IdeaSheet) => { setTab(t); setStatus(null); try { sessionStorage.setItem("dd.ideasTab", t); } catch { /* ignore */ } };

  const onTab = all.filter((i) => i.sheet === tab);
  const statuses = [...new Set(onTab.map((i) => i.status?.trim()).filter(Boolean) as string[])].sort();
  const ql = q.trim().toLowerCase();
  const rows = onTab
    .filter((i) => !ql || [i.startup, i.oneLiner, i.sector, i.founder, i.location, i.comment, i.notes].some((v) => v?.toLowerCase().includes(ql)))
    .filter((i) => !status || i.status === status)
    .filter((i) => !hidePassed || !isPassedIdea(i))
    .filter((i) => !mine || [i.repliedBy, i.evaluatedBy].some((v) => v?.toLowerCase().includes(team.me.name.toLowerCase())))
    .sort(order === "sheet" ? (a, b) => (a.srNo ?? 1e9) - (b.srNo ?? 1e9) || a.createdAt.localeCompare(b.createdAt) : (a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.createdAt.localeCompare(a.createdAt));

  const save = (i: Idea, patch: Partial<Idea>) => upsertIdeas([{ ...i, ...patch, updatedAt: new Date().toISOString() }]).catch((e) => ui.toast(String(e.message ?? e)));

  const addRow = async () => {
    const [it] = materialise([{ sheet: tab, startup: "New startup", date: todayISO(), repliedBy: tab === "mails" ? undefined : team.me.name }], all);
    await upsertIdeas([it]);
    setOrder("sheet"); setQ(""); setStatus(null);
    setTimeout(() => (document.querySelector(`[data-idea="${it.id}"] .ic-startup`) as HTMLElement | null)?.click(), 60);
  };

  const toPipeline = async (i: Idea) => {
    const { company, created } = companyForIdea(i, data.companies);
    if (created) await updateCompany(company);
    await save(i, { companyId: company.id });
    ui.toast(created ? `${company.name} added to the pipeline` : `Linked to ${company.name} in the pipeline`, { action: { label: "Open", run: () => ui.navigate({ page: "company", companyId: company.id }) } });
  };

  const pass = async (i: Idea, reason: string) => {
    const now = new Date().toISOString();
    await save(i, { passReason: reason, status: i.sheet === "mails" ? "Passed for Now" : "Passed" });
    const c = i.companyId ? data.companies[i.companyId] : undefined;
    if (c && c.stage !== "passed") await updateCompany({ ...c, stage: "passed", passReason: reason, stageUpdatedAt: now, stageLog: [...(c.stageLog ?? []), { stage: "passed", at: now }], updatedAt: now });
    ui.toast(`Passed on ${i.startup}`, { action: { label: "Undo", run: () => void upsertIdeas([i]) } });
  };

  const remove = async (i: Idea) => {
    await deleteIdeas([i.id]);
    ui.toast(`Deleted ${i.startup}`, { action: { label: "Undo", run: () => void upsertIdeas([i]) } });
  };

  const exportAll = async () => {
    const sheet = (t: IdeaSheet) => ({
      name: t === "inbound" ? "Inbound" : "Mails",
      widths: [...IDEA_COLUMNS[t].map((c) => Math.round((c.width ?? 120) / 7)), 16, 30],
      rows: [[...IDEA_COLUMNS[t].map((c) => c.label), "Pipeline", "Pass reason"],
        ...all.filter((i) => i.sheet === t).sort((a, b) => (a.srNo ?? 0) - (b.srNo ?? 0)).map((i) => [
          ...IDEA_COLUMNS[t].map((c) => (c.key === "date" && i.date ? formatDate(i.date, "d MMM yyyy") : String(i[c.key] ?? ""))),
          i.companyId && data.companies[i.companyId] ? STAGE_LABEL[stageOf(data.companies[i.companyId]).stage] : "", i.passReason ?? "",
        ])],
    });
    const bytes = await writeXlsx([sheet("inbound"), sheet("mails")]);
    const r = await saveFile(`Ideas tracker ${todayISO()}.xlsx`, bytes.slice().buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    if (r === "saved") ui.toast("Ideas exported to Excel");
  };

  const importFile = async (f: File) => {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let sheets: { name: string; rows: string[][] }[];
      const office = await import("../ui/preview/office");
      sheets = /\.(csv|tsv|txt)$/i.test(f.name) ? office.readDelimited(await f.text(), f.name) : await office.readXlsx(bytes);
      const parsed = sheets.map((s) => rowsToIdeas(s.rows, s.name, tab)).filter((p): p is ParsedSheet => !!p && p.ideas.length > 0);
      if (!parsed.length) { ui.toast("No startups found — the sheet needs a “Startup” column"); return; }
      setImported(parsed);
    } catch (e) { ui.toast(`Couldn't read that file: ${(e as Error).message ?? e}`); }
  };

  const counts = Object.fromEntries(IDEA_SHEETS.map((s) => [s.value, all.filter((i) => i.sheet === s.value).length])) as Record<IdeaSheet, number>;
  const inPipe = onTab.filter((i) => i.companyId).length;
  const passed = onTab.filter(isPassedIdea).length;

  return (
    <div className="ideas-page">
      <div className="page-head">
        <div>
          <h1>Ideas</h1>
          <p className="sub">The team's Ideas tracker — {counts.inbound} inbound, {counts.mails} from mails. {onTab.length > 0 && <>On this tab: <b>{inPipe}</b> in the pipeline, <b>{passed}</b> passed.</>}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setPasteOpen(true)} disabled={!team.canEdit}><Icon name="paste" size={14} />Paste rows</button>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={!team.canEdit}><Icon name="upload" size={14} />Import Excel</button>
          <input ref={fileRef} type="file" hidden accept=".xlsx,.csv,.tsv" aria-label="Choose an Ideas tracker file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
          <button className="btn" onClick={() => void exportAll()} disabled={!all.length}><Icon name="download" size={14} />Export Excel</button>
          <button className="btn primary" onClick={() => void addRow()} disabled={!team.canEdit}><Icon name="plus" size={14} />Add idea</button>
        </div>
      </div>

      <div className="ideas-bar">
        <Segmented<IdeaSheet> value={tab} onChange={pickTab} options={IDEA_SHEETS.map((s) => ({ value: s.value, label: `${s.label} · ${counts[s.value]}` }))} />
        <label className="ideas-search"><Icon name="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search startup, sector, founder…" aria-label="Search ideas" /></label>
        <button className={`chip ${mine ? "on" : ""}`} onClick={() => setMine((v) => !v)}>Mine</button>
        <button className={`chip ${hidePassed ? "on" : ""}`} onClick={() => setHidePassed((v) => !v)}>Hide passed</button>
        <select className="select sm ideas-order" value={order} onChange={(e) => setOrder(e.target.value as "sheet" | "newest")} aria-label="Order"><option value="sheet">Sheet order</option><option value="newest">Newest first</option></select>
      </div>
      {statuses.length > 1 && (
        <div className="chips ideas-status" role="group" aria-label="Filter by status">
          <button className={`chip ${!status ? "on" : ""}`} onClick={() => setStatus(null)}>All statuses</button>
          {statuses.map((s) => <button key={s} className={`chip ${status === s ? "on" : ""}`} onClick={() => setStatus(status === s ? null : s)}>{s} <span className="num">{onTab.filter((i) => i.status === s).length}</span></button>)}
        </div>
      )}

      {onTab.length === 0 ? (
        <EmptyState icon="star" title={`No ${tab === "inbound" ? "inbound ideas" : "ideas from mails"} yet`}
          action={<div className="row" style={{ gap: 8 }}><button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" size={14} />Import the Excel tracker</button><button className="btn" onClick={() => setPasteOpen(true)}>Paste rows</button></div>}>
          Import the Ideas tracker workbook (both tabs come in at once), paste rows copied from Excel, or add ideas one by one.
        </EmptyState>
      ) : (
        <div className="ideas-grid-wrap card">
          <table className="ideas-grid">
            <thead><tr>{cols.map((c) => <th key={c.key} style={{ minWidth: c.width }}>{c.label}</th>)}<th className="ig-act">Pipeline</th></tr></thead>
            <tbody>
              {rows.map((i) => {
                const co = i.companyId ? data.companies[i.companyId] : undefined;
                const future = i.date && i.date > todayISO();
                return (
                  <tr key={i.id} data-idea={i.id} className={isPassedIdea(i) ? "passed" : ""}>
                    {cols.map((c) => (
                      <td key={c.key} className={c.key === "startup" ? "ic-startup-td" : undefined}>
                        <EditCell value={i[c.key] as string | number | undefined} kind={c.key === "date" ? "date" : c.key === "srNo" ? "num" : c.options ? "select" : ["oneLiner", "comment", "notes"].includes(c.key) ? "long" : "text"}
                          options={c.options === "team" ? memberNames : c.options} readOnly={!team.canEdit} cls={c.key === "startup" ? "ic-startup" : undefined}
                          warn={c.key === "date" && future ? "This date is in the future — check it" : undefined}
                          onSave={(v) => void save(i, { [c.key]: c.key === "srNo" ? (v ? Number(v) : null) : v } as Partial<Idea>)} />
                      </td>
                    ))}
                    <td className="ig-act">
                      <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                        {co ? <button className="btn soft sm" onClick={() => ui.navigate({ page: "company", companyId: co.id })} title="Open the deal">{STAGE_LABEL[stageOf(co).stage]}</button>
                          : isPassedIdea(i) ? <span className="pill-pass" title={i.passReason}>Passed</span>
                          : <button className="btn sm" disabled={!team.canEdit} onClick={() => void toPipeline(i)}><Icon name="pipeline" size={13} />Pipeline</button>}
                        <MoreMenu label={`Actions for ${i.startup}`} items={[
                          ...(co ? [{ label: "Open the deal", icon: "building", onClick: () => ui.navigate({ page: "company", companyId: co.id }) }] : [{ label: "Move to pipeline", icon: "pipeline", onClick: () => void toPipeline(i) }]),
                          ...(!isPassedIdea(i) ? [{ label: "Pass…", icon: "x", onClick: () => setPassing(i) }] : [{ label: "Undo pass", icon: "repeat", onClick: () => void save(i, { passReason: "", status: "" }) }]),
                          { label: "Start an evaluation", icon: "clipboard", onClick: () => ui.navigate({ page: "evals", prefill: i.startup }) },
                          { label: "Delete row", icon: "trash", danger: true, onClick: () => void remove(i) },
                        ]} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <div className="empty" style={{ padding: 22 }}><p>No ideas match these filters.</p></div>}
        </div>
      )}

      {pasteOpen && <PasteRows tab={tab} onClose={() => setPasteOpen(false)} onParsed={(p) => { setPasteOpen(false); setImported([p]); }} />}
      {imported && <ImportPreview sheets={imported} existing={all} onClose={() => setImported(null)} onDone={async (list) => {
        await upsertIdeas(list); setImported(null);
        ui.toast(`${list.length} ${list.length === 1 ? "idea" : "ideas"} added`, { action: { label: "Undo", run: () => void deleteIdeas(list.map((x) => x.id)) } });
      }} />}
      {passing && <PassModal name={passing.startup} onClose={() => setPassing(null)} onPass={(r) => { void pass(passing, r); setPassing(null); }} />}
    </div>
  );
}

/** One spreadsheet cell: shows the value, turns into an input on click, saves on blur / Enter. */
export function EditCell({ value, kind, options, onSave, readOnly, cls, warn }: {
  value: string | number | undefined; kind: "text" | "long" | "date" | "num" | "select" | "combo"; options?: string[]; onSave: (v: string) => void; readOnly?: boolean; cls?: string; warn?: string;
}) {
  const [editing, setEditing] = useState(false);
  const shown = value === undefined || value === null ? "" : String(value);
  const [v, setV] = useState(shown);
  const start = () => { if (readOnly) return; setV(shown); setEditing(true); };
  const commit = () => { setEditing(false); if (v.trim() !== shown) onSave(v.trim()); };
  if (!editing) {
    const label = kind === "date" && shown ? formatDate(shown, "d MMM yyyy") : shown;
    const isUrl = /^https?:\/\//i.test(shown);
    return (
      <div className={`ig-cell ${kind} ${cls ?? ""} ${warn ? "warn" : ""}`} role="button" tabIndex={0} title={warn ?? (shown.length > 40 ? shown : undefined)} onClick={start} onKeyDown={(e) => { if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); start(); } }}>
        {isUrl ? <a href={shown} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{shown.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a> : label || <span className="ig-empty">—</span>}
      </div>
    );
  }
  const keys = (e: React.KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(false); } if (e.key === "Enter" && (kind !== "long" || !e.shiftKey)) { e.preventDefault(); commit(); } };
  if (kind === "select") return (
    <select className="ig-input" autoFocus value={v} onChange={(e) => { setV(e.target.value); setEditing(false); if (e.target.value !== shown) onSave(e.target.value); }} onBlur={() => setEditing(false)} onKeyDown={keys}>
      <option value="">—</option>{[...new Set([...(options ?? []), ...(shown && !options?.includes(shown) ? [shown] : [])])].map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  // A dropdown that still accepts a new value (sourcing tracker columns).
  if (kind === "combo") { const lid = `dl-${Math.random().toString(36).slice(2, 8)}`; return <><input className="ig-input" autoFocus list={lid} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={keys} /><datalist id={lid}>{(options ?? []).map((o) => <option key={o} value={o} />)}</datalist></>; }
  if (kind === "long") return <textarea className="ig-input long" autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={keys} rows={3} />;
  return <input className="ig-input" autoFocus type={kind === "date" ? "date" : kind === "num" ? "number" : "text"} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={keys} />;
}

function PasteRows({ tab, onClose, onParsed }: { tab: IdeaSheet; onClose: () => void; onParsed: (p: ParsedSheet) => void }) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => (text.trim() ? rowsToIdeas(parseTsv(text), tab === "mails" ? "Mails" : "Inbound", tab) : null), [text, tab]);
  return (
    <Modal title="Paste rows from Excel" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!parsed?.ideas.length} onClick={() => parsed && onParsed(parsed)}>Preview {parsed?.ideas.length ?? 0} {parsed?.ideas.length === 1 ? "row" : "rows"}</button></>}>
      <p className="muted" style={{ marginBottom: 10 }}>Copy rows in the tracker (with or without the header row) and paste them here. Columns are read in the {tab === "inbound" ? "Inbound" : "Mails"} tab's order: {IDEA_COLUMNS[tab].map((c) => c.label).join(" · ")}.</p>
      <textarea className="textarea" autoFocus rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste here (Ctrl/⌘ + V)" aria-label="Rows to paste" />
    </Modal>
  );
}

function ImportPreview({ sheets, existing, onClose, onDone }: { sheets: ParsedSheet[]; existing: Idea[]; onClose: () => void; onDone: (list: Idea[]) => void }) {
  const flat = sheets.flatMap((s) => s.ideas);
  const { fresh, dupes } = splitNew(flat, existing);
  const by = (t: IdeaSheet) => fresh.filter((f) => f.sheet === t).length;
  return (
    <Modal title="Import ideas" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!fresh.length} onClick={() => onDone(materialise(fresh, existing))}>Add {fresh.length} {fresh.length === 1 ? "idea" : "ideas"}</button></>}>
      <div className="stack">
        <p>Found <b>{flat.length}</b> {flat.length === 1 ? "startup" : "startups"} in {sheets.map((s) => `“${s.name}”`).join(", ")}: <b>{by("inbound")}</b> new on Inbound, <b>{by("mails")}</b> new on Mails{dupes.length ? <>, <b>{dupes.length}</b> already in the tracker (skipped)</> : null}.</p>
        <div className="import-preview">
          <table className="tbl"><thead><tr><th>Tab</th><th>Startup</th><th>Date</th><th>Sector</th><th>Status</th></tr></thead>
            <tbody>{fresh.slice(0, 60).map((f, i) => <tr key={i}><td>{f.sheet === "inbound" ? "Inbound" : "Mails"}</td><td><b>{f.startup}</b></td><td>{f.date ? formatDate(f.date, "d MMM yyyy") : <span className="faint">—</span>}</td><td>{f.sector ?? ""}</td><td>{f.status ?? ""}</td></tr>)}</tbody>
          </table>
          {fresh.length > 60 && <p className="faint" style={{ padding: 8 }}>…and {fresh.length - 60} more</p>}
        </div>
        {fresh.some((f) => !f.date) && <p className="faint" style={{ fontSize: 12.5 }}>{fresh.filter((f) => !f.date).length} rows have no readable date; they're added without one.</p>}
      </div>
    </Modal>
  );
}

export function PassModal({ name, onClose, onPass }: { name: string; onClose: () => void; onPass: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal title={`Pass on ${name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger solid" disabled={!reason.trim()} onClick={() => onPass(reason.trim())}>Pass</button></>}>
      <div className="stack">
        <p className="muted">Why are we passing? The reason is kept so the team can answer “why did we pass?” later.</p>
        <div className="chips">{PASS_REASONS.map((r) => <button key={r} className={`chip ${reason === r ? "on" : ""}`} onClick={() => setReason(r)}>{r}</button>)}</div>
        <input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or write the reason" aria-label="Pass reason" onKeyDown={(e) => { if (e.key === "Enter" && reason.trim()) onPass(reason.trim()); }} />
      </div>
    </Modal>
  );
}

export const newIdeaId = () => uid("i");
