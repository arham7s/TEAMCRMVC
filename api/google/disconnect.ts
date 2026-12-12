import { CAL_COOKIE, clearCookie, json, readCookie, unseal, type Session } from "../_lib/google.js";

/** POST /api/google/disconnect — revokes Google access and forgets it on this device. */
export async function POST(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return json({ code: "forbidden" }, 403);
  const s = unseal<Session>(readCookie(req, CAL_COOKIE));
  if (s?.rt) {
    try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(s.rt)}`, { method: "POST" }); } catch { /* best effort */ }
  }
  return json({ ok: true }, 200, { "set-cookie": clearCookie(CAL_COOKIE) });
}
