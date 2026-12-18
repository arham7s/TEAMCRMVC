import { useMemo, useRef, useState } from "react";
import type { Company } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { normName, uid } from "../lib/text";
import { formatDayMonth } from "../lib/dates";
import { Icon } from "../ui/Icon";

/**
 * "Deals sent" cell on the IC members table: the deals this IC member was sent, as chips.
 * Type a company name to add one — logged companies are suggested; a new name creates the
 * company. The same record shows in that deal's IC outreach log.
 */
export function DealsSentCell({ memberId }: { memberId: string }) {
  const { data, updateCompany } = useData();
  const ui = useUI();
  const team = useTeam();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const companies = useMemo(() => Object.values(data.companies), [data.companies]);
  const sent = companies.filter((c) => c.ic?.outreach?.[memberId]).sort((a, b) => (b.ic!.outreach![memberId].sentAt).localeCompare(a.ic!.outreach![memberId].sentAt));
  const key = normName(q);
  const matches = key ? companies.filter((c) => normName(c.name).includes(key) && !c.ic?.outreach?.[memberId]).slice(0, 7) : [];
  const exact = companies.some((c) => normName(c.name) === key);

  const write = async (c: Company, add: boolean) => {
    const now = new Date().toISOString();
    const out = { ...(c.ic?.outreach ?? {}) };
    if (add) out[memberId] = { sentAt: now, by: team.me.id }; else out[memberId] = null as never;
    await updateCompany({ ...c, ic: { ...(c.ic ?? {}), outreach: out }, updatedAt: now });
  };
  const pick = async (c?: Company) => {
    const name = q.trim(); if (!c && !name) return;
    const now = new Date().toISOString();
    const target = c ?? { id: uid("c"), name, stage: "sourced", createdAt: now, updatedAt: now } as Company;
    await write(target, true);
    if (!c) ui.toast(`${name} added to Companies and marked as sent`);
    setQ(""); setOpen(false); setHi(0); input.current?.focus();
  };
  const options = [...matches.map((c) => ({ c })), ...(key && !exact ? [{ c: undefined as Company | undefined }] : [])];

  return (
    <div className="ds-cell">
      {sent.map((c) => {
        const o = c.ic!.outreach![memberId];
        const tone = o.reply === "yes" ? "good" : o.reply === "no" ? "bad" : o.reply === "maybe" ? "warn" : "";
        return (
          <span key={c.id} className={`ds-chip ${tone}`} title={`Sent ${formatDayMonth(o.sentAt.slice(0, 10))}${c.ic?.date ? ` · IC ${formatDayMonth(c.ic.date)}` : ""}${o.reply ? ` · ${o.reply === "yes" ? "interested" : o.reply === "no" ? "not interested" : "wants more"}` : ""}`}>
            <button className="linklike" onClick={() => ui.navigate({ page: "company", companyId: c.id })}>{c.name}</button>
            {c.ic?.date && <span className="faint">{formatDayMonth(c.ic.date)}</span>}
            {team.canEdit && <button className="ds-x" aria-label={`Remove ${c.name}`} onClick={() => void write(c, false)}><Icon name="x" size={11} /></button>}
          </span>
        );
      })}
      {team.canEdit && (
        <span className="ds-add">
          <input ref={input} className="ds-input" value={q} placeholder={sent.length ? "+ deal" : "+ Add a deal"} aria-label="Add a deal sent"
            onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, options.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); if (options[hi]) void pick(options[hi].c); }
              else if (e.key === "Escape") { setQ(""); setOpen(false); }
            }} />
          {open && options.length > 0 && (
            <div className="ds-pop" role="listbox">
              {options.map((o, i) => (
                <button key={o.c?.id ?? "new"} role="option" aria-selected={i === hi} className={i === hi ? "on" : ""} onMouseDown={(e) => { e.preventDefault(); void pick(o.c); }}>
                  {o.c ? <><b>{o.c.name}</b><span className="faint">{o.c.sector ?? ""}{o.c.ic?.date ? ` · IC ${formatDayMonth(o.c.ic.date)}` : ""}</span></> : <><Icon name="plus" size={12} />Add “{q.trim()}” as a new company</>}
                </button>
              ))}
            </div>
          )}
        </span>
      )}
    </div>
  );
}
