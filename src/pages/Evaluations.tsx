import { EvalSummaryView } from "../team/EvalSummary";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EVAL_CALL_TYPES, EVAL_FIELDS, EVAL_SECTIONS, EVAL_VERDICTS, evalFilled, evalProgress, type EvalField, type EvalCallType, type Evaluation } from "../domain/evaluation";
import type { MeetingType } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { previousEval, useStartEvaluation } from "../logic/evals";
import { suggestCompanies } from "../logic/selectors";
import { formatDayMonth, formatLong, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { saveFile } from "../lib/download";
import { CompanyAvatar, Field, Modal, EmptyState } from "../ui/primitives";
import { MoreMenu } from "../ui/MoreMenu";
import { Icon } from "../ui/Icon";
import { decksForCompany } from "../logic/decks";
import { CompareView, DeckFillModal, WrapUpModal, type FillPatch } from "./EvalTools";

/*
 * CHANGED: Evaluations — the "Evaluation – Master Format" sheet as a live call workspace.
 * Every section and field of the sheet (answer + extra notes), autosave, call timer,
 * "still to ask" view, verdict & next steps, and Excel export in the original format.
 */

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/* CHANGED: offline safety — every edit is mirrored on this device until the save is confirmed,
   so a closed tab, a crash or a dropped connection mid-call never loses answers. */
const mirrorKey = (id: string) => `vcworklog.evalDraft.${id}`;
const writeMirror = (e: Evaluation) => { try { localStorage.setItem(mirrorKey(e.id), JSON.stringify(e)); } catch { /* ignore */ } };
const readMirror = (id: string): Evaluation | null => { try { const r = localStorage.getItem(mirrorKey(id)); return r ? JSON.parse(r) : null; } catch { return null; } };
const clearMirror = (e: Evaluation) => { try { const m = readMirror(e.id); if (m && m.updatedAt <= e.updatedAt) localStorage.removeItem(mirrorKey(e.id)); } catch { /* ignore */ } };
function useOnline() {
  const [on, setOn] = useState(typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => { const u = () => setOn(navigator.onLine !== false); window.addEventListener("online", u); window.addEventListener("offline", u); return () => { window.removeEventListener("online", u); window.removeEventListener("offline", u); }; }, []);
  return on;
}
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
const clock = (sec: number) => `${Math.floor(sec / 3600) ? `${Math.floor(sec / 3600)}:` : ""}${String(Math.floor((sec % 3600) / 60)).padStart(Math.floor(sec / 3600) ? 2 : 1, "0")}:${String(sec % 60).padStart(2, "0")}`;

async function exportXlsx(evals: Evaluation[], name: string): Promise<"saved" | "failed" | "cancelled"> {
  const { evaluationsToXlsx } = await import("../logic/evalExcel");
  const bytes = await evaluationsToXlsx(evals);
  return (await saveFile(name, bytes.slice().buffer as ArrayBuffer, XLSX_MIME)) as "saved" | "failed" | "cancelled";
}

function ProgressRing({ value, size = 38 }: { value: number; size?: number }) {
  const r = size / 2 - 4, c = 2 * Math.PI * r;
  return (
    <svg className="ev-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} className="track" />
      <circle cx={size / 2} cy={size / 2} r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - value)} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle">{Math.round(value * 100)}</text>
    </svg>
  );
}

/* ================================================================ list */

