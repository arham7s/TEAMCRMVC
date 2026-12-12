import { CloudDocStore, type ClaudeDb } from "./cloudDocStore";
import type { DocStore } from "./docStore";
import { LocalDocStore } from "./localDocStore";
import { IS_WEB } from "./web";

interface ClaudeHost { use(name: string): Promise<unknown> }

/**
 * Picks the storage backend: Firestore on the Vercel deployment (signed in),
 * the claude.ai `db` capability inside the Claude viewer, and this browser's
 * localStorage anywhere else (local dev, a saved copy).
 */
export async function connectStore(uid?: string): Promise<DocStore> {
  if (IS_WEB && uid) {
    const [{ FirebaseDocStore }, { firebaseDb }] = await Promise.all([import("./firebaseDocStore"), import("./firebase")]);
    return new FirebaseDocStore(firebaseDb(), uid);
  }
  const host = (window as unknown as { claude?: ClaudeHost }).claude;
  if (host && typeof host.use === "function") {
    try {
      const db = (await host.use("db")) as ClaudeDb | null;
      if (db) return new CloudDocStore(db);
    } catch { /* fall through */ }
  }
  return new LocalDocStore();
}

export async function getDownloads(): Promise<{ save(r: { filename: string; data: string | Blob | ArrayBuffer }): Promise<unknown> } | null> {
  const host = (window as unknown as { claude?: ClaudeHost }).claude;
  if (!host || typeof host.use !== "function") return null;
  try { return (await host.use("downloads")) as never; } catch { return null; }
}
