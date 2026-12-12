/// <reference types="vite/client" />
declare module "*.png" { const src: string; export default src; }

interface ImportMetaEnv {
  /** Set on the Vercel deployment. When absent the app runs in claude.ai / local mode. */
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  /** Comma-separated Google accounts allowed to sign in (UI check; Firestore rules enforce it). */
  readonly VITE_ALLOWED_EMAILS?: string;
  /** Set at build time from Vercel's VERCEL_ENV: production | preview | development. */
  readonly VITE_DEPLOY_ENV?: string;
  /** "1" to use the local Firebase emulator (npm run dev:emulator). */
  readonly VITE_USE_EMULATOR?: string;
}
