import type { Member } from "./types";

/**
 * Who is signed in on this device. Kept at module level so the data layer can stamp
 * every write with the member's id without threading it through each call.
 */
const KEY = "dealdesk.session";
const DAYS = 14;

let meId: string | null = null;
let meRole: Member["role"] | null = null;
let meName = "";

export const currentMemberId = () => meId;
export const currentRole = () => meRole;
const listeners = new Set<() => void>();
/** For useSyncExternalStore: the data view re-filters when someone signs in or out. */
export function onMemberChange(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
export function setCurrent(m: Member | null) {
  const changed = meId !== (m?.id ?? null) || meRole !== (m?.role ?? null);
  meId = m?.id ?? null; meRole = m?.role ?? null; meName = m?.name ?? "";
  if (changed) queueMicrotask(() => listeners.forEach((f) => f()));
}
/** Signed-in member's name (used in greetings, drafts and report footers). */
export const currentMemberName = () => meName;

export function readSession(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as { id: string; at: number };
    if (Date.now() - s.at > DAYS * 864e5) { localStorage.removeItem(KEY); return null; }
    return s.id;
  } catch { return null; }
}
export function writeSession(id: string | null) {
  try { if (id) localStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() })); else localStorage.removeItem(KEY); } catch { /* ignore */ }
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export function newSalt(): string { const a = new Uint8Array(16); crypto.getRandomValues(a); return hex(a.buffer); }
export async function hashPassword(pw: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pw}`);
  return hex(await crypto.subtle.digest("SHA-256", data));
}

/** Adds createdBy (first save only) and updatedBy to a record before it is written. */
export function stamp<T extends object>(x: T): T {
  if (!meId) return x;
  const r = x as T & { createdBy?: string; updatedBy?: string };
  return { ...r, createdBy: r.createdBy ?? meId, updatedBy: meId };
}
