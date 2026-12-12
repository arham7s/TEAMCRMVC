import { useEffect, useMemo, useRef, useState } from "react";
import type { Company, DealStage, Followup, InvestmentCall, MeetingType, Priority, StoredFile } from "../domain/types";
import { EVAL_CALL_TYPES, EVAL_FIELDS, EVAL_SECTIONS, EVAL_VERDICTS, evalFilled, evalProgress, type EvalVerdict, type Evaluation } from "../domain/evaluation";
import { STAGES, STAGE_LABEL, stageOf } from "../domain/pipeline";
import { PRIORITIES } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { companyStats } from "../logic/selectors";
import { evalSummary } from "../logic/dayDraft";
import { findDue } from "../logic/emailParse";
import { DECK_ACCEPT, decksForCompany, mimeFor } from "../logic/decks";
import { formatBytes } from "../logic/files";
import type { DeckSuggestion } from "../logic/deckExtract";
import { addDays, formatDayMonth, formatLong, nextWorkingDay } from "../lib/dates";
import { uid } from "../lib/text";
import { Check, CompanyAvatar, Field, Modal, Skeleton } from "../ui/primitives";
import { useEscape } from "../ui/primitives";
import { Icon } from "../ui/Icon";

/* ============================================================ wrap-up */

const OUTCOME = { strong: "interesting", maybe: "evaluating", pass: "pass" } as const;
const MT: Record<string, MeetingType> = { intro: "intro", followup: "followup", dd: "diligence", other: "discussion" };
const ORDER = STAGES.map((s) => s.value);
type FuRow = { id: string; on: boolean; task: string; due: string; priority: Priority };

function suggestStage(cur: DealStage, verdict?: EvalVerdict | ""): DealStage {
  if (cur === "invested") return cur;
  if (verdict === "pass") return "passed";
  const want: DealStage = verdict === "strong" ? "evaluation" : "call";
  return cur === "passed" ? want : ORDER.indexOf(cur) >= ORDER.indexOf(want) ? cur : want;
}

/** Split "Ask for MIS; DD call next week" into separate follow-ups with due dates. */
export function stepsToFollowups(steps: string, date: string, workingDays: number[]): FuRow[] {
  const parts = steps.split(/\n|;|•|\s\+\s|(?:,\s*and\s+)/).map((s) => s.replace(/^[-–—*\d.)\s]+/, "").trim()).filter((s) => s.length > 2);
  const base = nextWorkingDay(nextWorkingDay(date, workingDays), workingDays);
  return parts.map((t) => {
    const d = findDue(t, date);
    return { id: uid("r"), on: true, task: t.charAt(0).toUpperCase() + t.slice(1), due: d?.due ?? base, priority: d && d.due <= addDays(date, 1) ? "high" : "medium" };
  });
}

