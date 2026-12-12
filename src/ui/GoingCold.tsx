import { useEffect, useMemo, useState } from "react";
import type { Followup } from "../domain/types";
import { STAGE_LABEL } from "../domain/pipeline";
import { useData, useUI } from "../state/AppState";
import { readStaleSnooze, snoozeStale, staleDeals, STALE_DAYS } from "../logic/stale";
import { addDays, formatDayMonth, nextWorkingDay, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { CompanyAvatar } from "./primitives";
import { Icon } from "./Icon";

/** CHANGED: re-reads snoozes when one changes anywhere. */
export function useStaleDeals() {
  const { data } = useData();
  const [nonce, setNonce] = useState(0);
  useEffect(() => { const f = () => setNonce((n) => n + 1); window.addEventListener("vcworklog:stale", f); return () => window.removeEventListener("vcworklog:stale", f); }, []);
  return useMemo(() => staleDeals(data, todayISO(), readStaleSnooze()), [data, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** CHANGED: Today card — active deals with no activity for 14+ days, each with a one-tap next step. */
export function GoingColdCard() {
  const { data, upsertFollowup, deleteFollowup } = useData();
  const ui = useUI();
  const list = useStaleDeals();
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const today = todayISO();
  const followUp = async (companyId: string, name: string) => {
    const now = new Date().toISOString();
    const f: Followup = { id: uid("f"), companyId, task: `Check in with ${name}`, dueDate: nextWorkingDay(today, data.settings.workingDays), priority: "medium", status: "pending", sourceDate: today, createdAt: now, updatedAt: now };
    await upsertFollowup(f);
    ui.toast(`Follow-up added for ${name}`, { action: { label: "Undo", run: () => void deleteFollowup(f.id) } });
  };
  const snooze = (companyId: string, name: string) => {
    snoozeStale(companyId, addDays(today, 14));
    ui.toast(`${name} snoozed for 2 weeks`, { action: { label: "Undo", run: () => snoozeStale(companyId, today) } });
  };
  const shown = all ? list : list.slice(0, 4);
  return (
    <div className="card cold-card" id="going-cold">
      <div className="card-head">
        <h2><Icon name="clock" size={15} />Going cold <span className="badge warn" style={{ marginLeft: 6 }}>{list.length}</span></h2>
        <span className="faint" style={{ fontSize: 12 }}>No activity {STALE_DAYS}+ days</span>
      </div>
      <div className="card-body" style={{ paddingTop: 4 }}>
        {shown.map((s) => (
          <div key={s.company.id} className="cold-row">
            <CompanyAvatar name={s.company.name} size="sm" />
            <button className="cold-main linklike" onClick={() => ui.navigate({ page: "company", companyId: s.company.id })}>
              <span className="cold-name">{s.company.name}<span className={`cold-stage st-${s.stage}`}>{STAGE_LABEL[s.stage]}</span></span>
              <span className="cold-sub"><b className="num">{s.days} days</b> quiet · last: {s.what.toLowerCase()} {formatDayMonth(s.last)}</span>
            </button>
            <div className="cold-actions">
              <button className="btn soft sm" onClick={() => void followUp(s.company.id, s.company.name)} title="Add a check-in follow-up for the next working day"><Icon name="flag" size={12} />Follow up</button>
              <button className="icon-btn" onClick={() => snooze(s.company.id, s.company.name)} title="Snooze 2 weeks" aria-label={`Snooze ${s.company.name} for 2 weeks`}><Icon name="clock" size={14} /></button>
            </div>
          </div>
        ))}
        {list.length > 4 && <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
      </div>
    </div>
  );
}
