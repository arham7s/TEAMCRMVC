/**
 * Server-side helpers for the Google Calendar connection (Vercel Functions).
 *
 * The long-lived Google refresh token never reaches the browser's JavaScript:
 * it is encrypted (AES-256-GCM, key derived from SESSION_SECRET) into an
 * HttpOnly, Secure, SameSite=Lax cookie. Each calendar request exchanges it
 * for a short-lived access token and reads events on the server.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const CAL_COOKIE = "__Host-wl_gcal";
export const STATE_COOKIE = "__Host-wl_oauth_state";
export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.readonly"];

export function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new ConfigError(`Missing environment variable ${name}`);
  return v;
}
export class ConfigError extends Error {}

export function appUrl(req: Request): string {
  return (process.env.APP_URL || new URL(req.url).origin).replace(/\/+$/, "");
}
export const redirectUri = (req: Request) => `${appUrl(req)}/api/google/callback`;

export function allowedEmail(email: string | undefined): boolean {
  const list = (process.env.ALLOWED_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return true;
  return !!email && list.includes(email.toLowerCase());
}

/* ------------------------------------------------------------- crypto */
const key = () => createHash("sha256").update(env("SESSION_SECRET")).digest();
const b64u = (b: Buffer) => b.toString("base64url");

export function seal(data: object): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  return [b64u(iv), b64u(c.getAuthTag()), b64u(enc)].join(".");
}
export function unseal<T>(token: string | undefined): T | null {
  if (!token) return null;
  try {
    const [iv, tag, enc] = token.split(".").map((s) => Buffer.from(s, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString("utf8")) as T;
  } catch { return null; }
}
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const randomToken = () => b64u(randomBytes(24));

/* ------------------------------------------------------------- cookies */
export function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return undefined;
}
export function cookie(name: string, value: string, maxAgeSec: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearCookie = (name: string) => `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extraHeaders } });
}
export function redirect(location: string, cookies: string[] = []): Response {
  const h = new Headers({ location, "cache-control": "no-store" });
  cookies.forEach((c) => h.append("set-cookie", c));
  return new Response(null, { status: 302, headers: h });
}

/* ------------------------------------------------------------- Google */
export interface Session { rt: string; email?: string; v: 1 }

export async function exchangeCode(code: string, req: Request) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), redirect_uri: redirectUri(req), grant_type: "authorization_code" }),
  });
  const j = (await r.json()) as { refresh_token?: string; id_token?: string; error?: string; error_description?: string };
  if (!r.ok) throw new Error(j.error_description || j.error || `Token exchange failed (${r.status})`);
  return j;
}

export class ReauthError extends Error {}
export async function accessToken(rt: string): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: rt, client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), grant_type: "refresh_token" }),
  });
  const j = (await r.json()) as { access_token?: string; error?: string };
  if (j.error === "invalid_grant") throw new ReauthError("Google access was revoked or expired");
  if (!r.ok || !j.access_token) throw new Error(`Token refresh failed (${r.status}${j.error ? ": " + j.error : ""})`);
  return j.access_token;
}

/** Email claim from an ID token received directly from Google's token endpoint over TLS. */
export function emailFromIdToken(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  try { return (JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as { email?: string }).email; }
  catch { return undefined; }
}