export function EvaluationsPage() {
  const { data, upsertEval } = useData();
  const ui = useUI();
  const [q, setQ] = useState("");
  const [verdict, setVerdict] = useState<string>("all");
  const [newOpen, setNewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // CHANGED: pick 2–3 evaluations and compare them side by side.
  const [cmpMode, setCmpMode] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [cmpOpen, setCmpOpen] = useState(false);
  const toggleSel = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 3 ? [...s.slice(1), id] : [...s, id]));
  const input = useRef<HTMLInputElement>(null);
  const all = useMemo(() => Object.values(data.evals ?? {}).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)), [data.evals]);
  const list = all.filter((e) => (verdict === "all" || (verdict === "none" ? !e.verdict : e.verdict === verdict)) && (!q.trim() || `${e.companyName} ${e.attendees ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())));

  const exportAll = async () => {
    if (!list.length) return;
    setBusy(true);
    try { const r = await exportXlsx(list, `Evaluations ${todayISO()}.xlsx`); if (r === "saved") ui.toast(`${list.length} ${list.length === 1 ? "evaluation" : "evaluations"} exported — one sheet each`); }
    catch (e) { ui.toast((e as Error).message || "Export failed"); } finally { setBusy(false); }
  };
  const importFile = async (f: File) => {
    try {
      const { xlsxToEvaluations } = await import("../logic/evalExcel");
      const found = await xlsxToEvaluations(await f.arrayBuffer(), f.name.replace(/\.xlsx?$/i, ""));
      if (!found.length) { ui.toast("No filled evaluation found in that file"); return; }
      const now = new Date().toISOString();
      const made: Evaluation[] = [];
      for (const x of found) {
        const co = Object.values(data.companies).find((c) => c.name.trim().toLowerCase() === x.companyName.trim().toLowerCase());
        const e: Evaluation = { ...x, id: uid("v"), companyId: co?.id, companyName: co?.name ?? x.companyName, createdAt: now, updatedAt: now };
        await upsertEval(e); made.push(e);
      }
      ui.toast(`Imported ${made.length} ${made.length === 1 ? "evaluation" : "evaluations"}`);
      if (made.length === 1) ui.navigate({ page: "eval", evalId: made[0].id });
    } catch (e) { ui.toast(`Couldn’t read that file: ${(e as Error).message}`); }
  };

  return (
    <div className="ev-list-page">
      <div className="page-head">
        <div><h1>Evaluations</h1><div className="sub">Your Evaluation – Master Format, filled in live during calls. Exports to the same Excel sheet.</div></div>
        <div className="row wrap" style={{ gap: 8 }}>
          {all.length >= 2 && <button className={`btn ${cmpMode ? "soft" : ""}`} onClick={() => { setCmpMode((v) => !v); setSel([]); }} aria-pressed={cmpMode}><Icon name="chart" size={14} />Compare</button>}
          <button className="btn" onClick={() => input.current?.click()} title="Import a filled Master Format sheet"><Icon name="upload" size={14} />Import Excel</button>
          <button className="btn" disabled={!list.length || busy} onClick={exportAll}><Icon name="download" size={14} />{busy ? "Exporting…" : `Export ${list.length === all.length ? "all" : list.length}`}</button>
          <button className="btn primary" onClick={() => setNewOpen(true)}><Icon name="plus" size={14} />New evaluation</button>
          <input ref={input} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
        </div>
      </div>

      {all.length === 0 ? (
        <div className="card ev-empty">
          <EmptyState icon="target" title="Start your first evaluation" action={<button className="btn primary" onClick={() => setNewOpen(true)}><Icon name="plus" size={14} />New evaluation</button>}>
            Open one when a founder call starts. Fill the sheet as they talk — it saves as you type — then export it to Excel in your usual format.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="row wrap" style={{ gap: 10, marginBottom: 14 }}>
            <div className="sm-search"><Icon name="search" size={14} /><input className="input sm" style={{ width: 240 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a company" aria-label="Find an evaluation" /></div>
            <div className="chips">
              {[["all", "All"], ...EVAL_VERDICTS.map((v) => [v.value, v.label.split(" — ")[0]]), ["none", "No verdict"]].map(([v, l]) => (
                <button key={v} className={`chip ${verdict === v ? "on" : ""}`} onClick={() => setVerdict(v)}>{l}<span className="num" style={{ marginLeft: 5, opacity: 0.7 }}>{v === "all" ? all.length : all.filter((e) => (v === "none" ? !e.verdict : e.verdict === v)).length}</span></button>
              ))}
            </div>
          </div>
          {cmpMode && (
            <div className="cmp-bar" role="status">
              <Icon name="chart" size={15} />
              <span><b>Pick 2 or 3 evaluations</b> to compare side by side{sel.length ? ` · ${sel.length} picked` : ""}</span>
              <button className="btn primary sm" disabled={sel.length < 2} onClick={() => setCmpOpen(true)}>Compare {sel.length >= 2 ? sel.length : ""}</button>
              <button className="btn ghost sm" onClick={() => { setCmpMode(false); setSel([]); }}>Cancel</button>
            </div>
          )}
          <div className="ev-grid">
            {list.map((e) => {
              const v = EVAL_VERDICTS.find((x) => x.value === e.verdict);
              const picked = sel.includes(e.id);
              return (
                <button key={e.id} className={`ev-card ${cmpMode ? "picking" : ""} ${picked ? "picked" : ""}`} aria-pressed={cmpMode ? picked : undefined} onClick={() => (cmpMode ? toggleSel(e.id) : ui.navigate({ page: "eval", evalId: e.id }))}>
                  {cmpMode && <span className="ev-pick" aria-hidden>{picked ? <Icon name="check" size={12} /> : null}</span>}
                  <div className="ev-card-top">
                    <CompanyAvatar name={e.companyName} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="ev-card-name">{e.companyName}</div>
                      <div className="ev-card-sub">{formatDayMonth(e.date)} {e.date.slice(0, 4)} · {EVAL_CALL_TYPES.find((c) => c.value === e.callType)?.label ?? "Call"}{e.duration ? ` · ${Math.round(e.duration / 60)} min` : ""}</div>
                    </div>
                    <ProgressRing value={evalProgress(e)} />
                  </div>
                  <div className="ev-card-bars" aria-hidden>
                    {EVAL_SECTIONS.map((s) => { const n = s.fields.filter((f) => e.values?.[f.k]?.trim()).length; return <i key={s.id} title={`${s.title}: ${n}/${s.fields.length}`} style={{ ["--p" as string]: `${(n / s.fields.length) * 100}%` }} />; })}
                  </div>
                  <div className="ev-card-foot">
                    {v ? <span className={`ev-verdict v-${v.value}`}>{v.label.split(" — ")[0]}</span> : <span className="faint">No verdict yet</span>}
                    <span className="faint">{evalFilled(e)}/{EVAL_FIELDS.length} answered</span>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
      {newOpen && <NewEvalModal onClose={() => setNewOpen(false)} />}
      {cmpOpen && sel.length >= 2 && (() => {
        const picked = sel.map((id) => data.evals?.[id]).filter(Boolean) as Evaluation[];
        return <CompareView evals={picked} onClose={() => setCmpOpen(false)} onExport={() => void exportXlsx(picked, `Comparison ${picked.map((x) => fileSafe(x.companyName)).join(" vs ")}.xlsx`).then((r) => r === "saved" && ui.toast("Comparison exported — one sheet per company"))} />;
      })()}
    </div>
  );
}

export function NewEvalModal({ onClose, company: initial = "" }: { onClose: () => void; company?: string }) {
  const { data } = useData();
  const start = useStartEvaluation();
  const [company, setCompany] = useState(initial);
  const [date, setDate] = useState(todayISO());
  const [callType, setCallType] = useState<EvalCallType>("intro");
  const [attendees, setAttendees] = useState("");
  const [focus, setFocus] = useState(false);
  const sugg = useMemo(() => (company.trim() ? suggestCompanies(data, company, 6) : []), [data, company]);
  const go = async () => { if (!company.trim()) return; onClose(); await start({ company, date, callType, attendees }); };
  return (
    <Modal title="New evaluation" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!company.trim()} onClick={go}><Icon name="target" size={14} />Start evaluation</button>
    </>}>
      <div className="stack">
        <Field label="Company" htmlFor="ne-co">
          <div style={{ position: "relative" }}>
            <input id="ne-co" className="input" autoFocus value={company} onChange={(e) => setCompany(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 120)}
              placeholder="Company name" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void go(); } }} />
            {focus && sugg.length > 0 && !sugg.some((c) => c.name.toLowerCase() === company.trim().toLowerCase()) && (
              <div className="ac-list">{sugg.map((c) => <button key={c.id} type="button" className="ac-item" onMouseDown={(e) => { e.preventDefault(); setCompany(c.name); setAttendees((a) => a || c.founder || ""); }}><CompanyAvatar name={c.name} size="sm" /><span><div className="t">{c.name}</div>{c.sector && <div className="s">{c.sector}</div>}</span></button>)}</div>
            )}
          </div>
        </Field>
        <div className="grid-2">
          <Field label="Date" htmlFor="ne-date"><input id="ne-date" type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <Field label="Founders on the call" optional htmlFor="ne-who"><input id="ne-who" className="input" value={attendees} onChange={(e) => setAttendees(e.target.value)} placeholder="e.g. Ananya Rao, Aniket" /></Field>
        </div>
        <div>
          <div className="field-label">Call type</div>
          <div className="chips">{EVAL_CALL_TYPES.map((c) => <button key={c.value} type="button" className={`chip ${callType === c.value ? "on" : ""}`} onClick={() => setCallType(c.value)}>{c.label}</button>)}</div>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================== editor */

export function EvaluationPage() {
  const { data, upsertEval, deleteEval, appendToLog } = useData();
  const ui = useUI();
  const id = ui.route.evalId ?? "";
  const stored = data.evals?.[id];
  const [e, setE] = useState<Evaluation | undefined>(stored);
  const [status, setStatus] = useState<"saved" | "saving" | "idle">("idle");
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [active, setActive] = useState(EVAL_SECTIONS[0].id);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrapOpen, setWrapOpen] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  // CHANGED (Deal Desk): Summary view — key numbers, answers by section, what's still to ask.
  const [view, setView] = useState<"type" | "summary">(() => (stored && stored.wrappedUp ? "summary" : "type"));
  const online = useOnline();
  const pending = useRef<Evaluation | null>(null);
  const timer = useRef<number>();
  const mainRef = useRef<HTMLDivElement>(null);

  // Pick up the stored copy once it arrives (direct link / reload), but never clobber local typing.
  useEffect(() => { if (stored && (!e || e.id !== stored.id)) setE(stored); }, [stored?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // CHANGED: restore edits that never reached the database (closed tab / crash / offline).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !id) return;
    const m = readMirror(id);
    if (!m) return;
    if (stored && m.updatedAt <= stored.updatedAt) { clearMirror(stored); restored.current = true; return; }
    if (!stored && !data.evals) return; // still loading
    restored.current = true;
    setE(m); pending.current = m; setStatus("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 300);
    ui.toast("Restored answers that hadn’t synced yet");
  }, [id, stored?.updatedAt, data.evals]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const x = pending.current; if (!x) return;
    pending.current = null;
    setStatus("saving");
    try { await upsertEval(x); setStatus("saved"); if (navigator.onLine !== false) clearMirror(x); } catch { setStatus("idle"); ui.toast("Couldn’t save — kept on this device, will retry"); }
  }, [upsertEval, ui]);
  useEffect(() => () => { void flush(); }, [flush]);
  useEffect(() => {
    const f = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [flush]);

  const update = (patch: Partial<Evaluation> | ((x: Evaluation) => Partial<Evaluation>)) => setE((cur) => {
    if (!cur) return cur;
    const next = { ...cur, ...(typeof patch === "function" ? patch(cur) : patch), updatedAt: new Date().toISOString() };
    pending.current = next; setStatus("saving");
    writeMirror(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
    return next;
  });
  const setValue = (k: string, v: string) => update((x) => ({ values: { ...x.values, [k]: v } }));
  const setNote = (k: string, v: string) => update((x) => ({ notes: { ...x.notes, [k]: v } }));

  // Call timer: ticks locally, saved every 15 s and on pause.
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setE((cur) => {
      if (!cur) return cur;
      const next = { ...cur, duration: (cur.duration ?? 0) + 1 };
      if (next.duration % 15 === 0) { pending.current = { ...next, updatedAt: new Date().toISOString() }; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 50); }
      return next;
    }), 1000);
    return () => window.clearInterval(t);
  }, [running, flush]);
  const toggleTimer = () => {
    if (running && e) {
      pending.current = { ...e, updatedAt: new Date().toISOString() }; void flush();
      // CHANGED: pausing after a real call offers the wrap-up.
      if ((e.duration ?? 0) >= 300 && !e.wrappedUp) ui.toast("Call over?", { action: { label: "Wrap up", run: () => setWrapOpen(true) }, ms: 9000 });
    }
    setRunning((v) => !v);
  };

  // Section scroll-spy for the left rail.
  useEffect(() => {
    const root = mainRef.current; if (!root) return;
    const io = new IntersectionObserver((ents) => {
      const vis = ents.filter((x) => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setActive((vis.target as HTMLElement).dataset.sec!);
    }, { rootMargin: "-120px 0px -55% 0px" });
    root.querySelectorAll<HTMLElement>("[data-sec]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [e?.id, onlyEmpty]);

  // ⌘/Ctrl+Enter → next unanswered field.
  const nextEmpty = e ? EVAL_FIELDS.find((f) => !(e.values?.[f.k] ?? "").trim()) : undefined;
  const focusField = (k: string) => {
    const el = document.getElementById(`ev-${k}`) as HTMLTextAreaElement | null;
    if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.focus({ preventScroll: true }); }
  };
  const focusNextEmpty = (after?: string) => {
    if (!e) return;
    const idx = after ? EVAL_FIELDS.findIndex((f) => f.k === after) : -1;
    const order = [...EVAL_FIELDS.slice(idx + 1), ...EVAL_FIELDS.slice(0, idx + 1)];
    const f = order.find((x) => x.k !== after && !(e.values?.[x.k] ?? "").trim());
    if (f) focusField(f.k); else ui.toast("Every field has an answer 🎉");
  };

  if (!e) {
    return <div className="card" style={{ marginTop: 24 }}><EmptyState icon="target" title={data.evals ? "Evaluation not found" : "Loading…"} action={<button className="btn" onClick={() => ui.navigate({ page: "evals" })}>All evaluations</button>} /></div>;
  }

  const prev = previousEval(data.evals, e);
  const progress = evalProgress(e);
  const company = e.companyId ? data.companies[e.companyId] : undefined;
  const copyFromPrev = () => {
    if (!prev) return;
    let n = 0;
    update((x) => {
      const values = { ...x.values }, notes = { ...x.notes };
      for (const f of EVAL_FIELDS) {
        if (!values[f.k]?.trim() && prev.values?.[f.k]?.trim()) { values[f.k] = prev.values[f.k]; n++; }
        if (!notes[f.k]?.trim() && prev.notes?.[f.k]?.trim()) notes[f.k] = prev.notes[f.k];
      }
      return { values, notes };
    });
    setTimeout(() => ui.toast(n ? `Filled ${n} empty ${n === 1 ? "field" : "fields"} from ${formatDayMonth(prev.date)}` : "Nothing new to copy"), 0);
  };
  const doExport = async () => {
    setBusy(true);
    try { await flush(); const r = await exportXlsx([e], `${fileSafe(e.companyName)} - Evaluation ${e.date}.xlsx`); if (r === "saved") ui.toast("Excel downloaded — same format as your Master sheet"); }
    catch (err) { ui.toast((err as Error).message || "Export failed"); } finally { setBusy(false); }
  };
  const logCall = async () => {
    if (!e.companyId) return;
    const mt: MeetingType = e.callType === "followup" ? "followup" : e.callType === "dd" ? "diligence" : "intro";
    const now = new Date().toISOString();
    const summary = [EVAL_VERDICTS.find((v) => v.value === e.verdict)?.label, e.nextSteps?.trim() && `Next: ${e.nextSteps.trim()}`].filter(Boolean).join(" · ");
    await appendToLog(e.date, (l) => ({ ...l, calls: [...l.calls, { id: uid("e"), companyId: e.companyId!, meetingType: mt, notes: summary || "Evaluation call", createdAt: now, updatedAt: now }] }), []);
    update({ loggedCall: true });
    ui.toast(`Call logged in ${e.date === todayISO() ? "today’s" : formatDayMonth(e.date)} log`);
  };
  const exportIc = async (fmt: "pdf" | "docx") => {
    setBusy(true);
    try {
      await flush();
      const m = await import("../logic/icNote");
      const model = m.buildIcModel(data, e);
      const name = `${fileSafe(e.companyName)} - IC note ${e.date}`;
      const r = fmt === "pdf" ? await saveFile(`${name}.pdf`, m.icNotePdf(model), "application/pdf") : await saveFile(`${name}.docx`, (await m.icNoteDocx(model)).slice().buffer as ArrayBuffer, DOCX_MIME);
      if (r === "saved") ui.toast(`IC one-pager downloaded (${fmt === "pdf" ? "PDF" : "Word"})`);
    } catch (err) { ui.toast((err as Error).message || "Export failed"); } finally { setBusy(false); }
  };
  const hasDeck = !!e.companyId && decksForCompany(data, e.companyId).length > 0;
  // CHANGED: fill from a deck or a filled Excel (answers, extra notes, call summary).
  const fillFromDeck = (p: FillPatch) => {
    const n = Object.keys(p.values).length + [p.verdict, p.nextSteps, p.scratch, p.attendees].filter(Boolean).length;
    update((x) => ({
      values: { ...x.values, ...p.values }, notes: { ...x.notes, ...p.notes },
      ...(p.verdict ? { verdict: p.verdict } : {}), ...(p.nextSteps ? { nextSteps: p.nextSteps } : {}),
      ...(p.scratch ? { scratch: p.scratch } : {}), ...(p.attendees ? { attendees: p.attendees } : {}),
    }));
    setTimeout(() => ui.toast(`Filled ${n} ${n === 1 ? "field" : "fields"}`), 0);
  };
  const remove = async () => {
    await flush();
    const copy = { ...e };
    await deleteEval(e.id);
    ui.navigate({ page: "evals" });
    ui.toast("Evaluation deleted", { action: { label: "Undo", run: () => { void upsertEval(copy).then(() => ui.navigate({ page: "eval", evalId: copy.id })); } } });
  };

  return (
    <div className="ev-page">
      {/* Sticky call bar */}
      <div className="ev-bar">
        <button className="icon-btn" aria-label="All evaluations" onClick={() => { void flush(); ui.navigate({ page: "evals" }); }}><Icon name="left" /></button>
        <CompanyAvatar name={e.companyName} />
        <div className="ev-bar-title">
          <div className="ev-bar-name">{e.companyName}</div>
          <div className="ev-bar-sub">
            <select className="ev-inline-select" value={e.callType ?? "intro"} onChange={(x) => update({ callType: x.target.value as EvalCallType })} aria-label="Call type">
              {EVAL_CALL_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <span>·</span>
            <input type="date" className="ev-inline-date" value={e.date} onChange={(x) => x.target.value && update({ date: x.target.value })} aria-label="Call date" />
          </div>
        </div>
        <div className="ev-bar-progress" title={`${evalFilled(e)} of ${EVAL_FIELDS.length} answered`}>
          <span className="num">{evalFilled(e)}<small>/{EVAL_FIELDS.length}</small></span>
          <span className="ev-meter"><i style={{ width: `${progress * 100}%` }} /></span>
        </div>
        <button className={`ev-timer ${running ? "on" : ""}`} onClick={toggleTimer} aria-pressed={running} title={running ? "Pause call timer" : "Start call timer"}>
          <span className="dot" /><span className="num">{clock(e.duration ?? 0)}</span><span className="lbl">{running ? "Pause" : (e.duration ? "Resume" : "Start call")}</span>
        </button>
        <span className={`ev-save ${status} ${online ? "" : "offline"}`} title={online ? "" : "You’re offline. Answers are kept on this device and sync when you’re back online."}>{!online ? (status === "idle" ? "Offline" : "Saved on device") : status === "saving" ? "Saving…" : status === "saved" ? "Saved" : ""}</span>
        <div className="seg ev-view" role="group" aria-label="View">
          <button className={view === "type" ? "on" : ""} aria-pressed={view === "type"} onClick={() => setView("type")}>Type notes</button>
          <button className={view === "summary" ? "on" : ""} aria-pressed={view === "summary"} onClick={() => setView("summary")}>Summary</button>
        </div>
        <button className={`btn sm ev-wrap-btn ${e.wrappedUp ? "soft" : ""}`} onClick={() => setWrapOpen(true)} title="Log the call, create follow-ups and set the deal stage in one go"><Icon name={e.wrappedUp ? "check" : "flag"} size={13} />{e.wrappedUp ? "Wrapped up" : "Wrap up"}</button>
        <button className="btn primary sm" disabled={busy} onClick={doExport}><Icon name="download" size={13} />{busy ? "Exporting…" : "Excel"}</button>
        <MoreMenu label="More evaluation actions" items={[
          { label: "Fill from deck, Excel or notes", icon: "sheet", hint: hasDeck ? "deck saved · Excel · pasted notes" : "deck, Excel or pasted notes", onClick: () => setDeckOpen(true) },
          { label: "IC one-pager (PDF)", icon: "download", onClick: () => void exportIc("pdf") },
          { label: "IC one-pager (Word)", icon: "download", onClick: () => void exportIc("docx") },
          ...(prev ? [{ label: `Copy answers from ${formatDayMonth(prev.date)}`, icon: "copy", hint: "empty fields only", onClick: copyFromPrev }] : []),
          ...(e.companyId && !e.loggedCall ? [{ label: "Log as a call in Daily Log", icon: "calls", onClick: () => void logCall() }] : []),
          ...(company ? [{ label: `Open ${company.name}`, icon: "building", onClick: () => { void flush(); ui.navigate({ page: "company", companyId: company.id }); } }] : []),
          { section: "" },
          { label: "Delete evaluation", icon: "trash", danger: true, onClick: () => void remove() },
        ]} />
      </div>

      {view === "summary" ? <EvalSummaryView e={e} onEdit={(k) => { setView("type"); if (k) setTimeout(() => focusField(k), 80); }} /> : (
      <div className="ev-layout">
        {/* Section rail */}
        <nav className="ev-rail" aria-label="Sections">
          {EVAL_SECTIONS.map((s, i) => {
            const n = s.fields.filter((f) => e.values?.[f.k]?.trim()).length;
            return (
              <button key={s.id} className={`ev-rail-item ${active === s.id ? "on" : ""} ${n === s.fields.length ? "done" : ""}`}
                onClick={() => document.getElementById(`sec-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                <span className="ev-rail-n">{n === s.fields.length ? <Icon name="check" size={11} /> : i + 1}</span>
                <span className="ev-rail-t">{s.title}</span>
                <span className="ev-rail-c num">{n}/{s.fields.length}</span>
              </button>
            );
          })}
          <button className="ev-rail-item" onClick={() => document.getElementById("sec-summary")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
            <span className="ev-rail-n"><Icon name="flag" size={11} /></span><span className="ev-rail-t">Call summary</span>
          </button>
          <label className="ev-toggle"><input type="checkbox" checked={onlyEmpty} onChange={(x) => setOnlyEmpty(x.target.checked)} /><span>Still to ask only</span></label>
          {nextEmpty && <button className="ev-next" onClick={() => focusField(nextEmpty.k)}><span>Next to ask</span><b>{nextEmpty.label}</b></button>}
          <button className="ev-deckfill" onClick={() => setDeckOpen(true)}><Icon name="sheet" size={13} />Fill from deck, Excel or notes</button>
          <p className="ev-tip"><span className="kbd">⌘/Ctrl ↵</span> jumps to the next unanswered field</p>
        </nav>

        {/* Sheet */}
        <div className="ev-main" ref={mainRef}>
          {EVAL_SECTIONS.map((s, i) => {
            const fields = onlyEmpty ? s.fields.filter((f) => !(e.values?.[f.k] ?? "").trim()) : s.fields;
            const n = s.fields.filter((f) => e.values?.[f.k]?.trim()).length;
            return (
              <section key={s.id} id={`sec-${s.id}`} data-sec={s.id} className="ev-sec">
                <header className="ev-sec-head">
                  <span className="ev-sec-icon"><Icon name={s.icon} size={15} /></span>
                  <div><h2>{s.title}</h2><span className="ev-sec-blurb">{i + 1} of {EVAL_SECTIONS.length} · {s.blurb}</span></div>
                  <span className={`ev-sec-count ${n === s.fields.length ? "done" : ""}`}>{n}/{s.fields.length}</span>
                </header>
                {fields.length === 0 ? <div className="ev-sec-done"><Icon name="check" size={14} />All answered</div> : (
                  <div className="ev-fields">
                    <div className="ev-cols-head" aria-hidden><span /><span>Answer</span><span>Extra notes</span></div>
                    {fields.map((f) => <EvalRow key={f.k} f={f} value={e.values?.[f.k] ?? ""} note={e.notes?.[f.k] ?? ""} prev={prev?.values?.[f.k]}
                      onValue={(v) => setValue(f.k, v)} onNote={(v) => setNote(f.k, v)} onNext={() => focusNextEmpty(f.k)} />)}
                  </div>
                )}
              </section>
            );
          })}

          <section id="sec-summary" data-sec="summary" className="ev-sec ev-summary">
            <header className="ev-sec-head">
              <span className="ev-sec-icon"><Icon name="flag" size={15} /></span>
              <div><h2>Call summary</h2><span className="ev-sec-blurb">Your take, while it’s fresh · exported under “Call Summary”</span></div>
            </header>
            <div className="ev-summary-body">
              <div className="field-label">Verdict</div>
              <div className="ev-verdicts">
                {EVAL_VERDICTS.map((v) => <button key={v.value} type="button" className={`ev-verdict-btn v-${v.value} ${e.verdict === v.value ? "on" : ""}`} aria-pressed={e.verdict === v.value} onClick={() => update({ verdict: e.verdict === v.value ? "" : v.value })}>{v.label}</button>)}
              </div>
              <div className="grid-2" style={{ marginTop: 14 }}>
                <Field label="Next steps" htmlFor="ev-next"><AutoText id="ev-next" value={e.nextSteps ?? ""} onChange={(v) => update({ nextSteps: v })} placeholder="e.g. Ask for MIS + cap table, schedule DD call next week" /></Field>
                <Field label="Founders on the call" htmlFor="ev-att"><input id="ev-att" className="input" value={e.attendees ?? ""} onChange={(x) => update({ attendees: x.target.value })} /></Field>
              </div>
              <div className="ev-wrap-row">
                {e.wrappedUp ? <span className="wu-done"><Icon name="check" size={13} />Wrapped up{e.loggedCall ? " · in the Daily Log" : ""}</span> : <span className="faint">Done with the call? Log it, turn next steps into follow-ups and move the deal stage — one step.</span>}
                <button className={`btn ${e.wrappedUp ? "" : "primary"}`} onClick={() => setWrapOpen(true)}><Icon name="flag" size={14} />{e.wrappedUp ? "Wrap up again" : "Wrap up call"}</button>
              </div>
            </div>
          </section>
        </div>

        {/* Scratchpad */}
        <aside className="ev-side">
          <div className="ev-scratch">
            <div className="ev-scratch-head"><Icon name="edit" size={14} />Call notes<span className="faint">anything that doesn’t fit a field</span></div>
            <AutoText id="ev-scratch" className="ev-scratch-text" value={e.scratch ?? ""} onChange={(v) => update({ scratch: v })} placeholder={"Type freely during the call…\n\n• quotes, red flags, follow-ups\n• numbers to verify later"} minRows={10} />
          </div>
          <div className="ev-meta">
            <div><span className="faint">Date</span><b>{formatLong(e.date)}</b></div>
            {company?.sector && <div><span className="faint">Sector</span><b>{company.sector}</b></div>}
            {prev && <div><span className="faint">Last evaluated</span><button className="linklike" onClick={() => { void flush(); ui.navigate({ page: "eval", evalId: prev.id }); }}>{formatDayMonth(prev.date)}</button></div>}
          </div>
        </aside>
      </div>
      )}
      {wrapOpen && <WrapUpModal e={e} onClose={() => setWrapOpen(false)} onDone={(p) => { setRunning(false); update(p); }} />}
      {deckOpen && <DeckFillModal e={e} onClose={() => setDeckOpen(false)} onApply={fillFromDeck} />}
    </div>
  );
}

