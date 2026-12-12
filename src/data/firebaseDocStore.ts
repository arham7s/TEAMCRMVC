import { collection, deleteDoc, doc, getDocs, onSnapshot, setDoc, type Firestore, type QuerySnapshot } from "firebase/firestore";
import { WriteQueue, type CollectionSnapshot, type DocBody, type DocStore, type Unsubscribe } from "./docStore";
import { setShowingCachedCopy, trackWrite } from "./syncStatus";

/** How long to wait for the server on first load before showing this device's saved copy (offline). */
const FIRST_LOAD_WAIT_MS = 8000;

const clean = (b: DocBody): DocBody => JSON.parse(JSON.stringify(b));
/**
 * Firestore applies a write to its local cache immediately but only resolves
 * once the server confirms. Offline that never happens, so stop waiting after
 * a moment: the write is safely queued and syncs when the connection returns.
 */
// CHANGED: the real server confirmation is tracked (trackWrite) so the sidebar shows
// "Saving…" until Firestore has it, and a rejected write (e.g. permission denied) is
// surfaced instead of silently swallowed after the timeout.
const settle = (p: Promise<void>) => { trackWrite(p).catch(() => undefined); return Promise.race([p, new Promise<void>((r) => setTimeout(r, 2500))]); };

/**
 * DocStore on Cloud Firestore. Everything lives under workspaces/vcats/…, shared by the
 * team; the security rules (firestore.rules) only let team emails read or write it.
 */
export class FirebaseDocStore implements DocStore {
  readonly mode = "firebase" as const;
  private queue = new WriteQueue();
  constructor(private db: Firestore, private uid: string) {}
  // CHANGED (Deal Desk): one shared team workspace instead of a folder per user.
  private p(path: string) { void this.uid; return `workspaces/${import.meta.env.VITE_WORKSPACE_ID || "vcats"}/${path}`; }

  subscribe(col: string, next: (d: CollectionSnapshot) => void, onError?: (e: unknown) => void): Unsubscribe {
    // CHANGED: the first snapshot is taken from the server, not the device cache. A fresh
    // device has an empty cache; showing that as "your data" and letting you save on top of
    // it is how data gets overwritten. Offline, the cached copy is shown after a short wait.
    let first = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cached: QuerySnapshot | null = null;
    const deliver = (snap: QuerySnapshot) => {
      const out: CollectionSnapshot = {};
      snap.forEach((d) => { out[d.id] = d.data() as DocBody; });
      next(out);
    };
    const unsub = onSnapshot(collection(this.db, this.p(col)), { includeMetadataChanges: true }, (snap) => {
      if (first && snap.metadata.fromCache) {
        cached = snap;
        timer ??= setTimeout(() => { if (first && cached) { first = false; setShowingCachedCopy(true); deliver(cached); } }, FIRST_LOAD_WAIT_MS);
        return;
      }
      if (!snap.metadata.fromCache) setShowingCachedCopy(false);
      if (!first && snap.docChanges().length === 0) return; // metadata-only change
      first = false;
      if (timer) clearTimeout(timer);
      deliver(snap);
    }, (e) => onError?.(e));
    return () => { if (timer) clearTimeout(timer); unsub(); };
  }
  set(path: string, body: DocBody) {
    return this.queue.run(path, () => settle(setDoc(doc(this.db, this.p(path)), clean(body))));
  }
  merge(path: string, patch: DocBody) {
    // merge:true deep-merges nested maps, matching the other adapters.
    return this.queue.run(path, () => settle(setDoc(doc(this.db, this.p(path)), clean(patch), { merge: true })));
  }
  async readCollection(col: string): Promise<CollectionSnapshot> {
    // Server first; falls back to this device's cache when offline.
    const snap = await getDocs(collection(this.db, this.p(col)));
    const out: CollectionSnapshot = {};
    snap.forEach((d) => { out[d.id] = d.data() as DocBody; });
    return out;
  }
  delete(path: string) {
    return this.queue.run(path, () => settle(deleteDoc(doc(this.db, this.p(path)))));
  }
}
