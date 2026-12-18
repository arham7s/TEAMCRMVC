// Browser check of the Deal Desk team features. Serves dist-artifact/ and drives Chrome.
// Usage: npm run build:preview && node scripts/smoke.mjs [ideas.xlsx]
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";

const html = readFileSync("dist-artifact/index.html");
const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html); }).listen(4181);
mkdirSync("shots", { recursive: true });
const IDEAS = process.argv[2] ?? "../ddtest/Ideas sample.xlsx";
const SOURCING = process.argv[3] ?? "../ddtest/Sourcing sample.xlsx";

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
await page.addInitScript(() => { try { localStorage.setItem("dealdesk.demoLoaded", "1"); } catch {} });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
let pass = 0, fail = 0;
const check = async (name, fn) => { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String(e.message ?? e).split("\n")[0]); } };
const nav = async (label) => { await page.locator(".sidebar .nav-item", { hasText: new RegExp(`^${label}(\\d|$)`) }).first().click(); await page.waitForTimeout(250); };
const signIn = async (name, pw, first) => {
  await page.locator(".signin-person", { hasText: name }).click();
  await page.locator("input[type=password]").first().fill(pw);
  if (first) await page.locator("input[type=password]").nth(1).fill(pw);
  await page.locator("form button.primary").click();
  await page.locator(".sidebar").waitFor();
};
const signOut = async () => { await page.locator(".me-badge button", { hasText: "Sign out" }).click(); await page.locator(".signin").waitFor(); };

await page.goto("http://localhost:4181/");
await check("sign-in screen lists the three teammates", async () => {
  await page.locator(".signin").waitFor({ timeout: 15000 });
  const n = await page.locator(".signin-person").count();
  if (n !== 3) throw new Error(`${n} people`);
});
await page.screenshot({ path: "shots/signin.png" });
await check("first sign-in sets a password", async () => { await signIn("Arham", "secret123", true); await page.locator(".me-badge", { hasText: "Arham" }).waitFor(); });
await page.screenshot({ path: "shots/today-empty.png" });

// Sourcing tracker
await nav("Sourcing");
await check("sourcing imports every tab (Interns unticked)", async () => {
  await page.locator('input[aria-label="Choose a sourcing tracker file"]').setInputFiles(SOURCING);
  await page.locator(".dialog", { hasText: "Import into the sourcing tracker" }).waitFor();
  const off = await page.locator(".src-import-row.off").count();
  if (off !== 1) throw new Error(`${off} unticked`);
  const t0 = Date.now();
  await page.locator(".dialog button.primary").click();
  await page.locator(".src-grid tbody tr").first().waitFor({ timeout: 60000 });
  console.log("       import took", Date.now() - t0, "ms; tabs:", (await page.locator(".src-tabs").innerText()).replace(/\n/g, " "));
});
await page.screenshot({ path: "shots/sourcing.png" });
await check("Check a company finds who already logged it", async () => {
  await page.locator('input[aria-label="Check a company"]').fill("kiranaflow");
  await page.locator(".src-verdict.seen").waitFor();
  if ((await page.locator(".src-hit").count()) < 2) throw new Error("expected outbound + inbound hits");
});
await page.screenshot({ path: "shots/sourcing-check.png" });
await check("an unknown company is clear to contact", async () => {
  await page.locator('input[aria-label="Check a company"]').fill("Zentrova Robotics");
  await page.locator(".src-verdict.clear").waitFor();
});
await check("logging outbound warns about duplicates and fills name and date", async () => {
  await page.locator('input[aria-label="Check a company"]').fill("");
  await page.locator("button", { hasText: "Log outbound" }).click();
  const d = page.locator(".dialog");
  await d.locator("input").first().waitFor();
  await d.locator(".field", { hasText: "Startup Name" }).locator("input").fill("Brewbox");
  await d.locator(".src-warn", { hasText: "Already logged" }).waitFor();
  await d.locator(".field", { hasText: "Startup Name" }).locator("input").fill("Zentrova Robotics");
  await d.locator(".src-ok").waitFor();
  const mgr = await d.locator(".field", { hasText: "Sourcing Manager" }).locator("input").inputValue();
  if (mgr !== "Arham") throw new Error("manager " + mgr);
  await d.locator("button.primary", { hasText: "Log it" }).click();
  await page.locator(".src-grid .ig-cell", { hasText: "Zentrova Robotics" }).first().waitFor();
});
await check("rows show where else a startup appears", async () => { if (!(await page.locator(".src-dup").count())) throw new Error("no badges"); });
await check("logging outbound claims the company for 14 days", async () => {
  await page.locator('input[aria-label="Check a company"]').fill("Zentrova Robotics");
  await page.locator(".src-verdict.claim", { hasText: "You're reaching out" }).waitFor();
  await page.locator('input[aria-label="Check a company"]').fill("");
});
await check("pasting a link fills the startup name", async () => {
  await page.locator("button", { hasText: "Log outbound" }).click();
  const d = page.locator(".dialog");
  await d.locator('input[aria-label="Paste a link"]').fill("https://www.lumorahealth.in/about");
  const v = await d.locator(".field", { hasText: "Startup Name" }).locator("input").inputValue();
  if (v !== "Lumorahealth") throw new Error("got " + v);
  await d.locator('input[aria-label="Paste a link"]').fill("linkedin.com/company/kirana-flow");
  await page.keyboard.press("Escape");
});
await check("per-person counts filter the sheet", async () => {
  await page.locator(".src-pill", { hasText: "Kevin" }).first().click();
  const n = await page.locator(".src-grid tbody tr").count();
  if (!n) throw new Error("no rows");
  await page.locator(".src-pill", { hasText: "Kevin" }).first().click();
});
await check("⌘K finds sourcing rows", async () => {
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Ledgerline");
  await page.getByText("Check “Ledgerline” in every tracker").waitFor();
  await page.keyboard.press("Escape");
});

