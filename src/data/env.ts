/**
 * One database, used only by the live site.
 *
 * Production (the hosted Deal Desk) is the only build given Firebase settings.
 * Branch previews get none, so they run on browser-only storage and can never
 * read or write your real data. If a preview is ever given Firebase settings by
 * mistake, it refuses to start before touching anything.
 */
export const DEPLOY_ENV: "production" | "preview" | "development" = (import.meta.env.VITE_DEPLOY_ENV as never) || "development";
export const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "";
export const USES_EMULATOR = import.meta.env.VITE_USE_EMULATOR === "1";

/** null when wiring is correct, otherwise the reason the app refuses to start. */
export function databaseMismatch(isWeb: boolean): string | null {
  if (!isWeb || USES_EMULATOR) return null;
  if (DEPLOY_ENV === "preview") return `This preview was given the Firebase settings (${PROJECT_ID}), so it would use your real data. In Vercel → Settings → Environment Variables, tick only "Production" on every VITE_FIREBASE_ variable, then redeploy this preview.`;
  return null;
}
/** Previews and local runs say plainly that nothing here is your real data. */
export const envBanner = (isWeb: boolean): string | null => {
  if (DEPLOY_ENV === "production") return null;
  if (USES_EMULATOR) return "Local dev · emulator database · your real data is not here";
  if (!isWeb) return DEPLOY_ENV === "preview" ? "Preview · data stays in this browser only · your real data is not here" : null;
  return null;
};
