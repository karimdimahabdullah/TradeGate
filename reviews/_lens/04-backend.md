# Lens 04: Backend engineering audit (repo health + uncommitted changes)

**Perspective**: Senior backend engineer (error paths, resource lifecycle, protocol)
**Date**: 2026-12-08
**Scope**: `desktop/src-tauri/src/main.rs`, `src/pin-autosubmit.js`, `tauri.conf.json`; `android/.../TradeGateLauncherActivity.java`; `web/functions/**`, `web/migrations/*.sql`, `web/src/shared/{mt5,prop,settings}.ts`, `web/public/TradeGateSync.mq5` (EA 1.21). The working-tree diff was read in full (`git diff`). Read-only: no source edited.

## Summary
The backend is a thin, well-guarded single-user stack. Every route re-verifies the Access JWT (`_middleware.ts:15-26`). The service token may only `POST /api/import/mt5`. Every sync write is a last-write-wins upsert with a `WHERE`. The import is one D1 batch. The Tauri shell exposes no IPC: there is no `capabilities/` directory and no commands. Today's diff makes four changes: EA 1.21 sends the initial stop as `sl` and the trailed stop as `sl_now`; the server takes MT5's stop only on the first link; tombstones are kept for 365 days; `isGone` handles server-purged notes. Three problems are real: the initial-stop fix still gives a trailed winner −1R when the stop was attached after entry; the longer tombstone retention also keeps the screenshots of deleted weeks for a year; and one 5xx can block the EA's whole queue.

## Files Reviewed
| File | Backend role | Risk |
|------|-------------|------|
| `web/functions/api/import/mt5/index.ts` | EA ingest, matching, auto-close, alerts | High (changed) |
| `web/src/shared/mt5.ts` | EA payload validation, R / exit-reason maths | High (changed) |
| `web/public/TradeGateSync.mq5` | EA: queue, retry, wire format | High (changed) |
| `web/functions/api/trades/index.ts` | trade pull + daily purge | Medium (changed) |
| `web/src/shared/settings.ts`, `web/src/lib/backup.ts` | retention constants, local purge | Medium (changed) |
| `web/src/lib/sync.ts` | outbox push/pull, `isGone`, auth state | Medium (changed) |
| `web/functions/api/trades/[id].ts`, `images/[id].ts`, `notifications/*`, `import/status.ts`, `lib/access.ts`, `lib/push.ts`, `_middleware.ts` | API surface | Low–Medium |
| `web/migrations/0001–0007` | schema / indexes | Low |
| `desktop/src-tauri/src/main.rs`, `pin-autosubmit.js`, `tauri.conf.json` | desktop shell | Low |
| `android/.../TradeGateLauncherActivity.java` | TWA launcher watchdog | Low |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)
| # | Issue | File(s) | Failure mode / impact | Fix |
|---|-------|---------|-----------------------|-----|
| C1 | **The "initial stop" is still the trailed stop when the SL was not on the entry deal.** `sl_in` is read only from the entry deal's `DEAL_SL`. A market order with the SL dragged on afterwards (very common) has `DEAL_SL = 0`, so line 276 falls back to `sl = sl_now`, which is the trailed or at-close stop. The server stores the doc again on every send (`import/mt5/index.ts:108,110-112`) and keeps no earlier `sl`. | `web/public/TradeGateSync.mq5:238,256,276`; `web/src/shared/mt5.ts:203`; `import/mt5/index.ts:108` | For an Inbox position logged with "Log as no checklist" and no typed SL, `noChecklistTrade` uses `p.sl`, which is the trailed stop. A long from 2000 trailed to 2015 and closed there gives `(2015−2000)/(2000−2015) = −1R`, and `guessExitReason` says "SL hit". This is the bug the change set out to fix. R statistics and prop metrics are wrong without any warning. | Server, one line: keep the first non-null stop. In the loop, `const prevDoc = prev && JSON.parse(prev.doc); const doc = { ...p, pair, sl: prevDoc?.sl ?? p.sl };` (the EA's first send of an open position carries the stop it had then). EA (better): when `sl_in == 0`, read the opening order's `ORDER_SL` (`HistoryOrderGetDouble(DEAL_ORDER of the IN deal, ORDER_SL)`). Add a `mt5.test.ts` case: `sl` missing on the entry, trailed close → R > 0. |
| C2 | **Screenshots of deleted weeks are now kept for a year, not about 30 days.** Today `DELETED_KEEP_MS` went from 30 to 365 days. `purgeOrphanImages` treats every `journal_weeks.doc` as a reference, tombstones included (`SELECT doc FROM journal_weeks`, no `deleted_at` filter). | `web/functions/api/trades/index.ts:41`; `web/src/shared/settings.ts` (`DELETED_KEEP_MS`) | Images are up to about 1.2 MB each and stored in D1, which has a 500 MB free cap. Deleting weeks no longer frees space for 12 months. When D1 is full, every write fails, trade PUTs and EA imports included. This contradicts the `ORPHAN_IMAGE_KEEP_MS` comment ("unused screenshots are removed after 30 days"). | `SELECT doc FROM journal_weeks WHERE deleted_at IS NULL OR deleted_at > ?`, bound to `now − ORPHAN_IMAGE_KEEP_MS` (the 30-day Undo window). The empty-table guard in `orphans.ts:11` still applies. |
| C3 | **Any 5xx blocks the EA queue at its head, for good.** `Flush` isolates a position only on 400/413. On 500 it does `break` with `g_batch` unchanged (the halving applies only to codes `> 999` or `-1`). The heartbeat runs only when the queue is empty. | `web/public/TradeGateSync.mq5:363-374,488`; `import/mt5/index.ts:37-117` (no per-position error handling; any throw or D1 error → 500 for the batch) | One position that makes the server throw every time stops every later position from syncing: new trades, closes, and live balance/equity. The panel shows "refused (500)" forever. A possible trigger is `autoClose` dividing by zero: `mt5.ts:183` `(close − entry)/(entry − sl)` when `sl == entry` (breakeven stop taken on first link) gives `±Infinity`, or `NaN` when the close is also at entry. Unverified: whether D1 rejects NaN or Infinity in a bind. | EA: treat repeated 5xx like 400. Halve to 1, and after about 3 failures at batch 1, skip and `Print` (the 10-minute catch-up re-queues it later). Server: guard `autoClose` (`t.entry_price === t.sl → result_r: null`), and wrap each position's processing in `try`, so one bad position goes to the Inbox and does not 500 the batch. |

