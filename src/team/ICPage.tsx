import { icPackHtml, downloadHtml } from "./icPack";
import { PersonDot } from "./Person";
import { useMemo, useState } from "react";
import type { AppData, Company, DealStage } from "../domain/types";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { DD_CHECKLIST, VOTE_LABEL, type ICInfo, type Vote } from "./types";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";
import { formatDate, formatDayMonth, todayISO, relativeDue } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { CompanyAvatar, EmptyState, Modal } from "../ui/primitives";
import { openPreview } from "../logic/decks";
import { Comments } from "./Comments";
import { companyStats } from "../logic/selectors";

/**
 * IC — every deal at the IC or term-sheet stage, in one place: IC date and presenter,
 * Pre-IC and Post-IC notes, a due-diligence checklist, votes that stay hidden until you
 * vote, conditions and the decision. Moving a deal to IC on the pipeline adds it here.
 */
const IC_STAGES: DealStage[] = ["ic", "termsheet"];

function icNotes(d: AppData, companyId: string) {
  const out: { kind: "preIc" | "postIc"; date: string; status: string; link?: string; fileId?: string; by?: string }[] = [];
  for (const l of Object.values(d.logs)) for (const k of ["preIc", "postIc"] as const) for (const e of l[k]) if (e.companyId === companyId) out.push({ kind: k, date: l.date, status: e.status, link: e.docLink, fileId: e.docFileId, by: e.createdBy });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function ICPage() {
  const { data } = useData();
  const team = useTeam();
  const ui = useUI();
  const [adding, setAdding] = useState("");
  // CHANGED: deals show as compact cards; clicking one opens its full IC record.
  const [openId, setOpenId] = useState<string | null>(null);
  const { updateCompany } = useData();
  const list = useMemo(() => { const st = companyStats(data); return Object.values(data.companies).map((c) => ({ c, stage: stageOf(c, st[c.id]).stage })); }, [data]);
  const live = list.filter((x) => IC_STAGES.includes(x.stage) && !x.c.ic?.decision || (x.stage === "ic" && x.c.ic?.decision === "deferred"))
    .sort((a, b) => (a.c.ic?.date ?? "9999").localeCompare(b.c.ic?.date ?? "9999") || a.c.name.localeCompare(b.c.name));
  const decided = list.filter((x) => x.c.ic?.decision && !(x.stage === "ic" && x.c.ic.decision === "deferred")).sort((a, b) => (b.c.ic?.decidedAt ?? "").localeCompare(a.c.ic?.decidedAt ?? ""));
  const candidates = list.filter((x) => !IC_STAGES.includes(x.stage) && x.stage !== "passed" && x.stage !== "invested").sort((a, b) => a.c.name.localeCompare(b.c.name));
  const upcoming = live.filter((x) => x.c.ic?.date && x.c.ic.date >= todayISO()).length;

  const moveToIC = async (id: string) => {
    const c = data.companies[id]; if (!c) return;
    const now = new Date().toISOString();
    await updateCompany({ ...c, stage: "ic", stageUpdatedAt: now, stageLog: [...(c.stageLog ?? []), { stage: "ic", at: now }], ic: { ...(c.ic ?? {}), presenterId: c.ic?.presenterId ?? team.me.id }, updatedAt: now });
    setAdding("");
    ui.toast(`${c.name} moved to IC`);
  };

  return (
    <div className="ic-page">
      <div className="page-head">
        <div><h1>IC</h1><p className="sub">{live.length ? <><b>{live.length}</b> {live.length === 1 ? "deal" : "deals"} at IC{upcoming ? ` · ${upcoming} with an IC date coming up` : ""}.</> : "No deals at IC right now."} Votes stay hidden until you vote.</p></div>
        {team.canEdit && candidates.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            <select className="select sm" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Deal to move to IC" style={{ minWidth: 200 }}>
              <option value="">Move a deal to IC…</option>{candidates.map((x) => <option key={x.c.id} value={x.c.id}>{x.c.name} · {STAGE_LABEL[x.stage]}</option>)}
            </select>
            <button className="btn primary" disabled={!adding} onClick={() => void moveToIC(adding)}><Icon name="ics" size={14} />Move to IC</button>
          </div>
        )}
      </div>
      {live.length === 0 && <EmptyState icon="ics" title="Nothing at IC">Move a deal to the IC stage on the pipeline (or above) and it shows up here with its notes, checklist and votes.</EmptyState>}
      <div className="ic-grid">{live.map((x) => <ICTile key={x.c.id} c={x.c} stage={x.stage} onOpen={() => setOpenId(x.c.id)} />)}</div>
      {decided.length > 0 && (
        <details className="ic-decided">
          <summary>Decided · {decided.length}</summary>
          <div className="ic-grid">{decided.map((x) => <ICTile key={x.c.id} c={x.c} stage={x.stage} onOpen={() => setOpenId(x.c.id)} />)}</div>
        </details>
      )}
      {openId && data.companies[openId] && (() => {
        const x = list.find((y) => y.c.id === openId)!;
        return (
          <Modal title={x.c.name} onClose={() => setOpenId(null)} wide>
            <ICCard c={x.c} stage={x.stage} inModal />
          </Modal>
        );
      })()}
    </div>
  );
}

