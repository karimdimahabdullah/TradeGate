# Production Readiness Audit: TradeGate (repo health + uncommitted changes of 2026-12-08)

**Perspective**: Production Readiness Engineer
**Date**: 2026-12-08
**Scope**: `C:\checklist app` at HEAD `6b5a8cc` plus the uncommitted working tree (35 modified files; re-read at time of writing, including the newer `DELETED_KEEP_MS = 365 d` / `ORPHAN_IMAGE_KEEP_MS` change)
**Checks run**: `npx vitest run`: 22 files, 312 tests, all pass. The e2e suites were not run (they need Edge and about 12 minutes).

## Plan Summary
Today's diff changes sync status handling (`auth` on pull), the outbox "gone" handling, the SW update policy, MT5 initial-stop/trailed-stop semantics (EA 1.21 plus server), push "recent" filtering, retention constants and the e2e runner. Production risk sits where three things meet: the EA rewrites rows, the device outbox applies last-write-wins (LWW), and long-lived windows (overlay, TWA) run old or new code.

## Files Reviewed
| File | Production Role | Risk |
|------|----------------|------|
| web/src/lib/sync.ts | Outbox push/pull, conflict handling, sync lock | High |
| web/functions/api/import/mt5/index.ts, [id].ts | EA ingest, Inbox LWW | High |
| web/src/app/mt5/Mt5.tsx | Inbox actions (log / attach / dismiss) | High |
| web/src/main.tsx, web/vite.config.ts | SW registration / autoUpdate | Medium |
| web/public/push-sw.js, functions/api/notifications/index.ts | Web Push display | Medium |
| web/functions/api/trades/index.ts, web/src/shared/settings.ts, web/src/lib/backup.ts | Retention / purge | Low (improved today) |
| web/functions/api/_middleware.ts, functions/lib/access.ts | Auth gate, open-redirect fix | Low (fix is correct and tested) |
| web/public/TradeGateSync.mq5 / .ex5 | EA 1.21 | Medium |
| web/package.json, README.md, .github/workflows | Deploy path | Medium |
| web/e2e/run.ps1 | Test runner on the owner's machine | Medium |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)
| # | Issue | File(s) | Production Failure Mode | Fix |
|---|-------|---------|------------------------|-----|
| 1 | **An EA rescan quietly reverts Inbox decisions, so the same trade can be logged twice.** Every EA send upserts each position with `updated_at = later(prev.updated_at)` (server now), even when nothing changed. EA 1.21's `QueueSince` now also queues positions with a *close* deal in the window (mq5:391), so a position closed in the last 24 h is rewritten every 10 min. That is exactly the window in which you work the Inbox. An Inbox action queued while offline, or from a phone whose clock runs behind, carries an older `updated_at`. The PUT returns 409, and `pushDocs` keeps the **server** copy and drops yours. | functions/api/import/mt5/index.ts:110-112; functions/api/import/mt5/[id].ts:18-23; src/lib/sync.ts:174-177; src/app/mt5/Mt5.tsx:71-73 | You tap "Log as no checklist". The trade is created (Mt5.tsx:71, random UUID), but the position's `inbox:'logged'` loses the 409 and the row comes back as `pending` with `trade_id:null`. It shows in the Inbox again, you log it again, and the duplicate LIVE trade skews R stats and the prop-challenge evaluation. A dismissal comes back the same way. | (a) Server: skip the mt5_positions upsert when `doc`, `trade_id` and `inbox` are unchanged. This also stops pull traffic and D1 writes. When it must write, keep `updated_at` unless the inbox or link changed. (b) Client: on an mt5 409, merge instead of letting the server win. `inbox` values `logged`/`dismissed`/`linked` + `trade_id` from the local copy win, because the EA never sets them. (c) Save the trade and the mt5 doc in one Dexie transaction (Mt5.tsx:71-73). |
| 2 | **No timeout on any sync request, behind a single global lock.** `push()` and both pulls call `fetch` without `AbortSignal.timeout`. `sync()` returns the in-flight `running` promise to every caller. | src/lib/sync.ts:29, 194, 342 (lock 265-270) | A request that never completes holds the lock: a Brave TWA network switch, a captive portal, or a half-open TCP connection after the phone sleeps. It stays held until the browser gives up, which can take minutes, or not at all on some Android stacks. All later triggers (15 s timer, focus, online) only set `again`. The status stays "syncing", nothing pushes, and trades logged on the phone don't reach the desktop or the prop evaluation. No data is lost (everything stays local), but the app looks synced when it isn't. | Pass `signal: AbortSignal.timeout(20_000)` in `push` and in both pulls (60 s for image uploads). An abort already maps to `offline` in `push` (catch) and to `false` in `step`. |
| 3 | **The "never reload in the overlay" promise is false.** `main.tsx` skips the update check only in the overlay. But `registerType: 'autoUpdate'` without `onNeedReload` runs `window.location.reload()` on *every* client when another tab activates a new SW (`event.isExternal`; node_modules/vite-plugin-pwa/dist/client/build/register.js:41-45). | src/main.tsx:13-15; vite.config.ts:9 | The desktop overlay is open next to a browser tab of the app. You come back to the tab after 30+ min, the tab finds a deploy, and the new SW activates. The overlay reloads mid-checklist and loses the unsaved setup state (pair, direction, typed prices). A push event can trigger the same browser update check. | Pass `onNeedReload` to `registerSW`. In `/overlay`, or while an entry form has unsaved input, set a flag and reload only when `document.hidden` or once the trade is saved. Elsewhere, keep `location.reload()`. |
| 4 | **Deploys are not reproducible or gated.** `npm run deploy` = `tsc + vite build` + `wrangler pages deploy dist` straight from the working tree. Tests, e2e and "migrations applied?" are manual README steps (README.md:86-96). There is no web CI workflow (only android.yml and desktop.yml). Right now 35 files are uncommitted. | web/package.json:12; README.md:86-96; .github/workflows/ | Whatever is deployed today matches no commit, so "roll back to the last good version" can't be done from git, and a bisect can't reach what users are running. A deploy before `db:migrate:remote` serves code that queries missing columns: 500s, the outbox backs off up to 1 h per record (sync.ts:57-67), and the EA queue stalls. A Pages rollback does not undo D1 migrations. | Make `deploy` refuse a dirty tree and run the tests: `git diff --quiet && npm test && npm run build && wrangler d1 migrations list tradegate --remote` (fail if any are pending) `&& wrangler pages deploy dist --commit-hash $(git rev-parse HEAD)`. Optionally add a `web.yml` CI job that runs `npm test` and `npm run build` on push. Keep migrations additive (as 0001-0007 are) so a rollback still works. |

