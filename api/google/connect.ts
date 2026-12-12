import { ConfigError, SCOPES, STATE_COOKIE, cookie, env, json, randomToken, redirect, redirectUri } from "../_lib/google.js";

/** GET /api/google/connect — starts Google consent for read-only calendar access. */
export async function GET(req: Request): Promise<Response> {
  try {
    const state = randomToken();
    const hint = new URL(req.url).searchParams.get("hint") ?? undefined;
    const q = new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: redirectUri(req), response_type: "code",
      scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
      ...(hint ? { login_hint: hint } : {}),
    });
    return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, [cookie(STATE_COOKIE, state, 600)]);
  } catch (e) {
    return json({ code: e instanceof ConfigError ? "not_configured" : "error", message: (e as Error).message }, 500);
  }
}
