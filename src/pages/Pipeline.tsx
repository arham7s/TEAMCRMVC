import { useMemo, useState } from "react";
import type { DealStage, SavedView } from "../domain/types";
import { ROUNDS, SOURCES, STAGES, STAGE_LABEL } from "../domain/pipeline";
import { useData, useUI } from "../state/AppState";
import { knownSectors } from "../logic/selectors";
import { formatDayMonth } from "../lib/dates";
import { uid } from "../lib/text";
import { CompanyAvatar, EmptyState, Field, KindDot, Modal } from "../ui/primitives";
import { CompanyPreview, useStageChange } from "../ui/CompanyPreview";
import { Icon } from "../ui/Icon";
import { DEFAULT_VIEWS, dealRows, viewMatches, viewSummary, type DealRow } from "../logic/deals";
import { EditCell, TouchLines, ago, dueLabel, useCompanyField } from "../ui/DealBits";
import { findDue } from "../logic/emailParse";

type Mode = "board" | "table";
const EMPTY_VIEW: SavedView = { id: "all", name: "All deals" };
const strip = (v: SavedView) => JSON.stringify({ ...v, id: "", name: "" });

/**
 * OpenDealflow-style pipeline board, plus (CHANGED) Affinity-style saved views,
 * a table view with inline editing, and last touch / next step on every deal.
 */
