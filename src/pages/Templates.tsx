import { useEffect, useMemo, useRef, useState } from "react";
import type { LibTemplate } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { DEFAULT_LIB, TEMPLATE_CATEGORIES } from "../logic/libTemplates";
import { EditTemplateModal, TemplateText, UseTemplateModal } from "../ui/TemplateBits";
import { MoreMenu } from "../ui/MoreMenu";
import { Icon } from "../ui/Icon";
import { uid } from "../lib/text";

/**
 * CHANGED: Templates — reuse outreach drafts, founder questions and investment notes.
 * Starts with six ready templates (edit or delete them freely).
 */
export function TemplatesPage() {
  const { data, status, upsertTemplate, deleteTemplate } = useData();
  const ready = status === "ready";
  const ui = useUI();
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [use, setUse] = useState<LibTemplate | null>(null);
  const [edit, setEdit] = useState<LibTemplate | "new" | null>(null);
  // First visit: seed the starter templates once (after that, what you keep is what you get).
  const seeded = useRef(false);
  useEffect(() => {
    if (ready && data.libTemplates === undefined && !seeded.current) { seeded.current = true; void upsertTemplate(DEFAULT_LIB); }
  }, [ready, data.libTemplates]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => Object.values(data.libTemplates ?? {}), [data.libTemplates]);
  const cats = useMemo(() => {
    const present = [...new Set(all.map((t) => t.category))];
    return [...TEMPLATE_CATEGORIES.filter((c) => present.includes(c)), ...present.filter((c) => !TEMPLATE_CATEGORIES.includes(c)).sort()];
  }, [all]);
  const order = (c: string) => { const i = TEMPLATE_CATEGORIES.indexOf(c); return i < 0 ? 99 : i; };
  const list = all
    .filter((t) => !cat || t.category === cat)
    .filter((t) => !q.trim() || `${t.title} ${t.body} ${t.category}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => order(a.category) - order(b.category) || a.category.localeCompare(b.category) || a.createdAt.localeCompare(b.createdAt));

  const duplicate = async (t: LibTemplate) => {
    const now = new Date().toISOString();
    const c = { ...t, id: uid("tp"), title: `${t.title} (copy)`, createdAt: now, updatedAt: now };
    await upsertTemplate(c);
    setEdit(c);
  };
  const remove = async (t: LibTemplate) => { await deleteTemplate(t.id); ui.toast("Template deleted", { action: { label: "Undo", run: () => void upsertTemplate(t) } }); };
  const copyRaw = async (t: LibTemplate) => { try { await navigator.clipboard.writeText(t.body); ui.toast("Template copied"); } catch { ui.toast("Couldn’t copy"); } };

  return (
    <div className="tpl-page">
      <div className="page-head">
        <div><h1>Templates</h1><div className="sub">Reuse outreach drafts, founder questions and investment notes. Pick a company and the names fill themselves in.</div></div>
        <button className="btn primary" onClick={() => setEdit("new")}><Icon name="plus" size={14} />Add template</button>
      </div>
      <div className="row wrap" style={{ gap: 10, marginBottom: 16 }}>
        <div className="chips" role="group" aria-label="Filter by category">
          <button className={`chip ${!cat ? "on" : ""}`} onClick={() => setCat(null)}>All <span className="num">{all.length}</span></button>
          {cats.map((c) => <button key={c} className={`chip ${cat === c ? "on" : ""}`} onClick={() => setCat(cat === c ? null : c)}>{c} <span className="num">{all.filter((t) => t.category === c).length}</span></button>)}
        </div>
        <div className="notes-search" style={{ marginLeft: "auto" }}><Icon name="search" size={14} /><input className="input sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" aria-label="Search templates" /></div>
      </div>

      {ready && data.libTemplates !== undefined && list.length === 0 && <p className="faint" style={{ fontSize: 13 }}>{all.length ? "No templates match." : "No templates yet — add your first one."}</p>}
      <div className="tpl-grid">
        {list.map((t) => (
          <article key={t.id} className={`tpl-card c-${t.category.toLowerCase().replace(/[^a-z]/g, "")}`}>
            <div className="tpl-card-top">
              <span className="tpl-cat">{t.category}</span>
              <MoreMenu label={`More actions for ${t.title}`} items={[
                { label: "Duplicate", icon: "copy", onClick: () => void duplicate(t) },
                { label: "Copy raw template", icon: "copy", onClick: () => void copyRaw(t) },
                { label: "Delete", icon: "trash", danger: true, onClick: () => void remove(t) },
              ]} />
            </div>
            <h3 className="tpl-title">{t.title}</h3>
            <TemplateText text={t.body} clamp />
            <div className="tpl-actions">
              <button className="btn" onClick={() => setUse(t)}>Use template</button>
              <button className="btn ghost" onClick={() => setEdit(t)}>Edit</button>
            </div>
          </article>
        ))}
      </div>
      {use && <UseTemplateModal t={use} onClose={() => setUse(null)} />}
      {edit && <EditTemplateModal t={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
