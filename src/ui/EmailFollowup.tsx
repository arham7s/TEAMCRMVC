import { useEffect, useMemo, useState } from "react";
import type { Company, Followup, Priority } from "../domain/types";
import { PRIORITIES } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { parseEmail, type EmailFollowup } from "../logic/emailParse";
import { findCompanyByName, recentCompanies } from "../logic/selectors";
import { relativeDue, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { CompanyInput } from "./CompanyInput";
import { Field, Modal, Segmented } from "./primitives";
import { Icon } from "./Icon";

/**
 * CHANGED: paste a founder's email → a follow-up with the company, the ask and a due date
 * already filled in. Everything stays editable before saving.
 */
export function EmailFollowupModal({ initial = "", onClose }: { initial?: string; onClose: () => void }) {
  const { data, upsertFollowup, updateCompany } = useData();
  const ui = useUI();
  const [raw, setRaw] = useState(initial);
  const [p, setP] = useState<EmailFollowup | null>(null);
  const [company, setCompany] = useState("");
  const [task, setTask] = useState("");
  const [due, setDue] = useState(todayISO());
  const [priority, setPriority] = useState<Priority>("medium");
  const [touched, setTouched] = useState(false);
  const companies = useMemo(() => Object.values(data.companies), [data.companies]);
  const recent = useMemo(() => recentCompanies(data, 6), [data]);

  // Re-read the email as it's pasted/edited, until you start changing the fields yourself.
  useEffect(() => {
    if (!raw.trim()) { setP(null); return; }
    const t = window.setTimeout(() => {
      const r = parseEmail(raw, data);
      setP(r);
      if (!touched) { setCompany(r.companyName ?? ""); setTask(r.task); setDue(r.due); setPriority(r.priority); }
    }, 150);
    return () => window.clearTimeout(t);
  }, [raw]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = <T,>(fn: (v: T) => void) => (v: T) => { setTouched(true); fn(v); };
  const save = async () => {
    if (!task.trim()) return;
    const now = new Date().toISOString();
    let co: Company | undefined = company.trim() ? findCompanyByName(data, company) : undefined;
    if (company.trim() && !co) {
      co = { id: uid("c"), name: company.trim(), email: p?.fromEmail, founder: p?.fromName, createdAt: now, updatedAt: now };
      await updateCompany(co);
    } else if (co && p?.fromEmail && !co.email && p.companyWhy?.startsWith("from @")) {
      await updateCompany({ ...co, email: p.fromEmail, founder: co.founder ?? p.fromName, updatedAt: now });
    }
    const f: Followup = { id: uid("f"), companyId: co?.id, task: task.trim(), dueDate: due, priority, status: "pending", sourceDate: todayISO(), createdAt: now, updatedAt: now };
    await upsertFollowup(f);
    onClose();
    ui.toast(`Follow-up added · ${relativeDue(due).toLowerCase()}`, { action: { label: "View", run: () => ui.navigate({ page: "followups" }) } });
  };

  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="mail" size={16} />Follow-up from an email</span>} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!task.trim()} onClick={save}><Icon name="flag" size={14} />Add follow-up</button>
    </>}>
      <div className="ef-grid">
        <div className="ef-paste">
          <label className="field-label" htmlFor="ef-raw">Paste the email</label>
          <textarea id="ef-raw" className="input ef-raw" autoFocus value={raw} onChange={(e) => setRaw(e.target.value)}
            placeholder={"Copy the whole email from Gmail (sender, subject and body) and paste it here.\n\nFrom: Aditi Rao <aditi@voltpath.in>\nSubject: Data room\n\nHi Arham, could you share the term sheet draft by Friday?"} />
          {p && (p.fromName || p.fromEmail) && (
            <div className="ef-from"><Icon name="mail" size={12} />{p.fromName ?? ""}{p.fromEmail ? <span className="faint"> &lt;{p.fromEmail}&gt;</span> : null}{p.subject && <span className="faint"> · {p.subject}</span>}</div>
          )}
        </div>
        <div className="ef-form">
          <Field label="Company" optional htmlFor="ef-co">
            <CompanyInput id="ef-co" value={company} onChange={edit(setCompany)} companies={companies} recent={recent} placeholder="Company (optional)" />
            {p?.companyWhy && company === p.companyName && <div className="ef-why"><Icon name="check" size={11} />{p.companyWhy}</div>}
          </Field>
          <Field label="Follow-up" htmlFor="ef-task">
            <input id="ef-task" className="input" value={task} onChange={(e) => edit(setTask)(e.target.value)} placeholder="What needs doing" />
            {p && p.options.length > 1 && (
              <div className="ef-opts">{p.options.filter((o) => o !== task).slice(0, 4).map((o) => <button key={o} type="button" className="chip" onClick={() => edit(setTask)(o)} title={o}>{o.length > 60 ? o.slice(0, 58) + "…" : o}</button>)}</div>
            )}
          </Field>
          <div className="grid-2">
            <Field label="Due" htmlFor="ef-due">
              <input id="ef-due" type="date" className="input" value={due} onChange={(e) => e.target.value && edit(setDue)(e.target.value)} />
              {p && due === p.due && <div className="ef-why"><Icon name="clock" size={11} />{p.dueWhy}</div>}
            </Field>
            <Field label="Priority">
              <Segmented value={priority} onChange={edit(setPriority)} options={PRIORITIES.map((x) => ({ value: x.value, label: x.label }))} />
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
}
