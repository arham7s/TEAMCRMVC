import { useEffect } from "react";
import type { AppData } from "../domain/types";
import { fromISO, todayISO } from "../lib/dates";
import { logHasContent } from "./selectors";
import { isOffDay } from "./away";

/**
 * CHANGED: "Log your day" reminder. At the chosen time on a working day that isn't
 * logged (and isn't leave/holiday), shows a system notification (if allowed) and an
 * in-app prompt. Runs while the app is open (a tab or the home-screen app).
 */
export type ReminderPrefs = { on: boolean; time: string };
const KEY = "dealdesk.reminder";
const SENT = "dealdesk.reminderSent";
export function readReminder(): ReminderPrefs { try { return { on: false, time: "18:00", ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { on: false, time: "18:00" }; } }
export function writeReminder(p: ReminderPrefs) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ } window.dispatchEvent(new Event("vcworklog:reminder")); }

export const notificationsSupported = () => typeof Notification !== "undefined";

export async function registerSW(): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  try { return await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }); } catch { return undefined; }
}

/** CHANGED: any notification (used for reminder alerts). */
export async function showNotification(title: string, body: string, tag: string, url: string) {
  if (!notificationsSupported() || Notification.permission !== "granted") return false;
  const opts = { body, icon: `${import.meta.env.BASE_URL}icon-192.png`, badge: `${import.meta.env.BASE_URL}icon-192.png`, tag, data: { url: url.startsWith("/#") ? import.meta.env.BASE_URL + url.slice(1) : url } } as NotificationOptions;
  try {
    const reg = (await navigator.serviceWorker?.getRegistration()) ?? (await registerSW());
    if (reg) { await reg.showNotification(title, opts); return true; }
  } catch { /* fall through */ }
  try { new Notification(title, opts); return true; } catch { return false; }
}

export async function showLogNotification(body: string) {
  if (!notificationsSupported() || Notification.permission !== "granted") return false;
  const opts = { body, icon: `${import.meta.env.BASE_URL}icon-192.png`, badge: `${import.meta.env.BASE_URL}icon-192.png`, tag: "log-reminder", data: { url: `${import.meta.env.BASE_URL}#log` } } as NotificationOptions;
  try {
    const reg = (await navigator.serviceWorker?.getRegistration()) ?? (await registerSW());
    if (reg) { await reg.showNotification("VCats Deal Desk", opts); return true; }
  } catch { /* fall through */ }
  try { new Notification("VCats Deal Desk", opts); return true; } catch { return false; }
}

/** Mounted once in the app shell. */
export function useLogReminder(data: AppData, onPrompt: () => void) {
  useEffect(() => {
    const tick = () => {
      const p = readReminder();
      if (!p.on) return;
      const today = todayISO();
      const now = new Date();
      const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      if (hm < p.time) return;
      if (!data.settings.workingDays.includes(fromISO(today).getDay()) || isOffDay(data, today)) return;
      if (logHasContent(data.logs[today])) return;
      try { if (localStorage.getItem(SENT) === today) return; localStorage.setItem(SENT, today); } catch { /* ignore */ }
      void showLogNotification("Your log for today is drafted from your calendar and evaluations — review and save.");
      onPrompt();
    };
    tick();
    const t = window.setInterval(tick, 60_000);
    const vis = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("vcworklog:reminder", tick);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", vis); window.removeEventListener("vcworklog:reminder", tick); };
  }, [data, onPrompt]);
}