// Ideas
await nav("Ideas");
await check("Ideas imports both tabs of the workbook", async () => {
  await page.locator('input[aria-label="Choose an Ideas tracker file"]').setInputFiles(IDEAS);
  await page.locator(".dialog", { hasText: "Import ideas" }).waitFor();
  const t = await page.locator(".dialog").innerText();
  if (!/new on Inbound/.test(t)) throw new Error(t.slice(0, 200));
  console.log("      ", t.split("\n").find((l) => /Found/.test(l)));
  await page.locator(".dialog button.primary").click();
  await page.locator(".ideas-grid tbody tr").first().waitFor();
});
await check("a future date is flagged", async () => { if (!(await page.locator(".ig-cell.warn").count())) throw new Error("no warning"); });
await page.screenshot({ path: "shots/ideas.png" });
await check("cells edit in place", async () => {
  const row = page.locator(".ideas-grid tbody tr").first();
  await row.locator("td").nth(5).locator(".ig-cell").click();
  await page.locator(".ig-input").fill("Retail tech / SaaS");
  await page.keyboard.press("Enter");
  await row.locator(".ig-cell", { hasText: "Retail tech / SaaS" }).waitFor();
});
await check("Move to pipeline creates the deal", async () => {
  await page.locator(".ideas-grid tbody tr").first().locator("button", { hasText: "Pipeline" }).click();
  await page.locator(".ideas-grid tbody tr").first().locator(".btn.soft").waitFor();
});
await check("Pass needs a reason", async () => {
  const row = page.locator(".ideas-grid tbody tr").nth(2);
  await row.locator(".more-btn, button[aria-label^='Actions for']").click();
  await page.getByText("Pass…").click();
  const btn = page.locator(".dialog .btn.danger.solid");
  if (!(await btn.isDisabled())) throw new Error("enabled without reason");
  await page.locator(".dialog .chip", { hasText: "Too early" }).click();
  await btn.click();
  await page.locator(".ideas-grid tr.passed").first().waitFor();
});
await check("Mails tab shows its own columns", async () => {
  await page.locator(".seg button", { hasText: /^Mails/ }).click();
  await page.locator(".ideas-grid th", { hasText: "LinkedIn" }).waitFor();
});

