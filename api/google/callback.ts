import { CAL_COOKIE, STATE_COOKIE, allowedEmail, appUrl, clearCookie, cookie, emailFromIdToken, exchangeCode, readCookie, redirect, safeEqual, seal } from "../_lib/google.js";

const back = (req: Request, result: string, cookies: string[]) => redirect(`${appUrl(req)}/?calendar=${result}#settings`, cookies);

/** GET /api/google/callback — Google redirects here after consent. */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const clearState = clearCookie(STATE_COOKIE);
  if (url.searchParams.get("error")) return back(req, "cancelled", [clearState]);
  const state = url.searchParams.get("state") ?? "";
  const expected = readCookie(req, STATE_COOKIE) ?? "";
  if (!state || !expected || !safeEqual(state, expected)) return back(req, "error", [clearState]);
  try {
    const tok = await exchangeCode(url.searchParams.get("code") ?? "", req);
    const email = emailFromIdToken(tok.id_token);
    if (!allowedEmail(email)) return back(req, "not_allowed", [clearState]);
    if (!tok.refresh_token) return back(req, "error", [clearState]);
    // ~400 days, the maximum browsers keep a cookie.
    return back(req, "connected", [clearState, cookie(CAL_COOKIE, seal({ rt: tok.refresh_token, email, v: 1 }), 400 * 24 * 3600)]);
  } catch {
    return back(req, "error", [clearState]);
  }
}
