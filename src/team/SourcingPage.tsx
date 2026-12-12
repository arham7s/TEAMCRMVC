import { useEffect, useMemo, useRef, useState } from "react";
import { useData, useUI } from "../state/AppState";
import { useTeam } from "./TeamGate";
import { EditCell } from "./IdeasPage";
import {
  buildIndex, domainOf, isISO, lookup, newRow, newSheet, parseSheet, rowDate, rowKey, starterSheets,
  type Hit, type ParsedSourcingSheet, type SCol, type SourcingRow, type SourcingSheet,
} from "./sourcing";
import { writeXlsx } from "./xlsxWrite";
import { parseTsv } from "../logic/files";
import { saveFile } from "../lib/download";
import { addDays, formatDate, startOfWeek, todayISO } from "../lib/dates";
import { normName, uid } from "../lib/text";
import { parseIdeaDate } from "./ideasIO";
import { Icon } from "../ui/Icon";
import { EmptyState, Modal } from "../ui/primitives";
import { MoreMenu } from "../ui/MoreMenu";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";
import { CLAIM_DAYS, claimLive, type Claim } from "./types";
import { fmtAgo } from "./Notifications";
import type { Company } from "../domain/types";

/**
 * Sourcing — the team's sourcing tracker (Outbound, Inbound, Startup Meeting, IC, BDD…)
 * as one shared, live workbook. The point: before anyone reaches out, “Check a company”
 * shows every time the team has already seen it — who, when, in which sheet, with what
 * outcome — across the tracker, the Ideas sheet and the pipeline. Logging a new outbound
 * takes one line, warns about duplicates as you type, and fills date and your name.
 */
type Period = "all" | "week" | "month" | "90";
const PAGE = 200;

