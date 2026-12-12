import { PersonDot } from "./Person";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppData } from "../domain/types";
import { useData, useUI, type Route } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { Icon } from "../ui/Icon";
import { todayISO } from "../lib/dates";
import { normName } from "../lib/text";
import { STAGE_LABEL } from "../domain/pipeline";

/**
 * Deal Desk notifications, worked out from the shared data so nothing extra has to be
 * stored: action items given to you, nudges, items you assigned being done, @mentions,
 * deals moving to IC, and your action items falling due.
 */
export interface Notice { key: string; at: string; text: string; who?: string; icon: string; route: Route }

export function noticesFor(d: AppData, me: string, nameOf: (id?: string) => string, today = todayISO()): Notice[] {
  const out: Notice[] = [];
  const co = (id?: string) => (id ? d.companies[id]?.name : undefined);
  for (const r of Object.values(d.reminders ?? {})) {
    const by = r.createdBy;
    if (r.assigneeId === me && by && by !== me) {
      out.push({ key: "as-" + r.id, at: r.createdAt, who: nameOf(by), icon: "bell", text: `${nameOf(by)} gave you an action item: ${r.text}`, route: { page: "reminders" } });
      if (r.nudgedAt && !r.done) out.push({ key: "nu-" + r.id + r.nudgedAt, at: r.nudgedAt, who: nameOf(by), icon: "bell", text: `${nameOf(by)} reminded you: ${r.text}`, route: { page: "reminders" } });
    }
    if (by === me && r.assigneeId && r.assigneeId !== me && r.done && r.doneAt) out.push({ key: "dn-" + r.id, at: r.doneAt, who: nameOf(r.assigneeId), icon: "check", text: `${nameOf(r.assigneeId)} finished: ${r.text}`, route: { page: "reminders" } });
    const mine = r.assigneeId ? r.assigneeId === me : (by ?? me) === me;
    if (mine && !r.done && r.due && r.due <= today) out.push({ key: "du-" + r.id + r.due, at: `${r.due}T${r.time ?? "09:00"}:00`, icon: "clock", text: `${r.due < today ? "Overdue" : "Due today"}: ${r.text}`, route: { page: "reminders" } });
  }
  for (const c of Object.values(d.comments ?? {})) {
    if (c.mentions?.includes(me) && c.createdBy !== me) out.push({ key: "mc-" + c.id, at: c.createdAt, who: nameOf(c.createdBy), icon: "edit", text: `${nameOf(c.createdBy)} mentioned you on ${co(c.companyId) ?? "a deal"}: “${c.text.slice(0, 90)}”`, route: { page: "company", companyId: c.companyId, tab: "comments" } });
  }
  const since = new Date(Date.now() - 21 * 864e5).toISOString();
  for (const c of Object.values(d.companies)) {
    const ic = [...(c.stageLog ?? [])].reverse().find((s) => s.stage === "ic");
    if (ic && ic.at > since && c.updatedBy !== me) out.push({ key: "ic-" + c.id + ic.at, at: ic.at, icon: "ics", text: `${c.name} moved to IC`, route: { page: "ic" } });
    if (c.ic?.decision && c.ic.decidedAt && c.ic.decidedAt > since && c.updatedBy !== me) out.push({ key: "icd-" + c.id, at: c.ic.decidedAt, icon: "ics", text: `IC decision on ${c.name}: ${c.ic.decision}`, route: { page: "ic" } });
  }
  // Following a deal: comments by others, stage moves and IC decisions.
  for (const c of Object.values(d.companies)) {
    if (!(c.watchers ?? []).includes(me)) continue;
    for (const s of c.stageLog ?? []) if (s.at > since && c.updatedBy !== me) out.push({ key: `w-st${c.id}${s.at}`, at: s.at, icon: "pipeline", text: `${c.name} (following) moved to ${STAGE_LABEL[s.stage]}`, route: { page: "company", companyId: c.id } });
  }
  for (const cm of Object.values(d.comments ?? {})) {
    const c = d.companies[cm.companyId];
    if (!c || cm.createdBy === me || cm.mentions?.includes(me) || !(c.watchers ?? []).includes(me)) continue;
    out.push({ key: "w-c" + cm.id, at: cm.createdAt, who: nameOf(cm.createdBy), icon: "edit", text: `${nameOf(cm.createdBy)} commented on ${c.name}: “${cm.text.slice(0, 80)}”`, route: { page: "company", companyId: c.id, tab: "comments" } });
  }
  // Two people logging the same startup within a week: both are told.
  const sheets = d.sourcingSheets ?? {};
  const byName = new Map<string, { by: string; at: string; name: string; sheet: string }[]>();
  for (const r of Object.values(d.sourcing ?? {})) {
    const sh = sheets[r.sheetId]; if (!sh?.roles.startup || !r.createdBy || r.createdAt < since) continue;
    const name = r.cells[sh.roles.startup] ?? ""; const k = normName(name); if (!k) continue;
    const l = byName.get(k) ?? []; l.push({ by: r.createdBy, at: r.createdAt, name, sheet: sh.name }); byName.set(k, l);
  }
  for (const l of byName.values()) {
    const mine = l.filter((x) => x.by === me); const others = l.filter((x) => x.by !== me);
    for (const o of others) for (const m of mine) {
      if (Math.abs(new Date(o.at).getTime() - new Date(m.at).getTime()) > 7 * 864e5) continue;
      out.push({ key: `dup-${o.at}${o.by}${normName(o.name)}`, at: o.at > m.at ? o.at : m.at, who: nameOf(o.by), icon: "flag", text: `${nameOf(o.by)} also logged ${o.name} (${o.sheet}) — agree who takes it`, route: { page: "sourcing", q: o.name, nonce: 1 } });
      break;
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
}

export function NotificationBell() {
  const { data, upsertMembers } = useData();
  const ui = useUI();
  const team = useTeam();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo(() => noticesFor(data, team.me.id, team.nameOf), [data, team]);
  const seen = team.me.seenAt ?? "";
  const unread = list.filter((n) => n.at > seen).length;
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", fn); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fn); window.removeEventListener("keydown", esc); };
  }, [open]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unread) void upsertMembers([{ ...team.me, seenAt: new Date().toISOString() }]).catch(() => undefined);
  };
  return (
    <div className="bell-wrap" ref={box}>
      <button className="icon-btn bordered bell-btn" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} aria-expanded={open} onClick={toggle}>
        <Icon name="bell" />{unread > 0 && <span className="bell-dot num">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="bell-panel card" role="dialog" aria-label="Notifications">
          <div className="bell-head"><b>Notifications</b><span className="faint">{list.length ? `${list.length} recent` : ""}</span></div>
          {list.length === 0 && <div className="empty" style={{ padding: 20 }}><p>Nothing yet. Action items given to you, @mentions and IC moves show up here.</p></div>}
          <div className="bell-list">
            {list.map((n) => (
              <button key={n.key} className={`bell-item ${n.at > seen ? "new" : ""}`} onClick={() => { setOpen(false); ui.navigate(n.route); }}>
                {n.who ? <PersonDot name={n.who} size={24} /> : <span className="pi-icon"><Icon name={n.icon} size={14} /></span>}
                <span className="bell-text">{n.text}<span className="faint">{fmtAgo(n.at)}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function fmtAgo(at: string): string {
  const ms = Date.now() - new Date(at).getTime();
  if (ms < 0) return "upcoming";
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const dd = Math.round(h / 24);
  return dd === 1 ? "yesterday" : `${dd} days ago`;
}
