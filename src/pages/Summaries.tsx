import { ReportsTabs } from "../ui/ReportsTabs";
import { useMemo, useState } from "react";
import type { CountKind, EntryKind, ISODate } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { addCounts, zeroCounts, companyName, companyStats, countsForLog, eventsForLog, summarize, summaryText } from "../logic/selectors";
import { awayMap, AWAY_META } from "../logic/away";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";
import { addDays, addMonths, diffDays, eachDay, endOfMonth, endOfWeek, formatDayMonth, formatRange, fromISO, monthName, monthYear, relativeDue, startOfMonth, startOfWeek, todayISO } from "../lib/dates";
import { pctChange } from "../lib/text";
import { CompanyAvatar } from "../ui/primitives";
import { CompanyPreview } from "../ui/CompanyPreview";
import { Icon } from "../ui/Icon";
import { saveFile } from "../lib/download";
import lotus from "../assets/lotus.png";

/**
 * CHANGED: redesigned Weekly / Monthly summary — headline sentence, colour-coded KPI tiles
 * with mini trends, a day-by-day rhythm (week) or heatmap (month), a browsable company grid
 * (search, sort, filter by activity type, tap to preview) and a highlights rail.
 */

type TileKey = CountKind | "otherCompleted";
const TILES: { k: TileKey; label: string; short: string; icon: string; kind: EntryKind }[] = [
  { k: "calls", label: "Investment calls", short: "calls", icon: "calls", kind: "calls" },
  { k: "ics", label: "IC meetings", short: "IC", icon: "ics", kind: "ics" },
  { k: "outreach", label: "Companies reached out", short: "outreach", icon: "outreach", kind: "outreach" },
  { k: "preIc", label: "Pre-IC notes", short: "pre-IC", icon: "preIc", kind: "preIc" },
  { k: "postIc", label: "Post-IC notes", short: "post-IC", icon: "postIc", kind: "postIc" },
  { k: "otherCompleted", label: "Other tasks done", short: "tasks", icon: "other", kind: "other" },
];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

async function copyText(text: string, fallbackEl?: HTMLElement | null): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    if (fallbackEl) {
      const r = document.createRange(); r.selectNodeContents(fallbackEl);
      const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r);
      try { return document.execCommand("copy"); } catch { return false; }
    }
    return false;
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function Delta({ cur, prev, label }: { cur: number; prev?: number; label: string }) {
  if (prev === undefined) return null;
  const p = pctChange(cur, prev);
  if (p === null) return cur > 0 ? <span className="sm-delta up" title={`None ${label}`}>New</span> : null;
  if (p === 0) return <span className="sm-delta flat" title={`Same as ${label}`}>= {label}</span>;
  return <span className={`sm-delta ${p > 0 ? "up" : "down"}`} title={`${prev} ${label}`}>{p > 0 ? "↑" : "↓"} {Math.abs(p)}%</span>;
}

