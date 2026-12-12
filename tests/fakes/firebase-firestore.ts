// In-memory stand-in for firebase/firestore (persisted to localStorage) that mimics
// the semantics FirebaseDocStore relies on: collection snapshots and setDoc merge:true deep merge.
type Body = Record<string, unknown>;
const KEY = "fakeFirestore";
const load = (): Record<string, Body> => JSON.parse(localStorage.getItem(KEY) || "{}");
let store = load();
const listeners = new Map<string, Set<() => void>>();
(window as unknown as { __fsPaths: () => string[] }).__fsPaths = () => Object.keys(store);
const parentOf = (p: string) => p.split("/").slice(0, -1).join("/");
const notify = (col: string) => listeners.get(col)?.forEach((f) => f());
function deepMerge(a: Body, b: Body): Body {
  const o: Body = { ...a };
  for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? deepMerge(o[k] as Body, v as Body) : v;
  return o;
}
export const initializeFirestore = () => ({});
export const persistentLocalCache = (x: unknown) => x;
export const persistentMultipleTabManager = () => ({});
export const memoryLocalCache = () => ({});
export const connectFirestoreEmulator = () => undefined;
export const collection = (_db: unknown, path: string) => ({ path });
export const doc = (_db: unknown, path: string) => {
  if (path.split("/").length % 2) throw new Error("Invalid document path " + path);
  return { path };
};
type Snap = { metadata: { fromCache: boolean }; docChanges(): unknown[]; forEach(f: (d: { id: string; data(): Body }) => void): void };
export function onSnapshot(ref: { path: string }, a: unknown, b?: unknown) {
  const next = (typeof a === "function" ? a : b) as (s: Snap) => void;
  const fire = () => {
    const docs = Object.entries(store).filter(([p]) => parentOf(p) === ref.path);
    next({ metadata: { fromCache: false }, docChanges: () => [1], forEach: (f) => docs.forEach(([p, b]) => f({ id: p.split("/").pop()!, data: () => structuredClone(b) })) });
  };
  if (!listeners.has(ref.path)) listeners.set(ref.path, new Set());
  listeners.get(ref.path)!.add(fire);
  setTimeout(fire, 5);
  return () => listeners.get(ref.path)!.delete(fire);
}
export async function setDoc(ref: { path: string }, data: Body, opts?: { merge?: boolean }) {
  store[ref.path] = opts?.merge ? deepMerge(store[ref.path] ?? {}, data) : structuredClone(data);
  localStorage.setItem(KEY, JSON.stringify(store)); notify(parentOf(ref.path));
}
export async function getDocs(ref: { path: string }) {
  const docs = Object.entries(store).filter(([p]) => parentOf(p) === ref.path);
  return { forEach: (f: (d: { id: string; data(): Body }) => void) => docs.forEach(([p, b]) => f({ id: p.split("/").pop()!, data: () => structuredClone(b) })) };
}
export async function deleteDoc(ref: { path: string }) { delete store[ref.path]; localStorage.setItem(KEY, JSON.stringify(store)); notify(parentOf(ref.path)); }
export type Firestore = object;
