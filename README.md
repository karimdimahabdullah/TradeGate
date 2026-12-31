# TradeGate

Trading-rules checklist overlay + trade journal + performance dashboard. One hosted web app
(Cloudflare Pages + D1, behind Cloudflare Access) and a thin Windows desktop shell (Tauri v2)
that loads the same hosted app. Running cost: $0.

```
web/       React + Vite app, Pages Functions (web/functions), D1 migrations
desktop/   Tauri v2 shell: always-on-top window loading the hosted /overlay
.github/   desktop-installer workflow (builds the Windows installer)
```

Live app: **https://tradegate.cc.cd** (login: email one-time PIN, owner email only).
`https://tradegate-7bv.pages.dev` is the same app and keeps working as a fallback.

## What's in it

| Page | What it does |
|---|---|
| Checklist overlay (`/overlay`) | Pair/mode → entry rules E1–E10 → trade details → exit rules (Followed / Broken / N/A) → log. Rule violations never block logging; they are recorded. E4 shows the buy or sell wording for the chosen direction. Works offline. **← App** or the logo returns to the main app. Until a trade is logged, any finished step can be reopened with **Edit**; logged trades are read-only. **Continue on another device:** ticks and steps travel with the trade; trade details or exit fields typed but not yet submitted are kept as a draft on the server (`/api/settings/overlay_draft`, 0.6 s after you stop typing), and the overlay on your other device picks it up when it opens, comes back to the front, or every 30 s. |
| Live price | LIVE trades show the current market price for reference (gold-api.com for XAU/XAG/BTC, Yahoo for FX, refreshed every 30 s, last price kept offline). No range is enforced: stop orders can be placed anywhere. |
| Delete | Delete asks once more (**Delete this trade?**), then shows **Undo** for 10 s; the delete reaches the server and Notion only after that. Deleted trades can be restored for 3 days (Trades page). |
| Dashboard | Net R, win rate, avg win/loss, profit factor, expectancy (95% CI), SQN, equity curve, rolling 20-trade charts, profit calendar (**Today** jumps to this month), rule adherence, breakdowns by pair/direction/session/weekday, LIVE vs BACKTEST side by side (never added together). |
| Trades | 20-trade sample grid (Mark Douglas blocks) and the trade log (50 at a time, **Show more / Show all**). Click a trade to view it (read-only) or delete it; deleted trades can be restored for 3 days. |
| Weekly journal | One page per week with bold, italic, highlight and lists (select text and a small bar opens; `RichText.tsx`, also on trade notes, stored as `**` `*` `==` `- `) and screenshots (compressed in the browser, stored in D1). Each image section has **+ Add image** and **Select** (tick several, delete them together). Saved weeks show as **cards** (week number, dates, month, one of the week's screenshots picked at random as the thumbnail); click a card to open the week as **one finished page** (Sunday analysis then Saturday review, every screenshot with its title and description, notes, conclusion; trades with a write-up or screenshots, the others are not listed; empty parts left out). Weeks run **Sunday (market open) to Saturday** (stored under their Monday); trades opened Sun 00:00 → Sat 24:00 UTC get a review slot in the form as soon as they open. The finished page and PDF use Aptos (headings Bold) with body text in **Aptos Display Regular** (Office installs often have no Aptos Regular, only Light/SemiBold). Deleted weeks are listed under the cards as **Recently deleted** (restore within 3 days); the **back arrow** returns to the cards; **Edit** opens the form (its back arrow saves and returns), and **Save & close** returns to the finished page (phone Back steps form → page → cards). Every screenshot has its **own description** box under it (bold / italic / lists), stored with the week (`doc.captions`), shown in the full-size view, the finished page and the PDF (each image followed by its description). **New journal** asks for the week (any day of it; defaults to the week after your latest journal, a week that already has a journal is refused); the date can also be changed later in the week's header. Weeks are stored on the device first and synced to D1, like trades. **Download PDF** (in the week, or the PDF button on its card) builds the week as an A4 PDF with plain black headings in **Aptos** (when the device has it installed: Microsoft's free download "Microsoft Aptos Fonts", https://www.microsoft.com/en-us/download/details.aspx?id=106087; otherwise the device's own system sans). |
| Prop challenges (`/prop`) | Track funded-account challenges (rules follow TradesViz's prop-firm compliance write-up). Presets: FTMO, FundedNext, The5ers, FundingPips, Alpha Capital Group, FXIFY, Blue Guardian, Maven (2-step: Phase 1 / 2 / Funded) and Topstep, Apex (futures) — or **My profiles**: save any rule set under your own name and reuse it. Rules: static, trailing end-of-day, trailing intraday, or trailing-then-locked drawdown; daily loss from the day's opening balance; profit target; minimum trading days; consistency (best day ≤ X% of profit); the firm's day boundary. Overview cards + table, per-account widgets, balance vs drawdown-floor chart, **deposits (fees/resets) & withdrawals (payouts)** with an equity curve (start/end equity, change %, max drawdown %), and a retroactive simulator. In the overlay pick the **Account** on the first step; challenge trades need **Lots** or **Risk %**, and their P&L is filled in at close (lots × price move × contract size, else R × risk % × balance). Breaches are checked on the balance after each closed trade (no open-position swings). |
| Tags, exits and risk | **Tags:** setup, mood and mistakes on each trade (overlay *Trade details* and *Log*; a trade logged without tags can get them once in its drawer). Lists: Settings → Tags (`/api/settings/tags`); columns from migration 0009; results per tag on the dashboard and in the CSV export. **Entries and exits:** TradeGateSync 1.23 sends each closed trade's highest and lowest price from MT5's 1-minute bars; the dashboard and the drawer show the best and worst point in R (`excursion` in `src/lib/metrics.ts`). **Risk check:** before you open a prop trade the overlay compares the stop-out cost, plus other open trades, with today's loss limit and the drawdown buffer. It warns and never blocks. |
| MT5 auto-import | The **TradeGateSync** Expert Advisor (`web/public/TradeGateSync.mq5`, ready-made `.ex5` downloadable in Settings) sends each MT5 position to `POST /api/import/mt5` using a Cloudflare Access **service token** (only that route accepts it; Pages secret `ACCESS_SERVICE_CLIENT_ID`). Entry: the matching checklist trade (same pair, direction and account; started up to 4 h before, or up to 7 days before when all its rules are ticked and the position is still open) opens with MT5's price, SL, TP, lots and time. Close: the trade is closed with MT5's exit, time, lots and net P&L (commission + swap included); you mark the exit rules and press Log. No checklist: the position waits in the **MT5 Inbox** (Trades page): attach, log as "no checklist" (every entry rule broken), or dismiss. First run sends all history (deduplicated per account + ticket). A challenge's **MT5 account number** routes that account's trades to it. Every send (and a heartbeat once a minute while idle, EA 1.18+) carries MT5's live **balance and equity**; the challenge page shows them under *Current balance* and warns when they differ from the calculated balance (e.g. Inbox trades not logged yet); challenge cards and the All accounts table show it too, and the EA panel shows Balance / equity. EA 1.20 hardening: a position TradeGate refuses is isolated and skipped (never blocks the queue), at most 20 requests per timer tick, batch size grows back after errors, only a JSON `ok:true` reply counts as sent, catch-up from the last accepted sync after a restart plus a 1-day rescan every 10 min, lots sent with 8 decimals, first deposit cached. Server: heartbeats only store the balance (no table reads), soft-delete/alert purges run once a day, EA trade writes never overwrite a newer edit; sync pulls once a minute in hidden tabs. **Trailing stops (EA 1.21):** R is always measured from your **initial** stop: the EA sends `sl` = the stop on the entry deal and `sl_now` = the current or closing stop; the server keeps the first stop it ever stored for a position; a close at a moved stop is labelled **trailed stop**. EAs older than 1.21 send only the current (maybe trailed) stop: Settings warns and asks you to update; the Inbox has an **Initial SL** box to correct it before logging. EA 1.21 also catches up closes of trades opened days earlier, reports its version, and skips a position that keeps causing server errors (5 tries) instead of blocking the queue. **EA 1.22:** history times are converted with the broker's offset *for that week* (measured from the forex week open on EURUSD, Sunday 17:00 New York), so trades from the other daylight-saving season are no longer an hour off; the remembered token is stored AES-256 encrypted (`MQL5\Files\TradeGateSync.key`, key tied to this terminal's data folder; the old plain-text `TradeGateSync.cred` is deleted). On a new PC or terminal, type the token in the inputs once. The MT5 import reads only the trades a batch can match (indexes from migration 0008), so a full resend stays cheap after years of history. Setup steps are in Settings → MT5 auto-import. |
| Fix English | Button on journal text boxes and trade notes: Cloudflare Workers AI (`functions/api/english.ts`, `[env.production.ai]` in wrangler.toml, free 10,000 neurons a day) corrects grammar, spelling and wording. A reply that changes a number is refused; Undo restores your text. |
| Alerts | Bell in the page header (unread count, latest 30, Mark all seen) and Web Push on each device that turns it on (Settings → Alerts; payload-free VAPID push, keys in Pages secrets `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_JWK`; the service worker `public/push-sw.js` fetches `/api/notifications?recent=1`). Alerts: MT5 filled a checklist entry, MT5 closed a linked trade (mark the exit rules and log it), a closed MT5 position reached the Inbox (last 24 h only, so history imports don't flood), a trade was logged (other devices; bulk logging throttled to one push per 15 s). A trade or Inbox row with an unread alert shows **New** until you open it, then **Seen**; seen state syncs (D1 `notifications`, migration 0007). Rules in `src/shared/notify.ts`. **Inactivity:** when an active prop account has 7 days or less before its inactivity limit (30 days without a trade; *Inactivity limit* under Edit rules changes it per account), one alert a day goes out (older ones are marked seen); it is checked every 6 h while MT5 (EA heartbeat) or TradeGate is open (`functions/lib/idle.ts`). The dashboard's "Since your last trade" card shows the same clock, one row per account (`idleClocks` in `src/lib/prop.ts`). |
| Settings | Pairs, theme (light/dark follows you to every device: `/api/settings/theme`), rules list, Notion mirror, data export / backup / restore. |

**Backtest trades:** Trades → **BACKTEST** → **Add backtest trade** (quick form) or **Import CSV / Excel** (a .csv or an
.xlsx, preview before saving). Header row: `pair, direction, opened_at, entry, sl, tp, risk_pct, closed_at, exit_price,
exit_reason, broken_rules, notes`. Times without a zone are read as Accra time (UTC); `broken_rules` is a list like
`E8;X5`; prices may use thousands commas; rows already imported (same pair, side, times and prices) are skipped.
**Excel log:** `python web/tools/backtest-log.py web/src/shared/rules.json TradeGate-backtest-log.xlsx` builds a
workbook with a **Trades** sheet (dropdowns, auto R), an **AI instructions** sheet (a spec an AI follows when it fills
the log for you) and a **Guide** with the rule IDs. It copies the rule IDs at build time: rebuild it after a rules change.

**Backup:** Settings → **Data, export and backup** → **Download full backup** (one file with every trade, MT5 Inbox choice, journal
week and screenshot). **Restore from backup** only adds or updates records newer than what you have, so an old
backup never overwrites recent work. A banner reminds you after 7 days without a backup. CSV and JSON trade exports
are there too.

## Probabilistic targets (the badge at the top)

Lock yourself to something you do for up to 12 months. **Once locked, nothing in the app can change or remove it before it ends**;
the check screen shows exactly what will be blocked, then waits 10 seconds.

| Target | What the app refuses (live trades only) |
|---|---|
| Trade only these pairs | Starting or switching a checklist to another pair |
| Enter only on these days and hours (UTC) | Opening a trade outside them |
| At most a number of trades a day | Opening one more on the same UTC day |
| Enter only with every rule ticked | "Take anyway" |
| My own words | Nothing: a reminder only, unless you press **Turn into a rule** |

- **Turn into a rule** (`web/functions/api/promise-ai.ts`): the same free AI as Fix English fills in the matching target from your words and says what it can't cover. You check and edit it; the AI never locks anything.
- Never blocked: backtests on any pair (add pairs in Settings at any time), closing, logging, and anything MT5 sends. A trade taken in MT5 against a target is recorded and shows as "Broken".
- A trade taken against a target at a broker without MT5 sync can't be entered by hand.
- Checklists started before the target are not affected. It also blocks offline, once the device has seen the target.
- Code: `web/src/shared/pledge.ts` (all rules), `web/functions/api/promises.ts` (list and add; there is no edit or delete), table `promises`. In code they are called promises or pledges.

## Profile and logging out (Settings, or your photo in the menu)

- **Photo and trading name** show in the menu on every device. The photo is cropped to a circle and stored small in the `trader` setting (not in backups).
- **Log out** first saves everything; if something can't be saved, it stops and removes nothing. Then it turns this device's alerts off, removes its
  copy of your data (the app works offline from it) and signs you out. Cloudflare ends the sign-in on **all** devices at once; the others keep their
  data and ask you to sign in again. MT5 keeps syncing: it has its own token. Code: `web/src/lib/logout.ts`, `web/functions/api/signout.ts`.

## Install the desktop app

1. Get the installer:
   - **Release:** GitHub → Releases → latest `vX.Y.Z` → download the `.msi` (or `-setup.exe`).
   - **Test build:** GitHub → Actions → desktop-installer → a green run → Artifacts →
     `tradegate-windows-installers` (a .zip; extract it).
2. Run it. The installer is unsigned, so Windows SmartScreen shows "Windows protected your PC":
   click **More info → Run anyway**. This is needed once per installer version.
3. On first launch, log in with your email + the one-time PIN Cloudflare emails you. From 1.1.0 the desktop app
   submits the PIN by itself as soon as the 6th digit is typed or pasted. The session lasts 1 month.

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

## Install the Android app

On the phone, download **TradeGate-<version>.apk** from the latest `android-v*` release on GitHub
(Releases), open it, allow "Install unknown apps" when Android asks, tap **Install**. It opens
`https://tradegate.cc.cd/` full screen in Chrome/Brave/Edge; sign-in, alerts and offline work as on the
website. Build, signing and key backup: [`android/README.md`](android/README.md).

## Look and feel

On desktop the menu is a slim icon rail so pages get the full width; hovering it (or tabbing into it) opens it over the page with labels. Phones and narrow windows keep the top bar.

Design, layout and type follow the original reference design (Funnel Display headings, Funnel Sans text, DM Mono
numbers). Light mode keeps the original blue colours; dark mode uses "Ink & amber" (ink surfaces, one amber accent,
green/red for results, rust for warnings, ink text on amber buttons). The logo is blue and white (app,
favicon, icons, desktop app); in dark mode the app and the browser tab show it as ink on amber. The finish is Apple-like: frosted cards over a soft glow, glass (blurred) menus and pop-ups, round buttons; the
font stays Funnel because Apple's licence does not allow San Francisco on websites. The browser bar keeps its default colour (no theme-color). Colour tokens live in
`web/src/styles/tokens.css`. The journal PDF uses Aptos. The backup reminder shows for 8 s when the site opens (once
per visit) and stays in the alerts bell's dropdown until a backup is downloaded. The app checks for a new version
every time it opens.

## Use it in the browser (Chrome / Edge / Brave)

Open `https://tradegate.cc.cd/overlay` and click **Pop out**: the overlay moves into a small
Picture-in-Picture window that Windows keeps above MT5. **Back** (or closing it) returns it to the tab.
Keep the tab open; closing the tab closes the pop-out. The pop-out gets a copy of the page's already-loaded styles (no re-download), so it stays styled even when the Cloudflare sign-in has expired.

Keyboard: `1`–`9` tick rules (exit step: cycle Followed/Broken/N/A), `Enter` next step, `Esc` cancel/reset.

## Day-to-day: deploy a web change

From `web/` (PowerShell):

```powershell
npm test                 # unit tests
npm run build; powershell -File e2e\run.ps1   # browser tests (31 suites, ~15 min), each on a throwaway local database
npm run deploy           # type-check, build, upload to Cloudflare Pages
```

Browser tests need Microsoft Edge and `npm install` once in `web/e2e`. They never touch the live site; output
(databases, screenshots, logs) goes to `web/e2e/out/`. Run one suite with `-Suites alerts-e2e`.

If you added a migration in `web/migrations/`, apply it **before** deploying:
`npm run db:migrate:remote`.

**Undo a bad deploy:** Cloudflare dashboard > Workers & Pages > tradegate > Deployments > an earlier one > *Rollback*.
**Undo a bad database change:** `npx wrangler d1 time-travel info tradegate --timestamp=<before it>`, then the `restore` command it prints
(this rolls the whole database back; download a full backup in Settings first). Cloudflare's free plan only goes back 7 days.

## Keeping it running for years

| When | What | If you skip it |
|---|---|---|
| Every month | Settings → **Download full backup**; keep the file somewhere other than this PC (e.g. Google Drive) | Mistakes older than 7 days cannot be undone |
| Before **2027-12-06**, then yearly | Renew `tradegate.cc.cd` at dnshe.com (free) | The address stops working. Your data is safe: use `https://tradegate-7bv.pages.dev` until it is fixed |
| Once | Copy the folder `C:\Users\<you>\.tradegate` (Android signing key + password) to a safe private place, never into git | With the key lost, the Android app can never be updated, only uninstalled and replaced |
| When Settings warns (400 MB) | Delete old screenshots or move to a paid plan (free database: 500 MB) | New saves stay on the device and stop syncing |
| When **Fix English** or **Turn into a rule** stops answering | Cloudflare retired the models: put current names in `functions/lib/ai.ts` (`npx wrangler ai models list`) | Only those two buttons stop; everything else works |
| Once | Cloudflare Zero Trust → Access → Service credentials → Service Tokens: check that **TradeGate MT5** is Non-expiring | If it has an end date, MT5 import stops that day; trades already saved are safe |
| About twice a year | `npm update` in `web/`, run all tests, deploy | Nothing breaks by itself, but later updates get harder |

Load test: `TRADES=3000 POSITIONS=6000 node e2e/years-e2e.mjs` against a local server (~10 years of trading). It prints timings, not PASS/FAIL.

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
   then `npm run deploy`. Note the `*.pages.dev` URL. The desktop start page opens the address in
   `ORIGIN` in `desktop/static/index.html` (currently `https://tradegate.cc.cd`).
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

6. **Custom domain** (`tradegate.cc.cd`, free from dnshe.com):
   - Cloudflare → **Add a domain** → `tradegate.cc.cd` → Free plan → copy the two nameservers
     (`harvey.ns.cloudflare.com`, `karina.ns.cloudflare.com`) into dnshe → domain → **Name servers**. Wait for "Active".
   - Pages → tradegate → **Custom domains** → add `tradegate.cc.cd`.
   - Access → the **same** TradeGate application → add public hostname `tradegate.cc.cd` (same app = same AUD,
     so `ACCESS_AUD` stays valid).
   - A free domain only works behind Access if Cloudflare's free plan accepts it as a zone, i.e. its suffix is on the
     Public Suffix List (`.cc.cd`, `.us.ci`, `.pp.ua`, `.dpdns.org` are; `isroot.in` is not). It lasts 1 year: renew it
     in the dnshe dashboard (free) before it expires (2027-12-06).
7. **Sign-in page branding** (optional): Zero Trust → Settings → Custom Pages → Access login page → organization
   name `TradeGate`, logo URL
   `https://raw.githubusercontent.com/karimdimahabdullah/TradeGate/main/web/public/icon.png` (must be public; the
   app itself is behind the login), background `#F8FAFC`, accent `#2563EB`.

Every `/api/*` request re-verifies the Access JWT (signature, audience, issuer, expiry, email).
Without valid secrets the API returns 401: it fails closed.

## Local development

```powershell
cd web
npm run db:migrate:local
npm run build
npx wrangler pages dev dist --binding DEV_NO_AUTH=1   # auth bypass works on localhost only
```

## Notion sync (one-way mirror)

Logged trades are copied into a Notion database: new and edited trades are created/updated, deleted trades are
archived. TradeGate stays the source of truth; if you delete a row by hand in Notion, the next edit restores it.
The Notion token lives only in Cloudflare; the browser never sees it.

Setup (once):
1. Notion → **Settings → Developer → Personal access tokens → New token** (workspace `fx_0`). Copy it.
2. Cloudflare → Workers & Pages → tradegate → Settings → **Variables and secrets** → Add → Type **Secret**,
   name `NOTION_TOKEN`, paste the token → Save. Then redeploy (`npm run deploy`).
3. In Notion, create an empty page (e.g. "TradeGate") and copy its link (Share → Copy link).
4. TradeGate → Settings → **Notion mirror** → paste the link → **Create database & sync**. This creates the
   database "TradeGate trades" in that page and queues every logged trade.

Day to day nothing is needed: each save sends that trade within seconds. **Sync now / retry** sends anything still
waiting (e.g. after Notion was down); **Resync all** re-sends everything. Failures are listed with Notion's error.
Trade ID is the database title, so re-sending never creates duplicates. Requests are spaced 350 ms apart (Notion's
rate limit) and each trade is retried up to 8 times.

Journal weeks and screenshots are not mirrored (backup covers them).
