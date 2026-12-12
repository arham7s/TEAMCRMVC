/**
 * GET /__/auth/* and /__/firebase/* (rewritten here by vercel.json).
 *
 * Serves Firebase's sign-in helper pages from this site's own domain. Safari on
 * iPhone/iPad (and home-screen apps) blocks the cross-site storage the default
 * <project>.firebaseapp.com helper relies on, so Google sign-in fails there.
 * With VITE_FIREBASE_AUTH_DOMAIN set to this site's domain, sign-in stays
 * first-party and works on every device.
 */
export async function GET(req: Request): Promise<Response> {
  const project = process.env.VITE_FIREBASE_PROJECT_ID;
  if (!project) return new Response("VITE_FIREBASE_PROJECT_ID is not set", { status: 500 });
  const url = new URL(req.url);
  const path = url.searchParams.get("p") ?? "";
  if (!/^(auth|firebase)\/[\w./-]*$/.test(path) || path.includes("..")) return new Response("Not found", { status: 404 });
  // Firebase's sign-in pages read the web config from here; the default firebaseapp.com
  // site only serves it with Firebase Hosting set up, so build it from our settings.
  if (path === "firebase/init.json") {
    return new Response(JSON.stringify({
      apiKey: process.env.VITE_FIREBASE_API_KEY, authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: project, appId: process.env.VITE_FIREBASE_APP_ID,
    }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
  }
  url.searchParams.delete("p");
  const qs = url.searchParams.toString();
  const upstream = await fetch(`https://${project}.firebaseapp.com/__/${path}${qs ? `?${qs}` : ""}`, { headers: { accept: req.headers.get("accept") ?? "*/*" } });
  const headers = new Headers();
  for (const h of ["content-type", "cache-control", "etag", "last-modified"]) { const v = upstream.headers.get(h); if (v) headers.set(h, v); }
  return new Response(upstream.body, { status: upstream.status, headers });
}