// Action items
await nav("Action items");
await check("assign an action item to Kevin", async () => {
  await page.locator("#rm-new").fill("Send the Kiranaflow MIS to the team tomorrow 5pm");
  await page.locator('select[aria-label="Assign to"]').selectOption({ label: "Assign to Kevin" });
  await page.locator(".rm-add button[type=submit]").click();
  await page.locator(".rm-scope button", { hasText: "Assigned by me" }).click();
  await page.locator(".rm-assignee", { hasText: "Kevin" }).waitFor();
});
await page.screenshot({ path: "shots/action-items.png" });
await check("Remind nudges the assignee", async () => {
  await page.locator(".rm-row button[aria-label^='Reminder actions']").first().click();
  await page.getByText("Remind Kevin now").click();
  await page.locator(".rm-nudged").first().waitFor();
});

// IC
await nav("IC");
await check("move a deal to IC and vote", async () => {
  await page.locator('select[aria-label="Deal to move to IC"]').selectOption({ index: 1 });
  await page.locator("button", { hasText: "Move to IC" }).click();
  await page.locator(".ic-tile").first().click();
  await page.locator(".dialog .ic-vote-btns").waitFor();
  await page.locator(".ic-vote-btns .chip", { hasText: "Invest" }).first().click();
  await page.locator(".ic-voter", { hasText: "Arham" }).first().waitFor();
});
await check("comment with an @mention", async () => {
  const box = page.locator('.dialog textarea[aria-label="Add a comment"]').first();
  await box.fill("Looks good. @Kev");
  await page.locator(".mention-pop button", { hasText: "Kevin" }).click();
  await box.press("End"); await box.type("can you check the cap table?");
  await box.press("Enter");
  await page.locator(".comment .mention", { hasText: "@Kevin" }).first().waitFor();
});
await page.screenshot({ path: "shots/ic-open.png" });
await page.keyboard.press("Escape");
await page.screenshot({ path: "shots/ic.png" });

// Private work: Arham logs a call; Kevin must not see it.
await check("Arham writes a private note and a shared one", async () => {
  await nav("Notes");
  await page.locator('input[aria-label="Note title"]').fill("Privatecorp Labs thoughts");
  await page.locator('textarea[aria-label="New note"]').fill("Only for me");
  await page.locator("button", { hasText: "Add note" }).click();
  await page.locator(".ncard", { hasText: "Privatecorp Labs thoughts" }).waitFor();
  await page.locator('input[aria-label="Note title"]').fill("Team agenda for Monday");
  await page.locator('textarea[aria-label="New note"]').fill("Shared");
  await page.locator("button", { hasText: "Add note" }).click();
  await page.locator(".ncard", { hasText: "Team agenda for Monday" }).click();
  await page.locator('button[aria-label="Share with team"]').click();
  await page.keyboard.press("Escape"); await page.waitForTimeout(500);
});
// Sourcing filters and column delete
await check("sourcing filters by startup name and sector, and a column can be deleted", async () => {
  await nav("Sourcing");
  await page.locator('input[aria-label="Filter by startup name"]').fill("brew");
  const n1 = await page.locator(".src-grid tbody tr").count();
  if (n1 < 1 || n1 > 6) throw new Error("name filter rows " + n1);
  await page.locator('input[aria-label="Filter by startup name"]').fill("");
  await page.locator(".src-sector > button").click();
  await page.locator(".src-sector-list label", { hasText: "Fintech" }).click();
  await page.keyboard.press("Escape"); await page.locator("h1").click();
  const cells = await page.locator(".src-grid tbody tr td:nth-child(5)").allInnerTexts();
  if (!cells.length || cells.some((c) => !/fintech/i.test(c))) throw new Error("sector filter: " + cells.slice(0, 3));
  await page.locator(".src-sector > button").click(); await page.locator(".src-sector-pop button", { hasText: "Clear" }).click(); await page.locator("h1").click();
  await page.locator('button[aria-label="Sheet settings"]').click();
  await page.locator('button[aria-label="Delete column Column K"]').click();
  await page.locator(".dialog button", { hasText: "Done" }).click();
  if (await page.locator(".src-grid th", { hasText: "Column K" }).count()) throw new Error("column still there");
});

