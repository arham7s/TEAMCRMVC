import { useTeam } from "../team/TeamGate";
import { CompanyAvatar as Av } from "../ui/primitives";
import { useMemo, useState } from "react";
import type { EntryKind } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { allEvents, type ActivityEvent } from "../logic/selectors";
import { formatDayMonth, formatTime, fromISO, todayISO, addDays, weekdayLong } from "../lib/dates";
import { EmptyState, KindDot, Pill, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";

type Filter = EntryKind | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" }, { value: "calls", label: "Investment Call" }, { value: "ics", label: "IC" },
  { value: "outreach", label: "Outreach" }, { value: "preIc", label: "Pre-IC" }, { value: "postIc", label: "Post-IC" }, { value: "other", label: "Other" },
];

export function ActivityPage() {
  const { data } = useData();
  const ui = useUI();
  const [filter, setFilter] = useState<Filter>("all");
  const [days, setDays] = useState(21);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const team = useTeam();
  const [who, setWho] = useState<string | null>(null);
  const events = useMemo(() => allEvents(data).filter((e) => (filter === "all" || e.kind === filter || (e.kind === "quick" && e.countKind === filter)) && (!who || e.by === who)), [data, filter, who]);
  const groups = useMemo(() => {
    const m = new Map<string, ActivityEvent[]>();
    for (const e of events) { if (!m.has(e.date)) m.set(e.date, []); m.get(e.date)!.push(e); }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [events]);
  const visible = groups.slice(0, days);
  const today = todayISO();

  return (
    <div className="page-narrow">
      <div className="page-head">
        <div><h1>Activity</h1><div className="sub">Everything the team has logged, newest first.</div></div>
      </div>
      <div style={{ marginBottom: 12, overflowX: "auto" }}><Segmented value={filter} onChange={setFilter} options={FILTERS} /></div>
      {/* CHANGED (Deal Desk): filter by teammate */}
      <div className="chips" style={{ marginBottom: 14 }} role="group" aria-label="Filter by person">
        <button className={`chip ${!who ? "on" : ""}`} onClick={() => setWho(null)}>Everyone</button>
        {team.members.map((m) => <button key={m.id} className={`chip ${who === m.id ? "on" : ""}`} onClick={() => setWho(who === m.id ? null : m.id)}>{m.id === team.me.id ? "Me" : m.name}</button>)}
      </div>
      {visible.length === 0 ? (
        <div className="card"><EmptyState icon="activity" title="No activity yet">Activities appear here as soon as you save a daily log.</EmptyState></div>
      ) : (
        <div>
          {visible.map(([date, evs]) => {
            const outreach = evs.filter((e) => e.kind === "outreach");
            const collapse = outreach.length > 5 && !expanded.has(date) && filter !== "outreach";
            const shown = collapse ? evs.filter((e) => e.kind !== "outreach") : evs;
            return (
              <div className="feed-day" key={date}>
                <div className="feed-date">
                  <div className="d">{date === today ? "Today" : date === addDays(today, -1) ? "Yesterday" : formatDayMonth(date)}</div>
                  <div className="w">{weekdayLong(date)}{fromISO(date).getFullYear() !== fromISO(today).getFullYear() ? ` ${date.slice(0, 4)}` : ""}</div>
                </div>
                <div className="feed-list">
                  {shown.map((e) => <FeedRow key={e.key} e={e} by={e.by ? team.nameOf(e.by) : undefined} onCompany={(id) => ui.navigate({ page: "company", companyId: id })} onDay={() => ui.navigate({ page: "log", date })} />)}
                  {collapse && (
                    <button className="feed-row k-outreach" style={{ cursor: "pointer", textAlign: "left" }} onClick={() => setExpanded(new Set([...expanded, date]))}>
                      <KindDot kind="outreach" />
                      <div className="fr-main"><div className="fr-kind">Outreach</div><div className="fr-title">Contacted {outreach.length} companies</div>
                        <div className="fr-sub">{outreach.slice(0, 5).map((e) => e.companyName).join(", ")} +{outreach.length - 5} more</div></div>
                      <span className="btn ghost sm">Show all<Icon name="down" size={14} /></span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {groups.length > days && <div style={{ textAlign: "center", padding: 16 }}><button className="btn" onClick={() => setDays(days + 21)}>Show earlier days</button></div>}
        </div>
      )}
    </div>
  );
}

function FeedRow({ e, onCompany, onDay, by }: { e: ActivityEvent; onCompany: (id: string) => void; onDay: () => void; by?: string }) {
  const kindClass = `k-${e.countKind ?? e.kind}`;
  return (
    <div className={`feed-row ${kindClass}`}>
      <KindDot kind={e.countKind ?? e.kind} />
      <div className="fr-main">
        <div className="fr-kind">{e.kind === "quick" ? `${e.label} · quick count` : e.label}{e.time ? ` · ${formatTime(e.time)}` : ""}{by && <span className="fr-by"> · <Av name={by} size="sm" />{by}</span>}</div>
        <div className="fr-title">
          {e.companyId && e.kind !== "other" ? <button className="linklike" style={{ fontWeight: 650 }} onClick={() => onCompany(e.companyId!)}>{e.companyName}</button> : e.headline}
        </div>
        <div className="fr-sub">
          {e.companyId && e.kind !== "other" ? e.headline : e.companyName ? <button className="linklike" onClick={() => onCompany(e.companyId!)}>{e.companyName}</button> : null}
          {e.notes ? <span className="faint"> · {e.notes.length > 110 ? e.notes.slice(0, 110) + "…" : e.notes}</span> : null}
        </div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        {e.status && e.kind !== "outreach" && e.kind !== "preIc" && e.kind !== "postIc" && <Pill tone={e.tone}>{e.status}</Pill>}
        {e.kind === "outreach" && <Pill tone={e.tone}>{e.status}</Pill>}
        <button className="icon-btn" aria-label="Open day" title="Open this day's log" onClick={onDay}><Icon name="arrow" size={14} /></button>
      </div>
    </div>
  );
}
