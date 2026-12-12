import { initializeApp, type FirebaseApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type Auth, type User } from "firebase/auth";
import {
  connectFirestoreEmulator, initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager, type Firestore,
} from "firebase/firestore";

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
/** true when writes are queued on this device (IndexedDB) and survive a reload or closed tab. */
export let durableCache = false;

function init() {
  if (app) return;
  app = initializeApp({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  });
  auth = getAuth(app);
  // CHANGED: persistent (IndexedDB) cache shared across tabs, so a save that hasn't
  // reached the server yet is not lost on reload. Falls back to memory only where the
  // browser has no IndexedDB (some private windows); the app then warns before closing.
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    durableCache = typeof indexedDB !== "undefined";
  } catch (e) {
    console.warn("Persistent Firestore cache unavailable, using memory cache", e);
    db = initializeFirestore(app, { localCache: memoryLocalCache() });
    durableCache = false;
  }
  // Local development against the Firebase emulator: never touches a cloud database.
  if (import.meta.env.VITE_USE_EMULATOR === "1") {
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    void import("firebase/auth").then(({ connectAuthEmulator }) => connectAuthEmulator(auth!, "http://127.0.0.1:9099", { disableWarnings: true }));
  }
}

export function firebaseDb(): Firestore { init(); return db!; }

/** Error from a full-page (redirect) sign-in that just came back, if any; shown on the sign-in screen. */
export async function redirectSignInError(): Promise<string | null> {
  init();
  try { await getRedirectResult(auth!); return null; }
  catch (e) { return signInMessage(e); }
}

/** Plain-language sign-in errors instead of silent failure. */
export function signInMessage(e: unknown): string {
  const code = (e as { code?: string }).code ?? "";
  const known: Record<string, string> = {
    "auth/unauthorized-domain": "This site isn't on Firebase's authorised domains list (Authentication → Settings → Authorised domains).",
    "auth/popup-closed-by-user": "The Google sign-in window closed before finishing. Try again; if it keeps closing on its own, allow pop-ups for this site.",
    "auth/cancelled-popup-request": "Another sign-in window was already open. Try again.",
    "auth/network-request-failed": "Couldn't reach Google sign-in. Check your connection and try again.",
    "auth/internal-error": "Google sign-in failed inside the sign-in window. Try again; if it repeats, send a screenshot of this message.",
    "auth/operation-not-allowed": "Google sign-in isn't enabled in Firebase (Authentication → Sign-in method → Google).",
  };
  return known[code] ?? `Sign-in failed${code ? ` (${code})` : ""}: ${(e as { message?: string }).message ?? String(e)}`;
}

export function watchUser(fn: (u: User | null) => void): () => void {
  init();
  return onAuthStateChanged(auth!, fn);
}

/** With a remembered email, Google skips the account chooser: one click back into work. */
export async function signInWithGoogle(loginHint?: string): Promise<void> {
  init();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters(loginHint ? { login_hint: loginHint } : { prompt: "select_account" });
  // Home-screen apps (iPhone/iPad) and iOS browsers: full-page redirect is the reliable path.
  // It works because the sign-in helper is served from this site's own domain (api/firebase/proxy.ts).
  const standalone = (typeof matchMedia !== "undefined" && matchMedia("(display-mode: standalone)").matches) || (navigator as unknown as { standalone?: boolean }).standalone === true;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const sameSiteHelper = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN === location.host;
  if ((standalone || ios) && sameSiteHelper) { await signInWithRedirect(auth!, provider); return; }
  try { await signInWithPopup(auth!, provider); }
  catch (e) {
    const code = (e as { code?: string }).code ?? "";
    // Popups are often blocked on phones; fall back to a full-page redirect.
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-environment") await signInWithRedirect(auth!, provider);
    else throw new Error(signInMessage(e)); // CHANGED: never fail silently
  }
}

export function signOutUser() { init(); return signOut(auth!); }
export type { User };
