import { useEffect, useMemo, useState } from "react";
import type { AnyEntry, Company, DailyLog, Followup } from "../domain/types";
import { CALL_OUTCOMES, IC_DECISIONS, KIND_META, OUTREACH_CHANNELS, OUTREACH_STATUSES, TASK_CATEGORIES, optionLabel, optionTone } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { findCompanyByName } from "../logic/selectors";
import { findProspectByCompany } from "../logic/prospects";
import type { Prospect } from "../domain/types";
import { DUMP_EXAMPLE, parseBrainDump, type DumpItem, type DumpKind } from "../logic/brainDump";
import { formatDayMonth, relativeDue, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Icon } from "./Icon";
import { DayPicker, dayLabel } from "./DayPicker";
import { KIND_ICON, Modal, Pill } from "./primitives";

const DRAFT_KEY = "vcworklog.braindump";
const KIND_OPTS: { value: DumpKind; label: string }[] = [
  { value: "calls", label: "Investment call" }, { value: "outreach", label: "Outreach" }, { value: "ics", label: "IC meeting" },
  { value: "preIc", label: "Pre-IC note" }, { value: "postIc", label: "Post-IC note" }, { value: "other", label: "Other work" }, { value: "followup", label: "Follow-up" },
];

/**
 * Brain dump: type your day the way you'd tell a colleague, get a structured
 * log. Everything is editable before it is saved.
 */
