/** CHANGED: Founder directory — every founder you've met or listed, across all their companies. */
import { useMemo, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { founderDirectory, type Founder } from "../logic/deals";
import { STAGE_LABEL } from "../domain/pipeline";
import { companyTimeline } from "../logic/selectors";
import { formatDayMonth } from "../lib/dates";
import { matchScore } from "../lib/text";
import { linkedinUrl } from "../logic/prospects";
import { CompanyAvatar, EmptyState, useEscape } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import { FounderBriefButton } from "../ui/FounderBrief";
import { EditCell } from "../team/IdeasPage";
import type { FounderContact } from "../team/types";

export function FoundersPage() {
  const { data, upsertFounderContact } = useData();
  const ui = useUI();
  const all = useMemo(() => founderDirectory(data), [data]);
  // CHANGED (Deal Desk): type a founder's email, phone or LinkedIn straight into the list.
  const saveContact = (f: Founder, p: Partial<FounderContact>) =>
    upsertFounderContact({ ...(data.founderContacts?.[f.key] ?? { key: f.key }), email: f.email ?? "", phone: f.phone ?? "", linkedin: f.linkedin ?? "", ...data.founderContacts?.[f.key], ...p, key: f.key, updatedAt: new Date().toISOString() })
      .then(() => ui.toast(`Saved for ${f.name}`)).catch((e) => ui.toast(String((e as Error).message ?? e)));
  const [q, setQ] = useState(ui.route.q ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const list = q.trim()
    ? all.filter((f) => matchScore(f.name, q) || f.companies.some((c) => matchScore(c.company.name, q)) || f.prospectOnly.some((p) => matchScore(p, q)) || matchScore(f.email ?? "", q))
    : all;
  const sel = all.find((f) => f.key === open);
  const repeat = all.filter((f) => f.companies.length + f.prospectOnly.length > 1).length;
  return (
    <div>
      <div className="page-head">
        <div><h1>Founders</h1><div className="sub">{all.length} founders from your companies and outreach sheet{repeat ? ` · ${repeat} linked to more than one company` : ""}.</div></div>
      </div>
      <div style={{ position: "relative", maxWidth: 420, marginBottom: 16 }}>
        <span style={{ position: "absolute", left: 12, top: 11, color: "var(--text-3)" }}><Icon name="search" /></span>
        <input className="input" style={{ paddingLeft: 36 }} placeholder="Search founders, companies or emails" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search founders" />
      </div>
      {all.length === 0 ? (
        <div className="card"><EmptyState icon="user" title="No founders yet">Add a founder’s name on a company (Edit details) or on the Outreach Sheet and they show up here.</EmptyState></div>
      ) : list.length === 0 ? (
        <div className="card"><EmptyState icon="search" title="No matches" /></div>
      ) : (
        <div className="card table-card">
          <table className="data-table">
            <thead><tr><th>Founder</th><th>Companies</th><th>Email</th><th className="hide-sm">Contact</th><th className="hide-sm">LinkedIn</th></tr></thead>
            <tbody>
              {list.map((f) => (
                <tr key={f.key} tabIndex={0} onClick={() => setOpen(f.key)} onKeyDown={(e) => { if (e.key === "Enter") setOpen(f.key); }}>
                  <td><div className="row" style={{ gap: 9 }}><span className="avatar sm founder-av">{f.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span><b>{f.name}</b>{f.companies.length + f.prospectOnly.length > 1 && <span className="pill info">{f.companies.length + f.prospectOnly.length} companies</span>}</div></td>
                  <td><div className="fd-cos">{f.companies.map((c) => <span key={c.company.id} className={`fd-co st-${c.stage}`}><span className="sw" />{c.company.name}<span className="faint"> · {STAGE_LABEL[c.stage]}</span></span>)}{f.prospectOnly.map((p) => <span key={p} className="fd-co prospect">{p}<span className="faint"> · outreach sheet</span></span>)}</div></td>
                  <td className="fd-edit" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><EditCell value={f.email} kind="text" onSave={(v) => void saveContact(f, { email: v })} /></td>
                  <td className="fd-edit hide-sm" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><EditCell value={f.phone} kind="text" onSave={(v) => void saveContact(f, { phone: v })} /></td>
                  <td className="fd-edit hide-sm" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><EditCell value={f.linkedin} kind="text" onSave={(v) => void saveContact(f, { linkedin: v })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sel && <FounderDrawer f={sel} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FounderDrawer({ f, onClose }: { f: Founder; onClose: () => void }) {
  const { data } = useData();
  const ui = useUI();
  useEscape(onClose);
  const go = (r: Parameters<typeof ui.navigate>[0]) => { onClose(); ui.navigate(r); };
  const tl = useMemo(() => f.companies.flatMap((c) => companyTimeline(data, c.company.id).map((e) => ({ ...e, co: c.company.name }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12), [data, f]);
  return (
    <div className="overlay right" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer preview" role="dialog" aria-modal="true" aria-label={`${f.name}`}>
        <div className="drawer-head">
          <div className="row" style={{ minWidth: 0 }}>
            <span className="avatar founder-av">{f.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>
            <div style={{ minWidth: 0 }}><h2>{f.name}</h2><div className="faint" style={{ fontSize: 12.5 }}>{f.companies.length + f.prospectOnly.length} {f.companies.length + f.prospectOnly.length === 1 ? "company" : "companies"}</div></div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="drawer-body stack lg">
          <ContactEditor f={f} />
          {(f.email || f.phone || f.linkedin) && (
            <section className="stack sm" style={{ fontSize: 13 }}>
              {f.email && <a href={`mailto:${f.email}`} className="row" style={{ gap: 8 }}><Icon name="mail" size={14} />{f.email}</a>}
              {f.phone && <a href={`tel:${f.phone}`} className="row" style={{ gap: 8 }}><Icon name="calls" size={14} />{f.phone}</a>}
              {f.linkedin && <a href={linkedinUrl(f.linkedin)} target="_blank" rel="noreferrer noopener" className="row" style={{ gap: 8 }}><Icon name="link" size={14} />LinkedIn</a>}
            </section>
          )}
          <section>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Companies</div>
            <div className="stack sm">
              {f.companies.map((c) => (
                <div key={c.company.id} className="fd-row">
                  <CompanyAvatar name={c.company.name} size="sm" />
                  <div style={{ flex: 1, minWidth: 0 }}><b>{c.company.name}</b><div className="faint" style={{ fontSize: 12 }}>{STAGE_LABEL[c.stage]}{c.company.sector ? ` · ${c.company.sector}` : ""}{c.last ? ` · last ${formatDayMonth(c.last.date)}` : ""}</div></div>
                  <FounderBriefButton companyId={c.company.id} small />
                  <button className="btn sm ghost" onClick={() => go({ page: "company", companyId: c.company.id })}>Open<Icon name="right" size={13} /></button>
                </div>
              ))}
              {f.prospectOnly.map((p) => (
                <div key={p} className="fd-row"><CompanyAvatar name={p} size="sm" /><div style={{ flex: 1 }}><b>{p}</b><div className="faint" style={{ fontSize: 12 }}>On the Outreach Sheet</div></div>
                  <button className="btn sm ghost" onClick={() => go({ page: "prospects" })}>Sheet<Icon name="right" size={13} /></button></div>
              ))}
            </div>
          </section>
          {tl.length > 0 && (
            <section>
              <div className="eyebrow" style={{ marginBottom: 8 }}>History with {f.name.split(" ")[0]}</div>
              {tl.map((e) => <div key={e.key + e.co} className="pcb-item"><span className="faint num">{formatDayMonth(e.date)}</span><span>{e.headline}{f.companies.length > 1 ? <span className="faint"> · {e.co}</span> : null}</span></div>)}
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}

/** CHANGED (Deal Desk): edit a founder's email, phone and LinkedIn by hand. */
function ContactEditor({ f }: { f: Founder }) {
  const { data, upsertFounderContact } = useData();
  const ui = useUI();
  const [email, setEmail] = useState(f.email ?? "");
  const [phone, setPhone] = useState(f.phone ?? "");
  const [li, setLi] = useState(f.linkedin ?? "");
  const dirty = email !== (f.email ?? "") || phone !== (f.phone ?? "") || li !== (f.linkedin ?? "");
  const save = async () => {
    await upsertFounderContact({ ...data.founderContacts?.[f.key], key: f.key, email: email.trim(), phone: phone.trim(), linkedin: li.trim(), updatedAt: new Date().toISOString() });
    ui.toast("Contact saved");
  };
  return (
    <section className="fd-contact">
      <label className="field"><span className="field-label">Email</span><input className="input sm" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="founder@company.com" /></label>
      <label className="field"><span className="field-label">Contact number</span><input className="input sm" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 …" /></label>
      <label className="field"><span className="field-label">LinkedIn</span><input className="input sm" value={li} onChange={(e) => setLi(e.target.value)} placeholder="linkedin.com/in/…" /></label>
      {dirty && <button className="btn primary sm" onClick={() => void save()}>Save contact</button>}
    </section>
  );
}
