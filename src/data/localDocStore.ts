import { deepMerge, type CollectionSnapshot, type DocBody, type DocStore, type Unsubscribe } from "./docStore";

const KEY = "vcworklog.db.v1";

/** localStorage-backed DocStore. Whole database kept as one JSON map path -> body. */
export class LocalDocStore implements DocStore {
  readonly mode = "local" as const;
  private data: Record<string, DocBody> = {};
  private listeners = new Map<string, Set<(d: CollectionSnapshot) => void>>();

  constructor() {
    this.data = this.read();
    try {
      window.addEventListener("storage", (e) => {
        if (e.key === KEY) { this.data = this.read(); this.emitAll(); }
      });
    } catch { /* ignore */ }
  }

  private read(): Record<string, DocBody> {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
  }
  private write() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); }
    catch (e) { throw new Error("Could not save to this browser's storage (it may be full or blocked)."); }
  }
  private collectionOf(path: string) { return path.split("/").slice(0, -1).join("/"); }
  private snapshot(collection: string): CollectionSnapshot {
    const out: CollectionSnapshot = {};
    for (const [p, body] of Object.entries(this.data)) {
      if (this.collectionOf(p) === collection) out[p.split("/").pop()!] = body;
    }
    return out;
  }
  private emit(collection: string) {
    const snap = this.snapshot(collection);
    this.listeners.get(collection)?.forEach((fn) => fn(snap));
  }
  private emitAll() { for (const c of this.listeners.keys()) this.emit(c); }

  subscribe(collection: string, next: (d: CollectionSnapshot) => void): Unsubscribe {
    if (!this.listeners.has(collection)) this.listeners.set(collection, new Set());
    this.listeners.get(collection)!.add(next);
    queueMicrotask(() => next(this.snapshot(collection)));
    return () => this.listeners.get(collection)?.delete(next);
  }
  async set(path: string, body: DocBody) {
    this.data[path] = JSON.parse(JSON.stringify(body));
    this.write();
    this.emit(this.collectionOf(path));
  }
  async merge(path: string, patch: DocBody) {
    this.data[path] = deepMerge(this.data[path] ?? {}, JSON.parse(JSON.stringify(patch)));
    this.write();
    this.emit(this.collectionOf(path));
  }
  async readCollection(collection: string): Promise<CollectionSnapshot> { return this.snapshot(collection); }
  async delete(path: string) {
    delete this.data[path];
    this.write();
    this.emit(this.collectionOf(path));
  }
}
