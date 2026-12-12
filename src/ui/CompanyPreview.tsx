import { pushRecent } from "../logic/recent";
import { DeckButton } from "./DeckButton";
import { useEffect, useMemo, useState } from "react";
import type { Company, DealStage, EntryKind } from "../domain/types";
import { KIND_META } from "../domain/options";
import { ROUNDS, SOURCES, STAGES, STAGE_LABEL, stageOf } from "../domain/pipeline";
import { useData, useUI } from "../state/AppState";
import { companyStats, companyTimeline } from "../logic/selectors";
import { formatDate, formatDayMonth, relativeDue } from "../lib/dates";
import { linkedinUrl } from "../logic/prospects";
import { Icon } from "./Icon";
import { CompanyAvatar, Field, Modal, Pill, useEscape } from "./primitives";
import { CompanyNotes } from "./NoteBits";
import { CustomFieldInputs, NextStepEditor } from "./DealBits";
import { FounderBriefButton } from "./FounderBrief";

/**
 * Stage changes go through here so a pass always asks for a reason
 * ("why did we pass on X?" stays answerable — OpenDealflow's pass memory).
 */
export function useStageChange() {
  const { data, updateCompany, upsertFollowup } = useData();
  const ui = useUI();
  const [pending, setPending] = useState<Company | null>(null);
  // CHANGED: pass straight from an activity — dated to that activity.
  const [after, setAfter] = useState<{ c: Company; date: string; what: string } | null>(null);
  const apply = async (c: Company, stage: DealStage, passReason?: string) => {
    const now = new Date().toISOString();
    await updateCompany({ ...c, stage, passReason: stage === "passed" ? passReason : c.passReason, stageUpdatedAt: now, stageLog: [...(c.stageLog ?? []), { stage, at: now }], updatedAt: now }); // CHANGED: stage history for the funnel
    ui.toast(`${c.name} → ${STAGE_LABEL[stage]}`);
  };
  const change = (c: Company, stage: DealStage) => {
    if (stage === "passed") { setPending(c); return; }
    void apply(c, stage);
  };
  const passAfter = (c: Company, date: string, what: string) => setAfter({ c, date, what });
  const openFus = after ? Object.values(data.followups).filter((f) => f.companyId === after.c.id && f.status === "pending") : [];
  const modal = (pending && (
    <PassReasonModal company={pending} onClose={() => setPending(null)}
      onSave={async (reason) => { await apply(pending, "passed", reason); setPending(null); }} />
  )) || (after && (
    <PassReasonModal company={after.c} context={`After the ${after.what.toLowerCase()} on ${formatDayMonth(after.date)} ${after.date.slice(0, 4)}`} openFollowups={openFus.length}
      onClose={() => setAfter(null)}
      onSave={async (reason, closeFus) => {
        const { c, date, what } = after;
        const now = new Date().toISOString(), at = `${date}T12:00:00.000Z`;
        const prev = c.stage;
        await updateCompany({ ...c, stage: "passed", passReason: reason, passedAfter: { date, what }, nextStep: "", nextStepDue: "", stageUpdatedAt: at, stageLog: [...(c.stageLog ?? []), { stage: "passed", at }], updatedAt: now });
        if (closeFus) for (const f of openFus) await upsertFollowup({ ...f, status: "completed", completedAt: now, updatedAt: now });
        setAfter(null);
        ui.toast(`${c.name} passed after the ${what.toLowerCase()}`, { action: { label: "Undo", run: () => void updateCompany({ ...c, stage: (prev ?? null) as unknown as DealStage, passReason: c.passReason ?? "", passedAfter: null, updatedAt: new Date().toISOString() }) } });
      }} />
  ));
  return { change, modal, passAfter };
}

const PASS_REASONS = ["Too early", "Valuation", "Market size", "Team", "Not our thesis", "Competition", "Traction"];

