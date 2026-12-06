# TradeGate

Trading-rules checklist overlay + trade journal + performance dashboard. One hosted web app
(Cloudflare Pages + D1, behind Cloudflare Access) and a thin Windows desktop shell (Tauri v2)
that loads the same hosted app. Running cost: $0.

```
web/       React + Vite app, Pages Functions (web/functions), D1 migrations
desktop/   Tauri v2 shell: always-on-top window loading the hosted /overlay
.github/   desktop-installer workflow (builds the Windows installer)
```

Live app: https://tradegate-7bv.pages.dev (login: email one-time PIN, owner email only).

## Install the desktop app

1. Get the installer:
   - **Release:** GitHub → Releases → latest `vX.Y.Z` → download the `.msi` (or `-setup.exe`).
   - **Test build:** GitHub → Actions → desktop-installer → a green run → Artifacts →
     `tradegate-windows-installers` (a .zip; extract it).
2. Run it. The installer is unsigned, so Windows SmartScreen shows "Windows protected your PC":
   click **More info → Run anyway**. This is needed once per installer version.
3. On first launch, log in with your email + the one-time PIN Cloudflare emails you.
   The session lasts 1 month.

Web-only changes reach the desktop app automatically on its next launch, with no reinstall. Reinstall
only when `desktop/` itself changes (a new release tag).

### Desktop controls (tray icon + global hotkeys)

| Action | Hotkey | Tray menu (right-click the icon) |
|---|---|---|
| Show / hide the overlay | Ctrl+Alt+T | Show / hide (left-click the icon also toggles) |
| Always on top on/off | Ctrl+Alt+P | Always on top |
| Opacity 100 → 85 → 70 → 55 % | Ctrl+Alt+O | Opacity |
| Back to the start page | – | Reload |
| Quit | – | Quit TradeGate (or close the window) |

Window position, size, on-top and opacity are remembered. If the PC is offline at launch, a retry screen
appears; "Open saved copy" works offline once the app has been opened online before.

## Use it in the browser (Chrome / Edge / Brave)

Open `https://tradegate-7bv.pages.dev/overlay` and click **Pop out**: the overlay moves into a small
Picture-in-Picture window that Windows keeps above MT5. **Back** (or closing it) returns it to the tab.
Keep the tab open; closing the tab closes the pop-out.

Keyboard: `1`–`9` tick rules (exit step: cycle Followed/Broken/N/A), `Enter` next step, `Esc` cancel/reset.

## Day-to-day: deploy a web change

From `web/` (PowerShell):

```powershell
npm test                 # unit tests
npm run deploy           # type-check, build, upload to Cloudflare Pages
```

If you added a migration in `web/migrations/`, apply it **before** deploying:
`npm run db:migrate:remote`.

## Release a new desktop installer

```powershell
git tag v1.0.0
git push origin v1.0.0
```

The workflow builds the installers and attaches them to a GitHub Release. No Rust is needed locally.
To make a test build without a release, use Actions → desktop-installer → **Run workflow**. Any push
that touches `desktop/` also produces a test build (Rust unit tests run first).

## One-time setup (already done for this deployment)

Needs Node.js and a Cloudflare account. Use PowerShell for `npm`/`wrangler` on Windows.

1. `cd web; npm install; npx wrangler login`
2. Database: `npx wrangler d1 create tradegate`, put the `database_id` into `web/wrangler.toml`,
   then `npm run db:migrate:remote`.
3. Pages project: `npx wrangler pages project create tradegate --production-branch main`,
   then `npm run deploy`. Note the `*.pages.dev` URL. It must match `url` in
   `desktop/src-tauri/tauri.conf.json`.
4. **Cloudflare Access** (Zero Trust dashboard → Access controls → Applications → Add → Self-hosted):
   - Public hostnames (use "Switch to custom input"): `<project>.pages.dev` and `*.<project>.pages.dev`
   - Policy "Only me": Action Allow, Include → Emails → your email
   - Authentication: one-time PIN (Google login does not work inside the desktop app)
   - Session duration: 1 month
5. **Secrets.** The repo is public, so these never go into git:
   ```powershell
   npx wrangler pages secret put ACCESS_TEAM_DOMAIN --project-name tradegate   # <team>.cloudflareaccess.com
   npx wrangler pages secret put ACCESS_AUD --project-name tradegate           # Access app AUD tag
   npx wrangler pages secret put ALLOWED_EMAIL --project-name tradegate        # your email
   ```
   Then redeploy (`npm run deploy`). To find the team domain and AUD tag, open the site in a private
   window. The login page URL is `https://<team>.cloudflareaccess.com/...?kid=<AUD tag>`.

Every `/api/*` request re-verifies the Access JWT (signature, audience, issuer, expiry, email).
Without valid secrets the API returns 401: it fails closed.

## Local development

```powershell
cd web
npm run db:migrate:local
npm run build
npx wrangler pages dev dist --binding DEV_NO_AUTH=1   # auth bypass works on localhost only
```

## Notion sync

Coming in phase 6 (integration setup steps and property schema will be added here).
