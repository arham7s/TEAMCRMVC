import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

/**
 * `vite build`                 → web app for Vercel (dist/, with Firebase + /api calendar)
 * `vite build --mode artifact` → single self-contained HTML for the claude.ai artifact
 */
export default defineConfig(({ mode }) => {
  const artifact = mode === "artifact";
  return {
    // CHANGED (Deal Desk): GitHub Pages serves the app from /<repo>/ (BASE_PATH is set by the Pages workflow).
    base: artifact ? "./" : process.env.BASE_PATH ?? "/",
    plugins: artifact ? [react(), viteSingleFile()] : [react()],
    // The artifact build must never pick up Firebase settings from a local .env file.
    define: artifact
      ? { "import.meta.env.VITE_FIREBASE_API_KEY": "undefined" }
      : { "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify(process.env.VERCEL_ENV ?? "development") },
    build: artifact
      ? { outDir: "dist-artifact", assetsInlineLimit: 100_000_000, cssCodeSplit: false, target: "es2020", copyPublicDir: false }
      : { outDir: "dist", target: "es2020", chunkSizeWarningLimit: 1200 },
  };
});