function EvalRow({ f, value, note, prev, onValue, onNote, onNext }: { f: EvalField; value: string; note: string; prev?: string; onValue: (v: string) => void; onNote: (v: string) => void; onNext: () => void }) {
  const [showNote, setShowNote] = useState(!!note);
  const filled = !!value.trim();
  const keys = (x: React.KeyboardEvent) => { if ((x.metaKey || x.ctrlKey) && x.key === "Enter") { x.preventDefault(); onNext(); } };
  return (
    <div className={`ev-row ${filled ? "filled" : ""} k-${f.kind}`}>
      <label className="ev-label" htmlFor={`ev-${f.k}`}>
        <span className="ev-dot" aria-hidden />{f.label}
      </label>
      <div className="ev-answer">
        <AutoText id={`ev-${f.k}`} value={value} onChange={onValue} onKeyDown={keys} placeholder={f.placeholder ?? (f.kind === "money" ? "e.g. ₹2.4 Cr" : "")} minRows={f.kind === "long" ? 2 : 1} />
        {!filled && (f.suggest?.length || prev) && (
          <div className="ev-suggest">
            {f.suggest?.map((s) => <button key={s} type="button" className="chip" onClick={() => onValue(s)}>{s}</button>)}
            {prev && <button type="button" className="chip ev-prev" title={prev} onClick={() => onValue(prev)}><Icon name="repeat" size={11} />Last call: {prev.length > 32 ? prev.slice(0, 32) + "…" : prev}</button>}
          </div>
        )}
      </div>
      <div className="ev-note">
        {showNote || note ? (
          <AutoText id={`evn-${f.k}`} className="ev-note-text" value={note} onChange={onNote} onKeyDown={keys} placeholder="Extra notes" minRows={1} autoFocus={showNote && !note} onBlur={() => { if (!note.trim()) setShowNote(false); }} />
        ) : <button type="button" className="ev-add-note" onClick={() => setShowNote(true)} aria-label={`Add extra notes for ${f.label}`}><Icon name="plus" size={12} />Note</button>}
      </div>
    </div>
  );
}

/** Textarea that grows with its content. */
function AutoText({ value, onChange, minRows = 1, className, ...rest }: { value: string; onChange: (v: string) => void; minRows?: number; className?: string } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; el.style.height = "auto"; el.style.height = `${el.scrollHeight + 2}px`; }, [value]);
  return <textarea ref={ref} rows={minRows} className={`ev-input ${className ?? ""}`} value={value} onChange={(x) => onChange(x.target.value)} {...rest} />;
}
