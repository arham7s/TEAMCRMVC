import { useMemo, useRef, useState } from "react";
import type { AnyEntry, Company, EntryKind } from "../domain/types";
import { KIND_META } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { findCompanyByName, suggestCompanies } from "../logic/selectors";
import { nowTime, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Icon } from "./Icon";
import { DayPicker, dayLabel } from "./DayPicker";
import { CompanyAvatar, KIND_ICON } from "./primitives";

const KINDS: EntryKind[] = ["calls", "outreach", "ics", "preIc", "postIc", "other"];

/**
 * One-line logging from the dashboard: pick a type, type a company, Enter.
 * Saves straight into today's log with sensible defaults; details can be
 * filled in later from the Daily Log.
 */
export function QuickLogBar() {
  const { data, appendToLog } = useData();
  const ui = useUI();
  const [kind, setKind] = useState<EntryKind>("calls");
  const [day, setDay] = useState(todayISO());
  const [text, setText] = useState("");
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isTask = kind === "other";
  const sugg = useMemo(() => (isTask || !text.trim() ? [] : suggestCompanies(data, text, 5)), [data, text, isTask]);

  const submit = async (name = text) => {
    const v = name.trim();
    if (!v || busy) return;
    setBusy(true);
    const now = new Date().toISOString();
    // Past days get no clock time; the time you're typing it isn't when it happened.
    const base = { id: uid("e"), time: day === todayISO() ? nowTime() : undefined, createdAt: now, updatedAt: now };
    let company: Company | undefined;
    if (!isTask) company = findCompanyByName(data, v) ?? { id: uid("c"), name: v.replace(/\s+/g, " "), createdAt: now, updatedAt: now };
    const cid = company?.id ?? "";
    const entry: AnyEntry =
      kind === "calls" ? { ...base, companyId: cid, meetingType: "intro" }
      : kind === "ics" ? { ...base, companyId: cid, icType: "ic", decision: "pending" }
      : kind === "outreach" ? { ...base, companyId: cid, channel: "email", status: "sent" }
      : kind === "preIc" || kind === "postIc" ? { ...base, companyId: cid, status: "started" }
      : { ...base, title: v, category: "other", status: "completed" };
    try {
      await appendToLog(day, (l) => ({ ...l, [kind]: [...(l[kind] as AnyEntry[]), entry] }), company ? [company] : []);
      ui.toast(`${KIND_META[kind].singular} logged${company ? ` — ${company.name}` : ""}${day !== todayISO() ? ` for ${dayLabel(day)}` : ""}`);
      setText(""); setActive(0);
      inputRef.current?.focus();
    } finally { setBusy(false); }
  };

  return (
    <div className="quicklog card">
      <div className="quicklog-kinds" role="radiogroup" aria-label="What did you do?">
        {KINDS.map((k, i) => (
          <button key={k} role="radio" aria-checked={kind === k} className={`qk k-${k} ${kind === k ? "on" : ""}`}
            onClick={() => { setKind(k); inputRef.current?.focus(); }} title={`${KIND_META[k].singular} (Alt+${i + 1})`}>
            <Icon name={KIND_ICON[k]} size={14} /><span>{KIND_META[k].short}</span>
          </button>
        ))}
        <span style={{ marginLeft: "auto" }}><DayPicker value={day} onChange={(d) => { setDay(d); inputRef.current?.focus(); }} /></span>
      </div>
      <div className="quicklog-input">
        <Icon name="quick" size={16} />
        <input ref={inputRef} value={text} onChange={(e) => { setText(e.target.value); setActive(0); }}
          onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 120)}
          placeholder={isTask ? "What did you work on? e.g. Sector map for climate SaaS" : `Company name for this ${KIND_META[kind].singular.toLowerCase()} — Enter to log`}
          aria-label="Quick log"
          onKeyDown={(e) => {
            if (e.altKey && /^[1-6]$/.test(e.key)) { e.preventDefault(); setKind(KINDS[+e.key - 1]); return; }
            if (e.key === "ArrowDown" && sugg.length) { e.preventDefault(); setActive((a) => Math.min(sugg.length, a + 1)); }
            if (e.key === "ArrowUp" && sugg.length) { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === "Enter") { e.preventDefault(); void submit(active > 0 && sugg[active - 1] ? sugg[active - 1].name : text); }
            if (e.key === "Escape") { setText(""); (e.target as HTMLInputElement).blur(); }
          }} />
        <button className="btn primary sm" disabled={!text.trim() || busy} onClick={() => submit()}>Log<span className="kbd on-brand">↵</span></button>
        {focus && sugg.length > 0 && (
          <div className="ac-list quicklog-ac">
            {sugg.map((c, i) => (
              <button key={c.id} className={`ac-item ${active === i + 1 ? "active" : ""}`} onMouseDown={(e) => { e.preventDefault(); void submit(c.name); }}>
                <CompanyAvatar name={c.name} size="sm" /><span><div className="t">{c.name}</div>{c.sector && <div className="s">{c.sector}</div>}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="quicklog-hint row between wrap">
        <span>Saved to {day === todayISO() ? "today’s" : `${dayLabel(day)}’s`} log with defaults · <button className="linklike" onClick={() => ui.navigate({ page: "log", date: day })}>add details in Daily Log</button></span>
        <button className="btn soft sm" onClick={() => window.dispatchEvent(new Event("vcworklog:braindump"))}><Icon name="quick" size={13} />Brain dump your whole day<span className="kbd">B</span></button>
      </div>
    </div>
  );
}
