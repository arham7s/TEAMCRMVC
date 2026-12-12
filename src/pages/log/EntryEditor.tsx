import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Company, EntryKind } from "../../domain/types";
import {
  CALL_OUTCOMES, IC_DECISIONS, IC_TYPES, KIND_META, MEETING_TYPES, NOTE_STATUSES, OUTREACH_CHANNELS, OUTREACH_STATUSES,
  TASK_CATEGORIES, TASK_STATUSES,
} from "../../domain/options";
import { validateForm, type EntryForm, type FormErrors } from "../../logic/entryForm";
import { ChipGroup, Field } from "../../ui/primitives";
import { CompanyInput } from "../../ui/CompanyInput";
import { Icon } from "../../ui/Icon";
import { useData } from "../../state/AppState";
import { DECK_ACCEPT, decksForCompany, openPreview } from "../../logic/decks";
import { formatBytes } from "../../logic/files";

const NOTE_ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.rtf,.odt,.pages";

export function EntryEditor({ kind, initial, companies, recent, sectors, isEdit, onSubmit, onCancel, onChangeForm }: {
  kind: EntryKind;
  initial: EntryForm;
  companies: Company[];
  recent: Company[];
  sectors: string[];
  isEdit: boolean;
  onSubmit: (f: EntryForm, another: boolean) => void;
  onCancel: () => void;
  onChangeForm?: (f: EntryForm) => void;
}) {
  const [f, setF] = useState<EntryForm>(initial);
  useEffect(() => { onChangeForm?.(f); }, [f, onChangeForm]);
  const [errors, setErrors] = useState<FormErrors>({});
  const idp = useRef(`ed-${kind}-${Math.random().toString(36).slice(2, 7)}`).current;
  const set = <K extends keyof EntryForm>(k: K, v: EntryForm[K]) => { setF((x) => ({ ...x, [k]: v })); if (errors[k as keyof FormErrors]) setErrors((e) => ({ ...e, [k]: undefined })); };

  const submit = (another: boolean) => {
    const err = validateForm(kind, f);
    setErrors(err);
    if (Object.keys(err).length) return;
    onSubmit(f, another);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (e.key === "Escape") { e.stopPropagation(); onCancel(); return; }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(!isEdit); return; }
    if (e.key === "Enter" && t.tagName === "INPUT" && !e.defaultPrevented && !e.shiftKey) { e.preventDefault(); submit(false); }
  };
  const pickCompany = (name: string, c?: Company) => {
    setF((x) => ({ ...x, company: name, sector: c ? c.sector ?? x.sector : x.sector, founder: c ? c.founder ?? x.founder : x.founder }));
    if (errors.company) setErrors((e) => ({ ...e, company: undefined }));
  };

  const companyField = (optional = false) => (
    <Field label="Company" optional={optional} error={errors.company} htmlFor={`${idp}-co`} className={kind === "other" ? "" : "span-2"}>
      <CompanyInput id={`${idp}-co`} value={f.company} onChange={pickCompany} companies={companies} recent={optional ? [] : recent}
        autoFocus={kind !== "other"} invalid={!!errors.company} />
    </Field>
  );
  const sectorField = (
    <Field label="Sector" optional htmlFor={`${idp}-sec`}>
      <input id={`${idp}-sec`} className="input" list={`${idp}-sectors`} value={f.sector} onChange={(e) => set("sector", e.target.value)} placeholder="e.g. FinTech" />
      <datalist id={`${idp}-sectors`}>{sectors.map((s) => <option key={s} value={s} />)}</datalist>
    </Field>
  );
  const founderField = (
    <Field label="Founder" optional htmlFor={`${idp}-fo`}>
      <input id={`${idp}-fo`} className="input" value={f.founder} onChange={(e) => set("founder", e.target.value)} placeholder="Founder name" />
    </Field>
  );
  const timeField = (
    <Field label="Time" optional htmlFor={`${idp}-time`}>
      <input id={`${idp}-time`} type="time" className="input" value={f.time} onChange={(e) => set("time", e.target.value)} />
    </Field>
  );
  // CHANGED: attach the company's pitch deck (PDF / PowerPoint) right from the log.
  const { data } = useData();
  const deckInput = useRef<HTMLInputElement>(null);
  const known = Object.values(data.companies).find((c) => c.name.trim().toLowerCase() === f.company.trim().toLowerCase());
  const existingDecks = known ? decksForCompany(data, known.id) : [];
  const deck = f.deck instanceof File ? f.deck : undefined;
  const deckField = (
    <div className="field span-all">
      <span className="field-label">Pitch deck <span className="optional">— optional</span></span>
      <div className="deck-field">
        {existingDecks.map((d) => (
          <button key={d.id} type="button" className="deck-chip" onClick={() => openPreview(d)} title="Preview"><Icon name="sheet" size={13} />{d.name}<span className="faint">Preview</span></button>
        ))}
        {deck ? (
          <span className="deck-chip new"><Icon name="upload" size={13} />{deck.name}<span className="faint">{formatBytes(deck.size)} · uploads when you add</span>
            <button type="button" aria-label="Remove pitch deck" onClick={() => set("deck", undefined)}><Icon name="x" size={12} /></button></span>
        ) : (
          <button type="button" className="btn sm" onClick={() => deckInput.current?.click()} disabled={!f.company.trim()} title={f.company.trim() ? "" : "Enter the company first"}>
            <Icon name="upload" size={13} />{existingDecks.length ? "Attach another deck" : "Attach pitch deck"}
          </button>
        )}
        <input ref={deckInput} type="file" accept={DECK_ACCEPT} hidden aria-label="Pitch deck file" onChange={(e) => { const file = e.target.files?.[0]; if (file) set("deck", file); e.target.value = ""; }} />
        {!deck && !existingDecks.length && <span className="faint" style={{ fontSize: 12 }}>PDF or PowerPoint · opens in a preview, no download needed</span>}
      </div>
    </div>
  );
  const notesField = (label = "Notes") => (
    <Field label={label} optional htmlFor={`${idp}-notes`} className="span-all">
      <textarea id={`${idp}-notes`} className="textarea" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Anything worth remembering" />
    </Field>
  );
  // CHANGED: Pre-/Post-IC note — paste a link OR upload the note itself from your computer.
  const docInput = useRef<HTMLInputElement>(null);
  const [docMode, setDocMode] = useState<"link" | "file">(initial.docFileId && !initial.docLink ? "file" : "link");
  const attached = f.docFileId ? data.files?.[f.docFileId] : undefined;
  const noteName = kind === "postIc" ? "post-IC note" : "pre-IC note";
  const docField = (
    <div className="field span-all">
      <span className="field-label">Document <span className="optional">— optional</span></span>
      <div className="doc-mode" role="tablist" aria-label="How to add the document">
        <button type="button" role="tab" aria-selected={docMode === "link"} className={docMode === "link" ? "on" : ""} onClick={() => setDocMode("link")}><Icon name="link" size={13} />Paste link</button>
        <button type="button" role="tab" aria-selected={docMode === "file"} className={docMode === "file" ? "on" : ""} onClick={() => setDocMode("file")}><Icon name="upload" size={13} />Upload file</button>
      </div>
      {docMode === "link" ? (
        <>
          <input id={`${idp}-doc`} aria-label="Document link" className={`input ${errors.docLink ? "invalid" : ""}`} value={f.docLink} onChange={(e) => set("docLink", e.target.value)} placeholder="Paste a Google Docs / Drive / internal URL" inputMode="url" />
          {errors.docLink && <span className="err" role="alert">{errors.docLink}</span>}
        </>
      ) : (
        <div className="deck-field">
          {f.docFile ? (
            <span className="deck-chip new"><Icon name="upload" size={13} />{f.docFile.name}<span className="faint">{formatBytes(f.docFile.size)} · uploads when you {isEdit ? "save" : "add"}</span>
              <button type="button" aria-label="Remove file" onClick={() => set("docFile", undefined)}><Icon name="x" size={12} /></button></span>
          ) : attached ? (
            <span className="deck-chip"><button type="button" className="linklike" onClick={() => openPreview(attached)} title="Open"><Icon name="sheet" size={13} />{attached.name}</button>
              <button type="button" aria-label="Remove file" onClick={() => set("docFileId", undefined)}><Icon name="x" size={12} /></button></span>
          ) : null}
          <button type="button" className="btn sm" onClick={() => docInput.current?.click()}><Icon name="upload" size={13} />{f.docFile || attached ? "Replace file" : `Upload ${noteName}`}</button>
          <input ref={docInput} type="file" accept={NOTE_ACCEPT} hidden aria-label={`${noteName} file`} onChange={(e) => { const file = e.target.files?.[0]; if (file) set("docFile", file); e.target.value = ""; }} />
          {!f.docFile && !attached && <span className="faint" style={{ fontSize: 12 }}>PDF, Word, PowerPoint or Excel · saved to Files under this company</span>}
        </div>
      )}
    </div>
  );

  return (
    <div className="editor" onKeyDown={onKeyDown}>
      <div className="grid-2">
        {kind === "other" ? (
          <>
            <Field label="Task title" error={errors.title} htmlFor={`${idp}-title`} className="span-all">
              <input id={`${idp}-title`} className={`input ${errors.title ? "invalid" : ""}`} autoFocus value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Researched Indian B2B FinTech market" />
            </Field>
            {companyField(true)}
            <Field label="Category" htmlFor={`${idp}-cat`}>
              <select id={`${idp}-cat`} className="select" value={f.category} onChange={(e) => set("category", e.target.value as EntryForm["category"])}>
                {TASK_CATEGORIES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <div className="field span-all"><span className="field-label">Status</span>
              <ChipGroup label="Status" options={TASK_STATUSES} value={f.taskStatus} onChange={(v) => v && set("taskStatus", v)} toned />
            </div>
            {notesField("Description")}
          </>
        ) : (
          <>
            {companyField()}
            {(kind === "calls" || kind === "outreach" || kind === "preIc") && sectorField}
            {(kind === "calls" || kind === "outreach") && founderField}
            {kind === "preIc" && <div />}

            {kind === "calls" && (
              <>
                <div className="field span-all"><span className="field-label">Meeting type</span>
                  <ChipGroup label="Meeting type" options={MEETING_TYPES} value={f.meetingType} onChange={(v) => v && set("meetingType", v)} />
                </div>
                <div className="field span-all"><span className="field-label">Outcome <span className="opt faint">— optional</span></span>
                  <ChipGroup label="Outcome" options={CALL_OUTCOMES} value={f.outcome} onChange={(v) => set("outcome", v)} clearable toned />
                </div>
              </>
            )}
            {kind === "ics" && (
              <>
                <div className="field span-all"><span className="field-label">IC type</span>
                  <ChipGroup label="IC type" options={IC_TYPES} value={f.icType} onChange={(v) => v && set("icType", v)} />
                </div>
                <div className="field span-all"><span className="field-label">Decision / status <span className="opt faint">— optional</span></span>
                  <ChipGroup label="Decision" options={IC_DECISIONS} value={f.decision} onChange={(v) => set("decision", v)} clearable toned />
                </div>
              </>
            )}
            {kind === "outreach" && (
              <>
                <div className="field span-all"><span className="field-label">Channel</span>
                  <ChipGroup label="Channel" options={OUTREACH_CHANNELS} value={f.channel} onChange={(v) => v && set("channel", v)} />
                </div>
                <div className="field span-all"><span className="field-label">Status</span>
                  <ChipGroup label="Status" options={OUTREACH_STATUSES} value={f.outreachStatus} onChange={(v) => v && set("outreachStatus", v)} toned />
                </div>
              </>
            )}
            {(kind === "preIc" || kind === "postIc") && (
              <>
                <div className="field span-all"><span className="field-label">Status</span>
                  <ChipGroup label="Status" options={NOTE_STATUSES} value={f.noteStatus} onChange={(v) => v && set("noteStatus", v)} toned />
                </div>
                {docField}
              </>
            )}
            {(kind === "calls" || kind === "ics") && timeField}
            {notesField(kind === "outreach" ? "Short note" : "Notes")}
            {kind !== "preIc" && kind !== "postIc" && deckField}
          </>
        )}
      </div>
      <div className="editor-foot">
        <span className="editor-hint desktop-only">Enter to {isEdit ? "save" : "add"} · {isEdit ? "" : "⌘/Ctrl+Enter to add another · "}Esc to cancel</span>
        <div className="row" style={{ marginLeft: "auto" }}>
          <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
          {!isEdit && <button type="button" className="btn" onClick={() => submit(true)}><Icon name="plus" size={14} />Add another</button>}
          <button type="button" className="btn primary" onClick={() => submit(false)}>{isEdit ? "Save changes" : `Add ${KIND_META[kind].singular.toLowerCase()}`}</button>
        </div>
      </div>
    </div>
  );
}
