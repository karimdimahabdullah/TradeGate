# TradeGate backend and sync audit (2026-12-08)

Scope: `web/functions/**`, `web/migrations`, `src/lib/{sync,alerts,db}.ts`, `public/push-sw.js`. Lenses: backend engineer, production readiness. Read-only. "Unverified" means it depends on production data or device behaviour that I could not check.

## High

**H1. Trade edits made offline can disappear into a conflicts table with no UI.** `src/lib/sync.ts:264-269` (also `:155-160` for docs), `src/lib/db.ts:12`. Example: the network drops while a trade is open, and you tick rules or write notes. Meanwhile the EA (`functions/api/import/mt5/index.ts:84-91`) fills the entry or closes the trade with a newer server `updated_at`. When the phone reconnects it gets a 409, the server copy replaces your copy, and your edits go to `db.conflicts`. Nothing reads that table: no view, no restore, and it is not in the backup. The banner (`overlay/Overlay.tsx:374`) points you to something you cannot open. This breaks the "no trade lost" rule.
Fix: on a trade 409, merge your fields (ticks, notes, broken rules, exit reason) onto the server copy and queue it again. Also add conflicts to the backup.

**H2. Screenshots stored in D1 will eventually stop every write.** `functions/api/images/[id].ts:18`. A free D1 database is capped at 500 MB, and each image is up to 1.2 MB of WebP (`src/lib/images.ts:6`). Weeks purged after 30 days never delete their images (`functions/api/trades/index.ts:24-31`). Once the database is full, trade PUTs fail as well. Trades stay safe in the local outbox, but nothing syncs. *Unverified:* the current size. Check it with `wrangler d1 info tradegate`.
Fix: move images to R2 (10 GB free), or at minimum delete orphaned images and warn when the database passes 400 MB.

## Medium

**M1. The device and the server can disagree about push subscriptions.** `src/lib/alerts.ts:9-14,26,34`, `public/push-sw.js`. The server deletes a subscription on 404/410 (`functions/lib/push.ts:60`). The device still shows "on" because it only checks its local `getSubscription()`, and the endpoint is never sent again. There is no `pushsubscriptionchange` handler, so when FCM rotates the subscription on the Android phone, alerts stop with no sign.
Fix: on app start, POST the existing subscription (the upsert is idempotent), and add a `pushsubscriptionchange` handler that subscribes again and POSTs.

**M2. Persistent storage on the phone is not confirmed.** `src/lib/db.ts:43`. Unsynced trades exist only in IndexedDB. `persist()` is requested but the answer is never checked. Android Go devices have little storage and evict data aggressively. *Unverified* for the Brave TWA.
Fix: show the result of `navigator.storage.persisted()` in Settings and warn when it is false.

**M3. Server errors look like "offline", and nothing is logged.** `src/lib/sync.ts:175,287,290`. A pull that gets a 500 returns `false`, and the status then reads `offline`. No function logs anything, and errors swallowed by `.catch(()=>{})` disappear (`trades/index.ts:31`, `trades/[id].ts:37`). purge_last has already moved forward at that point, so a purge that fails is skipped for the whole day.
Fix: return `error` when the server answered but was not OK, and add `console.error` in the catch blocks (Workers Logs are free).

## Low

- **L1** `src/lib/sync.ts:295-306`: the trade `pull()` loop has no upper bound and no check that the cursor moved, unlike `pullDocs`. If 500 or more rows share one `synced_at` (a future backfill could do this), it requests forever and burns the 100k/day quota. Fix: copy the `pages < 50` and `cursor === since` guards. Related: `migrations/0002_synced_at.sql:2` left old rows with `NULL` `synced_at`, and `>= ''` never returns them to a new device. *Unverified:* check with `SELECT COUNT(*) FROM trades WHERE synced_at IS NULL`.
- **L2** `import/mt5/index.ts:10,74`: the server accepts 500 positions per request but runs one query per position. The D1 free tier allows about 50 queries per invocation (*unverified*). This only works because the EA sends batches of 10. Fix: cap at 40 on the server, or read with one `IN (...)` query.
- **L3** `import/mt5/index.ts:63-65`: each 10-minute catch-up reads every LIVE trade and every position, which is 144 × (trades + positions) rows a day. That stays under 5M reads/day until about 34k rows (around 7 years). Fix: query only open trades and the positions in this batch.
- **L4** `images/[id].ts:12`: no size check on the server. Images over 2 MB get a raw 500 from D1. Fix: return 413 above 1.9 MB.
- **L5** `trades/[id].ts:23-32`: the trade upsert and the alert batch are not atomic. If the alert write fails, the client retries, `prev` now reads LOGGED, and the alert is lost. This affects alerts only, not trades.
- **L6** `api/prices.ts`: the Yahoo chart endpoint is unofficial and can disappear. If it does, only the price reference is lost.
- **L7** `push-sw.js:101` and `notifications/index.ts:9`: a push delivered more than 10 minutes late shows the generic text.

## Checked and fine

- Access JWT checks issuer, aud and RS256, and fails closed when secrets are missing.
- The service token is limited to `POST /api/import/mt5`.
- `DEV_NO_AUTH` only works on localhost.
- Last-write-wins upserts include `WHERE`.
- The import batch is atomic.
- Notes use deterministic IDs.
- 404/410 subscriptions are removed.
- The VAPID `exp` is under 24 hours.
- 400 responses retry with backoff and are never dropped.
