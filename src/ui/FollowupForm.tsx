import { useState, type KeyboardEvent } from "react";
import type { Company, FollowupStatus, ISODate, Priority } from "../domain/types";
import { FOLLOWUP_STATUSES, PRIORITIES } from "../domain/options";
import { ChipGroup, Field } from "./primitives";
import { CompanyInput } from "./CompanyInput";
import { isValidISO } from "../lib/dates";

export interface FollowupFormValue { company: string; task: string; dueDate: ISODate; priority: Priority; status: FollowupStatus }

export function FollowupForm({ initial, companies, recent, onSubmit, onCancel, submitLabel = "Add follow-up", showStatus, compact }: {
  initial: FollowupFormValue; companies: Company[]; recent: Company[];
  onSubmit: (v: FollowupFormValue) => void; onCancel: () => void; submitLabel?: string; showStatus?: boolean; compact?: boolean;
}) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<{ task?: string; dueDate?: string }>({});
  const submit = () => {
    const e: typeof err = {};
    if (!v.task.trim()) e.task = "Describe the follow-up.";
    if (!isValidISO(v.dueDate)) e.dueDate = "Pick a due date.";
    setErr(e);
    if (!Object.keys(e).length) onSubmit(v);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.stopPropagation(); onCancel(); }
    if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && !e.defaultPrevented) { e.preventDefault(); submit(); }
  };
  return (
    <div className={compact ? "editor" : "stack"} onKeyDown={onKey}>
      <div className="grid-2">
        <Field label="Company" optional htmlFor="fu-company">
          <CompanyInput id="fu-company" value={v.company} onChange={(name) => setV({ ...v, company: name })} companies={companies} recent={recent} />
        </Field>
        <Field label="Due date" error={err.dueDate} htmlFor="fu-due">
          <input id="fu-due" type="date" className="input" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} />
        </Field>
        <Field label="Follow-up task" error={err.task} htmlFor="fu-task" className="span-all">
          <input id="fu-task" className={`input ${err.task ? "invalid" : ""}`} value={v.task} autoFocus={!!v.company}
            onChange={(e) => setV({ ...v, task: e.target.value })} placeholder="e.g. Request latest financials" />
        </Field>
        <div className="field span-all"><span className="field-label">Priority</span>
          <ChipGroup label="Priority" options={PRIORITIES} value={v.priority} onChange={(p) => p && setV({ ...v, priority: p })} toned />
        </div>
        {showStatus && (
          <div className="field span-all"><span className="field-label">Status</span>
            <ChipGroup label="Status" options={FOLLOWUP_STATUSES} value={v.status} onChange={(s) => s && setV({ ...v, status: s })} toned />
          </div>
        )}
      </div>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn primary" onClick={submit}>{submitLabel}</button>
      </div>
    </div>
  );
}
