import type { AppData, DealStage } from "../domain/types";
import { STAGE_LABEL, stageOf } from "../domain/pipeline";
import { companyStats } from "../logic/selectors";
import { addDays, startOfWeek, todayISO } from "../lib/dates";
import { normName } from "../lib/text";
import { rowDate, type SourcingSheet } from "./sourcing";
import { claimLive } from "./types";

/**
 * Team-level views built from the shared data only (never anyone's private log):
 * the team feed, weekly meeting pack, daily digest, funnel and sector heatmap.
 */
const ORDER: DealStage[] = ["sourced", "contacted", "call", "evaluation", "ic", "termsheet", "invested"];
export const splitNames = (raw?: string) => (raw ?? "").split(/\s*(?:&|,|\/|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);

/* ------------------------------------------------------------- team feed */
export interface FeedItem { key: string; at: string; by?: string; text: string; kind: "sourcing" | "idea" | "stage" | "ic" | "comment" | "eval" | "claim"; companyId?: string; q?: string }

export function teamFeed(d: AppData, nameOf: (id?: string) => string): FeedItem[] {
  const out: FeedItem[] = [];
  const sheets = d.sourcingSheets ?? {};
  // Rows added together (an import) collapse into one line.
  const batches = new Map<string, { n: number; sheet: string; by?: string; at: string; first: string }>();
  for (const r of Object.values(d.sourcing ?? {})) {
    const sh = sheets[r.sheetId]; if (!sh) continue;
    const k = `${r.sheetId}|${r.createdAt}`;
    const b = batches.get(k) ?? { n: 0, sheet: sh.name, by: r.createdBy, at: r.createdAt, first: (sh.roles.startup && r.cells[sh.roles.startup]) || "a row" };
    b.n++; batches.set(k, b);
  }
  for (const [k, b] of batches) out.push({ key: "s" + k, at: b.at, by: b.by, kind: "sourcing", q: b.n === 1 ? b.first : undefined, text: b.n === 1 ? `logged ${b.first} in ${b.sheet}` : `imported ${b.n.toLocaleString("en-IN")} rows into ${b.sheet}` });
  const ib = new Map<string, { n: number; by?: string; at: string; first: string }>();
  for (const i of Object.values(d.ideas ?? {})) { const e = ib.get(i.createdAt) ?? { n: 0, by: i.createdBy, at: i.createdAt, first: i.startup }; e.n++; ib.set(i.createdAt, e); }
  for (const [k, b] of ib) out.push({ key: "i" + k, at: b.at, by: b.by, kind: "idea", text: b.n === 1 ? `added ${b.first} to Ideas` : `imported ${b.n} ideas` });
  for (const c of Object.values(d.companies)) {
    (c.stageLog ?? []).forEach((s, i) => { if (i > 0 || s.stage !== "sourced") out.push({ key: `st${c.id}${s.at}`, at: s.at, kind: "stage", companyId: c.id, text: `${c.name} moved to ${STAGE_LABEL[s.stage]}` }); });
    if (c.ic?.decision && c.ic.decidedAt) out.push({ key: "d" + c.id, at: c.ic.decidedAt, kind: "ic", companyId: c.id, by: c.updatedBy, text: `IC decision on ${c.name}: ${c.ic.decision}` });
  }
  for (const cm of Object.values(d.comments ?? {})) out.push({ key: "c" + cm.id, at: cm.createdAt, by: cm.createdBy, kind: "comment", companyId: cm.companyId, text: `commented on ${d.companies[cm.companyId]?.name ?? "a deal"}: “${cm.text.slice(0, 120)}”` });
  for (const e of Object.values(d.evals ?? {})) if (e.createdBy) out.push({ key: "e" + e.id, at: e.createdAt, by: e.createdBy, kind: "eval", text: `started an evaluation of ${e.companyName}` });
  for (const c of Object.values(d.claims ?? {})) if (claimLive(c)) out.push({ key: "cl" + c.key + c.at, at: c.at, by: c.by, kind: "claim", q: c.name, text: `is reaching out to ${c.name}` });
  void nameOf;
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 400);
}

