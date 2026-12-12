// Web-mode build wired to in-memory Firebase fakes, for browser tests without real Firebase.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const f = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: f("../"),
  plugins: [react()],
  define: {
    "import.meta.env.VITE_FIREBASE_API_KEY": JSON.stringify("test-key"),
    "import.meta.env.VITE_FIREBASE_PROJECT_ID": JSON.stringify("demo-vcats-deal-desk"),
    "import.meta.env.VITE_ALLOWED_EMAILS": JSON.stringify("arham@venturecatalysts.co.in,arhamshahwork@gmail.com"),
    "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify("production"),
  },
  resolve: { alias: { "firebase/app": f("./fakes/firebase-app.ts"), "firebase/auth": f("./fakes/firebase-auth.ts"), "firebase/firestore": f("./fakes/firebase-firestore.ts") } },
  build: { outDir: f("../dist-webtest"), emptyOutDir: true },
});
