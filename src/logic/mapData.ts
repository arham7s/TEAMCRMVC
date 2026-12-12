/**
 * CHANGED: data behind the Map page — a mind map (root → groups → items) and an Obsidian-style
 * graph (companies linked to sectors, founders, sources / events) for your companies and for the
 * Outreach Sheet, plus plain-English takeaways.
 */
import type { AppData, DealStage, ISODate, Prospect } from "../domain/types";
import { STAGES, STAGE_LABEL } from "../domain/pipeline";
import { dealRows, splitFounders, type DealRow } from "./deals";
import { CONVICTIONS, PROSPECT_STATUSES, sectorKey } from "./prospects";
import { addDays, todayISO } from "../lib/dates";

export type MapSource = "companies" | "outreach";
export type CompanyGroupBy = "sector" | "stage" | "source";
export type OutreachGroupBy = "sector" | "event" | "status";

export interface MapItem {
  id: string;
  label: string;
  sub?: string;
  /** CSS class for colour: st-<stage> or ps-<status>. */
  tone: string;
  /** 1..3 — how much is going on (size in the graph). */
  weight: number;
  companyId?: string;
  prospectId?: string;
  founders: string[];
  sector: string;
  source: string;
  stage?: DealStage;
  flags: string[];
}
export interface MapGroup { key: string; label: string; items: MapItem[]; hue: number }
export interface MindMap { root: string; groups: MapGroup[]; total: number }

export type NodeKind = "root" | "group" | "item" | "founder" | "source";
export interface GNode { id: string; kind: NodeKind; label: string; tone?: string; hue?: number; r: number; item?: MapItem; group?: MapGroup; degree: number }
export interface GLink { source: string; target: string; kind: "group" | "founder" | "source" }
export interface Graph { nodes: GNode[]; links: GLink[] }

const HUES = [352, 210, 145, 38, 275, 185, 20, 95, 320, 240, 60, 165];
const titleCase = (s: string) => s.replace(/\s+/g, " ").trim();

function groupByKey<T>(list: T[], key: (x: T) => { key: string; label: string }) {
  const m = new Map<string, { label: string; labels: Map<string, number>; items: T[] }>();
  for (const x of list) {
    const k = key(x);
    const g = m.get(k.key) ?? { label: k.label, labels: new Map<string, number>(), items: [] as T[] };
    g.items.push(x);
    g.labels.set(k.label, (g.labels.get(k.label) ?? 0) + 1);
    m.set(k.key, g);
  }
  return [...m.entries()].map(([k, g]) => ({ key: k, label: [...g.labels.entries()].sort((a, b) => b[1] - a[1])[0][0], items: g.items }));
}

/* ----------------------------------------------------------- companies */

function companyItem(r: DealRow): MapItem {
  const c = r.company;
  const flags: string[] = [];
  if (r.noNext) flags.push("No next step");
  if (r.last && r.last.days >= 14 && !["passed", "invested"].includes(r.stage)) flags.push(`Quiet ${r.last.days}d`);
  if (r.next?.overdue) flags.push("Next step late");
  return {
    id: `c:${c.id}`, label: c.name, sub: STAGE_LABEL[r.stage], tone: `st-${r.stage}`,
    weight: Math.min(3, 1 + Math.floor(r.stats.total / 3)), companyId: c.id,
    founders: splitFounders(c.founder), sector: titleCase(c.sector ?? "") || "No sector", source: titleCase(c.source ?? "") || "",
    stage: r.stage, flags,
  };
}

export function companyMindMap(d: AppData, by: CompanyGroupBy): MindMap {
  const rows = dealRows(d);
  const items = rows.map(companyItem);
  let groups = by === "stage"
    ? STAGES.map((s) => ({ key: s.value, label: s.label, items: items.filter((i) => i.stage === s.value) })).filter((g) => g.items.length)
    : groupByKey(items, (i) => (by === "sector" ? { key: sectorKey(i.sector === "No sector" ? "" : i.sector), label: i.sector } : { key: (i.source || "not set").toLowerCase(), label: i.source || "Source not set" }));
  if (by !== "stage") groups = groups.sort((a, b) => (a.label.startsWith("No ") || a.label.endsWith("not set") ? 1 : 0) - (b.label.startsWith("No ") || b.label.endsWith("not set") ? 1 : 0) || b.items.length - a.items.length);
  const order = Object.fromEntries(STAGES.map((s, i) => [s.value, i]));
  return {
    root: "My companies", total: items.length,
    groups: groups.map((g, i) => ({ ...g, hue: HUES[i % HUES.length], items: [...g.items].sort((a, b) => (order[b.stage!] ?? 0) - (order[a.stage!] ?? 0) || a.label.localeCompare(b.label)) })),
  };
}

