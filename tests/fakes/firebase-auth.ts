// In-memory stand-in for firebase/auth used by the web-mode browser test.
type User = { uid: string; email: string | null; displayName: string | null };
const w = window as unknown as { __fbUser?: User | null; __fbListeners?: ((u: User | null) => void)[]; __fbSignInEmail?: string };
w.__fbListeners = [];
w.__fbUser = JSON.parse(sessionStorage.getItem("fakeUser") || "null");
const emit = () => w.__fbListeners!.forEach((f) => f(w.__fbUser ?? null));
export class GoogleAuthProvider { setCustomParameters() {} }
export const getAuth = () => ({});
export function onAuthStateChanged(_a: unknown, fn: (u: User | null) => void) { w.__fbListeners!.push(fn); setTimeout(() => fn(w.__fbUser ?? null), 10); return () => {}; }
export async function signInWithPopup() {
  const email = w.__fbSignInEmail ?? "arhamshahwork@gmail.com";
  w.__fbUser = { uid: "uid_" + email.split("@")[0], email, displayName: "Arham" };
  sessionStorage.setItem("fakeUser", JSON.stringify(w.__fbUser)); emit();
}
export const signInWithRedirect = signInWithPopup;
export async function signOut() { w.__fbUser = null; sessionStorage.removeItem("fakeUser"); emit(); }
export type Auth = object;
export type { User };
export async function getRedirectResult() { return null; }
