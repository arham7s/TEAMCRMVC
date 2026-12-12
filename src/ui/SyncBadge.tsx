import { useEffect } from "react";
import { clearSyncError, hasUnsavedWrites, useSyncStatus } from "../data/syncStatus";
import { Icon } from "./Icon";

/** Sidebar save status: only says "All changes saved" once Firestore has confirmed them. */
export function SyncBadge() {
  const s = useSyncStatus();
  // Warn before closing the tab while a save is still on its way to the server.
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => { if (hasUnsavedWrites()) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, []);
  const text = s.state === "saved" ? "All changes saved" : s.state === "saving" ? `Saving${s.pending > 1 ? ` ${s.pending} changes` : ""}…` : s.state === "offline" ? (s.pending ? `Offline · ${s.pending} ${s.pending === 1 ? "change" : "changes"} will sync` : "Offline · showing this device’s copy") : "Save failed";
  return (
    <div className={`sync-badge sync-${s.state}`} role="status" aria-live="polite" title={s.error ?? text}>
      <span className="sync-dot" />{text}
      {s.state === "saved" && <Icon name="check" size={12} className="sync-ok" />}
      {s.state === "error" && <div className="sync-err">{s.error} <button className="linklike" onClick={clearSyncError}>Dismiss</button></div>}
    </div>
  );
}
