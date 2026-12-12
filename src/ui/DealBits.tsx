/**
 * CHANGED: shared bits for the Affinity-style deal features — inline-editable cells,
 * the next-step editor, custom-field inputs and the last-touch label.
 */
import { useEffect, useRef, useState } from "react";
import type { Company, CustomField, ISODate } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { diffDays, formatDayMonth, todayISO } from "../lib/dates";
import { findDue } from "../logic/emailParse";
import type { DealRow } from "../logic/deals";
import { Icon } from "./Icon";

/** "today" · "yesterday" · "5d ago" · "3w ago" */
export function ago(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 21) return `${days}d ago`;
  if (days < 90) return `${Math.round(days / 7)}w ago`;
  return `${Math.round(days / 30)}mo ago`;
}
export function dueLabel(due?: ISODate, today = todayISO()): string {
  if (!due) return "";
  const n = diffDays(due, today);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n < 0) return `${-n}d late`;
  return formatDayMonth(due);
}

/** Text that turns into an input on click; saves on Enter / blur, Esc cancels. */
export function EditCell({ value, onSave, type = "text", options, list, placeholder, label, className }: {
  value: string; onSave: (v: string) => void; type?: "text" | "date" | "number" | "select";
  options?: { value: string; label: string }[]; list?: string[]; placeholder?: string; label: string; className?: string;
}) {
  const [v, setV] = useState(value);
  const [focus, setFocus] = useState(false);
  const listId = useRef(`dl-${Math.random().toString(36).slice(2, 8)}`).current;
  useEffect(() => { if (!focus) setV(value); }, [value, focus]);
  const commit = (x = v) => { setFocus(false); if (x.trim() !== value.trim()) onSave(x.trim()); };
  if (type === "select") {
    return (
      <select className={`cell-in cell-select ${className ?? ""}`} value={value} aria-label={label} onClick={(e) => e.stopPropagation()} onChange={(e) => onSave(e.target.value)}>
        {!options?.some((o) => o.value === "") && <option value="">—</option>}
        {options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  return (
    <>
      <input className={`cell-in ${className ?? ""}`} type={type} value={v} placeholder={placeholder ?? "—"} aria-label={label} list={list ? listId : undefined}
        onClick={(e) => e.stopPropagation()} onFocus={() => setFocus(true)} onChange={(e) => setV(e.target.value)} onBlur={() => commit()}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setV(value); setFocus(false); (e.target as HTMLInputElement).blur(); } }} />
      {list && <datalist id={listId}>{list.map((x) => <option key={x} value={x} />)}</datalist>}
    </>
  );
}

/** Save one or more company fields (clearing uses "" so cloud merges drop the old value). */
export function useCompanyField() {
  const { updateCompany } = useData();
  return (c: Company, patch: Partial<Company>) => updateCompany({ ...c, ...patch, updatedAt: new Date().toISOString() });
}

/** Next step + due date. Typing "send deck by Friday" fills the date for you. */
export function NextStepEditor({ company, compact }: { company: Company; compact?: boolean }) {
  const set = useCompanyField();
  const ui = useUI();
  const [text, setText] = useState(company.nextStep ?? "");
  const [due, setDue] = useState(company.nextStepDue ?? "");
  useEffect(() => { setText(company.nextStep ?? ""); setDue(company.nextStepDue ?? ""); }, [company.nextStep, company.nextStepDue]);
  const save = (t = text, d = due) => {
    const guess = !d && t.trim() ? findDue(t)?.due : undefined;
    const nd = d || guess || "";
    if (t.trim() === (company.nextStep ?? "") && nd === (company.nextStepDue ?? "")) return;
    void set(company, { nextStep: t.trim(), nextStepDue: t.trim() ? nd : "" });
    if (guess) setDue(guess);
  };
  const done = () => { void set(company, { nextStep: "", nextStepDue: "" }); ui.toast("Next step done — add the next one", { action: { label: "Undo", run: () => void set(company, { nextStep: company.nextStep, nextStepDue: company.nextStepDue }) } }); };
  return (
    <div className={`next-step ${compact ? "compact" : ""}`}>
      <div className="ns-row">
        <Icon name="flag" size={14} />
        <input className="input sm" value={text} placeholder="What happens next? e.g. Get MIS by Friday" aria-label="Next step"
          onChange={(e) => setText(e.target.value)} onBlur={() => save()} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        <input className="input sm ns-date" type="date" value={due} aria-label="Next step due" onChange={(e) => { setDue(e.target.value); save(text, e.target.value); }} />
        {company.nextStep && <button className="icon-btn" onClick={done} title="Mark done" aria-label="Next step done"><Icon name="check" size={14} /></button>}
      </div>
    </div>
  );
}

/** Your own fields, edited in place. */
export function CustomFieldInputs({ company, fields }: { company: Company; fields: CustomField[] }) {
  const set = useCompanyField();
  if (!fields.length) return null;
  return (
    <div className="cf-grid">
      {fields.map((f) => (
        <label key={f.id} className="cf-item">
          <span>{f.label}</span>
          <EditCell label={f.label} value={company.custom?.[f.id] ?? ""} type={f.type === "select" ? "select" : f.type === "number" ? "number" : "text"}
            options={f.options?.map((o) => ({ value: o, label: o }))}
            onSave={(v) => void set(company, { custom: { ...(company.custom ?? {}), [f.id]: v } })} />
        </label>
      ))}
    </div>
  );
}

/** Small "Last: Call · 5d ago" / "Next: … · Fri" lines on cards. */
export function TouchLines({ r }: { r: DealRow }) {
  return (
    <div className="touch-lines">
      {r.last && <div className={`tl-last ${r.last.days >= 14 ? "quiet" : ""}`}><Icon name="clock" size={11} />{r.last.what} · {ago(r.last.days)}</div>}
      {r.next
        ? <div className={`tl-next ${r.next.overdue ? "late" : ""}`} title={r.next.fromFollowup ? "From an open follow-up" : "Next step"}><Icon name="flag" size={11} /><span>{r.next.text}</span>{r.next.due && <b>{dueLabel(r.next.due)}</b>}</div>
        : r.noNext && <div className="tl-none"><Icon name="info" size={11} />No next step</div>}
    </div>
  );
}