/* ------------------------------------------------------- weekly meeting */
export function weeklyPack(d: AppData, weekStart: string, nameOf: (id?: string) => string) {
  const end = addDays(weekStart, 6);
  const inWeek = (iso?: string) => !!iso && iso.slice(0, 10) >= weekStart && iso.slice(0, 10) <= end;
  const sheets = d.sourcingSheets ?? {};
  const byPerson = new Map<string, number>();
  let sourced = 0;
  for (const r of Object.values(d.sourcing ?? {})) {
    const sh = sheets[r.sheetId]; if (!sh) continue;
    if (!inWeek(rowDate(sh, r))) continue;
    sourced++;
    for (const n of splitNames(sh.roles.manager ? r.cells[sh.roles.manager] : nameOf(r.createdBy))) byPerson.set(n, (byPerson.get(n) ?? 0) + 1);
  }
  const ideas = Object.values(d.ideas ?? {}).filter((i) => inWeek(i.date ?? i.createdAt));
  const st = companyStats(d);
  const moved = Object.values(d.companies).flatMap((c) => (c.stageLog ?? []).filter((s) => inWeek(s.at) && s.stage !== "sourced").map((s) => ({ c, stage: s.stage, at: s.at })))
    .sort((a, b) => b.at.localeCompare(a.at));
  const atIc = Object.values(d.companies).filter((c) => stageOf(c, st[c.id]).stage === "ic");
  const icThisWeek = atIc.filter((c) => inWeek(c.ic?.date));
  const decisions = atIc.filter((c) => !c.ic?.decision);
  const today = todayISO();
  const overdue = new Map<string, { text: string; due: string }[]>();
  for (const r of Object.values(d.reminders ?? {})) {
    if (r.done || !r.assigneeId || !r.due || r.due >= today) continue;
    const n = nameOf(r.assigneeId); const l = overdue.get(n) ?? []; l.push({ text: r.text, due: r.due }); overdue.set(n, l);
  }
  return {
    weekStart, end, sourced,
    byPerson: [...byPerson.entries()].sort((a, b) => b[1] - a[1]),
    ideas, moved, icThisWeek, decisions,
    overdue: [...overdue.entries()].sort((a, b) => b[1].length - a[1].length),
  };
}

/* ---------------------------------------------------------- daily digest */
export function digest(d: AppData, me: string, myName: string, since: string) {
  const sheets = d.sourcingSheets ?? {};
  const sourced = Object.values(d.sourcing ?? {}).filter((r) => r.createdAt > since && r.createdBy && r.createdBy !== me);
  const names = [...new Set(sourced.map((r) => { const sh = sheets[r.sheetId]; return sh?.roles.startup ? r.cells[sh.roles.startup] : ""; }).filter(Boolean))];
  const moved = Object.values(d.companies).flatMap((c) => (c.updatedBy === me ? [] : c.stageLog ?? []).filter((s) => s.at > since && s.stage !== "sourced").map((s) => ({ c, stage: s.stage })));
  const mentions = Object.values(d.comments ?? {}).filter((c) => c.createdAt > since && c.createdBy !== me && c.mentions?.includes(me));
  const today = todayISO();
  const due = Object.values(d.reminders ?? {}).filter((r) => !r.done && r.due && r.due <= today && (r.assigneeId ? r.assigneeId === me : (r.createdBy ?? me) === me));
  const claimsByOthers = Object.values(d.claims ?? {}).filter((c) => claimLive(c) && c.at > since && c.by !== me);
  void myName;
  return { sourced: sourced.length, names, moved, mentions, due, claimsByOthers, empty: !sourced.length && !moved.length && !mentions.length && !due.length && !claimsByOthers.length };
}

/* ------------------------------------------------------------------ funnel */
export const FUNNEL = ["Logged", "Meeting", "Evaluation", "IC", "Invested"] as const;
export type FunnelRow = { label: string; counts: number[] };

