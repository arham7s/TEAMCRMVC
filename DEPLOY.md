# Deploying VCats Deal Desk

The Deal Desk is a **separate app** from VC WorkLog. Give it its **own** GitHub repo, Vercel project
and Firebase project, so nothing here can touch your personal WorkLog data.

The whole team shares one Firestore workspace: `workspaces/vcats/…`. Everyone signs in with Google.
The email they sign in with is matched to **Team → Email**.

## 1. GitHub
1. Create a **private** repo, e.g. `arham7s/vcats-deal-desk`.
2. Push this folder to it: `git remote add origin … && git push -u origin main`.

## 2. Firebase (new project)
1. Create a project, e.g. `vcats-deal-desk`. Put its ID in `.firebaserc`.
2. Turn on **Authentication → Google**.
3. Create **Firestore** in `asia-south1`.
4. Register a web app. You get `apiKey`, `authDomain`, `projectId` and `appId`.
5. Edit `firestore.rules` and add every teammate's email to the list. Then publish the rules,
   either with `npm run rules` or by pasting them in **Firestore → Rules**.

## 3. Vercel (new project from the repo)

| Key | Value | Environments |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` | Production only |
| `VITE_FIREBASE_AUTH_DOMAIN` | `<your-app>.vercel.app` | Production only |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` | Production only |
| `VITE_FIREBASE_APP_ID` | `appId` | Production only |
| `VITE_ALLOWED_EMAILS` | the team's emails, comma separated | Production |
| `VITE_WORKSPACE_ID` | optional, defaults to `vcats` | Production |

Then:
1. In Firebase, go to **Authentication → Settings → Authorized domains** and add `<your-app>.vercel.app`.
2. In Google Cloud, open the same project's **OAuth web client** and add this redirect URI:
   `https://<your-app>.vercel.app/__/auth/handler`.

## 4. First sign-in
1. Arham signs in first. His email is already on the team list as Admin, and the team list is created
   on first run.
2. In **Team → Manage**, add each person's email. They can sign in from then on.
3. Import the Ideas tracker from **Ideas → Import Excel**. Both tabs come in at once.

## Preview vs hosted

| | Preview (claude.ai link) | Hosted (Vercel + Firebase) |
|---|---|---|
| Where data lives | The preview's own database, shared by everyone you share the link with | Firestore `workspaces/vcats` |
| Sign-in | Pick your name, then a password. This is a convenience gate, not real security: password hashes sit in the shared database | Google account, checked by the Firestore rules |
| Calendar sync | Not connected | `/api` routes and the Google client (optional) |

## Build commands
- `npm run build`: hosted web app, output in `dist/`.
- `npm run build:preview`: single-file preview, output in `dist-artifact/index.html`.
- `npm run smoke`: browser check of the team features (51 checks). Needs `/usr/bin/google-chrome`.

## GitHub Pages (current setup)
The repo `arham7s/TEAMCRMVC` builds and publishes itself on every push to `main`, using `.github/workflows/pages.yml`.
- Site: https://arham7s.github.io/TEAMCRMVC/
- After a push, the update is live in about 2 minutes. Refresh the page to get it.
- **Without Firebase variables, data stays in each person's browser.** It isn't shared with the team. It also lives in that browser's storage for `arham7s.github.io`, which is capped at about 5 MB and shared with your other Pages sites.
- **To share one database with the team,** add the Firebase values as repository **Variables**:
  - `VITE_FIREBASE_API_KEY`
  - `VITE_FIREBASE_AUTH_DOMAIN`
  - `VITE_FIREBASE_PROJECT_ID`
  - `VITE_FIREBASE_APP_ID`
  - `VITE_ALLOWED_EMAILS`
  - `VITE_ADMIN_EMAIL`

  Then add `arham7s.github.io` to Firebase's **Authorized domains**, and re-run the workflow.
- Google Calendar sync needs the `/api` server functions, which Pages can't run. It stays off on Pages.
