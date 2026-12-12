import { useMemo, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { FUNNEL, funnel, sectorHeatmap, teamFeed, weeklyPack, type FunnelRow } from "./insights";
import { STAGE_LABEL } from "../domain/pipeline";
import { VOTE_LABEL } from "./types";
import { addDays, formatDate, formatDayMonth, startOfWeek, todayISO } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { EmptyState, Segmented } from "../ui/primitives";
import { PersonDot } from "./Person";
import { fmtAgo } from "./Notifications";

/* =========================================================== Weekly meeting */
/** One screen for the Monday team meeting: what came in, what moved, IC, what's overdue and what needs deciding. */
export function WeeklyTeamPage() {
  const { data } = useData();
  const ui = useUI();
  const team = useTeam();
  const [week, setWeek] = useState(() => startOfWeek(todayISO()));
  const p = useMemo(() => weeklyPack(data, week, team.nameOf), [data, week, team]);
  const label = `${formatDayMonth(p.weekStart)} – ${formatDayMonth(p.end)}`;
  const asText = () => [
    `Team meeting — week of ${label}`, "",
    `Sourced: ${p.sourced}${p.byPerson.length ? ` (${p.byPerson.map(([n, c]) => `${n} ${c}`).join(", ")})` : ""}`,
    `New ideas: ${p.ideas.length}`, "",
    "Deals that moved:", ...(p.moved.length ? p.moved.map((m) => `• ${m.c.name} → ${STAGE_LABEL[m.stage]}`) : ["• none"]), "",
    "IC this week:", ...(p.icThisWeek.length ? p.icThisWeek.map((c) => `• ${c.name} (${formatDayMonth(c.ic!.date!)})`) : ["• none"]), "",
    "Decisions to make:", ...(p.decisions.length ? p.decisions.map((c) => `• ${c.name} — ${Object.keys(c.ic?.votes ?? {}).length}/${team.members.length} voted`) : ["• none"]), "",
    "Overdue action items:", ...(p.overdue.length ? p.overdue.map(([n, l]) => `• ${n}: ${l.map((x) => x.text).join("; ")}`) : ["• none"]),
  ].join("\n");
  const copy = async () => { try { await navigator.clipboard.writeText(asText()); ui.toast("Meeting notes copied"); } catch { ui.toast("Couldn't copy"); } };
  return (
    <div className="wk-page">
      <div className="page-head">
        <div><h1>Weekly meeting</h1><p className="sub">Week of {label}. Everything the team needs on Monday, on one page.</p></div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn sm" onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week"><Icon name="left" size={14} /></button>
          <button className="btn sm" onClick={() => setWeek(startOfWeek(todayISO()))}>This week</button>
          <button className="btn sm" onClick={() => setWeek(addDays(week, 7))} aria-label="Next week"><Icon name="right" size={14} /></button>
          <button className="btn" onClick={() => void copy()}><Icon name="copy" size={14} />Copy as text</button>
          <button className="btn primary" onClick={() => window.print()}><Icon name="download" size={14} />Save as PDF</button>
        </div>
      </div>
      <div className="wk-kpis">
        <div><b className="num">{p.sourced}</b><span>sourced</span></div>
        <div><b className="num">{p.ideas.length}</b><span>new ideas</span></div>
        <div><b className="num">{p.moved.length}</b><span>stage moves</span></div>
        <div><b className="num">{p.icThisWeek.length}</b><span>at IC this week</span></div>
        <div className={p.overdue.length ? "bad" : ""}><b className="num">{p.overdue.reduce((s, [, l]) => s + l.length, 0)}</b><span>overdue items</span></div>
      </div>
      <div className="wk-grid">
        <section className="card card-pad">
          <h2>Sourcing by person</h2>
          {p.byPerson.length ? p.byPerson.map(([n, c]) => (
            <div key={n} className="wk-bar"><span className="wk-bar-name"><PersonDot name={n} />{n}</span><span className="wk-bar-track"><i style={{ width: `${(c / p.byPerson[0][1]) * 100}%` }} /></span><b className="num">{c}</b></div>
          )) : <p className="faint">Nothing logged in the tracker this week.</p>}
        </section>
        <section className="card card-pad">
          <h2>Deals that moved</h2>
          {p.moved.length ? p.moved.slice(0, 14).map((m) => (
            <button key={m.c.id + m.at} className="wk-line" onClick={() => ui.navigate({ page: "company", companyId: m.c.id })}><b>{m.c.name}</b><span className={`pill st-${m.stage}`}>{STAGE_LABEL[m.stage]}</span><span className="faint">{formatDayMonth(m.at.slice(0, 10))}</span></button>
          )) : <p className="faint">No stage changes this week.</p>}
        </section>
        <section className="card card-pad">
          <h2>IC this week</h2>
          {p.icThisWeek.length ? p.icThisWeek.map((c) => <button key={c.id} className="wk-line" onClick={() => ui.navigate({ page: "ic" })}><b>{c.name}</b><span className="faint">{formatDate(c.ic!.date!, "d MMM yyyy")}{c.ic?.presenterId ? ` · ${team.nameOf(c.ic.presenterId)}` : ""}</span></button>) : <p className="faint">No IC dates this week.</p>}
          <h2 style={{ marginTop: 16 }}>Decisions to make</h2>
          {p.decisions.length ? p.decisions.map((c) => {
            const v = Object.values(c.ic?.votes ?? {});
            return <button key={c.id} className="wk-line" onClick={() => ui.navigate({ page: "ic" })}><b>{c.name}</b><span className="faint">{v.length}/{team.members.length} voted{v.length ? ` · ${(["yes", "maybe", "no"] as const).map((k) => `${v.filter((x) => x.vote === k).length} ${VOTE_LABEL[k].toLowerCase()}`).join(", ")}` : ""}</span></button>;
          }) : <p className="faint">Nothing waiting for a decision.</p>}
        </section>
        <section className="card card-pad">
          <h2>Overdue action items</h2>
          {p.overdue.length ? p.overdue.map(([n, l]) => (
            <div key={n} className="wk-over"><span className="wk-bar-name"><PersonDot name={n} />{n}<span className="pill bad">{l.length}</span></span>
              <ul>{l.slice(0, 5).map((x, i) => <li key={i}>{x.text}<span className="faint"> · due {formatDayMonth(x.due)}</span></li>)}</ul></div>
          )) : <p className="faint">Nobody has anything overdue.</p>}
        </section>
        <section className="card card-pad">
          <h2>New ideas</h2>
          {p.ideas.length ? p.ideas.slice(0, 15).map((i) => <div key={i.id} className="wk-line static"><b>{i.startup}</b><span className="faint">{[i.sector, i.status].filter(Boolean).join(" · ")}</span></div>) : <p className="faint">No new ideas this week.</p>}
        </section>
      </div>
    </div>
  );
}

/* ================================================================ Team feed */
/** Shared work only — sourcing, ideas, stage moves, IC decisions, comments, evaluations, claims. Private logs stay out. */
export function TeamFeedPage() {
  const { data } = useData();
  const ui = useUI();
  const team = useTeam();
  const [who, setWho] = useState<string | null>(null);
  const [kind, setKind] = useState<string>("all");
  const all = useMemo(() => teamFeed(data, team.nameOf), [data, team]);
  const list = all.filter((f) => (!who || f.by === who) && (kind === "all" || f.kind === kind));
  const open = (f: (typeof all)[number]) => {
    if (f.companyId && data.companies[f.companyId]) ui.navigate({ page: "company", companyId: f.companyId, tab: f.kind === "comment" ? "comments" : undefined });
    else if (f.kind === "sourcing" || f.kind === "claim") ui.navigate({ page: "sourcing", q: f.q, nonce: Date.now() });
    else if (f.kind === "idea") ui.navigate({ page: "ideas" });
    else if (f.kind === "eval") ui.navigate({ page: "evals" });
  };
  return (
    <div>
      <div className="page-head"><div><h1>Team feed</h1><p className="sub">What the team did on shared work. Everyone's private log stays private.</p></div></div>
      <div style={{ marginBottom: 10, overflowX: "auto" }}>
        <Segmented value={kind} onChange={setKind} options={[{ value: "all", label: "Everything" }, { value: "sourcing", label: "Sourcing" }, { value: "stage", label: "Deals" }, { value: "ic", label: "IC" }, { value: "comment", label: "Comments" }, { value: "claim", label: "Reaching out" }]} />
      </div>
      <div className="chips" style={{ marginBottom: 14 }}>
        <button className={`chip ${!who ? "on" : ""}`} onClick={() => setWho(null)}>Everyone</button>
        {team.members.map((m) => <button key={m.id} className={`chip ${who === m.id ? "on" : ""}`} onClick={() => setWho(who === m.id ? null : m.id)}>{m.id === team.me.id ? "Me" : m.name}</button>)}
      </div>
      {list.length === 0 ? <EmptyState icon="activity" title="Nothing yet">Sourcing rows, deal moves, IC decisions and comments show up here as the team works.</EmptyState> : (
        <div className="card tf-list">
          {list.slice(0, 200).map((f) => (
            <button key={f.key} className="tf-item" onClick={() => open(f)}>
              {f.by ? <PersonDot name={team.nameOf(f.by)} size={26} /> : <span className="pi-icon"><Icon name={f.kind === "stage" ? "pipeline" : f.kind === "ic" ? "ics" : "activity"} size={14} /></span>}
              <span className="tf-text">{f.by && <b>{team.nameOf(f.by)} </b>}{f.text}</span>
              <span className="faint tf-when">{fmtAgo(f.at)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================ Funnel + heatmap */
export function FunnelPage() {
  const { data } = useData();
  const f = useMemo(() => funnel(data), [data]);
  const h = useMemo(() => sectorHeatmap(data), [data]);
  const [by, setBy] = useState<"people" | "sources">("people");
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
  const Table = ({ rows }: { rows: FunnelRow[] }) => (
    <div className="table-scroll">
      <table className="data-table fn-table">
        <thead><tr><th>{by === "people" ? "Person" : "Source"}</th>{FUNNEL.map((s) => <th key={s} className="r">{s}</th>)}<th className="r">Logged → IC</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.label}><td><b>{r.label}</b></td>{r.counts.map((c, i) => <td key={i} className="r num">{c.toLocaleString("en-IN")}{i > 0 && <span className="faint fn-pct"> {pct(c, r.counts[i - 1])}</span>}</td>)}<td className="r num"><b>{pct(r.counts[3], r.counts[0])}</b></td></tr>
        ))}</tbody>
      </table>
    </div>
  );
  return (
    <div>
      <div className="page-head"><div><h1>Funnel</h1><p className="sub">How far startups from the sourcing tracker get: a meeting, an evaluation, IC, an investment. Matched by startup name across the tracker, evaluations and the pipeline.</p></div></div>
      {f.total[0] === 0 ? <EmptyState icon="chart" title="Import the sourcing tracker first">The funnel is built from Outbound and Inbound rows.</EmptyState> : (
        <>
          <div className="fn-steps">
            {FUNNEL.map((s, i) => (
              <div key={s} className="fn-step" style={{ ["--w" as string]: `${Math.max(8, (f.total[i] / f.total[0]) * 100)}%` }}>
                <span>{s}</span><b className="num">{f.total[i].toLocaleString("en-IN")}</b>{i > 0 && <span className="faint">{pct(f.total[i], f.total[i - 1])} of previous</span>}<i />
              </div>
            ))}
          </div>
          <section className="card card-pad" style={{ marginTop: 16 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <h2>Conversion by {by === "people" ? "person" : "source"}</h2>
              <Segmented value={by} onChange={setBy} options={[{ value: "people", label: "By person" }, { value: "sources", label: "By source" }]} />
            </div>
            <Table rows={by === "people" ? f.people : f.sources} />
          </section>
        </>
      )}
      <section className="card card-pad" style={{ marginTop: 16 }}>
        <h2>Sectors by month</h2>
        <p className="faint" style={{ fontSize: 12.5, margin: "4px 0 12px" }}>Rows logged in the sourcing tracker per sector, last {h.months.length} months. {h.quiet.length ? <>Gone quiet lately: <b>{h.quiet.join(", ")}</b>.</> : null}</p>
        {h.rows.length === 0 ? <p className="faint">No sector data in this period.</p> : (
          <div className="table-scroll">
            <table className="hm">
              <thead><tr><th />{h.months.map((m) => <th key={m}>{new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short" })}</th>)}<th className="r">Total</th></tr></thead>
              <tbody>{h.rows.map((r) => (
                <tr key={r.label} className={h.quiet.includes(r.label) ? "quiet" : ""}><th>{r.label}</th>
                  {r.counts.map((c, i) => <td key={i} style={{ ["--a" as string]: String(c / h.max) }} title={`${r.label}: ${c}`}>{c || ""}</td>)}
                  <td className="r num">{r.total}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
