import { currentMemberName } from "../team/session";
/**
 * CHANGED: Founder brief — everything stored about a company on one page: snapshot, founders,
 * what every evaluation says (latest answer per field), open questions, notes, outreach history,
 * files, follow-ups and next step. Shares the IC-note model so it exports to the same PDF.
 */
import type { AppData, ISODate } from "../domain/types";
import { EVAL_FIELDS, EVAL_VERDICTS } from "../domain/evaluation";
import { STAGE_LABEL } from "../domain/pipeline";
import { formatDayMonth, formatLong, todayISO } from "../lib/dates";
import { companyTimeline } from "./selectors";
import { evalsForCompany } from "./evals";
import { notesForCompany, noteTitleOf } from "./notes";
import { dealRows, founderDirectory, splitFounders } from "./deals";
import type { NoteModel, NoteSection } from "./icNote";

const GROUPS: { heading: string; keys: string[] }[] = [
  { heading: "The business", keys: ["problem", "solution", "valueProp", "market", "audience", "usp", "ip", "competition"] },
  { heading: "Traction", keys: ["clients", "revenueModel", "lastFyRevenue", "ytdRevenue", "mrr", "customerGrowth", "unitEconomics", "acv", "repeatRate", "gtm", "geo"] },
  { heading: "Team & health", keys: ["location", "incorporated", "pedigree", "teamSize", "incubated", "grossMargin", "burn", "runway"] },
  { heading: "Funding & the round", keys: ["prevRound", "prevValuation", "investors", "roundSize", "roundValuation", "commitment", "valuationRationale", "fundUse", "exit", "captable", "mis"] },
];
const LABEL = Object.fromEntries(EVAL_FIELDS.map((f) => [f.k, f.label]));
LABEL.prevValuation = "Previous valuation"; LABEL.roundValuation = "Round valuation";

