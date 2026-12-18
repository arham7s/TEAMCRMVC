import { withDemo } from "../team/demoData";
import { useTeam } from "../team/TeamGate";
import { readLocalTheme, writeLocalTheme, type LocalTheme } from "../team/localTheme";
import { FREE_BYTES, formatBytes } from "../logic/files";
import { notificationsSupported, readReminder, registerSW, showLogNotification, writeReminder } from "../logic/reminder";
import { useEffect, useRef, useState } from "react";
import type { AppData, CustomField, DateFormatPref, DefaultView, Settings } from "../domain/types";
import { uid } from "../lib/text";
import { bookmarkletCode } from "../ui/QuickCapture";
import { ThemePicker } from "../theme/ThemePicker";
import { useData, useUI } from "../state/AppState";
import { DAY_LABELS, formatDate, todayISO } from "../lib/dates";
import { saveFile } from "../lib/download";
import { Segmented } from "../ui/primitives";
import { Icon } from "../ui/Icon";
import { calendarErrorText, connectCalendar, disconnectCalendar, useCalendarDay } from "../data/calendar";
import { IS_WEB } from "../data/web";
import { useAccount } from "../state/account";

const FORMATS: DateFormatPref[] = ["d MMM yyyy", "MMM d, yyyy", "dd/MM/yyyy", "yyyy-MM-dd"];

