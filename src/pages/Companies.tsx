import { CompanyJourney, EditActivityModal } from "../team/CompanyJourney";
import { DealTeamBar } from "../team/DealTeam";
import { Comments } from "../team/Comments";
import { evalsForCompany, useStartEvaluation } from "../logic/evals";
import { evalProgress } from "../domain/evaluation";
import { pushRecent } from "../logic/recent";
import { DeckButton } from "../ui/DeckButton";
import { useEffect, useMemo, useState } from "react";
import type { Company, EntryKind } from "../domain/types";
import { KIND_META } from "../domain/options";
import { useData, useUI } from "../state/AppState";
import { companyStats, companyTimeline, knownSectors } from "../logic/selectors";
import { formatDate, formatDayMonth, formatTime, relativeDue, todayISO } from "../lib/dates";
import { matchScore, normName } from "../lib/text";
import { CompanyCard } from "../ui/CompanyCard";
import { CompanyAvatar, EmptyState, Field, Modal, Pill, Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import { openPreview } from "../logic/decks";
import { TemplatePickerButton } from "../ui/TemplateBits";
import { linkedinUrl } from "../logic/prospects";
import type { DealStage } from "../domain/types";
import { STAGES, stageOf } from "../domain/pipeline";
import { CompanyPreview, StagePill, useStageChange } from "../ui/CompanyPreview";
import { FilesPanel } from "./Files";
import { CompanyNotes, NotesBadge } from "../ui/NoteBits";
import { notesForCompany, noteTitleOf } from "../logic/notes";
import { NO_SECTOR, sectorKey } from "../logic/prospects";
import { CustomFieldInputs, NextStepEditor, ago } from "../ui/DealBits";
import { FounderBriefButton } from "../ui/FounderBrief";
import { ROUNDS, SOURCES } from "../domain/pipeline";
import { dealRows, dismissDup, duplicatePairs, mergedCompany, similarCompanies, type DupPair } from "../logic/deals";

type Sort = "recent" | "az" | "active";
const FILTERS: { value: EntryKind | "all"; label: string }[] = [
  { value: "all", label: "All" }, { value: "calls", label: "Calls" }, { value: "ics", label: "IC" }, { value: "outreach", label: "Outreach" },
  { value: "preIc", label: "Pre-IC" }, { value: "postIc", label: "Post-IC" },
];

export function CompaniesPage() {
  const { data } = useData();
  const ui = useUI();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [filter, setFilter] = useState<EntryKind | "all">("all");
  const [stage, setStage] = useState<DealStage | "all">("all");
  // CHANGED: sector filter (multi-select), in a collapsible block.
  const [sectors, setSectors] = useState<Set<string>>(new Set());
  const [secOpen, setSecOpen] = useState(() => { try { return localStorage.getItem("dealdesk.coSectorsOpen") !== "0"; } catch { return true; } });
  const [view, setView] = useState<"table" | "cards">(() => { try { return (localStorage.getItem("dealdesk.coView") as "table" | "cards") || "table"; } catch { return "table"; } });
  const [preview, setPreview] = useState<string | null>(null);
  const stats = useMemo(() => companyStats(data), [data]);
  const pickView = (v: "table" | "cards") => { setView(v); try { localStorage.setItem("dealdesk.coView", v); } catch { /* ignore */ } };

  // Companies after every filter except sector — used for the sector counts.
  const base = useMemo(() => {
    let arr = Object.values(stats);
    if (filter !== "all") arr = arr.filter((s) => (s.kinds[filter] ?? 0) > 0);
    if (stage !== "all") arr = arr.filter((s) => stageOf(s.company, s).stage === stage);
    return arr;
  }, [stats, filter, stage]);
  const sectorList = useMemo(() => {
    const m = new Map<string, { key: string; labels: Map<string, number>; n: number }>();
    for (const s of Object.values(stats)) {
      const key = sectorKey(s.company.sector);
      const e = m.get(key) ?? { key, labels: new Map(), n: 0 };
      const lbl = s.company.sector?.trim() || "No sector";
      e.labels.set(lbl, (e.labels.get(lbl) ?? 0) + 1);
      m.set(key, e);
    }
    for (const s of base) m.get(sectorKey(s.company.sector))!.n++;
    return [...m.values()].map((e) => ({ key: e.key, label: [...e.labels.entries()].sort((a, b) => b[1] - a[1])[0][0], n: e.n }))
      .sort((a, b) => Number(a.key === NO_SECTOR) - Number(b.key === NO_SECTOR) || b.n - a.n || a.label.localeCompare(b.label));
  }, [stats, base]);
  const toggleSector = (k: string) => setSectors((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const toggleSecOpen = () => setSecOpen((o) => { try { localStorage.setItem("dealdesk.coSectorsOpen", o ? "0" : "1"); } catch { /* ignore */ } return !o; });

  const list = useMemo(() => {
    let arr = base;
    if (sectors.size) arr = arr.filter((s) => sectors.has(sectorKey(s.company.sector)));
    if (q.trim()) arr = arr.filter((s) => matchScore(s.company.name, q) || matchScore(s.company.sector ?? "", q) || matchScore(s.company.founder ?? "", q));
    return arr.sort((a, b) => {
      if (q.trim()) { const d = matchScore(b.company.name, q) - matchScore(a.company.name, q); if (d) return d; }
      if (sort === "az") return a.company.name.localeCompare(b.company.name);
      if (sort === "active") return b.total - a.total || (b.lastDate ?? "").localeCompare(a.lastDate ?? "");
      return (b.lastDate ?? "").localeCompare(a.lastDate ?? "") || a.company.name.localeCompare(b.company.name);
    });
  }, [base, q, sort, sectors]);

  const total = Object.keys(data.companies).length;
  const stageCounts = useMemo(() => {
    const c: Partial<Record<DealStage, number>> = {};
    for (const s of Object.values(stats)) { const k = stageOf(s.company, s).stage; c[k] = (c[k] ?? 0) + 1; }
    return c;
  }, [stats]);
  return (
    <div>
      <div className="page-head">
        <div><h1>Companies</h1><div className="sub">{total} {total === 1 ? "company" : "companies"} from your daily logs. Click a row to preview; open it for the full history.</div></div>
        <div className="seg" role="tablist" aria-label="View">
          <button className={view === "table" ? "on" : ""} onClick={() => pickView("table")} aria-selected={view === "table"}><Icon name="sheet" size={13} /> Table</button>
          <button className={view === "cards" ? "on" : ""} onClick={() => pickView("cards")} aria-selected={view === "cards"}><Icon name="dashboard" size={13} /> Cards</button>
        </div>
      </div>
      <div className="row wrap" style={{ marginBottom: 16, gap: 12 }}>
        <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 420 }}>
          <span style={{ position: "absolute", left: 12, top: 11, color: "var(--text-3)" }}><Icon name="search" /></span>
          <input className="input" style={{ paddingLeft: 36 }} placeholder="Search by company, sector or founder" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search companies" />
        </div>
        <Segmented value={filter} onChange={setFilter} options={FILTERS} />
        <select className="select" style={{ width: "auto" }} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="recent">Recently active</option><option value="active">Most activity</option><option value="az">A–Z</option>
        </select>
      </div>
      <DuplicatesNotice />
      {total > 0 && (
        <div className="stage-legend" role="group" aria-label="Filter by stage">
          <button className={`stage-chip ${stage === "all" ? "on" : ""}`} aria-pressed={stage === "all"} onClick={() => setStage("all")}>All<span className="num">{total}</span></button>
          {STAGES.map((s) => (
            <button key={s.value} className={`stage-chip st-${s.value} ${stage === s.value ? "on" : ""}`} aria-pressed={stage === s.value} disabled={!stageCounts[s.value] && stage !== s.value}
              onClick={() => setStage(stage === s.value ? "all" : s.value)} title={s.hint}>
              <span className="sw" />{s.label}<span className="num">{stageCounts[s.value] ?? 0}</span>
            </button>
          ))}
        </div>
      )}
      {total > 0 && sectorList.length > 1 && (
        <div className={`sector-block ${secOpen ? "open" : ""}`}>
          <div className="sb-head">
            <button className="sb-toggle" onClick={toggleSecOpen} aria-expanded={secOpen}>
              <span className="sb-caret"><Icon name="down" size={13} /></span>Sectors<span className="faint num">{sectorList.filter((x) => x.key !== NO_SECTOR).length}</span>
            </button>
            {sectors.size > 0 && <span className="sb-picked">{sectorList.filter((x) => sectors.has(x.key)).map((x) => x.label).join(", ")} · {list.length} {list.length === 1 ? "company" : "companies"}</span>}
            {sectors.size > 0 && <button className="btn ghost sm" onClick={() => setSectors(new Set())}>Clear</button>}
          </div>
          {secOpen && (
            <div className="sb-chips" role="group" aria-label="Filter by sector">
              {sectorList.map((x) => (
                <button key={x.key} className={`chip sb-chip ${sectors.has(x.key) ? "on" : ""}`} aria-pressed={sectors.has(x.key)} disabled={!x.n && !sectors.has(x.key)} onClick={() => toggleSector(x.key)}>
                  {x.label}<span className="num">{x.n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {total === 0 ? (
        <div className="card"><EmptyState icon="building" title="No companies yet" action={<button className="btn soft" onClick={() => ui.navigate({ page: "log" })}>Log today’s work</button>}>Every company you mention in a daily log shows up here automatically.</EmptyState></div>
      ) : list.length === 0 ? (
        <div className="card"><EmptyState icon="search" title="No matches">Try a different name, sector or filter.</EmptyState></div>
      ) : view === "cards" ? (
        <div className="company-grid">
          {list.map((s) => <div key={s.company.id} className="cc-wrap"><CompanyCard company={s.company} stats={s} stage={stageOf(s.company, s).stage} onClick={() => setPreview(s.company.id)} /><NotesBadge companyId={s.company.id} />
                  {/* CHANGED: hover quick actions */}
                  <div className="cc-quick">
                    <button className="qa" onClick={() => ui.navigate({ page: "log", open: "calls", prefill: s.company.name })} title="Log a call"><Icon name="calls" size={13} />Log call</button>
                    <button className="qa" onClick={() => ui.navigate({ page: "company", companyId: s.company.id, tab: "notes" })} title="Add a note"><Icon name="edit" size={13} />Note</button>
                    <DeckButton companyId={s.company.id} compact />
                  </div>
                </div>)}
        </div>
      ) : (
        <div className="card table-card">
          <table className="data-table">
            <thead><tr><th>Company</th><th>Stage</th><th className="hide-sm">Sector</th><th className="hide-sm">Founder</th><th className="r">Activity</th><th className="r hide-sm">Follow-ups</th><th className="r">Last</th></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.company.id} tabIndex={0} onClick={() => setPreview(s.company.id)} onKeyDown={(e) => { if (e.key === "Enter") setPreview(s.company.id); }}>
                  <td><div className="row" style={{ gap: 9 }}><CompanyAvatar name={s.company.name} size="sm" /><b>{s.company.name}</b><NotesBadge companyId={s.company.id} /><DeckButton companyId={s.company.id} compact /></div></td>
                  <td><StagePill stage={stageOf(s.company, s).stage} /></td>
                  <td className="hide-sm muted">{s.company.sector || "—"}</td>
                  <td className="hide-sm muted">{s.company.founder || "—"}</td>
                  <td className="r num">{s.total}</td>
                  <td className="r num hide-sm">{s.openFollowups || <span className="faint">—</span>}</td>
                  <td className="r faint num">{s.lastDate ? formatDayMonth(s.lastDate) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {preview && <CompanyPreview companyId={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

export function CompanyDetailPage() {
  const { data, updateCompany, upsertFollowup } = useData();
  const ui = useUI();
  const id = ui.route.companyId ?? "";
  const company = data.companies[id];
  const [editing, setEditing] = useState(false);
  const [editAct, setEditAct] = useState<{ date: string; kind: EntryKind; entryId: string } | null>(null);
  const [tab, setTab] = useState<"overview" | "timeline" | "notes" | "files" | "followups" | "comments" | "ic">(ui.route.tab === "ic" ? "overview" : ui.route.tab ?? "overview");
  const coComments = Object.values(data.comments ?? {}).filter((c) => c.companyId === id).length;
  const stats = useMemo(() => companyStats(data)[id], [data, id]);
  useEffect(() => { if (company) pushRecent("company", id); }, [id, !!company]); // eslint-disable-line react-hooks/exhaustive-deps
  const stageCtl = useStageChange();
  const startEval = useStartEvaluation();
  const timeline = useMemo(() => (company ? companyTimeline(data, id) : []), [data, id, company]);
  const fmt = data.settings.dateFormat;
  const row = useMemo(() => dealRows(data).find((r) => r.company.id === id), [data, id]);

  if (!company) return <div className="card" style={{ marginTop: 24 }}><EmptyState icon="building" title="Company not found" action={<button className="btn" onClick={() => ui.navigate({ page: "companies" })}>All companies</button>} /></div>;

  const stage = stageOf(company, stats).stage;
  const passAfter = stageCtl.passAfter;
  // Group by date for a readable timeline.
  const byDate: [string, typeof timeline][] = [];
  for (const ev of timeline) {
    const last = byDate[byDate.length - 1];
    if (last && last[0] === ev.date) last[1].push(ev); else byDate.push([ev.date, [ev]]);
  }
  const open = Object.values(data.followups).filter((f) => f.companyId === id && f.status === "pending");
  const allFus = Object.values(data.followups).filter((f) => f.companyId === id).sort((x, y) => Number(x.status === "completed") - Number(y.status === "completed") || x.dueDate.localeCompare(y.dueDate));
  const coNotes = notesForCompany(data, id);
  const coFiles = Object.values(data.files ?? {}).filter((f) => f.companyId === id);
  const coEvals = evalsForCompany(data.evals, id);
  const timelineEl = (groups: [string, typeof timeline][]) => (
    <div className="co-tl">
      {groups.map(([date, evs]) => evs.map((ev, i) => (
        <div className={`co-tl-item tl-item k-${ev.countKind ?? ev.kind}`} key={ev.key} style={{ padding: "8px 0" }}>
          <div className="co-tl-date">{i === 0 ? formatDayMonth(date) : ""}{i === 0 && <div className="faint" style={{ fontSize: 11 }}>{date.slice(0, 4)}</div>}</div>
          <div className="tl-rail"><span className="tl-dot" /></div>
          <div className="tl-body">
            <span className="tl-label">{ev.kind === "followup" ? "Follow-up" : ev.kind === "other" ? ev.label : KIND_META[ev.kind as EntryKind]?.singular}{ev.time ? ` · ${formatTime(ev.time)}` : ""}</span>
            <span className="tl-title">{ev.headline}</span>
            <div className="row wrap" style={{ gap: 6 }}>
              {ev.status && ev.kind !== "other" && !ev.headline.toLowerCase().includes(ev.status.toLowerCase()) && <Pill tone={ev.tone}>{ev.status}</Pill>}
              {ev.docLink && <a href={ev.docLink} target="_blank" rel="noreferrer noopener" style={{ fontSize: 12.5, display: "inline-flex", gap: 4, alignItems: "center" }}><Icon name="link" size={12} />Document</a>}
              {ev.docFileId && data.files?.[ev.docFileId] && <button className="linklike" onClick={() => openPreview(data.files![ev.docFileId!])} style={{ fontSize: 12.5, display: "inline-flex", gap: 4, alignItems: "center" }}><Icon name="sheet" size={12} />{data.files[ev.docFileId].name}</button>}
              {/* CHANGED (Deal Desk): edit the activity right here */}
              {ev.entryId && ev.kind !== "followup" && ev.kind !== "quick" && <button className="btn ghost sm" style={{ height: 24, padding: "0 6px" }} onClick={() => setEditAct({ date: ev.date, kind: ev.kind as EntryKind, entryId: ev.entryId! })}><Icon name="edit" size={12} />Edit</button>}
              {ev.kind === "followup" && <button className="btn ghost sm" style={{ height: 24, padding: "0 6px" }} onClick={() => setTab("followups")}><Icon name="edit" size={12} />Edit</button>}
              {ev.kind !== "followup" && <button className="btn ghost sm" style={{ height: 24, padding: "0 6px" }} onClick={() => ui.navigate({ page: "log", date: ev.date })}>Open day</button>}
              {/* CHANGED: pass right after this activity */}
              {ev.kind !== "followup" && stage !== "passed" && <button className="btn ghost sm tl-pass" style={{ height: 24, padding: "0 6px" }} onClick={() => passAfter(company, ev.date, (ev.kind === "other" ? ev.label : KIND_META[ev.kind as EntryKind]?.singular) || "activity")} title="Mark the deal passed after this">Pass</button>}
            </div>
            {ev.notes && <span className="tl-sub" style={{ whiteSpace: "pre-wrap" }}>{ev.notes}</span>}
            {stage === "passed" && company.passedAfter?.date === ev.date && i === evs.length - 1 && (
              <div className="tl-passed"><Icon name="x" size={12} /><b>Passed here</b>{company.passReason ? <span> · {company.passReason}</span> : null}</div>
            )}
          </div>
        </div>
      )))}
    </div>
  );

  return (
    <div className="page-narrow">
      <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => ui.back()}><Icon name="left" size={14} />Back</button>
      <div className="page-head" style={{ marginTop: 8 }}>
        <div className="co-head">
          <CompanyAvatar name={company.name} size="lg" />
          <div>
            <h1>{company.name}</h1>
            <div className="co-meta">
              <span>Sector: <b style={{ color: "var(--text)" }}>{company.sector || "—"}</b></span>
              {company.founder && <span>Founder: <b style={{ color: "var(--text)" }}>{company.founder}</b></span>}
              {stats?.firstDate && <span>First logged {formatDate(stats.firstDate, fmt)}</span>}
            </div>
          </div>
        </div>
        <div className="row wrap">
          <select className="select stage-select" value={stageOf(company, stats).stage} onChange={(e) => stageCtl.change(company, e.target.value as DealStage)} aria-label="Pipeline stage">
            {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <button className="btn" onClick={() => setEditing(true)}><Icon name="edit" size={14} />Edit details</button>
          <button className="btn primary" onClick={() => ui.navigate({ page: "log", open: "calls", prefill: company.name })}><Icon name="plus" size={14} />Log a call</button>
          <button className="btn" onClick={() => ui.navigate({ page: "log", open: "followup", prefill: company.name })}><Icon name="flag" size={14} />Add follow-up</button>
          <TemplatePickerButton company={company.name} />
          <FounderBriefButton companyId={company.id} />
        </div>
      </div>

      <div className="stat-strip" style={{ marginBottom: 18 }}>
        {(["calls", "ics", "outreach", "preIc", "postIc", "other"] as EntryKind[]).map((k) => (
          <div key={k}><div className="v">{stats?.kinds[k] ?? 0}</div><div className="l">{k === "other" ? "Other tasks" : KIND_META[k].label}</div></div>
        ))}
      </div>

      {/* CHANGED: tabs instead of one long page */}
      {/* CHANGED (Deal Desk): owner, whose move, followers and hand-over */}
      <CompanyJourney c={company} stage={stage} onStage={(st) => stageCtl.change(company, st)} />
      <DealTeamBar c={company} />
      {editAct && <EditActivityModal {...editAct} company={company} onClose={() => setEditAct(null)} />}
      <div className="co-tabs" role="tablist" aria-label="Company sections">
        {([["overview", "Overview", 0], ["timeline", "Timeline", timeline.length], ["notes", "Notes", coNotes.length], ["files", "Files & deck", coFiles.length], ["followups", "Follow-ups", allFus.length], ["comments", "Comments", coComments]] as const).map(([k, l, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}{k !== "overview" && <span className="num">{n}</span>}</button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="co-overview">
          <div className="stack">
            {/* CHANGED: next step + last touch */}
            <div className="card card-pad">
              <div className="row" style={{ marginBottom: 8 }}><div className="eyebrow" style={{ flex: 1 }}>Next step</div>{row?.last && <span className={`faint ${row.last.days >= 14 ? "warn-text" : ""}`} style={{ fontSize: 12 }}>Last touch: {row.last.what} · {ago(row.last.days)}</span>}</div>
              <NextStepEditor company={company} />
              {!company.nextStep && row?.next?.fromFollowup && <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>Next open follow-up: {row.next.text}</div>}
            </div>
            {open.length > 0 && (
              <div className="notice warn">
                <Icon name="flag" />
                <div>{open.map((f) => <div key={f.id}><b>{f.task}</b> — due {formatDate(f.dueDate, fmt)}</div>)}</div>
              </div>
            )}
            {(stage === "ic" || stage === "termsheet") && <div className="notice"><Icon name="ics" /><div><b>At IC.</b> {company.ic?.date ? `IC on ${formatDate(company.ic.date, fmt)}. ` : ""}<button className="linklike" onClick={() => ui.navigate({ page: "ic" })}>Votes, checklist and notes on the IC page →</button></div></div>}
            {company.passReason && stageOf(company, stats).stage === "passed" && <div className="notice"><Icon name="info" /><div><b>Passed:</b> {company.passReason}</div></div>}
            <div className="card">
              <div className="card-head"><h2>Latest activity</h2>{timeline.length > 5 && <button className="btn ghost sm" onClick={() => setTab("timeline")}>All {timeline.length}<Icon name="right" size={14} /></button>}</div>
              <div className="card-body">{timeline.length === 0 ? <EmptyState icon="activity" title="No activity yet" /> : timelineEl(byDate.slice(-3).reverse().map(([d, evs]) => [d, [...evs].reverse()] as [string, typeof timeline]).slice(0, 5))}</div>
            </div>
            <div className="card">
              <div className="card-head"><h2>Notes</h2><button className="btn ghost sm" onClick={() => setTab("notes")}>{coNotes.length ? `All ${coNotes.length}` : "Add"}<Icon name="right" size={14} /></button></div>
              <div className="card-body">{coNotes.length === 0 ? <p className="faint" style={{ margin: 0, fontSize: 13 }}>No notes yet.</p> : coNotes.slice(0, 3).map((n) => <div key={n.id} className="co-ov-note"><Icon name={n.pinned ? "pin" : "edit"} size={13} /><span>{noteTitleOf(n)}</span></div>)}</div>
            </div>
          </div>
          <div className="stack">
            {/* CHANGED: details — round, source, website, your own fields */}
            <div className="card card-pad">
              <div className="eyebrow" style={{ marginBottom: 8 }}>Details</div>
              <dl className="co-details">
                <div><dt>Round</dt><dd>{company.round || "—"}</dd></div>
                <div><dt>Source</dt><dd>{company.source || "—"}</dd></div>
                {company.website && <div><dt>Website</dt><dd><a href={/^https?:/.test(company.website) ? company.website : `https://${company.website}`} target="_blank" rel="noreferrer noopener">{company.website.replace(/^https?:\/\/(www\.)?/, "")}</a></dd></div>}
              </dl>
              <CustomFieldInputs company={company} fields={data.settings.customFields ?? []} />
            </div>
            {(company.phone || company.email || company.linkedin) && (
              <div className="card card-pad">
                <div className="eyebrow" style={{ marginBottom: 4 }}>Founder contact{company.founder ? ` · ${company.founder}` : ""}</div>
                {company.phone && <ContactRow icon="calls" value={company.phone} />}
                {company.email && <ContactRow icon="mail" value={company.email} />}
                {company.linkedin && <ContactRow icon="link" value={company.linkedin} href={linkedinUrl(company.linkedin)} />}
              </div>
            )}
            <div className="card card-pad">
              <div className="row" style={{ marginBottom: 8 }}><div className="eyebrow" style={{ flex: 1 }}>Evaluations</div>
                <button className="btn sm soft" onClick={() => void startEval({ company: company.name })}><Icon name="clipboard" size={13} />Start</button></div>
              {coEvals.length === 0 ? <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>Fill the Master Format sheet live on your next call.</p> : coEvals.slice(0, 4).map((ev) => (
                <button key={ev.id} className="co-eval" onClick={() => ui.navigate({ page: "eval", evalId: ev.id })}>
                  <span>{formatDayMonth(ev.date)} {ev.date.slice(0, 4)}</span>
                  {ev.verdict && <span className={`ev-verdict v-${ev.verdict}`}>{ev.verdict === "strong" ? "Strong" : ev.verdict === "maybe" ? "Maybe" : "Pass"}</span>}
                  <span className="faint num" style={{ marginLeft: "auto" }}>{Math.round(evalProgress(ev) * 100)}%</span>
                </button>
              ))}
            </div>
            <div className="card card-pad">
              <div className="eyebrow" style={{ marginBottom: 8 }}>Pitch deck & files</div>
              <div className="row wrap" style={{ gap: 6 }}><DeckButton companyId={company.id} allowAdd /></div>
              <button className="linklike" style={{ marginTop: 10, fontSize: 12.5 }} onClick={() => setTab("files")}>{coFiles.length ? `${coFiles.length} ${coFiles.length === 1 ? "file" : "files"}` : "Add files"} →</button>
            </div>
          </div>
        </div>
      )}

      {tab === "timeline" && (
        <div className="card">
          <div className="card-head"><h2>Timeline</h2><span className="faint" style={{ fontSize: 12.5 }}>{timeline.length} entries</span></div>
          <div className="card-body">{timeline.length === 0 ? <EmptyState icon="activity" title="No activity yet" /> : timelineEl(byDate)}</div>
        </div>
      )}

      {tab === "notes" && (
        <div className="card">
          <div className="card-head"><h2>Notes</h2><button className="btn ghost sm" onClick={() => ui.navigate({ page: "notes", companyId: company.id, nonce: Date.now() })}>Open in Notes<Icon name="right" size={14} /></button></div>
          <div className="card-body"><CompanyNotes company={company} /></div>
        </div>
      )}

      {tab === "files" && (
        <div className="card">
          <div className="card-head"><h2>Files &amp; pitch deck</h2><span className="faint" style={{ fontSize: 12.5 }}>Data room docs, decks, models. Click here and press Ctrl+V to paste.</span></div>
          <div className="card-body"><FilesPanel companyId={company.id} /></div>
        </div>
      )}

      {/* CHANGED (Deal Desk): team discussion with @mentions */}
      {tab === "comments" && <Comments companyId={company.id} />}

      {tab === "followups" && (
        <div className="card">
          <div className="card-head"><h2>Follow-ups</h2><button className="btn sm" onClick={() => ui.navigate({ page: "log", open: "followup", prefill: company.name })}><Icon name="plus" size={13} />Add follow-up</button></div>
          <div className="card-body">
            {allFus.length === 0 ? <p className="faint" style={{ margin: 0, fontSize: 13 }}>No follow-ups for {company.name}.</p> : (
              <div className="co-fus">
                {allFus.map((f) => (
                  <div key={f.id} className={`co-fu ${f.status === "completed" ? "done" : ""}`}>
                    <button className={`check ${f.status === "completed" ? "on" : ""}`} aria-label={f.status === "completed" ? "Mark as pending" : "Mark as done"}
                      onClick={() => upsertFollowup({ ...f, status: f.status === "completed" ? "pending" : "completed", completedAt: f.status === "completed" ? undefined : new Date().toISOString(), updatedAt: new Date().toISOString() })}><Icon name="check" size={12} /></button>
                    <span className="co-fu-task">{f.task}</span>
                    <span className={`co-fu-due ${f.status === "pending" && f.dueDate < todayISO() ? "late" : ""}`}>{f.status === "completed" ? "Done" : relativeDue(f.dueDate)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {stageCtl.modal}
      {editing && <EditCompanyModal company={company} onClose={() => setEditing(false)} onSave={async (c) => {
        const clash = Object.values(data.companies).find((x) => x.id !== c.id && normName(x.name) === normName(c.name));
        if (clash) { ui.toast(`“${clash.name}” already exists`); return; }
        await updateCompany(c); setEditing(false); ui.toast("Company updated");
      }} />}
    </div>
  );
}

function EditCompanyModal({ company, onClose, onSave }: { company: Company; onClose: () => void; onSave: (c: Company) => void }) {
  const { data } = useData();
  const [v, setV] = useState({ name: company.name, sector: company.sector ?? "", founder: company.founder ?? "", phone: company.phone ?? "", email: company.email ?? "", linkedin: company.linkedin ?? "", website: company.website ?? "", round: company.round ?? "", source: company.source ?? "" });
  const sectors = knownSectors(data);
  const similar = similarCompanies(data, { name: v.name, website: v.website, email: v.email }, company.id).filter((x) => x.why !== "Same name");
  return (
    <Modal title="Edit company" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!v.name.trim()} onClick={() => onSave({ ...company, name: v.name.trim(), sector: v.sector.trim(), founder: v.founder.trim(), phone: v.phone.trim(), email: v.email.trim(), linkedin: v.linkedin.trim(), website: v.website.trim(), round: v.round.trim(), source: v.source.trim(), updatedAt: new Date().toISOString() })}>Save</button>
    </>}>
      <div className="stack">
        <Field label="Company name" htmlFor="co-name"><input id="co-name" className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Sector" optional htmlFor="co-sector"><input id="co-sector" className="input" list="co-sectors" value={v.sector} onChange={(e) => setV({ ...v, sector: e.target.value })} /><datalist id="co-sectors">{sectors.map((s) => <option key={s} value={s} />)}</datalist></Field>
        <Field label="Founder" optional htmlFor="co-founder"><input id="co-founder" className="input" value={v.founder} onChange={(e) => setV({ ...v, founder: e.target.value })} /></Field>
        <div className="grid-2">
          <Field label="Phone" optional htmlFor="co-phone"><input id="co-phone" className="input" inputMode="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
          <Field label="Email" optional htmlFor="co-email"><input id="co-email" className="input" inputMode="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        </div>
        <Field label="LinkedIn" optional htmlFor="co-li"><input id="co-li" className="input" value={v.linkedin} onChange={(e) => setV({ ...v, linkedin: e.target.value })} placeholder="linkedin.com/in/…" /></Field>
        {/* CHANGED: website, round, source */}
        <Field label="Website" optional htmlFor="co-web"><input id="co-web" className="input" value={v.website} onChange={(e) => setV({ ...v, website: e.target.value })} placeholder="guardex.ai" /></Field>
        <div className="grid-2">
          <Field label="Round" optional htmlFor="co-round"><input id="co-round" className="input" list="co-rounds" value={v.round} onChange={(e) => setV({ ...v, round: e.target.value })} /><datalist id="co-rounds">{ROUNDS.map((r) => <option key={r} value={r} />)}</datalist></Field>
          <Field label="Source" optional htmlFor="co-source"><input id="co-source" className="input" list="co-sources" value={v.source} onChange={(e) => setV({ ...v, source: e.target.value })} /><datalist id="co-sources">{SOURCES.map((r) => <option key={r} value={r} />)}</datalist></Field>
        </div>
        {similar.length > 0 && <div className="notice warn"><Icon name="info" /><div>Looks like {similar.map((x) => `“${x.company.name}” (${x.why.toLowerCase()})`).join(", ")}. You can merge them from Companies → Possible duplicates.</div></div>}
      </div>
    </Modal>
  );
}

function ContactRow({ icon, value, href }: { icon: string; value: string; href?: string }) {
  const ui = useUI();
  return (
    <div className="contact-row">
      <span className="faint"><Icon name={icon} size={15} /></span>
      <span className="v">{value}</span>
      {href
        ? <a className="btn ghost sm" href={href} target="_blank" rel="noreferrer noopener">Open<Icon name="arrow" size={12} /></a>
        : <button className="btn ghost sm" onClick={async () => { try { await navigator.clipboard.writeText(value); ui.toast("Copied"); } catch { ui.toast(value); } }}><Icon name="copy" size={13} />Copy</button>}
    </div>
  );
}

/** CHANGED: possible duplicate companies, with a guided merge. */
function DuplicatesNotice() {
  const { data } = useData();
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const pairs = useMemo(() => duplicatePairs(data), [data, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pairs.length && !open) return null;
  return (
    <>
      {pairs.length > 0 && <div className="notice warn dup-notice"><Icon name="info" /><div><b>{pairs.length} possible duplicate{pairs.length === 1 ? "" : "s"}</b> — e.g. “{pairs[0].a.name}” and “{pairs[0].b.name}”.</div>
        <button className="btn sm" onClick={() => setOpen(true)}>Review</button></div>}
      {open && <DuplicatesModal pairs={pairs} onChange={() => setTick((t) => t + 1)} onClose={() => setOpen(false)} />}
    </>
  );
}

function DuplicatesModal({ pairs, onChange, onClose }: { pairs: DupPair[]; onChange: () => void; onClose: () => void }) {
  const { data, mergeCompanies } = useData();
  const ui = useUI();
  const stats = useMemo(() => companyStats(data), [data]);
  const [busy, setBusy] = useState<string | null>(null);
  const merge = async (keep: DupPair["a"], drop: DupPair["a"]) => {
    const ok = await ui.confirm({ title: `Merge “${drop.name}” into “${keep.name}”?`, body: `All of ${drop.name}’s activity, notes, files, evaluations and follow-ups move to ${keep.name}, missing details are filled in, and “${drop.name}” is removed. This can’t be undone.`, confirmLabel: "Merge" });
    if (!ok) return;
    setBusy(keep.id + drop.id);
    try { await mergeCompanies(mergedCompany(keep, drop), drop.id); ui.toast(`Merged into ${keep.name}`); onChange(); }
    catch (e) { ui.toast((e as Error).message || "Merge failed"); } finally { setBusy(null); }
  };
  const side = (c: DupPair["a"]) => {
    const st = stats[c.id];
    return <div className="dup-side"><CompanyAvatar name={c.name} size="sm" /><div><b>{c.name}</b><div className="faint">{[c.founder, c.sector].filter(Boolean).join(" · ") || "—"}</div><div className="faint">{st?.total ?? 0} activities{st?.lastDate ? ` · last ${formatDayMonth(st.lastDate)}` : ""}</div></div></div>;
  };
  return (
    <Modal wide title="Possible duplicates" onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      {pairs.length === 0 ? <p className="faint">All sorted.</p> : (
        <div className="stack">
          {pairs.map((p) => (
            <div key={p.a.id + p.b.id} className="dup-pair">
              <div className="dup-why">{p.why}</div>
              <div className="dup-row">{side(p.a)}<Icon name="repeat" size={14} />{side(p.b)}</div>
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm primary" disabled={!!busy} onClick={() => void merge(p.a, p.b)}>Keep “{p.a.name}”</button>
                <button className="btn sm primary" disabled={!!busy} onClick={() => void merge(p.b, p.a)}>Keep “{p.b.name}”</button>
                <button className="btn sm ghost" onClick={() => { dismissDup(p.a.id, p.b.id); onChange(); }}>Not duplicates</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
