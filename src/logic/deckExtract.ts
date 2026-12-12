/**
 * CHANGED: "Fill from deck" — reads a pitch deck's text (PDF or PPTX) and suggests answers for
 * the evaluation fields it can find (year founded, location, team size, round, revenue, burn…)
 * and the slide text for narrative fields (problem, solution, market, competition…).
 * Pure heuristics, runs in the browser; nothing is sent anywhere. Every suggestion is shown
 * for confirmation before it is written.
 */
import type { StoredFile } from "../domain/types";

export interface DeckPage { n: number; title: string; text: string }
export interface DeckSuggestion { k: string; value: string; from: string }

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const UNIT = "(?:\\s?(?:cr(?:ores?)?|crs?|l(?:akhs?|acs?)?|lakh|k|mn|m(?:illion)?|bn|b(?:illion)?)\\b)";
/** ₹4.2 Cr · INR 50L · $1.5M · USD 2 million · 3.2 Cr */
const MONEY = `(?:(?:₹|rs\\.?|inr|\\$|usd|us\\$)\\s?\\d[\\d,]*(?:\\.\\d+)?${UNIT}?|\\d[\\d,]*(?:\\.\\d+)?${UNIT})`;
const CITIES = ["Bengaluru", "Bangalore", "Mumbai", "Navi Mumbai", "New Delhi", "Delhi", "Gurugram", "Gurgaon", "Noida", "Pune", "Hyderabad", "Chennai", "Kolkata", "Ahmedabad", "Jaipur", "Kochi", "Chandigarh", "Indore", "Coimbatore", "Surat", "Lucknow", "Bhubaneswar", "Thiruvananthapuram", "Goa", "Nagpur", "Vadodara", "Mysuru", "Bhopal", "Singapore", "Dubai", "San Francisco", "London", "New York", "Delaware"];

const clean = (s: string) => s.replace(/[•●▪‣⁃●▪■◆►]/g, "•").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " · ").replace(/(\s*·\s*)+/g, " · ").replace(/^·\s*|\s*·$/g, "").trim();
function clip(s: string, n = 420): string {
  const t = oneLine(s);
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(" · "));
  return (stop > n * 0.5 ? cut.slice(0, stop + 1) : cut).trim() + "…";
}
const tidyMoney = (m: string) => m.replace(/\s+/g, " ").replace(/^rs\.?\s?/i, "₹").replace(/^inr\s?/i, "₹").replace(/^usd\s?/i, "$").replace(/^us\$\s?/i, "$").trim();

/** Slide topics → evaluation field, matched on the slide title (or first line). */
const TOPICS: { k: string; re: RegExp }[] = [
  { k: "problem", re: /\b(problem|pain ?points?|challenges?|the gap)\b/i },
  { k: "solution", re: /\b(solution|our product|the product|how it works|what we do|platform)\b/i },
  { k: "market", re: /\b(market|tam\b|opportunity|industry)\b/i },
  { k: "competition", re: /\b(competit\w*|landscape|alternatives|vs\.?|comparison)\b/i },
  { k: "gtm", re: /\b(go[- ]to[- ]market|gtm|distribution|sales strategy|channels?|growth strategy)\b/i },
  { k: "usp", re: /\b(moat|why us|why now|differentiat\w*|usp|unique|advantage|defensib\w*)\b/i },
  { k: "pedigree", re: /\b(team|founders?|leadership|founding team)\b/i },
  { k: "revenueModel", re: /\b(business model|revenue model|pricing|monetis\w*|monetiz\w*)\b/i },
  { k: "clients", re: /\b(customers?|clients?|traction|pilots?|trusted by|partners?|case stud\w*)\b/i },
  { k: "fundUse", re: /\b(use of funds?|fund utili[sz]ation|allocation of funds|deployment of funds)\b/i },
  { k: "investors", re: /\b(investors|backed by|previous funding|funding history|cap ?table)\b/i },
  { k: "unitEconomics", re: /\b(unit economics|cac|ltv)\b/i },
  { k: "valueProp", re: /\b(value proposition|benefits|why customers)\b/i },
  { k: "audience", re: /\b(target (?:audience|customers?|segment|market)|icp|customer segments?|who we serve)\b/i },
];