function ICTile({ c, stage, onOpen }: { c: Company; stage: DealStage; onOpen: () => void }) {
  const team = useTeam();
  const ic: ICInfo = c.ic ?? {};
  const voted = Object.keys(ic.votes ?? {}).length;
  const done = DD_CHECKLIST.filter((k) => ic.checklist?.[k]).length;
  const mine = !!ic.votes?.[team.me.id];
  return (
    <button className="card ic-tile" onClick={onOpen}>
      <div className="ic-tile-top">
        <CompanyAvatar name={c.name} />
        <span className="ic-title"><b>{c.name}</b><span className="faint">{[c.sector, STAGE_LABEL[stage]].filter(Boolean).join(" · ")}</span></span>
      </div>
      <div className="ic-tile-meta">
        {ic.decision ? <span className={`ic-dec ${ic.decision}`}>{ic.decision === "approved" ? "Approved" : ic.decision === "rejected" ? "Not approved" : "Deferred"}</span>
          : ic.date ? <span className={`ic-date ${ic.date < todayISO() ? "past" : ""}`}><Icon name="calendar" size={12} />{formatDayMonth(ic.date)}</span>
          : <span className="faint">No IC date</span>}
        {ic.presenterId && <span className="faint">{team.nameOf(ic.presenterId)} presenting</span>}
      </div>
      <div className="ic-tile-bars">
        <span><b className="num">{voted}/{team.members.length}</b> voted{!mine && !ic.decision ? <em> · you haven't</em> : null}</span>
        <span><b className="num">{done}/{DD_CHECKLIST.length}</b> DD</span>
      </div>
      <div className="ic-tile-progress" aria-hidden="true"><i style={{ width: `${(done / DD_CHECKLIST.length) * 100}%` }} /></div>
    </button>
  );
}

function ICCard({ c, stage, compact, inModal }: { c: Company; stage: DealStage; compact?: boolean; inModal?: boolean }) {
  const { data, updateCompany } = useData();
  const ui = useUI();
  const team = useTeam();
  const [open, setOpen] = useState(!compact || !!inModal);
  const ic: ICInfo = c.ic ?? {};
  const notes = useMemo(() => icNotes(data, c.id), [data, c.id]);
  const files = Object.values(data.files ?? {}).filter((f) => f.companyId === c.id && (f.tag === "preIc" || f.tag === "postIc" || f.tag === "deck"));
  const votes = ic.votes ?? {};
  const myVote = votes[team.me.id];
  const showVotes = !!myVote || !!ic.decision;
  const done = DD_CHECKLIST.filter((k) => ic.checklist?.[k]).length;
  const save = (p: Partial<ICInfo>, extra: Partial<Company> = {}) => updateCompany({ ...c, ...extra, ic: { ...ic, ...p }, updatedAt: new Date().toISOString() }).catch((e) => ui.toast(String((e as Error).message ?? e)));
  const vote = (v: Vote) => save({ votes: { ...votes, [team.me.id]: { vote: v, at: new Date().toISOString() } } });
  const decide = async (d: NonNullable<ICInfo["decision"]>) => {
    const now = new Date().toISOString();
    const next: Partial<Company> = d === "approved" ? { stage: "termsheet", stageUpdatedAt: now, stageLog: [...(c.stageLog ?? []), { stage: "termsheet", at: now }] }
      : d === "rejected" ? { stage: "passed", passReason: `IC: not approved${ic.conditions ? ` — ${ic.conditions}` : ""}`, stageUpdatedAt: now, stageLog: [...(c.stageLog ?? []), { stage: "passed", at: now }] } : {};
    await save({ decision: d, decidedAt: now }, next);
    ui.toast(`IC decision recorded: ${d}`, { action: { label: "Undo", run: () => void updateCompany({ ...c, stage: c.stage ?? (null as never), passReason: c.passReason ?? "", ic: { ...ic, decision: null as never, decidedAt: "" }, updatedAt: new Date().toISOString() }) } });
  };
  const tally = (v: Vote) => Object.values(votes).filter((x) => x.vote === v).length;

  return (
    <section className={`${inModal ? "ic-modal" : "card ic-card"} ${open ? "open" : ""}`} aria-label={c.name}>
      {!inModal && <button className="ic-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <CompanyAvatar name={c.name} />
        <span className="ic-title"><b>{c.name}</b><span className="faint">{[c.sector, c.round, STAGE_LABEL[stage]].filter(Boolean).join(" · ")}</span></span>
        <span className="ic-meta">
          {ic.date && <span className={`ic-date ${ic.date < todayISO() ? "past" : ""}`}><Icon name="calendar" size={12} />{formatDate(ic.date, "d MMM yyyy")} · {relativeDue(ic.date)}</span>}
          {ic.decision ? <span className={`ic-dec ${ic.decision}`}>{ic.decision === "approved" ? "Approved" : ic.decision === "rejected" ? "Not approved" : "Deferred"}</span>
            : <span className="faint">{Object.keys(votes).length}/{team.members.length} voted · DD {done}/{DD_CHECKLIST.length}</span>}
        </span>
        <Icon name={open ? "down" : "right"} size={15} />
      </button>}
      {open && (
        <div className="ic-body">
          <div className="ic-fields">
            <label className="field"><span className="field-label">IC date</span><input className="input sm" type="date" disabled={!team.canEdit} value={ic.date ?? ""} onChange={(e) => void save({ date: e.target.value })} /></label>
            <label className="field"><span className="field-label">Presenter</span>
              <select className="select sm" disabled={!team.canEdit} value={ic.presenterId ?? ""} onChange={(e) => void save({ presenterId: e.target.value })}>
                <option value="">—</option>{team.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select></label>
            <label className="field" style={{ flex: 2 }}><span className="field-label">Amount</span><input className="input sm" disabled={!team.canEdit} defaultValue={ic.amount ?? ""} placeholder="e.g. Rs 2 Cr of a Rs 8 Cr seed" onBlur={(e) => e.target.value !== (ic.amount ?? "") && void save({ amount: e.target.value })} /></label>
            <button className="btn sm" style={{ alignSelf: "flex-end" }} onClick={() => ui.navigate({ page: "company", companyId: c.id })}>Open the deal<Icon name="right" size={13} /></button>
            {/* CHANGED: one-click IC pack (printable HTML with everything below) */}
            <button className="btn sm" style={{ alignSelf: "flex-end" }} onClick={() => { downloadHtml(`IC pack - ${c.name.replace(/[^\w .-]/g, "")}.html`, icPackHtml(data, c, team.nameOf)); ui.toast("IC pack downloaded — open it and print to PDF if you need one"); }}><Icon name="download" size={13} />IC pack</button>
          </div>

          <div className="ic-cols">
            <div className="ic-col">
              <h3>Notes and files</h3>
              {notes.length === 0 && files.length === 0 && <p className="faint">No Pre-IC or Post-IC notes yet. Log one from the Daily Log (Pre-IC note / Post-IC note) or upload it on the deal's Files tab.</p>}
              <div className="stack sm">
                {notes.map((n, i) => (
                  <div key={i} className="ic-note"><span className={`ic-tag ${n.kind}`}>{n.kind === "preIc" ? "Pre-IC" : "Post-IC"}</span><span>{formatDate(n.date, "d MMM yyyy")} · {n.status.replace("_", " ")}{n.by ? ` · ${team.nameOf(n.by)}` : ""}</span>
                    {n.link && <a href={n.link} target="_blank" rel="noreferrer">Open</a>}
                    {n.fileId && data.files?.[n.fileId] && <button className="linklike" onClick={() => openPreview(data.files![n.fileId!])}>Open</button>}
                  </div>
                ))}
                {files.map((f) => <div key={f.id} className="ic-note"><span className={`ic-tag ${f.tag}`}>{f.tag === "deck" ? "Deck" : f.tag === "preIc" ? "Pre-IC" : "Post-IC"}</span><button className="linklike" onClick={() => openPreview(f)}>{f.name}</button></div>)}
              </div>
              <h3 style={{ marginTop: 16 }}>Due diligence <span className="faint num">{done}/{DD_CHECKLIST.length}</span></h3>
              <div className="ic-check">
                {DD_CHECKLIST.map((k) => (
                  <label key={k} className={ic.checklist?.[k] ? "on" : ""}><input type="checkbox" disabled={!team.canEdit} checked={!!ic.checklist?.[k]} onChange={(e) => void save({ checklist: { ...(ic.checklist ?? {}), [k]: e.target.checked } })} />{k}</label>
                ))}
              </div>
            </div>
            <div className="ic-col">
              <h3>Votes</h3>
              <div className="ic-vote-btns" role="group" aria-label="Your vote">
                {(["yes", "maybe", "no"] as Vote[]).map((v) => <button key={v} disabled={!team.canEdit || !!ic.decision} className={`chip ${myVote?.vote === v ? `on ${v === "yes" ? "good" : v === "no" ? "bad" : "warn"}` : ""}`} onClick={() => void vote(v)}>{VOTE_LABEL[v]}</button>)}
              </div>
              {showVotes ? (
                <div className="ic-votes">
                  <div className="faint" style={{ fontSize: 12.5, margin: "6px 0" }}>{tally("yes")} invest · {tally("maybe")} need more · {tally("no")} pass</div>
                  {team.members.map((m) => <div key={m.id} className="ic-voter"><PersonDot name={m.name} />{m.name}<span className={`ic-v ${votes[m.id]?.vote ?? ""}`}>{votes[m.id] ? VOTE_LABEL[votes[m.id].vote] : "Not voted"}</span></div>)}
                </div>
              ) : <p className="faint" style={{ fontSize: 12.5, marginTop: 6 }}>{Object.keys(votes).length} of {team.members.length} have voted. Vote to see how the others voted.</p>}
              <label className="field" style={{ marginTop: 14 }}><span className="field-label">Conditions</span>
                <textarea className="textarea" rows={2} disabled={!team.canEdit} defaultValue={ic.conditions ?? ""} placeholder="e.g. Board seat; founder vesting reset" onBlur={(e) => e.target.value !== (ic.conditions ?? "") && void save({ conditions: e.target.value })} /></label>
              {team.isAdmin && !ic.decision && (
                <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                  <button className="btn primary sm" onClick={() => void decide("approved")}>Approve</button>
                  <button className="btn sm" onClick={() => void decide("deferred")}>Defer</button>
                  <button className="btn danger sm" onClick={() => void decide("rejected")}>Not approved</button>
                </div>
              )}
              {ic.decision && team.isAdmin && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => void save({ decision: null as never, decidedAt: "" })}>Reopen the vote</button>}
            </div>
          </div>
          <ICOutreach ic={ic} save={save} />
          <Comments companyId={c.id} compact />
        </div>
      )}
    </section>
  );
}

/** Which IC members the deal was sent to, and what they said. */
function ICOutreach({ ic, save }: { ic: ICInfo; save: (p: Partial<ICInfo>) => void }) {
  const { data } = useData();
  const ui = useUI();
  const team = useTeam();
  const members = Object.values(data.icMembers ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  const out = ic.outreach ?? {};
  const [adding, setAdding] = useState("");
  if (!members.length) return <div className="ic-out"><h3>IC member outreach</h3><p className="faint">Add IC members on the <button className="linklike" onClick={() => ui.navigate({ page: "icmembers" })}>IC members</button> page to track who you sent this deal to.</p></div>;
  const set = (id: string, p: Partial<NonNullable<ICInfo["outreach"]>[string]> | null) => save({ outreach: { ...out, [id]: p === null ? (null as never) : { ...out[id], ...p, sentAt: p.sentAt ?? out[id]?.sentAt ?? new Date().toISOString() } } });
  const sent = Object.entries(out).filter(([, v]) => v);
  const replies = sent.filter(([, v]) => v.reply).length;
  return (
    <div className="ic-out">
      <h3>IC member outreach <span className="faint num">{sent.length} sent · {replies} replied</span></h3>
      {sent.length > 0 && <div className="ic-out-list">
        {sent.map(([id, v]) => {
          const m = data.icMembers?.[id];
          return (
            <div key={id} className="ic-out-row">
              <PersonDot name={m?.name ?? "?"} size={22} /><span className="ic-out-name"><b>{m?.name ?? "Removed member"}</b><span className="faint">{m?.firm ? `${m.firm} · ` : ""}sent {formatDayMonth(v.sentAt.slice(0, 10))}</span></span>
              <select className="select sm" disabled={!team.canEdit} value={v.reply ?? ""} onChange={(e) => set(id, { reply: e.target.value as "yes" })} aria-label={`Reply from ${m?.name}`}>
                <option value="">No reply yet</option><option value="yes">Interested</option><option value="maybe">Wants more</option><option value="no">Not interested</option>
              </select>
              <input className="input sm" disabled={!team.canEdit} defaultValue={v.note ?? ""} placeholder="Note (e.g. wants unit economics)" onBlur={(e) => e.target.value !== (v.note ?? "") && set(id, { note: e.target.value })} />
              {team.canEdit && <button className="btn ghost sm icon-only" aria-label="Remove" onClick={() => set(id, null)}><Icon name="x" size={13} /></button>}
            </div>
          );
        })}
      </div>}
      {team.canEdit && <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <select className="select sm" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="IC member">
          <option value="">Mark as sent to…</option>{members.filter((m) => !out[m.id]).map((m) => <option key={m.id} value={m.id}>{m.name}{m.firm ? ` (${m.firm})` : ""}</option>)}
        </select>
        <button className="btn sm" disabled={!adding} onClick={() => { set(adding, { sentAt: new Date().toISOString(), by: team.me.id } as never); setAdding(""); }}>Sent</button>
      </div>}
    </div>
  );
}