// Kevin's view
await signOut();
await check("Kevin signs in and sees his notifications", async () => {
  await signIn("Kevin", "kevin123", true);
  await nav("Today");
  await page.locator(".digest", { hasText: "logged by teammates" }).waitFor();
  await page.locator(".bell-dot").waitFor();
  await page.locator(".bell-btn").click();
  const t = await page.locator(".bell-panel").innerText();
  for (const s of ["gave you an action item", "reminded you", "mentioned you"]) if (!t.includes(s)) throw new Error(`missing "${s}": ${t.slice(0, 300)}`);
});
await page.screenshot({ path: "shots/kevin-bell.png" });
await page.keyboard.press("Escape");
await check("votes stay hidden until Kevin votes", async () => {
  await nav("IC");
  await page.locator(".ic-tile").first().click();
  await page.locator(".dialog .ic-vote-btns").waitFor();
  if (await page.locator(".ic-voter").count()) throw new Error("votes visible");
  await page.locator(".ic-vote-btns .chip", { hasText: "Need more" }).first().click();
  await page.locator(".ic-voter", { hasText: "Arham" }).first().waitFor();
});
await page.keyboard.press("Escape");
await check("Kevin's action item is on his Mine tab", async () => {
  await nav("Action items");
  await page.locator(".rm-row", { hasText: "Kiranaflow MIS" }).waitFor();
  await page.locator(".rm-from", { hasText: "Arham" }).waitFor();
});
await check("Kevin sees the shared note but not Arham's private one", async () => {
  await nav("Notes"); await page.waitForTimeout(400);
  await page.locator(".ncard", { hasText: "Team agenda for Monday" }).waitFor();
  if (await page.locator(".ncard", { hasText: "Privatecorp Labs thoughts" }).count()) throw new Error("private note visible to Kevin");
});
await check("Team page shows everyone", async () => { await nav("Team"); const n = await page.locator(".team-card").count(); if (n !== 3) throw new Error(`${n} cards`); if (await page.locator(".team-card", { hasText: /Raunak|Hargun/ }).count()) throw new Error("former members shown"); });
await check("Kevin sees Arham's claim and logging the same startup alerts both", async () => {
  await nav("Sourcing");
  await page.locator('input[aria-label="Check a company"]').fill("Zentrova Robotics");
  await page.locator(".src-verdict.claim", { hasText: "Arham" }).waitFor();
  await page.locator('input[aria-label="Check a company"]').fill("");
  await page.locator(".src-tabs button", { hasText: "Outbound" }).first().click();
  await page.locator("button", { hasText: "Log outbound" }).click();
  const d = page.locator(".dialog");
  await d.locator(".field", { hasText: "Startup Name" }).first().locator("input").fill("Zentrova Robotics");
  await d.locator("button", { hasText: "Log anyway" }).click();
  await page.waitForTimeout(300);
});
await page.screenshot({ path: "shots/team.png" });
await signOut();
await check("wrong password is refused", async () => {
  await page.locator(".signin-person", { hasText: "Arham" }).click();
  await page.locator("input[type=password]").fill("nope");
  await page.locator("form button.primary").click();
  await page.locator(".err-text").waitFor();
  await page.locator("input[type=password]").fill("secret123");
  await page.locator("form button.primary").click();
  await page.locator(".sidebar").waitFor();
});
await check("Arham is told Kevin logged the same startup", async () => {
  await page.locator(".bell-btn").click();
  await page.locator(".bell-panel", { hasText: "also logged Zentrova Robotics" }).waitFor();
  await page.keyboard.press("Escape");
});