/* ------------------------------------------------------------ outreach */

function prospectItem(p: Prospect, eventName: Map<string, string>, d: AppData): MapItem {
  const flags: string[] = [];
  if (p.conviction === "high" && p.status !== "contacted" && p.status !== "skip") flags.push("High conviction, not contacted");
  if (p.companyId && d.companies[p.companyId]) flags.push("In your pipeline");
  const conv = CONVICTIONS.find((c) => c.value === p.conviction)?.short;
  return {
    id: `p:${p.id}`, label: p.company, sub: [PROSPECT_STATUSES.find((s) => s.value === p.status)?.label, conv && `${conv} conviction`].filter(Boolean).join(" · "),
    tone: `ps-${p.status}`, weight: p.conviction === "high" ? 3 : p.conviction === "medium" ? 2 : 1, prospectId: p.id,
    companyId: p.companyId && d.companies[p.companyId] ? p.companyId : undefined,
    founders: splitFounders(p.founder), sector: titleCase(p.sector ?? "") || "No sector",
    source: p.eventId ? eventName.get(p.eventId) ?? "Event" : "Direct outreach", flags,
  };
}

export function outreachMindMap(d: AppData, by: OutreachGroupBy): MindMap {
  const eventName = new Map((d.settings.outreachEvents ?? []).map((e) => [e.id, e.name]));
  const items = Object.values(d.prospects).map((p) => prospectItem(p, eventName, d));
  let groups = by === "status"
    ? PROSPECT_STATUSES.map((s) => ({ key: s.value, label: s.label, items: items.filter((i) => i.tone === `ps-${s.value}`) })).filter((g) => g.items.length)
    : groupByKey(items, (i) => (by === "sector" ? { key: sectorKey(i.sector === "No sector" ? "" : i.sector), label: i.sector } : { key: i.source.toLowerCase(), label: i.source }));
  if (by !== "status") groups = groups.sort((a, b) => (a.label === "No sector" ? 1 : 0) - (b.label === "No sector" ? 1 : 0) || b.items.length - a.items.length);
  const rank = { "ps-contacted": 0, "ps-shortlisted": 1, "ps-new": 2, "ps-skip": 3 } as Record<string, number>;
  return {
    root: "Outreach Sheet", total: items.length,
    groups: groups.map((g, i) => ({ ...g, hue: HUES[i % HUES.length], items: [...g.items].sort((a, b) => b.weight - a.weight || (rank[a.tone] ?? 9) - (rank[b.tone] ?? 9) || a.label.localeCompare(b.label)) })),
  };
}

/* --------------------------------------------------------------- graph */

/** Obsidian-style graph: items + their group + founders (when shared or named) + source/event. */
export function toGraph(m: MindMap, opts: { founders: boolean; sources: boolean }): Graph {
  const nodes = new Map<string, GNode>();
  const links: GLink[] = [];
  const add = (n: Omit<GNode, "degree">) => { if (!nodes.has(n.id)) nodes.set(n.id, { ...n, degree: 0 }); return nodes.get(n.id)!; };
  for (const g of m.groups) {
    add({ id: `g:${g.key}`, kind: "group", label: g.label, hue: g.hue, r: 7 + Math.min(14, Math.sqrt(g.items.length) * 3), group: g });
    for (const it of g.items) {
      add({ id: it.id, kind: "item", label: it.label, tone: it.tone, hue: g.hue, r: 3.5 + it.weight * 1.5, item: it });
      links.push({ source: it.id, target: `g:${g.key}`, kind: "group" });
    }
  }
  if (opts.founders) {
    for (const g of m.groups) for (const it of g.items) for (const f of it.founders) {
      const id = `f:${f.toLowerCase().replace(/[^a-z ]/g, "").trim()}`;
      add({ id, kind: "founder", label: f, r: 3 });
      links.push({ source: it.id, target: id, kind: "founder" });
    }
  }
  if (opts.sources) {
    for (const g of m.groups) for (const it of g.items) {
      if (!it.source || it.source.toLowerCase() === g.label.toLowerCase()) continue;
      const id = `s:${it.source.toLowerCase()}`;
      add({ id, kind: "source", label: it.source, r: 5 });
      links.push({ source: it.id, target: id, kind: "source" });
    }
  }
  for (const l of links) { nodes.get(l.source)!.degree++; nodes.get(l.target)!.degree++; }
  return { nodes: [...nodes.values()], links };
}

