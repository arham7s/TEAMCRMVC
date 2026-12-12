// Two devices editing the same day must never wipe each other's entries.
// Run: npx esbuild tests/merge.test.ts --bundle --platform=node --format=esm --outfile=/tmp/merge.mjs && node /tmp/merge.mjs
import { Repository } from "../src/data/repository";
import { deepMerge, type CollectionSnapshot, type DocBody, type DocStore } from "../src/data/docStore";
import type { AppData, DailyLog, InvestmentCall } from "../src/domain/types";

class SharedStore implements DocStore {
  readonly mode = "local" as const;
  data: Record<string, DocBody> = {};
  subs = new Map<string, Set<(d: CollectionSnapshot) => void>>();
  col = (p: string) => p.split("/").slice(0, -1).join("/");
  snap(c: string) { const o: CollectionSnapshot = {}; for (const [p, b] of Object.entries(this.data)) if (this.col(p) === c) o[p.split("/").pop()!] = structuredClone(b); return o; }
  emit(c: string) { this.subs.get(c)?.forEach((f) => f(this.snap(c))); }
  subscribe(c: string, next: (d: CollectionSnapshot) => void) { if (!this.subs.has(c)) this.subs.set(c, new Set()); this.subs.get(c)!.add(next); next(this.snap(c)); return () => this.subs.get(c)!.delete(next); }
  async set(p: string, b: DocBody) { this.data[p] = JSON.parse(JSON.stringify(b)); this.emit(this.col(p)); }
  async merge(p: string, b: DocBody) { this.data[p] = deepMerge(this.data[p] ?? {}, JSON.parse(JSON.stringify(b))); this.emit(this.col(p)); }
  async delete(p: string) { delete this.data[p]; this.emit(this.col(p)); }
  async readCollection(c: string) { return this.snap(c); }
}
let fails = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "ok:" : "FAIL:", m); if (!c) fails++; };
const call = (id: string, companyId: string): InvestmentCall => ({ id, companyId, meetingType: "intro", createdAt: id, updatedAt: id });
const day = (calls: InvestmentCall[]): DailyLog => ({ date: "2026-10-15", calls, ics: [], outreach: [], preIc: [], postIc: [], other: [], quickCounts: {}, priorities: [], createdAt: "t", updatedAt: "t" });

const store = new SharedStore();
const laptop = new Repository(store), ipad = new Repository(store);
let lv: AppData | undefined, iv: AppData | undefined;
laptop.watch((d) => (lv = d), console.error); ipad.watch((d) => (iv = d), console.error);

// 1. Old array-form day already in the database (from the current live site).
await store.set("logs/2026-10-15", day([call("e1", "c1")]) as unknown as DocBody);
ok(lv!.logs["2026-10-15"].calls.length === 1, "old array-form day reads fine");

// 2. Laptop opens the day (base = [e1]) and starts editing; meanwhile the iPad adds e2.
const laptopBase = structuredClone(lv!.logs["2026-10-15"]);
await ipad.saveLog(day([...iv!.logs["2026-10-15"].calls, call("e2", "c2")]));
ok(lv!.logs["2026-10-15"].calls.map((c) => c.id).join() === "e1,e2", "iPad's entry shows on laptop in real time");

// 3. Laptop saves its stale draft: adds e3 and deletes e1. Must keep the iPad's e2.
const removed = { calls: ["e1"] }; // laptop deleted e1
await laptop.saveLog(day([call("e3", "c3")]), removed);
const ids = lv!.logs["2026-10-15"].calls.map((c) => c.id);
ok(!ids.includes("e1"), "laptop's deletion applied");
ok(ids.includes("e2"), "iPad's entry survived the laptop's stale save");
ok(ids.includes("e3"), "laptop's new entry saved");
ok(JSON.stringify(iv!.logs) === JSON.stringify(lv!.logs), "both devices see the same day");

// 4. Phone saves a quick entry with no knowledge of anything: nothing is lost.
const phone = new Repository(store); let pv: AppData | undefined; phone.watch((d) => (pv = d), console.error);
await phone.saveLog({ ...day([call("e4", "c4")]), keyWork: "Diligence" });
ok(pv!.logs["2026-10-15"].calls.map((c) => c.id).sort().join() === "e2,e3,e4", "unrelated save on a third device keeps everything");
ok(pv!.logs["2026-10-15"].keyWork === "Diligence", "day fields saved");

// 5. Restore replaces a day exactly.
await laptop.replaceLog(day([call("e9", "c9")]));
ok(lv!.logs["2026-10-15"].calls.map((c) => c.id).join() === "e9", "restore replaces the day");
if (fails) process.exit(1);