export async function readDeckPages(f: StoredFile, bytes: Uint8Array): Promise<DeckPage[]> {
  const name = f.name.toLowerCase();
  if (f.mime === "application/pdf" || name.endsWith(".pdf")) {
    const { pdfPages } = await import("../ui/preview/pdf");
    return (await pdfPages(bytes)).map((t, i) => { const c = clean(t); const [first = ""] = c.split("\n"); return { n: i + 1, title: first.slice(0, 90), text: c }; });
  }
  if (name.endsWith(".pptx")) {
    const { readPptx } = await import("../ui/preview/pptx");
    const { slides, urls } = await readPptx(bytes);
    urls.forEach((u) => URL.revokeObjectURL(u));
    return slides.map((s) => ({ n: s.n, title: (s.title ?? s.paragraphs[0] ?? "").slice(0, 90), text: clean([s.title, ...s.paragraphs].filter(Boolean).join("\n")) }));
  }
  throw new Error("Only PDF and PowerPoint (.pptx) decks can be read");
}

export function suggestFromDeck(pages: DeckPage[]): DeckSuggestion[] {
  const out = new Map<string, DeckSuggestion>();
  const put = (k: string, value: string | undefined, n: number) => {
    const v = value?.replace(/\s+/g, " ").replace(/^[\s:–—-]+|[\s,;:–—-]+$/g, "").trim();
    if (v && !out.has(k)) out.set(k, { k, value: v, from: `slide ${n}` });
  };
  // 1. Facts anywhere in the deck (first match wins, slide order).
  for (const p of pages) {
    const t = p.text, flat = oneLine(t);
    const m = (re: RegExp) => flat.match(re);
    let x: RegExpMatchArray | null;
    if ((x = m(/\b(?:founded|incorporated|established|est\.?|started|since)\s*(?:in|:)?\s*((?:19|20)\d{2})\b/i))) put("incorporated", x[1], p.n);
    if ((x = m(new RegExp(`\\b(?:launched|commercial launch|went live|live since|launch(?:ed)? in)\\s*(?:in|on|:)?\\s*((?:(?:${MONTHS})\\.?,?\\s*)?(?:19|20)\\d{2})`, "i")))) put("launch", x[1], p.n);
    if ((x = flat.match(/\b(?:headquartered|based|hq|head office|registered office)\s*(?:in|at|:|-|out of)\s*([A-Za-z]+(?:,? [A-Za-z]+){0,2})/i)) && /^[A-Z]/.test(x[1])) put("location", x[1].split(/\s+(?=[a-z])/)[0], p.n);
    if ((x = m(/\b(?:team of|team size[:\s]*|we are)\s*(\d{1,4}\+?)(?:\s*(?:people|members|employees|engineers|strong))?/i)) || (x = m(/\b(\d{1,4}\+?)\s*(?:member team|people team|employees|team members|fte'?s?|full[- ]time)\b/i))) put("teamSize", x[1], p.n);
    if ((x = m(/([^.·]{0,40}\b(?:incubated|accelerated|incubation|accelerator|incubator)\b[^.·]{0,70})/i))) put("incubated", x[1], p.n);
    if ((x = m(/([^.·]{0,30}\b\d*\s*patents?\b[^.·]{0,50})/i))) put("ip", x[1], p.n);
    if ((x = m(new RegExp(`\\b(?:raising|the ask|ask|fund ?raise|seeking|round size|current round|we are raising)\\b[^.·\\n]{0,30}?(${MONEY})`, "i")))) put("roundSize", tidyMoney(x[1]), p.n);
    if ((x = m(new RegExp(`(${MONEY})\\s*((?:pre|post)[- ]money)`, "i")))) put("roundValuation", `${tidyMoney(x[1])} ${x[2].toLowerCase()}`, p.n);
    else if ((x = m(new RegExp(`\\b((?:pre|post)[- ]money)\\b[^.·\\n]{0,25}?(${MONEY})`, "i")))) put("roundValuation", `${tidyMoney(x[2])} ${x[1].toLowerCase()}`, p.n);
    else if ((x = m(new RegExp(`\\bvaluation\\b[^.·\\n]{0,20}?(${MONEY})`, "i")))) put("roundValuation", tidyMoney(x[1]), p.n);
    if ((x = m(new RegExp(`\\bmrr\\b[^.·\\n]{0,20}?(${MONEY})|(${MONEY})\\s*mrr\\b`, "i")))) put("mrr", tidyMoney(x[1] ?? x[2]), p.n);
    else if ((x = m(new RegExp(`\\barr\\b[^.·\\n]{0,20}?(${MONEY})|(${MONEY})\\s*arr\\b`, "i")))) put("mrr", `ARR ${tidyMoney(x[1] ?? x[2])}`, p.n);
    if ((x = m(new RegExp(`\\b(fy\\s?'?\\d{2}(?:-\\d{2})?)\\b[^.·\\n]{0,25}?(?:revenue|rev|topline|sales)?[^.·\\n]{0,10}?(${MONEY})`, "i")))) put("lastFyRevenue", `${tidyMoney(x[2])} (${x[1].toUpperCase().replace(/\s/g, "")})`, p.n);
    else if ((x = m(new RegExp(`\\b(?:revenue|topline|sales)\\b[^.·\\n]{0,25}?(${MONEY})`, "i")))) put("lastFyRevenue", tidyMoney(x[1]), p.n);
    if ((x = m(/\bgross margins?\b[^.·\n]{0,15}?(\d{1,3}(?:\.\d+)?\s?%)|(\d{1,3}(?:\.\d+)?\s?%)\s*gross margins?/i))) put("grossMargin", (x[1] ?? x[2]).replace(/\s/g, ""), p.n);
    if ((x = m(new RegExp(`\\b(?:monthly )?burn(?: rate)?\\b[^.·\\n]{0,20}?(${MONEY}(?:\\s?(?:/|per)\\s?(?:month|mo))?)`, "i")))) put("burn", tidyMoney(x[1]), p.n);
    if ((x = m(/\brunway\b[^.·\n]{0,20}?(\d{1,2}\+?\s*(?:months?|mos?|years?))/i))) put("runway", x[1], p.n);
    if ((x = m(new RegExp(`\\b(?:acv|aov|average (?:order|contract|deal|ticket) (?:value|size)|ticket size)\\b[^.·\\n]{0,15}?(${MONEY})`, "i")))) put("acv", tidyMoney(x[1]), p.n);
    if ((x = m(/\b(?:repeat (?:rate|purchase|customers?)|retention)\b[^.·\n]{0,20}?(\d{1,3}(?:\.\d+)?\s?%)/i))) put("repeatRate", x[1].replace(/\s/g, ""), p.n);
    if ((x = m(/(\d{1,4}(?:\.\d+)?\s?%|\d+(?:\.\d+)?x)\s*(MoM|QoQ|YoY|month[- ]on[- ]month|year[- ]on[- ]year)/i))) put("customerGrowth", `${x[1].replace(/\s/g, "")} ${x[2]}`, p.n);
    if ((x = m(new RegExp(`\\b(?:previously raised|raised|seed round of|pre-seed of|angel round of)\\b[^.·\\n]{0,25}?(${MONEY})`, "i")))) put("prevRound", tidyMoney(x[1]), p.n);
    if ((x = m(/\b(?:backed by|investors include|supported by)\s*:?\s*([^.·\n]{4,140})/i))) put("investors", x[1], p.n);
    if ((x = m(/\b(?:present in|operations? in|operating in|live in|across)\s+(\d+\+?\s+(?:cities|states|countries|districts|markets))/i))) put("geo", x[1], p.n);
    if ((x = m(new RegExp(`\\btam\\b[^.·\\n]{0,15}?(${MONEY})`, "i")))) put("_tam", tidyMoney(x[1]), p.n);
    if ((x = m(/\b(?:target (?:audience|customers?|segment)|icp)\s*[:–—-]\s*([^.·\n]{5,100})/i))) put("audience", x[1], p.n);
  }
  if (!out.has("location")) {
    for (const p of pages) {
      const hit = CITIES.find((c) => new RegExp(`\\b${c}\\b`).test(p.text));
      if (hit) { put("location", hit === "Bangalore" ? "Bengaluru" : hit === "Gurgaon" ? "Gurugram" : hit, p.n); break; }
    }
  }
  // 2. Narrative fields from the slide whose title names the topic.
  for (const p of pages) {
    const head = p.title || p.text.split("\n")[0] || "";
    for (const { k, re } of TOPICS) {
      if (out.has(k) || !re.test(head)) continue;
      const body = p.text.split("\n").slice(p.title ? 1 : 1).join("\n").trim();
      if (body.length >= 12) put(k, clip(body, k === "pedigree" ? 520 : 420), p.n);
      break;
    }
  }
  const tam = out.get("_tam"); out.delete("_tam");
  if (tam) {
    const mk = out.get("market");
    if (mk) { if (!/tam/i.test(mk.value)) mk.value = `TAM ${tam.value} · ${mk.value}`; }
    else out.set("market", { k: "market", value: `TAM ${tam.value}`, from: tam.from });
  }
  return [...out.values()];
}
