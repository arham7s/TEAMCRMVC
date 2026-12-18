import { useMemo, useRef, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { EditCell } from "./IdeasPage";
import { DealsSentCell } from "./DealsSent";
import type { ICMember } from "./types";
import { writeXlsx } from "./xlsxWrite";
import { saveFile } from "../lib/download";
import { normName, uid } from "../lib/text";
import { todayISO } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { EmptyState, Modal } from "../ui/primitives";
import { MoreMenu } from "../ui/MoreMenu";
import { linkedinUrl } from "../logic/prospects";

/**
 * IC members — the people the team reaches out to for IC: name, firm, role, email,
 * contact number, LinkedIn, focus and notes. Shared with the whole team; edit any cell in
 * place, import the Excel you use today, copy emails for a mail-out, export back to Excel.
 */
type Key = Exclude<keyof ICMember, "id" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy">;
const COLS: { key: Key; label: string; width: number; long?: boolean }[] = [
  { key: "name", label: "Name", width: 170 },
  { key: "firm", label: "Firm", width: 150 },
  { key: "role", label: "Role", width: 140 },
  { key: "email", label: "Email", width: 210 },
  { key: "phone", label: "Contact", width: 140 },
  { key: "linkedin", label: "LinkedIn", width: 170 },
  { key: "focus", label: "Focus / sectors", width: 170 },
  { key: "notes", label: "Notes", width: 240, long: true },
];
const HEAD: Record<string, Key> = {
  name: "name", fullname: "name", membername: "name", icmember: "name", icmembers: "name", investor: "name",
  firm: "firm", company: "firm", organisation: "firm", organization: "firm", fund: "firm",
  role: "role", designation: "role", title: "role", position: "role",
  email: "email", emailid: "email", mail: "email", emailaddress: "email",
  phone: "phone", contact: "phone", contactno: "phone", contactnumber: "phone", mobile: "phone", mobileno: "phone", phoneno: "phone", number: "phone",
  linkedin: "linkedin", linkedinprofile: "linkedin", linkedinurl: "linkedin",
  focus: "focus", sector: "focus", sectors: "focus", focussectors: "focus", focusarea: "focus",
  notes: "notes", note: "notes", comments: "notes", remarks: "notes", comment: "notes",
};

export function ICMembersPage() {
  const { data, upsertICMembers, deleteICMembers } = useData();
  const ui = useUI();
  const team = useTeam();
  const [q, setQ] = useState("");
  const [preview, setPreview] = useState<ICMember[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const all = useMemo(() => Object.values(data.icMembers ?? {}).sort((a, b) => a.name.localeCompare(b.name)), [data.icMembers]);
  const ql = q.trim().toLowerCase();
  const rows = ql ? all.filter((m) => COLS.some((c) => (m[c.key] ?? "").toLowerCase().includes(ql))) : all;
  // CHANGED: how many deals each IC member was sent (from the IC page outreach log).
  const sentTo = useMemo(() => {
    const m = new Map<string, { sent: number; replied: number; yes: number; names: string[] }>();
    for (const c of Object.values(data.companies)) for (const [id, v] of Object.entries(c.ic?.outreach ?? {})) {
      if (!v) continue; const x = m.get(id) ?? { sent: 0, replied: 0, yes: 0, names: [] };
      x.sent++; if (v.reply) x.replied++; if (v.reply === "yes") x.yes++; x.names.push(c.name); m.set(id, x);
    }
    return m;
  }, [data.companies]);
  const now = () => new Date().toISOString();

  const save = (m: ICMember, key: Key, v: string) => upsertICMembers([{ ...m, [key]: v, updatedAt: now() }]).catch((e) => ui.toast(String((e as Error).message ?? e)));
  const add = async () => {
    const m: ICMember = { id: uid("icm"), name: "New IC member", createdAt: now(), updatedAt: now() };
    await upsertICMembers([m]);
    setQ("");
    setTimeout(() => (document.querySelector(`[data-icm="${m.id}"] .ic-startup`) as HTMLElement | null)?.click(), 60);
  };
  const remove = async (m: ICMember) => {
    await deleteICMembers([m.id]);
    ui.toast(`Removed ${m.name}`, { action: { label: "Undo", run: () => void upsertICMembers([m]) } });
  };
  const copyEmails = async () => {
    const emails = rows.map((m) => m.email?.trim()).filter(Boolean).join(", ");
    if (!emails) return ui.toast("No emails to copy");
    try { await navigator.clipboard.writeText(emails); ui.toast(`${emails.split(", ").length} emails copied`); } catch { ui.toast("Couldn't copy"); }
  };
  const exportXlsx = async () => {
    const bytes = await writeXlsx([{ name: "IC members", widths: COLS.map((c) => Math.round(c.width / 7)), rows: [COLS.map((c) => c.label), ...all.map((m) => COLS.map((c) => m[c.key] ?? ""))] }]);
    if ((await saveFile(`IC members ${todayISO()}.xlsx`, bytes.slice().buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) === "saved") ui.toast("IC members exported");
  };
  const readFile = async (f: File) => {
    try {
      const office = await import("../ui/preview/office");
      const sheets = /\.(csv|tsv|txt)$/i.test(f.name) ? office.readDelimited(await f.text(), f.name) : await office.readXlsx(new Uint8Array(await f.arrayBuffer()), 20000);
      const out: ICMember[] = [];
      const known = new Set(all.map((m) => normName(m.name)));
      for (const sh of sheets) {
        const hi = sh.rows.slice(0, 8).findIndex((r) => r.some((c) => HEAD[(c ?? "").toLowerCase().replace(/[^a-z]/g, "")] === "name"));
        if (hi < 0) continue;
        const keys = sh.rows[hi].map((c) => HEAD[(c ?? "").toLowerCase().replace(/[^a-z]/g, "")] ?? null);
        for (const r of sh.rows.slice(hi + 1)) {
          const m: Partial<ICMember> = {};
          keys.forEach((k, i) => { const v = (r[i] ?? "").trim(); if (k && v) m[k] = m[k] ? `${m[k]}; ${v}` : v; });
          if (!m.name || known.has(normName(m.name))) continue;
          known.add(normName(m.name));
          out.push({ ...m, name: m.name, id: uid("icm"), createdAt: now(), updatedAt: now() } as ICMember);
        }
      }
      if (!out.length) { ui.toast("No new IC members found — the sheet needs a “Name” column"); return; }
      setPreview(out);
    } catch (e) { ui.toast(`Couldn't read that file: ${(e as Error).message ?? e}`); }
  };

  return (
    <div className="icm-page">
      <div className="page-head">
        <div><h1>IC members</h1><p className="sub">{all.length} {all.length === 1 ? "person" : "people"} the team reaches out to for IC. Shared with the whole team.</p></div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={!team.canEdit}><Icon name="upload" size={14} />Import Excel</button>
          <input ref={fileRef} type="file" hidden accept=".xlsx,.csv,.tsv" aria-label="Choose an IC members file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void readFile(f); }} />
          <button className="btn" onClick={() => void exportXlsx()} disabled={!all.length}><Icon name="download" size={14} />Export Excel</button>
          <button className="btn primary" onClick={() => void add()} disabled={!team.canEdit}><Icon name="plus" size={14} />Add IC member</button>
        </div>
      </div>
      {all.length === 0 ? (
        <EmptyState icon="user" title="No IC members yet" action={<div className="row" style={{ gap: 8, justifyContent: "center" }}><button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" size={14} />Import your Excel</button><button className="btn" onClick={() => void add()}>Add one</button></div>}>
          Import the Excel you use to reach IC members (it needs a Name column; Email, Contact, LinkedIn, Firm and Role are picked up too), or add people one by one.
        </EmptyState>
      ) : (
        <>
          <div className="ideas-bar">
            <label className="ideas-search"><Icon name="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, firm, email, focus…" aria-label="Search IC members" /></label>
            <button className="btn sm" onClick={() => void copyEmails()}><Icon name="copy" size={13} />Copy {ql ? "these" : "all"} emails</button>
          </div>
          <div className="ideas-grid-wrap card">
            <table className="ideas-grid">
              <thead><tr>{COLS.map((c, i) => [<th key={c.key} style={{ minWidth: c.width }}>{c.label}</th>, i === 0 && <th key="ds" style={{ minWidth: 380 }}>Deals sent</th>])}<th className="ig-act" /></tr></thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id} data-icm={m.id}>
                    {COLS.map((c, i) => [
                      <td key={c.key} className={c.key === "name" ? "ic-startup-td" : undefined}>
                        <EditCell value={m[c.key]} kind={c.long ? "long" : "text"} readOnly={!team.canEdit} cls={c.key === "name" ? "ic-startup" : undefined} onSave={(v) => void save(m, c.key, v)} />
                      </td>,
                      // CHANGED: Deals sent sits right after the name so it's visible without scrolling.
                      i === 0 && <td key="ds" className="icm-sent"><DealsSentCell memberId={m.id} />{(() => { const x = sentTo.get(m.id); return x ? <div className="faint icm-count">{x.sent} sent · {x.replied} replied{x.yes ? ` · ${x.yes} interested` : ""}</div> : null; })()}</td>,
                    ])}
                    <td className="ig-act">
                      <div className="row" style={{ gap: 2, justifyContent: "flex-end" }}>
                        {m.email && <a className="icon-btn" href={`mailto:${m.email}`} title={`Email ${m.email}`} aria-label={`Email ${m.name}`}><Icon name="mail" size={14} /></a>}
                        {m.linkedin && <a className="icon-btn" href={linkedinUrl(m.linkedin)} target="_blank" rel="noreferrer" title="LinkedIn" aria-label={`${m.name} on LinkedIn`}><Icon name="link" size={14} /></a>}
                        <MoreMenu label={`Actions for ${m.name}`} items={[
                          ...(m.email ? [{ label: "Copy email", icon: "copy", onClick: () => void navigator.clipboard.writeText(m.email!).then(() => ui.toast("Email copied")).catch(() => undefined) }] : []),
                          ...(m.phone ? [{ label: "Copy contact number", icon: "copy", onClick: () => void navigator.clipboard.writeText(m.phone!).then(() => ui.toast("Number copied")).catch(() => undefined) }] : []),
                          { label: "Remove", icon: "trash", danger: true, onClick: () => void remove(m) },
                        ]} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <div className="empty" style={{ padding: 22 }}><p>No one matches “{q}”.</p></div>}
          </div>
        </>
      )}
      {preview && (
        <Modal title="Import IC members" onClose={() => setPreview(null)} wide footer={<><button className="btn" onClick={() => setPreview(null)}>Cancel</button><button className="btn primary" onClick={async () => { await upsertICMembers(preview); ui.toast(`${preview.length} IC members added`, { action: { label: "Undo", run: () => void deleteICMembers(preview.map((m) => m.id)) } }); setPreview(null); }}>Add {preview.length}</button></>}>
          <p className="muted" style={{ marginBottom: 10 }}>Found {preview.length} new {preview.length === 1 ? "person" : "people"}. Anyone already in the list (same name) is skipped.</p>
          <div className="import-preview">
            <table className="tbl"><thead><tr><th>Name</th><th>Firm</th><th>Email</th><th>Contact</th><th>LinkedIn</th></tr></thead>
              <tbody>{preview.slice(0, 80).map((m) => <tr key={m.id}><td><b>{m.name}</b></td><td>{m.firm ?? ""}</td><td>{m.email ?? ""}</td><td>{m.phone ?? ""}</td><td>{m.linkedin ? "✓" : ""}</td></tr>)}</tbody>
            </table>
          </div>
        </Modal>
      )}
    </div>
  );
}