## Recommendations
| # | Issue | Why | Fix |
|---|-------|-----|-----|
| 1 | Push can now show a ghost "New trade activity" notification. `recent=1` now returns only unread alerts (notifications/index.ts:65). If you already saw the alert on another device before a late push lands (Android Doze delays pushes for minutes), `notes` is empty and push-sw.js:17 shows the generic alert. | Regression from today's diff. Before, the "already shown → refresh quietly" path handled this case. | In `recent`, return the newest few regardless of `read_at`, plus a `read` flag. In push-sw.js, show only unread ones, and if none remain, re-show the newest quietly (same tag) instead of the generic text. |
| 2 | e2e/run.ps1:22-23 and 54-55 kill **every** `node.exe` whose command line contains `wrangler`, and every `workerd`, machine-wide, once per suite. | This also kills a concurrent `wrangler pages deploy` or `wrangler d1 migrations apply --remote` you run in another terminal. A remote migration killed between executing the SQL and recording it in `d1_migrations` blocks every later migration. | Kill only the processes holding port 8788 (lines 24-29 already do that), or match `--port 8788` in the command line. |
| 3 | Free-tier request budget. One visible client makes 5 GETs every 15 s (sync.ts:330, 366): 28,800/day. Add `/api/prices` every 30 s (prices.ts:32, 2,880) and `/api/import/status` every 60 s (Mt5.tsx:38, 1,440): about 33k/day per always-visible window. | An always-on-top desktop overlay, plus a visible tab, plus the phone during sessions gets close to the 100k/day Functions limit. Past it, every API call fails until UTC midnight, including EA imports. | Pull the 4 doc kinds through one `/api/sync?since=…` endpoint (5 requests become 1), or back off to 60 s when the last 3 rounds pulled nothing. Skip Mt5.tsx:38 polls while `document.hidden`. |
| 4 | `/api/health` never touches D1 (health.ts:2). | The EA and you can't tell "D1 down or over quota" from "up": health stays green while every write fails. | `await env.DB.prepare('SELECT 1').first()` and return 503 on failure. |
| 5 | `isGone` deletes the local mt5 doc on 404 (sync.ts:304-307). The server never purges mt5_positions, so a 404 only happens after a D1 restore or reset. | Your Inbox decision is dropped without a trace, and the EA re-creates the row as `pending`. | For `mt5`, put the doc into `db.conflicts` before deleting it, the same as the 409 path. Or limit `isGone` to `note`. |
| 6 | No outbound timeouts in Functions: functions/api/prices.ts:16 and functions/lib/notion.ts:82. | A slow upstream holds the request open: the overlay's price fetch hangs, and a Notion drain can use up the `waitUntil` budget. | `signal: AbortSignal.timeout(8000)` on both. |
| 7 | Server observability is ad-hoc `console.error` strings (trades/index.ts:33-34, [id].ts:46). Client sync errors exist only in the in-memory status (sync.ts:76). | Nothing tells you that the daily purge or the Notion mirror has been failing for a week, or that a phone's outbox has been stuck for days. | Log JSON (`{evt, err, id}`) and enable Workers Logs for the Pages project. In Settings, show the age of the oldest outbox entry and a "last successful sync" time (stored in `db.meta`). |
| 8 | The committed `.ex5` can't be checked against the 1.21 source: the binary contains no readable version string. | If it was built from 1.20, users download an EA without `sl_now` and without the close-deal rescan. The server copes (mt5.ts:441 falls back), but the panel's version label would be wrong. | Show the running EA version in the import response or heartbeat (have the EA send `ea_version`), and show it in Settings → MT5. Rebuild the `.ex5` in the same commit as any `.mq5` change. |
| 9 | Stale retention comment: backup.ts:181-182 still says "older than 30 days" and "the server purges its copy too". The constant is now 365 days (settings.ts:23). | Misleads the next change to retention, and the server/device purge pairing is load-bearing for tombstones. | Update the comment to refer to `DELETED_KEEP_MS`. |
| 10 | Each EA batch re-reads every LIVE trade, plus one SELECT per position (import/mt5/index.ts:70, 81). It runs every 10 min (rescan) and on every fill. | Fine today. Reads grow linearly with the journal (144 × N rows/day just from rescans), and the per-position SELECT counts against the per-invocation D1 query limit if the batch size (mq5:18, 10) is ever raised. | Fetch `prev` rows with one `WHERE id IN (…)` query. Select only trades with `state IN ('DRAFT','TRADEABLE','OPEN','CLOSED')`, or trades opened in the last 7 days, for matching. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| 1 | Version skew guard: the client sends `X-TG-App: <build hash>`, and the server answers 426 for builds older than N | Old overlays and TWAs that never reload can't keep pushing shapes the server has since tightened. |
| 2 | `dayCache` in shared/prop.ts:109 is cleared wholesale at 50k entries | Fine. An LRU isn't worth it. Noted only so nobody "fixes" it. |

