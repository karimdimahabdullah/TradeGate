# Performance Audit: TradeGate repo health + uncommitted changes (2026-12-08)

**Perspective**: Performance Engineer
**Date**: 2026-12-08
**Scope**: `git diff` working tree (33 files) + hot paths: `web/src/overlay/Overlay.tsx`, `web/src/lib/sync.ts`, `web/src/lib/prop.ts`, `web/src/shared/prop.ts`, `web/src/lib/live.ts`, `web/src/lib/backup.ts`, `web/src/main.tsx`, pull endpoints under `web/functions/api/`.
**Target**: Android Go (Tecno Pop 8), 10-year data set (3000 trades, 6000 MT5 positions), D1 free tier (5M rows read/day).

## Plan Summary
Today's changes memoize the overlay's prop evaluations (one `evaluate` per challenge per data change instead of 2-3 per render), derive the active-trade list from one full read, memoize the Strip's `blocks()`, and cache `tradingDay()`. Verified: the memo keys are Dexie liveQuery results, which only change identity on a real table change, so keystrokes, 30 s quote polls and 60 s MT5-status polls no longer re-run the replay. What is left: the overlay's first paint and every checklist tick still pay for several full table reads, startup runs an extra full scan, and the Prop simulator is quadratic on the main thread.

## Files Reviewed
| File | Performance Role | Risk |
|------|-----------------|------|
| web/src/overlay/Overlay.tsx | Live-trading hot path: re-renders on keystrokes, quotes, DB changes | High |
| web/src/lib/prop.ts | `replay`/`evaluate`/`simulate`: full-history replays | High |
| web/src/shared/prop.ts | `tradingDay` (Intl formatting), new cache | Medium |
| web/src/lib/sync.ts | 15 s loop, 5 pulls per round, IDB transactions | Medium |
| web/src/main.tsx, web/src/lib/backup.ts | Startup: `startSync`, `purgeLocal` | Medium |
| web/src/lib/live.ts | `useLive` / `useRules` | Low |
| web/src/app/TradesPage.tsx, app/dashboard/Dashboard.tsx, app/prop/PropPage.tsx | Other full-table consumers | Medium |
| web/src/app/mt5/Mt5.tsx | 60 s status poll (shared fetch) | Low |
| web/functions/api/{trades,challenges,journal,notifications}/index.ts, import/mt5/index.ts, import/status.ts | D1 reads per poll | Low (indexed) |

## Verdict: APPROVE WITH CHANGES

The uncommitted memoization is correct and removes the per-render replay that drove the 5.6 s overlay. Three issues remain that a phone will still feel. One small regression came with the memo: "Day left" can go stale (R4).

## Critical Issues (Must Fix)
| # | Issue | File(s) | Impact | Fix |
|---|-------|---------|--------|-----|
| C1 | Overlay first paint reads the whole trades table twice, plus a third full scan at startup. `allTradesQ` (`db.trades.toArray()`) is read at Overlay.tsx:102 and `logged` re-reads ~all LOGGED trades through `[mode+logged_at]` at Overlay.tsx:134. On top of that, `main.tsx:25` runs `purgeLocal()` on every route, including `/overlay`, and `backup.ts:190` `table.filter(old)` deserializes every trade (and every week, challenge and note) just to find old deletions. | Overlay.tsx:102,134; main.tsx:25; backup.ts:190 | At 3000 trades this is about 9000 structured-clone row reads competing on one IDB connection before the overlay shows (`hidden={allTradesQ === undefined}`). This is the main remaining part of the 5.6 s on a low-RAM phone. | Derive `logged` from `allTradesQ` with `useMemo` (filter `mode`, `logged_at`, `!deleted_at`, as was already done for `active`). In main.tsx skip `purgeLocal` when `location.pathname.startsWith('/overlay')`, or run it in `requestIdleCallback`/`setTimeout(…, 30_000)`. Optional: once a day (store `lastPurgeAt` in meta). |
| C2 | Every checklist tick re-reads everything. `toggle()` → `saveTrade` writes `db.trades`. That re-fires both trade liveQueries (Overlay.tsx:102, 134), recomputes `evals` for every challenge (Overlay.tsx:115, each a full `challengeTrades` filter + replay) and `blocks()`. Dexie 4 also broadcasts the change to other open tabs, so Dashboard (Dashboard.tsx:42), Prop (PropPage.tsx:35/44) and Journal re-read 3000 trades and re-evaluate too. | Overlay.tsx:102,115,134; PropPage.tsx:44; Dashboard.tsx:42 | Keys 1-9 and clicks during a live entry each cost roughly 2 full reads + K replays here, plus a full read in every other tab. On Android Go this is visible input lag at the worst moment (entering a trade). | C1's fix halves it. Also key `evals` only on the trades that can change it: `useMemo` over `allTradesQ.filter(t => t.account_id)` hashed by `id+updated_at` of closed challenge trades, so ticking a DRAFT trade (no `closed_at`) reuses the previous Map. The cheapest version: compute a string key `closedChallengeTrades.map(t=>t.id+t.updated_at).join()` and memo on it. |
| C3 | `simulate()` is O(trading days × trades) and runs synchronously on click. For every start day (Prop `simulate`, lib/prop.ts:164-171) it filters all history (`hist.filter` + `tradingDay` per trade) and replays the window. At 10 years (~2500 days × 3000 trades) that is ~7.5M `tradingDay` calls (each builds a template-string key and does a Map lookup) plus 2500 replays. | lib/prop.ts:164-171; PropPage.tsx:562 | It freezes the main thread for seconds on desktop and much longer on a Tecno Pop 8. The UI is dead with no feedback, and Android may show "app not responding". | Precompute `day` once per trade and sort `hist` by close (one pass). Then for each start, binary-search the window bounds with `slice(lo, hi)` (O(days × log n + window)). Optional: show a "Running…" state and yield with `await new Promise(r => setTimeout(r))` every 100 starts. |

