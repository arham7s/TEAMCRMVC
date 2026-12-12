/**
 * Web (Vercel) deployment switches. The same codebase builds three ways:
 *  - claude.ai artifact  → Claude `db` + `mcp` capabilities
 *  - Vercel web app      → Firebase (Auth + Firestore) + /api Google Calendar routes
 *  - plain local dev     → localStorage, no calendar
 * `IS_WEB` is a build-time constant so the unused branches are tree-shaken.
 */
export const IS_WEB = !!import.meta.env.VITE_FIREBASE_API_KEY;

export const ALLOWED_EMAILS = (import.meta.env.VITE_ALLOWED_EMAILS ?? "")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export function emailAllowed(email: string | null | undefined): boolean {
  if (!ALLOWED_EMAILS.length) return true;
  return !!email && ALLOWED_EMAILS.includes(email.toLowerCase());
}