## Recommendations
| # | Issue | File(s) | Why | Fix |
|---|-------|---------|-----|-----|
| R1 | Every EA resend rewrites every position row and bumps `synced_at`, even when nothing changed. The catch-up re-queues the last day every 10 minutes, and since today it also queues positions that only have exit deals. | `import/mt5/index.ts:110-112`; `TradeGateSync.mq5` `QueueSince`, `OnTimer` | 144 writes a day per recent position, and every device pulls those positions again every 10 minutes. Today's `applyEntry` "same → null" fix stopped this for trades but not for positions. | Skip the position upsert when `prev` exists and `doc`, `trade_id` and `inbox` are all unchanged. |
| R2 | Each import with positions reads every LIVE trade and every linked position, then runs one `SELECT` per position. | `import/mt5/index.ts:70,72,81` | Row reads grow with the journal, and D1 has a per-invocation query limit (about 50 on free; unverified). It only works because the EA sends batches of 10, while the server accepts 500 (`mt5.ts:21`). | Lower `MAX` to about 40. Fetch `prev` rows with one `WHERE id IN (...)`. Restrict trades to `state IN ('DRAFT','TRADEABLE','OPEN')`. Add an index on `mt5_positions(trade_id)`. |
| R3 | The import's trade write can lose silently while its alert and link still happen. `UPSERT_TRADE`'s `WHERE excluded.updated_at >= trades.updated_at` gives 0 rows if you edited in the meantime (a phone clock ahead of the server), but `importNotes` still announces "entry filled", and the in-memory `trades` map is wrong for the rest of the batch. | `import/mt5/index.ts:21,96-100,109` | A misleading alert. It heals itself on the next send. | Accept this, but derive notes only after the batch: check `results[i].meta.changes`, or re-read. At minimum, note the limit in a comment. |
| R4 | The trade save and its "logged" alert are not atomic. The upsert commits, then `env.DB.batch([readForTrade, noteStmts])` can throw, giving a 500. The client retries, `prev` now reads LOGGED, and the alert is never written. | `web/functions/api/trades/[id].ts:30-42` | A lost cross-device alert and a pointless retry. | Put the alert statements into one `DB.batch` with the upsert, or wrap the alert batch in `try` and still return `ok`. |
| R5 | `PUT /api/images/:id` has no size cap. A body over D1's row/blob limit (about 2 MB) gives a raw D1 500, and the client retries it forever. | `web/functions/api/images/[id].ts:14-22` | Retries waste quota, and the error tells the user nothing. | `if (bytes.length > 1_900_000) return 413`. The client should treat 413 as permanent. |
| R6 | `import/status.ts` and `settings/[key].ts` run `JSON.parse` on stored rows with no guard. | `import/status.ts:13`; `settings/[key].ts:19` | One corrupt `mt5_account_*` or `pairs` row makes the endpoint return 500 every time (Settings, the overlay poll). | Parse inside `try`, and skip or fall back per row. |
| R7 | EA credentials and transport. The service-token secret is written in plaintext to `MQL5\Files\TradeGateSync.cred`, and `TradeGateUrl` accepts `http://`, which would send `CF-Access-Client-Secret` in clear. | `TradeGateSync.mq5:39,297-299` | The token is limited to POST import, but a leak lets anyone inject positions or trades. | Refuse a non-`https://` URL in `OnInit`. Document that the file must stay on this PC. Rotate the token if the PC is shared. |
| R8 | Desktop shell failures are silent. Hotkey registration errors are dropped (`main.rs:202-204`) although the tray labels promise Ctrl+Alt+T/P/O. The prefs write is non-atomic and its error is ignored (`:129`). `prefs.lock().unwrap()` (`:120`) panics the hotkey handler if the mutex is ever poisoned. | `desktop/src-tauri/src/main.rs:120,129,202-204` | A taken hotkey looks like a broken app, and a failed write loses the setting with no message. | Strip the shortcut text from the menu label when `register` fails, or log it. Write `prefs.tmp`, then `fs::rename`. Use `lock().unwrap_or_else(|e| e.into_inner())`. |
| R9 | Desktop builds are not reproducible. `Cargo.lock` is not committed (`git ls-files desktop`), so CI resolves `tauri = "2"` and the plugins fresh on every build. | `desktop/src-tauri/Cargo.toml` | A minor-version plugin change can ship to the installer with no review. | Commit `desktop/src-tauri/Cargo.lock`. |
| R10 | The local purge has a time-of-check/time-of-use gap. The IDs are picked by a read-only scan, then `bulkDelete`d in a later transaction without re-checking `deleted_at`. | `web/src/lib/backup.ts:189-194` | A row restored by a pull between the scan and the delete would be removed locally. Unlikely with a 365-day cutoff, but the code allows it. | Inside the `rw` transaction, `bulkGet(ids)` and re-apply `old(r)` before deleting. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| N1 | Android watchdog: if `tab.launchUrl` throws (`TradeGateLauncherActivity.java:36-40`), show a toast or finish, rather than leaving an invisible activity. | Today the user sees a blank screen with no explanation. |
| N2 | `notifications?recent=1` (`notifications/index.ts:133` in the diff) scans by `created_at` with no index. | The table is small, so this is fine for now. Add `(read_at, created_at)` if it grows. |
| N3 | `autoChallenge` INSERT runs outside the batch (`import/mt5/index.ts:61-62`). | Retries are idempotent through the lookup at `:40`, but two terminals posting at once could create two challenges. |