// Evaluations summary
await nav("Evaluations");
await check("evaluation sheet has a Summary view", async () => {
  await page.locator("button", { hasText: /New evaluation|Start/ }).first().click();
  await page.locator("#ne-co").fill("Kiranaflow");
  await page.locator(".dialog button.primary").click();
  await page.locator(".ev-bar").waitFor();
  await page.locator(".ev-view button", { hasText: "Summary" }).click();
  await page.locator(".evs-missing", { hasText: "Still to ask" }).waitFor();
});
await page.screenshot({ path: "shots/eval-summary.png" });

await check("IC members: add one and type their email", async () => {
  await nav("IC members");
  await page.locator("button", { hasText: "Add IC member" }).first().click();
  await page.locator(".ig-input").fill("Meera Kapoor"); await page.keyboard.press("Enter");
  const row = page.locator("tr", { hasText: "Meera Kapoor" });
  await row.locator("td").nth(3).locator(".ig-cell").click();
  await page.locator(".ig-input").fill("meera@example.com"); await page.keyboard.press("Enter");
  await row.locator(".ig-cell", { hasText: "meera@example.com" }).waitFor();
});
await check("IC members: type a deal name into Deals sent", async () => {
  const row = page.locator("tr", { hasText: "Meera Kapoor" });
  const inp = row.locator('input[aria-label="Add a deal sent"]');
  await inp.fill("kirana");
  await page.locator(".ds-pop button", { hasText: "Kiranaflow" }).click();
  await row.locator(".ds-chip", { hasText: "Kiranaflow" }).waitFor();
  await page.screenshot({ path: "shots/deals-sent.png" });
  await row.locator('button[aria-label="Remove Kiranaflow"]').click();
  await page.waitForTimeout(300);
  if (await row.locator(".ds-chip", { hasText: "Kiranaflow" }).count()) throw new Error("not removed");
});
await check("IC: log outreach to an IC member and download the IC pack", async () => {
  await nav("IC");
  await page.locator(".ic-tile").first().click();
  await page.locator('.dialog select[aria-label="IC member"]').selectOption({ label: "Meera Kapoor" });
  await page.locator(".dialog .ic-out button", { hasText: "Sent" }).click();
  await page.locator(".dialog .ic-out-row", { hasText: "Meera Kapoor" }).waitFor();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(".dialog button", { hasText: "IC pack" }).click()]);
  if (!/IC pack/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
  const html = readFileSync(await dl.path(), "utf8");
  if (!html.includes("Due diligence") || !html.includes("Looks good")) throw new Error("pack missing sections");
  await page.keyboard.press("Escape");
  await nav("IC members");
  await page.locator("tr", { hasText: "Meera Kapoor" }).locator(".icm-sent", { hasText: "1 sent" }).waitFor();
});
await check("sidebar sections collapse", async () => {
  await page.locator(".nav-group-btn", { hasText: "Reports" }).click();
  if (await page.locator(".sidebar .nav-item", { hasText: /^Map/ }).count()) throw new Error("Reports still open");
  await page.locator(".nav-group-btn", { hasText: "Reports" }).click();
  await page.locator(".sidebar .nav-item", { hasText: /^Map/ }).waitFor();
});
await check("Daily Log uses the full width without a calendar", async () => {
  await nav("Daily Log");
  const w = await page.locator(".log-main").evaluate((el) => el.getBoundingClientRect().width);
  const c = await page.locator(".content").evaluate((el) => el.getBoundingClientRect().width);
  if (w < c * 0.8) throw new Error(`log ${w} of ${c}`);
});

