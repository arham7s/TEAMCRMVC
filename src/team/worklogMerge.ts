import type { AppData, Company, DailyLog } from "../domain/types";
import { normName } from "../lib/text";

/**
 * Adds a VC WorkLog backup to the Deal Desk without replacing anything the team has:
 * companies already here (same name) are kept and the backup's activity is pointed at
 * them; days already logged get the backup's entries added; uploaded files are left out
 * (their contents aren't in the backup). Returns the data to write and a summary.
 */
const KINDS = ["calls", "ics", "outreach", "preIc", "postIc", "other"] as const;

export function mergeWorklog(current: AppData, backup: AppData) {
  // Companies: match by name, keep ours, remember the id change.
  const byName = new Map(Object.values(current.companies).map((c) => [normName(c.name), c.id]));
  const remap = new Map<string, string>();
  const companies: Record<string, Company> = {};
  let newCos = 0;
  for (const c of Object.values(backup.companies ?? {})) {
    const hit = byName.get(normName(c.name));
    if (hit && hit !== c.id) { remap.set(c.id, hit); continue; }
    if (!current.companies[c.id]) newCos++;
    companies[c.id] = c;
  }
  const fix = <T extends { companyId?: string }>(x: T): T => (x.companyId && remap.has(x.companyId) ? { ...x, companyId: remap.get(x.companyId) } : x);

  // Days: add the backup's entries to days we already have.
  const logs: Record<string, DailyLog> = {};
  let entries = 0;
  for (const [date, l] of Object.entries(backup.logs ?? {})) {
    const cur = current.logs[date];
    const out: DailyLog = { ...(cur ?? l) };
    for (const k of KINDS) {
      const have = new Set((cur?.[k] ?? []).map((e) => e.id));
      const add = (l[k] ?? []).filter((e) => !have.has(e.id)).map(fix);
      entries += add.length;
      (out as unknown as Record<string, unknown[]>)[k] = [...(cur?.[k] ?? []), ...add];
    }
    logs[date] = out;
  }
  const mapAll = <T extends { companyId?: string }>(r?: Record<string, T>) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, fix(v)]));
  const notes = Object.fromEntries(Object.entries(backup.notes ?? {}).map(([k, n]) => [k, { ...n, companyIds: (n.companyIds ?? []).map((id) => remap.get(id) ?? id) }]));
  const merged: AppData = {
    ...current,
    logs: { ...current.logs, ...logs },
    companies: { ...current.companies, ...companies },
    followups: { ...current.followups, ...mapAll(backup.followups) },
    prospects: { ...current.prospects, ...mapAll(backup.prospects) },
    evals: { ...(current.evals ?? {}), ...mapAll(backup.evals) },
    notes: { ...(current.notes ?? {}), ...notes },
    reminders: { ...(current.reminders ?? {}), ...mapAll(backup.reminders) },
    libTemplates: { ...(backup.libTemplates ?? {}), ...(current.libTemplates ?? {}) },
    away: { ...(current.away ?? {}), ...(backup.away ?? {}) },
  };
  return {
    merged,
    summary: {
      days: Object.keys(backup.logs ?? {}).length, entries, companies: newCos, matched: remap.size,
      prospects: Object.keys(backup.prospects ?? {}).length, evals: Object.keys(backup.evals ?? {}).length,
      notes: Object.keys(backup.notes ?? {}).length, reminders: Object.keys(backup.reminders ?? {}).length,
      filesLeftOut: Object.keys(backup.files ?? {}).length,
    },
  };
}
