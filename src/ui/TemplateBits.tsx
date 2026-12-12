import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { LibTemplate, Outreach } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { KNOWN_VARS, TEMPLATE_CATEGORIES, blanksIn, channelFor, fillLib, splitSubject, varsFor, varsIn } from "../logic/libTemplates";
import { findCompanyByName, recentCompanies } from "../logic/selectors";
import { todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { CompanyInput } from "./CompanyInput";
import { Field, Modal } from "./primitives";
import { Icon } from "./Icon";

/**
 * CHANGED: Templates — fill a template for a company (placeholders auto-filled), then copy,
 * open in Gmail, save as a note or log it as outreach. Plus the template editor and a picker.
 */

/** Highlight {{placeholders}} and [spots to fill] in a preview. */
export function TemplateText({ text, clamp }: { text: string; clamp?: boolean }) {
  const parts = text.split(/(\{\{\s*[\w-]+\s*\}\}|\[[^\]\n]{2,80}\])/g);
  return (
    <div className={`tpl-text ${clamp ? "clamp" : ""}`}>
      {parts.map((p, i) => /^\{\{/.test(p) ? <span key={i} className="tpl-var">{p.replace(/[{}\s]/g, "")}</span> : /^\[/.test(p) ? <mark key={i} className="tpl-blank">{p}</mark> : <Fragment key={i}>{p}</Fragment>)}
    </div>
  );
}

export function UseTemplateModal({ t, company: initialCompany = "", onClose }: { t: LibTemplate; company?: string; onClose: () => void }) {
  const { data, upsertNote, appendToLog } = useData();
  const ui = useUI();
  const [company, setCompany] = useState(initialCompany);
  const auto = useMemo(() => varsFor(data, company), [data, company]);
  const needed = useMemo(() => varsIn(t.body), [t.body]);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(needed.map((k) => [k, auto[k] ?? ""]))); // CHANGED: pre-filled on first paint
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  // Auto-filled values follow the company until you type over them.
  useEffect(() => { setVals((v) => { const n = { ...v }; for (const k of needed) if (!touched[k]) n[k] = auto[k] ?? ""; return n; }); }, [auto, needed]); // eslint-disable-line react-hooks/exhaustive-deps
  const filled = useMemo(() => fillLib(t.body, vals), [t.body, vals]);
  const [text, setText] = useState(filled);
  const [edited, setEdited] = useState(false);
  useEffect(() => { if (!edited) setText(filled); }, [filled, edited]);
  const blanks = blanksIn(text);
  const missing = varsIn(text);
  const co = company.trim() ? findCompanyByName(data, company) : undefined;
  const channel = channelFor(t);
  const { subject, body } = splitSubject(text);
  const companies = useMemo(() => Object.values(data.companies), [data.companies]);
  const recent = useMemo(() => recentCompanies(data, 6), [data]);
  const box = useRef<HTMLTextAreaElement>(null);

  const copy = async () => { try { await navigator.clipboard.writeText(text); ui.toast("Copied — paste it anywhere"); } catch { ui.toast("Select the text and copy it"); } };
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1${vals.email || auto.email ? `&to=${encodeURIComponent(vals.email || auto.email)}` : ""}&su=${encodeURIComponent(subject ?? "")}&body=${encodeURIComponent(body)}`;
  const saveNote = async () => {
    const now = new Date().toISOString();
    await upsertNote({ id: uid("n"), title: `${t.title}${co ? ` — ${co.name}` : company.trim() ? ` — ${company.trim()}` : ""}`, text, companyIds: co ? [co.id] : undefined, createdAt: now, updatedAt: now });
    ui.toast("Saved to Notes", { action: { label: "Open", run: () => ui.navigate({ page: "notes" }) } });
  };
  const logOutreach = async () => {
    if (!company.trim()) { ui.toast("Pick a company first"); return; }
    const now = new Date().toISOString();
    const existing = findCompanyByName(data, company);
    const newCo = existing ? [] : [{ id: uid("c"), name: company.trim(), createdAt: now, updatedAt: now }];
    const cid = existing?.id ?? newCo[0].id;
    const entry: Outreach = { id: uid("e"), companyId: cid, channel: channel === "other" ? "email" : channel, status: "sent", notes: `${t.title} template`, createdAt: now, updatedAt: now };
    await appendToLog(todayISO(), (l) => ({ ...l, outreach: [...l.outreach, entry] }), newCo);
    ui.toast(`Logged outreach to ${existing?.name ?? company.trim()} for today`);
  };
  const nextBlank = () => {
    const el = box.current; if (!el) return;
    const from = el.selectionEnd ?? 0;
    const re = /\[[^\]\n]{2,80}\]/g; re.lastIndex = from;
    let m = re.exec(text); if (!m) { re.lastIndex = 0; m = re.exec(text); }
    if (m) { el.focus(); el.setSelectionRange(m.index, m.index + m[0].length); }
  };

  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><Icon name="sheet" size={16} />{t.title}</span>} onClose={onClose} footer={<>
      {t.category === "Outreach" && <button className="btn ghost" onClick={() => void logOutreach()} disabled={!company.trim()} title="Add an outreach entry to today’s log"><Icon name="outreach" size={14} />Log outreach</button>}
      <button className="btn ghost" onClick={() => void saveNote()}><Icon name="edit" size={14} />Save as note</button>
      <span style={{ flex: 1 }} />
      {(channel === "email" || subject) && <a className="btn" href={gmail} target="_blank" rel="noreferrer noopener"><Icon name="mail" size={14} />Open in Gmail</a>}
      <button className="btn primary" onClick={() => void copy()}><Icon name="copy" size={14} />Copy</button>
    </>}>
      <div className="tpl-use">
        <div className="tpl-use-side">
          <Field label="Company" optional htmlFor="tpl-co">
            <CompanyInput id="tpl-co" value={company} onChange={setCompany} companies={companies} recent={recent} placeholder="Pick a company to fill in" autoFocus={!initialCompany} />
          </Field>
          {needed.filter((k) => k !== "company").map((k) => (
            <Field key={k} label={KNOWN_VARS[k] ?? k.replace(/[-_]/g, " ")} htmlFor={`tpl-v-${k}`}>
              <input id={`tpl-v-${k}`} className="input sm" value={vals[k] ?? ""} onChange={(e) => { setTouched((x) => ({ ...x, [k]: true })); setVals((v) => ({ ...v, [k]: e.target.value })); }} placeholder={KNOWN_VARS[k] ? "Not on file — type it" : "Fill in"} />
            </Field>
          ))}
        </div>
        <div className="tpl-use-main">
          <div className="tpl-use-head">
            <span className="field-label" style={{ margin: 0 }}>Ready to use</span>
            {blanks.length > 0 && <button type="button" className="tpl-blanks" onClick={nextBlank} title="Jump to the next [spot] to write"><Icon name="edit" size={12} />{blanks.length} {blanks.length === 1 ? "spot" : "spots"} to write</button>}
            {missing.length > 0 && <span className="tpl-missing">{missing.length} not filled</span>}
            {edited && <button type="button" className="linklike" style={{ marginLeft: "auto", fontSize: 12 }} onClick={() => { setEdited(false); setText(filled); }}>Reset to template</button>}
          </div>
          <textarea ref={box} className="textarea tpl-out" value={text} onChange={(e) => { setEdited(true); setText(e.target.value); }} aria-label="Filled template" />
        </div>
      </div>
    </Modal>
  );
}

export function EditTemplateModal({ t, onClose }: { t?: LibTemplate; onClose: () => void }) {
  const { data, upsertTemplate, deleteTemplate } = useData();
  const ui = useUI();
  const [title, setTitle] = useState(t?.title ?? "");
  const [category, setCategory] = useState(t?.category ?? "Outreach");
  const [body, setBody] = useState(t?.body ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const cats = useMemo(() => [...new Set([...TEMPLATE_CATEGORIES, ...Object.values(data.libTemplates ?? {}).map((x) => x.category)])], [data.libTemplates]);
  const insert = (s: string) => {
    const el = box.current; if (!el) { setBody((b) => b + s); return; }
    el.focus();
    el.setRangeText(s, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, "end");
    setBody(el.value);
  };
  const save = async () => {
    if (!title.trim() || !body.trim()) return;
    const now = new Date().toISOString();
    await upsertTemplate({ id: t?.id ?? uid("tp"), title: title.trim(), category: category.trim() || "Other", body, createdAt: t?.createdAt ?? now, updatedAt: now });
    onClose();
    ui.toast(t ? "Template saved" : "Template added");
  };
  const remove = async () => {
    if (!t) return;
    await deleteTemplate(t.id);
    onClose();
    ui.toast("Template deleted", { action: { label: "Undo", run: () => void upsertTemplate(t) } });
  };
  return (
    <Modal wide title={t ? "Edit template" : "New template"} onClose={onClose} footer={<>
      {t && <button className="btn ghost danger" onClick={() => void remove()}><Icon name="trash" size={14} />Delete</button>}
      <span style={{ flex: 1 }} />
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!title.trim() || !body.trim()} onClick={() => void save()}>{t ? "Save" : "Add template"}</button>
    </>}>
      <div className="grid-2">
        <Field label="Title" htmlFor="tpl-title"><input id="tpl-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Intro after demo day" autoFocus /></Field>
        <Field label="Category" htmlFor="tpl-cat">
          <input id="tpl-cat" className="input" list="tpl-cats" value={category} onChange={(e) => setCategory(e.target.value)} />
          <datalist id="tpl-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
      </div>
      <Field label="Template" htmlFor="tpl-body">
        <div className="tpl-insert">
          <span className="faint">Insert:</span>
          {Object.entries(KNOWN_VARS).map(([k, l]) => <button key={k} type="button" className="chip" onClick={() => insert(`{{${k}}}`)} title={`Filled with the ${l.toLowerCase()}`}>{l}</button>)}
          <button type="button" className="chip" onClick={() => insert("[write here]")}>[ spot to write ]</button>
        </div>
        <textarea ref={box} id="tpl-body" className="textarea tpl-edit" value={body} onChange={(e) => setBody(e.target.value)} placeholder={"Hi {{founder}},\n\nGreat meeting you at {{event}}…\n\nStart a line with “Subject:” for emails."} />
      </Field>
      <p className="faint" style={{ fontSize: 12, margin: "6px 0 0" }}>{"{{company}}, {{founder}}… are filled from the company you pick. [Square brackets] are highlighted as spots to write yourself. Any other {{name}} becomes a box to fill."}</p>
    </Modal>
  );
}

/** Company page: pick a template, filled for this company. */
export function TemplatePickerButton({ company }: { company: string }) {
  const { data } = useData();
  const [open, setOpen] = useState(false);
  const [use, setUse] = useState<LibTemplate | null>(null);
  const list = Object.values(data.libTemplates ?? {}).sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}><Icon name="sheet" size={14} />Use template</button>
      {open && (
        <Modal title="Use a template" onClose={() => setOpen(false)}>
          {list.length === 0 && <p className="faint">No templates yet — add some on the Templates page.</p>}
          <div className="tpl-pick">
            {list.map((t) => (
              <button key={t.id} className="tpl-pick-row" onClick={() => { setOpen(false); setUse(t); }}>
                <span className="tpl-cat">{t.category}</span><b>{t.title}</b><Icon name="right" size={13} />
              </button>
            ))}
          </div>
        </Modal>
      )}
      {use && <UseTemplateModal t={use} company={company} onClose={() => setUse(null)} />}
    </>
  );
}