// Every page opens without errors
for (const p of ["Sourcing", "Weekly meeting", "Team feed", "Funnel", "Today", "Pipeline", "Focus", "Daily Log", "Calendar", "Follow-ups", "Notes", "Templates", "Files", "Companies", "Founders", "IC members", "Outreach Sheet", "Activity", "Reports", "Map", "Settings"]) {
  await check(`${p} opens`, async () => { await nav(p); await page.locator(".content").waitFor(); await page.waitForTimeout(200); });
}
await nav("Map"); await page.waitForTimeout(600); await page.screenshot({ path: "shots/map.png" });
await nav("Today"); await page.screenshot({ path: "shots/today.png" });
await nav("Pipeline"); await page.screenshot({ path: "shots/pipeline.png" });
await check("company page has a Comments tab with the IC comment", async () => {
  await nav("Companies");
  await page.locator(".content").getByText("Kiranaflow", { exact: true }).first().click();
  if (!(await page.locator(".co-tabs").count())) await page.locator("button", { hasText: /^Open/ }).first().click();
  await page.locator(".co-tabs button", { hasText: "Comments" }).click();
  await page.locator(".comment").first().waitFor();
});
await check("deal owner, whose move, follow and hand over", async () => {
  await page.locator('select[aria-label="Deal owner"]').selectOption({ label: "Arham (me)" });
  await page.locator('.dt-seg button', { hasText: "Waiting on founder" }).click();
  await page.locator("button", { hasText: /^Follow$/ }).click();
  await page.locator("button", { hasText: "Following" }).waitFor().catch(async (e) => { await page.screenshot({ path: "shots/fail-follow.png" }); throw e; });
  await nav("Today");
  await page.locator(".mydeals", { hasText: "Kiranaflow" }).waitFor().catch(async (e) => { await page.screenshot({ path: "shots/fail-mydeals.png" }); throw e; });
  await nav("Companies");
  await page.locator(".content").getByText("Kiranaflow", { exact: true }).first().click();
  if (!(await page.locator(".co-tabs").count())) await page.locator("button", { hasText: /^Open/ }).first().click();
  await page.locator("button", { hasText: "Hand over" }).click();
  await page.locator(".dialog select").selectOption({ label: "Reshma" });
  await page.locator(".dialog textarea").fill("Waiting on MIS");
  await page.locator(".dialog button.primary", { hasText: "Hand over" }).click();
  if ((await page.locator('select[aria-label="Deal owner"]').inputValue()) === "") throw new Error("no owner");
  await page.locator(".co-tabs button", { hasText: "Comments" }).click();
  await page.locator(".comment", { hasText: "Handed over to" }).waitFor();
});
await check("journey: move the deal by tapping a step, set the IC date", async () => {
  await page.locator(".co-tabs button", { hasText: "Overview" }).click();
  await page.locator(".jr-step", { hasText: "Term sheet" }).locator(".jr-dot-btn").click();
  await page.locator(".jr-step.on", { hasText: "Term sheet" }).waitFor();
  await page.locator(".jr-step", { hasText: "IC" }).locator(".jr-dot-btn").first().click();
  await page.locator(".jr-step.on", { hasText: "IC" }).waitFor();
  await page.locator('input[aria-label="IC date"]').fill("2026-12-10");
  await page.waitForTimeout(300);
  if ((await page.locator('input[aria-label="IC date"]').inputValue()) !== "2026-12-10") throw new Error("IC date not kept");
  await page.screenshot({ path: "shots/journey.png" });
});
await check("weekly meeting, team feed and funnel have content", async () => {
  await nav("Weekly meeting"); await page.locator(".wk-kpis, .wk-kpi").first().waitFor();
  await nav("Team feed"); if (!(await page.locator(".tf-item, .tf-row").count())) throw new Error("empty feed");
  await nav("Funnel"); await page.locator(".fn-step, .fn-steps").first().waitFor();
  await page.locator(".hm, .hm-grid").first().waitFor();
  await page.screenshot({ path: "shots/funnel.png" });
});

// Phone
await page.setViewportSize({ width: 390, height: 844 });
await nav("Today").catch(() => undefined);
await page.goto("http://localhost:4181/#ideas"); await page.reload(); await page.waitForTimeout(1200);
await page.screenshot({ path: "shots/phone-ideas.png" });
await page.goto("http://localhost:4181/#ic"); await page.reload(); await page.waitForTimeout(1200);
await page.screenshot({ path: "shots/phone-ic.png" });

await check("no errors in the console", async () => { const real = errors.filter((e) => !/favicon|ERR_|Failed to load resource/.test(e)); if (real.length) throw new Error(real.slice(0, 3).join(" | ")); });
console.log(`\n${pass} of ${pass + fail} checks passed`);
await browser.close(); server.close();
process.exit(fail ? 1 : 0);
