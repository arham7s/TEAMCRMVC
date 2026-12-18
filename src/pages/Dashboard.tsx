import { MyDealsCard } from "../team/DealTeam";
import { DailyDigest } from "../team/DailyDigest";
import { TodayTeamStrip } from "../team/TodayTeam";
import { currentMemberName } from "../team/session";
import { MorningBrief, RecentRow } from "../ui/TodayBits";
import { PinnedNotesCard } from "../ui/NoteBits";
import { PreCallBrief } from "../ui/PreCallBrief";
import { EndOfDayCard } from "../ui/DraftDay";
import { GoingColdCard } from "../ui/GoingCold";
import { ChecklistCard } from "../ui/ReminderBits";
import { useEffect, useMemo, useState } from "react";
import type { AnyEntry, CountKind, Followup } from "../domain/types";
import { COUNT_KINDS, KIND_META, PRIORITIES, optionLabel, optionTone } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import {
  companyStats, countsForLog, eventsForLog, frequentCompanies, isOverdue, loggingConsistency, logHasContent,
  pendingFollowups, previousLogWithPriorities, recentCompanies, companyName, type ActivityEvent,
} from "../logic/selectors";
import { formatDate, formatLong, formatTime, greeting, relativeDue, todayISO } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { Check, CompanyAvatar, Drawer, EmptyState, KIND_ICON, Pill, Segmented } from "../ui/primitives";
import { CompanyCard } from "../ui/CompanyCard";
import { TodayMeetings, WeekMeetings } from "../ui/CalendarPanel";
import lotus from "../assets/lotus.png";
import { QuickLogBar } from "../ui/QuickLogBar";
import { DigestBanner } from "../ui/QuickCapture";
import { NextUpCard } from "./Focus";
import { STAGES, stageOf } from "../domain/pipeline";
import { withDemo } from "../team/demoData";

