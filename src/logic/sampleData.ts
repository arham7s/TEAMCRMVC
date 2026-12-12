import type { AppData, Company, DailyLog, Followup, Prospect, Settings } from "../domain/types";
import { addDays, todayISO } from "../lib/dates";
import { emptyLog } from "./selectors";

/** Fictional demo workspace so the app can be explored before real data exists. */
export function sampleData(settings: Settings): AppData {
  const now = new Date().toISOString();
  const today = todayISO();
  const mk = (id: string, name: string, sector: string, founder: string, extra: Partial<Company> = {}): Company =>
    ({ id, name, sector, founder, createdAt: now, updatedAt: now, ...extra });
  const companies: Company[] = [
    mk("cs01", "Kiranaflow", "Retail tech", "Ananya Rao", { round: "Seed", source: "Referral" }),
    mk("cs02", "Voltpath Mobility", "EV", "Rohan Mehta", { round: "Pre-Series A", source: "Inbound", stage: "termsheet" }),
    mk("cs03", "Agrisense Labs", "Agritech", "Meera Iyer", { round: "Seed", source: "Tracxn" }),
    mk("cs04", "Ledgerline", "Fintech", "Kabir Shah", { round: "Seed" }),
    mk("cs05", "Medisync", "Healthtech", "Dr. Tanvi Desai", { stage: "passed", passReason: "Too early — revisit after first hospital contract" }),
    mk("cs06", "Craftloom", "D2C", "Ishaan Gupta"),
    mk("cs07", "Quantiva", "B2B SaaS", "Neha Kulkarni", { source: "LinkedIn" }),
    mk("cs08", "Brewbox", "Consumer", "Arjun Nair"),
    mk("cs09", "Skillnest", "Edtech", "Pooja Menon", { stage: "sourced" }),
    mk("cs10", "Gridwise Energy", "Climate", "Vikram Joshi", { round: "Seed", source: "Event" }),
  ];
  const logs: Record<string, DailyLog> = {};
  let n = 0;
  const e = () => ({ id: "es" + (n++).toString(36).padStart(4, "0"), createdAt: now, updatedAt: now });
  const day = (offset: number, fill: (l: DailyLog) => void) => {
    const d = addDays(today, -offset);
    const wd = new Date(d + "T00:00:00").getDay();
    if (wd === 0 || wd === 6) return;
    const l = emptyLog(d); fill(l); l.createdAt = now; l.updatedAt = now; logs[d] = l;
  };
  day(13, (l) => { l.outreach.push({ ...e(), companyId: "cs01", channel: "email", status: "replied", time: "10:30" }, { ...e(), companyId: "cs03", channel: "linkedin", status: "sent", time: "11:00" }, { ...e(), companyId: "cs07", channel: "email", status: "sent" }); });
  day(11, (l) => { l.calls.push({ ...e(), companyId: "cs01", meetingType: "intro", outcome: "interesting", time: "15:00", notes: "Strong distribution in Tier-2 kiranas." }); l.outreach.push({ ...e(), companyId: "cs10", channel: "email", status: "scheduled" }); });
  day(9, (l) => { l.calls.push({ ...e(), companyId: "cs02", meetingType: "discussion", outcome: "interesting", time: "12:00" }, { ...e(), companyId: "cs10", meetingType: "intro", outcome: "followup", time: "16:30" }); l.preIc.push({ ...e(), companyId: "cs02", status: "completed" }); });
  day(7, (l) => { l.ics.push({ ...e(), companyId: "cs02", icType: "ic", decision: "proceed", time: "11:00" }); l.postIc.push({ ...e(), companyId: "cs02", status: "review" }); l.other.push({ ...e(), title: "EV fleet sector map", category: "sector", status: "completed" }); });
  day(6, (l) => { l.calls.push({ ...e(), companyId: "cs04", meetingType: "intro", outcome: "evaluating", time: "14:00" }, { ...e(), companyId: "cs05", meetingType: "intro", outcome: "pass", time: "17:00" }); l.outreach.push({ ...e(), companyId: "cs06", channel: "whatsapp", status: "no_response" }, { ...e(), companyId: "cs08", channel: "email", status: "sent" }); });
  day(4, (l) => { l.preIc.push({ ...e(), companyId: "cs01", status: "in_progress" }, { ...e(), companyId: "cs03", status: "started" }); l.calls.push({ ...e(), companyId: "cs03", meetingType: "followup", outcome: "interesting", time: "11:30" }); l.quickCounts.outreach = 6; });
  day(2, (l) => { l.calls.push({ ...e(), companyId: "cs07", meetingType: "intro", outcome: "followup", time: "10:00" }); l.ics.push({ ...e(), companyId: "cs01", icType: "pre_ic", decision: "further", time: "16:00" }); l.priorities = ["Finish Agrisense Pre-IC note", "Chase Ledgerline data room", "Prep Gridwise call"]; });
  day(1, (l) => { l.calls.push({ ...e(), companyId: "cs10", meetingType: "diligence", outcome: "evaluating", time: "12:30" }); l.outreach.push({ ...e(), companyId: "cs04", channel: "email", status: "followup" }); l.keyWork = "Diligence on Gridwise unit economics."; });
  day(0, (l) => { l.calls.push({ ...e(), companyId: "cs03", meetingType: "discussion", outcome: "interesting", time: "11:00" }); l.outreach.push({ ...e(), companyId: "cs08", channel: "linkedin", status: "replied", time: "09:45" }); });

  const fu = (id: string, companyId: string, task: string, due: number, priority: Followup["priority"]): Followup =>
    ({ id, companyId, task, dueDate: addDays(today, due), priority, status: "pending", sourceDate: addDays(today, -2), createdAt: now, updatedAt: now });
  const followups = [
    fu("fs1", "cs04", "Get data room access", -1, "high"),
    fu("fs2", "cs10", "Send DD questionnaire", 1, "medium"),
    fu("fs3", "cs01", "Share Pre-IC draft with manager", 2, "high"),
  ];
  const pr = (id: string, company: string, founder: string, sector: string, notes: string, status: Prospect["status"], conviction?: Prospect["conviction"], email?: string): Prospect =>
    ({ id, company, founder, sector, notes, status, conviction, email, linkedin: `linkedin.com/in/${founder.toLowerCase().replace(/\W+/g, "-")}`, createdAt: now, updatedAt: now });
  const prospects = [
    pr("ps1", "Solarnest", "Kavya Reddy", "Climate", "Rooftop solar financing for SMEs; ₹2 Cr ARR, 3x YoY", "shortlisted", "high", "kavya@solarnest.in"),
    pr("ps2", "Docuwise", "Siddharth Rao", "B2B SaaS", "AI contract review for Indian law firms; 12 paying firms", "new", "high"),
    pr("ps3", "Farmlink", "Manish Patil", "Agritech", "FPO marketplace, 40k farmers onboarded", "new", "medium"),
    pr("ps4", "Petpal", "Riya Kapoor", "Consumer", "Pet insurance + vet tele-consults", "new", "low"),
    pr("ps5", "Stackops", "Aditya Bose", "Dev tools", "Kubernetes cost optimiser, ex-Razorpay team", "new"),
  ];
  return {
    logs,
    companies: Object.fromEntries(companies.map((c) => [c.id, c])),
    followups: Object.fromEntries(followups.map((f) => [f.id, f])),
    prospects: Object.fromEntries(prospects.map((p) => [p.id, p])),
    settings,
  };
}