function PassReasonModal({ company, context, openFollowups = 0, onClose, onSave }: { company: Company; context?: string; openFollowups?: number; onClose: () => void; onSave: (r: string, closeFollowups: boolean) => void }) {
  const [r, setR] = useState(company.passReason ?? "");
  const [closeFus, setCloseFus] = useState(true);
  return (
    <Modal title={`Pass on ${company.name}?`} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!r.trim()} onClick={() => onSave(r.trim(), closeFus)}>Mark as passed</button>
    </>}>
      <div className="stack">
        {context && <div className="notice"><Icon name="info" /><div><b>{context}</b> — the deal closes here, its next step is cleared and it moves to Passed.</div></div>}
        <p className="muted" style={{ fontSize: 13 }}>Log the reason so you can answer “why did we pass?” later.</p>
        <div className="chips">{PASS_REASONS.map((p) => <button key={p} type="button" className={`chip ${r === p ? "on" : ""}`} onClick={() => setR(p)}>{p}</button>)}</div>
        <Field label="Reason" htmlFor="pass-r"><textarea id="pass-r" className="textarea" autoFocus value={r} onChange={(e) => setR(e.target.value)} placeholder="e.g. Pre-revenue, revisit after seed" /></Field>
        {openFollowups > 0 && <label className="row" style={{ gap: 8, fontSize: 13 }}><input type="checkbox" checked={closeFus} onChange={(e) => setCloseFus(e.target.checked)} />Also close {openFollowups} open follow-up{openFollowups === 1 ? "" : "s"}</label>}
      </div>
    </Modal>
  );
}

