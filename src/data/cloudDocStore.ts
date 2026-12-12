import { WriteQueue, type CollectionSnapshot, type DocBody, type DocStore, type Unsubscribe } from "./docStore";

/* Minimal typing of the claude.ai `db` capability surface we use. */
interface DbSnap { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
interface DbQuerySnap { docs: DbSnap[] }
interface DbDocRef {
  set(d: DocBody): Promise<void>;
  update(d: DocBody): Promise<void>;
  delete(): Promise<void>;
}
interface DbCollectionRef {
  onSnapshot(next: (s: DbQuerySnap) => void, err?: (e: { code: string; message: string }) => void): Unsubscribe;
}
export interface ClaudeDb {
  doc(path: string): DbDocRef;
  collection(path: string): DbCollectionRef;
}

const clean = (b: DocBody): DocBody => JSON.parse(JSON.stringify(b));

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (e) {
    if ((e as { code?: string })?.code === "unavailable") {
      await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
      return fn();
    }
    throw e;
  }
}

/** DocStore backed by the claude.ai Artifact `db` capability. */
export class CloudDocStore implements DocStore {
  readonly mode = "cloud" as const;
  private queue = new WriteQueue();
  constructor(private db: ClaudeDb) {}

  subscribe(collection: string, next: (d: CollectionSnapshot) => void, onError?: (e: unknown) => void): Unsubscribe {
    return this.db.collection(collection).onSnapshot((snap) => {
      const out: CollectionSnapshot = {};
      for (const d of snap.docs) if (d.exists) out[d.id] = d.data() ?? {};
      next(out);
    }, (e) => onError?.(e));
  }
  set(path: string, body: DocBody) {
    return this.queue.run(path, () => withRetry(() => this.db.doc(path).set(clean(body))));
  }
  merge(path: string, patch: DocBody) {
    return this.queue.run(path, () => withRetry(async () => {
      try { await this.db.doc(path).update(clean(patch)); }
      catch (e) {
        // update() requires the document to exist; create it on first write.
        if ((e as { code?: string })?.code === "invalid_argument") await this.db.doc(path).set(clean(patch));
        else throw e;
      }
    }));
  }
  readCollection(collection: string): Promise<CollectionSnapshot> {
    return new Promise((resolve, reject) => {
      let unsub: Unsubscribe | undefined;
      unsub = this.subscribe(collection, (d) => { resolve(d); setTimeout(() => unsub?.(), 0); }, reject);
    });
  }
  delete(path: string) {
    return this.queue.run(path, () => withRetry(() => this.db.doc(path).delete()));
  }
}
