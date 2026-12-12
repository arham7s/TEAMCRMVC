import { PersonDot } from "./team/Person";
import { evalProgress } from "./domain/evaluation";
import { readReminder, registerSW, useLogReminder } from "./logic/reminder";
import { openPreview, previewKind } from "./logic/decks";
import { noteTitleOf } from "./logic/notes";
import { PreviewHost } from "./ui/preview/PreviewHost";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataProvider, UIProvider, useData, useUI, type Page, type Route } from "./state/AppState";
import type { EntryKind, ThemePref } from "./domain/types";
import { loggingConsistency, pendingFollowups, recentCompanies, search, type SearchHit } from "./logic/selectors";
import { addDays, todayISO, formatDate, formatDayMonth } from "./lib/dates";
import { Icon } from "./ui/Icon";
import { CompanyAvatar, KIND_ICON, useEscape } from "./ui/primitives";
import lotus from "./assets/lotus.png";
import { IS_WEB } from "./data/web";
import { databaseMismatch, envBanner } from "./data/env";
import { SyncBadge } from "./ui/SyncBadge";
import { DayPicker } from "./ui/DayPicker";
import { WebAuthGate } from "./ui/WebAuthGate";
import { useAccount } from "./state/account";
import { DashboardPage } from "./pages/Dashboard";
import { BrainDump } from "./ui/BrainDump";
import { QuickAddModal, QuickCallSheet, WeeklyDigest, parseCapture, type Captured } from "./ui/QuickCapture";
import { founderDirectory } from "./logic/deals";
import { DraftDayModal } from "./ui/DraftDay";
import { EmailFollowupModal } from "./ui/EmailFollowup";
import { useReminderAlerts } from "./ui/ReminderBits";
import { dueNow } from "./logic/reminders";
import { FocusPage, focusCount } from "./pages/Focus";
import { stageOf } from "./domain/pipeline";
import { companyStats } from "./logic/selectors";
import { applyPalette, paletteById, type PaletteMode } from "./theme/palettes";
import { TeamGate, useTeam } from "./team/TeamGate";
import { NotificationBell } from "./team/Notifications";
import { readLocalTheme, writeLocalTheme } from "./team/localTheme";

/* CHANGED: pages load on demand (smaller first load), then the rest are fetched while idle so
   every page opens instantly — and still opens if the connection drops later. */