export function funnel(d: AppData) {
  const sheets = Object.values(d.sourcingSheets ?? {});
  const isTop = (s: SourcingSheet) => /outbound|inbound/i.test(s.name) || !sheets.some((x) => /outbound|inbound/i.test(x.name));
  const meetingNames = new Set<string>();
  const icNames = new Set<string>();
  for (const r of Object.values(d.sourcing ?? {})) {
    const sh = d.sourcingSheets?.[r.sheetId]; if (!sh?.roles.startup) continue;
    const k = normName(r.cells[sh.roles.startup] ?? "");
    if (/meeting/i.test(sh.name)) meetingNames.add(k);
    if (/\bic\b/i.test(sh.name)) icNames.add(k);
  }
  const st = companyStats(d);
  const coStage = new Map<string, DealStage>();
  for (const c of Object.values(d.companies)) {
    let s = stageOf(c, st[c.id]).stage;
    if (s === "passed") { const best = [...(c.stageLog ?? [])].map((x) => x.stage).filter((x) => x !== "passed").sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))[0]; s = best ?? "sourced"; }
    coStage.set(normName(c.name), s);
  }
  const evalNames = new Set(Object.values(d.evals ?? {}).map((e) => normName(e.companyName)));
  const level = (k: string) => {
    const s = coStage.get(k); const i = s ? ORDER.indexOf(s) : -1;
    if (s === "invested") return 4;
    if (icNames.has(k) || i >= ORDER.indexOf("ic")) return 3;
    if (evalNames.has(k) || i >= ORDER.indexOf("evaluation")) return 2;
    if (meetingNames.has(k) || i >= ORDER.indexOf("call")) return 1;
    return 0;
  };
  const people = new Map<string, number[]>();
  const sources = new Map<string, number[]>();
  const add = (m: Map<string, number[]>, label: string, lv: number) => { const a = m.get(label) ?? [0, 0, 0, 0, 0]; for (let i = 0; i <= lv; i++) a[i]++; m.set(label, a); };
  const total = [0, 0, 0, 0, 0];
  for (const r of Object.values(d.sourcing ?? {})) {
    const sh = d.sourcingSheets?.[r.sheetId]; if (!sh?.roles.startup || !isTop(sh)) continue;
    const k = normName(r.cells[sh.roles.startup] ?? ""); if (!k) continue;
    const lv = level(k);
    for (let i = 0; i <= lv; i++) total[i]++;
    for (const n of splitNames(sh.roles.manager ? r.cells[sh.roles.manager] : "") ) add(people, n, lv);
    const src = (sh.roles.source && r.cells[sh.roles.source]?.trim()) || sh.name;
    add(sources, src.length > 30 ? src.slice(0, 30) + "…" : src, lv);
  }
  const rows = (m: Map<string, number[]>) => [...m.entries()].map(([label, counts]) => ({ label, counts })).sort((a, b) => b.counts[0] - a.counts[0]);
  return { total, people: rows(people), sources: rows(sources).slice(0, 15) };
}

/* ---------------------------------------------------------- sector heatmap */
export function sectorHeatmap(d: AppData, months = 6) {
  const today = todayISO();
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) { const dt = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1); keys.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`); }
  const grid = new Map<string, { label: string; counts: number[]; names: Map<string, number> }>();
  for (const r of Object.values(d.sourcing ?? {})) {
    const sh = d.sourcingSheets?.[r.sheetId]; if (!sh?.roles.sector) continue;
    const v = (r.cells[sh.roles.sector] ?? "").trim(); if (!v) continue;
    const m = keys.indexOf(rowDate(sh, r).slice(0, 7)); if (m < 0) continue;
    const k = v.toLowerCase();
    const e = grid.get(k) ?? { label: v, counts: keys.map(() => 0), names: new Map() };
    e.counts[m]++; e.names.set(v, (e.names.get(v) ?? 0) + 1); grid.set(k, e);
  }
  const rows = [...grid.values()].map((e) => ({ label: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0], counts: e.counts, total: e.counts.reduce((s, x) => s + x, 0) }))
    .sort((a, b) => b.total - a.total).slice(0, 18);
  const quiet = rows.filter((r) => r.counts.slice(0, -2).reduce((s, x) => s + x, 0) >= 4 && r.counts.slice(-2).every((x) => x === 0)).map((r) => r.label);
  const max = Math.max(1, ...rows.flatMap((r) => r.counts));
  return { months: keys, rows, quiet, max };
}

export const thisWeek = () => startOfWeek(todayISO());
