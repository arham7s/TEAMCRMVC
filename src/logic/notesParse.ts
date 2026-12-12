/**
 * CHANGED: raw call notes → evaluation fields. Works on this device, no AI service:
 *  - "Label: answer" / "Label - answer" lines matched to the Master Format (plus common shorthand),
 *    continuation lines join the field above;
 *  - "Next steps / Action items / To do" blocks → next steps;
 *  - "Founders: …" / "Attendees: …" → who was on the call;
 *  - numbers & facts anywhere (round size, revenue, location…) via the deck reader;
 *  - the whole paste is kept as call notes.
 */
import { EVAL_FIELDS } from "../domain/evaluation";
import { suggestFromDeck, type DeckSuggestion } from "./deckExtract";

const ALIAS: Record<string, string> = {
  "location": "location", "hq": "location", "based in": "location", "city": "location",
  "founded": "incorporated", "incorporated": "incorporated", "year founded": "incorporated", "incorporation": "incorporated",
  "launch": "launch", "launched": "launch",
  "incubator": "incubated", "accelerator": "incubated", "incubated": "incubated",
  "founder background": "pedigree", "pedigree": "pedigree", "background": "pedigree", "founders background": "pedigree",
  "team": "teamSize", "team size": "teamSize", "headcount": "teamSize", "employees": "teamSize",
  "market": "market", "tam": "market", "market size": "market",
  "problem": "problem", "pain point": "problem",
  "solution": "solution", "product": "solution", "what they do": "solution",
  "value prop": "valueProp", "value proposition": "valueProp",
  "ip": "ip", "patents": "ip", "patent": "ip",
  "customers": "audience", "target customer": "audience", "target audience": "audience", "icp": "audience",
  "business model": "revenueModel", "revenue model": "revenueModel", "pricing": "revenueModel",
  "clients": "clients", "pilots": "clients", "current clients": "clients", "traction": "clients", "logos": "clients",
  "moat": "usp", "usp": "usp", "differentiation": "usp", "edge": "usp",
  "gtm": "gtm", "go to market": "gtm", "distribution": "gtm", "sales": "gtm",
  "geography": "geo", "presence": "geo", "geo": "geo",
  "unit economics": "unitEconomics", "cac": "unitEconomics", "ltv": "unitEconomics",
  "acv": "acv", "aov": "acv", "ticket size": "acv",
  "repeat": "repeatRate", "repeat rate": "repeatRate", "retention": "repeatRate",
  "competition": "competition", "competitors": "competition",
  "revenue": "lastFyRevenue", "last fy revenue": "lastFyRevenue", "fy revenue": "lastFyRevenue", "fy25 revenue": "lastFyRevenue", "fy26 revenue": "lastFyRevenue",
  "ytd": "ytdRevenue", "ytd revenue": "ytdRevenue",
  "projection": "projThisYear", "projections": "projThisYear", "this year projection": "projThisYear",
  "next year": "projNextYear", "next year projection": "projNextYear",
  "mrr": "mrr", "arr": "mrr", "monthly revenue": "mrr",
  "growth": "customerGrowth", "customer growth": "customerGrowth",
  "gross margin": "grossMargin", "margins": "grossMargin", "gm": "grossMargin",
  "burn": "burn", "burn rate": "burn", "monthly burn": "burn",
  "runway": "runway",
  "previous round": "prevRound", "last round": "prevRound", "raised so far": "prevRound", "raised": "prevRound",
  "previous valuation": "prevValuation", "last valuation": "prevValuation",
  "investors": "investors", "existing investors": "investors", "cap table investors": "investors",
  "round": "roundSize", "raising": "roundSize", "round size": "roundSize", "ask": "roundSize", "current round": "roundSize",
  "valuation": "roundValuation", "pre money": "roundValuation", "post money": "roundValuation",
  "commitment": "commitment", "committed": "commitment", "commitments": "commitment",
  "valuation rationale": "valuationRationale",
  "use of funds": "fundUse", "fund use": "fundUse", "fund utilization": "fundUse", "use of proceeds": "fundUse",
  "exit": "exit", "exit plan": "exit",
  "captable": "captable", "cap table": "captable",
  "mis": "mis", "financial model": "mis",
};
const NEXT = /^(next steps?|action items?|to ?dos?|follow[- ]?ups?|asks?|pending)$/;
const WHO = /^(founders?|attendees|on the call|participants|with)$/;
const VERDICT = /^(verdict|view|my view|take|recommendation)$/;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const LABELS = new Map<string, string>([...EVAL_FIELDS.map((f) => [norm(f.label), f.k] as [string, string]), ...Object.entries(ALIAS)]);

