import { useMemo, useState } from "react";
import type { Company } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { PersonDot } from "./Person";
import { WAITING_LABEL, type WaitingOn } from "./types";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/primitives";
import { uid } from "../lib/text";
import { stageOf } from "../domain/pipeline";
import { companyStats } from "../logic/selectors";

/**
 * Deal team bar on a company: who owns the deal, whose move it is, who follows it, and a
 * one-step hand-over that carries a note and tells the new owner.
 */
export function DealTeamBar({ c }: { c: Company }) {
  const { updateCompany, upsertComment } = useData();
  const ui = useUI();
  const team = useTeam();
  const [handing, setHanding] = useState(false);
  const watching = (c.watchers ?? []).includes(team.me.id);
  const save = (p: Partial<Company>) => updateCompany({ ...c, ...p, updatedAt: new Date().toISOString() }).catch((e) => ui.toast(String((e as Error).message ?? e)));
  const toggleWatch = () => {
    const w = new Set(c.watchers ?? []);
    if (watching) w.delete(team.me.id); else w.add(team.me.id);
    void save({ watchers: [...w] });
    ui.toast(watching ? `Stopped following ${c.name}` : `Following ${c.name} — you'll be told about comments, stage moves and IC`);
  };
  return (
    <div className="deal-team">
      <label className="dt-field"><span>Owner</span>
        <select value={c.ownerId ?? ""} disabled={!team.canEdit} onChange={(e) => void save({ ownerId: e.target.value })} aria-label="Deal owner">
          <option value="">No owner</option>{team.members.map((m) => <option key={m.id} value={m.id}>{m.id === team.me.id ? `${m.name} (me)` : m.name}</option>)}
        </select>
      </label>
      <div className="dt-field"><span>Whose move</span>
        <div className="dt-seg" role="group" aria-label="Whose move">
          {(["us", "founder", "ic"] as WaitingOn[]).map((w) => <button key={w} disabled={!team.canEdit} className={c.waitingOn === w ? "on" : ""} aria-pressed={c.waitingOn === w} onClick={() => void save({ waitingOn: c.waitingOn === w ? "" : w })}>{WAITING_LABEL[w]}</button>)}
        </div>
      </div>
      <div className="dt-right">
        {(c.watchers ?? []).length > 0 && <span className="dt-watchers" title={(c.watchers ?? []).map(team.nameOf).join(", ")}>{(c.watchers ?? []).slice(0, 4).map((id) => <PersonDot key={id} name={team.nameOf(id)} size={20} />)}</span>}
        <button className={`btn sm ${watching ? "soft" : ""}`} onClick={toggleWatch}><Icon name="bell" size={13} />{watching ? "Following" : "Follow"}</button>
        {team.canEdit && <button className="btn sm" onClick={() => setHanding(true)}><Icon name="arrow" size={13} />Hand over</button>}
      </div>
      {handing && <HandOver c={c} onClose={() => setHanding(false)} onDone={async (to, note) => {
        const now = new Date().toISOString();
        const watchers = [...new Set([...(c.watchers ?? []), team.me.id, to])];
        await save({ ownerId: to, waitingOn: c.waitingOn || "us", watchers });
        const toName = team.nameOf(to);
        await upsertComment({ id: uid("k"), companyId: c.id, text: `Handed over to @${toName}${note.trim() ? `: ${note.trim()}` : ""}`, mentions: [to], createdAt: now, updatedAt: now });
        setHanding(false);
        ui.toast(`${c.name} handed over to ${toName} — they've been told`);
      }} />}
    </div>
  );
}

function HandOver({ c, onClose, onDone }: { c: Company; onClose: () => void; onDone: (to: string, note: string) => void }) {
  const team = useTeam();
  const others = team.members.filter((m) => m.id !== (c.ownerId || team.me.id));
  const [to, setTo] = useState(others[0]?.id ?? "");
  const [note, setNote] = useState("");
  return (
    <Modal title={`Hand over ${c.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!to} onClick={() => onDone(to, note)}>Hand over</button></>}>
      <div className="stack">
        <label className="field"><span className="field-label">To</span>
          <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>{others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label className="field"><span className="field-label">Where it stands</span>
          <textarea className="textarea" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Intro call done, waiting on MIS; founder prefers WhatsApp" /></label>
        <p className="faint" style={{ fontSize: 12.5 }}>They become the owner, get a notification, and the note is kept in the deal's comments.</p>
      </div>
    </Modal>
  );
}

/** Today: deals you own, grouped by whose move it is. */
export function MyDealsCard() {
  const { data } = useData();
  const ui = useUI();
  const team = useTeam();
  const mine = useMemo(() => {
    const st = companyStats(data);
    return Object.values(data.companies).filter((c) => c.ownerId === team.me.id && !["passed", "invested"].includes(stageOf(c, st[c.id]).stage));
  }, [data, team.me.id]);
  if (!mine.length) return null;
  const groups: { k: string; label: string; list: Company[] }[] = [
    { k: "us", label: "Your move", list: mine.filter((c) => c.waitingOn === "us" || !c.waitingOn) },
    { k: "founder", label: "Waiting on founder", list: mine.filter((c) => c.waitingOn === "founder") },
    { k: "ic", label: "Waiting on IC", list: mine.filter((c) => c.waitingOn === "ic") },
  ];
  return (
    <section className="card card-pad mydeals">
      <h2><Icon name="building" size={15} />My deals <span className="faint num">{mine.length}</span></h2>
      <div className="mydeals-cols">
        {groups.map((g) => (
          <div key={g.k} className={g.k === "us" ? "us" : ""}>
            <h3>{g.label} <span className="num">{g.list.length}</span></h3>
            {g.list.slice(0, 6).map((c) => <button key={c.id} className="linklike mydeal" onClick={() => ui.navigate({ page: "company", companyId: c.id })}>{c.name}</button>)}
            {g.list.length > 6 && <span className="faint">+{g.list.length - 6} more</span>}
            {!g.list.length && <span className="faint">None</span>}
          </div>
        ))}
      </div>
    </section>
  );
}