function SummaryPage({ mode }: { mode: "week" | "month" }) {
  const { data } = useData();
  const ui = useUI();
  const today = todayISO();
  const [anchor, setAnchor] = useState(mode === "week" ? startOfWeek(today) : startOfMonth(today));
  const from = mode === "week" ? startOfWeek(anchor) : startOfMonth(anchor);
  const to = mode === "week" ? endOfWeek(anchor) : endOfMonth(anchor);
  const pFrom = mode === "week" ? addDays(from, -7) : addMonths(from, -1);
  const pTo = mode === "week" ? addDays(to, -7) : endOfMonth(pFrom);
  const isCurrent = today >= from && today <= to;
  const step = (n: number) => setAnchor(mode === "week" ? addDays(from, 7 * n) : addMonths(from, n));

  const s = useMemo(() => summarize(data, from, to), [data, from, to]);
  const prev = useMemo(() => summarize(data, pFrom, pTo), [data, pFrom, pTo]);
  const prevLabel = mode === "week" ? "last week" : `vs ${monthName(pFrom)}`;
  const hasPrev = prev.daysLogged > 0;
  const away = useMemo(() => awayMap(data), [data]);
  const stats = useMemo(() => companyStats(data), [data]);
  const days = eachDay(from, to);

  // Per-day counts for the rhythm and tile sparkbars.
  const perDay = useMemo(() => days.map((d) => {
    const c = countsForLog(data.logs[d]);
    const total = c.calls + c.ics + c.outreach + c.preIc + c.postIc + c.otherCompleted;
    return { d, c, total };
  }), [data.logs, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const buckets = useMemo(() => {
    if (mode === "week") return perDay.map((p) => ({ key: p.d, c: p.c }));
    const out: { key: string; c: typeof perDay[number]["c"] }[] = [];
    for (let w = startOfWeek(from); w <= to; w = addDays(w, 7)) {
      const inW = perDay.filter((p) => p.d >= w && p.d <= addDays(w, 6));
      out.push({ key: w, c: inW.reduce((acc, p) => addCounts(acc, p.c), zeroCounts()) });
    }
    return out;
  }, [perDay, mode, from, to]);

  // Companies touched in the period, with what happened and when.
  const touched = useMemo(() => {
    const m = new Map<string, { id: string; name: string; touches: number; kinds: Set<EntryKind>; last: ISODate }>();
    for (const d of days) {
      const l = data.logs[d]; if (!l) continue;
      for (const ev of eventsForLog(data, l)) {
        if (!ev.companyId || ev.kind === "followup" || ev.kind === "quick") continue;
        const v = m.get(ev.companyId) ?? { id: ev.companyId, name: companyName(data, ev.companyId), touches: 0, kinds: new Set<EntryKind>(), last: d };
        v.touches++; v.kinds.add(ev.kind); if (d > v.last) v.last = d;
        m.set(ev.companyId, v);
      }
    }
    return [...m.values()];
  }, [data, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"touches" | "recent" | "name">("touches");
  const [kind, setKind] = useState<EntryKind | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const companies = touched
    .filter((c) => (!kind || c.kinds.has(kind)) && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "recent" ? b.last.localeCompare(a.last) || b.touches - a.touches : b.touches - a.touches || b.last.localeCompare(a.last));

  const title = mode === "week" ? `Week of ${formatRange(from, to)}` : monthYear(from);
  const text = useMemo(() => summaryText(data, s, mode === "week" ? title : `${title} — Monthly Summary`), [data, s, title, mode]);
  // CHANGED: one-click PDF report (summary, pipeline, evaluations, companies, activity, follow-ups).
  const [pdfBusy, setPdfBusy] = useState(false);
  const onPdf = async () => {
    setPdfBusy(true);
    try {
      const { buildPdf } = await import("../logic/export");
      const t = mode === "week" ? `Weekly Report — ${formatRange(from, to)}` : `Monthly Report — ${monthYear(from)}`;
      const r = await saveFile(`${mode === "week" ? `Weekly report ${from}` : `Monthly report ${from.slice(0, 7)}`}.pdf`, buildPdf(data, from, to, t, lotus, { pipeline: true, evals: true, companies: true }), "application/pdf");
      if (r === "saved") ui.toast("PDF report downloaded");
    } catch (e) { ui.toast((e as Error).message || "Couldn’t make the PDF"); } finally { setPdfBusy(false); }
  };
  const onCopy = async () => {
    if (!showText) setShowText(true);
    const ok = await copyText(text, document.getElementById("summary-text"));
    ui.toast(ok ? "Summary copied — paste it into your email or update" : "Select the text below and copy it");
  };

  const working = days.filter((d) => data.settings.workingDays.includes(fromISO(d).getDay()) && (!away.get(d) || away.get(d)!.kind === "trip") && d <= today);
  const busiest = [...perDay].sort((a, b) => b.total - a.total)[0];
  const offDays = days.filter((d) => away.get(d) && away.get(d)!.kind !== "trip").length;
  const max = Math.max(1, ...perDay.map((p) => p.total));
  const weekNo = (() => { const d = fromISO(from); const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + 3)); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t.getTime() - y.getTime()) / 864e5 - 3 + ((y.getUTCDay() + 6) % 7)) / 7); })();

  return (
    <div className="sm-page">
      {/* Hero */}
      <section className="sm-hero">
        <div className="sm-hero-top">
          <ReportsTabs />
          <div className="sm-nav">
            <button className="icon-btn" aria-label={`Previous ${mode}`} onClick={() => step(-1)}><Icon name="left" /></button>
            <span className="sm-nav-label">{mode === "week" ? formatRange(from, to) : monthYear(from)}</span>
            <button className="icon-btn" aria-label={`Next ${mode}`} onClick={() => step(1)}><Icon name="right" /></button>
            {!isCurrent && <button className="btn ghost sm" onClick={() => setAnchor(mode === "week" ? startOfWeek(today) : startOfMonth(today))}>{mode === "week" ? "This week" : "This month"}</button>}
          </div>
        </div>
        {/* CHANGED: title + three clean figures instead of a generated sentence */}
        <div className="sm-hero-main">
          <div className="sm-hero-title">
            <div className="sm-eyebrow">{mode === "week" ? "Weekly summary" : "Monthly summary"}{isCurrent && <span className="sm-live">In progress</span>}</div>
            <h1 className="sm-title">{mode === "week" ? formatRange(from, to).replace(/ \d{4}$/, "") : monthName(from)}</h1>
            <div className="sm-title-sub">{mode === "week" ? `Week ${weekNo} · ${fromISO(from).getFullYear()}` : `${fromISO(from).getFullYear()}${hasPrev ? ` · compared with ${monthName(pFrom)}` : ""}`}</div>
          </div>
          <div className="sm-hero-stats">
            <div className="sm-stat">
              <span className="sm-stat-v num">{s.companiesWorkedOn.length}</span>
              <span className="sm-stat-l">Companies covered</span>
              {hasPrev && <Delta cur={s.companiesWorkedOn.length} prev={prev.companiesWorkedOn.length} label={prevLabel} />}
            </div>
            <div className="sm-stat">
              <span className="sm-stat-v num">{s.daysLogged}<small>/{working.length}</small></span>
              <span className="sm-stat-l">Days logged{offDays > 0 ? ` · ${offDays} off` : ""}</span>
              <span className="sm-meter" aria-hidden><i style={{ width: `${working.length ? Math.min(100, (s.daysLogged / working.length) * 100) : 0}%` }} /></span>
            </div>
            <div className="sm-stat">
              <span className="sm-stat-v">{busiest && busiest.total > 0 ? (mode === "week" ? DOW[fromISO(busiest.d).getDay()] : formatDayMonth(busiest.d)) : "—"}</span>
              <span className="sm-stat-l">Busiest day{busiest && busiest.total > 0 ? ` · ${plural(busiest.total, "activity", "activities")}` : ""}</span>
            </div>
          </div>
        </div>
        <div className="sm-actions">
          <button className="btn primary" onClick={onCopy}><Icon name="copy" size={14} />Copy summary</button>
          <button className="btn" disabled={pdfBusy} onClick={onPdf}><Icon name="download" size={14} />{pdfBusy ? "Making PDF…" : "Download PDF report"}</button>
          <button className="btn" onClick={() => setShowText((v) => !v)}>{showText ? "Hide text" : "Preview text"}</button>
        </div>
        {showText && <pre id="summary-text" className="textblock sm-text">{text}</pre>}
      </section>

      {/* KPI tiles */}
      <section className="sm-tiles" aria-label="Totals">
        {TILES.map((t) => {
          const v = s.counts[t.k];
          const series = buckets.map((b) => b.c[t.k] as number);
          const smax = Math.max(1, ...series);
          const on = kind === t.kind;
          return (
            <button key={t.k} className={`sm-tile sk-${t.kind} ${v ? "" : "zero"} ${on ? "on" : ""}`} aria-pressed={on} title={`Show companies with ${t.label.toLowerCase()}`}
              onClick={() => setKind(on ? null : t.kind)}>
              <span className="sm-tile-top"><span className="sm-tile-icon"><Icon name={t.icon} size={15} /></span>{hasPrev && <Delta cur={v} prev={prev.counts[t.k]} label={prevLabel} />}</span>
              <span className="sm-tile-v num">{v}</span>
              <span className="sm-tile-l">{t.label}</span>
              <span className="sm-spark" aria-hidden>{series.map((x, i) => <i key={i} style={{ height: `${x ? 18 + (x / smax) * 82 : 6}%` }} className={x ? "" : "nil"} />)}</span>
            </button>
          );
        })}
      </section>

      <div className="sm-grid">
        <div className="sm-main">
          {/* Rhythm */}
          <section className="card sm-card">
            <div className="sm-card-head"><h2>{mode === "week" ? "Day by day" : "Activity map"}</h2><span className="faint">Tap a day to open its log</span></div>
            {mode === "week" ? (
              <div className="sm-days">
                {perDay.map((p) => {
                  const a = away.get(p.d);
                  const future = p.d > today;
                  return (
                    <button key={p.d} className={`sm-day ${p.d === today ? "today" : ""} ${future ? "future" : ""} ${a ? `away ak-${a.kind}` : ""}`} onClick={() => ui.navigate({ page: "log", date: p.d })} aria-label={`${DOW[fromISO(p.d).getDay()]} ${formatDayMonth(p.d)}: ${p.total} activities`}>
                      <span className="sm-day-n num">{p.total || ""}</span>
                      <span className="sm-day-bar">
                        {p.total > 0 ? TILES.filter((t) => p.c[t.k]).map((t) => <i key={t.k} className={`sk-${t.kind}`} style={{ flexGrow: p.c[t.k] as number }} title={`${p.c[t.k]} ${t.short}`} />) : <i className="empty" />}
                      </span>
                      <span className="sm-day-dow">{DOW[fromISO(p.d).getDay()]}</span>
                      <span className="sm-day-date">{a ? <><Icon name={AWAY_META[a.kind].icon} size={10} />{AWAY_META[a.kind].short}</> : formatDayMonth(p.d)}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="sm-heat">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="sm-heat-h">{d}</span>)}
                {Array.from({ length: (fromISO(from).getDay() + 6) % 7 }, (_, i) => <span key={`b${i}`} />)}
                {perDay.map((p) => {
                  const a = away.get(p.d);
                  const lvl = p.total ? Math.min(4, Math.ceil((p.total / max) * 4)) : 0;
                  return (
                    <button key={p.d} className={`sm-heat-c l${lvl} ${p.d === today ? "today" : ""} ${p.d > today ? "future" : ""} ${a ? `away ak-${a.kind}` : ""}`} onClick={() => ui.navigate({ page: "log", date: p.d })}
                      title={`${formatDayMonth(p.d)} · ${p.total} ${p.total === 1 ? "activity" : "activities"}${a ? ` · ${AWAY_META[a.kind].label}` : ""}`}>
                      <span className="d">{fromISO(p.d).getDate()}</span>{p.total > 0 && <span className="n num">{p.total}</span>}
                      {a && <Icon name={AWAY_META[a.kind].icon} size={10} />}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="sm-legend">{TILES.map((t) => <span key={t.k} className={`sk-${t.kind}`}><i />{t.short}</span>)}</div>
          </section>

          {/* Companies */}
          <section className="card sm-card">
            <div className="sm-card-head">
              <h2>Companies <span className="badge" style={{ marginLeft: 4 }}>{touched.length}</span></h2>
              {kind && <button className="chip on" onClick={() => setKind(null)}>{TILES.find((t) => t.kind === kind)?.label}<Icon name="x" size={11} /></button>}
              <div className="sm-co-tools">
                <div className="sm-search"><Icon name="search" size={14} /><input className="input sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a company" aria-label="Find a company" /></div>
                <select className="select sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort companies">
                  <option value="touches">Most activity</option><option value="recent">Most recent</option><option value="name">A–Z</option>
                </select>
              </div>
            </div>
            {companies.length === 0 ? <p className="faint" style={{ margin: "8px 2px 4px", fontSize: 13 }}>{touched.length ? "No companies match." : "No company activity in this period."}</p> : (
              <div className="sm-cos">
                {companies.map((c) => {
                  const co = data.companies[c.id];
                  const st = co ? stageOf(co, stats[c.id]).stage : undefined;
                  return (
                    <button key={c.id} className={`sm-co ${st ? `st-${st}` : ""}`} onClick={() => setPreview(c.id)} aria-label={`Preview ${c.name}`}>
                      <CompanyAvatar name={c.name} size="sm" />
                      <span className="sm-co-main">
                        <span className="sm-co-name">{c.name}</span>
                        <span className="sm-co-sub">{st && <span className="sm-co-stage">{STAGE_LABEL[st]}</span>}{co?.sector && <span className="faint">{co.sector}</span>}</span>
                      </span>
                      <span className="sm-co-side">
                        <span className="sm-co-kinds">{TILES.filter((t) => c.kinds.has(t.kind)).map((t) => <span key={t.k} className={`sk-${t.kind}`} title={t.label}><Icon name={t.icon} size={11} /></span>)}</span>
                        <span className="sm-co-meta num">{plural(c.touches, "touch", "touches")} · {formatDayMonth(c.last)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Highlights rail */}
        <aside className="sm-side">
          <section className="card sm-card">
            <div className="sm-card-head"><h2>Highlights</h2></div>
            {s.completedWork.length === 0 && s.keyWork.length === 0 ? <p className="faint" style={{ fontSize: 13, margin: 0 }}>IC meetings, finished notes and completed tasks show up here.</p> : (
              <ul className="sm-hl">
                {s.completedWork.map((w, i) => {
                  const ic = /meeting —/.test(w), note = /^(Pre|Post)-IC note/.test(w);
                  const decision = w.match(/\(([^)]+)\)$/)?.[1];
                  return (
                    <li key={i} className={ic ? "sk-ics" : note ? (w.startsWith("Pre") ? "sk-preIc" : "sk-postIc") : "sk-other"}>
                      <span className="sm-hl-icon"><Icon name={ic ? "ics" : note ? (w.startsWith("Pre") ? "preIc" : "postIc") : "check"} size={12} /></span>
                      <span>{decision ? w.replace(/\s*\([^)]+\)$/, "") : w}{decision && <span className={`sm-decision d-${decision.toLowerCase().replace(/\W+/g, "")}`}>{decision}</span>}</span>
                    </li>
                  );
                })}
                {s.keyWork.map((k) => <li key={k.date} className="sk-other"><span className="sm-hl-icon"><Icon name="star" size={12} /></span><span><span className="faint">{formatDayMonth(k.date)} · </span>{k.text}</span></li>)}
              </ul>
            )}
          </section>
          <section className="card sm-card">
            <div className="sm-card-head"><h2>Follow-ups</h2>{s.pendingFollowups.length > 0 && <span className="badge brand">{s.pendingFollowups.length}</span>}
              <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => ui.navigate({ page: "followups" })}>Open<Icon name="right" size={13} /></button></div>
            {s.pendingFollowups.length === 0 ? <p className="faint" style={{ fontSize: 13, margin: 0 }}>Nothing pending. 🎉</p> : (
              <ul className="sm-fu">
                {s.pendingFollowups.slice(0, 8).map((f) => {
                  const late = diffDays(f.dueDate, today) < 0;
                  return (
                    <li key={f.id}>
                      <span className="sm-fu-task">{f.companyId && <b>{companyName(data, f.companyId)} · </b>}{f.task}</span>
                      <span className={`sm-fu-due ${late ? "late" : ""}`}>{relativeDue(f.dueDate, today)}</span>
                    </li>
                  );
                })}
                {s.pendingFollowups.length > 8 && <li className="faint" style={{ fontSize: 12.5 }}>+{s.pendingFollowups.length - 8} more</li>}
              </ul>
            )}
          </section>
        </aside>
      </div>
      {preview && <CompanyPreview companyId={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

export const WeeklySummaryPage = () => <SummaryPage key="week" mode="week" />;
export const MonthlySummaryPage = () => <SummaryPage key="month" mode="month" />;