const EvaluationPage = lazy(() => import("./pages/Evaluations").then((m) => ({ default: m.EvaluationPage })));
const EvaluationsPage = lazy(() => import("./pages/Evaluations").then((m) => ({ default: m.EvaluationsPage })));
const DailyLogPage = lazy(() => import("./pages/DailyLog").then((m) => ({ default: m.DailyLogPage })));
const CompaniesPage = lazy(() => import("./pages/Companies").then((m) => ({ default: m.CompaniesPage })));
const CompanyDetailPage = lazy(() => import("./pages/Companies").then((m) => ({ default: m.CompanyDetailPage })));
const PipelinePage = lazy(() => import("./pages/Pipeline").then((m) => ({ default: m.PipelinePage })));
const NotesPage = lazy(() => import("./pages/Notes").then((m) => ({ default: m.NotesPage })));
const FilesPage = lazy(() => import("./pages/Files").then((m) => ({ default: m.FilesPage })));
const FollowupsPage = lazy(() => import("./pages/Followups").then((m) => ({ default: m.FollowupsPage })));
const MapPage = lazy(() => import("./pages/MapPage").then((m) => ({ default: m.MapPage })));
const FoundersPage = lazy(() => import("./pages/Founders").then((m) => ({ default: m.FoundersPage })));
const TemplatesPage = lazy(() => import("./pages/Templates").then((m) => ({ default: m.TemplatesPage })));
const RemindersPage = lazy(() => import("./pages/Reminders").then((m) => ({ default: m.RemindersPage })));
const OutreachSheetPage = lazy(() => import("./pages/OutreachSheet").then((m) => ({ default: m.OutreachSheetPage })));
const CalendarPage = lazy(() => import("./pages/Calendar").then((m) => ({ default: m.CalendarPage })));
const ActivityPage = lazy(() => import("./pages/Activity").then((m) => ({ default: m.ActivityPage })));
const AnalyticsPage = lazy(() => import("./pages/Analytics").then((m) => ({ default: m.AnalyticsPage })));
const MonthlySummaryPage = lazy(() => import("./pages/Summaries").then((m) => ({ default: m.MonthlySummaryPage })));
const WeeklySummaryPage = lazy(() => import("./pages/Summaries").then((m) => ({ default: m.WeeklySummaryPage })));
const ExportPage = lazy(() => import("./pages/ExportPage").then((m) => ({ default: m.ExportPage })));
const WeeklyTeamPage = lazy(() => import("./team/TeamPages").then((m) => ({ default: m.WeeklyTeamPage })));
const TeamFeedPage = lazy(() => import("./team/TeamPages").then((m) => ({ default: m.TeamFeedPage })));
const FunnelPage = lazy(() => import("./team/TeamPages").then((m) => ({ default: m.FunnelPage })));
const ICMembersPage = lazy(() => import("./team/ICMembersPage").then((m) => ({ default: m.ICMembersPage })));
const SourcingPage = lazy(() => import("./team/SourcingPage").then((m) => ({ default: m.SourcingPage })));
const IdeasPage = lazy(() => import("./team/IdeasPage").then((m) => ({ default: m.IdeasPage })));
const ICPage = lazy(() => import("./team/ICPage").then((m) => ({ default: m.ICPage })));
const TeamPage = lazy(() => import("./team/TeamPage").then((m) => ({ default: m.TeamPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const PAGE_MODULES = [() => import("./team/SourcingPage"), () => import("./team/IdeasPage"), () => import("./team/ICPage"), () => import("./team/TeamPage"), () => import("./pages/Templates"), () => import("./pages/Reminders"), () => import("./pages/Evaluations"), () => import("./pages/DailyLog"), () => import("./pages/Companies"), () => import("./pages/Founders"), () => import("./pages/MapPage"), () => import("./pages/Pipeline"), () => import("./pages/Notes"), () => import("./pages/Files"), () => import("./pages/Followups"), () => import("./pages/OutreachSheet"), () => import("./pages/Calendar"), () => import("./pages/Activity"), () => import("./pages/Analytics"), () => import("./pages/Summaries"), () => import("./pages/SettingsPage")];
function prefetchPages() {
  const run = () => PAGE_MODULES.forEach((load, i) => setTimeout(() => void load().catch(() => undefined), i * 120));
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 2500);
}

/* ------------------------------------------------------------- theme */
// CHANGED: mode (system/light/dark) picks light or dark; the colour theme for that mode is then applied.
const hostTheme = typeof document !== "undefined" ? document.documentElement.getAttribute("data-theme") : null;
type ThemeChoice = { theme: ThemePref; lightTheme?: string; darkTheme?: string };
function resolvedMode(t: ThemePref): PaletteMode {
  if (t !== "system") return t;
  if (hostTheme === "light" || hostTheme === "dark") return hostTheme;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function applyTheme(c: ThemeChoice) {
  const el = document.documentElement;
  if (c.theme === "system") { hostTheme ? el.setAttribute("data-theme", hostTheme) : el.removeAttribute("data-theme"); }
  else el.setAttribute("data-theme", c.theme);
  const mode = resolvedMode(c.theme);
  applyPalette(paletteById(mode === "light" ? c.lightTheme : c.darkTheme, mode));
}
try {
  const raw = localStorage.getItem("dealdesk.theme");
  if (raw) applyTheme(raw.startsWith("{") ? (JSON.parse(raw) as ThemeChoice) : { theme: raw as ThemePref });
} catch { /* ignore */ }

/* -------------------------------------------------------------- nav */
// CHANGED (Deal Desk): team sections first — Ideas tracker, Pipeline, IC, Action items.
const NAV: { page: Page; label: string; icon: string; group?: string }[] = [
  { page: "dashboard", label: "Today", icon: "dashboard", group: "Deal desk" },
  { page: "sourcing", label: "Sourcing", icon: "search" },
  { page: "ideas", label: "Ideas", icon: "star" },
  { page: "pipeline", label: "Pipeline", icon: "pipeline" },
  { page: "ic", label: "IC", icon: "ics" },
  { page: "reminders", label: "Action items", icon: "bell" },
  { page: "evals", label: "Evaluations", icon: "clipboard" },
  { page: "dashboard", label: "", icon: "", group: "Workspace" },
  { page: "focus", label: "Focus", icon: "target" },
  { page: "log", label: "Daily Log", icon: "log" },
  { page: "calendar", label: "Calendar", icon: "calendar" },
  { page: "followups", label: "Follow-ups", icon: "followup" },
  { page: "notes", label: "Notes", icon: "edit" },
  { page: "templates", label: "Templates", icon: "sheet" },
  { page: "files", label: "Files", icon: "folder" },
  { page: "companies", label: "Companies", icon: "building", group: "Records" },
  { page: "founders", label: "Founders", icon: "user" },
  { page: "icmembers", label: "IC members", icon: "ics" },
  { page: "prospects", label: "Outreach Sheet", icon: "sheet" },
  { page: "activity", label: "Activity", icon: "activity" },
  // CHANGED: one Reports item (Week / Month / Analytics tabs inside); Export lives in Settings.
  { page: "weekly", label: "Reports", icon: "chart", group: "Reports" },
  { page: "map", label: "Map", icon: "target" },
  { page: "weekly-team", label: "Weekly meeting", icon: "weekly" },
  { page: "teamfeed", label: "Team feed", icon: "activity" },
  { page: "funnel", label: "Funnel", icon: "chart" },
  { page: "team", label: "Team", icon: "user" },
  { page: "settings", label: "Settings", icon: "settings" },
];
/** Pages that light up a nav item other than their own. */
const NAV_ALIAS: Partial<Record<Page, Page>> = { eval: "evals", company: "companies", monthly: "weekly", analytics: "weekly", export: "settings" };
/** Search-only pages (not in the sidebar any more). */
const EXTRA_PAGES: { page: Page; label: string; icon: string }[] = [
  { page: "weekly", label: "Weekly Summary", icon: "weekly" }, { page: "monthly", label: "Monthly Summary", icon: "monthly" },
  { page: "analytics", label: "Analytics", icon: "chart" }, { page: "export", label: "Export & backup", icon: "download" },
];

export default function App() {
  const mismatch = databaseMismatch(IS_WEB);
  if (mismatch) return <div className="loading-screen" style={{ padding: 16 }}><div className="card card-pad" style={{ maxWidth: 520 }}><h2>Wrong database for this build</h2><p className="muted" style={{ marginTop: 8 }}>{mismatch}</p><p className="faint" style={{ marginTop: 8, fontSize: 12.5 }}>The app stopped before loading anything, so no data was read or written.</p></div></div>;
  if (IS_WEB) return <WebAuthGate>{(uid) => <DataProvider key={uid} uid={uid}><Gate /></DataProvider>}</WebAuthGate>;
  return (
    <DataProvider>
      <Gate />
    </DataProvider>
  );
}

const SCHEMA_VERSION = 2;
function Gate() {
  const { status, error, data, saveSettings } = useData();
  // Stamp the data layout version once, so later changes can upgrade old data safely.
  useEffect(() => { if (status === "ready" && data.settings.schemaVersion !== SCHEMA_VERSION) void saveSettings({ ...data.settings, schemaVersion: SCHEMA_VERSION }); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (status !== "ready") return;
    // CHANGED (Deal Desk): each person's theme is kept on their own device; the shared setting is the team default.
    const c: ThemeChoice = readLocalTheme() ?? { theme: data.settings.theme, lightTheme: data.settings.lightTheme, darkTheme: data.settings.darkTheme };
    applyTheme(c);
    // Follow the device when it switches between light and dark.
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (c.theme !== "system" || !mq) return;
    const on = () => applyTheme(c);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [status, data.settings.theme, data.settings.lightTheme, data.settings.darkTheme]);
  if (status === "loading") return <div className="loading-screen"><div style={{ display: "grid", justifyItems: "center", gap: 12 }}><img src={lotus} alt="" /><span>Loading Deal Desk…</span></div></div>;
  if (status === "error") return <div className="loading-screen"><div className="card card-pad" style={{ maxWidth: 420 }}><h2>Couldn’t load your data</h2><p className="muted" style={{ marginTop: 6 }}>{error}</p><button className="btn primary" style={{ marginTop: 14 }} onClick={() => location.reload()}>Try again</button></div></div>;
  return (
    <TeamGate>
      <UIProvider defaultPage={data.settings.defaultView === "log" ? "log" : "dashboard"}>
        <Shell />
      </UIProvider>
    </TeamGate>
  );
}

function Shell() {
  const { data } = useData();
  const ui = useUI();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [dumpOpen, setDumpOpen] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  // CHANGED: quick add (bookmarklet / ⌘K), phone call sheet, weekly digest.
  const [capture, setCapture] = useState<Captured | null>(() => {
    try { const p = new URLSearchParams(window.location.search); if (p.get("add")) { const c = parseCapture(p); window.history.replaceState(null, "", window.location.pathname + window.location.hash); return c; } } catch { /* ignore */ }
    return null;
  });
  const [callOpen, setCallOpen] = useState(() => { try { const q = new URLSearchParams(window.location.search).get("quick") === "call"; if (q) window.history.replaceState(null, "", window.location.pathname + window.location.hash); return q; } catch { return false; } });
  const [digestOpen, setDigestOpen] = useState(false);
  useEffect(() => {
    const qa = (e: Event) => setCapture({ name: (e as CustomEvent<{ name?: string }>).detail?.name ?? "" });
    const dg = () => setDigestOpen(true);
    window.addEventListener("vcworklog:quickadd", qa);
    window.addEventListener("vcworklog:digest", dg);
    return () => { window.removeEventListener("vcworklog:quickadd", qa); window.removeEventListener("vcworklog:digest", dg); };
  }, []);
  useEffect(() => {
    const fn = () => setDumpOpen(true);
    const dd = () => setDraftOpen(true);
    const em = () => setEmailOpen(true);
    window.addEventListener("vcworklog:braindump", fn);
    window.addEventListener("vcworklog:draftday", dd);
    window.addEventListener("vcworklog:emailfu", em);
    return () => { window.removeEventListener("vcworklog:braindump", fn); window.removeEventListener("vcworklog:draftday", dd); window.removeEventListener("vcworklog:emailfu", em); };
  }, []);
  // CHANGED: "log your day" reminder — opens the drafted log (calendar + evaluations), not a blank page.
  const remind = useCallback(() => ui.toast("Your log for today is drafted", { action: { label: "Review draft", run: () => setDraftOpen(true) }, ms: 15000 }), [ui]);
  useLogReminder(data, remind);
  useReminderAlerts();
  const remindersDue = dueNow(data).length;
  useEffect(() => { if (readReminder().on) void registerSW(); }, []);
  useEffect(() => { prefetchPages(); }, []);
  const pending = pendingFollowups(data).length;
  const consistency = loggingConsistency(data);
  const counts = useMemo(() => {
    const st = companyStats(data);
    const activeDeals = Object.values(st).filter((s) => { const g = stageOf(s.company, s).stage; return g !== "invested" && g !== "passed"; }).length;
    return {
      companies: Object.keys(data.companies).length,
      pipeline: activeDeals,
      focus: focusCount(data),
      notes: Object.values(data.notes ?? {}).filter((n) => !n.done).length,
      files: Object.keys(data.files ?? {}).length,
      evals: Object.keys(data.evals ?? {}).length,
      prospects: Object.values(data.prospects).filter((p) => p.status !== "contacted" && p.status !== "skip").length,
    } as Partial<Record<Page, number>>;
  }, [data]);

  // Return from Google Calendar consent (/api/google/callback redirects with ?calendar=…).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("calendar");
    if (!p) return;
    const msg: Record<string, string> = {
      connected: "Google Calendar connected", cancelled: "Calendar connection cancelled",
      not_allowed: "That Google account isn't allowed for this workspace", error: "Couldn't connect Google Calendar. Try again.",
    };
    ui.toast(msg[p] ?? msg.error);
    try { window.history.replaceState(null, "", window.location.pathname + window.location.hash); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 4);
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);

  // Global shortcuts: Cmd/Ctrl+K search, N new activity.
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ui.setPaletteOpen(true); return; }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "n" && !document.querySelector(".overlay")) { e.preventDefault(); ui.setNewActivityOpen(true); }
      if (!typing && e.key === "/" && !document.querySelector(".overlay")) { e.preventDefault(); ui.setPaletteOpen(true); }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "p" && !document.querySelector(".overlay")) { e.preventDefault(); ui.navigate({ page: "pipeline" }); }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "b" && !document.querySelector(".overlay")) { e.preventDefault(); setDumpOpen(true); }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [ui]);

  const go = (r: Route) => { setMenuOpen(false); ui.navigate(r); };
  const active = NAV_ALIAS[ui.route.page] ?? ui.route.page;
  // CHANGED: icon-only sidebar, remembered on this device.
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("dealdesk.navCollapsed") === "1"; } catch { return false; } });
  const [closedGroups, setClosedGroups] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("dealdesk.navGroups") ?? "[]") as string[]; } catch { return []; } });
  const toggleGroup = (g: string) => setClosedGroups((cur) => { const next = cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]; try { localStorage.setItem("dealdesk.navGroups", JSON.stringify(next)); } catch { /* ignore */ } return next; });
  const toggleCollapsed = () => setCollapsed((v) => { try { localStorage.setItem("dealdesk.navCollapsed", v ? "0" : "1"); } catch { /* ignore */ } return !v; });

  return (
    <div className={`shell ${envBanner(IS_WEB) ? "has-env-banner" : ""} ${collapsed ? "nav-collapsed" : ""}`}>
      {envBanner(IS_WEB) && <div className="env-banner">{envBanner(IS_WEB)}</div>}
      <aside className={`sidebar ${menuOpen ? "open" : ""}`} aria-label="Main navigation">
        <div className="brand">
          <img src={lotus} alt="" />
          <div className="brand-text"><div className="brand-name">VCats Deal Desk</div><div className="brand-sub">Venture Catalysts</div></div>
          <button className="icon-btn collapse-btn desktop-only" onClick={toggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}><Icon name={collapsed ? "right" : "left"} size={15} /></button>
        </div>
        <nav className="nav">
          {/* CHANGED (Deal Desk): each section can be collapsed (remembered on this device); the open page stays visible. */}
          {(() => { let g = ""; return NAV.map((n, i) => {
            if (n.group) g = n.group;
            const shut = !collapsed && closedGroups.includes(g) && active !== n.page;
            return (
            <div key={n.page + i}>
              {n.group && (collapsed ? <div className="nav-group-label">{n.group}</div> : (
                <button className="nav-group-label nav-group-btn" aria-expanded={!closedGroups.includes(n.group)} onClick={() => toggleGroup(n.group!)}>
                  {n.group}<Icon name={closedGroups.includes(n.group) ? "right" : "down"} size={12} />
                </button>
              ))}
              {n.label && !shut && <button className={`nav-item ${active === n.page ? "active" : ""}`} aria-current={active === n.page ? "page" : undefined} title={collapsed ? n.label : undefined}
                onClick={() => go({ page: n.page, date: n.page === "log" ? todayISO() : undefined })}>
                <Icon name={n.icon} size={16} /><span className="nav-label">{n.label}</span>
                {n.page === "followups" && pending > 0 && <span className="badge brand">{pending}</span>}
                {n.page === "reminders" && remindersDue > 0 && <span className="badge brand">{remindersDue}</span>}
                {n.page === "focus" ? (counts.focus ? <span className="badge brand">{counts.focus}</span> : null)
                  : counts[n.page] !== undefined && n.page !== "followups" && <span className="nav-count num">{counts[n.page]}</span>}
              </button>}
            </div>
            ); }); })()}
        </nav>
        <div className="sidebar-foot">
          {IS_WEB && <SyncBadge />}
          <AccountBadge />
          <div className="consistency" title="Working days documented this month">
            Days logged this month: <b className="num">{consistency.logged} / {consistency.working}</b>
            <div className="consistency-bar"><span style={{ width: `${consistency.working ? Math.min(100, (consistency.logged / consistency.working) * 100) : 0}%` }} /></div>
          </div>
        </div>
      </aside>
      {menuOpen && <div className="sidebar-scrim" onClick={() => setMenuOpen(false)} />}

      <div className="main">
        <header className={`topbar ${scrolled ? "scrolled" : ""}`}>
          <button className="icon-btn mobile-only" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Icon name="menu" size={18} /></button>
          <button className="search-trigger" onClick={() => ui.setPaletteOpen(true)}>
            <Icon name="search" /><span>Search companies, notes, dates…</span><span className="kbd desktop-only">⌘K</span>
          </button>
          <div className="topbar-spacer desktop-only" />
          {ui.route.page !== "log" && ui.route.page !== "dashboard" && <button className="btn primary desktop-only" onClick={() => ui.navigate({ page: "log", date: todayISO() })}><Icon name="log" size={15} />Log today</button>}
          <button className="btn desktop-only" onClick={() => setDumpOpen(true)} title="Brain dump (B)"><Icon name="quick" size={15} />Brain dump<span className="kbd">B</span></button>
          <button className="btn desktop-only" onClick={() => ui.setNewActivityOpen(true)} title="New activity (N)"><Icon name="plus" size={15} />New activity<span className="kbd">N</span></button>
          <NotificationBell />
          <ThemeToggle />
        </header>
        <main className="content">
          <Suspense fallback={<PageLoading />}><PageSwitch /></Suspense>
        </main>
      </div>
      {/* CHANGED: phone tab bar (replaces the floating "Log today" button) */}
      {/* CHANGED (Deal Desk): the same bar on desktop, as a floating dock (hidden on the Daily Log, which has its own save bar). */}
      <nav className={`tabbar mobile-only ${active === "log" ? "" : "dock"} ${collapsed ? "dock-wide" : ""}`} aria-label="Quick navigation">
        {([["dashboard", "Today", "dashboard"], ["log", "Log", "log"]] as const).map(([p, l, i]) => (
          <button key={p} className={`tab ${active === p ? "on" : ""}`} aria-current={active === p ? "page" : undefined} onClick={() => go({ page: p, date: p === "log" ? todayISO() : undefined })}><Icon name={i} size={20} /><span>{l}</span></button>
        ))}
        <button className="tab tab-plus" aria-label="Log a call" onClick={() => setCallOpen(true)}><span><Icon name="plus" size={22} /></span></button>
        {([["companies", "Companies", "building"], ["notes", "Notes", "edit"]] as const).map(([p, l, i]) => (
          <button key={p} className={`tab ${active === p ? "on" : ""}`} aria-current={active === p ? "page" : undefined} onClick={() => go({ page: p })}><Icon name={i} size={20} /><span>{l}</span></button>
        ))}
        <button className={`tab ${menuOpen ? "on" : ""}`} onClick={() => (window.matchMedia("(max-width: 900px)").matches ? setMenuOpen(true) : ui.setPaletteOpen(true))}><Icon name="menu" size={20} /><span>More</span></button>
      </nav>
      {ui.paletteOpen && <CommandPalette onClose={() => ui.setPaletteOpen(false)} />}
      {ui.newActivityOpen && <NewActivityMenu onClose={() => ui.setNewActivityOpen(false)} />}
      {dumpOpen && <BrainDump onClose={() => setDumpOpen(false)} />}
      {capture && <QuickAddModal initial={capture} onClose={() => setCapture(null)} />}
      {callOpen && <QuickCallSheet onClose={() => setCallOpen(false)} onMore={() => { setCallOpen(false); ui.setNewActivityOpen(true); }} />}
      {digestOpen && <WeeklyDigest onClose={() => setDigestOpen(false)} />}
      {draftOpen && <DraftDayModal onClose={() => setDraftOpen(false)} />}
      {emailOpen && <EmailFollowupModal onClose={() => setEmailOpen(false)} />}
      <PreviewHost />
    </div>
  );
}

