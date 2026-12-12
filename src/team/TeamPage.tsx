import { PersonDot } from "./Person";
import { useMemo, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { ROLE_LABEL, type Member, type Role } from "./types";
import { addDays, todayISO } from "../lib/dates";
import { uid } from "../lib/text";
import { Icon } from "../ui/Icon";
import { IS_WEB } from "../data/web";

/**
 * Team — who's on the Deal Desk and what each person has on: open and overdue action
 * items, calls and outreach this week, ideas replied to and evaluated. Admins add people,
 * set roles and emails (the hosted app matches the Google sign-in email) and reset passwords.
 */
export function TeamPage() {
  // Team counts come from everyone's data (counts only — nobody sees another person's private entries).
  const { teamData: data, upsertMembers } = useData();
  const ui = useUI();
  const team = useTeam();
  const today = todayISO();
  const weekAgo = addDays(today, -6);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const stats = useMemo(() => {
    const out: Record<string, { open: number; late: number; calls: number; outreach: number; ideas: number; comments: number }> = {};
    const s = (id: string) => (out[id] ??= { open: 0, late: 0, calls: 0, outreach: 0, ideas: 0, comments: 0 });
    for (const r of Object.values(data.reminders ?? {})) {
      if (r.done) continue;
      const who = r.assigneeId ?? r.createdBy; if (!who) continue;
      s(who).open++; if (r.due && r.due < today) s(who).late++;
    }
    for (const l of Object.values(data.logs)) if (l.date >= weekAgo) {
      for (const e of l.calls) if (e.createdBy) s(e.createdBy).calls++;
      for (const e of l.outreach) if (e.createdBy) s(e.createdBy).outreach++;
    }
    const byName = Object.fromEntries(team.members.map((m) => [m.name.toLowerCase(), m.id]));
    for (const i of Object.values(data.ideas ?? {})) for (const v of new Set([i.repliedBy, i.evaluatedBy])) { const id = v && byName[v.trim().toLowerCase()]; if (id) s(id).ideas++; }
    for (const c of Object.values(data.comments ?? {})) if (c.createdBy && c.createdAt.slice(0, 10) >= weekAgo) s(c.createdBy).comments++;
    return out;
  }, [data, team.members, today, weekAgo]);

  const save = (m: Member, p: Partial<Member>) => upsertMembers([{ ...m, ...p, updatedAt: new Date().toISOString() }]).then(() => ui.toast("Saved")).catch((e) => ui.toast(String((e as Error).message ?? e)));
  const add = async () => {
    const n = name.trim(); if (!n) return;
    const now = new Date().toISOString();
    await save({ id: uid("m-"), name: n, role: "member", active: true, createdAt: now, updatedAt: now }, {});
    setName(""); setAdding(false);
  };
  const everyone = Object.values(team.all).sort((a, b) => Number(a.active === false) - Number(b.active === false) || a.name.localeCompare(b.name));

  return (
    <div className="team-page">
      <div className="page-head">
        <div><h1>Team</h1><p className="sub">{team.members.length} people on the Deal Desk. Numbers are open action items and the last 7 days.</p></div>
        {team.isAdmin && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add a person</button>}
      </div>
      {adding && (
        <form className="card card-pad row" style={{ gap: 8, marginBottom: 14 }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="New person's name" />
          <button className="btn primary" disabled={!name.trim()}>Add</button><button type="button" className="btn ghost" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      )}
      <div className="team-grid">
        {everyone.map((m) => {
          const st = stats[m.id] ?? { open: 0, late: 0, calls: 0, outreach: 0, ideas: 0, comments: 0 };
          return (
            <section key={m.id} className={`card team-card ${m.active === false ? "inactive" : ""}`}>
              <div className="team-head">
                <PersonDot name={m.name} size={36} />
                <div style={{ minWidth: 0, flex: 1 }}><b>{m.name}{m.id === team.me.id ? " (you)" : ""}</b><div className="faint">{ROLE_LABEL[m.role]}{m.active === false ? " · removed" : ""}{m.email ? ` · ${m.email}` : ""}</div></div>
              </div>
              <div className="team-stats">
                <button onClick={() => ui.navigate({ page: "reminders" })}><b className="num">{st.open}</b><span>open items</span></button>
                <button className={st.late ? "late" : ""} onClick={() => ui.navigate({ page: "reminders" })}><b className="num">{st.late}</b><span>overdue</span></button>
                <div><b className="num">{st.calls}</b><span>calls</span></div>
                <div><b className="num">{st.outreach}</b><span>outreach</span></div>
                <div><b className="num">{st.ideas}</b><span>ideas</span></div>
                <div><b className="num">{st.comments}</b><span>comments</span></div>
              </div>
              {team.isAdmin && (
                <details className="team-admin">
                  <summary>Manage</summary>
                  <div className="stack sm" style={{ marginTop: 8 }}>
                    <label className="field"><span className="field-label">Name</span><input className="input sm" defaultValue={m.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== m.name && void save(m, { name: e.target.value.trim() })} /></label>
                    <label className="field"><span className="field-label">Email {IS_WEB ? "(their Google sign-in)" : "(used when the app is hosted)"}</span><input className="input sm" type="email" defaultValue={m.email ?? ""} placeholder="name@company.com" onBlur={(e) => e.target.value.trim() !== (m.email ?? "") && void save(m, { email: e.target.value.trim() })} /></label>
                    <label className="field"><span className="field-label">Role</span>
                      <select className="select sm" value={m.role} disabled={m.id === team.me.id} onChange={(e) => void save(m, { role: e.target.value as Role })}>
                        {(["admin", "member", "viewer"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select></label>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {!IS_WEB && m.pwHash && <button className="btn sm" onClick={() => void ui.confirm({ title: `Reset ${m.name}'s password?`, body: "They'll set a new one the next time they sign in.", confirmLabel: "Reset" }).then((ok) => { if (ok) void save(m, { pwHash: "", salt: "" }); })}>Reset password</button>}
                      {m.id !== team.me.id && (m.active === false
                        ? <button className="btn sm" onClick={() => void save(m, { active: true })}>Bring back</button>
                        : <button className="btn danger sm" onClick={() => void ui.confirm({ title: `Remove ${m.name}?`, body: "They can't sign in any more. Everything they added stays, with their name on it.", confirmLabel: "Remove", danger: true }).then((ok) => { if (ok) void save(m, { active: false }); })}>Remove</button>)}
                    </div>
                  </div>
                </details>
              )}
            </section>
          );
        })}
      </div>
      {/* CHANGED (Deal Desk): what's shared and what's private, in one place. */}
      <section className="card card-pad privacy-card">
        <h2>Who sees what</h2>
        <div className="privacy-cols">
          <div>
            <h3><Icon name="user" size={14} />Shared with the team</h3>
            <ul>
              <li><b>Sourcing</b>: the whole tracker, so nobody reaches out twice</li>
              <li><b>Ideas</b>, <b>Pipeline</b> and <b>Companies</b></li>
              <li><b>IC</b>: notes, checklist, votes (hidden until you vote)</li>
              <li><b>Evaluations</b> and <b>comments</b> on deals</li>
              <li><b>Action items</b> given to someone (Team tab)</li>
              <li><b>Templates</b> and files attached to a deal</li>
              <li>Notes you mark <b>Shared with team</b></li>
              <li><b>Team</b> page: counts only (open items, calls, outreach)</li>
            </ul>
          </div>
          <div>
            <h3><Icon name="device" size={14} />Only you</h3>
            <ul>
              <li><b>Today</b>, <b>Daily Log</b>, <b>Focus</b> and <b>Calendar</b></li>
              <li><b>Follow-ups</b> and the <b>Outreach Sheet</b></li>
              <li><b>Notes</b> (until you share one) and <b>Brain dump</b></li>
              <li>Your own reminders (Action items → Mine)</li>
              <li><b>Activity</b>, <b>Reports</b>, weekly and monthly summaries</li>
              <li>Files not attached to a deal</li>
            </ul>
          </div>
        </div>
      </section>
      {!IS_WEB && <p className="faint" style={{ fontSize: 12.5, marginTop: 16 }}>In this preview everyone signs in by picking their name and a password. Once the Deal Desk is hosted, sign-in is with each person's Google account, matched by the emails above.</p>}
    </div>
  );
}
