import { useEffect, useState, type ReactNode } from "react";
import { emailAllowed } from "../data/web";
import { AccountCtx } from "../state/account";
import { Icon } from "./Icon";
import lotus from "../assets/lotus.png";

type FB = typeof import("../data/firebase");
type U = { uid: string; email: string | null; displayName: string | null };

const LAST_KEY = "vcworklog.lastAccount";
function readLast(): { email: string; name?: string } | null {
  try { const v = localStorage.getItem(LAST_KEY); return v ? JSON.parse(v) : null; } catch { return null; }
}

/** Web deployment only: Google sign-in before anything loads. Remembers the last account for one-click return. */
export function WebAuthGate({ children }: { children: (uid: string) => ReactNode }) {
  const [fb, setFb] = useState<FB | null>(null);
  const [user, setUser] = useState<U | null | undefined>(undefined);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(readLast);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    import("../data/firebase").then((m) => {
      setFb(m);
      unsub = m.watchUser((u) => setUser(u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null));
      void m.redirectSignInError().then((msg) => { if (msg) setError(msg); });
    })
      .catch((e) => setError(`Couldn't start sign-in: ${String(e)}`));
    return () => unsub?.();
  }, []);

  useEffect(() => {
    if (user?.email && emailAllowed(user.email)) {
      try { localStorage.setItem(LAST_KEY, JSON.stringify({ email: user.email, name: user.displayName ?? undefined })); } catch { /* ignore */ }
    }
  }, [user]);

  const signIn = async (hint?: string) => {
    if (!fb) return;
    setBusy(true); setError(undefined);
    try { await fb.signInWithGoogle(hint); }
    catch (e) { setError((e as { message?: string }).message || "Sign-in failed. Try again."); }
    finally { setBusy(false); }
  };
  const forget = () => { try { localStorage.removeItem(LAST_KEY); } catch { /* ignore */ } setLast(null); };

  if (user === undefined && !error) {
    return <div className="loading-screen"><div style={{ display: "grid", justifyItems: "center", gap: 12 }}><img src={lotus} alt="" /><span>Opening your workspace…</span></div></div>;
  }
  if (!user || !emailAllowed(user.email)) {
    const blocked = !!user && !emailAllowed(user.email);
    return (
      <div className="auth">
        <section className="auth-brand" aria-hidden="true">
          <div className="row" style={{ gap: 10 }}><img src={lotus} alt="" width={34} height={34} /><b style={{ fontSize: 17 }}>VCats Deal Desk</b></div>
          <div>
            <h1>Your deal flow, one click away.</h1>
            <p>Log calls, IC meetings and outreach in seconds. Track every company from first email to term sheet.</p>
          </div>
          <ul className="auth-points">
            <li><Icon name="quick" size={16} />Quick-log from the home screen</li>
            <li><Icon name="pipeline" size={16} />Pipeline board with pass memory</li>
            <li><Icon name="weekly" size={16} />Weekly & monthly summaries, ready to send</li>
          </ul>
        </section>
        <section className="auth-panel">
          <div className="auth-card">
            <img className="auth-logo" src={lotus} alt="" />
            <h2>{blocked ? "Wrong account" : last ? `Welcome back${last.name ? `, ${last.name.split(" ")[0]}` : ""}` : "Sign in"}</h2>
            {blocked ? (
              <>
                <p className="muted"><b>{user!.email}</b> isn’t allowed to use this workspace.</p>
                <button className="btn lg block" onClick={() => fb?.signOutUser()}>Use a different account</button>
              </>
            ) : last ? (
              <>
                <p className="muted">Pick up where you left off.</p>
                <button className="account-tile" onClick={() => signIn(last.email)} disabled={busy || !fb}>
                  <span className="avatar sm av-0">{(last.name ?? last.email).slice(0, 1).toUpperCase()}</span>
                  <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                    <b>{busy ? "Signing in…" : `Continue as ${last.name?.split(" ")[0] ?? "you"}`}</b>
                    <span className="faint" style={{ display: "block", fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis" }}>{last.email}</span>
                  </span>
                  <Icon name="right" size={16} />
                </button>
                <button className="btn ghost sm" onClick={() => { forget(); void signIn(); }} disabled={busy || !fb}>Use another account</button>
              </>
            ) : (
              <>
                <p className="muted">Your private deal sourcing work log.</p>
                <button className="btn google lg block" onClick={() => signIn()} disabled={busy || !fb}><Icon name="google" size={17} />{busy ? "Signing in…" : "Continue with Google"}</button>
              </>
            )}
            {error && <div className="notice warn" style={{ textAlign: "left" }}><Icon name="info" /><div>{error}</div></div>}
            <p className="faint" style={{ fontSize: 12 }}>You stay signed in on this device until you sign out.</p>
          </div>
        </section>
      </div>
    );
  }
  return (
    <AccountCtx.Provider value={{ email: user.email ?? "", name: user.displayName ?? undefined, signOut: () => void fb?.signOutUser() }}>
      {children(user.uid)}
    </AccountCtx.Provider>
  );
}