export function DashboardPage() {
  const { data, teamData, importBackup } = useData();
  const ui = useUI();
  const today = todayISO();
  const log = data.logs[today];
  const [seeding, setSeeding] = useState(false);
  const counts = countsForLog(log);
  const [drawer, setDrawer] = useState<CountKind | null>(null);
  const [coTab, setCoTab] = useState<"recent" | "active">("recent");
  const consistency = loggingConsistency(data, today);
  const pending = pendingFollowups(data);
  const stats = useMemo(() => companyStats(data), [data]);
  const everLogged = Object.values(data.logs).some(logHasContent) || Object.keys(data.followups).length > 0;
  const prevPriorities = previousLogWithPriorities(data, today);
  const fmt = data.settings.dateFormat;

  const logToday = () => ui.navigate({ page: "log", date: today });
  // CHANGED (Deal Desk): fictional team demo data — loaded once on an empty workspace, or from the button.
  const loadDemo = async (auto = false) => {
    setSeeding(true);
    try { await importBackup(withDemo(teamData)); try { localStorage.setItem("dealdesk.demoLoaded", "1"); } catch { /* ignore */ } ui.toast(auto ? "Demo data loaded (all fictional) — erase it any time in Settings" : "Demo data loaded — erase it any time in Settings"); }
    catch (e) { ui.toast(String((e as Error).message ?? e)); }
    finally { setSeeding(false); }
  };
  const emptyWorkspace = !Object.keys(teamData.companies).length && !Object.keys(teamData.sourcing ?? {}).length && !Object.keys(teamData.ideas ?? {}).length;
  useEffect(() => {
    let seen = "1"; try { seen = localStorage.getItem("dealdesk.demoLoaded") ?? ""; } catch { /* ignore */ }
    if (emptyWorkspace && !seen && !seeding) void loadDemo(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyWorkspace]);

  if (!everLogged) {
    return (
      <>
      <div className="card welcome" style={{ marginTop: 24 }}>
        <img src={lotus} alt="" />
        <div className="eyebrow">{greeting()}, {currentMemberName()}</div>
        <h1>Welcome to VCats Deal Desk</h1>
        <p>The team's deal desk: Ideas tracker, pipeline, IC and action items in one place, plus your own daily log.</p>
        <div className="row wrap">
          <button className="btn primary lg" onClick={() => ui.navigate({ page: "ideas" })}><Icon name="star" size={16} />Import the Ideas tracker</button>
          <button className="btn lg" onClick={logToday}><Icon name="log" size={16} />Log Today’s Work</button>
          <button className="btn lg" disabled={seeding} onClick={() => void loadDemo()}>
            <Icon name="quick" size={16} />{seeding ? "Loading…" : "Load demo data"}
          </button>
        </div>
        <div className="welcome-steps">
          <div className="welcome-step"><b>Log each evening</b>Add calls, IC meetings, outreach and notes. Counts are calculated for you.</div>
          <div className="welcome-step"><b>Every company gets a history</b>Anything you log builds a timeline you can search later.</div>
          <div className="welcome-step"><b>Summaries write themselves</b>Weekly and monthly reports are ready to copy or export.</div>
        </div>
      </div>
      <div style={{ marginTop: 16 }}><TodayTeamStrip /></div>
      <DailyDigest />
      <MyDealsCard />
      <div style={{ marginTop: 16 }}><WeekMeetings mode="upcoming" /></div>
      </>
    );
  }

  const todayEvents = log ? eventsForLog(data, log) : [];
  const timeline = groupOutreach(todayEvents);

  return (
    <div>
      <div className="hero">
        <div>
          <h1>{greeting()}, {currentMemberName()}</h1>
          <div className="date">Today — {formatLong(today)}</div>
        </div>
        <div className="row wrap">
          <span className="faint" style={{ fontSize: 12.5 }} title="Working days documented this month">
            {consistency.logged} / {consistency.working} working days logged this month
          </span>
          <button className="btn primary lg" onClick={logToday}><Icon name="log" size={16} />{logHasContent(log) ? "Update Today’s Log" : "Log Today’s Work"}</button>
        </div>
      </div>

      <TodayTeamStrip />
      <DailyDigest />
      <MyDealsCard />
      <DigestBanner />
      <PreCallBrief />
      <MorningBrief />
      <EndOfDayCard />
      <RecentRow />
      <QuickLogBar />

      <div className="kpis">
        {COUNT_KINDS.map((k) => (
          <button key={k} className={`kpi k-${k}`} onClick={() => setDrawer(k)} aria-label={`${KIND_META[k].label}: ${counts[k]} today. Show companies`}>
            <div className="kpi-top"><span className="kpi-icon"><Icon name={KIND_ICON[k]} size={16} /></span><Icon name="right" size={14} className="chev" /></div>
            <div className="kpi-value">{counts[k]}</div>
            <div><div className="kpi-label">{KIND_META[k].label}</div><div className="kpi-sub">Today</div></div>
          </button>
        ))}
      </div>

      <div className="dash-grid">
        <div className="card">
          <div className="card-head"><h2>Today’s activity</h2>{log && <button className="btn ghost sm" onClick={logToday}>Edit log<Icon name="right" size={14} /></button>}</div>
          <div className="card-body">
            {timeline.length === 0 ? (
              <EmptyState icon="clock" title="Nothing logged yet today" action={<button className="btn soft" onClick={logToday}><Icon name="plus" size={14} />Log today’s work</button>}>
                Add what you worked on this evening — it takes a couple of minutes.
              </EmptyState>
            ) : (
              <div className="timeline">
                {timeline.map((ev) => (
                  <div className={`tl-item k-${ev.countKind ?? ev.kind}`} key={ev.key}>
                    <div className="tl-time">{ev.time ? formatTime(ev.time) : ""}</div>
                    <div className="tl-rail"><span className="tl-dot" /></div>
                    <div className="tl-body">
                      <span className="tl-label">{ev.label}</span>
                      <span className="tl-title">
                        {ev.companyId && ev.kind !== "other"
                          ? <button className="linklike" onClick={() => ui.navigate({ page: "company", companyId: ev.companyId })}>{ev.companyName}</button>
                          : ev.headline}
                      </span>
                      <span className="tl-sub">{[
                        ev.companyId && ev.kind !== "other" ? ev.headline : ev.companyName,
                        ev.status && ev.kind !== "outreach" && !ev.headline.toLowerCase().includes(ev.status.toLowerCase()) ? ev.status : "",
                      ].filter(Boolean).join(" · ")}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <ChecklistCard />
          <PinnedNotesCard />
          <NextUpCard />
          <GoingColdCard />
          <TodayMeetings date={today} onOpenLog={logToday}
            loggedIds={new Set(log ? (["calls", "ics", "outreach", "preIc", "postIc", "other"] as const).flatMap((k) => (log[k] as AnyEntry[]).map((e) => e.calendarEventId).filter(Boolean) as string[]) : [])} />
          <WeekMeetings mode="upcoming" />
          <div className="card">
            <div className="card-head">
              <h2>Pending follow-ups <span className="badge brand" style={{ marginLeft: 6 }}>{pending.length}</span></h2>
              <button className="btn ghost sm" onClick={() => ui.navigate({ page: "followups" })}>View all<Icon name="right" size={14} /></button>
            </div>
            <div className="card-body" style={{ paddingTop: 6 }}>
              {pending.length === 0 ? <div className="faint" style={{ padding: "10px 0", fontSize: 13 }}>You’re all caught up.</div> :
                pending.slice(0, 5).map((f) => <FollowupLine key={f.id} f={f} />)}
            </div>
          </div>

          {prevPriorities && prevPriorities.date !== today && (
            <div className="card">
              <div className="card-head"><h2>Today’s priorities</h2><span className="faint" style={{ fontSize: 12 }}>Set {formatDate(prevPriorities.date, fmt)}</span></div>
              <div className="card-body">
                <ol style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
                  {prevPriorities.priorities.filter((p) => p.trim()).map((p, i) => <li key={i}>{p}</li>)}
                </ol>
              </div>
            </div>
          )}

          <RecentNotes />
        </div>
      </div>

      <PipelineStrip />

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>Companies</h2>
          <div className="row">
            <Segmented value={coTab} onChange={setCoTab} options={[{ value: "recent", label: "Recent" }, { value: "active", label: "Most worked on" }]} />
            <button className="btn ghost sm desktop-only" onClick={() => ui.navigate({ page: "companies" })}>All companies<Icon name="right" size={14} /></button>
          </div>
        </div>
        <div className="card-body">
          {(() => {
            const list = coTab === "recent" ? recentCompanies(data, 8) : frequentCompanies(data, 8).map((s) => s.company);
            if (!list.length) return <div className="faint" style={{ fontSize: 13 }}>Companies you log will appear here.</div>;
            return <div className="company-grid">{list.map((c) => <CompanyCard key={c.id} company={c} stats={stats[c.id]} onClick={() => ui.navigate({ page: "company", companyId: c.id })} />)}</div>;
          })()}
        </div>
      </div>

      {drawer && <KpiDrawer kind={drawer} onClose={() => setDrawer(null)} />}
    </div>
  );
}

/** Collapse a day's outreach into one line so the timeline stays readable. */
function groupOutreach(evs: ActivityEvent[]): ActivityEvent[] {
  const out = evs.filter((e) => e.kind !== "outreach" && !(e.kind === "quick" && e.countKind === "outreach"));
  const reach = evs.filter((e) => e.kind === "outreach");
  const quick = evs.find((e) => e.kind === "quick" && e.countKind === "outreach")?.quantity ?? 0;
  const total = reach.length + quick;
  if (total > 0) {
    const names = reach.map((e) => e.companyName!).slice(0, 4);
    const more = total - names.length;
    out.push({
      key: "outreach-group", date: evs[0].date, kind: "outreach", countKind: "outreach", label: "Outreach",
      headline: `${total} ${total === 1 ? "company" : "companies"} contacted`,
      companyName: names.length ? names.join(", ") + (more > 0 ? ` +${more} more` : "") : undefined,
      time: reach.map((e) => e.time).filter(Boolean).sort().pop(),
    });
  }
  const key = (e: ActivityEvent) => e.time ?? "99:99";
  return out.sort((a, b) => key(a).localeCompare(key(b)));
}

function FollowupLine({ f }: { f: Followup }) {
  const { data, upsertFollowup } = useData();
  const ui = useUI();
  const overdue = isOverdue(f);
  const complete = async () => {
    const now = new Date().toISOString();
    await upsertFollowup({ ...f, status: "completed", completedAt: now, updatedAt: now });
    ui.toast("Follow-up marked complete");
  };
  return (
    <div className="fu-item">
      <Check on={false} onClick={complete} label={`Mark “${f.task}” complete`} />
      <div style={{ minWidth: 0 }}>
        <div className="fu-title">
          {f.companyId ? <button className="linklike" onClick={() => ui.navigate({ page: "company", companyId: f.companyId })}>{companyName(data, f.companyId)}</button> : "General"}
        </div>
        <div className="fu-task">{f.task}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div className={`fu-due ${overdue ? "overdue" : ""}`}>{relativeDue(f.dueDate)}</div>
        {f.priority !== "medium" && <div style={{ marginTop: 4 }}><Pill tone={optionTone(PRIORITIES, f.priority)} plain>{optionLabel(PRIORITIES, f.priority)}</Pill></div>}
      </div>
    </div>
  );
}

function RecentNotes() {
  const { data } = useData();
  const ui = useUI();
  const notes = useMemo(() => {
    const out: { date: string; kind: "preIc" | "postIc"; companyId: string; status: string; docLink?: string; id: string }[] = [];
    for (const l of Object.values(data.logs)) {
      for (const k of ["preIc", "postIc"] as const) for (const n of l[k]) out.push({ date: l.date, kind: k, companyId: n.companyId, status: n.status, docLink: n.docLink, id: n.id });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  }, [data.logs]);
  if (!notes.length) return null;
  return (
    <div className="card">
      <div className="card-head"><h2>Recent evaluation notes</h2></div>
      <div className="card-body" style={{ paddingTop: 8 }}>
        {notes.map((n) => (
          <div key={n.id} className="row" style={{ padding: "7px 0", borderBottom: "1px solid var(--border)" }}>
            <CompanyAvatar name={companyName(data, n.companyId)} size="sm" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <button className="linklike" style={{ fontWeight: 650 }} onClick={() => ui.navigate({ page: "company", companyId: n.companyId })}>{companyName(data, n.companyId)}</button>
              <div className="faint" style={{ fontSize: 12 }}>{KIND_META[n.kind].singular} · {n.status.replace("_", " ")} · {formatDate(n.date, data.settings.dateFormat)}</div>
            </div>
            {n.docLink && <a className="icon-btn" href={n.docLink} target="_blank" rel="noreferrer noopener" aria-label="Open document"><Icon name="link" size={15} /></a>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Tapping a KPI card lists the companies behind the number as company cards. */
export function KpiDrawer({ kind, onClose, date = todayISO() }: { kind: CountKind; onClose: () => void; date?: string }) {
  const { data } = useData();
  const ui = useUI();
  const log = data.logs[date];
  const list = (log?.[kind] ?? []) as AnyEntry[];
  const quick = log?.quickCounts[kind] ?? 0;
  const evs = log ? eventsForLog(data, log).filter((e) => e.kind === kind) : [];
  const stats = companyStats(data);
  const isToday = date === todayISO();
  return (
    <Drawer title={KIND_META[kind].label} sub={`${isToday ? "Today" : formatLong(date)} · ${list.length + quick} total`} onClose={onClose}>
      {list.length === 0 && quick === 0 ? (
        <EmptyState icon={KIND_ICON[kind]} title={`No ${KIND_META[kind].label.toLowerCase()} ${isToday ? "today" : "on this day"}`}
          action={<button className="btn soft" onClick={() => { onClose(); ui.navigate({ page: "log", date, open: kind }); }}><Icon name="plus" size={14} />{KIND_META[kind].add}</button>} />
      ) : (
        <div className="stack">
          <div className="company-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}>
            {evs.map((ev) => ev.companyId && data.companies[ev.companyId] && (
              <CompanyCard key={ev.key} company={data.companies[ev.companyId]} stats={stats[ev.companyId]} status={ev.status || ev.headline} statusTone={ev.tone}
                note={ev.time ? formatTime(ev.time) : undefined}
                onClick={() => { onClose(); ui.navigate({ page: "company", companyId: ev.companyId }); }} />
            ))}
          </div>
          {quick > 0 && <div className="notice"><Icon name="quick" />Plus {quick} logged with Quick Count (no company details).</div>}
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => { onClose(); ui.navigate({ page: "log", date }); }}><Icon name="edit" size={14} />Open in Daily Log</button>
        </div>
      )}
    </Drawer>
  );
}

/** Stage counts at a glance; click through to the board. */
function PipelineStrip() {
  const { data } = useData();
  const ui = useUI();
  const stats = useMemo(() => companyStats(data), [data]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of Object.values(stats)) { const st = stageOf(s.company, s).stage; c[st] = (c[st] ?? 0) + 1; }
    return c;
  }, [stats]);
  const max = Math.max(1, ...STAGES.map((s) => counts[s.value] ?? 0));
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-head"><h2>Pipeline</h2><button className="btn ghost sm" onClick={() => ui.navigate({ page: "pipeline" })}>Open board<Icon name="right" size={14} /></button></div>
      <div className="card-body">
        <div className="pipe-strip">
          {STAGES.map((s) => (
            <button key={s.value} className={`pipe-cell st-${s.value}`} onClick={() => ui.navigate({ page: "pipeline" })}>
              <span className="pipe-bar"><span style={{ height: `${((counts[s.value] ?? 0) / max) * 100}%` }} /></span>
              <b className="num">{counts[s.value] ?? 0}</b>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