export function buildFounderBrief(d: AppData, companyId: string, today: ISODate = todayISO()): NoteModel | null {
  const c = d.companies[companyId];
  if (!c) return null;
  const row = dealRows(d, today).find((r) => r.company.id === companyId);
  const evals = evalsForCompany(d.evals, companyId); // newest first
  // Latest non-empty answer per field, with the call date it came from.
  const val: Record<string, { v: string; date: ISODate }> = {};
  for (const e of [...evals].reverse()) for (const f of EVAL_FIELDS) { const v = e.values?.[f.k]?.trim(); if (v) val[f.k] = { v, date: e.date }; }
  const multi = evals.length > 1;
  const cell = (k: string) => (val[k] ? `${val[k].v}${multi ? `  (${formatDayMonth(val[k].date)})` : ""}` : "");

  const fields = d.settings.customFields ?? [];
  const snapshot: [string, string][] = ([
    ["Stage", row ? STAGE_LABEL[row.stage] : ""], ["Sector", c.sector ?? ""], ["Round", c.round ?? ""], ["Source", c.source ?? ""],
    ["Raising", val.roundSize?.v ?? ""], ["Valuation", val.roundValuation?.v ?? ""],
    ["Last touch", row?.last ? `${row.last.what}, ${formatDayMonth(row.last.date)}` : ""],
    ["Next step", row?.next ? `${row.next.text}${row.next.due ? ` (${formatDayMonth(row.next.due)})` : ""}` : "None set"],
    ["Website", c.website ?? ""],
    ...fields.map((f) => [f.label, c.custom?.[f.id] ?? ""] as [string, string]),
  ] as [string, string][]).filter(([, x]) => x.trim());

  const sections: NoteSection[] = [];
  // Founders, with any other companies they're linked to.
  const dir = founderDirectory(d);
  const fRows: [string, string][] = splitFounders(c.founder).map((n, i) => {
    const f = dir.find((x) => x.name.toLowerCase() === n.toLowerCase());
    const other = f?.companies.filter((x) => x.company.id !== c.id).map((x) => `${x.company.name} (${STAGE_LABEL[x.stage]})`) ?? [];
    const contact = i === 0 ? [c.email, c.phone, c.linkedin].filter(Boolean).join(" · ") : [f?.email, f?.phone, f?.linkedin].filter(Boolean).join(" · ");
    return [n, [contact, other.length ? `Also: ${other.join(", ")}` : "", f?.prospectOnly.length ? `On outreach sheet: ${f.prospectOnly.join(", ")}` : ""].filter(Boolean).join("\n") || "—"];
  });
  if (fRows.length) sections.push({ heading: "Founders", rows: fRows });

  for (const g of GROUPS) {
    const rows = g.keys.filter((k) => val[k]).map((k) => [LABEL[k], cell(k)] as [string, string]);
    if (rows.length) sections.push({ heading: g.heading, rows });
  }

  if (evals.length) {
    sections.push({ heading: "Evaluation calls", rows: evals.map((e) => {
      const v = EVAL_VERDICTS.find((x) => x.value === e.verdict)?.label.split(" — ")[0];
      return [formatDayMonth(e.date) + " " + e.date.slice(0, 4), [v && `Verdict: ${v}`, e.attendees && `With: ${e.attendees}`, e.nextSteps?.trim() && `Next: ${e.nextSteps.trim()}`, e.scratch?.trim() && `Notes: ${e.scratch.trim().slice(0, 400)}${e.scratch.trim().length > 400 ? "…" : ""}`].filter(Boolean).join("\n") || "—"] as [string, string];
    }) });
  }

  const tl = companyTimeline(d, companyId);
  const outreach = tl.filter((e) => e.kind === "outreach");
  const calls = tl.filter((e) => e.kind === "calls" || e.kind === "ics");
  const hist: [string, string][] = [...calls, ...outreach].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
    .map((e) => [formatDayMonth(e.date) + " " + e.date.slice(0, 4), `${e.headline}${e.status && !e.headline.toLowerCase().includes(e.status.toLowerCase()) ? ` · ${e.status}` : ""}${e.notes ? `\n${e.notes.slice(0, 200)}` : ""}`]);
  if (hist.length) sections.push({ heading: `History (${calls.length} calls/IC, ${outreach.length} outreach)`, rows: hist });

  const open: string[] = [];
  if (row?.next) open.push(`Next step: ${row.next.text}${row.next.due ? ` — ${formatDayMonth(row.next.due)}` : ""}`);
  for (const f of Object.values(d.followups).filter((x) => x.companyId === companyId && x.status === "pending").sort((a, b) => a.dueDate.localeCompare(b.dueDate)))
    open.push(`${f.task} — due ${formatDayMonth(f.dueDate)}`);
  if (c.passReason && row?.stage === "passed") open.push(`Passed: ${c.passReason}`);
  if (open.length) sections.push({ heading: "Open items", paras: open });

  const notes = notesForCompany(d, companyId);
  if (notes.length) sections.push({ heading: "Notes", rows: notes.slice(0, 8).map((n) => [noteTitleOf(n), n.text.trim().slice(0, 300) + (n.text.trim().length > 300 ? "…" : "")] as [string, string]) });

  const files = Object.values(d.files ?? {}).filter((f) => f.companyId === companyId);
  if (files.length) sections.push({ heading: "Files", paras: [files.map((f) => `${f.name}${f.tag === "deck" ? " (deck)" : ""}`).join(" · ")] });

  const ask = EVAL_FIELDS.filter((f) => !val[f.k]).map((f) => f.label);
  if (ask.length) sections.push({ heading: evals.length ? "Still to ask" : "Cover on the first call", bullets: ask.slice(0, 16) });

  return {
    title: `${c.name} — Founder brief`,
    subtitle: `${[c.founder, c.sector].filter(Boolean).join(" · ") || "Company brief"} · as of ${formatLong(today)}`,
    snapshot, sections,
    footer: `${currentMemberName()} · Venture Catalysts · Confidential`,
  };
}

export function briefText(m: NoteModel): string {
  const out = [m.title, m.subtitle, ""];
  for (const [a, b] of m.snapshot) out.push(`${a}: ${b}`);
  for (const s of m.sections) {
    out.push("", s.heading.toUpperCase());
    s.rows?.forEach(([a, b]) => out.push(`- ${a}: ${b.replace(/\n/g, "; ")}`));
    s.paras?.forEach((p) => out.push(`- ${p}`));
    s.bullets?.forEach((p) => out.push(`- ${p}`));
  }
  return out.join("\n");
}
