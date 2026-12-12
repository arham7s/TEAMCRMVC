import { useCallback } from "react";
import type { Company, ISODate } from "../domain/types";
import { EVAL_FIELDS, type EvalCallType, type Evaluation } from "../domain/evaluation";
import { useData, useUI } from "../state/AppState";
import { findCompanyByName } from "./selectors";
import { uid } from "../lib/text";
import { todayISO } from "../lib/dates";

/** CHANGED: create an evaluation (and the company if it's new) and open it. */
export function useStartEvaluation() {
  const { data, upsertEval, updateCompany } = useData();
  const ui = useUI();
  return useCallback(async (o: { company: string; date?: ISODate; callType?: EvalCallType; attendees?: string; calendarEventId?: string }) => {
    const name = o.company.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (o.calendarEventId) {
      const existing = Object.values(data.evals ?? {}).find((e) => e.calendarEventId === o.calendarEventId);
      if (existing) { ui.navigate({ page: "eval", evalId: existing.id }); return; }
    }
    const now = new Date().toISOString();
    let company: Company | undefined = findCompanyByName(data, name);
    if (!company) { company = { id: uid("c"), name, createdAt: now, updatedAt: now }; await updateCompany(company); }
    const e: Evaluation = {
      id: uid("v"), companyId: company.id, companyName: company.name, date: o.date ?? todayISO(), callType: o.callType ?? "intro",
      attendees: o.attendees || company.founder || "", calendarEventId: o.calendarEventId, values: {}, notes: {}, createdAt: now, updatedAt: now,
    };
    await upsertEval(e);
    ui.navigate({ page: "eval", evalId: e.id });
  }, [data, upsertEval, updateCompany, ui]);
}

export const evalsForCompany = (evals: Record<string, Evaluation> | undefined, companyId: string) =>
  Object.values(evals ?? {}).filter((e) => e.companyId === companyId).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));

/** Answers from the most recent other evaluation of the same company (for follow-up calls). */
export function previousEval(evals: Record<string, Evaluation> | undefined, e: Evaluation): Evaluation | undefined {
  if (!e.companyId) return undefined;
  return evalsForCompany(evals, e.companyId).find((x) => x.id !== e.id && (x.date < e.date || (x.date === e.date && x.createdAt < e.createdAt)) && EVAL_FIELDS.some((f) => x.values?.[f.k]?.trim()));
}