export function SourcingPage() {
  const { data, upsertSourcingRows, deleteSourcingRows, upsertSourcingSheets, deleteSourcingSheet, updateCompany, upsertClaim } = useData();
  const ui = useUI();
  const team = useTeam();
  const sheets = useMemo(() => Object.values(data.sourcingSheets ?? {}).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)), [data.sourcingSheets]);
  const allRows = useMemo(() => Object.values(data.sourcing ?? {}), [data.sourcing]);
  const ix = useMemo(() => buildIndex(sheets, allRows, Object.values(data.ideas ?? {}), Object.values(data.companies)), [sheets, allRows, data.ideas, data.companies]);
  const [tabId, setTabId] = useState<string>(() => sessionStorage.getItem("dd.srcTab") ?? "");
  const sheet = sheets.find((s) => s.id === tabId) ?? sheets.find((s) => /outbound/i.test(s.name)) ?? sheets[0];
  const [check, setCheck] = useState(ui.route.q ?? "");
  const [q, setQ] = useState("");
  const [who, setWho] = useState<string | null>(null);
  // CHANGED: filters on the startup name and on sector (several sectors at once).
  const [nameQ, setNameQ] = useState("");
  const [sectors, setSectors] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("all");
  // CHANGED: triage — rows nobody owns yet (inbound waiting for someone).
  const [unassigned, setUnassigned] = useState(false);
  const [order, setOrder] = useState<"newest" | "sheet">("newest");
  const [shown, setShown] = useState(PAGE);
  const [imported, setImported] = useState<ParsedSourcingSheet[] | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const today = todayISO();
  useEffect(() => { setShown(PAGE); }, [tabId, q, who, status, period, nameQ, sectors]);
  useEffect(() => { if (ui.route.q) setCheck(ui.route.q); }, [ui.route.q, ui.route.nonce]);
  const pick = (id: string) => { setTabId(id); setWho(null); setStatus(null); try { sessionStorage.setItem("dd.srcTab", id); } catch { /* ignore */ } };

  const countBy = useMemo(() => { const m = new Map<string, number>(); for (const r of allRows) m.set(r.sheetId, (m.get(r.sheetId) ?? 0) + 1); return m; }, [allRows]);

  /* ---------------- rows of the current sheet */
  const rows = useMemo(() => (sheet ? allRows.filter((r) => r.sheetId === sheet.id) : []), [allRows, sheet]);
  const since = period === "week" ? startOfWeek(today) : period === "month" ? today.slice(0, 8) + "01" : period === "90" ? addDays(today, -90) : "";
  const R = sheet?.roles ?? {};
  const ql = q.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!sheet) return [];
    const out = rows.filter((r) =>
      (!ql || Object.values(r.cells).some((v) => v.toLowerCase().includes(ql)))
      && (!who || (R.manager && (r.cells[R.manager] ?? "").toLowerCase().includes(who.toLowerCase())))
      && (!status || (R.status && r.cells[R.status] === status))
      && (!since || rowDate(sheet, r) >= since)
      && (!nameQ.trim() || (R.startup && (r.cells[R.startup] ?? "").toLowerCase().includes(nameQ.trim().toLowerCase())))
      && (!sectors.length || (R.sector && sectors.includes((r.cells[R.sector] ?? "").trim().toLowerCase())))
      && (!unassigned || (R.manager && !(r.cells[R.manager] ?? "").trim())));
    const srn = (r: SourcingRow) => parseInt((R.sr && r.cells[R.sr]) || "", 10);
    return out.sort(order === "newest"
      ? (a, b) => rowDate(sheet, b).localeCompare(rowDate(sheet, a)) || (srn(b) || 0) - (srn(a) || 0) || b.createdAt.localeCompare(a.createdAt)
      : (a, b) => (srn(a) || 1e9) - (srn(b) || 1e9) || a.createdAt.localeCompare(b.createdAt));
  }, [rows, sheet, ql, who, status, since, order, nameQ, sectors, unassigned, R.manager, R.status, R.sr, R.startup, R.sector]);
  const sectorList = useMemo(() => {
    if (!R.sector) return [] as [string, number, string][];
    // "Fintech" and "FinTech" are one sector: grouped by lower case, shown as written most often.
    const m = new Map<string, { n: number; names: Map<string, number> }>();
    for (const r of rows) {
      const v = (r.cells[R.sector] ?? "").trim(); if (!v) continue;
      const e = m.get(v.toLowerCase()) ?? { n: 0, names: new Map() };
      e.n++; e.names.set(v, (e.names.get(v) ?? 0) + 1); m.set(v.toLowerCase(), e);
    }
    return [...m.entries()].map(([k, e]) => [k, e.n, [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0]] as [string, number, string]).sort((a, b) => b[1] - a[1]);
  }, [rows, R.sector]);

  /* ---------------- who's sourcing what (this week / this month) */
  const people = useMemo(() => {
    if (!sheet || !R.manager) return [] as { name: string; week: number; month: number; all: number }[];
    const wk = startOfWeek(today), mo = today.slice(0, 8) + "01";
    const m = new Map<string, { name: string; week: number; month: number; all: number }>();
    for (const r of rows) {
      const raw = (r.cells[R.manager] ?? "").trim(); if (!raw) continue;
      for (const nm of raw.split(/\s*(?:&|,|\/|\band\b)\s*/i).filter(Boolean)) {
        const k = nm.toLowerCase(); const e = m.get(k) ?? { name: nm, week: 0, month: 0, all: 0 };
        const d = rowDate(sheet, r); e.all++; if (d >= wk) e.week++; if (d >= mo) e.month++; m.set(k, e);
      }
    }
    return [...m.values()].sort((a, b) => b.month - a.month || b.all - a.all).slice(0, 10);
  }, [rows, sheet, R.manager, today]);
  const statuses = useMemo(() => { const c = sheet?.columns.find((x) => x.key === R.status); return c?.options ?? []; }, [sheet, R.status]);

  /* ---------------- actions */
  const save = (r: SourcingRow, key: string, v: string) => upsertSourcingRows([{ ...r, cells: { ...r.cells, [key]: v }, updatedAt: new Date().toISOString() }]).catch((e) => ui.toast(String((e as Error).message ?? e)));
  const toPipeline = async (r: SourcingRow) => {
    if (!sheet) return;
    const name = (R.startup && r.cells[R.startup]) || "";
    const existing = Object.values(data.companies).find((c) => normName(c.name) === normName(name));
    const now = new Date().toISOString();
    const co: Company = existing ?? {
      id: uid("c"), name, sector: R.sector ? r.cells[R.sector] : undefined, website: R.website ? r.cells[R.website] : undefined,
      linkedin: R.linkedin ? r.cells[R.linkedin] : undefined, source: /inbound/i.test(sheet.name) ? "Inbound" : "Outbound",
      stage: "sourced", stageUpdatedAt: now, stageLog: [{ stage: "sourced", at: now }], nextStep: "First call with the founder", createdAt: now, updatedAt: now,
    };
    if (!existing) await updateCompany(co);
    await upsertSourcingRows([{ ...r, companyId: co.id, updatedAt: now }]);
    ui.toast(existing ? `Linked to ${co.name}` : `${co.name} added to the pipeline`, { action: { label: "Open", run: () => ui.navigate({ page: "company", companyId: co.id }) } });
  };
  const remove = async (r: SourcingRow) => {
    await deleteSourcingRows([r.id]);
    ui.toast("Row deleted", { action: { label: "Undo", run: () => void upsertSourcingRows([r]) } });
  };
  const startEmpty = async () => {
    const made = starterSheets().map((p, i) => newSheet(p, i));
    await upsertSourcingSheets(made);
    pick(made[0].id);
  };

  const readFile = async (f: File) => {
    try {
      const office = await import("../ui/preview/office");
      const grids = /\.(csv|tsv|txt)$/i.test(f.name) ? office.readDelimited(await f.text(), f.name.replace(/\.[^.]+$/, "")) : await office.readXlsx(new Uint8Array(await f.arrayBuffer()), 60000);
      const parsed = grids.map((g) => parseSheet(g.name, g.rows)).filter((p): p is ParsedSourcingSheet => !!p && (p.rows.length > 0 || p.columns.length > 0));
      if (!parsed.length) { ui.toast("Nothing to import in that file"); return; }
      setImported(parsed);
    } catch (e) { ui.toast(`Couldn't read that file: ${(e as Error).message ?? e}`); }
  };

  // CHANGED: each imported tab goes into a sheet you choose, with its columns matched (remembered per sheet).
  const doImport = async (plans: ImportPlan[]) => {
    const now = new Date().toISOString();
    const sheetsOut: SourcingSheet[] = [];
    const rowsOut: SourcingRow[] = [];
    let order = sheets.length;
    for (const { p, targetId, colMap } of plans) {
      const match = targetId ? (sheetsOut.find((x) => x.id === targetId) ?? sheets.find((x) => x.id === targetId)) : undefined;
      let target: SourcingSheet; const map: Record<string, string> = {};
      if (match) {
        const columns = [...match.columns];
        const importMap = { ...(match.importMap ?? {}) };
        for (const c of p.columns) {
          const choice = colMap[c.key] ?? "__new";
          if (choice === "") { importMap[c.label.trim().toLowerCase()] = ""; continue; }
          if (choice === "__new") { const key = `c${columns.length + 100}`; columns.push({ ...c, key }); map[c.key] = key; importMap[c.label.trim().toLowerCase()] = key; continue; }
          map[c.key] = choice; importMap[c.label.trim().toLowerCase()] = choice;
        }
        target = { ...match, columns, importMap, updatedAt: now };
        const i = sheetsOut.findIndex((x) => x.id === target.id); if (i >= 0) sheetsOut[i] = target; else sheetsOut.push(target);
      } else { target = newSheet(p, order++); p.columns.forEach((c) => (map[c.key] = c.key)); sheetsOut.push(target); }
      const seen = new Set([...allRows, ...rowsOut].filter((r) => r.sheetId === target.id).map((r) => rowKey(target, r.cells)));
      for (const cells of p.rows) {
        const c: Record<string, string> = {};
        for (const [k, v] of Object.entries(cells)) if (map[k]) c[map[k]] = v;
        if (target.roles.date && c[target.roles.date] && !isISO(c[target.roles.date])) c[target.roles.date] = parseIdeaDate(c[target.roles.date]) ?? c[target.roles.date];
        if (!Object.keys(c).length) continue;
        const key = rowKey(target, c);
        if (match && seen.has(key)) continue;
        seen.add(key);
        rowsOut.push({ id: uid("s"), sheetId: target.id, cells: c, createdAt: now, updatedAt: now });
      }
    }
    await upsertSourcingSheets(sheetsOut);
    for (let i = 0; i < rowsOut.length; i += 1500) await upsertSourcingRows(rowsOut.slice(i, i + 1500));
    setImported(null);
    const out = sheetsOut.find((s) => /outbound/i.test(s.name)) ?? sheetsOut[0];
    if (out) pick(out.id);
    ui.toast(`${rowsOut.length.toLocaleString("en-IN")} rows imported into ${sheetsOut.length} ${sheetsOut.length === 1 ? "sheet" : "sheets"}`, { action: { label: "Undo", run: () => void deleteSourcingRows(rowsOut.map((r) => r.id)) } });
  };

  const exportAll = async () => {
    const bytes = await writeXlsx(sheets.map((s) => {
      const rs = allRows.filter((r) => r.sheetId === s.id).sort((a, b) => (parseInt((s.roles.sr && a.cells[s.roles.sr]) || "", 10) || 1e9) - (parseInt((s.roles.sr && b.cells[s.roles.sr]) || "", 10) || 1e9) || rowDate(s, a).localeCompare(rowDate(s, b)));
      return {
        name: s.name, widths: s.columns.map((c) => (c.key === s.roles.oneLiner ? 40 : c.key === s.roles.startup ? 24 : 16)),
        rows: [s.columns.map((c) => c.label), ...rs.map((r) => s.columns.map((c) => { const v = r.cells[c.key] ?? ""; return c.key === s.roles.date && isISO(v) ? formatDate(v, "d MMM yyyy") : v; }))],
      };
    }));
    const r = await saveFile(`Sourcing tracker ${today}.xlsx`, bytes.slice().buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    if (r === "saved") ui.toast("Sourcing tracker exported");
  };

  // CHANGED: delete a column from the sheet (its values stay in the rows, so Undo brings them back).
  const deleteCol = async (c: SCol) => {
    if (!sheet) return;
    const before = sheet;
    const roles = Object.fromEntries(Object.entries(sheet.roles).filter(([, k]) => k !== c.key)) as SourcingSheet["roles"];
    await upsertSourcingSheets([{ ...sheet, columns: sheet.columns.filter((x) => x.key !== c.key), roles, updatedAt: new Date().toISOString() }]);
    ui.toast(`Column “${c.label}” deleted`, { action: { label: "Undo", run: () => void upsertSourcingSheets([{ ...before, updatedAt: new Date().toISOString() }]) } });
  };
  const renameCol = (c: SCol, label: string) => sheet && upsertSourcingSheets([{ ...sheet, columns: sheet.columns.map((x) => (x.key === c.key ? { ...x, label } : x)), updatedAt: new Date().toISOString() }]);
  const setRole = (role: keyof SourcingSheet["roles"], key: string) => sheet && upsertSourcingSheets([{ ...sheet, roles: { ...sheet.roles, [role]: key || undefined }, updatedAt: new Date().toISOString() }]);

  const checkHits = useMemo(() => lookup(ix, check), [ix, check]);
  // CHANGED: "I'm reaching out" — one person owns first contact with a startup for 14 days.
  const claimOf = (name: string) => { const c = data.claims?.[normName(name)]; return claimLive(c) ? c : undefined; };
  const claim = async (name: string, mine = true) => {
    const key = normName(name); if (!key) return;
    await upsertClaim({ key, name, by: mine ? team.me.id : "", at: new Date().toISOString() });
    ui.toast(mine ? `You're reaching out to ${name} — the team will see it for ${CLAIM_DAYS} days` : `Released ${name}`);
  };
  const unassignedCount = R.manager ? rows.filter((r) => !(r.cells[R.manager!] ?? "").trim()).length : 0;
  const myName = team.me.name;

  return (
    <div className="src-page">
      <div className="page-head">
        <div>
          <h1>Sourcing</h1>
          <p className="sub">The team's sourcing tracker — {allRows.length.toLocaleString("en-IN")} rows in {sheets.length} {sheets.length === 1 ? "sheet" : "sheets"}. Check a company before you reach out.</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={!team.canEdit}><Icon name="upload" size={14} />Import Excel</button>
          <input ref={fileRef} type="file" hidden accept=".xlsx,.csv,.tsv" aria-label="Choose a sourcing tracker file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void readFile(f); }} />
          <button className="btn" onClick={() => void exportAll()} disabled={!allRows.length}><Icon name="download" size={14} />Export Excel</button>
        </div>
      </div>

      {/* Check a company */}
      <section className="card src-check">
        <label className="src-check-box"><Icon name="search" size={17} />
          <input value={check} onChange={(e) => setCheck(e.target.value)} placeholder="Check a company before reaching out — type a name or website" aria-label="Check a company" />
          {check && <button className="icon-btn" aria-label="Clear" onClick={() => setCheck("")}><Icon name="x" size={14} /></button>}
        </label>
        {check.trim().length >= 2 && <CheckResult q={check} hits={checkHits} claim={claimOf(checkHits.find((h) => h.exact)?.name ?? check)} nameOf={team.nameOf} me={team.me.id} onClaim={team.canEdit ? () => void claim(checkHits.find((h) => h.exact)?.name ?? check.trim()) : undefined} onOpen={(h) => {
          if (h.kind === "company") ui.navigate({ page: "company", companyId: h.id });
          else if (h.kind === "idea") ui.navigate({ page: "ideas" });
          else if (h.sheetId) { pick(h.sheetId); setQ(h.name); setPeriod("all"); }
        }} onAdd={team.canEdit && sheets.length ? () => setAddOpen(true) : undefined} />}
      </section>

      {sheets.length === 0 ? (
        <EmptyState icon="pipeline" title="No sourcing tracker yet"
          action={<div className="row wrap" style={{ gap: 8, justifyContent: "center" }}><button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" size={14} />Import the sourcing tracker</button><button className="btn" onClick={() => void startEmpty()}>Start with empty Outbound and Inbound</button></div>}>
          Import the whole workbook — every tab comes in (Outbound, Inbound, Startup Meeting, IC, BDD, Events…), with its own columns. From then on everyone logs here and nobody has to open the Excel.
        </EmptyState>
      ) : sheet && (
        <>
          <div className="src-tabs" role="tablist" aria-label="Sheets">
            {sheets.map((s) => <button key={s.id} role="tab" aria-selected={s.id === sheet.id} className={s.id === sheet.id ? "on" : ""} onClick={() => pick(s.id)}>{s.name}<span className="num">{(countBy.get(s.id) ?? 0).toLocaleString("en-IN")}</span></button>)}
          </div>

          {/* CHANGED: one slim row — each person's count for the chosen period; click to filter. */}
          {people.length > 0 && (
            <div className="src-people" role="group" aria-label="By sourcing manager">
              <span className="src-people-label">{period === "week" ? "This week" : period === "month" ? "This month" : period === "90" ? "Last 90 days" : "All time"}</span>
              {people.filter((p) => (period === "week" ? p.week : period === "month" ? p.month : 1)).map((p) => {
                const n = period === "week" ? p.week : period === "month" ? p.month : period === "90" ? undefined : p.all;
                const on = who?.toLowerCase() === p.name.toLowerCase();
                return (
                  <button key={p.name} className={`src-pill ${on ? "on" : ""}`} aria-pressed={on} title={`${p.week} this week · ${p.month} this month · ${p.all.toLocaleString("en-IN")} in total`} onClick={() => setWho(on ? null : p.name)}>
                    {p.name}{n !== undefined && <b className="num">{n.toLocaleString("en-IN")}</b>}
                  </button>
                );
              })}
            </div>
          )}

          <div className="ideas-bar">
            {team.canEdit && <button className="btn primary" onClick={() => setAddOpen(true)}><Icon name="plus" size={14} />Log {/outbound/i.test(sheet.name) ? "outbound" : "a row"}</button>}
            <label className="ideas-search"><Icon name="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${sheet.name}…`} aria-label={`Search ${sheet.name}`} /></label>
            {R.startup && <label className="ideas-search src-name-filter"><Icon name="building" size={14} /><input value={nameQ} onChange={(e) => setNameQ(e.target.value)} placeholder="Startup name" aria-label="Filter by startup name" />{nameQ && <button className="icon-btn" aria-label="Clear startup filter" onClick={() => setNameQ("")}><Icon name="x" size={12} /></button>}</label>}
            {R.sector && sectorList.length > 0 && <SectorFilter list={sectorList} value={sectors} onChange={setSectors} />}
            {R.manager && unassignedCount > 0 && <button className={`chip ${unassigned ? "on" : ""}`} onClick={() => setUnassigned((v) => !v)} title="Rows with no sourcing manager yet">Unassigned <span className="num">{unassignedCount.toLocaleString("en-IN")}</span></button>}
            {R.manager && <button className={`chip ${who?.toLowerCase() === myName.toLowerCase() ? "on" : ""}`} onClick={() => setWho(who?.toLowerCase() === myName.toLowerCase() ? null : myName)}>Mine</button>}
            <select className="select sm" value={period} onChange={(e) => setPeriod(e.target.value as Period)} aria-label="Period"><option value="all">All time</option><option value="week">This week</option><option value="month">This month</option><option value="90">Last 90 days</option></select>
            <select className="select sm" value={order} onChange={(e) => setOrder(e.target.value as "newest" | "sheet")} aria-label="Order"><option value="newest">Newest first</option><option value="sheet">Sheet order</option></select>
            {team.canEdit && <button className="btn sm ghost" onClick={() => setPasteOpen(true)}><Icon name="paste" size={13} />Paste rows</button>}
            <SheetMenu sheet={sheet} onRole={setRole} onDeleteCol={team.canEdit ? (c) => void deleteCol(c) : undefined} onDelete={team.isAdmin ? async () => { if (await ui.confirm({ title: `Delete the “${sheet.name}” sheet?`, body: `Its ${(countBy.get(sheet.id) ?? 0).toLocaleString("en-IN")} rows go too. Export to Excel first if you want a copy.`, confirmLabel: "Delete sheet", danger: true })) { await deleteSourcingSheet(sheet.id); setTabId(""); } } : undefined} />
          </div>
          {statuses.length > 0 && (
            <div className="chips ideas-status" role="group" aria-label="Filter by status">
              <button className={`chip ${!status ? "on" : ""}`} onClick={() => setStatus(null)}>Any status</button>
              {statuses.map((s) => <button key={s} className={`chip ${status === s ? "on" : ""}`} onClick={() => setStatus(status === s ? null : s)}>{s} <span className="num">{rows.filter((r) => R.status && r.cells[R.status] === s).length}</span></button>)}
            </div>
          )}

          <div className="ideas-grid-wrap card">
            <table className="ideas-grid src-grid">
              <thead><tr>{sheet.columns.map((c) => <th key={c.key}><HeaderCell col={c} canEdit={team.isAdmin} onRename={(l) => void renameCol(c, l)} /></th>)}<th className="ig-act">Pipeline</th></tr></thead>
              <tbody>
                {filtered.slice(0, shown).map((r) => {
                  const name = (R.startup && r.cells[R.startup]) || "";
                  const others = (ix.byName.get(normName(name)) ?? []).filter((h) => h.id !== r.id);
                  const co = r.companyId ? data.companies[r.companyId] : undefined;
                  return (
                    <tr key={r.id}>
                      {sheet.columns.map((c) => {
                        const v = r.cells[c.key] ?? "";
                        return (
                          <td key={c.key} className={c.key === R.startup ? "ic-startup-td" : undefined}>
                            <EditCell value={v} readOnly={!team.canEdit} cls={c.key === R.startup ? "ic-startup" : undefined}
                              kind={c.key === R.date && (isISO(v) || !v) ? "date" : c.key === R.manager ? "combo" : c.options ? "combo" : c.key === R.oneLiner || /comment|feedback|evaluation|notes|thoughts|reason/i.test(c.label) ? "long" : "text"}
                              options={c.key === R.manager ? [...new Set([...team.members.map((m) => m.name), ...(c.options ?? [])])] : c.options}
                              warn={c.key === R.date && v > today && isISO(v) ? "This date is in the future — check it" : undefined}
                              onSave={(nv) => void save(r, c.key, nv)} />
                            {c.key === R.startup && (() => { const cl = claimOf(name); return cl ? <span className={`src-claim ${cl.by === team.me.id ? "mine" : ""}`} title={`Claimed ${new Date(cl.at).toLocaleDateString("en-IN")}`}>{cl.by === team.me.id ? "You're reaching out" : `${team.nameOf(cl.by)} is reaching out`}</span> : null; })()}
                            {c.key === R.startup && others.length > 0 && <button className="src-dup" title={others.map((h) => `${h.where}${h.date ? ` · ${h.date}` : ""}${h.who ? ` · ${h.who}` : ""}`).join("\n")} onClick={() => setCheck(name)}>also in {[...new Set(others.map((h) => h.where))].slice(0, 2).join(", ")}{others.length > 2 ? ` +${others.length - 2}` : ""}</button>}
                          </td>
                        );
                      })}
                      <td className="ig-act">
                        <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                          {co ? <button className="btn soft sm" onClick={() => ui.navigate({ page: "company", companyId: co.id })}>{STAGE_LABEL[stageOf(co).stage]}</button>
                            : <button className="btn sm" disabled={!team.canEdit || !name} onClick={() => void toPipeline(r)}><Icon name="pipeline" size={13} />Pipeline</button>}
                          <MoreMenu label={`Actions for ${name || "row"}`} items={[
                            ...(name ? (() => { const cl = claimOf(name); return cl ? (cl.by === team.me.id ? [{ label: "Release — I'm not reaching out", icon: "x", onClick: () => void claim(name, false) }] : [{ label: `Take over from ${team.nameOf(cl.by)}`, icon: "flag", onClick: () => void claim(name) }]) : [{ label: "I'm reaching out", icon: "flag", onClick: () => void claim(name) }]; })() : []),
                            ...(R.manager && !(r.cells[R.manager] ?? "").trim() ? [{ label: "Assign to me", icon: "user", onClick: () => void save(r, R.manager!, team.me.name) }] : []),
                            { label: "Check where else it appears", icon: "search", onClick: () => setCheck(name) },
                            ...(R.website && r.cells[R.website] ? [{ label: "Open website", icon: "link", onClick: () => window.open(/^https?:/.test(r.cells[R.website!]) ? r.cells[R.website!] : `https://${r.cells[R.website!]}`, "_blank", "noopener") }] : []),
                            { label: "Start an evaluation", icon: "clipboard", onClick: () => ui.navigate({ page: "evals", prefill: name }) },
                            { label: "Delete row", icon: "trash", danger: true, onClick: () => void remove(r) },
                          ]} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 && <div className="empty" style={{ padding: 22 }}><p>{rows.length ? "No rows match these filters." : "No rows yet."}</p></div>}
            {filtered.length > shown && <div className="src-more"><span className="faint">Showing {shown.toLocaleString("en-IN")} of {filtered.length.toLocaleString("en-IN")}</span><button className="btn sm" onClick={() => setShown((n) => n + PAGE * 2)}>Show more</button></div>}
          </div>
        </>
      )}

      {addOpen && sheet && <AddRow sheet={sheet} sheets={sheets} rows={allRows} ix={ix} me={myName} seed={check} onClose={() => setAddOpen(false)} onAdd={async (target, cells) => {
        const r = newRow(target, cells, allRows);
        await upsertSourcingRows([r]);
        const nm = (target.roles.startup && cells[target.roles.startup]) || "";
        if (nm && /outbound/i.test(target.name) && !claimOf(nm)) await upsertClaim({ key: normName(nm), name: nm, by: team.me.id, at: new Date().toISOString() });
        setAddOpen(false); setCheck("");
        if (target.id !== sheet.id) pick(target.id);
        ui.toast(`Logged ${(target.roles.startup && cells[target.roles.startup]) || "row"} in ${target.name}`, { action: { label: "Undo", run: () => void deleteSourcingRows([r.id]) } });
      }} />}
      {pasteOpen && sheet && <PasteRows sheet={sheet} onClose={() => setPasteOpen(false)} onParsed={(p) => { setPasteOpen(false); setImported([p]); }} />}
      {imported && <ImportPreview parsed={imported} sheets={sheets} rows={allRows} onClose={() => setImported(null)} onImport={(p) => void doImport(p)} />}
    </div>
  );
}

function CheckResult({ q, hits, onOpen, onAdd, claim, nameOf, me, onClaim }: { q: string; hits: Hit[]; onOpen: (h: Hit) => void; onAdd?: () => void; claim?: Claim; nameOf: (id?: string) => string; me: string; onClaim?: () => void }) {
  const exact = hits.filter((h) => h.exact);
  const fmt = (d?: string) => (d && isISO(d) ? formatDate(d, "d MMM yyyy") : d ?? "");
  return (
    <div className="src-result" aria-live="polite">
      {claim && <div className={`src-verdict claim ${claim.by === me ? "mine" : ""}`}><Icon name="user" size={16} /><div><b>{claim.by === me ? "You're" : `${nameOf(claim.by)} is`} reaching out</b> — since {fmtAgo(claim.at)}. {claim.by === me ? "The team sees this for 14 days." : "Talk to them before you contact this startup."}</div></div>}
      {!claim && onClaim && q.trim().length >= 2 && <div className="src-claim-cta"><button className="btn sm" onClick={onClaim}><Icon name="flag" size={13} />I'm reaching out to {exact[0]?.name ?? q.trim()}</button><span className="faint">Tells the team it's yours for 14 days.</span></div>}
      {exact.length > 0 ? (
        <div className="src-verdict seen"><Icon name="flag" size={16} /><div><b>Already in our trackers.</b> {exact[0].who ? `${exact[0].who} ` : "Someone "}logged it in {exact[0].where}{exact[0].date ? ` on ${fmt(exact[0].date)}` : ""}{exact[0].status ? ` · ${exact[0].status}` : ""}. Check with them before reaching out.</div></div>
      ) : hits.length ? (
        <div className="src-verdict maybe"><Icon name="search" size={16} /><div><b>No exact match for “{q.trim()}”</b> — but there are similar names below. Make sure it isn't one of these.</div></div>
      ) : (
        <div className="src-verdict clear"><Icon name="check" size={16} /><div><b>Not in any tracker.</b> Nobody on the team has logged “{q.trim()}” yet — it's yours to reach out to.{onAdd && <> <button className="linklike" onClick={onAdd}>Log it now</button></>}</div></div>
      )}
      {hits.length > 0 && (
        <div className="src-hits">
          {hits.map((h) => (
            <button key={h.kind + h.id} className={`src-hit ${h.exact ? "exact" : ""}`} onClick={() => onOpen(h)}>
              <b>{h.name}</b><span className="src-where">{h.where}</span><span>{fmt(h.date)}</span><span>{h.who ?? ""}</span><span className="faint">{h.kind === "company" && h.status ? STAGE_LABEL[h.status as keyof typeof STAGE_LABEL] ?? h.status : h.status ?? ""}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HeaderCell({ col, canEdit, onRename }: { col: SCol; canEdit: boolean; onRename: (l: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(col.label);
  if (!edit) return <span onDoubleClick={() => { if (canEdit) { setV(col.label); setEdit(true); } }} title={canEdit ? "Double-click to rename" : undefined}>{col.label}</span>;
  const done = () => { setEdit(false); if (v.trim() && v.trim() !== col.label) onRename(v.trim()); };
  return <input className="ig-input" autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") setEdit(false); }} aria-label="Column name" />;
}

const ROLE_LABELS: [keyof SourcingSheet["roles"], string][] = [["startup", "Startup name"], ["date", "Date"], ["manager", "Sourcing manager"], ["status", "Status"], ["website", "Website"], ["sector", "Sector"], ["oneLiner", "One liner"], ["founder", "Founder"], ["email", "Founder email"], ["phone", "Founder phone"], ["linkedin", "LinkedIn"]];
function SectorFilter({ list, value, onChange }: { list: [string, number, string][]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", fn); return () => document.removeEventListener("mousedown", fn);
  }, [open]);
  const shown = list.filter(([k]) => k.includes(f.trim().toLowerCase()));
  const label = (k: string) => list.find((x) => x[0] === k)?.[2] ?? k;
  const toggle = (s: string) => onChange(value.includes(s) ? value.filter((x) => x !== s) : [...value, s]);
  return (
    <div className="src-sector" ref={box}>
      <button className={`btn sm ${value.length ? "soft" : ""}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {value.length === 0 ? "Sector" : value.length === 1 ? label(value[0]) : `${value.length} sectors`}<Icon name="down" size={13} />
      </button>
      {open && (
        <div className="src-sector-pop card" role="dialog" aria-label="Filter by sector">
          <input className="input sm" autoFocus value={f} onChange={(e) => setF(e.target.value)} placeholder="Find a sector" aria-label="Find a sector" />
          <div className="src-sector-list">
            {shown.slice(0, 80).map(([s, n, name]) => <label key={s}><input type="checkbox" checked={value.includes(s)} onChange={() => toggle(s)} /><span>{name}</span><span className="faint num">{n}</span></label>)}
            {!shown.length && <p className="faint" style={{ padding: 8 }}>No sector matches.</p>}
          </div>
          {value.length > 0 && <button className="btn ghost sm" onClick={() => onChange([])}>Clear</button>}
        </div>
      )}
    </div>
  );
}

function SheetMenu({ sheet, onRole, onDelete, onDeleteCol }: { sheet: SourcingSheet; onRole: (r: keyof SourcingSheet["roles"], key: string) => void; onDelete?: () => void; onDeleteCol?: (c: SCol) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn sm ghost" onClick={() => setOpen(true)} aria-label="Sheet settings"><Icon name="settings" size={14} />Columns</button>
      {open && (
        <Modal title={`${sheet.name}: what each column is`} onClose={() => setOpen(false)} footer={<>{onDelete && <button className="btn danger" style={{ marginRight: "auto" }} onClick={() => { setOpen(false); onDelete(); }}>Delete this sheet</button>}<button className="btn primary" onClick={() => setOpen(false)}>Done</button></>}>
          <p className="muted" style={{ marginBottom: 12 }}>These tell the Deal Desk where to find the startup name, date and person for duplicate checks, filters and counts. They were guessed from the headers; fix any that are wrong. Double-click a column header in the table to rename it.</p>
          <div className="stack sm">
            {ROLE_LABELS.map(([role, label]) => (
              <label key={role} className="field row" style={{ gap: 10, alignItems: "center" }}><span style={{ width: 140 }}>{label}</span>
                <select className="select sm" style={{ flex: 1 }} value={sheet.roles[role] ?? ""} onChange={(e) => onRole(role, e.target.value)}>
                  <option value="">— none —</option>{sheet.columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select></label>
            ))}
          </div>
          {onDeleteCol && (
            <>
              <h3 style={{ fontSize: 14, margin: "18px 0 8px" }}>Columns</h3>
              <div className="src-collist">
                {sheet.columns.map((c) => (
                  <div key={c.key} className="src-colrow"><span>{c.label}</span>
                    <button className="btn ghost sm danger" aria-label={`Delete column ${c.label}`} onClick={() => onDeleteCol(c)}><Icon name="trash" size={13} />Delete</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

function AddRow({ sheet, sheets, rows, ix, me, seed, onClose, onAdd }: {
  sheet: SourcingSheet; sheets: SourcingSheet[]; rows: SourcingRow[]; ix: ReturnType<typeof buildIndex>; me: string; seed: string;
  onClose: () => void; onAdd: (target: SourcingSheet, cells: Record<string, string>) => void;
}) {
  const [targetId, setTargetId] = useState(sheet.id);
  const target = sheets.find((s) => s.id === targetId) ?? sheet;
  const R = target.roles;
  const init = (): Record<string, string> => {
    const c: Record<string, string> = {};
    if (R.date) c[R.date] = todayISO();
    if (R.manager) c[R.manager] = me;
    if (R.startup && seed.trim() && !/\./.test(seed)) c[R.startup] = seed.trim();
    if (R.website && /\./.test(seed)) c[R.website] = seed.trim();
    return c;
  };
  const [cells, setCells] = useState<Record<string, string>>(init);
  useEffect(() => { setCells(init()); }, [targetId]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (R.startup && cells[R.startup]) || "";
  const site = (R.website && cells[R.website]) || "";
  const hits = useMemo(() => [...lookup(ix, name, 8), ...(domainOf(site).includes(".") ? lookup(ix, site, 4) : [])].filter((h, i, a) => a.findIndex((x) => x.id === h.id) === i), [ix, name, site]);
  const exact = hits.filter((h) => h.exact);
  const fields = target.columns.filter((c) => c.key !== R.sr);
  const set = (k: string, v: string) => setCells((x) => ({ ...x, [k]: v }));
  const [link, setLink] = useState("");
  const fromLink = (raw: string) => {
    setLink(raw);
    const p = nameFromLink(raw); if (!p) return;
    setCells((x) => {
      const n = { ...x };
      if (R.startup && !n[R.startup]?.trim()) n[R.startup] = p.name;
      if (p.linkedin) { if (R.linkedin) n[R.linkedin] = p.linkedin; else if (R.website && !n[R.website]) n[R.website] = p.linkedin; }
      else if (R.website) n[R.website] = p.website ?? raw.trim();
      return n;
    });
  };
  const ok = !!name.trim();
  void rows;
  return (
    <Modal title={`Log in ${target.name}`} onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className={`btn ${exact.length ? "" : "primary"}`} disabled={!ok} onClick={() => onAdd(target, Object.fromEntries(Object.entries(cells).filter(([, v]) => v.trim())))}>{exact.length ? "Log anyway" : "Log it"}</button></>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ok) onAdd(target, Object.fromEntries(Object.entries(cells).filter(([, v]) => v.trim()))); }}>
        {sheets.length > 1 && (
          <div className="chips" role="group" aria-label="Sheet">{sheets.map((s) => <button type="button" key={s.id} className={`chip ${s.id === target.id ? "on" : ""}`} onClick={() => setTargetId(s.id)}>{s.name}</button>)}</div>
        )}
        {/* CHANGED: paste a link and the startup name, website and LinkedIn fill themselves. */}
        <label className="field src-paste"><span className="field-label">Paste a website or LinkedIn link (optional)</span>
          <input className="input" value={link} onChange={(e) => fromLink(e.target.value)} placeholder="https://kiranaflow.in  or  linkedin.com/company/kiranaflow" aria-label="Paste a link" />
        </label>
        <div className="src-form">
          {fields.map((c) => {
            const isName = c.key === R.startup;
            const listId = c.options || c.key === R.manager ? `opt-${c.key}` : undefined;
            const long = c.key === R.oneLiner || /comment|feedback|evaluation|notes|thoughts|reason/i.test(c.label);
            return (
              <label key={c.key} className={`field ${isName || long ? "span2" : ""}`}><span className="field-label">{c.label}{isName ? " *" : ""}</span>
                {long ? <textarea className="textarea" rows={2} value={cells[c.key] ?? ""} onChange={(e) => set(c.key, e.target.value)} />
                  : <input className="input" autoFocus={isName} type={c.key === R.date ? "date" : "text"} list={listId} value={cells[c.key] ?? ""} onChange={(e) => set(c.key, e.target.value)} />}
                {listId && <datalist id={listId}>{[...new Set([...(c.key === R.manager ? [me] : []), ...(c.options ?? [])])].map((o) => <option key={o} value={o} />)}</datalist>}
                {isName && name.trim().length >= 2 && (
                  exact.length ? <span className="src-warn"><Icon name="flag" size={13} />Already logged: {exact.slice(0, 3).map((h) => `${h.where}${h.date ? ` (${isISO(h.date) ? formatDate(h.date, "d MMM yyyy") : h.date})` : ""}${h.who ? ` by ${h.who}` : ""}`).join("; ")}</span>
                    : hits.length ? <span className="src-warn soft">Similar: {hits.slice(0, 4).map((h) => `${h.name} (${h.where})`).join(", ")}</span>
                    : <span className="src-ok"><Icon name="check" size={13} />Not in any tracker yet</span>
                )}
              </label>
            );
          })}
        </div>
        <button hidden />
      </form>
    </Modal>
  );
}

function PasteRows({ sheet, onClose, onParsed }: { sheet: SourcingSheet; onClose: () => void; onParsed: (p: ParsedSourcingSheet) => void }) {
  const [text, setText] = useState("");
  const parsed = useMemo<ParsedSourcingSheet | null>(() => {
    if (!text.trim()) return null;
    const grid = parseTsv(text);
    const cols = sheet.columns;
    const header = grid[0]?.some((c) => cols.some((x) => x.label.trim().toLowerCase() === (c ?? "").trim().toLowerCase()));
    const body = header ? grid.slice(1) : grid;
    const order = header ? grid[0].map((h) => cols.find((x) => x.label.trim().toLowerCase() === (h ?? "").trim().toLowerCase())?.key) : cols.map((c) => c.key);
    const rows = body.map((r) => { const c: Record<string, string> = {}; r.forEach((v, j) => { const k = order[j]; if (k && v?.trim()) c[k] = v.trim(); }); return c; }).filter((c) => Object.keys(c).length);
    for (const r of rows) if (sheet.roles.date && r[sheet.roles.date]) { const d = r[sheet.roles.date]; r[sheet.roles.date] = isISO(d) ? d : (() => { const m = d.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : d; })(); }
    return { name: sheet.name, columns: cols, roles: sheet.roles, rows };
  }, [text, sheet]);
  return (
    <Modal title={`Paste rows into ${sheet.name}`} onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!parsed?.rows.length} onClick={() => parsed && onParsed(parsed)}>Preview {parsed?.rows.length ?? 0} rows</button></>}>
      <p className="muted" style={{ marginBottom: 10 }}>Copy rows from Excel and paste them here. With the header row, columns are matched by name; without it they're read in this order: {sheet.columns.map((c) => c.label).join(" · ")}.</p>
      <textarea className="textarea" autoFocus rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste here (Ctrl/⌘ + V)" aria-label="Rows to paste" />
    </Modal>
  );
}

type ImportPlan = { p: ParsedSourcingSheet; targetId: string | null; colMap: Record<string, string> };
function defaultMap(p: ParsedSourcingSheet, target?: SourcingSheet): Record<string, string> {
  if (!target) return {};
  const out: Record<string, string> = {};
  for (const c of p.columns) {
    const lbl = c.label.trim().toLowerCase();
    const remembered = target.importMap?.[lbl];
    if (remembered !== undefined && (remembered === "" || target.columns.some((x) => x.key === remembered))) { out[c.key] = remembered; continue; }
    out[c.key] = target.columns.find((x) => x.label.trim().toLowerCase() === lbl)?.key ?? "__new";
  }
  return out;
}
function ImportPreview({ parsed, sheets, rows, onClose, onImport }: { parsed: ParsedSourcingSheet[]; sheets: SourcingSheet[]; rows: SourcingRow[]; onClose: () => void; onImport: (p: ImportPlan[]) => void }) {
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(parsed.map((p) => [p.name, !/^interns?$/i.test(p.name.trim())])));
  const [targets, setTargets] = useState<Record<string, string>>(() => Object.fromEntries(parsed.map((p) => [p.name, sheets.find((s) => s.name.trim().toLowerCase() === p.name.trim().toLowerCase())?.id ?? ""])));
  const [maps, setMaps] = useState<Record<string, Record<string, string>>>(() => Object.fromEntries(parsed.map((p) => [p.name, defaultMap(p, sheets.find((s) => s.id === targets?.[p.name]) ?? sheets.find((s) => s.name.trim().toLowerCase() === p.name.trim().toLowerCase()))])));
  const setTarget = (p: ParsedSourcingSheet, id: string) => { setTargets((t) => ({ ...t, [p.name]: id })); setMaps((m) => ({ ...m, [p.name]: defaultMap(p, sheets.find((s) => s.id === id)) })); };
  const info = parsed.map((p) => {
    const match = sheets.find((s) => s.id === targets[p.name]);
    const colMap = maps[p.name] ?? {};
    let fresh = p.rows.length;
    if (match) {
      const seen = new Set(rows.filter((r) => r.sheetId === match.id).map((r) => rowKey(match, r.cells)));
      fresh = p.rows.filter((c) => { const m: Record<string, string> = {}; for (const [k, v] of Object.entries(c)) { const t = colMap[k]; if (t && t !== "__new") m[t] = v; } return !seen.has(rowKey(match, m)); }).length;
    }
    const unmatched = match ? p.columns.filter((c) => (colMap[c.key] ?? "__new") === "__new").length : 0;
    return { p, match, fresh, colMap, unmatched };
  });
  const total = info.filter((x) => on[x.p.name]).reduce((s, x) => s + x.fresh, 0);
  return (
    <Modal title="Import into the sourcing tracker" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!total} onClick={() => onImport(info.filter((x) => on[x.p.name]).map((x) => ({ p: x.p, targetId: x.match?.id ?? null, colMap: x.colMap })))}>Import {total.toLocaleString("en-IN")} rows</button></>}>
      <p className="muted" style={{ marginBottom: 10 }}>Choose where each tab goes. Importing into an existing sheet (say, a Tracxn export into Outbound) lets you match its columns once; the match is remembered for next time. Rows already there (same startup and date) are skipped.</p>
      <div className="src-import">
        {info.map(({ p, match, fresh, colMap, unmatched }) => (
          <div key={p.name} className={`src-import-row ${on[p.name] ? "" : "off"}`}>
            <input type="checkbox" checked={!!on[p.name]} onChange={(e) => setOn((o) => ({ ...o, [p.name]: e.target.checked }))} aria-label={`Import ${p.name}`} />
            <b>{p.name}</b>
            <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <select className="select sm" value={targets[p.name] ?? ""} onChange={(e) => setTarget(p, e.target.value)} aria-label={`Where ${p.name} goes`}>
                <option value="">New sheet “{p.name}”</option>{sheets.map((s) => <option key={s.id} value={s.id}>Into {s.name}</option>)}
              </select>
              <span className="faint">{p.rows.length.toLocaleString("en-IN")} rows{match ? ` · ${fresh.toLocaleString("en-IN")} new` : ""}</span>
            </span>
            {match ? (
              <details className="src-map" open={unmatched > 0 && unmatched < p.columns.length}>
                <summary>{p.columns.length - unmatched} of {p.columns.length} columns matched{unmatched ? ` · ${unmatched} will be added as new columns` : ""}</summary>
                <div className="src-map-grid">
                  {p.columns.map((c) => (
                    <label key={c.key}><span>{c.label}</span><Icon name="right" size={12} />
                      <select className="select sm" value={colMap[c.key] ?? "__new"} onChange={(e) => setMaps((m) => ({ ...m, [p.name]: { ...(m[p.name] ?? {}), [c.key]: e.target.value } }))}>
                        {match.columns.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                        <option value="__new">Add as a new column</option>
                        <option value="">Skip this column</option>
                      </select></label>
                  ))}
                </div>
              </details>
            ) : <span className="faint src-cols">{p.columns.slice(0, 8).map((c) => c.label).join(" · ")}{p.columns.length > 8 ? " …" : ""}</span>}
          </div>
        ))}
      </div>
      {parsed.some((p) => /^interns?$/i.test(p.name.trim())) && <p className="faint" style={{ fontSize: 12.5, marginTop: 8 }}>“Interns” has people's phone numbers, so it's unticked. Tick it if the whole team should see it.</p>}
    </Modal>
  );
}

/** "https://www.kiranaflow.in/about" → Kiranaflow; "linkedin.com/company/kirana-flow" → Kirana Flow. */
export function nameFromLink(raw: string): { name: string; website?: string; linkedin?: string } | null {
  const t = raw.trim(); if (!/\./.test(t) || /\s/.test(t)) return null;
  const url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  let u: URL; try { u = new URL(url); } catch { return null; }
  const title = (s: string) => s.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  if (/linkedin\.com$/i.test(u.hostname.replace(/^www\./, ""))) {
    const m = u.pathname.match(/\/(company|school|in)\/([^/?#]+)/i); if (!m) return null;
    return { name: title(decodeURIComponent(m[2]).replace(/\d+$/, "")), linkedin: `https://www.linkedin.com/${m[1]}/${m[2]}` };
  }
  const host = u.hostname.replace(/^www\./, "");
  const parts = host.split(".");
  const base = parts.length > 2 && /^(co|com|org|net|ac|gov)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2] ?? parts[0];
  if (!base) return null;
  return { name: title(base), website: host };
}
