import type { Company, DealStage } from "./types";
import type { CompanyStats } from "../logic/selectors";
import type { Tone } from "./options";

/** The VC stage vocabulary, in board order. `closed` stages sit at the end of the board. */
export const STAGES: { value: DealStage; label: string; tone: Tone; hint: string; closed?: boolean }[] = [
  { value: "sourced", label: "Sourced", tone: "neutral", hint: "On the radar, not contacted" },
  { value: "contacted", label: "Contacted", tone: "info", hint: "Outreach sent" },
  { value: "call", label: "Intro call", tone: "info", hint: "Had a call with founders" },
  { value: "evaluation", label: "Evaluation", tone: "warn", hint: "Pre-IC note / diligence" },
  { value: "ic", label: "IC", tone: "brand", hint: "Presented at IC" },
  { value: "termsheet", label: "Term sheet", tone: "good", hint: "Terms being negotiated" },
  { value: "invested", label: "Invested", tone: "good", hint: "Closed", closed: true },
  { value: "passed", label: "Passed", tone: "neutral", hint: "Not proceeding", closed: true },
];

export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.value, s.label])) as Record<DealStage, string>;
export const STAGE_TONE = Object.fromEntries(STAGES.map((s) => [s.value, s.tone])) as Record<DealStage, Tone>;

/** Best guess of a company's stage from what has been logged against it. */
export function derivedStage(stats?: CompanyStats): DealStage {
  const k = stats?.kinds ?? {};
  const latest = stats?.latest;
  if (latest?.kind === "calls" && /pass/i.test(latest.status ?? "")) return "passed";
  if (latest?.kind === "ics" && /pass/i.test(latest.status ?? "")) return "passed";
  if (k.ics || k.postIc) return "ic";
  if (k.preIc) return "evaluation";
  if (k.calls) return "call";
  if (k.outreach) return "contacted";
  return "sourced";
}

/** The stage shown on the board: the manual stage wins, otherwise the derived one. */
export function stageOf(c: Company, stats?: CompanyStats): { stage: DealStage; manual: boolean } {
  return c.stage ? { stage: c.stage, manual: true } : { stage: derivedStage(stats), manual: false };
}

export const ROUNDS = ["Pre-seed", "Seed", "Pre-Series A", "Series A", "Series B+", "Bridge"];
export const SOURCES = ["Inbound", "Outbound", "Referral", "Tracxn", "LinkedIn", "Event", "Portfolio founder"];