function PageLoading() {
  return <div className="page-loading" role="status" aria-label="Loading page"><span className="spinner" /></div>;
}

function PageSwitch() {
  const { route } = useUI();
  switch (route.page) {
    case "dashboard": return <DashboardPage />;
    case "log": return <DailyLogPage key="log" />;
    case "calendar": return <CalendarPage />;
    case "pipeline": return <PipelinePage />;
    case "focus": return <FocusPage />;
    case "notes": return <NotesPage />;
    case "files": return <FilesPage />;
    case "companies": return <CompaniesPage />;
    case "founders": return <FoundersPage />;
    case "map": return <MapPage />;
    case "company": return <CompanyDetailPage key={route.companyId} />;
    case "prospects": return <OutreachSheetPage />;
    case "evals": return <EvaluationsPage />;
    case "eval": return <EvaluationPage key={route.evalId} />;
    case "activity": return <ActivityPage />;
    case "followups": return <FollowupsPage />;
    case "reminders": return <RemindersPage />;
    case "templates": return <TemplatesPage />;
    case "analytics": return <AnalyticsPage />;
    case "weekly": return <WeeklySummaryPage />;
    case "monthly": return <MonthlySummaryPage />;
    case "export": return <ExportPage />;
    case "settings": return <SettingsPage />;
    case "ideas": return <IdeasPage />;
    case "sourcing": return <SourcingPage />;
    case "icmembers": return <ICMembersPage />;
    case "weekly-team": return <WeeklyTeamPage />;
    case "teamfeed": return <TeamFeedPage />;
    case "funnel": return <FunnelPage />;
    case "ic": return <ICPage />;
    case "team": return <TeamPage />;
  }
}