function fieldFor(label: string): string | undefined {
  const n = norm(label);
  if (!n || n.split(" ").length > 6) return undefined;
  return LABELS.get(n) ?? LABELS.get(n.replace(/s$/, ""));
}

export interface NotesResult { rows: DeckSuggestion[]; nextSteps?: string; attendees?: string; verdict?: "strong" | "maybe" | "pass" }

export function parseCallNotes(text: string): NotesResult {
  const lines = text.replace(/\r/g, "").split("\n");
  const vals = new Map<string, string[]>();
  const next: string[] = [];
  let who: string | undefined, verdict: NotesResult["verdict"];
  let cur: { kind: "field"; k: string } | { kind: "next" } | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (cur?.kind === "field") cur = null; continue; }
    const bare = line.replace(/^[-*•·>\d.)\s]+/, "").trim();
    const m = bare.match(/^([A-Za-z][A-Za-z0-9 /&'’()-]{1,40}?)\s*(?::|–|—|\s-\s)\s*(.*)$/);
    const heading = !m && /:$/.test(bare) ? bare.slice(0, -1) : undefined;
    const label = m?.[1] ?? heading;
    const rest = (m?.[2] ?? "").trim();
    if (label) {
      const nl = norm(label);
      if (NEXT.test(nl)) { cur = { kind: "next" }; if (rest) next.push(rest); continue; }
      if (WHO.test(nl) && rest) { who = rest; cur = null; continue; }
      if (VERDICT.test(nl) && rest) { const r = rest.toLowerCase(); verdict = /pass|not for us|no go/.test(r) ? "pass" : /strong|yes|proceed|move ahead|great/.test(r) ? "strong" : "maybe"; cur = null; continue; }
      const k = fieldFor(label);
      if (k) { cur = { kind: "field", k }; if (!vals.has(k)) vals.set(k, []); if (rest) vals.get(k)!.push(rest); continue; }
    }
    if (cur?.kind === "next") { next.push(bare); continue; }
    if (cur?.kind === "field" && /^[-*•·]/.test(line)) { vals.get(cur.k)!.push(bare); continue; }
    if (cur?.kind === "field") { vals.get(cur.k)!.push(bare); continue; }
    // "- Send MIS by Friday" style lines anywhere: catch obvious actions.
    if (/^[-*•·]?\s*(send|share|get|schedule|set up|intro|follow up|check|ask)\b/i.test(bare) && bare.length < 140) next.push(bare);
  }
  const rows: DeckSuggestion[] = [];
  for (const [k, vs] of vals) { const v = vs.join("; ").trim(); if (v) rows.push({ k, value: v, from: "your notes" }); }
  // Facts written in sentences ("raising 3 Cr at 30 Cr pre", "based out of Pune") — only where no label matched.
  try {
    for (const s of suggestFromDeck([{ n: 1, title: "", text }])) if (!vals.has(s.k) && EVAL_FIELDS.some((f) => f.k === s.k)) rows.push({ ...s, from: "spotted in notes" });
  } catch { /* best effort */ }
  const order = new Map(EVAL_FIELDS.map((f, i) => [f.k, i]));
  rows.sort((a, b) => (order.get(a.k) ?? 99) - (order.get(b.k) ?? 99));
  return { rows, nextSteps: next.length ? next.map((x) => `• ${x}`).join("\n") : undefined, attendees: who, verdict };
}
