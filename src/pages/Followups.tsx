import { useEffect, useMemo, useState } from "react";
import { EmailFollowupModal } from "../ui/EmailFollowup";
import type { Followup, FollowupStatus } from "../domain/types";
import { FOLLOWUP_STATUSES, PRIORITIES, optionLabel, optionTone } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { companyName, isOverdue, recentCompanies, findCompanyByName } from "../logic/selectors";
import { formatDate, nextWorkingDay, relativeDue, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Check, EmptyState, Modal, Pill, RowMenu, Segmented } from "../ui/primitives";
import { FollowupForm, type FollowupFormValue } from "../ui/FollowupForm";
import { Icon } from "../ui/Icon";

type Tab = FollowupStatus | "all";

export function FollowupsPage() {
  const { data, upsertFollowup, deleteFollowup, updateCompany } = useData();
  const ui = useUI();
  const [tab, setTab] = useState<Tab>("pending");
  const [editing, setEditing] = useState<{ f: Followup | null } | null>(null);
  // CHANGED: paste an email anywhere on this page (or use the button) → follow-up from it.
  const [emailText, setEmailText] = useState<string | null>(null);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, [contenteditable]") || t.closest(".overlay"))) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text.length > 60 && /@[\w-]+\./.test(text)) { e.preventDefault(); setEmailText(text); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  const today = todayISO();
  const fmt = data.settings.dateFormat;

  const all = Object.values(data.followups);
  const counts = { pending: 0, completed: 0, cancelled: 0 } as Record<FollowupStatus, number>;
  all.forEach((f) => counts[f.status]++);
  const list = useMemo(() => {
    const l = tab === "all" ? all : all.filter((f) => f.status === tab);
    return l.sort((a, b) => tab === "completed" ? (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt) : a.dueDate.localeCompare(b.dueDate));
  }, [all, tab]);

  const setStatus = async (f: Followup, status: FollowupStatus) => {
    const now = new Date().toISOString();
    await upsertFollowup({ ...f, status, completedAt: status === "completed" ? now : undefined, updatedAt: now });
    if (status === "completed") ui.toast("Follow-up marked complete");
  };
  // CHANGED: delete straight away with Undo instead of a confirmation pop-up.
  const remove = async (f: Followup) => {
    await deleteFollowup(f.id);
    ui.toast("Follow-up deleted", { action: { label: "Undo", run: () => { void upsertFollowup(f); } } });
  };
  const save = async (v: FollowupFormValue) => {
    const now = new Date().toISOString();
    let companyId: string | undefined;
    if (v.company.trim()) {
      const hit = findCompanyByName(data, v.company);
      if (hit) companyId = hit.id;
      else { const c = { id: uid("c"), name: v.company.trim(), createdAt: now, updatedAt: now }; await updateCompany(c); companyId = c.id; }
    }
    const prev = editing?.f?.id ? editing.f : undefined;
    await upsertFollowup({
      id: prev?.id ?? uid("f"), companyId, task: v.task.trim(), dueDate: v.dueDate, priority: v.priority, status: v.status,
      sourceDate: prev?.sourceDate ?? today, createdAt: prev?.createdAt ?? now, updatedAt: now,
      completedAt: v.status === "completed" ? prev?.completedAt ?? now : undefined,
    });
    setEditing(null);
    ui.toast(prev ? "Follow-up updated" : "Follow-up added");
  };

  const dueCell = (f: Followup) => (
    <span className={`fu-due ${isOverdue(f, today) ? "overdue" : ""}`}>
      {f.status === "pending" ? relativeDue(f.dueDate, today) : formatDate(f.dueDate, fmt)}
    </span>
  );
  const menu = (f: Followup) => (
    <RowMenu items={[
      { label: "Edit", icon: "edit", onClick: () => setEditing({ f }) },
      ...(f.status !== "pending" ? [{ label: "Reopen", icon: "repeat", onClick: () => setStatus(f, "pending") }] : []),
      ...(f.status !== "cancelled" ? [{ label: "Cancel follow-up", icon: "x", onClick: () => setStatus(f, "cancelled") }] : []),
      { label: "Duplicate", icon: "copy", onClick: () => setEditing({ f: { ...f, id: "", status: "pending" } as Followup }) },
      { label: "Delete", icon: "trash", danger: true, onClick: () => remove(f) },
    ]} />
  );
  const companyCell = (f: Followup) => f.companyId
    ? <button className="linklike" style={{ fontWeight: 650 }} onClick={() => ui.navigate({ page: "company", companyId: f.companyId })}>{companyName(data, f.companyId)}</button>
    : <span className="faint">General</span>;

  return (
    <div>
      <div className="page-head">
        <div><h1>Follow-ups</h1><div className="sub">{counts.pending} pending{all.filter((f) => isOverdue(f, today)).length ? ` · ${all.filter((f) => isOverdue(f, today)).length} past due` : ""}</div></div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setEmailText("")} title="Paste a founder’s email to turn it into a follow-up"><Icon name="mail" size={14} />From email</button>
          <button className="btn primary" onClick={() => setEditing({ f: null })}><Icon name="plus" size={14} />New follow-up</button>
        </div>
      </div>
      <div style={{ marginBottom: 14 }}>
        <Segmented value={tab} onChange={setTab} options={[
          { value: "pending", label: `Pending ${counts.pending}` }, { value: "completed", label: `Completed ${counts.completed}` },
          { value: "cancelled", label: `Cancelled ${counts.cancelled}` }, { value: "all", label: "All" },
        ]} />
      </div>
      {list.length === 0 ? (
        <div className="card"><EmptyState icon="followup" title={tab === "pending" ? "No pending follow-ups" : "Nothing here yet"}>
          {tab === "pending" ? "Add follow-ups from the Daily Log or with New follow-up." : undefined}
        </EmptyState></div>
      ) : (
        <>
          <div className="card fu-table">
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th style={{ width: 40 }} /><th>Company</th><th>Follow-up task</th><th>Due</th><th>Priority</th><th>Status</th><th style={{ width: 44 }} /></tr></thead>
                <tbody>
                  {list.map((f) => (
                    <tr key={f.id} className={`${isOverdue(f, today) ? "overdue" : ""} ${f.status !== "pending" ? "done" : ""}`}>
                      <td><Check on={f.status === "completed"} onClick={() => setStatus(f, f.status === "completed" ? "pending" : "completed")} label={f.status === "completed" ? "Mark pending" : "Mark complete"} /></td>
                      <td>{companyCell(f)}</td>
                      <td><span className="fu-task-text">{f.task}</span></td>
                      <td>{dueCell(f)}<div className="faint" style={{ fontSize: 11.5 }}>{formatDate(f.dueDate, fmt)}</div></td>
                      <td><Pill tone={optionTone(PRIORITIES, f.priority)}>{optionLabel(PRIORITIES, f.priority)}</Pill></td>
                      <td><Pill tone={optionTone(FOLLOWUP_STATUSES, f.status)} plain>{optionLabel(FOLLOWUP_STATUSES, f.status)}</Pill></td>
                      <td>{menu(f)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="fu-cards">
            {list.map((f) => (
              <div key={f.id} className={`fu-card ${isOverdue(f, today) ? "overdue" : ""}`}>
                <Check on={f.status === "completed"} onClick={() => setStatus(f, f.status === "completed" ? "pending" : "completed")} label="Toggle complete" />
                <div style={{ minWidth: 0 }}>
                  <div>{companyCell(f)}</div>
                  <div style={{ fontSize: 13.5, textDecoration: f.status !== "pending" ? "line-through" : undefined, color: f.status !== "pending" ? "var(--text-3)" : undefined }}>{f.task}</div>
                  <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{dueCell(f)}<Pill tone={optionTone(PRIORITIES, f.priority)}>{optionLabel(PRIORITIES, f.priority)}</Pill>{f.status !== "pending" && <Pill tone={optionTone(FOLLOWUP_STATUSES, f.status)} plain>{optionLabel(FOLLOWUP_STATUSES, f.status)}</Pill>}</div>
                </div>
                <div>{menu(f)}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {editing && (
        <Modal title={editing.f?.id ? "Edit follow-up" : "New follow-up"} onClose={() => setEditing(null)} wide>
          <FollowupForm
            initial={editing.f
              ? { company: editing.f.companyId ? companyName(data, editing.f.companyId) : "", task: editing.f.task, dueDate: editing.f.dueDate, priority: editing.f.priority, status: editing.f.status }
              : { company: "", task: "", dueDate: nextWorkingDay(today, data.settings.workingDays), priority: "medium", status: "pending" }}
            companies={Object.values(data.companies)} recent={recentCompanies(data, 6)} showStatus={!!editing.f?.id}
            onSubmit={save} onCancel={() => setEditing(null)} submitLabel={editing.f?.id ? "Save changes" : "Add follow-up"} />
        </Modal>
      )}
      {emailText !== null && <EmailFollowupModal initial={emailText} onClose={() => setEmailText(null)} />}
    </div>
  );
}