export function SettingsPage() {
  const { data, teamData, saveSettings, mode, importBackup, mergeBackup, eraseAll } = useData();
  // CHANGED (Deal Desk): restore and erase touch the whole team, so they are admin-only.
  const team = useTeam();
  const ui = useUI();
  const s = data.settings;
  const file = useRef<HTMLInputElement>(null);

  const update = async (patch: Partial<Settings>, msg = "Settings saved") => {
    await saveSettings({ ...s, ...patch });
    ui.toast(msg);
  };
  const toggleDay = (d: number) => {
    const set = new Set(s.workingDays);
    set.has(d) ? set.delete(d) : set.add(d);
    if (set.size === 0) return;
    void update({ workingDays: [...set].sort() });
  };
  /** Download a full JSON copy. Returns true when the file was saved. */
  const downloadBackup = async (label = "backup"): Promise<boolean> => {
    const payload = JSON.stringify({ app: "vcats-deal-desk", version: 1, exportedAt: new Date().toISOString(), data }, null, 2);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const r = await saveFile(`deal-desk-${label}_${stamp}.json`, payload, "application/json");
    if (r === "saved") await saveSettings({ ...data.settings, lastBackupAt: new Date().toISOString() });
    return r === "saved";
  };
  const backup = async () => { ui.toast((await downloadBackup()) ? "Backup downloaded" : "Backup cancelled"); };
  // CHANGED: destructive actions first download a safety copy of what's there now, and stop if that fails.
  const safetyCopy = async () => {
    const ok = await downloadBackup("before-change");
    if (!ok) ui.toast("Stopped: couldn’t save a safety copy of your current data first");
    return ok;
  };
  const restore = async (f: File) => {
    try {
      const parsed = JSON.parse(await f.text());
      const d = (parsed?.data ?? parsed) as AppData;
      if (!d || typeof d !== "object" || !d.logs || !d.companies) throw new Error("This file isn’t a Deal Desk backup.");
      const ok = await ui.confirm({ title: "Replace all data with this backup?", body: `The backup has ${Object.keys(d.logs).length} logged days and ${Object.keys(d.companies).length} companies. Your current data will be replaced. A safety copy of your current data downloads first.`, confirmLabel: "Replace data", danger: true });
      if (!ok || !(await safetyCopy())) return;
      await importBackup({ logs: d.logs, companies: d.companies, followups: d.followups ?? {}, prospects: d.prospects ?? {}, notes: d.notes ?? {}, reminders: d.reminders, libTemplates: d.libTemplates, away: d.away ?? {}, folders: d.folders ?? {}, evals: d.evals, settings: { ...s, ...(d.settings ?? {}) } });
      ui.toast("Backup restored");
    } catch (e) {
      ui.toast((e as Error).message || "Couldn't read that file");
    }
  };
  // CHANGED (Deal Desk): bring in a VC WorkLog backup without replacing the team's data.
  const wlFile = useRef<HTMLInputElement>(null);
  const addWorklog = async (f: File) => {
    try {
      const parsed = JSON.parse(await f.text());
      const d = (parsed?.data ?? parsed) as AppData;
      if (!d || typeof d !== "object" || !d.logs || !d.companies) throw new Error("This file isn’t a VC WorkLog backup.");
      const { mergeWorklog } = await import("../team/worklogMerge");
      const { merged, summary: m } = mergeWorklog(teamData, d);
      const ok = await ui.confirm({ title: "Add this VC WorkLog data?", body: `Adds ${m.days} logged days (${m.entries} entries), ${m.companies} companies${m.matched ? ` (${m.matched} already here are kept)` : ""}, ${m.prospects} outreach rows, ${m.evals} evaluations, ${m.notes} notes and ${m.reminders} reminders. Nothing already here is removed.${m.filesLeftOut ? ` The ${m.filesLeftOut} uploaded files aren’t inside a backup, so they’re left out.` : ""}`, confirmLabel: "Add data" });
      if (!ok) return;
      await mergeBackup(merged);
      ui.toast("VC WorkLog data added");
    } catch (e) {
      ui.toast((e as Error).message || "Couldn't read that file");
    }
  };
  const erase = async () => {
    const ok = await ui.confirm({ title: "Erase all work history?", body: "Every daily log, company, follow-up and note will be deleted. A safety copy downloads first.", confirmLabel: "Erase everything", danger: true });
    if (ok && (await safetyCopy())) { await eraseAll(); ui.toast("All data erased (safety copy downloaded)"); }
  };

  return (
    <div className="page-narrow">
      <div className="page-head"><div><h1>Settings</h1></div></div>
      <div className="card card-pad">
        <div className="setting-row">
          {/* CHANGED (Deal Desk): names, emails and roles live on the Team page. */}
          <div><div style={{ fontWeight: 650 }}>Team</div><div className="d">People, roles, emails and password resets.</div></div>
          <div className="row"><button className="btn" onClick={() => ui.navigate({ page: "team" })}>Open Team<Icon name="right" size={14} /></button></div>
        </div>
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Working days</div><div className="d">Used for “days logged this month” and default follow-up dates.</div></div>
          <div className="daypick">{[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} className={s.workingDays.includes(d) ? "on" : ""} aria-pressed={s.workingDays.includes(d)} onClick={() => toggleDay(d)}>{DAY_LABELS[d]}</button>)}</div>
        </div>
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Default view</div><div className="d">What opens first.</div></div>
          <Segmented<DefaultView> value={s.defaultView} onChange={(v) => update({ defaultView: v })} options={[{ value: "dashboard", label: "Dashboard" }, { value: "log", label: "Daily Log" }]} />
        </div>
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Date format</div></div>
          <select className="select" style={{ maxWidth: 280 }} value={s.dateFormat} onChange={(e) => update({ dateFormat: e.target.value as DateFormatPref })} aria-label="Date format">
            {FORMATS.map((f) => <option key={f} value={f}>{formatDate(todayISO(), f)}</option>)}
          </select>
        </div>
      </div>

      {/* CHANGED: colour themes (playbook §4.2) replace the plain System/Light/Dark switch */}
      <h2 style={{ margin: "26px 0 10px" }}>Appearance</h2>
      {/* CHANGED (Deal Desk): appearance is per person, kept on this device. */}
      <p className="faint" style={{ fontSize: 12.5, margin: "-4px 0 8px" }}>Your theme is saved on this device only, so it doesn't change anyone else's.</p>
      <div className="card card-pad"><ThemePicker s={{ ...s, ...(readLocalTheme() ?? {}) }} update={(p) => { writeLocalTheme({ ...(readLocalTheme() ?? { theme: s.theme, lightTheme: s.lightTheme, darkTheme: s.darkTheme }), ...(p as LocalTheme) }); ui.toast("Theme saved on this device"); setTimeout(() => location.reload(), 300); }} /></div>

      {/* CHANGED: your own company fields + quick-add from the browser */}
      <h2 style={{ margin: "26px 0 10px" }}>Custom fields</h2>
      <CustomFieldsSettings />

      <h2 style={{ margin: "26px 0 10px" }}>Add companies from your browser</h2>
      <BookmarkletSettings />

      <h2 style={{ margin: "26px 0 10px" }}>Reminders</h2>
      <ReminderSettings />

      <h2 style={{ margin: "26px 0 10px" }}>Google Calendar</h2>
      <CalendarSettings />

      <h2 style={{ margin: "26px 0 10px" }}>Data &amp; privacy</h2>
      <DataHealth onDownload={backup} />
      <div className="card card-pad">
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Storage</div></div>
          <div className="stack sm">
            {mode === "firebase" ? (
              <div className="notice"><Icon name="cloud" /><div>Synced to your private Firebase database, available on every device where you sign in with Google. Security rules let only your account read or write it. No analytics or third-party trackers are used.</div></div>
            ) : mode === "cloud" ? (
              <div className="notice"><Icon name="cloud" /><div>Synced privately to this page in your Claude account, so it’s available on your phone and laptop. Access rules allow only you (the owner) to read or write it, even if the page is shared. No analytics or third-party services are used.</div></div>
            ) : (
              <div className="notice warn"><Icon name="device" /><div>Stored only in this browser. Download a backup regularly; clearing browser data would remove it.</div></div>
            )}
          </div>
        </div>
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Backup</div><div className="d">A full JSON copy of your logs, companies, notes and settings (uploaded files aren’t inside it; download those from Files). Keep one a week (you’ll get a reminder in Focus). {s.lastBackupAt ? <b>Last backup: {formatDate(s.lastBackupAt.slice(0, 10), s.dateFormat)}.</b> : <b>No backup yet.</b>}</div></div>
          <div className="row wrap">
            <button className="btn" onClick={backup}><Icon name="download" size={14} />Download backup</button>
            <button className="btn" disabled={!team.isAdmin} title={team.isAdmin ? undefined : "Admins only"} onClick={() => file.current?.click()}><Icon name="upload" size={14} />Restore from backup</button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ""; }} />
            <button className="btn" onClick={() => wlFile.current?.click()}><Icon name="plus" size={14} />Add VC WorkLog data</button>
            <input ref={wlFile} type="file" accept="application/json,.json" hidden aria-label="Choose a VC WorkLog backup" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addWorklog(f); e.target.value = ""; }} />
          </div>
        </div>
        {/* CHANGED (Deal Desk): fictional demo workspace for showing the team */}
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Demo data</div><div className="d">Adds a fictional team workspace: 36 startups across the sourcing tracker, Ideas, a pipeline with owners, two deals at IC with votes, IC members, comments and action items. Nothing you've added is removed. Erase all data clears it.</div></div>
          <div><button className="btn" onClick={async () => { await importBackup(withDemo(teamData)); try { localStorage.setItem("dealdesk.demoLoaded", "1"); } catch { /* ignore */ } ui.toast("Demo data loaded"); }}><Icon name="quick" size={14} />Load demo data</button></div>
        </div>
        <div className="setting-row">
          <div><div style={{ fontWeight: 650 }}>Export reports</div><div className="d">Your work history as a spreadsheet or a shareable PDF summary.</div></div>
          <div><button className="btn" onClick={() => ui.navigate({ page: "export" })}><Icon name="download" size={14} />Open Export</button></div>
        </div>
        <div className="setting-row">
          <div><div style={{ fontWeight: 650, color: "var(--bad)" }}>Erase all data</div><div className="d">Permanently deletes every log, company and follow-up.</div></div>
          <div><button className="btn danger" disabled={!team.isAdmin} title={team.isAdmin ? undefined : "Admins only"} onClick={erase}><Icon name="trash" size={14} />Erase all data</button></div>
        </div>
      </div>
      <p className="faint" style={{ fontSize: 12, marginTop: 14 }}>Shortcuts: <span className="kbd">N</span> new activity · <span className="kbd">⌘K</span>/<span className="kbd">Ctrl K</span> search · <span className="kbd">⌘S</span> save log</p>
    </div>
  );
}