## Failure Mode Analysis
| Scenario | What Fails | User Impact | Recovery | Plan Handles It? |
|----------|-----------|-------------|----------|-------------------|
| Inbox action while offline; EA rescans before reconnect | PUT gets 409; server copy wins | Position back in the Inbox; duplicate trade logged | Manual delete of the duplicate | **No** (Critical 1) |
| Phone network hangs mid-request (TWA, switching Wi-Fi to mobile) | `fetch` never settles; sync lock held | "Syncing…" forever; nothing reaches other devices | Kill or reload the app | **No** (Critical 2) |
| Deploy while the overlay is open next to a returning browser tab | New SW activates and reloads all clients | Overlay entry form wiped mid-trade | Re-enter it | **No** (Critical 3) |
| Deploy without applying a new migration | Functions query missing columns and return 500 | Sync errors; outbox backoff up to 1 h; EA queue stalls | Apply the migration; reload to reset the backoff | Manual README step only (Critical 4) |
| Access session expires | Pull returns an opaque redirect | Now shows "Sign in again" (fixed today in sync.ts:195, 333) | Sign in | Yes |
| Seen alert purged on the server while a "seen" is still queued | PUT returns 404 "unknown notification" | Before: permanent "Sync error". Now dropped. | Automatic | Yes (sync.ts:293-307) |
| A real 404 from a missing route after a bad deploy | 404 without the exact error text | Queue kept (isGone regex is exact) | Redeploy | Yes |
| Device offline for months, then edits a trade deleted elsewhere | Tombstone kept 365 d, so the pull delivers the delete | Correct up to 1 year; resurrection only after more than a year offline | Automatic | Yes (settings.ts:21-23) |
| EA 1.20 still running after the 1.21 server deploy | `sl` = current (trailed) stop; no `sl_now` | First link may take a trailed stop as the initial one; later sends keep the stop (`firstLink`) | Edit the SL by hand | Partly (mt5.ts:157, 441) |
| Daily purge batch fails | `console.error` only; `purge_last` already advanced | Purge skipped for 24 h | Next day | Yes, but nothing tells you (Rec 7) |
| D1 over the daily quota / Functions over 100k requests | All API calls fail | Local-first app keeps working; EA retries | Wait until UTC midnight | Degrades; health check blind (Rec 3, 4) |
| Push arrives after you already saw the alert | `recent` returns nothing | Generic "New trade activity" ghost notification | Ignore it | **No** (Rec 1, regression today) |
| e2e run alongside a remote migration | run.ps1 kills wrangler | Half-recorded D1 migration | Fix `d1_migrations` by hand | **No** (Rec 2) |

