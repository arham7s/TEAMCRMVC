import { useMemo, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { digest } from "./insights";
import { STAGE_LABEL } from "../domain/pipeline";
import { Icon } from "../ui/Icon";

/**
 * "Since you were last here" — new sourcing by others, deals that moved, mentions,
 * companies a teammate is now reaching out to, and your items due today. Dismissing it
 * marks everything as seen (per person, on this device).
 */
export function DailyDigest() {
  const { data } = useData();
  const ui = useUI();
  const team = useTeam();
  const key = `dealdesk.digestSeen.${team.me.id}`;
  const [since, setSince] = useState(() => { try { return localStorage.getItem(key) ?? new Date(Date.now() - 864e5).toISOString(); } catch { return new Date(Date.now() - 864e5).toISOString(); } });
  const g = useMemo(() => digest(data, team.me.id, team.me.name, since), [data, team.me.id, team.me.name, since]);
  if (g.empty) return null;
  const done = () => { const now = new Date().toISOString(); try { localStorage.setItem(key, now); } catch { /* ignore */ } setSince(now); };
  return (
    <section className="card digest" aria-label="Since you were last here">
      <div className="digest-head"><Icon name="sun" size={16} /><h2>Since you were last here</h2><button className="btn ghost sm" onClick={done}>Got it</button></div>
      <ul>
        {g.sourced > 0 && <li><button className="linklike" onClick={() => ui.navigate({ page: "teamfeed" })}><b>{g.sourced}</b> {g.sourced === 1 ? "startup" : "startups"} logged by teammates</button>{g.names.length ? <span className="faint"> — {g.names.slice(0, 5).join(", ")}{g.names.length > 5 ? "…" : ""}</span> : null}</li>}
        {g.claimsByOthers.map((c) => <li key={c.key}><b>{team.nameOf(c.by)}</b> is reaching out to <button className="linklike" onClick={() => ui.navigate({ page: "sourcing", q: c.name, nonce: Date.now() })}>{c.name}</button></li>)}
        {g.moved.slice(0, 6).map((m, i) => <li key={i}><button className="linklike" onClick={() => ui.navigate({ page: "company", companyId: m.c.id })}>{m.c.name}</button> moved to <b>{STAGE_LABEL[m.stage]}</b></li>)}
        {g.mentions.map((c) => <li key={c.id}><b>{team.nameOf(c.createdBy)}</b> mentioned you on <button className="linklike" onClick={() => ui.navigate({ page: "company", companyId: c.companyId, tab: "comments" })}>{data.companies[c.companyId]?.name ?? "a deal"}</button></li>)}
        {g.due.length > 0 && <li><button className="linklike" onClick={() => ui.navigate({ page: "reminders" })}><b>{g.due.length}</b> {g.due.length === 1 ? "action item is" : "action items are"} due</button><span className="faint"> — {g.due.slice(0, 3).map((r) => r.text).join("; ")}</span></li>}
      </ul>
    </section>
  );
}
