import type { AppData, Company, Reminder, TeamNote } from "../domain/types";
import type { Evaluation } from "../domain/evaluation";
import { sampleData } from "../logic/sampleData";
import { addDays, todayISO } from "../lib/dates";
import { normName } from "../lib/text";
import { starterSheets, type SourcingRow, type SourcingSheet } from "./sourcing";
import type { Claim, Comment, ICMember, Idea } from "./types";

/**
 * A full, fictional team workspace for the demo: every company, founder, IC member and
 * email here is made up. It fills the shared parts (sourcing tracker, Ideas, pipeline, IC,
 * comments, action items) plus Arham's own log, so every page has something to show.
 */
const PEOPLE = ["m-arham", "m-reshma", "m-raunak", "m-kevin", "m-hargun"] as const;
const NAME: Record<string, string> = { "m-arham": "Arham", "m-reshma": "Reshma", "m-raunak": "Raunak", "m-kevin": "Kevin", "m-hargun": "Hargun" };

const STARTUPS: [string, string, string, string, string][] = [
  // name, sector, one-liner, city, founder
  ["Kiranaflow", "Retail tech", "Credit and restocking app for neighbourhood kiranas", "Pune", "Ananya Rao"],
  ["Voltpath Mobility", "EV", "Battery-swap network for e-rickshaw fleets", "Delhi", "Rohan Mehta"],
  ["Agrisense Labs", "Agritech", "Soil sensors with crop advisory in Marathi and Hindi", "Nashik", "Meera Iyer"],
  ["Ledgerline", "Fintech", "GST-linked working capital for MSME suppliers", "Mumbai", "Kabir Shah"],
  ["Gridwise Energy", "Climate", "Rooftop solar O&M analytics for C&I customers", "Ahmedabad", "Vikram Joshi"],
  ["Quantiva", "B2B SaaS", "Procurement copilot for mid-size manufacturers", "Bengaluru", "Neha Kulkarni"],
  ["Brewbox", "Consumer", "Cold-brew coffee subscription, D2C and quick commerce", "Bengaluru", "Arjun Nair"],
  ["Craftloom", "D2C", "Handloom home décor sourced from weaver clusters", "Jaipur", "Ishaan Gupta"],
  ["Medisync", "Healthtech", "Discharge-to-home care coordination for hospitals", "Hyderabad", "Tanvi Desai"],
  ["Skillnest", "Edtech", "Vernacular upskilling for retail store staff", "Indore", "Pooja Menon"],
  ["Solarnest", "Climate", "Rooftop solar financing for SMEs", "Chennai", "Kavya Reddy"],
  ["Docuwise", "B2B SaaS", "AI contract review for Indian law firms", "Mumbai", "Siddharth Rao"],
  ["Farmlink", "Agritech", "FPO marketplace connecting farmers to processors", "Lucknow", "Manish Patil"],
  ["Petpal", "Consumer", "Pet insurance bundled with vet tele-consults", "Gurugram", "Riya Kapoor"],
  ["Stackops", "Dev tools", "Kubernetes cost optimiser for Indian SaaS", "Bengaluru", "Aditya Bose"],
  ["Orbitra Space", "Spacetech", "Earth-observation analytics for insurers", "Bengaluru", "Karan Pillai"],
  ["Nutrimeal", "Foodtech", "High-protein ready meals for office canteens", "Mumbai", "Sneha Agarwal"],
  ["Tracewell", "Logistics", "Cold-chain monitoring for pharma distributors", "Ahmedabad", "Rahul Bhatt"],
  ["Haulr", "Logistics", "Mid-mile truck aggregation for FMCG", "Nagpur", "Faisal Khan"],
  ["Lumen Robotics", "Deeptech", "Warehouse picking robots for 3PLs", "Chennai", "Divya Raman"],
  ["Silvertide", "Healthtech", "Elder-care at home with nurse scheduling", "Kochi", "Joseph Mathew"],
  ["Paywise", "Fintech", "UPI-based payroll advances for blue-collar staff", "Bengaluru", "Ankit Jain"],
  ["Greenbrick", "Climate", "Low-carbon bricks from fly ash", "Raipur", "Sanjay Verma"],
  ["Tutorly", "Edtech", "Live doubt-solving for JEE students", "Kota", "Nikita Sharma"],
  ["Stylecart", "D2C", "Plus-size ethnic wear", "Surat", "Heena Patel"],
  ["Cropbank", "Agritech", "Warehouse receipts financing for farmers", "Indore", "Prakash Yadav"],
  ["Insurely", "Fintech", "Embedded insurance APIs for marketplaces", "Mumbai", "Varun Malhotra"],
  ["Fleetiq", "EV", "Telematics and charging for EV delivery fleets", "Pune", "Aarti Kulkarni"],
  ["Mediscan AI", "Healthtech", "AI triage for chest X-rays in district hospitals", "Delhi", "Dr. Sameer Gill"],
  ["Ruralmart", "Retail tech", "Assisted e-commerce kiosks in villages", "Patna", "Ravi Kumar"],
  ["Hydroloop", "Climate", "Water recycling units for textile dyeing", "Tiruppur", "Lakshmi Narayanan"],
  ["Codeforge", "Dev tools", "Test automation for mobile apps", "Hyderabad", "Abhishek Reddy"],
  ["Snackwise", "Consumer", "Millet-based snacks for kids", "Bengaluru", "Priya Shetty"],
  ["Shipkart", "Logistics", "Cross-border shipping for Indian D2C brands", "Delhi", "Mohit Arora"],
  ["Legalmate", "B2B SaaS", "Compliance calendar for SMEs", "Kolkata", "Debashish Sen"],
  ["Aquafarm", "Agritech", "Recirculating aquaculture systems", "Visakhapatnam", "Srinivas Rao"],
];