export function PipelinePage() {
  const { data, saveSettings } = useData();
  const ui = useUI();
  const rows = useMemo(() => dealRows(data), [data]);
  const views = data.settings.savedViews ?? DEFAULT_VIEWS;
  const fields = data.settings.customFields ?? [];
  const [activeId, setActiveId] = useState<string>(() => { try { return localStorage.getItem("vcworklog.pipeView") || "all"; } catch { return "all"; } });
  const saved = views.find((v) => v.id === activeId);
  const [f, setF] = useState<SavedView>(saved ?? EMPTY_VIEW);
  const [mode, setMode] = useState<Mode>(() => { try { return (localStorage.getItem("vcworklog.pipeMode") as Mode) || "board"; } catch { return "board"; } });
  const [showClosed, setShowClosed] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<DealStage | null>(null);
  const [naming, setNaming] = useState(false);
  const [more, setMore] = useState(false);
  const { change, modal } = useStageChange();

  const pickView = (v: SavedView | null) => {
    const nv = v ?? EMPTY_VIEW;
    setActiveId(nv.id); setF(nv);
    try { localStorage.setItem("vcworklog.pipeView", nv.id); } catch { /* ignore */ }
  };
  const pickMode = (m: Mode) => { setMode(m); try { localStorage.setItem("vcworklog.pipeMode", m); } catch { /* ignore */ } };
  const dirty = strip(f) !== strip(saved ?? EMPTY_VIEW);
  const setViews = (list: SavedView[]) => saveSettings({ ...data.settings, savedViews: list });
  const saveAs = async (name: string) => {
    const v: SavedView = { ...f, id: uid("v"), name };
    await setViews([...views, v]); pickView(v); ui.toast(`Saved view “${name}”`);
  };
  const update = async () => { if (!saved) return; const v = { ...f, id: saved.id, name: saved.name }; await setViews(views.map((x) => (x.id === saved.id ? v : x))); setF(v); ui.toast(`Updated “${saved.name}”`); };
  const remove = async (v: SavedView) => {
    const before = views;
    await setViews(views.filter((x) => x.id !== v.id));
    if (activeId === v.id) pickView(null);
    ui.toast(`Removed “${v.name}”`, { action: { label: "Undo", run: () => void setViews(before) } });
  };

  const shown = useMemo(() => rows.filter((r) => viewMatches(r, f)), [rows, f]);
  const counts = useMemo(() => Object.fromEntries(views.map((v) => [v.id, rows.filter((r) => viewMatches(r, v)).length])), [rows, views]);
  const columns = useMemo(() => {
    const cols = Object.fromEntries(STAGES.map((s) => [s.value, [] as DealRow[]])) as Record<DealStage, DealRow[]>;
    for (const r of shown) cols[r.stage].push(r);
    for (const k of Object.keys(cols) as DealStage[]) cols[k].sort((a, b) => (b.last?.date ?? "").localeCompare(a.last?.date ?? ""));
    return cols;
  }, [shown]);

  const total = Object.keys(data.companies).length;
  const active = rows.filter((r) => !STAGES.find((s) => s.value === r.stage)?.closed).length;
  const noNext = rows.filter((r) => r.noNext).length;
  const visible = STAGES.filter((s) => showClosed || !s.closed);
  const sectors = knownSectors(data);
  const opt = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const roundOpts = opt([...ROUNDS, ...rows.map((r) => r.company.round ?? "")]);
  const sourceOpts = opt([...SOURCES, ...rows.map((r) => r.company.source ?? "")]);

  const drop = (stage: DealStage) => {
    const id = dragId; setDragId(null); setOver(null);
    if (!id) return;
    const r = rows.find((x) => x.company.id === id);
    if (r && r.stage !== stage) change(r.company, stage);
  };

  return (
    <div className="pipeline-page">
      <div className="page-head">
        <div>
          <h1>Pipeline</h1>
          <div className="sub">{active} active · {columns.invested.length} invested · {columns.passed.length} passed{noNext ? <> · <button className="linklike warn-link" onClick={() => pickView(views.find((v) => v.noNext) ?? { id: "tmp", name: "No next step", noNext: true })}>{noNext} without a next step</button></> : null}</div>
        </div>
        <div className="seg" role="tablist" aria-label="Pipeline view">
          <button role="tab" className={mode === "board" ? "on" : ""} aria-selected={mode === "board"} onClick={() => pickMode("board")}><Icon name="dashboard" size={13} /> Board</button>
          <button role="tab" className={mode === "table" ? "on" : ""} aria-selected={mode === "table"} onClick={() => pickMode("table")}><Icon name="sheet" size={13} /> Table</button>
        </div>
      </div>

      {/* CHANGED: saved views as tabs */}
      <div className="view-tabs" role="tablist" aria-label="Saved views">
        <button role="tab" aria-selected={activeId === "all"} className={`view-tab ${activeId === "all" ? "on" : ""}`} onClick={() => pickView(null)}>All deals<span className="num">{rows.length}</span></button>
        {views.map((v) => (
          <span key={v.id} className={`view-tab ${activeId === v.id ? "on" : ""}`}>
            <button role="tab" aria-selected={activeId === v.id} onClick={() => pickView(v)} title={viewSummary(v, (s) => STAGE_LABEL[s])}>{v.name}<span className="num">{counts[v.id] ?? 0}</span></button>
            <button className="vt-x" onClick={() => void remove(v)} aria-label={`Remove view ${v.name}`}><Icon name="x" size={11} /></button>
          </span>
        ))}
      </div>

      <div className="pipe-filters">
        <div className="search-inline">
          <Icon name="search" />
          <input className="input sm" placeholder="Filter companies" value={f.q ?? ""} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Filter pipeline" />
        </div>
        <select className="select sm" value={f.sector ?? ""} onChange={(e) => setF({ ...f, sector: e.target.value || undefined })} aria-label="Sector"><option value="">Any sector</option>{sectors.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="select sm" value={f.round ?? ""} onChange={(e) => setF({ ...f, round: e.target.value || undefined })} aria-label="Round"><option value="">Any round</option>{roundOpts.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="select sm" value={f.source ?? ""} onChange={(e) => setF({ ...f, source: e.target.value || undefined })} aria-label="Source"><option value="">Any source</option>{sourceOpts.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="select sm" value={String(f.quietDays ?? "")} onChange={(e) => setF({ ...f, quietDays: Number(e.target.value) || undefined })} aria-label="Last contact"><option value="">Any last contact</option><option value="7">Quiet 7d+</option><option value="14">Quiet 14d+</option><option value="30">Quiet 30d+</option></select>
        <label className="pf-check"><input type="checkbox" checked={!!f.noNext} onChange={(e) => setF({ ...f, noNext: e.target.checked || undefined })} />No next step</label>
        <button className={`btn ghost sm ${more ? "on" : ""}`} onClick={() => setMore(!more)}><Icon name="pipeline" size={13} />Stages{f.stages?.length ? ` (${f.stages.length})` : ""}</button>
        <span style={{ flex: 1 }} />
        {mode === "board" && <label className="pf-check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />Show closed</label>}
        {dirty && saved && <button className="btn sm" onClick={() => void update()}>Update “{saved.name}”</button>}
        {dirty && <button className="btn sm primary" onClick={() => setNaming(true)}><Icon name="plus" size={13} />Save view</button>}
        {dirty && <button className="btn ghost sm" onClick={() => setF(saved ?? EMPTY_VIEW)}>Reset</button>}
      </div>
      {(more || fields.some((x) => x.type === "select")) && (
        <div className="pipe-filters sub">
          {more && STAGES.map((s) => {
            const on = !!f.stages?.includes(s.value);
            return <button key={s.value} className={`stage-chip st-${s.value} ${on ? "on" : ""}`} aria-pressed={on} onClick={() => { const st = new Set(f.stages ?? []); if (on) st.delete(s.value); else st.add(s.value); setF({ ...f, stages: st.size ? [...st] : undefined }); }}><span className="sw" />{s.label}</button>;
          })}
          {fields.filter((x) => x.type === "select").map((cf) => (
            <select key={cf.id} className="select sm" value={f.custom?.[cf.id] ?? ""} aria-label={cf.label} onChange={(e) => { const c = { ...(f.custom ?? {}) }; if (e.target.value) c[cf.id] = e.target.value; else delete c[cf.id]; setF({ ...f, custom: Object.keys(c).length ? c : undefined }); }}>
              <option value="">Any {cf.label}</option>{cf.options?.map((o) => <option key={o}>{o}</option>)}
            </select>
          ))}
        </div>
      )}

      {total === 0 ? (
        <div className="card"><EmptyState icon="building" title="Your pipeline is empty" action={<button className="btn soft" onClick={() => ui.navigate({ page: "log" })}>Log today’s work</button>}>Companies you log appear here in the right stage automatically.</EmptyState></div>
      ) : mode === "table" ? (
        <DealTable rows={shown} onOpen={setPreview} change={change} />
      ) : (
        <div className="board" role="list">
          {visible.map((s) => (
            <section key={s.value} className={`board-col st-${s.value} ${over === s.value ? "over" : ""}`} role="listitem" aria-label={s.label}
              onDragOver={(e) => { e.preventDefault(); setOver(s.value); }} onDragLeave={() => setOver((o) => (o === s.value ? null : o))} onDrop={() => drop(s.value)}>
              <header className="board-col-head">
                <span className="stage-dot" />
                <span className="board-col-title">{s.label}</span>
                <span className="board-count num">{columns[s.value].length}</span>
              </header>
              <div className="board-cards">
                {columns[s.value].length === 0 && <div className="board-empty">{s.hint}</div>}
                {columns[s.value].map((r) => {
                  const c = r.company; const id = c.id;
                  const kinds = Object.keys(r.stats.kinds);
                  const quiet = r.last && r.last.days >= 14 && !s.closed;
                  return (
                    <button key={id} className={`deal-card ${dragId === id ? "dragging" : ""} ${quiet ? "cold" : ""}`} draggable
                      onDragStart={(e) => { setDragId(id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); }}
                      onDragEnd={() => { setDragId(null); setOver(null); }}
                      onClick={() => setPreview(id)} aria-label={`${c.name}, ${s.label}. Open preview`}>
                      <div className="row" style={{ gap: 8, minWidth: 0 }}>
                        <CompanyAvatar name={c.name} size="sm" />
                        <div style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                          <div className="deal-name">{c.name}</div>
                          <div className="deal-sub">{[c.sector, c.round].filter(Boolean).join(" · ") || "—"}</div>
                        </div>
                      </div>
                      {!s.closed && <TouchLines r={r} />}
                      <div className="deal-foot">
                        <span className="kind-dots">{kinds.map((k) => <KindDot key={k} kind={k} />)}</span>
                        {r.stats.openFollowups > 0 && <span className="deal-flag" title="Open follow-ups"><Icon name="flag" size={11} />{r.stats.openFollowups}</span>}
                        {quiet && <span className="deal-cold" title={`No activity for ${r.last!.days} days`}><Icon name="clock" size={11} />{r.last!.days}d</span>}
                        <span className="faint" style={{ marginLeft: "auto" }}>{r.stats.lastDate ? formatDayMonth(r.stats.lastDate) : "New"}{!r.manual && " · auto"}</span>
                      </div>
                      {s.value === "passed" && c.passReason && <div className="deal-pass">{c.passReason}</div>}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      {shown.length === 0 && total > 0 && <div className="card card-pad faint" style={{ marginTop: 12 }}>No deals match this view.</div>}
      {preview && <CompanyPreview companyId={preview} onClose={() => setPreview(null)} />}
      {naming && <NameViewModal summary={viewSummary(f, (s) => STAGE_LABEL[s])} onClose={() => setNaming(false)} onSave={(n) => { setNaming(false); void saveAs(n); }} />}
      {modal}
    </div>
  );
}

function NameViewModal({ summary, onClose, onSave }: { summary: string; onClose: () => void; onSave: (name: string) => void }) {
  const [n, setN] = useState("");
  return (
    <Modal title="Save this view" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!n.trim()} onClick={() => onSave(n.trim())}>Save view</button>
    </>}>
      <div className="stack">
        <Field label="Name" htmlFor="view-name"><input id="view-name" className="input" autoFocus value={n} onChange={(e) => setN(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && n.trim()) onSave(n.trim()); }} placeholder="e.g. Seed deeptech to chase" /></Field>
        <div className="faint" style={{ fontSize: 12.5 }}>Shows: {summary}</div>
      </div>
    </Modal>
  );
}

/** CHANGED: spreadsheet-style deal table — click any cell to edit it in place. */
function DealTable({ rows, onOpen, change }: { rows: DealRow[]; onOpen: (id: string) => void; change: (c: DealRow["company"], s: DealStage) => void }) {
  const { data } = useData();
  const set = useCompanyField();
  const fields = data.settings.customFields ?? [];
  const sectors = knownSectors(data);
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: "last", dir: -1 });
  const key = (r: DealRow): string | number => {
    switch (sort.k) {
      case "name": return r.company.name.toLowerCase();
      case "stage": return STAGES.findIndex((s) => s.value === r.stage);
      case "last": return r.last?.date ?? "";
      case "next": return r.next?.due ?? (r.next ? "9999" : "");
      default: return (sort.k.startsWith("cf:") ? r.company.custom?.[sort.k.slice(3)] : (r.company as unknown as Record<string, string>)[sort.k]) ?? "";
    }
  };
  const sorted = [...rows].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  const th = (k: string, label: string, cls = "") => (
    <th className={cls}><button className="th-sort" onClick={() => setSort({ k, dir: sort.k === k ? (sort.dir === 1 ? -1 : 1) : 1 })}>{label}{sort.k === k && <span style={{ display: "inline-flex", transform: sort.dir === 1 ? "rotate(180deg)" : undefined }}><Icon name="down" size={11} /></span>}</button></th>
  );
  return (
    <div className="card table-card deal-table-wrap">
      <table className="data-table deal-table">
        <thead><tr>
          {th("name", "Company")}{th("stage", "Stage")}{th("sector", "Sector")}{th("round", "Round")}{th("source", "Source")}
          {th("last", "Last touch")}{th("next", "Next step")}<th>Due</th>
          {fields.map((cf) => th(`cf:${cf.id}`, cf.label))}
        </tr></thead>
        <tbody>
          {sorted.map((r) => {
            const c = r.company;
            return (
              <tr key={c.id}>
                <td><button className="dt-name" onClick={() => onOpen(c.id)}><CompanyAvatar name={c.name} size="sm" /><b>{c.name}</b></button></td>
                <td><select className={`cell-in cell-select stage-cell st-${r.stage}`} value={r.stage} aria-label={`${c.name} stage`} onChange={(e) => change(c, e.target.value as DealStage)}>
                  {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></td>
                <td><EditCell label={`${c.name} sector`} value={c.sector ?? ""} list={sectors} onSave={(v) => void set(c, { sector: v })} /></td>
                <td><EditCell label={`${c.name} round`} value={c.round ?? ""} list={ROUNDS} onSave={(v) => void set(c, { round: v })} /></td>
                <td><EditCell label={`${c.name} source`} value={c.source ?? ""} list={SOURCES} onSave={(v) => void set(c, { source: v })} /></td>
                <td className={`dt-last ${r.last && r.last.days >= 14 ? "quiet" : ""}`}>{r.last ? <>{ago(r.last.days)}<span className="faint"> · {r.last.what}</span></> : <span className="faint">—</span>}</td>
                <td className="dt-next"><EditCell label={`${c.name} next step`} value={c.nextStep ?? ""} placeholder={r.next?.fromFollowup ? `↳ ${r.next.text}` : r.noNext ? "Add next step" : "—"} className={r.noNext ? "warn" : ""} onSave={(v) => void set(c, { nextStep: v, nextStepDue: v ? (c.nextStepDue || findDue(v)?.due || "") : "" })} /></td>
                <td className={r.next?.overdue ? "dt-late" : ""}>{c.nextStep ? <EditCell type="date" label={`${c.name} next step due`} value={c.nextStepDue ?? ""} onSave={(v) => void set(c, { nextStepDue: v })} /> : <span className="faint">{r.next?.due ? dueLabel(r.next.due) : ""}</span>}</td>
                {fields.map((cf) => (
                  <td key={cf.id}><EditCell label={`${c.name} ${cf.label}`} value={c.custom?.[cf.id] ?? ""} type={cf.type === "select" ? "select" : cf.type === "number" ? "number" : "text"} options={cf.options?.map((o) => ({ value: o, label: o }))}
                    onSave={(v) => void set(c, { custom: { ...(c.custom ?? {}), [cf.id]: v } })} /></td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="dt-foot faint">Click any cell to edit · Enter saves · Esc cancels · click a column to sort</div>
    </div>
  );
}