## Error Path Analysis
- **EA → server.** The EA builds JSON and calls `WebRequest` with a 15 s timeout (`mq5:299`). A result of `-1` shows a network or allow-list status and keeps the batch queued, halving it. 400/413 isolate the position and then skip it. **Other 4xx and 5xx `break` and retry the same head every 30 s with no limit (C3).** A 200 without `"ok":true` (the Access login page) is treated as failure with a clear status. The server's `parseImport` throws are mapped to 400 with a field path (`index.ts:32-36`). Everything after that (D1 reads, `validateRuleSet`, `JSON.parse` of settings, the batch) is unguarded, so it becomes a generic 500 with no `console.error`. Workers Logs show only the platform's stack trace.
- **Server → device (sync).** `push()` formats `HTTP <status>: <error>` (`sync.ts:37`). `isGone` matches only the exact 404 bodies `unknown notification|position` (`notifications/[id].ts:19`, `import/mt5/[id].ts:22`), so a 404 from a missing route keeps the queue. This is correct and tested (`sync.test.ts:73-76`). Pull failures throw `ServerError` and show "error". An Access redirect sets `pullAuthLost` and shows "Sign in again" (new today, correct). A 409 returns the server copy for merge.
- **Daily purge.** `purgeDaily` claims the day atomically with `purge_last`, then runs a batch whose error is caught and logged (`trades/index.ts:33`). The image purge is logged separately. If the batch fails, the day is still marked as done, so the purge waits about 24 h. That is acceptable, and it is now logged.
- **Trade save side effects.** Notion errors are caught and logged in `waitUntil`, and `wakeDevices` errors are swallowed per endpoint. An alert-batch failure after a committed upsert gives a 500 for a save that actually succeeded (R4).
- **Desktop.** `setup` errors (`?` at `main.rs:164-195`) abort startup through `.expect` with a dialog-less panic. Release builds use `windows_subsystem` and show no console, so a config-dir or window-build failure makes the app appear to vanish. Tray and hotkey actions ignore every `Result` (`let _ =`) by design.
- **Android.** The only error path is `launchUrl`'s `RuntimeException`, and it is swallowed (N1).