function ThemeToggle() {
  const { data } = useData();
  const [, setTick] = useState(0);
  const t = readLocalTheme()?.theme ?? data.settings.theme;
  const dark = t === "dark" || (t === "system" && (document.documentElement.getAttribute("data-theme") === "dark" || (!document.documentElement.getAttribute("data-theme") && window.matchMedia?.("(prefers-color-scheme: dark)").matches)));
  return (
    <button className="icon-btn bordered" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title="Theme (change System default in Settings)"
      onClick={() => { const c = { ...(readLocalTheme() ?? { theme: data.settings.theme, lightTheme: data.settings.lightTheme, darkTheme: data.settings.darkTheme }), theme: (dark ? "light" : "dark") as ThemePref }; writeLocalTheme(c); applyTheme(c); setTick((x) => x + 1); }}>
      <Icon name={dark ? "sun" : "moon"} />
    </button>
  );
}

/* ---------------------------------------------------- new activity (N) */
const NEW_OPTIONS: { kind: EntryKind | "followup"; label: string; icon: string }[] = [
  { kind: "calls", label: "Investment Call", icon: "calls" },
  { kind: "ics", label: "IC Meeting", icon: "ics" },
  { kind: "outreach", label: "Company Outreach", icon: "outreach" },
  { kind: "preIc", label: "Pre-IC Note", icon: "preIc" },
  { kind: "postIc", label: "Post-IC Note", icon: "postIc" },
  { kind: "other", label: "Other Work", icon: "other" },
  { kind: "followup", label: "Follow-up", icon: "flag" },
];
function NewActivityMenu({ onClose }: { onClose: () => void }) {
  const ui = useUI();
  const [active, setActive] = useState(0);
  const [day, setDay] = useState(todayISO());
  useEscape(onClose);
  const pick = (i: number) => { onClose(); ui.navigate({ page: "log", date: day, open: NEW_OPTIONS[i].kind }); };
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= NEW_OPTIONS.length) { e.preventDefault(); pick(n - 1); }
      if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % NEW_OPTIONS.length); }
      if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + NEW_OPTIONS.length) % NEW_OPTIONS.length); }
      if (e.key === "Enter") { e.preventDefault(); pick(active); }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  });
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog palette" role="dialog" aria-modal="true" aria-label="New activity" style={{ maxWidth: 420 }}>
        <div className="palette-input"><Icon name="plus" /><b style={{ flex: 1 }}>What did you work on?</b><DayPicker value={day} onChange={setDay} /></div>
        <div className="palette-results">
          {NEW_OPTIONS.map((o, i) => (
            <button key={o.kind} className={`palette-item k-${o.kind === "followup" ? "followup" : o.kind} ${i === active ? "active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => pick(i)}>
              <span className="pi-icon"><Icon name={o.icon} size={15} /></span>
              <span className="t" style={{ flex: 1 }}>{o.label}</span><span className="kbd">{i + 1}</span>
            </button>
          ))}
        </div>
        <div className="palette-foot"><span>1–7 to pick</span><span>↑↓ Enter</span><span>Esc to close</span></div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------- command palette */
type PItem = { key: string; group: string; title: string; sub?: string; icon?: string; kind?: string; company?: string; run: () => void };

function CommandPalette({ onClose }: { onClose: () => void }) {
  const { data, upsertNote, updateFile } = useData();
  const ui = useUI();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  const go = (r: Route) => { onClose(); ui.navigate(r); };

  const items = useMemo<PItem[]>(() => {
    const out: PItem[] = [];
    const ql = q.trim().toLowerCase();
    if (!ql) {
      out.push({ key: "a-log", group: "Quick actions", title: "Log today’s work", icon: "log", run: () => go({ page: "log", date: todayISO() }) });
      out.push({ key: "a-dump", group: "Quick actions", title: "Brain dump today’s notes", icon: "quick", run: () => { onClose(); window.dispatchEvent(new Event("vcworklog:braindump")); } });
      out.push({ key: "a-focus", group: "Quick actions", title: "What should I do next?", icon: "flag", run: () => go({ page: "focus" }) });
      out.push({ key: "a-pipe", group: "Quick actions", title: "Open pipeline board", icon: "pipeline", run: () => go({ page: "pipeline" }) });
      out.push({ key: "a-past", group: "Quick actions", title: "Log a past day (or type a date, e.g. “7 Oct”)", icon: "calendar", run: () => go({ page: "log", date: addDays(todayISO(), -1) }) });
      out.push({ key: "a-fu", group: "Quick actions", title: "Add a follow-up", icon: "flag", run: () => go({ page: "log", date: todayISO(), open: "followup" }) });
      out.push({ key: "a-week", group: "Quick actions", title: "Copy this week’s summary", icon: "weekly", run: () => go({ page: "weekly" }) });
      out.push({ key: "a-eval", group: "Quick actions", title: "Start a call evaluation", icon: "clipboard", run: () => go({ page: "evals" }) });
      out.push({ key: "a-draft", group: "Quick actions", title: "Draft today’s log from my calendar & evaluations", icon: "quick", run: () => { onClose(); window.dispatchEvent(new Event("vcworklog:draftday")); } });
      out.push({ key: "a-add", group: "Quick actions", title: "Add a company to the pipeline", icon: "plus", run: () => { onClose(); window.dispatchEvent(new CustomEvent("vcworklog:quickadd", { detail: { name: "" } })); } });
      out.push({ key: "a-map", group: "Quick actions", title: "Open the map (mind map / graph)", icon: "target", run: () => go({ page: "map" }) });
      out.push({ key: "a-digest", group: "Quick actions", title: "Show my weekly digest", icon: "chart", run: () => { onClose(); window.dispatchEvent(new Event("vcworklog:digest")); } });
      out.push({ key: "a-tpl", group: "Quick actions", title: "Use a template", sub: "Outreach drafts, founder questions, notes", icon: "sheet", run: () => go({ page: "templates" }) });
      out.push({ key: "a-rem", group: "Quick actions", title: "Add a reminder", sub: "e.g. Follow up with Kevin tomorrow 5pm", icon: "bell", run: () => go({ page: "reminders", nonce: Date.now() }) });
      out.push({ key: "a-mail", group: "Quick actions", title: "Follow-up from an email", icon: "mail", run: () => { onClose(); window.dispatchEvent(new Event("vcworklog:emailfu")); } });
      out.push({ key: "a-note", group: "Quick actions", title: "Write a note", icon: "edit", run: () => go({ page: "notes" }) });
      out.push({ key: "a-file", group: "Quick actions", title: "Upload a file or deck", icon: "upload", run: () => go({ page: "files" }) });
      out.push({ key: "a-away", group: "Quick actions", title: "Mark leave or a work trip", icon: "plane", run: () => go({ page: "calendar" }) });
      out.push({ key: "a-tips", group: "Try typing", title: "pin <note words> · move <file> to <folder> · deck <company>", icon: "info", run: () => {} });
      recentCompanies(data, 6).forEach((c) => out.push({ key: "c-" + c.id, group: "Recent companies", title: c.name, sub: c.sector, company: c.name, run: () => go({ page: "company", companyId: c.id }) }));
      return out;
    }
    // CHANGED: commands — "pin …", "move … to …", "deck …"
    const words = (t: string) => t.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (hay: string, w: string[]) => { const h = hay.toLowerCase(); return w.every((x) => h.includes(x)); };
    const pin = ql.match(/^(?:pin|unpin)\s+(.+)$/);
    if (pin) {
      Object.values(data.notes ?? {}).filter((n) => !n.done && has(n.text, words(pin[1]))).slice(0, 8).forEach((n) => out.push({
        key: "pin-" + n.id, group: "Pin a note", title: `${n.pinned ? "Unpin" : "Pin"}: ${noteTitleOf(n)}`, icon: "pin",
        run: () => { onClose(); void upsertNote({ ...n, pinned: !n.pinned, pinnedAt: n.pinned ? "" : new Date().toISOString(), updatedAt: new Date().toISOString() }); ui.toast(n.pinned ? "Note unpinned" : "Note pinned"); },
      }));
    }
    const mv = ql.match(/^move\s+(.+?)\s+to\s+(.+)$/);
    if (mv) {
      const fs = Object.values(data.files ?? {}).filter((f) => has(f.name, words(mv[1]))).slice(0, 5);
      const ds = Object.values(data.folders ?? {}).filter((d) => has(d.name, words(mv[2]))).slice(0, 3);
      for (const f of fs) for (const d of ds) out.push({
        key: `mv-${f.id}-${d.id}`, group: "Move a file", title: `Move “${f.name}” → ${d.name}`, icon: "folder",
        run: () => { onClose(); void updateFile({ ...f, folderId: d.id, updatedAt: new Date().toISOString() }); ui.toast(`Moved to ${d.name}`); },
      });
      if (fs.length && !ds.length) out.push({ key: "mv-none", group: "Move a file", title: `No folder called “${mv[2]}” — create it on the Files page`, icon: "info", run: () => go({ page: "files" }) });
    }
    const deckQ = ql.replace(/^deck\s+/, "");
    if (deckQ) {
      Object.values(data.files ?? {}).filter((f) => f.tag === "deck" && f.companyId && data.companies[f.companyId] && has(data.companies[f.companyId].name, words(deckQ)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter((f, i, arr) => arr.findIndex((x) => x.companyId === f.companyId) === i).slice(0, 4)
        .forEach((f) => out.push({ key: "deck-" + f.id, group: "Pitch decks", title: `${data.companies[f.companyId!].name} pitch deck`, sub: f.name, icon: "sheet", run: () => { onClose(); openPreview(f); } }));
    }
    [...NAV.filter((n) => n.page !== "weekly"), ...EXTRA_PAGES].filter((n) => n.label.toLowerCase().includes(ql)).forEach((n) => out.push({ key: "p-" + n.page, group: "Pages", title: n.label, icon: n.icon, run: () => go({ page: n.page }) }));
    search(data, q).forEach((h: SearchHit, i) => {
      if (h.type === "company") out.push({ key: "c-" + h.id, group: "Companies", title: h.title, sub: h.sub, company: h.title, run: () => go({ page: "company", companyId: h.id }) });
      else if (h.type === "date") out.push({ key: "d-" + h.date, group: "Dates", title: h.title, sub: h.sub, icon: "calendar", run: () => go({ page: "log", date: h.date }) });
      else if (h.type === "event") out.push({ key: "e-" + i + h.event.key, group: "Activities", title: h.title, sub: h.sub, icon: KIND_ICON[h.event.kind], kind: h.event.countKind ?? h.event.kind, run: () => go(h.event.companyId && h.event.kind !== "other" ? { page: "company", companyId: h.event.companyId } : { page: "log", date: h.event.date }) });
      else if (h.type === "prospect") out.push({ key: "pr-" + h.prospect.id, group: "Outreach Sheet", title: h.title, sub: h.sub, company: h.title, run: () => go({ page: "prospects" }) });
      else out.push({ key: "f-" + h.followup.id, group: "Follow-ups", title: h.title, sub: h.sub, icon: "flag", kind: "followup", run: () => go({ page: "followups" }) });
    });
    if (!pin && !mv) {
      const w = words(q);
      Object.values(data.evals ?? {}).filter((e) => has(`${e.companyName} evaluation`, w)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
        .forEach((e) => out.push({ key: "ev-" + e.id, group: "Evaluations", title: `${e.companyName} — evaluation`, sub: `${formatDate(e.date, "d MMM yyyy")} · ${Math.round(evalProgress(e) * 100)}% filled`, icon: "clipboard", run: () => go({ page: "eval", evalId: e.id }) }));
      // Notes and files by their text / name (and tagged company).
      Object.values(data.notes ?? {}).filter((n) => has(`${n.text} ${(n.companyIds ?? []).map((id) => data.companies[id]?.name ?? "").join(" ")} ${n.with ?? ""}`, w))
        .sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.createdAt.localeCompare(a.createdAt)).slice(0, 6)
        .forEach((n) => out.push({ key: "n-" + n.id, group: "Notes", title: noteTitleOf(n), sub: [(n.companyIds ?? []).map((id) => data.companies[id]?.name).filter(Boolean).join(", "), n.pinned ? "Pinned" : "", n.done ? "Discussed" : ""].filter(Boolean).join(" · ") || undefined, icon: n.pinned ? "pin" : "edit", run: () => go({ page: "notes", q: q.trim() }) }));
      // CHANGED (Deal Desk): sourcing tracker rows, with a one-click "have we seen this?" check.
      const shs = data.sourcingSheets ?? {};
      const srcHits = Object.values(data.sourcing ?? {}).filter((r) => { const sh = shs[r.sheetId]; return sh?.roles.startup && (r.cells[sh.roles.startup] ?? "").toLowerCase().includes(ql); }).slice(0, 6);
      if (ql.length >= 2) out.push({ key: "src-check", group: "Sourcing", title: `Check “${q.trim()}” in every tracker`, sub: "Who has logged it, when, and what happened", icon: "search", run: () => go({ page: "sourcing", q: q.trim(), nonce: Date.now() }) });
      srcHits.forEach((r) => { const sh = shs[r.sheetId]!; const R = sh.roles; out.push({ key: "sr-" + r.id, group: "Sourcing", title: r.cells[R.startup!], sub: [sh.name, R.date && r.cells[R.date], R.manager && r.cells[R.manager], R.status && r.cells[R.status]].filter(Boolean).join(" · "), icon: "pipeline", run: () => go({ page: "sourcing", q: r.cells[R.startup!], nonce: Date.now() }) }); });
      founderDirectory(data).filter((f) => has(`${f.name} ${f.email ?? ""}`, w)).slice(0, 5)
        .forEach((f) => out.push({ key: "fd-" + f.key, group: "Founders", title: f.name, sub: [...f.companies.map((c) => c.company.name), ...f.prospectOnly].join(", "), icon: "user", run: () => go({ page: "founders", q: f.name }) }));
      Object.values(data.libTemplates ?? {}).filter((t) => `${t.title} ${t.category}`.toLowerCase().includes(ql)).slice(0, 5)
        .forEach((t) => out.push({ key: "tp-" + t.id, group: "Templates", title: t.title, sub: t.category, icon: "sheet", run: () => go({ page: "templates" }) }));
      Object.values(data.reminders ?? {}).filter((r) => !r.done && `${r.text} ${r.person ?? ""}`.toLowerCase().includes(ql)).slice(0, 6)
        .forEach((r) => out.push({ key: "rm-" + r.id, group: "Reminders", title: r.text, sub: [r.person, r.due && formatDayMonth(r.due)].filter(Boolean).join(" · ") || undefined, icon: "bell", run: () => go({ page: "reminders" }) }));
      Object.values(data.files ?? {}).filter((f) => has(`${f.name} ${f.companyId ? data.companies[f.companyId]?.name ?? "" : ""} ${f.folderId ? data.folders?.[f.folderId]?.name ?? "" : ""}`, w))
        .sort((a, b) => Number(b.tag === "deck") - Number(a.tag === "deck") || b.createdAt.localeCompare(a.createdAt)).slice(0, 6)
        .forEach((f) => out.push({ key: "fl-" + f.id, group: "Files", title: f.name, sub: [f.tag === "deck" ? "Pitch deck" : "", f.companyId ? data.companies[f.companyId]?.name : "", f.folderId ? data.folders?.[f.folderId]?.name : ""].filter(Boolean).join(" · ") || undefined, icon: f.tag === "deck" ? "sheet" : "folder",
          run: () => { if (previewKind(f)) { onClose(); openPreview(f); } else go({ page: "files", q: f.name }); } }));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, data]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => { listRef.current?.querySelector(".palette-item.active")?.scrollIntoView({ block: "nearest" }); }, [active]);

  let lastGroup = "";
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog palette" role="dialog" aria-modal="true" aria-label="Search">
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies, notes, tasks, dates (e.g. 25 Sep)…" aria-label="Search"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              if (e.key === "Enter") { e.preventDefault(); items[active]?.run(); }
            }} />
          <span className="kbd">Esc</span>
        </div>
        <div className="palette-results" ref={listRef}>
          {items.length === 0 && <div className="empty" style={{ padding: 24 }}><p>No results for “{q}”.</p></div>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? <div className="palette-group">{it.group}</div> : null;
            lastGroup = it.group;
            return (
              <div key={it.key}>
                {header}
                <button className={`palette-item ${it.kind ? "k-" + it.kind : ""} ${i === active ? "active" : ""}`} onMouseEnter={() => setActive(i)} onClick={it.run}>
                  {it.company ? <CompanyAvatar name={it.company} size="sm" /> : <span className="pi-icon"><Icon name={it.icon ?? "search"} size={15} /></span>}
                  <span style={{ minWidth: 0, flex: 1 }}><div className="t">{it.title}</div>{it.sub && <div className="s">{it.sub}</div>}</span>
                </button>
              </div>
            );
          })}
        </div>
        <div className="palette-foot"><span>↑↓ to move</span><span>Enter to open</span><span>Tip: type a date like “{formatDate(todayISO(), "d MMM yyyy").split(" ").slice(0, 2).join(" ")}”</span></div>
      </div>
    </div>
  );
}

// CHANGED (Deal Desk): shows the signed-in team member (and email on the hosted app).
function AccountBadge() {
  const acct = useAccount();
  const team = useTeam();
  return (
    <div className="row me-badge" style={{ gap: 8, fontSize: 12, color: "var(--text-2)" }}>
      <PersonDot name={team.me.name} size={26} />
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={acct?.email}><b style={{ color: "var(--text)" }}>{team.me.name}</b> · {team.me.role === "admin" ? "Admin" : team.me.role === "viewer" ? "Viewer" : "Member"}</span>
      <button className="btn ghost sm" onClick={team.signOut}>Sign out</button>
    </div>
  );
}