/* ----------------------------------------------------------- takeaways */

export interface Takeaway { text: string; tone?: "good" | "warn" | "info"; focus?: string }
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const list = (xs: string[], n = 3) => (xs.length <= n ? xs.join(", ") : `${xs.slice(0, n).join(", ")} +${xs.length - n} more`);

export function companyTakeaways(d: AppData, today: ISODate = todayISO()): Takeaway[] {
  const rows = dealRows(d, today);
  if (!rows.length) return [{ text: "No companies yet — log a call or outreach and they’ll appear here." }];
  const out: Takeaway[] = [];
  const bySector = groupByKey(rows, (r) => ({ key: sectorKey(r.company.sector), label: titleCase(r.company.sector ?? "") || "No sector" })).filter((g) => g.label !== "No sector").sort((a, b) => b.items.length - a.items.length);
  const top = bySector.slice(0, 3);
  if (top.length) out.push({ text: `${rows.length} companies across ${bySector.length} sectors. Most of your time: ${top.map((g) => `${g.label} (${g.items.length})`).join(", ")} — ${pct(top.reduce((s, g) => s + g.items.length, 0), rows.length)}% of everything.`, focus: `g:${sectorKey(top[0].label)}` });
  const order = STAGES.map((s) => s.value);
  const deep = bySector.filter((g) => g.items.some((r) => ["evaluation", "ic", "termsheet", "invested"].includes(r.stage)));
  if (deep.length) out.push({ text: `Sectors that went deep (evaluation or later): ${list(deep.map((g) => g.label), 4)}.`, tone: "good" });
  const shallow = bySector.filter((g) => g.items.length >= 2 && g.items.every((r) => order.indexOf(r.stage) <= order.indexOf("contacted") || r.stage === "passed"));
  if (shallow.length) out.push({ text: `Lots of looking, no calls yet: ${list(shallow.map((g) => `${g.label} (${g.items.length})`))}.`, tone: "warn", focus: `g:${sectorKey(shallow[0].label)}` });
  // Activity in the last 30 days by sector
  const from = addDays(today, -30);
  const act = new Map<string, { label: string; n: number }>();
  for (const l of Object.values(d.logs)) {
    if (l.date < from || l.date > today) continue;
    for (const e of [...l.calls, ...l.ics, ...l.outreach, ...l.preIc, ...l.postIc]) {
      const c = e.companyId ? d.companies[e.companyId] : undefined;
      // CHANGED: "Space Tech" and "SpaceTech" count as one sector.
      if (c) { const k = sectorKey(c.sector); const cur = act.get(k) ?? { label: titleCase(c.sector ?? "") || "No sector", n: 0 }; cur.n++; act.set(k, cur); }
    }
  }
  const hot = [...act.values()].filter((x) => x.label !== "No sector").sort((a, b) => b.n - a.n).map((x) => [x.label, x.n] as const);
  if (hot.length) out.push({ text: `Last 30 days you were busiest in ${hot.slice(0, 2).map(([s, n]) => `${s} (${n} activities)`).join(" and ")}.`, tone: "info" });
  const stageMix = STAGES.map((s) => [s.label, rows.filter((r) => r.stage === s.value).length] as const).filter(([, n]) => n);
  out.push({ text: `Stage mix: ${stageMix.map(([l, n]) => `${n} ${l.toLowerCase()}`).join(" · ")}.` });
  const passed = rows.filter((r) => r.stage === "passed");
  if (passed.length) {
    const reasons = groupByKey(passed, (r) => ({ key: (r.company.passReason ?? "").toLowerCase().trim() || "none", label: r.company.passReason?.trim() || "no reason logged" })).sort((a, b) => b.items.length - a.items.length);
    out.push({ text: `Passed on ${passed.length} — most often because of ${reasons[0].label.toLowerCase()} (${reasons[0].items.length}).` });
  }
  const noNext = rows.filter((r) => r.noNext);
  if (noNext.length) out.push({ text: `${noNext.length} active deal${noNext.length === 1 ? "" : "s"} with no next step: ${list(noNext.map((r) => r.company.name))}.`, tone: "warn", focus: `c:${noNext[0].company.id}` });
  const noSector = rows.filter((r) => !r.company.sector?.trim());
  if (noSector.length) out.push({ text: `${noSector.length} compan${noSector.length === 1 ? "y has" : "ies have"} no sector — add one so the map groups them.`, tone: "info" });
  return out;
}

