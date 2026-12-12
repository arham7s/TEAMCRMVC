import { useMemo } from "react";
import { useData, useUI } from "../state/AppState";
import { missedDays, pendingFollowups, companyName } from "../logic/selectors";
import { hiddenEvents, useCalendarDay } from "../data/calendar";
import { awayOn, AWAY_META } from "../logic/away";
import { useRecent } from "../logic/recent";
import { openPreview } from "../logic/decks";
import { noteTitleOf } from "../logic/notes";
import { diffDays, formatDayMonth, formatTime, todayISO } from "../lib/dates";
import { CompanyAvatar } from "./primitives";
import { Icon } from "./Icon";
import { useStaleDeals } from "./GoingCold";

/**
 * CHANGED: Morning brief — today's meetings, overdue follow-ups, pinned notes and
 * missing logs in one strip, each a tap away.
 */
export function MorningBrief() {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const cal = useCalendarDay(today);
  const hidden = hiddenEvents();
  const meetings = cal.status === "ready" ? cal.events.filter((e) => !e.allDay && !hidden.has(e.id)) : [];
  const nowHM = new Date().toTimeString().slice(0, 5);
  const next = meetings.find((e) => e.start >= nowHM);
  const overdue = pendingFollowups(data).filter((f) => diffDays(f.dueDate, today) < 0);
  const dueToday = pendingFollowups(data).filter((f) => f.dueDate === today);
  const pinned = Object.values(data.notes ?? {}).filter((n) => n.pinned && !n.done);
  const missed = missedDays(data, 14, today);
  const away = awayOn(data, today);
  const cold = useStaleDeals();

  const tiles = [
    cal.status !== "off" && {
      key: "meet", icon: "calendar", tone: "info", n: cal.status === "ready" ? meetings.length : cal.status === "loading" ? "…" : "—", label: meetings.length === 1 ? "meeting today" : "meetings today",
      sub: next ? `Next ${formatTime(next.start)} · ${next.title}` : meetings.length ? "All done for today" : cal.status === "error" ? "Calendar not connected" : "Free day",
      go: () => ui.navigate({ page: "log", date: today }),
    },
    {
      key: "fu", icon: "flag", tone: overdue.length ? "bad" : "good", n: overdue.length + dueToday.length, label: overdue.length ? "follow-ups overdue / due" : "follow-ups due today",
      sub: overdue[0] ? `${overdue[0].companyId ? companyName(data, overdue[0].companyId) + " · " : ""}${overdue[0].task}` : dueToday[0] ? dueToday[0].task : "Nothing overdue",
      go: () => ui.navigate({ page: "followups" }),
    },
    {
      key: "pin", icon: "pin", tone: "brand", n: pinned.length, label: pinned.length === 1 ? "pinned note" : "pinned notes",
      sub: pinned[0] ? noteTitleOf(pinned[0]) : "Pin notes to keep them here",
      go: () => ui.navigate({ page: "notes" }),
    },
    {
      key: "miss", icon: "log", tone: missed.length ? "warn" : "good", n: missed.length, label: missed.length === 1 ? "day not logged" : "days not logged",
      sub: missed.length ? `Oldest ${formatDayMonth(missed[missed.length - 1])} · tap to fill in` : "Last 2 weeks all logged",
      go: () => ui.navigate({ page: "log", date: missed[0] ?? today }),
    },
    // CHANGED: deals with no activity for 14+ days
    cold.length > 0 && {
      key: "cold", icon: "clock", tone: "warn", n: cold.length, label: cold.length === 1 ? "deal going cold" : "deals going cold",
      sub: `${cold[0].company.name} · ${cold[0].days} days quiet`,
      go: () => document.getElementById("going-cold")?.scrollIntoView({ behavior: "smooth", block: "center" }),
    },
  ].filter(Boolean) as { key: string; icon: string; tone: string; n: number | string; label: string; sub: string; go: () => void }[];

  return (
    <section className="brief" aria-label="Morning brief">
      <div className="brief-head">
        <span className="brief-title"><Icon name="sun" size={14} />Your day at a glance</span>
        {away && <span className={`brief-away ak-${away.kind}`}><Icon name={AWAY_META[away.kind].icon} size={12} />{AWAY_META[away.kind].label}{away.reason ? ` · ${away.reason}` : ""}</span>}
      </div>
      <div className="brief-tiles">
        {tiles.map((t) => (
          <button key={t.key} className={`brief-tile tone-${t.tone}`} onClick={t.go}>
            <span className="brief-icon"><Icon name={t.icon} size={15} /></span>
            <span className="brief-main"><span className="brief-n num">{t.n}</span><span className="brief-l">{t.label}</span></span>
            <span className="brief-sub">{t.sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** CHANGED: the last companies and files you opened on this device. */
export function RecentRow() {
  const { data } = useData();
  const ui = useUI();
  const recent = useRecent();
  const items = useMemo(() => recent.filter((r) => (r.type === "company" ? data.companies[r.id] : data.files?.[r.id])).slice(0, 6), [recent, data.companies, data.files]);
  if (!items.length) return null;
  return (
    <section className="recent-row" aria-label="Recently opened">
      <span className="recent-label">Recently opened</span>
      <div className="recent-items">
        {items.map((r) => {
          if (r.type === "company") {
            const c = data.companies[r.id];
            return <button key={`c${r.id}`} className="recent-chip" onClick={() => ui.navigate({ page: "company", companyId: r.id })}><CompanyAvatar name={c.name} size="sm" /><span>{c.name}</span></button>;
          }
          const f = data.files![r.id];
          return (
            <button key={`f${r.id}`} className="recent-chip file" onClick={() => openPreview(f)} title={f.name}>
              <span className="recent-file-icon"><Icon name={f.tag === "deck" ? "sheet" : "folder"} size={13} /></span>
              <span>{f.tag === "deck" && f.companyId && data.companies[f.companyId] ? `${data.companies[f.companyId].name} deck` : f.name}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
