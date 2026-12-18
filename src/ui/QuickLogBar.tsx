import { useMemo, useRef, useState } from "react";
import type { AnyEntry, Company, EntryKind } from "../domain/types";
import { KIND_META } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { findCompanyByName, suggestCompanies } from "../logic/selectors";
import { nowTime, todayISO } from "../lib/dates";
import { normaliseUrl, uid } from "../lib/text";
import { mimeFor } from "../logic/decks";
import { formatBytes } from "../logic/files";
import { Icon } from "./Icon";
import { DayPicker, dayLabel } from "./DayPicker";
import { CompanyAvatar, KIND_ICON } from "./primitives";

const NOTE_ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.rtf,.odt,.pages";
const KINDS: EntryKind[] = ["calls", "outreach", "ics", "preIc", "postIc", "other"];

/**
 * One-line logging from the dashboard: pick a type, type a company, Enter.
 * Saves straight into today's log with sensible defaults; details can be
 * filled in later from the Daily Log.
 */
export function QuickLogBar() {
  const { data, appendToLog, putFile, mode } = useData();
  const ui = useUI();
  const [kind, setKind] = useState<EntryKind>("calls");
  const [day, setDay] = useState(todayISO());
  const [text, setText] = useState("");
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isTask = kind === "other";
  // CHANGED (Deal Desk): Pre-/Post-IC notes take the note itself right here — a file or a link.
  const isNote = kind === "preIc" || kind === "postIc";
  const [noteLink, setNoteLink] = useState("");
  const [noteFile, setNoteFile] = useState<File | null>(null);
  const [noteDone, setNoteDone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
      : kind === "preIc" || kind === "postIc" ? { ...base, companyId: cid, status: noteDone ? "completed" : "started", docLink: noteLink.trim() ? normaliseUrl(noteLink) : undefined, docFileId: noteFile ? uid("f") : undefined }
      : { ...base, title: v, category: "other", status: "completed" };
    try {
      await appendToLog(day, (l) => ({ ...l, [kind]: [...(l[kind] as AnyEntry[]), entry] }), company ? [company] : []);
      ui.toast(`${KIND_META[kind].singular} logged${company ? ` — ${company.name}` : ""}${day !== todayISO() ? ` for ${dayLabel(day)}` : ""}`);
      const fid = (entry as { docFileId?: string }).docFileId;
      if (isNote && noteFile && fid && company) {
        const max = mode === "firebase" ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
        if (noteFile.size > max) ui.toast(`“${noteFile.name}” is ${formatBytes(noteFile.size)}. Files can be up to ${formatBytes(max)} — add a link instead.`);
        else {
          try { await putFile({ id: fid, kind: "file", tag: kind, name: noteFile.name, mime: mimeFor(noteFile.name, noteFile.type) ?? noteFile.type ?? undefined, companyId: company.id, createdAt: now, updatedAt: now }, new Uint8Array(await noteFile.arrayBuffer())); ui.toast(`${noteFile.name} attached to ${company.name}`); }
          catch (e) { ui.toast(`Upload failed: ${(e as Error).message || "try again"}`); }
        }
      }
      setNoteLink(""); setNoteFile(null); setNoteDone(false);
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
      {isNote && (
        <div className="quicklog-note">
          <label className="qn-link"><Icon name="link" size={14} /><input value={noteLink} onChange={(e) => setNoteLink(e.target.value)} placeholder="Paste a Google Doc / Drive / Notion link (optional)" aria-label="Note link" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }} /></label>
          <button className={`btn sm ${noteFile ? "soft" : ""}`} onClick={() => fileRef.current?.click()} title="PDF, Word, PowerPoint…"><Icon name="upload" size={13} />{noteFile ? noteFile.name.length > 28 ? noteFile.name.slice(0, 26) + "…" : noteFile.name : "Attach PDF / Doc"}</button>
          {noteFile && <button className="btn ghost sm icon-only" aria-label="Remove file" onClick={() => setNoteFile(null)}><Icon name="x" size={13} /></button>}
          <input ref={fileRef} type="file" hidden accept={NOTE_ACCEPT} aria-label="Choose a note file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setNoteFile(f); }} />
          <label className="qn-done"><input type="checkbox" checked={noteDone} onChange={(e) => setNoteDone(e.target.checked)} />Completed</label>
        </div>
      )}
      <div className="quicklog-hint row between wrap">
        <span>Saved to {day === todayISO() ? "today’s" : `${dayLabel(day)}’s`} log with defaults · <button className="linklike" onClick={() => ui.navigate({ page: "log", date: day })}>add details in Daily Log</button></span>
        <button className="btn soft sm" onClick={() => window.dispatchEvent(new Event("vcworklog:braindump"))}><Icon name="quick" size={13} />Brain dump your whole day<span className="kbd">B</span></button>
      </div>
    </div>
  );
}