## Resource Lifecycle Audit
| Resource | Allocated in | Cleaned up in | Error-path cleanup | Risk |
|----------|-------------|---------------|-------------------|------|
| D1 image blobs | `images/[id].ts:21` | `purgeOrphanImages` (`trades/index.ts:40-46`) | Purge errors logged and retried the next day | **High: tombstoned weeks pin images for 365 days (C2)** |
| Soft-deleted trades, weeks, challenges | client delete → PUT | `purgeDaily` after 365 days (server), `purgeLocal` (device) | Rows still in the outbox are kept (`backup.ts:192-194`) | Low (R10 gap) |
| Seen notifications | `noteStmts` (`push.ts:36-40`) | purge after 90 days; device drops on `isGone` | Correct | Low |
| `mt5_positions` rows | import upsert | never deleted | n/a | Medium: rewritten on every resend (R1), grow forever (small) |
| `push_subs` | `POST /api/push` | 404/410 from the push service, `DELETE /api/push` | Network errors are ignored and the row is kept | Low |
| EA queue `g_queue[]` | `Enqueue` | `ArrayRemove` after a 200 or an isolated 400 | **5xx: never drained (C3)** | High |
| EA credential file | `LoadCredentials` (`mq5:39`) | never (by design) | `FileClose` on every path | Low (R7) |
| EA timer / chart objects | `OnInit` `EventSetTimer` | `OnDeinit` (`EventKillTimer`, `ObjectsDeleteAll`, restores scroll) | Correct | Low |
| JWKS cache | `access.ts:14-22` | worker lifetime | `jose` refetches on key-id miss | Low |
| Tauri window, tray, shortcuts | `setup` (`main.rs:163-205`) | Tauri on `app.exit(0)` | Single-instance plugin prevents duplicates | Low |
| `prefs.txt` | `act` (`main.rs:129`) | n/a | Write error ignored; torn write falls back to defaults (`parse_prefs`) | Low (R8) |
| Android watchdog `Runnable` | `onCreate` `postDelayed` | `onDestroy` `removeCallbacks` | Correct | Low |
| `tradingDay` cache (`prop.ts:109-120`, new) | per call | cleared above 50k entries | Bounded | Low |

## Verdict Details
- **Error Handling: CONCERNS.** Unguarded server exceptions in the import become a 5xx, and the EA never gets past it (C3). Several `JSON.parse` calls on stored rows have no guard (R6).
- **Concurrency Safety: PASS.** D1 last-write-wins `WHERE` clauses and atomic `purge_last`/`push_last` claims are correct. The Rust `Mutex` is never held across an await (there is no async). Minor: the import's trade write can race a user edit (R3).
- **Resource Management: CONCERNS.** The image retention regression (C2) and position-row churn (R1).
- **IPC/Protocol Correctness: CONCERNS.** EA 1.21's `sl`/`sl_now` contract is backward compatible (`sl_now` optional, tested), but `sl` is not reliably the initial stop (C1). No Tauri IPC is exposed (no capabilities; `csp: null` is acceptable because remote content cannot call into Rust). `pin-autosubmit.js` is limited to `*.cloudflareaccess.com`. `sameSitePath` now blocks `/.//evil.com` (tested).
- **File System Safety: PASS (minor).** Prefs path is fixed under `app_config_dir`, with no user-supplied paths. Non-atomic write (R8).