## Recommendations
| # | Issue | File(s) | Why | Fix |
|---|-------|---------|-----|-----|
| R1 | `useRules()` runs `JSON.parse` of the whole rule set on every render and returns a new object each time | lib/live.ts:29 | The overlay re-renders on every keystroke, so it parses the rule set on every keystroke. The new `rs` identity each render also defeats any future memo keyed on `rs`. | `const parsed = useMemo(() => cached && JSON.parse(cached.value), [cached])`. |
| R2 | The `tradingDay` cache is polluted by `now`: `replay` caches `tradingDay(now.toISOString())` with a millisecond-unique key on every evaluation | lib/prop.ts:138; shared/prop.ts:109-119 | That is one dead entry per evaluation (PropPage + overlay + simulate replays). Once it passes 50k, `clear()` drops every hot entry and the next evaluation pays full Intl cost again. | Call the uncached formatter for `today`, or skip caching when the key is not a stored close time (e.g. add an optional `cache = true` parameter, false at :138). |
| R3 | The `>=` cursor re-downloads the last row(s) on every poll for 5 kinds and always writes the cursor | sync.ts:196-205, 343-351; functions/api/*/index.ts (`synced_at >= ?`) | 5 IDB `rw` transactions + 5 `meta.put` every 15 s even when nothing changed. Rows sharing one `synced_at` (one MT5 batch, one `markSeen`) come back every poll. A batch of ≥ page size with one timestamp would stop paging (cursor === since). The import endpoint accepts up to 500 positions per request (mt5/index.ts:30), which can produce that. | Skip the transaction when `list` holds only already-known rows, and skip `meta.put` when `body.cursor === since`. Server side: cursor `(synced_at, id)` with `WHERE synced_at > ? OR (synced_at = ? AND id > ?)`. |
| R4 | Regression from the memo: `evals` is computed with `now = new Date()` only when data changes. "Day left" (`dailyLeftToday`) and the auto P&L basis stay frozen across the firm's day boundary while the PiP stays open | Overlay.tsx:115, 400 | Before, every 30 s quote re-render recomputed it. Now a PiP left open overnight shows yesterday's daily-loss usage until some trade changes. This is safe-side, but wrong. | Add a coarse clock to the deps, e.g. `const day = useSyncExternalStore(minuteTick…)` or `Math.floor(Date.now()/60_000)` from the existing quotes refresh. Alternatively, compute `dailyLeftToday` outside the memo from `evals.days.at(-1)`. |
| R5 | The `pull`/`pullDocs` apply loop does 2 awaited IDB gets per row | sync.ts:201, 348 | A first sync or a new device pulls 6000 MT5 docs + 3000 trades as ~18,000 sequential gets. On a slow phone that holds a rw lock for tens of seconds, and the overlay's reads queue behind it. | `bulkGet` the ids from table and outbox once per page, then `bulkPut` the accepted rows. |
| R6 | TradesPage recomputes `loggedInOrder(all)` and `blocks(all)` (each a filter + sort) on every render and scans the full table for one mode | TradesPage.tsx:26, 30-31 | It re-sorts ~3000 rows whenever the page re-renders (drawer open, unseen updates). `db.trades.filter` deserializes both modes. | `useMemo` both on `all`. Query `where('[mode+logged_at]').between([mode,''],[mode,'￿'])` plus the small non-logged set, or keep the filter but memo. |
| R7 | `ModeCompare` runs 2 unmemoized `applyFilters` + `evaluate` per Dashboard render | Dashboard.tsx:262-263 | Changing the unit toggle (R/$) re-runs both full metric passes. | `useMemo(() => …, [all, f])`. |
| R8 | Every overlay/Prop load reads all dismissed MT5 docs (no login filter, no purge of old positions) | Overlay.tsx:112; PropPage.tsx:43; lib/prop.ts:79 | `untrackedFor` only wants docs for logins linked to challenges, but the query pulls every dismissed position ever (up to thousands, and the local mt5 table is never purged). | Filter inside the query (`.filter(d => logins.has(d.login))`), or add a `[inbox+login]` index in `db.version(6)`. Consider purging dismissed/linked positions older than the oldest active challenge start. |
| R9 | Free-tier request count: each visible tab issues 5 pull GETs every 15 s (sync.ts:366), plus `/api/import/status` every 60 s (Mt5.tsx:38) and `/api/prices` every 30 s | sync.ts:366; Mt5.tsx:38; prices.ts | That is ~33k function invocations a day per tab left visible. D1 rows read stay small (every `since` query uses a `synced_at` index, about 50k rows/day), but two or three devices/tabs visible all day approach the 100k/day Workers request cap that Pages Functions share. | One `/api/sync?cursors=…` endpoint returning all 5 kinds (5× fewer invocations), or back off to 60 s after N idle rounds with no changes. |
| R10 | `import/status` scans `settings` with `LIKE 'mt5_account_%'` every minute per tab | functions/api/import/status.ts:11 | SQLite's case-insensitive LIKE can't use the PK index, so it reads the whole settings table each call. The table is small today, but this is avoidable rows-read. | `WHERE key >= 'mt5_account_' AND key < 'mt5_account`'` (range on PK). |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| N1 | Add a perf regression check to `web/e2e` (the 10-year seed already exists): assert `/overlay` visible < 1.5 s on 4× CPU throttle | Locks in today's gain. |
| N2 | `startSync` registers `online`/`focus`/`visibilitychange` listeners with no teardown (sync.ts:360-366) | Fine today (called once per page load). A comment noting "call once" prevents a future double-registration. |

## Resource Budget
| Resource | Before today's diff | After today's diff | Concern? |
|----------|---------|-----------|----------|
| `evaluate` replays per overlay render (K challenges) | 2K + (pickable filter) per render, incl. every keystroke and 30 s quote tick | 0 per render; K per trades/challenges/dismissed change | Fixed (verified) |
| IDB full trade reads on overlay open | 3 (active filter, allTrades, logged) + purgeLocal scan | 2 + purgeLocal scan | Yes (C1) |
| IDB full reads per checklist tick | 3 + K replays | 2 + K replays (+1 per other open tab) | Yes (C2) |
| `tradingDay` Intl calls per replay | 2 per trade (+filter) | ~0 after warm-up | OK. Cache bounded at 50k, but polluted (R2) |
| Event listeners added | sync: 3 window/document listeners, 1 interval; per `useMt5Accounts` 1 interval; overlay keydown on PiP win | unchanged, all except sync torn down | OK |
| Memory growth per hour | `dayCache` ≤ 50k strings (~5 MB worst case); `retry` map deleted on ok | same | OK |
| Network per visible tab | 5 GET / 15 s + status / 60 s + prices / 30 s ≈ 33k/day | same | Watch (R9) |
| D1 rows read/day (1 device) | ~50k (indexed `synced_at >=`, ≥1 row per kind per poll) | same | OK vs 5M |
| Startup time impact | `purgeLocal` full scans on every route | same | Yes (C1) |
| Bundle size impact | routes lazy (main.tsx:29-34); PDF code only in Journal chunk; no new deps | same | OK |

## Hot Path Analysis
- **Overlay keystroke** (det/ex inputs, Overlay.tsx): the whole `OverlayPanel` re-renders. After the diff the expensive work is memoized (`active`, `evals`, Strip `blocks`). Left per keystroke: `useRules` `JSON.parse` (R1), `challenges.filter`/`find`, and JSX for ~15 rules. This is cheap enough.
- **Overlay quote tick (30 s) / MT5 status (60 s)**: these re-render with stable memo inputs, so there is no replay. The trade-off is R4 (stale "Day left").
- **Checklist tick / any trade save** (C2): Dexie invalidates every `db.trades` query in every tab. This is now the dominant per-action cost: 2 full reads in the overlay + K replays + 1 full read per other open page.
- **Sync round (15 s)**: pushes are outbox-driven (nothing queued means nothing to do). Five pulls each return ≥1 already-known row. `acceptServer` rejects it (equal `updated_at`), so no data table is written and no liveQuery fires, apart from 5 `meta` cursor writes (R3). D1 side: all `since` queries hit `*_synced` indexes (migrations 0002/0003/0004/0006/0007).
- **Prop page**: `evals` is memoized (PropPage.tsx:44). `simulate` is the one user-triggered quadratic path (C3).
- **Startup**: `startSync` + `purgeLocal` + `refreshAlerts` start before the route chunk loads. `purgeLocal` is the only one that scans whole tables (C1).

## Verdict Details
- Memory Management: PASS (bounded `dayCache`; R2 is efficiency, not a leak; local `mt5` table never purged, R8)
- IPC Efficiency (IndexedDB + HTTP): CONCERNS (C1, C2, R3, R5, R9)
- I/O Patterns: CONCERNS (full-table liveQueries where an index or derived memo would do: C1, R6, R8)
- Startup Impact: CONCERNS (C1: `purgeLocal` on `/overlay`)
- Long-Session Stability: PASS with R4 (memoized "Day left" goes stale across the day boundary in a long-open PiP)

Not measured: no device profiling was run. Costs are estimated from code paths and row counts. Re-run the 10-year e2e load on the `/overlay` route after C1/C2 to confirm.