## Environment Checklist
| Concern | Dev | Prod | Gap? |
|---------|-----|------|------|
| File paths | `wrangler pages dev dist --persist-to e2e/out/db-*` | Pages + D1 binding (wrangler.toml) | No |
| Network | 127.0.0.1:8788, no Access (DEV_NO_AUTH works on localhost only, _middleware.ts:12) | Access JWT on every /api call; service token only for POST /api/import/mt5 | No. The local-only bypass is correctly bound to the hostname. |
| Permissions | DEV_NO_AUTH=1 in .dev.vars | Access secrets; fails closed with 401 | No |
| Config | .dev.vars | Pages secrets (ACCESS_*, VAPID_*, NOTION_TOKEN, ACCESS_SERVICE_CLIENT_ID); missing optional ones turn their feature off | Minor: nothing checks that secrets are present at deploy time |
| Build output | `dist` from the working tree | Same `dist` uploaded as-is; no commit hash | **Yes** (Critical 4) |
| Migrations | `--local` for each e2e suite | Manual `db:migrate:remote` before deploy | **Yes** (Critical 4) |
| Timeouts | Localhost never hangs | Mobile networks do | **Yes** (Critical 2) |
| Long-lived clients | Fresh page each e2e run | Overlay / TWA / Tauri open for days | **Yes** (Critical 3, Nice 1) |

## Verdict Details
- E2E Flow: CONCERNS (an Inbox decision can be reverted by the EA rescan; Critical 1)
- Error Recovery: CONCERNS (no fetch timeouts; Critical 2)
- Data Integrity: CONCERNS (duplicate logged trade via the 409 server-wins path; tombstones and purge are now sound)
- Environment Parity: CONCERNS (dirty-tree deploys, manual migration ordering, long-lived clients)
- Observability: CONCERNS (health doesn't check D1; string logs; nothing to alert on stuck outboxes or a failing purge)

What went well today: the open-redirect hardening in access.ts:60-62 (with tests), the exact-match `isGone`, the 365-day tombstones that close the resurrection window, `applyEntry` returning null on no-op (no re-sync churn on trades), and `MAX(synced_at)` without `COUNT(*)` on the minute poll (covered by the `mt5_synced` index).
