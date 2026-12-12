import { useMemo } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { addDays, formatDayMonth, startOfWeek, todayISO } from "../lib/dates";
import { isMine } from "../logic/reminders";
import { stageOf } from "../domain/pipeline";
import { companyStats } from "../logic/selectors";
import { noticesFor } from "./Notifications";
import { rowDate } from "./sourcing";
import { Icon } from "../ui/Icon";

/** Today page strip: the team's desk at a glance — new ideas, deals at IC, your action items, new notifications. */
export function TodayTeamStrip() {
  const { data } = useData();
  const ui = useUI();
  const team = useTeam();
  const today = todayISO();
  const s = useMemo(() => {
    const weekAgo = addDays(today, -6);
    const ideas = Object.values(data.ideas ?? {});
    const newIdeas = ideas.filter((i) => (i.date ?? i.createdAt.slice(0, 10)) >= weekAgo).length;
    const untouched = ideas.filter((i) => !i.companyId && !i.passReason && !/pass/i.test(i.status ?? "") && !i.repliedBy).length;
    const st = companyStats(data);
    const atIc = Object.values(data.companies).filter((c) => stageOf(c, st[c.id]).stage === "ic");
    const nextIc = atIc.map((c) => c.ic?.date).filter((d): d is string => !!d && d >= today).sort()[0];
    const mine = Object.values(data.reminders ?? {}).filter((r) => !r.done && isMine(r, team.me.id));
    const late = mine.filter((r) => r.due && r.due < today).length;
    const toVote = atIc.filter((c) => !c.ic?.votes?.[team.me.id] && !c.ic?.decision).length;
    const unread = noticesFor(data, team.me.id, team.nameOf).filter((n) => n.at > (team.me.seenAt ?? "")).length;
    // Sourcing: rows logged this week in the tracker (all sheets), and how many are yours.
    const wk = startOfWeek(today);
    let srcWeek = 0, srcMine = 0;
    const shs = data.sourcingSheets ?? {};
    for (const r of Object.values(data.sourcing ?? {})) {
      const sh = shs[r.sheetId]; if (!sh) continue;
      const d = rowDate(sh, r);
      if (!d || d < wk || d > today) continue;
      srcWeek++;
      // "By you" = your name in the Sourcing Manager column (or, on sheets without one, rows you added).
      if (sh.roles.manager ? (r.cells[sh.roles.manager] ?? "").toLowerCase().includes(team.me.name.toLowerCase()) : r.createdBy === team.me.id) srcMine++;
    }
    return { newIdeas, untouched, atIc: atIc.length, nextIc, mine: mine.length, late, toVote, unread, srcWeek, srcMine };
  }, [data, team, today]);
  return (
    <div className="team-strip">
      <button onClick={() => ui.navigate({ page: "sourcing" })}><Icon name="search" size={15} /><b className="num">{s.srcWeek}</b><span>sourced this week · {s.srcMine} by you</span></button>
      <button onClick={() => ui.navigate({ page: "ideas" })}><Icon name="star" size={15} /><b className="num">{s.newIdeas}</b><span>{s.newIdeas === 1 ? "new idea" : "new ideas"} this week{s.untouched ? ` · ${s.untouched} not replied` : ""}</span></button>
      <button onClick={() => ui.navigate({ page: "ic" })}><Icon name="ics" size={15} /><b className="num">{s.atIc}</b><span>at IC{s.nextIc ? ` · next ${formatDayMonth(s.nextIc)}` : ""}{s.toVote ? ` · ${s.toVote} to vote` : ""}</span></button>
      <button className={s.late ? "late" : ""} onClick={() => ui.navigate({ page: "reminders" })}><Icon name="bell" size={15} /><b className="num">{s.mine}</b><span>{s.mine === 1 ? "action item" : "action items"}{s.late ? ` · ${s.late} overdue` : ""}</span></button>
      <button onClick={() => (document.querySelector(".bell-btn") as HTMLButtonElement | null)?.click()}><Icon name="mail" size={15} /><b className="num">{s.unread}</b><span>{s.unread === 1 ? "new notification" : "new notifications"}</span></button>
    </div>
  );
}
