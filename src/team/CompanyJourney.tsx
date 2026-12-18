import { useState } from "react";
import type { AnyEntry, Company, DailyLog, DealStage, EntryKind } from "../domain/types";
import { STAGES } from "../domain/pipeline";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { emptyLog } from "../logic/selectors";
import { entryFromForm, formFromEntry, type EntryForm } from "../logic/entryForm";
import { EntryEditor } from "../pages/log/EntryEditor";
import { KIND_META } from "../domain/options";
import { formatDayMonth, todayISO } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/primitives";

/**
 * The deal's journey on its company page: Sourced → Contacted → Intro call → Evaluation →
 * IC → Term sheet → Invested, or Passed. Tap a step to move the deal there. Each step shows
 * the day it was reached; the IC step also takes the day the IC was held.
 */
export function CompanyJourney({ c, stage, onStage }: { c: Company; stage: DealStage; onStage: (s: DealStage) => void }) {
  const { updateCompany } = useData();
  const team = useTeam();
  const idx = STAGES.findIndex((s) => s.value === stage);
  const reachedAt = (s: DealStage) => [...(c.stageLog ?? [])].reverse().find((x) => x.stage === s)?.at?.slice(0, 10);
  const flow = STAGES.filter((s) => s.value !== "passed");
  const passed = stage === "passed";
  const setIcDate = (date: string) => void updateCompany({ ...c, ic: { ...(c.ic ?? {}), date }, updatedAt: new Date().toISOString() });
  return (
    <section className="journey card" aria-label="Deal journey">
      <div className="jr-steps">
        {flow.map((s, i) => {
          const done = !passed && i < idx, on = s.value === stage;
          const at = reachedAt(s.value);
          return (
            <div key={s.value} className={`jr-step ${done ? "done" : ""} ${on ? "on" : ""}`}>
              <button className="jr-dot-btn" disabled={!team.canEdit} onClick={() => !on && onStage(s.value)} aria-pressed={on} title={on ? `Now at ${s.label}` : `Move to ${s.label}`}>
                <span className="jr-dot">{done ? <Icon name="check" size={12} /> : i + 1}</span>
                <span className="jr-label">{s.label}</span>
              </button>
              {s.value === "ic" ? (
                <label className="jr-ic" title="Date the IC was held">
                  <span>IC on</span>
                  <input type="date" className="jr-date" value={c.ic?.date ?? ""} disabled={!team.canEdit} onChange={(e) => setIcDate(e.target.value)} aria-label="IC date" />
                </label>
              ) : <span className="jr-at">{at ? formatDayMonth(at) : ""}</span>}
            </div>
          );
        })}
        <div className={`jr-step pass ${passed ? "on" : ""}`}>
          <button className="jr-dot-btn" disabled={!team.canEdit} onClick={() => !passed && onStage("passed")} aria-pressed={passed} title={passed ? "Passed" : "Mark as passed"}>
            <span className="jr-dot"><Icon name="x" size={12} /></span>
            <span className="jr-label">Passed</span>
          </button>
          <span className="jr-at">{passed && reachedAt("passed") ? formatDayMonth(reachedAt("passed")!) : ""}</span>
        </div>
      </div>
      {passed && c.passReason && <div className="jr-reason"><Icon name="info" size={13} />{c.passReason}</div>}
    </section>
  );
}

/** Edit (or delete) one logged activity from the company page, including moving it to another day. */
export function EditActivityModal({ date, kind, entryId, company, onClose }: { date: string; kind: EntryKind; entryId: string; company: Company; onClose: () => void }) {
  const { data, saveDailyLog } = useData();
  const ui = useUI();
  const log = data.logs[date];
  const entry = (log?.[kind] as AnyEntry[] | undefined)?.find((e) => e.id === entryId);
  const [day, setDay] = useState(date);
  if (!log || !entry) return null;

  const save = async (f: EntryForm) => {
    const next = entryFromForm(kind, f, (entry as { companyId?: string }).companyId ?? company.id, entry);
    const replace = (l: DailyLog, list: AnyEntry[]): DailyLog => ({ ...l, [kind]: list, updatedAt: new Date().toISOString() });
    if (day === date) {
      await saveDailyLog({ log: replace(log, (log[kind] as AnyEntry[]).map((e) => (e.id === entryId ? next : e))), companies: [], followups: [], removedFollowupIds: [] });
    } else {
      const target = data.logs[day] ?? emptyLog(day);
      await saveDailyLog({ log: replace(target, [...(target[kind] as AnyEntry[]), next]), companies: [], followups: [], removedFollowupIds: [] });
      await saveDailyLog({ log: replace(log, (log[kind] as AnyEntry[]).filter((e) => e.id !== entryId)), companies: [], followups: [], removedFollowupIds: [], removedEntries: { [kind]: [entryId] } });
    }
    ui.toast(day === date ? "Activity updated" : `Moved to ${formatDayMonth(day)}`);
    onClose();
  };
  const remove = async () => {
    const ok = await ui.confirm({ title: "Delete this activity?", body: `${KIND_META[kind].singular} on ${formatDayMonth(date)} will be removed from the log.`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    await saveDailyLog({ log: { ...log, [kind]: (log[kind] as AnyEntry[]).filter((e) => e.id !== entryId), updatedAt: new Date().toISOString() }, companies: [], followups: [], removedFollowupIds: [], removedEntries: { [kind]: [entryId] } });
    ui.toast("Activity deleted");
    onClose();
  };
  const companies = Object.values(data.companies);
  return (
    <Modal title={`Edit ${KIND_META[kind].singular.toLowerCase()}`} onClose={onClose} wide>
      <div className="row" style={{ gap: 10, marginBottom: 12, alignItems: "flex-end" }}>
        <label className="field" style={{ margin: 0 }}><span className="field-label">Date</span>
          <input type="date" className="input" value={day} max={todayISO()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Activity date" /></label>
        <button className="btn ghost danger-text" style={{ marginLeft: "auto" }} onClick={() => void remove()}><Icon name="trash" size={14} />Delete</button>
      </div>
      <EntryEditor kind={kind} initial={formFromEntry(kind, entry, data.companies)} companies={companies} recent={[]} sectors={[]} isEdit
        onSubmit={(f) => void save(f)} onCancel={onClose} />
    </Modal>
  );
}