export function BrainDump({ onClose }: { onClose: () => void }) {
  const { data, appendToLog, upsertFollowup, upsertProspects } = useData();
  const ui = useUI();
  const today = todayISO();
  const [day, setDay] = useState(today);
  const [text, setText] = useState(() => { try { return localStorage.getItem(DRAFT_KEY) ?? ""; } catch { return ""; } });
  const parsed = useMemo(() => parseBrainDump(text, data, today), [text, data, today]);
  // Edits keyed by item key; removed items are tracked separately.
  const [edits, setEdits] = useState<Record<string, Partial<DumpItem>>>({});
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { localStorage.setItem(DRAFT_KEY, text); } catch { /* ignore */ } }, [text]);
  useEffect(() => { setEdits({}); setRemoved(new Set()); }, [text]);

  const items = parsed.filter((i) => !removed.has(i.key)).map((i) => ({ ...i, ...edits[i.key] }));
  const edit = (k: string, patch: Partial<DumpItem>) => setEdits((e) => ({ ...e, [k]: { ...e[k], ...patch } }));
  const needsCompany = (i: DumpItem) => i.kind !== "other" && i.kind !== "followup" && !i.company?.trim();
  const blocked = items.some(needsCompany);
  const counts = items.reduce<Record<string, number>>((m, i) => ({ ...m, [i.kind]: (m[i.kind] ?? 0) + 1 }), {});

  const save = async () => {
    if (!items.length || blocked) return;
    setBusy(true);
    const now = new Date().toISOString();
    const created: Record<string, Company> = {};
    const companyFor = (name?: string): Company | undefined => {
      const n = name?.trim().replace(/\s+/g, " ");
      if (!n) return undefined;
      const key = n.toLowerCase();
      const existing = findCompanyByName(data, n);
      if (existing) return existing;
      // A company from the Outreach Sheet keeps its founder and contact details.
      const p = findProspectByCompany(data, n);
      return (created[key] ??= { id: uid("c"), name: p?.company ?? n, founder: p?.founder, sector: p?.sector, phone: p?.phone, email: p?.email, linkedin: p?.linkedin, createdAt: now, updatedAt: now });
    };
    const add: Partial<Record<keyof DailyLog, AnyEntry[]>> = {};
    const push = (k: keyof DailyLog, e: AnyEntry) => { (add[k] ??= []).push(e); };
    const fus: Followup[] = [];
    for (const i of items) {
      const c = companyFor(i.company);
      const base = { id: uid("e"), notes: i.text, createdAt: now, updatedAt: now };
      if (i.kind === "calls") push("calls", { ...base, companyId: c!.id, meetingType: i.meetingType ?? "intro", outcome: i.outcome });
      else if (i.kind === "ics") push("ics", { ...base, companyId: c!.id, icType: "ic", decision: i.decision ?? "pending" });
      else if (i.kind === "outreach") push("outreach", { ...base, companyId: c!.id, channel: i.channel ?? "email", status: i.status ?? "sent" });
      else if (i.kind === "preIc" || i.kind === "postIc") push(i.kind, { ...base, companyId: c!.id, status: "started" });
      else if (i.kind === "other") push("other", { ...base, notes: undefined, title: i.text, companyId: c?.id, category: i.category ?? "other", status: "completed" });
      else fus.push({ id: uid("f"), companyId: c?.id, task: i.text, dueDate: i.dueDate ?? today, priority: i.priority ?? "medium", status: "pending", sourceDate: day, createdAt: now, updatedAt: now });
    }
    try {
      const hasEntries = Object.keys(add).length > 0;
      if (hasEntries || Object.keys(created).length) {
        await appendToLog(day, (l) => {
          const next = { ...l };
          for (const [k, list] of Object.entries(add)) (next as Record<string, unknown>)[k] = [...(l[k as keyof DailyLog] as AnyEntry[]), ...list!];
          return next;
        }, Object.values(created));
      }
      for (const f of fus) await upsertFollowup(f);
      // Outreach to a company on the Outreach Sheet marks that card Contacted.
      const contacted: Prospect[] = [];
      for (const i of items) {
        if (i.kind !== "outreach" || !i.company) continue;
        const p = findProspectByCompany(data, i.company);
        const c = companyFor(i.company);
        if (p && p.status !== "contacted" && !contacted.some((x) => x.id === p.id)) contacted.push({ ...p, status: "contacted", companyId: c?.id, contactedOn: day, updatedAt: now });
      }
      if (contacted.length) await upsertProspects(contacted);
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      ui.toast(`Logged ${items.length} ${items.length === 1 ? "item" : "items"} for ${dayLabel(day)}`);
      onClose();
    } finally { setBusy(false); }
  };

  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="quick" size={17} />Brain dump</span>} onClose={onClose} footer={<>
      <span className="faint" style={{ fontSize: 12.5, marginRight: "auto" }}>{blocked ? "Add a company to the highlighted items" : `Saved to ${day === today ? "today’s" : `${dayLabel(day)}’s`} log. Your text is kept as a draft until you save.`}</span>
      <button className="btn ghost" onClick={onClose}>Close</button>
      <button className="btn primary" disabled={!items.length || blocked || busy} onClick={save}><Icon name="check" size={14} />{busy ? "Saving…" : `Log ${items.length || ""} ${items.length === 1 ? "item" : "items"}`}</button>
    </>}>
      <div className="dump">
        <div className="dump-input">
          <div className="row between wrap" style={{ gap: 8 }}>
            <label htmlFor="dump-text" className="field-label">{day === today ? "Type your day like you’d tell a colleague" : `What did you do on ${dayLabel(day)}?`}</label>
            <DayPicker value={day} onChange={setDay} />
            {!text && <button className="btn ghost sm" onClick={() => setText(DUMP_EXAMPLE)}>Try an example</button>}
          </div>
          <textarea id="dump-text" className="textarea" autoFocus value={text} onChange={(e) => setText(e.target.value)}
            placeholder={"Call with Kiranaflow, interesting.\nEmailed Docuwise and Farmlink.\nFollow up with Ledgerline on data room by Friday."} />
          <div className="faint" style={{ fontSize: 12 }}>One thing per line or sentence. Words like <i>call</i>, <i>emailed</i>, <i>IC</i>, <i>pre-IC</i>, <i>follow up … Friday</i> set the type; known companies are matched automatically.</div>
        </div>
        <div className="dump-out">
          <div className="row wrap" style={{ gap: 6, minHeight: 24 }}>
            {items.length === 0 ? <span className="faint" style={{ fontSize: 13 }}>Parsed items appear here as you type.</span>
              : Object.entries(counts).map(([k, n]) => <span key={k} className={`dump-count k-${k}`}><b className="num">{n}</b> {k === "followup" ? (n === 1 ? "follow-up" : "follow-ups") : KIND_META[k as keyof typeof KIND_META].short}</span>)}
          </div>
          <div className="dump-list">
            {items.map((i) => (
              <div key={i.key} className={`dump-item k-${i.kind} ${needsCompany(i) ? "warn" : ""}`}>
                <span className="dump-icon"><Icon name={KIND_ICON[i.kind]} size={14} /></span>
                <div className="dump-main">
                  <div className="row wrap" style={{ gap: 6 }}>
                    <select className="dump-kind" value={i.kind} onChange={(e) => edit(i.key, { kind: e.target.value as DumpKind })} aria-label="Type">
                      {KIND_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    <input className="dump-co" value={i.company ?? ""} placeholder={i.kind === "other" || i.kind === "followup" ? "Company (optional)" : "Company needed"}
                      onChange={(e) => edit(i.key, { company: e.target.value })} aria-label="Company" list="dump-companies" />
                    {i.company && !findCompanyByName(data, i.company) && (findProspectByCompany(data, i.company) ? <Pill tone="good" plain>From Outreach Sheet</Pill> : <Pill tone="info" plain>New</Pill>)}
                    <DetailPill i={i} />
                  </div>
                  <div className="dump-text">{i.text}</div>
                </div>
                <button className="icon-btn" aria-label="Remove item" onClick={() => setRemoved((r) => new Set(r).add(i.key))}><Icon name="x" size={14} /></button>
              </div>
            ))}
          </div>
          <datalist id="dump-companies">{Object.values(data.companies).slice(0, 300).map((c) => <option key={c.id} value={c.name} />)}</datalist>
        </div>
      </div>
    </Modal>
  );
}

function DetailPill({ i }: { i: DumpItem }) {
  if (i.kind === "calls" && i.outcome) return <Pill tone={optionTone(CALL_OUTCOMES, i.outcome)}>{optionLabel(CALL_OUTCOMES, i.outcome)}</Pill>;
  if (i.kind === "ics") return <Pill tone={optionTone(IC_DECISIONS, i.decision)}>{optionLabel(IC_DECISIONS, i.decision ?? "pending")}</Pill>;
  if (i.kind === "outreach") return <Pill tone={optionTone(OUTREACH_STATUSES, i.status)}>{optionLabel(OUTREACH_CHANNELS, i.channel ?? "email")} · {optionLabel(OUTREACH_STATUSES, i.status ?? "sent")}</Pill>;
  if (i.kind === "other") return <Pill plain>{optionLabel(TASK_CATEGORIES, i.category ?? "other")}</Pill>;
  if (i.kind === "followup" && i.dueDate) return <Pill tone="warn">{relativeDue(i.dueDate)} · {formatDayMonth(i.dueDate)}</Pill>;
  return null;
}