function CalendarSettings() {
  const cal = useCalendarDay(todayISO());
  const ui = useUI();
  const acct = useAccount();
  return (
    <div className="card card-pad">
      <div className="setting-row">
        <div><div style={{ fontWeight: 650 }}>Connection</div><div className="d">Read-only. Meetings show on the Daily Log and Dashboard so you can log them in one tap. Nothing from your calendar is stored.</div></div>
        <div className="stack sm">
          {cal.status === "off" && <div className="notice warn"><Icon name="info" /><div>Calendar access isn’t available in this view. Open the page inside Claude with the Google Calendar connector added.</div></div>}
          {cal.status === "loading" && <div className="faint">Checking…</div>}
          {cal.status === "ready" && <div className="notice"><Icon name="check" /><div>Connected{cal.account ? <> to <b>{cal.account}</b></> : ""}. {cal.events.length} {cal.events.length === 1 ? "event" : "events"} today.</div></div>}
          {cal.status === "error" && <div className="notice warn"><Icon name="info" /><div>{calendarErrorText(cal.errorCode)}</div></div>}
          {IS_WEB ? (
            <>
              <div className="faint" style={{ fontSize: 12.5 }}>Connect once on each device you use (laptop, phone). To switch Google accounts, disconnect and connect again with the other account.</div>
              <div className="row wrap">
                {cal.status === "ready"
                  ? <button className="btn sm" onClick={async () => { if (await ui.confirm({ title: "Disconnect Google Calendar?", body: "Meetings stop appearing on this device and Google access is revoked. Your logs are not affected.", confirmLabel: "Disconnect" })) { await disconnectCalendar(); cal.refresh(); ui.toast("Google Calendar disconnected"); } }}>Disconnect</button>
                  : <button className="btn sm primary" onClick={() => connectCalendar(acct?.email)}><Icon name="calendar" size={13} />Connect Google Calendar</button>}
                <button className="btn sm ghost" onClick={cal.refresh}><Icon name="repeat" size={13} />Check again</button>
              </div>
            </>
          ) : (
            <>
              <div className="faint" style={{ fontSize: 12.5 }}>To use a different Google account, disconnect and reconnect Google Calendar in claude.ai Settings → Connectors with that account.</div>
              <button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={cal.refresh}><Icon name="repeat" size={13} />Check again</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** CHANGED: per-device "log your day" reminder. */
function ReminderSettings() {
  const ui = useUI();
  const [p, setP] = useState(readReminder);
  const [perm, setPerm] = useState(() => (notificationsSupported() ? Notification.permission : "unsupported"));
  const save = (next: typeof p) => { setP(next); writeReminder(next); };
  const enable = async (on: boolean) => {
    if (on && notificationsSupported() && Notification.permission === "default") {
      const r = await Notification.requestPermission(); setPerm(r);
    }
    if (on) await registerSW();
    save({ ...p, on });
    ui.toast(on ? `Reminder on — ${formatTimeLabel(p.time)} on working days` : "Reminder off");
  };
  return (
    <div className="card card-pad">
      <div className="setting-row">
        <div><div style={{ fontWeight: 650 }}>Remind me to log my day</div>
          <div className="d">On working days that aren’t logged yet (leave and holidays are skipped). Shows a notification and a prompt in the app. Set it on each device you use; it works while VCats Deal Desk is open in a tab or as the home-screen app.</div></div>
        <div className="row wrap" style={{ gap: 8 }}>
          <input type="time" className="input" style={{ width: 130 }} value={p.time} onChange={(e) => e.target.value && save({ ...p, time: e.target.value })} aria-label="Reminder time" />
          <button className={`btn ${p.on ? "soft" : "primary"}`} aria-pressed={p.on} onClick={() => enable(!p.on)}>{p.on ? "On — turn off" : "Turn on"}</button>
        </div>
      </div>
      {p.on && perm !== "granted" && (
        <div className="notice warn" style={{ marginTop: 6 }}><Icon name="info" /><div>
          {perm === "denied" ? "Notifications are blocked for this site, so you’ll only see the in-app prompt. Allow them in your browser’s site settings." : perm === "unsupported" ? "This browser can’t show notifications here. On iPhone/iPad, add VCats Deal Desk to your Home Screen first (Share → Add to Home Screen), then turn this on from there." : "Allow notifications when your browser asks, to get the reminder outside the app."}
        </div></div>
      )}
      {p.on && perm === "granted" && <div className="row" style={{ marginTop: 6 }}><button className="btn sm" onClick={() => void showLogNotification("This is what the reminder looks like.")}>Send a test notification</button></div>}
    </div>
  );
}
const formatTimeLabel = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/** CHANGED: saved-data check — nightly cloud backup status, your last download, what's stored. */
function DataHealth({ onDownload }: { onDownload: () => void }) {
  const { data, mode } = useData();
  const ui = useUI();
  const b = data.backupStatus;
  const now = Date.now();
  const ago = (iso?: string) => {
    if (!iso) return "";
    const h = Math.round((now - new Date(iso).getTime()) / 36e5);
    return h < 1 ? "less than an hour ago" : h < 24 ? `${h} ${h === 1 ? "hour" : "hours"} ago` : `${Math.round(h / 24)} ${Math.round(h / 24) === 1 ? "day" : "days"} ago`;
  };
  const stale = !b || now - new Date(b.at).getTime() > 2 * 864e5;
  const days = Object.values(data.logs).length;
  const files = Object.values(data.files ?? {});
  const used = files.reduce((n, f) => n + (f.size ?? 0), 0);
  const counts: [string, number][] = [
    ["Logged days", days], ["Companies", Object.keys(data.companies).length], ["Notes", Object.keys(data.notes ?? {}).length],
    ["Follow-ups", Object.keys(data.followups).length], ["Outreach rows", Object.keys(data.prospects).length], ["Files", files.length],
  ];
  const sinceBackup = b ? days - (b.days ?? days) : 0;
  return (
    <div className="card card-pad data-health" style={{ marginBottom: 14 }}>
      <div className="dh-grid">
        {mode === "firebase" && (
          <div className={`dh-tile ${stale ? "warn" : "ok"}`}>
            <span className="dh-icon"><Icon name={stale ? "info" : "cloud"} size={16} /></span>
            <div>
              <div className="dh-t">Nightly cloud backup</div>
              <div className="dh-v">{b ? `Last ran ${ago(b.at)}` : "Hasn’t run yet"}</div>
              <div className="dh-s">{b ? (stale ? "Older than 2 days — check GitHub → Actions → Nightly data backup." : `${b.days ?? 0} days, ${b.companies ?? 0} companies, ${b.files ?? 0} files saved to GitHub${sinceBackup > 0 ? ` · ${sinceBackup} new ${sinceBackup === 1 ? "day" : "days"} since` : ""}.`) : "On GitHub, open Actions → Nightly data backup → Run workflow once."}</div>
            </div>
          </div>
        )}
        <div className={`dh-tile ${data.settings.lastBackupAt ? "ok" : "warn"}`}>
          <span className="dh-icon"><Icon name="download" size={16} /></span>
          <div>
            <div className="dh-t">Your downloaded copy</div>
            <div className="dh-v">{data.settings.lastBackupAt ? `Last download ${ago(data.settings.lastBackupAt)}` : "Never downloaded"}</div>
            <div className="dh-s">A file you keep on your own computer.</div>
          </div>
        </div>
        <div className="dh-tile">
          <span className="dh-icon"><Icon name="folder" size={16} /></span>
          <div>
            <div className="dh-t">File storage</div>
            <div className="dh-v">{formatBytes(used)} of ~{Math.round(FREE_BYTES / 1024 / 1024)} MB</div>
            <span className="sm-meter" aria-hidden><i style={{ width: `${Math.min(100, (used / FREE_BYTES) * 100)}%` }} /></span>
          </div>
        </div>
      </div>
      <div className="dh-counts">{counts.map(([l, n]) => <span key={l}><b className="num">{n}</b> {l}</span>)}</div>
      <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn primary sm" onClick={onDownload}><Icon name="download" size={13} />Download full backup</button>
        <button className="btn sm" onClick={() => ui.navigate({ page: "files" })}><Icon name="folder" size={13} />Open Files</button>
      </div>
    </div>
  );
}

/** CHANGED: define your own company fields (TRL, ARR, cheque size…). */
function CustomFieldsSettings() {
  const { data, saveSettings } = useData();
  const ui = useUI();
  const fields = data.settings.customFields ?? [];
  const [label, setLabel] = useState("");
  const [type, setType] = useState<CustomField["type"]>("text");
  const [opts, setOpts] = useState("");
  const save = (list: CustomField[]) => saveSettings({ ...data.settings, customFields: list });
  const add = async () => {
    if (!label.trim()) return;
    const f: CustomField = { id: uid("cf"), label: label.trim(), type, ...(type === "select" ? { options: opts.split(",").map((x) => x.trim()).filter(Boolean) } : {}) };
    await save([...fields, f]); setLabel(""); setOpts(""); ui.toast(`Added “${f.label}” to every company`);
  };
  const remove = async (f: CustomField) => {
    await save(fields.filter((x) => x.id !== f.id));
    ui.toast(`Removed “${f.label}”`, { action: { label: "Undo", run: () => void save(fields) } });
  };
  return (
    <div className="card card-pad">
      <div className="d faint" style={{ fontSize: 13, marginBottom: 10 }}>Fields shown on every company, in the Pipeline table and in saved-view filters (dropdown fields).</div>
      {fields.length > 0 && <div className="cf-list">{fields.map((f) => (
        <div key={f.id} className="cf-def"><b>{f.label}</b><span className="faint">{f.type === "select" ? `Dropdown: ${(f.options ?? []).join(", ")}` : f.type === "number" ? "Number" : "Text"}</span>
          <button className="icon-btn" onClick={() => void remove(f)} aria-label={`Remove field ${f.label}`}><Icon name="trash" size={14} /></button></div>
      ))}</div>}
      <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
        <input className="input" style={{ maxWidth: 200 }} placeholder="Field name, e.g. TRL" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="New field name" />
        <select className="select" style={{ width: "auto" }} value={type} onChange={(e) => setType(e.target.value as CustomField["type"])} aria-label="Field type">
          <option value="text">Text</option><option value="number">Number</option><option value="select">Dropdown</option>
        </select>
        {type === "select" && <input className="input" style={{ maxWidth: 260 }} placeholder="Options, comma separated" value={opts} onChange={(e) => setOpts(e.target.value)} aria-label="Dropdown options" />}
        <button className="btn" disabled={!label.trim() || (type === "select" && !opts.trim())} onClick={() => void add()}><Icon name="plus" size={14} />Add field</button>
      </div>
    </div>
  );
}

/** CHANGED: bookmarklet — on any startup website or LinkedIn page, one click adds it here. */
function BookmarkletSettings() {
  const ref = useRef<HTMLAnchorElement>(null);
  const ui = useUI();
  const code = bookmarkletCode(window.location.origin + import.meta.env.BASE_URL.replace(/\/$/, ""));
  // React won't render javascript: links, so set it on the element directly.
  useEffect(() => { ref.current?.setAttribute("href", code); }, [code]);
  return (
    <div className="card card-pad">
      <div className="setting-row">
        <div><div style={{ fontWeight: 650 }}>“+ Deal Desk” button</div><div className="d">Drag this to your bookmarks bar. On a startup’s website or a founder’s / company’s LinkedIn page, click it — the company opens here pre-filled (name, website, founder, LinkedIn, any text you selected) with a duplicate check.</div></div>
        <div className="row wrap">
          <a ref={ref} className="btn primary bookmarklet" onClick={(e) => { e.preventDefault(); ui.toast("Drag it to your bookmarks bar"); }} draggable>+ Deal Desk</a>
          <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(code); ui.toast("Copied — create a bookmark and paste this as its URL"); } catch { ui.toast("Couldn’t copy"); } }}><Icon name="copy" size={14} />Copy code</button>
        </div>
      </div>
      <div className="d faint" style={{ fontSize: 12.5 }}>On your phone (installed app): long-press the Deal Desk icon → “Add a company” or “Log a call”. Anywhere: ⌘K → “Add a company to the pipeline”.</div>
    </div>
  );
}
