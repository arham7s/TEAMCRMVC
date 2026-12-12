import type { AppData, Company, TeamNote } from "../domain/types";

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Short headline for a collapsed note: first line that isn't just a link. */
export function noteTitle(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const plain = lines.find((l) => l.replace(URL_RE, "").trim().length > 2);
  return plain ? plain.replace(URL_RE, "").replace(/\s{2,}/g, " ").trim() : (lines[0] ?? "");
}
/** CHANGED: the note's card title — its own title, else the first line. */
export const noteTitleOf = (n: { title?: string; text: string }) => n.title?.trim() || noteTitle(n.text);
export const noteLinks = (text: string): string[] => [...new Set(text.match(URL_RE) ?? [])];
export const hasMore = (text: string) => text.trim().split("\n").filter((l) => l.trim()).length > 1 || noteLinks(text).length > 0;

/** Notes tagged to a company, open first, newest first. */
export function notesForCompany(d: AppData, companyId: string): TeamNote[] {
  return Object.values(d.notes ?? {}).filter((n) => n.companyIds?.includes(companyId))
    .sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.createdAt.localeCompare(a.createdAt));
}

/** Count of notes per company id. */
export function noteCounts(d: AppData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const n of Object.values(d.notes ?? {})) for (const id of n.companyIds ?? []) out[id] = (out[id] ?? 0) + 1;
  return out;
}

/** Companies whose name appears in the text (incl. inside links, e.g. ".../guardex/"), not yet tagged. */
export function mentionedCompanies(text: string, companies: Company[], tagged: string[] = []): Company[] {
  if (!text.trim()) return [];
  const low = text.toLowerCase();
  const flat = norm(text);
  return companies.filter((c) => {
    if (tagged.includes(c.id)) return false;
    const n = norm(c.name);
    if (n.length < 3) return false;
    if (n.length >= 5 && flat.includes(n)) return true;
    const esc = c.name.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*");
    return new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`).test(low);
  }).slice(0, 4);
}

/** CHANGED: one-line preview of the rest of a note (links shown as their site name). */
export function noteSnippet(text: string): string {
  const title = noteTitle(text);
  const rest = text.split("\n").map((l) => l.trim()).filter(Boolean).filter((l) => l.replace(URL_RE, "").replace(/\s{2,}/g, " ").trim() !== title && l !== title);
  return rest.map((l) => l.replace(URL_RE, (u) => { try { return new URL(u).hostname.replace(/^www\./, "") + new URL(u).pathname.replace(/\/$/, ""); } catch { return u; } })).join(" · ").slice(0, 280);
}