/** Slide-over preview: look at a company without leaving the list or board. */
export function CompanyPreview({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const { data, updateCompany } = useData();
  const ui = useUI();
  const c = data.companies[companyId];
  const stats = useMemo(() => companyStats(data)[companyId], [data, companyId]);
  const timeline = useMemo(() => companyTimeline(data, companyId).slice(-6).reverse(), [data, companyId]);
  const { change, modal } = useStageChange();
  useEscape(onClose, !modal);
  useEffect(() => { if (data.companies[companyId]) pushRecent("company", companyId); }, [companyId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return null;
  const { stage, manual } = stageOf(c, stats);
  const fmt = data.settings.dateFormat;
  const openFu = Object.values(data.followups).filter((f) => f.companyId === c.id && f.status === "pending");
  const go = (r: Parameters<typeof ui.navigate>[0]) => { onClose(); ui.navigate(r); };
  const setField = (k: "round" | "source", v: string) => updateCompany({ ...c, [k]: v || undefined, updatedAt: new Date().toISOString() });

  return (
    <div className="overlay right" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer preview" role="dialog" aria-modal="true" aria-label={`${c.name} preview`}>
        <div className="drawer-head">
          <div className="row" style={{ minWidth: 0 }}>
            <CompanyAvatar name={c.name} />
            <div style={{ minWidth: 0 }}>
              <h2 style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</h2>
              <div className="faint" style={{ fontSize: 12.5 }}>{[c.sector, c.founder].filter(Boolean).join(" · ") || "No sector yet"}</div>
            </div>
          </div>
          <div className="row" style={{ gap: 4 }}>
            <DeckButton companyId={c.id} compact />
            <button className="btn sm" onClick={() => go({ page: "company", companyId: c.id })}>Open<Icon name="arrow" size={12} /></button>
            <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
          </div>
        </div>
        <div className="drawer-body stack lg">
          <section>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Stage {!manual && <span className="faint" style={{ textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>· auto from activity</span>}</div>
            <div className="stage-steps" role="radiogroup" aria-label="Pipeline stage">
              {STAGES.map((s) => (
                <button key={s.value} role="radio" aria-checked={s.value === stage} className={`stage-step ${s.value === stage ? "on" : ""} st-${s.value}`} onClick={() => change(c, s.value)} title={s.hint}>{s.label}</button>
              ))}
            </div>
            {stage === "passed" && c.passReason && <div className="notice" style={{ marginTop: 10 }}><Icon name="info" /><div><b>Pass reason:</b> {c.passReason}</div></div>}
          </section>

          <section className="grid-2">
            <Field label="Round" optional htmlFor="pv-round">
              <input id="pv-round" className="input sm" list="pv-rounds" defaultValue={c.round ?? ""} onBlur={(e) => e.target.value !== (c.round ?? "") && setField("round", e.target.value.trim())} placeholder="Seed" />
              <datalist id="pv-rounds">{ROUNDS.map((r) => <option key={r} value={r} />)}</datalist>
            </Field>
            <Field label="Source" optional htmlFor="pv-source">
              <input id="pv-source" className="input sm" list="pv-sources" defaultValue={c.source ?? ""} onBlur={(e) => e.target.value !== (c.source ?? "") && setField("source", e.target.value.trim())} placeholder="Referral" />
              <datalist id="pv-sources">{SOURCES.map((r) => <option key={r} value={r} />)}</datalist>
            </Field>
          </section>

          {/* CHANGED: next step + your own fields */}
          <section>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Next step</div>
            <NextStepEditor company={c} compact />
          </section>
          {(data.settings.customFields ?? []).length > 0 && <section><CustomFieldInputs company={c} fields={data.settings.customFields ?? []} /></section>}

          <section className="row wrap" style={{ gap: 8 }}>
            <FounderBriefButton companyId={c.id} small />
            <button className="btn primary sm" onClick={() => go({ page: "log", open: "calls", prefill: c.name })}><Icon name="calls" size={13} />Log call</button>
            <button className="btn sm" onClick={() => go({ page: "log", open: "preIc", prefill: c.name })}><Icon name="preIc" size={13} />Pre-IC note</button>
            <button className="btn sm" onClick={() => go({ page: "log", open: "followup", prefill: c.name })}><Icon name="flag" size={13} />Follow-up</button>
          </section>

          <section>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Activity</div>
            <div className="mini-stats">
              {(["calls", "ics", "outreach", "preIc", "postIc"] as EntryKind[]).map((k) => (
                <div key={k} className={`k-${k}`}><b className="num">{stats?.kinds[k] ?? 0}</b><span>{KIND_META[k].short}</span></div>
              ))}
            </div>
          </section>

          <section>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Notes</div>
            <CompanyNotes company={c} />
          </section>

          {(c.phone || c.email || c.linkedin) && (
            <section>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Founder contact</div>
              <div className="stack sm" style={{ fontSize: 13 }}>
                {c.phone && <a href={`tel:${c.phone}`} className="row" style={{ gap: 8 }}><Icon name="calls" size={14} />{c.phone}</a>}
                {c.email && <a href={`mailto:${c.email}`} className="row" style={{ gap: 8 }}><Icon name="mail" size={14} />{c.email}</a>}
                {c.linkedin && <a href={linkedinUrl(c.linkedin)} target="_blank" rel="noreferrer noopener" className="row" style={{ gap: 8 }}><Icon name="link" size={14} />LinkedIn</a>}
              </div>
            </section>
          )}

          {openFu.length > 0 && (
            <section>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Open follow-ups</div>
              {openFu.map((f) => <div key={f.id} className="row between" style={{ fontSize: 13, padding: "4px 0" }}><span>{f.task}</span><span className="faint">{relativeDue(f.dueDate)}</span></div>)}
            </section>
          )}

          <section>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Recent timeline</div>
            {timeline.length === 0 ? <div className="faint" style={{ fontSize: 13 }}>Nothing logged yet.</div> : (
              <div className="feed-list">
                {timeline.map((ev) => (
                  <div key={ev.key} className={`pv-ev k-${ev.countKind ?? ev.kind}`}>
                    <span className="kind-dot" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{ev.headline}</div>
                      {ev.status && <div className="faint" style={{ fontSize: 12 }}>{ev.status}</div>}
                    </div>
                    <span className="faint num" style={{ fontSize: 12 }}>{formatDayMonth(ev.date)}</span>
                  </div>
                ))}
              </div>
            )}
            {stats?.firstDate && <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>First logged {formatDate(stats.firstDate, fmt)}</div>}
          </section>
        </div>
      </aside>
      {modal}
    </div>
  );
}

export function StagePill({ stage }: { stage: DealStage }) {
  const s = STAGES.find((x) => x.value === stage)!;
  return <Pill tone={s.tone}>{s.label}</Pill>;
}