export function outreachTakeaways(d: AppData): Takeaway[] {
  const ps = Object.values(d.prospects);
  if (!ps.length) return [{ text: "The Outreach Sheet is empty — paste a list of companies there to map it." }];
  const out: Takeaway[] = [];
  const contacted = ps.filter((p) => p.status === "contacted");
  const groups = groupByKey(ps, (p) => ({ key: sectorKey(p.sector), label: titleCase(p.sector ?? "") || "No sector" })).filter((g) => g.label !== "No sector").sort((a, b) => b.items.length - a.items.length);
  out.push({ text: `${ps.length} companies on the sheet across ${groups.length} sectors; you’ve contacted ${contacted.length} (${pct(contacted.length, ps.length)}%).` });
  if (groups.length) out.push({ text: `Biggest buckets: ${groups.slice(0, 3).map((g) => `${g.label} (${g.items.length})`).join(", ")}.`, focus: `g:${groups[0].key}` });
  const untapped = groups.map((g) => ({ g, left: g.items.filter((p) => p.status === "new" || p.status === "shortlisted").length, done: g.items.filter((p) => p.status === "contacted").length })).filter((x) => x.left >= 3).sort((a, b) => b.left - a.left);
  if (untapped.length) out.push({ text: `Most untapped: ${untapped.slice(0, 2).map((x) => `${x.g.label} — ${x.left} not contacted yet, ${x.done} done`).join("; ")}.`, tone: "warn", focus: `g:${untapped[0].g.key}` });
  const best = groups.map((g) => ({ g, rate: pct(g.items.filter((p) => p.status === "contacted").length, g.items.length) })).filter((x) => x.g.items.length >= 3).sort((a, b) => b.rate - a.rate)[0];
  if (best && best.rate > 0) out.push({ text: `Best covered: ${best.g.label} (${best.rate}% contacted).`, tone: "good" });
  const high = ps.filter((p) => p.conviction === "high" && p.status !== "contacted" && p.status !== "skip");
  if (high.length) out.push({ text: `${high.length} high-conviction compan${high.length === 1 ? "y" : "ies"} not contacted yet: ${list(high.map((p) => p.company))}.`, tone: "warn", focus: `p:${high[0].id}` });
  const events = d.settings.outreachEvents ?? [];
  if (events.length) {
    const ev = events.map((e) => { const its = ps.filter((p) => p.eventId === e.id); return { e, n: its.length, c: its.filter((p) => p.status === "contacted").length }; }).filter((x) => x.n).sort((a, b) => b.c - a.c || b.n - a.n);
    if (ev.length) out.push({ text: `By event: ${ev.slice(0, 3).map((x) => `${x.e.name} ${x.c}/${x.n} contacted`).join(" · ")}.`, tone: "info" });
  }
  const inPipe = ps.filter((p) => p.companyId && d.companies[p.companyId]);
  if (inPipe.length) out.push({ text: `${inPipe.length} moved into your pipeline as companies.`, tone: "good" });
  const skip = ps.filter((p) => p.status === "skip").length;
  if (skip) out.push({ text: `${skip} marked “not a fit”.` });
  return out;
}