export function WrapUpModal({ e, onClose, onDone }: { e: Evaluation; onClose: () => void; onDone: (patch: Partial<Evaluation>) => void }) {
  const { data, appendToLog, upsertFollowup, updateCompany } = useData();
  const ui = useUI();
  const co = e.companyId ? data.companies[e.companyId] : undefined;
  const cur = co ? stageOf(co, companyStats(data)[co.id]).stage : "call";
  const [verdict, setVerdict] = useState<EvalVerdict | "">(e.verdict ?? "");
  const [logIt, setLogIt] = useState(!e.loggedCall && !!e.companyId);
  const [rows, setRows] = useState<FuRow[]>(() => stepsToFollowups(e.nextSteps ?? "", e.date, data.settings.workingDays));
  const [stage, setStage] = useState<DealStage>(() => suggestStage(cur, e.verdict));
  const [stageTouched, setStageTouched] = useState(false);
  const [reason, setReason] = useState(co?.passReason ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!stageTouched) setStage(suggestStage(cur, verdict)); }, [verdict]); // eslint-disable-line react-hooks/exhaustive-deps
  const setRow = (id: string, p: Partial<FuRow>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const chosen = rows.filter((r) => r.on && r.task.trim());
  const needsReason = stage === "passed" && stage !== cur && !reason.trim();

  const finish = async () => {
    setBusy(true);
    const now = new Date().toISOString();
    const done: string[] = [];
    try {
      if (logIt && e.companyId) {
        const call: InvestmentCall = { id: uid("e"), companyId: e.companyId, meetingType: MT[e.callType ?? "intro"] ?? "intro", outcome: verdict ? OUTCOME[verdict] : undefined, notes: evalSummary({ ...e, verdict }) || "Evaluation call", calendarEventId: e.calendarEventId, createdAt: now, updatedAt: now };
        await appendToLog(e.date, (l) => (e.calendarEventId && l.calls.some((c) => c.calendarEventId === e.calendarEventId) ? l : { ...l, calls: [...l.calls, call] }), []);
        done.push("call logged");
      }
      for (const r of chosen) {
        const f: Followup = { id: uid("f"), companyId: e.companyId, task: r.task.trim(), dueDate: r.due, priority: r.priority, status: "pending", sourceDate: e.date, createdAt: now, updatedAt: now };
        await upsertFollowup(f);
      }
      if (chosen.length) done.push(`${chosen.length} follow-up${chosen.length === 1 ? "" : "s"}`);
      if (co && (stage !== cur || (stage === "passed" && reason.trim() !== (co.passReason ?? "")))) {
        const next: Company = { ...co, stage, stageUpdatedAt: now, updatedAt: now, ...(stage === "passed" ? { passReason: reason.trim() || "Passed after call" } : {}) };
        await updateCompany(next);
        done.push(`stage → ${STAGE_LABEL[stage]}`);
      }
      onDone({ verdict, loggedCall: e.loggedCall || logIt, wrappedUp: true });
      onClose();
      ui.toast(done.length ? `Wrapped up: ${done.join(" · ")}` : "Wrapped up", { ms: 4500 });
    } catch (err) { ui.toast((err as Error).message || "Couldn’t finish the wrap-up"); }
    finally { setBusy(false); }
  };

  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="flag" size={16} />Wrap up the call — {e.companyName}</span>} onClose={onClose} footer={<>
      <span className="faint" style={{ marginRight: "auto", fontSize: 12.5 }}>{[logIt && "Log call", chosen.length && `${chosen.length} follow-up${chosen.length === 1 ? "" : "s"}`, stage !== cur && `Stage → ${STAGE_LABEL[stage]}`].filter(Boolean).join(" · ") || "Nothing selected"}</span>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || needsReason} onClick={finish}><Icon name="check" size={14} />{busy ? "Saving…" : "Finish wrap-up"}</button>
    </>}>
      <div className="wu">
        <div className="wu-block">
          <div className="wu-h"><span className="wu-n">1</span>Verdict</div>
          <div className="ev-verdicts">
            {EVAL_VERDICTS.map((v) => <button key={v.value} type="button" className={`ev-verdict-btn v-${v.value} ${verdict === v.value ? "on" : ""}`} aria-pressed={verdict === v.value} onClick={() => setVerdict(verdict === v.value ? "" : v.value)}>{v.label}</button>)}
          </div>
        </div>

        <div className="wu-block">
          <div className="wu-h"><span className="wu-n">2</span>Daily Log</div>
          {e.loggedCall ? <div className="wu-done"><Icon name="check" size={13} />Already in the log for {formatDayMonth(e.date)}</div> : !e.companyId ? <div className="faint">No company linked</div> : (
            <label className="wu-check"><Check on={logIt} onClick={() => setLogIt((v) => !v)} label="Add this call to the Daily Log" /><span>Add this call to the log for <b>{formatLong(e.date)}</b>{verdict ? ` · outcome “${OUTCOME[verdict]}”` : ""}</span></label>
          )}
        </div>

        <div className="wu-block">
          <div className="wu-h"><span className="wu-n">3</span>Follow-ups <span className="faint" style={{ fontWeight: 500 }}>{e.nextSteps?.trim() ? "· from your next steps" : ""}</span></div>
          <div className="wu-rows">
            {rows.map((r) => (
              <div key={r.id} className={`wu-row ${r.on ? "" : "off"}`}>
                <Check on={r.on} onClick={() => setRow(r.id, { on: !r.on })} label={`Include ${r.task || "follow-up"}`} />
                <input className="input sm" value={r.task} onChange={(x) => setRow(r.id, { task: x.target.value })} placeholder="Follow-up task" aria-label="Follow-up task" />
                <input className="input sm" type="date" value={r.due} onChange={(x) => x.target.value && setRow(r.id, { due: x.target.value })} aria-label="Due date" />
                <select className="input sm" value={r.priority} onChange={(x) => setRow(r.id, { priority: x.target.value as Priority })} aria-label="Priority">{PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
              </div>
            ))}
            <button className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => setRows((r) => [...r, { id: uid("r"), on: true, task: "", due: nextWorkingDay(e.date, data.settings.workingDays), priority: "medium" }])}><Icon name="plus" size={13} />Add follow-up</button>
          </div>
        </div>

        {co && (
          <div className="wu-block">
            <div className="wu-h"><span className="wu-n">4</span>Deal stage <span className="faint" style={{ fontWeight: 500 }}>· now {STAGE_LABEL[cur]}</span></div>
            <div className="chips">{STAGES.map((s) => <button key={s.value} type="button" className={`chip ${stage === s.value ? "on" : ""}`} onClick={() => { setStageTouched(true); setStage(s.value); }}>{s.label}</button>)}</div>
            {stage === "passed" && stage !== cur && (
              <Field label="Why pass?" htmlFor="wu-reason"><input id="wu-reason" className="input" value={reason} onChange={(x) => setReason(x.target.value)} placeholder="e.g. Too early, valuation, market size" autoFocus /></Field>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ============================================================ compare */

export function CompareView({ evals, onClose, onExport }: { evals: Evaluation[]; onClose: () => void; onExport: () => void }) {
  const ui = useUI();
  const [hideEmpty, setHideEmpty] = useState(true);
  useEscape(onClose);
  const v = (e: Evaluation, k: string) => (e.values?.[k] ?? "").trim();
  return (
    <div className="cmp-overlay" role="dialog" aria-modal="true" aria-label="Compare evaluations">
      <div className="cmp-head">
        <div>
          <h2>Compare evaluations</h2>
          <div className="faint" style={{ fontSize: 12.5 }}>{evals.length} companies side by side, in Master Format order</div>
        </div>
        <label className="ev-toggle" style={{ margin: 0 }}><input type="checkbox" checked={hideEmpty} onChange={(x) => setHideEmpty(x.target.checked)} /><span>Hide rows nobody answered</span></label>
        <button className="btn sm" onClick={onExport}><Icon name="download" size={13} />Excel</button>
        <button className="icon-btn" onClick={onClose} aria-label="Close comparison"><Icon name="x" /></button>
      </div>
      <div className="cmp-scroll">
        <table className="cmp" style={{ ["--n" as string]: evals.length }}>
          <thead>
            <tr>
              <th className="cmp-field" />
              {evals.map((e) => {
                const verdict = EVAL_VERDICTS.find((x) => x.value === e.verdict);
                return (
                  <th key={e.id}>
                    <button className="cmp-co linklike" onClick={() => { onClose(); ui.navigate({ page: "eval", evalId: e.id }); }}>
                      <CompanyAvatar name={e.companyName} size="sm" /><span>{e.companyName}</span>
                    </button>
                    <div className="cmp-meta">{formatDayMonth(e.date)} · {EVAL_CALL_TYPES.find((c) => c.value === e.callType)?.label ?? "Call"}</div>
                    <div className="cmp-meta">
                      {verdict ? <span className={`ev-verdict v-${verdict.value}`}>{verdict.label.split(" — ")[0]}</span> : <span className="faint">No verdict</span>}
                      <span className="cmp-prog"><i style={{ width: `${evalProgress(e) * 100}%` }} /></span><span className="num faint">{evalFilled(e)}/{EVAL_FIELDS.length}</span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {EVAL_SECTIONS.map((s) => {
              const fields = s.fields.filter((f) => !hideEmpty || evals.some((e) => v(e, f.k)));
              if (!fields.length) return null;
              return [
                <tr key={s.id} className="cmp-sec"><td colSpan={evals.length + 1}><Icon name={s.icon} size={13} />{s.title}</td></tr>,
                ...fields.map((f) => (
                  <tr key={f.k}>
                    <th className="cmp-field" scope="row">{f.label}</th>
                    {evals.map((e) => <td key={e.id} className={v(e, f.k) ? "" : "cmp-empty"}>{v(e, f.k) || "—"}{e.notes?.[f.k]?.trim() && <div className="cmp-note">{e.notes[f.k]}</div>}</td>)}
                  </tr>
                )),
              ];
            })}
            <tr className="cmp-sec"><td colSpan={evals.length + 1}><Icon name="flag" size={13} />Call summary</td></tr>
            <tr><th className="cmp-field" scope="row">Next steps</th>{evals.map((e) => <td key={e.id} className={e.nextSteps?.trim() ? "" : "cmp-empty"}>{e.nextSteps?.trim() || "—"}</td>)}</tr>
            <tr><th className="cmp-field" scope="row">Call notes</th>{evals.map((e) => <td key={e.id} className={e.scratch?.trim() ? "" : "cmp-empty"}>{e.scratch?.trim() || "—"}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ========================================================== deck fill */

const FIELD = Object.fromEntries(EVAL_FIELDS.map((f) => [f.k, f]));

/** CHANGED: what "Fill" writes — answers, extra notes and (from Excel) the call summary. */
export interface FillPatch { values: Record<string, string>; notes: Record<string, string>; verdict?: EvalVerdict; nextSteps?: string; scratch?: string; attendees?: string }
type FillRow = DeckSuggestion & { note?: string };
const SUMMARY: Record<string, string> = { _verdict: "Verdict", _nextSteps: "Next steps", _scratch: "Call notes", _attendees: "Founders on the call" };
const labelOf = (k: string) => FIELD[k]?.label ?? SUMMARY[k] ?? k;
const isXlsx = (name: string) => /\.xlsx$/i.test(name);

export function DeckFillModal({ e, onApply, onClose }: { e: Evaluation; onApply: (p: FillPatch) => void; onClose: () => void }) {
  const { data, readFile, putFile, mode, updateCompany } = useData();
  const ui = useUI();
  const decks = useMemo(() => (e.companyId ? decksForCompany(data, e.companyId) : []), [data, e.companyId]);
  const [fileId, setFileId] = useState<string | undefined>(decks[0]?.id);
  const [state, setState] = useState<"idle" | "reading" | "ready" | "error">("idle");
  const [err, setErr] = useState("");
  const [found, setFound] = useState<FillRow[]>([]);
  const [pick, setPick] = useState<Record<string, { on: boolean; value: string; note?: string }>>({});
  const [xlsxName, setXlsxName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // CHANGED: paste raw call notes instead of a file.
  const [notesText, setNotesText] = useState<string | null>(null);
  const readNotes = async () => {
    if (!notesText?.trim()) return;
    const { parseCallNotes } = await import("../logic/notesParse");
    const r = parseCallNotes(notesText);
    const rows: FillRow[] = r.rows.filter((x) => FIELD[x.k]).map((x) => ({ ...x }));
    if (r.verdict) rows.push({ k: "_verdict", value: EVAL_VERDICTS.find((v) => v.value === r.verdict)?.label ?? r.verdict, from: "your notes" });
    if (r.nextSteps) rows.push({ k: "_nextSteps", value: r.nextSteps, from: "your notes" });
    if (r.attendees) rows.push({ k: "_attendees", value: r.attendees, from: "your notes" });
    rows.push({ k: "_scratch", value: [e.scratch?.trim(), notesText.trim()].filter(Boolean).join("\n\n"), from: "your notes" });
    setXlsxName("Pasted notes");
    setFound(rows);
    const cur = (k: string) => (k === "_verdict" ? e.verdict ?? "" : k === "_nextSteps" ? e.nextSteps ?? "" : k === "_attendees" ? e.attendees ?? "" : k === "_scratch" ? "" : e.values?.[k] ?? "").trim();
    setPick(Object.fromEntries(rows.map((x) => [x.k, { on: !cur(x.k), value: x.value }])));
    setState("ready");
  };

  useEffect(() => { if (!fileId && decks[0]) setFileId(decks[0].id); }, [decks, fileId]);
  useEffect(() => {
    const f = fileId ? data.files?.[fileId] : undefined;
    if (!f) return;
    let cancelled = false;
    setState("reading"); setErr("");
    (async () => {
      try {
        const [{ readDeckPages, suggestFromDeck }, bytes] = await Promise.all([import("../logic/deckExtract"), readFile(f)]);
        const pages = await readDeckPages(f, bytes);
        const s = suggestFromDeck(pages).filter((x) => FIELD[x.k]);
        if (cancelled) return;
        setXlsxName(null);
        setFound(s);
        setPick(Object.fromEntries(s.map((x) => [x.k, { on: !(e.values?.[x.k] ?? "").trim(), value: x.value }])));
        setState("ready");
      } catch (x) { if (!cancelled) { setErr((x as Error).message || "Couldn’t read this deck"); setState("error"); } }
    })();
    return () => { cancelled = true; };
  }, [fileId]); // eslint-disable-line react-hooks/exhaustive-deps

  // CHANGED: a filled Master Format Excel → every answer, extra note and the call summary.
  const readExcel = async (file: File) => {
    setState("reading"); setErr(""); setXlsxName(file.name);
    try {
      const { xlsxToEvaluations } = await import("../logic/evalExcel");
      const sheets = await xlsxToEvaluations(await file.arrayBuffer(), e.companyName);
      if (!sheets.length) throw new Error("No evaluation found in this sheet — is it in the Master Format?");
      const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
      const ev = sheets.find((x) => norm(x.companyName) === norm(e.companyName)) ?? sheets[0];
      const rows: FillRow[] = EVAL_FIELDS.filter((f) => ev.values[f.k]?.trim() || ev.notes[f.k]?.trim())
        .map((f) => ({ k: f.k, value: ev.values[f.k]?.trim() ?? "", note: ev.notes[f.k]?.trim() || undefined, from: "Excel" }));
      if (ev.verdict) rows.push({ k: "_verdict", value: EVAL_VERDICTS.find((v) => v.value === ev.verdict)?.label ?? ev.verdict, from: "Excel" });
      if (ev.nextSteps?.trim()) rows.push({ k: "_nextSteps", value: ev.nextSteps.trim(), from: "Excel" });
      if (ev.scratch?.trim()) rows.push({ k: "_scratch", value: ev.scratch.trim(), from: "Excel" });
      if (ev.attendees?.trim()) rows.push({ k: "_attendees", value: ev.attendees.trim(), from: "Excel" });
      setFound(rows);
      const cur = (k: string) => (k === "_verdict" ? e.verdict ?? "" : k === "_nextSteps" ? e.nextSteps ?? "" : k === "_scratch" ? e.scratch ?? "" : k === "_attendees" ? e.attendees ?? "" : e.values?.[k] ?? "").trim();
      setPick(Object.fromEntries(rows.map((x) => [x.k, { on: !cur(x.k), value: x.value, note: x.note }])));
      setState("ready");
      if (sheets.length > 1) ui.toast(`Read “${ev.companyName}” (${sheets.length} sheets in the file)`);
    } catch (x) { setErr((x as Error).message || "Couldn’t read this Excel file"); setState("error"); }
  };

  const upload = async (file: File) => {
    if (isXlsx(file.name)) { void readExcel(file); return; }
    if (!e.companyId) return;
    const max = mode === "firebase" ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
    if (file.size > max) { ui.toast(`“${file.name}” is ${formatBytes(file.size)}. Decks can be up to ${formatBytes(max)}.`); return; }
    setUploading(true);
    try {
      const now = new Date().toISOString();
      const meta: StoredFile = { id: uid("f"), kind: "file", tag: "deck", name: file.name, mime: mimeFor(file.name, file.type), companyId: e.companyId, createdAt: now, updatedAt: now };
      const saved = await putFile(meta, new Uint8Array(await file.arrayBuffer()));
      setFileId(saved.id);
      ui.toast(`Deck saved to ${e.companyName}`);
    } catch (x) { ui.toast(`Upload failed: ${(x as Error).message || "try again"}`); }
    finally { setUploading(false); }
  };

  const chosen = found.filter((s) => pick[s.k]?.on && pick[s.k].value.trim());
  const apply = () => {
    const p: FillPatch = { values: {}, notes: {} };
    for (const s of chosen) {
      const v = pick[s.k].value.trim();
      if (s.k === "_verdict") p.verdict = EVAL_VERDICTS.find((x) => x.label === v || x.value === v)?.value;
      else if (s.k === "_nextSteps") p.nextSteps = v;
      else if (s.k === "_scratch") p.scratch = v;
      else if (s.k === "_attendees") p.attendees = v;
      else { p.values[s.k] = v; if (pick[s.k].note) p.notes[s.k] = pick[s.k].note!; }
    }
    // CHANGED: the first next step becomes the company's next step if it has none.
    const co = e.companyId ? data.companies[e.companyId] : undefined;
    const first = p.nextSteps?.split("\n").map((x) => x.replace(/^[•\-*\s]+/, "").trim()).find(Boolean);
    if (co && first && !co.nextStep?.trim()) void import("../logic/emailParse").then(({ findDue }) => updateCompany({ ...co, nextStep: first, nextStepDue: findDue(first)?.due ?? "", updatedAt: new Date().toISOString() }));
    onApply(p); onClose();
  };
  const current = fileId ? data.files?.[fileId] : undefined;

  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="sheet" size={16} />Fill from a deck, Excel or notes</span>} onClose={onClose} footer={<>
      <span className="faint" style={{ marginRight: "auto", fontSize: 12.5 }}>Read on this device — nothing is uploaded anywhere else.</span>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!chosen.length} onClick={apply}><Icon name="check" size={14} />Fill {chosen.length || ""} {chosen.length === 1 ? "field" : "fields"}</button>
    </>}>
      <input ref={input} type="file" hidden accept={`${DECK_ACCEPT},.xlsx`} aria-label="Deck or Excel file" onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ""; if (f) void upload(f); }} />
      <div className="df-deck">
        {xlsxName ? <span className="df-xlsx"><Icon name="sheet" size={13} />{xlsxName}</span> : decks.length > 0 ? (
          <select className="input sm" value={fileId ?? ""} onChange={(x) => setFileId(x.target.value)} aria-label="Deck to read">
            {decks.map((d) => <option key={d.id} value={d.id}>{d.name} · {formatDayMonth(d.createdAt.slice(0, 10))}</option>)}
          </select>
        ) : <span className="faint">No pitch deck saved for {e.companyName} yet.</span>}
        <button className="btn sm" disabled={uploading} onClick={() => input.current?.click()}><Icon name="upload" size={13} />{uploading ? "Uploading…" : "Upload deck or Excel"}</button>
        <button className={`btn sm ${notesText !== null ? "soft" : ""}`} onClick={() => setNotesText(notesText === null ? "" : null)}><Icon name="paste" size={13} />Paste call notes</button>
      </div>
      {notesText !== null && (
        <div className="df-notes">
          <textarea className="textarea" rows={7} autoFocus value={notesText} onChange={(x) => setNotesText(x.target.value)} aria-label="Call notes"
            placeholder={"Paste raw notes — e.g.\nRevenue: 1.2 Cr FY25\nTeam: 14\nRaising 3 Cr at 30 Cr pre\nCompetition: X, Y\nNext steps:\n- Send MIS by Friday\n- Intro to tech advisor"} />
          <button className="btn sm primary" disabled={!notesText.trim()} onClick={() => void readNotes()}><Icon name="check" size={13} />Read notes</button>
        </div>
      )}
      {state === "reading" && <div className="stack" style={{ marginTop: 12 }}><div className="faint" style={{ fontSize: 13 }}>Reading {current?.name}…</div><Skeleton h={38} /><Skeleton h={38} /><Skeleton h={38} /></div>}
      {state === "idle" && !decks.length && notesText === null && <p className="faint" style={{ fontSize: 13, marginTop: 12 }}>Upload a pitch deck (PDF / PowerPoint) to pick out answers, or a filled Evaluation Master Excel to fill the whole sheet — answers, extra notes and call summary.</p>}
      {state === "error" && <div className="notice warn" style={{ marginTop: 12 }}><Icon name="info" /><div>{err}{xlsxName ? "" : ". Scanned (image-only) PDFs have no text to read."}</div></div>}
      {state === "ready" && found.length === 0 && <div className="notice" style={{ marginTop: 12 }}><Icon name="info" /><div>Couldn’t spot any of the sheet’s fields in this deck. It may be mostly images.</div></div>}
      {state === "ready" && found.length > 0 && (
        <div className="df-list">
          <div className="df-count">{found.length} {found.length === 1 ? "answer" : "answers"} found{xlsxName ? (xlsxName === "Pasted notes" ? " in your notes" : " in the Excel") : ""} · fields you’ve already filled are unticked
            <button className="linklike" style={{ marginLeft: 10 }} onClick={() => setPick((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { ...v, on: true }])))}>Tick all</button></div>
          {found.map((s) => {
            const p = pick[s.k]; const had = (s.k.startsWith("_") ? "" : e.values?.[s.k] ?? "").trim();
            return (
              <div key={s.k} className={`df-row ${p?.on ? "on" : ""}`}>
                <Check on={!!p?.on} onClick={() => setPick((x) => ({ ...x, [s.k]: { ...x[s.k], on: !x[s.k].on } }))} label={`Use for ${labelOf(s.k)}`} />
                <div className="df-main">
                  <div className="df-label">{labelOf(s.k)}<span className="df-from">{s.from}</span></div>
                  <textarea className="input df-val" rows={(p?.value ?? "").length > 90 ? 3 : 1} value={p?.value ?? ""} onChange={(x) => setPick((q) => ({ ...q, [s.k]: { ...q[s.k], on: true, value: x.target.value } }))} aria-label={`Suggested ${labelOf(s.k)}`} />
                  {p?.note && <div className="df-note"><b>Extra notes:</b> {p.note}</div>}
                  {had && <div className="df-had">Now: {had.length > 80 ? had.slice(0, 80) + "…" : had}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