export function demoData(base: AppData): AppData {
  const now = new Date();
  const iso = (daysAgo: number, h = 11) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(h, (daysAgo * 7) % 60, 0, 0); return d.toISOString(); };
  const today = todayISO();
  const s = sampleData(base.settings);
  const stamp = (by: string, daysAgo: number) => ({ createdBy: by, updatedBy: by, createdAt: iso(daysAgo), updatedAt: iso(daysAgo) });

  // Arham's own log: the sample log entries belong to him.
  for (const l of Object.values(s.logs)) for (const k of ["calls", "ics", "outreach", "preIc", "postIc", "other"] as const) for (const e of l[k] as { createdBy?: string }[]) e.createdBy = "m-arham";
  for (const f of Object.values(s.followups)) (f as { createdBy?: string }).createdBy = "m-arham";
  for (const p of Object.values(s.prospects)) (p as { createdBy?: string }).createdBy = "m-arham";

  /* ------------------------------------------------------------ companies */
  const co = s.companies as Record<string, Company>;
  const set = (id: string, p: Partial<Company>) => { co[id] = { ...co[id], ...p }; };
  const log = (...st: [Company["stage"], number][]) => st.map(([stage, d]) => ({ stage: stage!, at: iso(d) }));
  set("cs01", { stage: "ic", ownerId: "m-arham", waitingOn: "ic", watchers: ["m-arham", "m-reshma"], email: "ananya@kiranaflow.example", website: "kiranaflow.example", stageLog: log(["contacted", 20], ["call", 14], ["evaluation", 9], ["ic", 3]), ...stamp("m-arham", 20),
    ic: { date: addDays(today, 3), presenterId: "m-arham", amount: "Rs 1.5 Cr of a Rs 6 Cr seed", votes: { "m-reshma": { vote: "yes", at: iso(1) }, "m-raunak": { vote: "maybe", at: iso(1) } },
      checklist: { "Pitch deck reviewed": true, "Financials / MIS received": true, "Cap table received": true, "Founder references": true, "Market sizing checked": true, "Pre-IC note written": true },
      conditions: "Board observer seat; monthly MIS", outreach: { "icm-1": { sentAt: iso(2), by: "m-arham", reply: "yes", note: "Likes the distribution moat" }, "icm-2": { sentAt: iso(2), by: "m-arham", reply: "maybe", note: "Wants cohort retention" }, "icm-3": { sentAt: iso(1), by: "m-arham" } } } });
  set("cs02", { stage: "termsheet", ownerId: "m-reshma", waitingOn: "founder", watchers: ["m-reshma", "m-arham"], stageLog: log(["call", 30], ["evaluation", 24], ["ic", 12], ["termsheet", 6]), ...stamp("m-reshma", 30),
    ic: { date: addDays(today, -6), presenterId: "m-reshma", amount: "Rs 3 Cr of a Rs 12 Cr pre-Series A", votes: { "m-arham": { vote: "yes", at: iso(7) }, "m-reshma": { vote: "yes", at: iso(7) }, "m-raunak": { vote: "yes", at: iso(7) }, "m-kevin": { vote: "maybe", at: iso(7) }, "m-hargun": { vote: "yes", at: iso(7) } },
      checklist: Object.fromEntries(["Pitch deck reviewed", "Financials / MIS received", "Cap table received", "Founder references", "Customer calls", "Market sizing checked", "Competition mapped", "Legal / compliance check", "Pre-IC note written"].map((k) => [k, true])),
      conditions: "Founder vesting reset; ESOP pool 10%", decision: "approved", decidedAt: iso(6), outreach: { "icm-1": { sentAt: iso(10), reply: "yes" }, "icm-4": { sentAt: iso(10), reply: "yes", note: "Will co-invest" } } } });
  set("cs03", { stage: "evaluation", ownerId: "m-kevin", waitingOn: "us", watchers: ["m-kevin"], stageLog: log(["contacted", 12], ["call", 8], ["evaluation", 2]), ...stamp("m-kevin", 12) });
  set("cs04", { stage: "call", ownerId: "m-raunak", waitingOn: "founder", stageLog: log(["contacted", 9], ["call", 5]), ...stamp("m-raunak", 9) });
  set("cs10", { stage: "ic", ownerId: "m-hargun", waitingOn: "us", watchers: ["m-hargun", "m-arham"], stageLog: log(["call", 15], ["evaluation", 10], ["ic", 2]), ...stamp("m-hargun", 15),
    ic: { date: addDays(today, 6), presenterId: "m-hargun", amount: "Rs 2 Cr of a Rs 8 Cr seed", votes: { "m-hargun": { vote: "yes", at: iso(1) } }, checklist: { "Pitch deck reviewed": true, "Financials / MIS received": true, "Competition mapped": true } } });
  set("cs07", { stage: "contacted", ownerId: "m-kevin", waitingOn: "founder", ...stamp("m-kevin", 4) });
  set("cs06", { stage: "contacted", ownerId: "m-raunak", ...stamp("m-raunak", 6) });
  set("cs08", { stage: "call", ownerId: "m-reshma", waitingOn: "us", ...stamp("m-reshma", 5) });
  set("cs09", { ...stamp("m-hargun", 3) });
  set("cs05", { ...stamp("m-raunak", 18) });
  co["cs11"] = { id: "cs11", name: "Orbitra Space", sector: "Spacetech", founder: "Karan Pillai", round: "Seed", source: "Event", stage: "evaluation", ownerId: "m-arham", waitingOn: "founder", stageLog: log(["call", 7], ["evaluation", 3]), ...stamp("m-arham", 7) };
  co["cs12"] = { id: "cs12", name: "Tracewell", sector: "Logistics", founder: "Rahul Bhatt", round: "Pre-seed", source: "Inbound", stage: "invested", ownerId: "m-reshma", stageLog: log(["call", 70], ["ic", 50], ["termsheet", 40], ["invested", 25]), ...stamp("m-reshma", 70) };

  /* ------------------------------------------------------------ sourcing */
  const [outP, inP, meetP] = starterSheets();
  outP.columns = [...outP.columns, { key: "c12", label: "Founder" }];
  outP.roles = { ...outP.roles, founder: "c12" };
  const sheets: SourcingSheet[] = [outP, inP, meetP].map((p, i) => ({ id: `sh-demo-${i}`, name: p.name, order: i, columns: p.columns, roles: p.roles, ...stamp("m-arham", 40) }));
  const [OUT, IN, MEET] = sheets;
  const col = (sh: SourcingSheet, label: string) => sh.columns.find((c) => c.label === label)!.key;
  const rows: SourcingRow[] = [];
  const add = (sh: SourcingSheet, by: string | "", daysAgo: number, cells: Record<string, string>) => {
    const n = rows.filter((r) => r.sheetId === sh.id).length + 1;
    const c: Record<string, string> = { [sh.roles.sr!]: String(n), [sh.roles.date!]: addDays(today, -daysAgo), ...cells };
    if (by && sh.roles.manager) c[sh.roles.manager] = NAME[by];
    rows.push({ id: `sr-demo-${sh.id.slice(-1)}-${n}`, sheetId: sh.id, cells: c, ...stamp(by || "m-arham", daysAgo) });
  };
  const sources = ["LinkedIn", "Tracxn", "Event", "Referral", "Incubator"];
  STARTUPS.forEach(([name, sector, one, city, founder], i) => {
    const by = PEOPLE[i % 5];
    const daysAgo = (i * 5) % 75;
    add(OUT, by, daysAgo, { [col(OUT, "Startup Name")]: name, [col(OUT, "One Liner")]: one, [col(OUT, "Sector")]: sector, [col(OUT, "Location")]: city, [col(OUT, "Website")]: `${name.toLowerCase().replace(/\W+/g, "")}.example`, [col(OUT, "Source")]: sources[i % 5], [col(OUT, "Founder")]: founder, [col(OUT, "Outcome")]: i % 4 === 0 ? "Meeting" : i % 7 === 3 ? "Dropped" : "" });
  });
  ["Nimbus Health", "Packright", "Zentrova Robotics", "Saltpan Foods", "Ferrocore", "Bharat Bazaar", "Tinylearn", "Credlane", "Moveo EV", "Leafy Greens", "Kavach Security", "Rentify"].forEach((name, i) => {
    add(IN, i % 3 === 0 ? "" : PEOPLE[(i + 2) % 5], i * 3, { [col(IN, "Startup Name")]: name, [col(IN, "One Liner")]: "Inbound via website form", [col(IN, "Sector")]: ["Healthtech", "Logistics", "Deeptech", "Foodtech", "Climate", "Retail tech", "Edtech", "Fintech", "EV", "Agritech", "Deeptech", "Consumer"][i], [col(IN, "Location")]: ["Mumbai", "Pune", "Bengaluru", "Delhi"][i % 4], [col(IN, "Referred by")]: i % 2 ? "Website" : "Portfolio founder", [col(IN, "Status")]: i % 3 === 0 ? "" : i % 3 === 1 ? "Evaluating" : "Meeting/Call" });
  });
  // Last row of Inbound has no manager → shows in the Unassigned filter; same for every third row.
  [["Kiranaflow", "m-arham", 18, "IC Meeting", "Yes"], ["Voltpath Mobility", "m-reshma", 28, "IC Meeting", "Yes"], ["Agrisense Labs", "m-kevin", 9, "Evaluating", "No"], ["Gridwise Energy", "m-hargun", 14, "IC Meeting", "No"], ["Ledgerline", "m-raunak", 6, "Evaluating", "No"], ["Brewbox", "m-reshma", 5, "On Hold", "No"], ["Medisync", "m-raunak", 17, "Dropped", "No"], ["Orbitra Space", "m-arham", 7, "Evaluating", "No"], ["Tracewell", "m-reshma", 60, "Pitch Day", "Yes"]]
    .forEach(([name, by, d, st, ic]) => add(MEET, by as string, d as number, { [col(MEET, "Startup Name")]: name as string, [col(MEET, "Status")]: st as string, [col(MEET, "IC")]: ic as string, [col(MEET, "Reshma Call")]: (d as number) > 8 ? "Yes" : "No", ...(st === "Dropped" ? { [col(MEET, "Reason for drop/ Status")]: "Too early — no paying hospitals yet" } : {}) }));
  // The same startup logged twice in one week, so the duplicate alert has something to show.
  add(OUT, "m-kevin", 2, { [col(OUT, "Startup Name")]: "Paywise", [col(OUT, "Sector")]: "Fintech", [col(OUT, "Source")]: "LinkedIn", [col(OUT, "Founder")]: "Ankit Jain" });
  add(OUT, "m-hargun", 1, { [col(OUT, "Startup Name")]: "Paywise", [col(OUT, "Sector")]: "Fintech", [col(OUT, "Source")]: "Event" });

  /* --------------------------------------------------------------- ideas */
  const ideas: Idea[] = [
    ["Solarnest", "Climate", "Early revenue", "Chennai", "Kavya Reddy", "Received", "m-arham"], ["Docuwise", "B2B SaaS", "Early revenue", "Mumbai", "Siddharth Rao", "Requested", "m-reshma"],
    ["Farmlink", "Agritech", "Pre-revenue", "Lucknow", "Manish Patil", "Awaited", "m-kevin"], ["Petpal", "Consumer", "Idea", "Gurugram", "Riya Kapoor", "N/A", "m-raunak"],
    ["Stackops", "Dev tools", "Early revenue", "Bengaluru", "Aditya Bose", "Received", "m-hargun"], ["Nutrimeal", "Foodtech", "Growth Stage", "Mumbai", "Sneha Agarwal", "Received", "m-reshma"],
    ["Silvertide", "Healthtech", "Pre-revenue", "Kochi", "Joseph Mathew", "Requested", "m-kevin"], ["Greenbrick", "Climate", "Passed", "Raipur", "Sanjay Verma", "N/A", "m-raunak"],
  ].map(([startup, sector, status, location, founder, deck, by], i) => ({ id: `idea-demo-${i}`, sheet: "inbound" as const, srNo: i + 1, date: addDays(today, -(i * 4 + 1)), startup, sector, status, location, founder, pitchDeck: deck, oneLiner: STARTUPS.find((x) => x[0] === startup)?.[2], repliedBy: NAME[by], evaluatedBy: i % 2 ? NAME[by] : "", ...stamp(by, i * 4 + 1) }));
  [["Hydroloop", "Climate", "Under Evaluation"], ["Codeforge", "Dev tools", "Deck Requested"], ["Snackwise", "Consumer", "Passed for Now"], ["Shipkart", "Logistics", "Call arranged"], ["Legalmate", "B2B SaaS", "Under Evaluation"]]
    .forEach(([startup, sector, status], i) => ideas.push({ id: `idea-demo-m${i}`, sheet: "mails", srNo: i + 1, date: addDays(today, -(i * 3 + 2)), startup, sector, status, pitchDeck: i % 2 ? "Yes" : "No", oneLiner: STARTUPS.find((x) => x[0] === startup)?.[2], repliedBy: NAME[PEOPLE[i % 5]], ...stamp(PEOPLE[i % 5], i * 3 + 2) }));

  /* -------------------------------------------------- comments, items, notes */
  const comments: Comment[] = [
    { id: "cm-demo-1", companyId: "cs01", text: "Retention cohorts look solid. @Reshma can you sanity-check the CAC numbers before IC?", mentions: ["m-reshma"], ...stamp("m-arham", 2) },
    { id: "cm-demo-2", companyId: "cs01", text: "CAC checks out. Payback is about 7 months on the Pune cohort.", ...stamp("m-reshma", 1) },
    { id: "cm-demo-3", companyId: "cs02", text: "Term sheet sent. Founder wants 2 weeks to review with their lawyers.", ...stamp("m-reshma", 5) },
    { id: "cm-demo-4", companyId: "cs10", text: "Need customer calls with two C&I clients before IC. @Arham can you join Thursday's call?", mentions: ["m-arham"], ...stamp("m-hargun", 1) },
    { id: "cm-demo-5", companyId: "cs03", text: "Pilot data from 3 districts received. Yield uplift claims need a control group.", ...stamp("m-kevin", 1) },
  ];
  const rem = (id: string, text: string, by: string, to: string | undefined, due: number, companyId?: string, done = false): Reminder => ({ id, text, due: addDays(today, due), companyId, assigneeId: to, done, ...(done ? { doneAt: iso(1) } : {}), ...stamp(by, 3) }) as Reminder;
  const reminders = [
    rem("rm-demo-1", "Get Kiranaflow MIS for Oct and Nov", "m-arham", "m-kevin", 1, "cs01"),
    rem("rm-demo-2", "Book customer calls for Gridwise", "m-hargun", "m-arham", 2, "cs10"),
    rem("rm-demo-3", "Send Voltpath term sheet comments to legal", "m-arham", "m-reshma", 0, "cs02"),
    rem("rm-demo-4", "Map competitors for Agrisense", "m-kevin", "m-raunak", -1, "cs03"),
    rem("rm-demo-5", "Prep Pre-IC note for Orbitra", "m-arham", undefined, 3, "cs11"),
    rem("rm-demo-6", "Share Ledgerline data room with Hargun", "m-raunak", "m-hargun", 4, "cs04", true),
  ];
  const note = (id: string, title: string, text: string, by: string, shared: boolean, pinned = false): TeamNote => ({ id, title, text, shared, pinned, ...stamp(by, 2) }) as TeamNote;
  const notes = [
    note("nt-demo-1", "Monday team agenda", "1. Kiranaflow IC prep\n2. Voltpath term sheet status\n3. Sourcing targets for January: 40 outbound each", "m-arham", true, true),
    note("nt-demo-2", "Climate thesis", "Focus on C&I solar O&M, water reuse and low-carbon materials. Avoid pure hardware with long capex cycles.", "m-reshma", true),
    note("nt-demo-3", "My questions for Orbitra", "Who pays: insurers or reinsurers? Data licensing vs SaaS? Satellite partners?", "m-arham", false),
  ];

  /* ------------------------------------------------------------- evals */
  const ev = (id: string, companyId: string, name: string, by: string, d: number, values: Record<string, string>, verdict: Evaluation["verdict"]): Evaluation =>
    ({ id, companyId, companyName: name, date: addDays(today, -d), callType: "intro", values, notes: {}, verdict, nextSteps: "Request MIS and cap table", ...stamp(by, d) });
  const evals = [
    ev("ev-demo-1", "cs01", "Kiranaflow", "m-arham", 9, { location: "Pune, Maharashtra", incorporated: "2022", launch: "Jan 2023", incubated: "No", pedigree: "Ex-Udaan category lead; co-founder ex-Razorpay engineer", teamSize: "22 (9 engineering)" }, "strong"),
    ev("ev-demo-2", "cs03", "Agrisense Labs", "m-kevin", 3, { location: "Nashik, Maharashtra", incorporated: "2023", incubated: "IIT Bombay SINE", pedigree: "PhD soil science; ex-Jain Irrigation", teamSize: "11" }, "maybe"),
    ev("ev-demo-3", "cs10", "Gridwise Energy", "m-hargun", 10, { location: "Ahmedabad, Gujarat", incorporated: "2021", launch: "2022", pedigree: "Ex-Tata Power solar operations", teamSize: "18" }, "strong"),
  ];

  /* ------------------------------------------------------ IC members, claims */
  const icm = (id: string, name: string, firm: string, role: string, focus: string): ICMember => ({ id, name, firm, role, focus, email: `${name.split(" ")[0].toLowerCase()}@${firm.toLowerCase().replace(/\W+/g, "")}.example`, phone: "+91 90000 0000" + id.slice(-1), linkedin: `linkedin.com/in/${name.toLowerCase().replace(/\W+/g, "-")}`, ...stamp("m-arham", 30) });
  const icMembers = [
    icm("icm-1", "Rajesh Khanna", "Northbridge Angels", "Partner", "Consumer, retail tech"),
    icm("icm-2", "Sunita Menon", "Lotus Family Office", "CIO", "Fintech, B2B SaaS"),
    icm("icm-3", "Amit Desai", "Independent", "Angel investor", "Climate, deeptech"),
    icm("icm-4", "Farah Siddiqui", "Harbor Capital", "Principal", "EV, mobility, logistics"),
    icm("icm-5", "Vivek Rao", "Kestrel Ventures", "Managing Partner", "Healthtech, edtech"),
  ];
  const claim = (name: string, by: string, d: number): Claim => ({ key: normName(name), name, by, at: iso(d) });
  const claims = [claim("Paywise", "m-kevin", 2), claim("Lumen Robotics", "m-arham", 3), claim("Fleetiq", "m-raunak", 1), claim("Mediscan AI", "m-hargun", 4)];

  return {
    ...s,
    companies: co,
    sourcingSheets: Object.fromEntries(sheets.map((x) => [x.id, x])),
    sourcing: Object.fromEntries(rows.map((x) => [x.id, x])),
    ideas: Object.fromEntries(ideas.map((x) => [x.id, x])),
    comments: Object.fromEntries(comments.map((x) => [x.id, x])),
    reminders: Object.fromEntries(reminders.map((x) => [x.id, x])),
    notes: Object.fromEntries(notes.map((x) => [x.id, x])),
    evals: Object.fromEntries(evals.map((x) => [x.id, x])),
    icMembers: Object.fromEntries(icMembers.map((x) => [x.id, x])),
    claims: Object.fromEntries(claims.map((x) => [x.key, x])),
  } as AppData;
}

/** Adds the demo records to what's already there (nothing of yours is removed). */
export function withDemo(cur: AppData): AppData {
  const d = demoData(cur);
  const m = <T,>(a: Record<string, T> | undefined, b: Record<string, T> | undefined) => ({ ...(b ?? {}), ...(a ?? {}) });
  return {
    ...cur,
    logs: { ...d.logs, ...cur.logs },
    companies: m(cur.companies, d.companies), followups: m(cur.followups, d.followups), prospects: m(cur.prospects, d.prospects),
    sourcingSheets: m(cur.sourcingSheets, d.sourcingSheets), sourcing: m(cur.sourcing, d.sourcing), ideas: m(cur.ideas, d.ideas),
    comments: m(cur.comments, d.comments), reminders: m(cur.reminders, d.reminders), notes: m(cur.notes, d.notes), evals: m(cur.evals, d.evals),
    icMembers: m(cur.icMembers, d.icMembers), claims: m(cur.claims, d.claims),
  };
}
