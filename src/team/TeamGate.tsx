import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useData } from "../state/AppState";
import { useAccount } from "../state/account";
import { IS_WEB } from "../data/web";
import { Icon } from "../ui/Icon";
import lotus from "../assets/lotus.png";
import { DEFAULT_TEAM, FORMER_MEMBERS, ROLE_LABEL, type Member } from "./types";
import { hashPassword, newSalt, readSession, setCurrent, writeSession } from "./session";

/**
 * Deal Desk team layer: works out who is using the app and shares it with every page.
 *  - Hosted (Firebase): the Google account's email is matched to the team list.
 *  - Preview / local: pick your name; the first sign-in sets your password.
 */
export interface TeamApi {
  me: Member;
  members: Member[];
  /** Every member, including inactive ones (for names on old records). */
  all: Record<string, Member>;
  nameOf(id?: string): string;
  isAdmin: boolean;
  canEdit: boolean;
  signOut(): void;
}
const TeamCtx = createContext<TeamApi | null>(null);
export function useTeam(): TeamApi {
  const v = useContext(TeamCtx);
  if (!v) throw new Error("useTeam outside TeamGate");
  return v;
}
/** For components that may render before sign-in (returns null there). */
export const useTeamMaybe = () => useContext(TeamCtx);

const now = () => new Date().toISOString();

export function TeamGate({ children }: { children: ReactNode }) {
  const { data, upsertMembers } = useData();
  const account = useAccount();
  const all = data.members ?? {};
  const seeded = useRef(false);
  const [sessionId, setSessionId] = useState<string | null>(() => readSession());

  // First run: put the team list in place.
  useEffect(() => {
    if (Object.keys(all).length || seeded.current) return;
    seeded.current = true;
    const t = now();
    void upsertMembers(DEFAULT_TEAM.map((m) => ({ ...m, createdAt: t, updatedAt: t })));
  }, [all, upsertMembers]);

  // CHANGED: Raunak, Hargun and Sujal have left — retire them once in workspaces that still list them.
  const retired = useRef(false);
  useEffect(() => {
    if (retired.current) return;
    const gone = Object.values(all).filter((m) => m.active !== false && FORMER_MEMBERS.test(m.name.trim()));
    if (!gone.length) return;
    retired.current = true;
    void upsertMembers(gone.map((m) => ({ ...m, active: false, updatedAt: now() })));
  }, [all, upsertMembers]);

  const members = useMemo(() => Object.values(all).filter((m) => m.active !== false).sort((a, b) => (a.role === "admin" ? -1 : 0) - (b.role === "admin" ? -1 : 0) || a.name.localeCompare(b.name)), [all]);

  let me: Member | undefined;
  if (IS_WEB && account) me = members.find((m) => m.email && m.email.toLowerCase() === account.email.toLowerCase());
  else if (sessionId) me = all[sessionId]?.active !== false ? all[sessionId] : undefined;
  setCurrent(me ?? null);

  const api = useMemo<TeamApi | null>(() => me ? {
    me, members, all,
    nameOf: (id) => (id ? all[id]?.name ?? "Someone" : ""),
    isAdmin: me.role === "admin",
    canEdit: me.role !== "viewer",
    signOut: () => { writeSession(null); setCurrent(null); setSessionId(null); if (IS_WEB) account?.signOut(); },
  } : null, [me, members, all, account]);

  if (!Object.keys(all).length) return <div className="loading-screen"><span>Setting up the team…</span></div>;
  if (IS_WEB && account && !me) {
    return (
      <div className="loading-screen" style={{ padding: 16 }}>
        <div className="card card-pad" style={{ maxWidth: 440 }}>
          <h2>You're signed in, but not on the team list</h2>
          <p className="muted" style={{ marginTop: 8 }}>{account.email} isn't on the Deal Desk team yet. Ask an admin to add this email in Settings → Team, then reload.</p>
          <button className="btn" style={{ marginTop: 14 }} onClick={account.signOut}>Use another account</button>
        </div>
      </div>
    );
  }
  if (!api) return <SignIn members={members} onIn={(id) => { writeSession(id); setSessionId(id); }} />;
  return <TeamCtx.Provider value={api}>{children}</TeamCtx.Provider>;
}

function SignIn({ members, onIn }: { members: Member[]; onIn: (id: string) => void }) {
  const { upsertMembers } = useData();
  const [pick, setPick] = useState<Member | null>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const first = pick && !pick.pwHash;

  const submit = async () => {
    if (!pick) return;
    setErr("");
    if (first) {
      if (pw.length < 6) return setErr("Use at least 6 characters.");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      const salt = newSalt();
      const pwHash = await hashPassword(pw, salt);
      // Set the session right before the write (no await in between) so it counts as this member updating their own record.
      setCurrent(pick);
      await upsertMembers([{ ...pick, salt, pwHash, updatedAt: now() }]);
      setBusy(false);
      onIn(pick.id);
      return;
    }
    setBusy(true);
    const ok = (await hashPassword(pw, pick.salt ?? "")) === pick.pwHash;
    setBusy(false);
    if (!ok) return setErr("That password isn't right. If you've forgotten it, ask an admin to reset it in Settings → Team.");
    onIn(pick.id);
  };

  return (
    <div className="signin">
      <div className="signin-card card">
        <div className="signin-brand"><img src={lotus} alt="" /><div><div className="brand-name">VCats Deal Desk</div><div className="brand-sub">Venture Catalysts deal team</div></div></div>
        {!pick ? (
          <>
            <h1 className="signin-title">Who's signing in?</h1>
            <div className="signin-list">
              {members.map((m) => (
                <button key={m.id} className="signin-person" onClick={() => { setPick(m); setPw(""); setPw2(""); setErr(""); }}>
                  <span><b>{m.name}</b><span className="faint">{ROLE_LABEL[m.role]}{m.pwHash ? "" : " · first sign-in"}</span></span><Icon name="right" size={15} />
                </button>
              ))}
            </div>
          </>
        ) : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <button type="button" className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => setPick(null)}><Icon name="left" size={14} />Not {pick.name}?</button>
            <h1 className="signin-title">{first ? `Hi ${pick.name}, set your password` : `Welcome back, ${pick.name}`}</h1>
            <label className="field"><span className="field-label">{first ? "New password" : "Password"}</span>
              <input className="input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={first ? "new-password" : "current-password"} /></label>
            {first && <label className="field"><span className="field-label">Type it again</span>
              <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>}
            {err && <p className="err-text" role="alert">{err}</p>}
            <button className="btn primary lg block" disabled={busy || !pw}>{first ? "Set password and sign in" : "Sign in"}</button>
            <p className="faint" style={{ fontSize: 12 }}>You stay signed in on this device for 14 days.</p>
          </form>
        )}
      </div>
    </div>
  );
}
