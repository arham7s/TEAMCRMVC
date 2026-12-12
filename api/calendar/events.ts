import { CAL_COOKIE, ConfigError, ReauthError, accessToken, clearCookie, json, readCookie, unseal, type Session } from "../_lib/google.js";

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * GET /api/calendar/events?start=<ISO>&end=<ISO>&tz=<IANA>
 * Returns { summary: <google account>, events: [...] } in Google Calendar's
 * event shape (primary calendar, recurring events expanded).
 */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const start = url.searchParams.get("start") ?? "", end = url.searchParams.get("end") ?? "";
  const tz = url.searchParams.get("tz") ?? "";
  if (!ISO.test(start) || !ISO.test(end) || start >= end) return json({ code: "bad_request", message: "start and end must be ISO timestamps" }, 400);

  let session: Session | null;
  try { session = unseal<Session>(readCookie(req, CAL_COOKIE)); }
  catch (e) { return json({ code: e instanceof ConfigError ? "not_configured" : "error", message: (e as Error).message }, 500); }
  if (!session?.rt) return json({ code: "not_connected" }, 401);

  try {
    const at = await accessToken(session.rt);
    const q = new URLSearchParams({ timeMin: start, timeMax: end, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
    if (/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz)) q.set("timeZone", tz);
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, { headers: { authorization: `Bearer ${at}` } });
    if (r.status === 401 || r.status === 403) return json({ code: "needs_reauth" }, 401, { "set-cookie": clearCookie(CAL_COOKIE) });
    if (!r.ok) return json({ code: "upstream_error", message: `Google Calendar responded ${r.status}` }, 502);
    const data = (await r.json()) as { items?: unknown[]; summary?: string };
    return json({ summary: session.email ?? data.summary, events: data.items ?? [] });
  } catch (e) {
    if (e instanceof ReauthError) return json({ code: "needs_reauth" }, 401, { "set-cookie": clearCookie(CAL_COOKIE) });
    if (e instanceof ConfigError) return json({ code: "not_configured", message: e.message }, 500);
    return json({ code: "upstream_error", message: (e as Error).message }, 502);
  }
}
