import { useEffect, useState } from "react";

/** CHANGED: "Recently opened" companies and files, per device (localStorage). */
export type RecentItem = { type: "company" | "file"; id: string; at: number };
const KEY = "vcworklog.recent";
const EVT = "vcworklog:recent";

function read(): RecentItem[] { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } }

export function pushRecent(type: RecentItem["type"], id: string) {
  if (!id) return;
  const list = [{ type, id, at: Date.now() }, ...read().filter((r) => !(r.type === type && r.id === id))].slice(0, 12);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVT));
}

export function useRecent(): RecentItem[] {
  const [list, setList] = useState(read);
  useEffect(() => {
    const on = () => setList(read());
    window.addEventListener(EVT, on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener(EVT, on); window.removeEventListener("storage", on); };
  }, []);
  return list;
}
