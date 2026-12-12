/**
 * DocStore — the storage port. The rest of the app never touches a concrete
 * backend; it talks to this interface. Two adapters ship today:
 *
 *  - CloudDocStore: the claude.ai Artifact `db` capability (synced across
 *    devices, owner-only access rules).
 *  - LocalDocStore: browser localStorage (fallback when the page runs
 *    outside the claude.ai viewer, e.g. `npm run dev`).
 *
 * Migrating to Firebase / Supabase / a REST API later means writing one more
 * adapter with these four methods.
 */
export type DocBody = Record<string, unknown>;
export type CollectionSnapshot = Record<string, DocBody>; // docId -> body
export type Unsubscribe = () => void;

export interface DocStore {
  readonly mode: "cloud" | "local" | "firebase";
  /** Live view of a whole collection. Fires once with current contents, then on every change. */
  subscribe(collection: string, next: (docs: CollectionSnapshot) => void, onError?: (e: unknown) => void): Unsubscribe;
  /** Replace a document. */
  set(path: string, body: DocBody): Promise<void>;
  /** Deep-merge into a document (creating it when missing). */
  merge(path: string, patch: DocBody): Promise<void>;
  delete(path: string): Promise<void>;
  /** One-off read of a whole collection (used for file chunks, which are never live-subscribed). */
  readCollection(collection: string): Promise<CollectionSnapshot>;
}

export function deepMerge(target: DocBody, patch: DocBody): DocBody {
  const out: DocBody = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k];
    if (v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur)) {
      out[k] = deepMerge(cur as DocBody, v as DocBody);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Serialises writes per document path (the db capability asks for one write
 * at a time per document) and coalesces a queued `set` so only the latest
 * body is sent.
 */
export class WriteQueue {
  private chains = new Map<string, Promise<void>>();
  run(path: string, op: () => Promise<void>): Promise<void> {
    const prev = this.chains.get(path) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(op);
    this.chains.set(path, next);
    next.finally(() => { if (this.chains.get(path) === next) this.chains.delete(path); }).catch(() => undefined);
    return next;
  }
  get pending(): number { return this.chains.size; }
}
