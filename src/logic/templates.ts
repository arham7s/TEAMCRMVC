import type { MessageTemplate, Settings } from "../domain/types";

export const DEFAULT_TEMPLATES: MessageTemplate[] = [
  {
    id: "t-email", name: "Cold email", channel: "email",
    subject: "{company} × Venture Catalysts",
    body: "Hi {first},\n\nI'm {me} from the investments team at Venture Catalysts. We've been following {company} — {why}.\n\nWe back early-stage {sector} founders and would love to learn more about what you're building. Would you be open to a 20-minute call this week or next?\n\nBest,\n{me}",
  },
  {
    id: "t-li", name: "LinkedIn note", channel: "linkedin",
    body: "Hi {first}, I'm {me} from Venture Catalysts. {company} caught our eye ({why}). Would love to connect and hear more about your plans.",
  },
  {
    id: "t-wa", name: "WhatsApp", channel: "whatsapp",
    body: "Hi {first}, this is {me} from Venture Catalysts. Came across {company} and would love a quick chat about what you're building. Is there a good time this week?",
  },
  {
    id: "t-nudge", name: "Gentle follow-up", channel: "email",
    subject: "Re: {company} × Venture Catalysts",
    body: "Hi {first},\n\nJust bumping this up in case it got buried. Would still love to learn more about {company} — happy to work around your schedule.\n\nBest,\n{me}",
  },
];

export function templatesOf(s: Settings): MessageTemplate[] {
  return s.templates?.length ? s.templates : DEFAULT_TEMPLATES;
}

export interface FillVars { founder?: string; company: string; sector?: string; why?: string; me: string }

/** Fill placeholders; a missing value removes its whole "(…)" or " — …" fragment rather than leaving a blank. */
export function fillTemplate(text: string, v: FillVars): string {
  const first = v.founder?.trim().split(/\s+/)[0];
  const map: Record<string, string | undefined> = {
    founder: v.founder, first: first ?? "there", company: v.company, sector: v.sector?.toLowerCase(),
    why: v.why ? lowerFirst(v.why.replace(/[.\s]+$/, "")) : undefined, me: v.me,
  };
  return text
    .replace(/\s*\(\{why\}\)/g, map.why ? ` (${map.why})` : "")
    .replace(/\s*—\s*\{why\}\./g, map.why ? ` — ${map.why}.` : ".")
    .replace(/\{(\w+)\}\s?/g, (m, k: string) => (map[k] !== undefined ? map[k] + (m.endsWith(" ") ? " " : "") : k === "sector" ? "" : m))
    .replace(/ {2,}/g, " ");
}
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
