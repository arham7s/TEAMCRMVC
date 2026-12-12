/**
 * Honest save status for the web (Firestore) build.
 * A write counts as saved only when the server has confirmed it, not when the
 * UI moved on. Pages read this through useSyncStatus().
 */
import { useEffect, useState } from "react";

export type SyncState = "saved" | "saving" | "offline" | "error";
export interface SyncSnapshot { state: SyncState; pending: number; error?: string; lastSavedAt?: number; cachedCopy?: boolean }

let pending = 0;
let error: string | undefined;
let lastSavedAt: number | undefined;
/** True while the screen shows this device's saved copy because the server couldn't be reached at load. */
let cachedCopy = false;
export function setShowingCachedCopy(v: boolean) { if (cachedCopy !== v) { cachedCopy = v; emit(); } }
const subs = new Set<() => void>();
const online = () => (typeof navigator === "undefined" ? true : navigator.onLine);

export function syncSnapshot(): SyncSnapshot {
  const state: SyncState = error ? "error" : pending > 0 ? (online() ? "saving" : "offline") : cachedCopy ? "offline" : "saved";
  return { state, pending, error, lastSavedAt, cachedCopy };
}
const emit = () => subs.forEach((f) => f());
if (typeof window !== "undefined") { window.addEventListener("online", emit); window.addEventListener("offline", emit); }

/** Track a write until the server confirms it (or rejects it). */
export function trackWrite(p: Promise<void>): Promise<void> {
  pending++; emit();
  p.then(() => { lastSavedAt = Date.now(); error = undefined; }, (e: unknown) => {
    const code = (e as { code?: string })?.code ?? "";
    error = code === "permission-denied"
      ? "The database refused this save (permission denied). Check that you're signed in with the allowed account."
      : `A save failed: ${(e as { message?: string })?.message ?? String(e)}`;
    console.error("Firestore write failed", e);
  }).finally(() => { pending--; emit(); });
  return p;
}

export function clearSyncError() { error = undefined; emit(); }
export const hasUnsavedWrites = () => pending > 0;

export function useSyncStatus(): SyncSnapshot {
  const [s, setS] = useState(syncSnapshot);
  useEffect(() => { const f = () => setS(syncSnapshot()); subs.add(f); return () => { subs.delete(f); }; }, []);
  return s;
}
