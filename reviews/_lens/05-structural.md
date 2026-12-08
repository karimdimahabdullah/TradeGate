# Structural Audit: TradeGate repo health (incl. uncommitted changes, 2026-12-08)

**Perspective**: Systems/Structural Architect
**Date**: 2026-12-08
**Scope**: `web/src` (app, lib, shared, overlay), `web/functions`, `web/public/TradeGateSync.mq5`, plus `git diff` (33 files, +268/-170)

## Summary
The diff mostly improves structure: retention constants now live in one place (`src/shared/settings.ts:20-25`) and both server purge and device purge read them; `isJson` is de-duplicated; `challengeFor` is shared by overlay and Mt5 inbox. The long-standing structural weakness is the layer boundary: `src/shared` (the code the server compiles) depends on `src/lib`, the server imports `src/lib/trade`, and the client imports `functions/lib`. Today's diff adds two new cross-layer contracts that are implicit (a regex over server error text, and a JS re-implementation of a SQL query).

## Files Reviewed
| File | Structural Role | Layer | Risk |
|------|----------------|-------|------|
| web/src/shared/mt5.ts | MT5 import domain (parse, match, apply, close) | shared (client+server) | High: imports `../lib/trade` at runtime |
| web/src/shared/notify.ts, journal.ts | alert / journal domain | shared | Medium: import `../lib/format`, `../lib/trade` |
| web/src/shared/settings.ts | pairs + retention constants | shared | Low (good change) |
| web/src/lib/trade.ts | trade model + state machine | client lib, used by server | High: de facto shared, placed in lib |
| web/src/lib/sync.ts (367 lines) | outbox push/pull, docs, images, undo, device id, status store | client lib | Medium: god module, new string contract |
| web/src/lib/backup.ts | backup/restore | client lib | Medium: imports `functions/lib/*` |
| web/src/lib/settings.ts | server settings hooks; now exports `isJson` | client lib | Low |
| web/src/app/mt5/Mt5.tsx | Mt5 inbox/panel UI + data hooks + status poll | UI | Medium: data layer inside a component file |
| web/src/overlay/Overlay.tsx (549 lines) | PiP checklist | UI (separate lazy chunk) | Medium: imports `app/*` |
| web/src/app/prop/PropPage.tsx (582 lines) | prop challenges page | UI | Low-Medium: size |
| web/functions/api/import/mt5/index.ts | EA import endpoint | server | High: duplicates `challengeFor` in SQL |
| web/functions/api/trades/index.ts | trade pull + daily purge | server | Low (now uses shared retention) |
| web/functions/lib/trade-row.ts, image.ts | D1 row mapping, image sniffing | server lib, used by client | Medium |
| web/public/TradeGateSync.mq5 / .ex5 | MT5 EA (external client of the import API) | external | Medium: `sl` meaning changed without a version field |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)
| # | Issue | Files Involved | Structural Impact | Fix |
|---|-------|---------------|-------------------|-----|
| C1 | **One policy, two implementations: "which challenge owns an MT5 login".** The new `challengeFor` (JS) says it picks "as the server import picks it", but the server never calls it; it runs its own SQL. The new test (`mt5.test.ts:185-190`) only checks the JS side, so the claimed equivalence is unguarded. They already differ on ties (equal `created_at`: JS keeps array order, SQL order is undefined) and on what `created_at` means (JS reads the doc field, SQL reads the column). | `web/src/shared/mt5.ts:218-220`; `web/functions/api/import/mt5/index.ts:40`; callers `web/src/overlay/Overlay.tsx:122`, `web/src/app/mt5/Mt5.tsx:55-57` | If someone changes one side (for example "skip finished challenges"), the overlay preselects challenge A while the import puts the same position's trade on challenge B. Trades end up on the wrong prop account and the drawdown math is wrong, with no error. | Make the server call the shared function: `SELECT id, created_at, deleted_at, json_extract(doc,'$.mt5_login') AS mt5_login, json_extract(doc,'$.name') AS name FROM challenges WHERE deleted_at IS NULL AND json_extract(doc,'$.mt5_login') = ?`, then `challengeFor(rows, login)`. It's one query, at most a few rows. Add an `id` tiebreak to the sort. |
| C2 | **Local deletes are driven by matching the server's English error text.** The new `isGone` regex matches `"HTTP 404: unknown notification|position"`, built by `push()` from the free-text `error` field of two handlers. If it matches, the client deletes the local row and its outbox entry. The wording is now an unwritten API contract, and only the client-side test pins it. | `web/src/lib/sync.ts:37,153,165-169`; `web/functions/api/notifications/[id].ts:19`; `web/functions/api/import/mt5/[id].ts:22`; `web/src/lib/sync.test.ts:73-76` | Reword either message and the "Sync error" loop comes back. Reuse the same text on another 404 path (for example one that means "not yet created") and queued local edits get deleted. The coupling can't be seen from the server side. | Send a machine code instead: `{ error: 'unknown notification', code: 'gone' }` from both handlers. Have `push()` return `{ kind: 'gone' }` when `status === 404 && json.code === 'gone'`. Put the `'gone'` literal in `src/shared/` so both sides import it. |
| C3 | **The layers are in a cycle: `shared` → `lib` → `functions/lib` → `lib`.** The "shared" layer (the only `src` folder `functions/tsconfig.json` includes) imports client `lib` at runtime: `shared/mt5.ts:3` (`openTrade`, `enabledRules`, …), `shared/notify.ts:4` (`fmtR`), plus type imports in `journal.ts:3` and `notify.ts:5`. The server imports `src/lib/trade` directly (`trade-row.ts:4`, `notion.ts:5`, `api/trades/[id].ts:6`, `api/import/mt5/index.ts:12`). The client imports the server's lib (`src/lib/backup.ts:5-6`, which uses `parseTrade` and `sniffImage`). | above, plus `web/functions/tsconfig.json` (`include: ["./**/*.ts","../src/shared/**/*.ts"]`) | `lib/trade.ts` and `lib/format.ts` are bundled into the Worker without being declared server-safe. One `import { db }`, Dexie, React or `document` use added to them breaks `tsc -p functions` or quietly bundles browser code into the Worker. Nothing marks these files as "must stay pure". | Make `src/shared` the only place both sides use. Move `lib/trade.ts` to `shared/trade.ts`, move `fmtR` (and `num`/`band` if pure) to `shared/format.ts`, and move `functions/lib/trade-row.ts#parseTrade` plus `functions/lib/image.ts#sniffImage` to `shared/` (re-export from the old paths so call sites barely change). Then add a lint/grep check in `npm run build`: no file under `src/shared` imports `../lib` or `../app`, and no file under `src` imports `functions/`. |

## Recommendations
| # | Issue | Why | Fix |
|---|-------|-----|-----|
| R1 | Overlay imports page code: `Overlay.tsx:9` (`useMt5Current`, `useMt5For` from `app/mt5/Mt5`), `:13` (`LogoMark`, `ThemeToggle` from `app/Shell`), `:22` (`app/controls`). `Mt5.tsx` in turn imports `app/alerts/Alerts` and `mt5.css`. | `main.tsx:27` says the overlay chunk "doesn't pull in" other pages. Through these imports it loads the Mt5 inbox UI, the Alerts UI and their CSS into the PiP window. It is also a UI → UI dependency between two separate entry points. | Move the data hooks (`useMt5For`, `useMt5Accounts`, `useMt5Account`, `useMt5Current`, `fetchStatus`, lines 19-52) to `src/lib/mt5.ts`. Leave `Mt5Inbox`/`Mt5Panel` in the component file. Move `LogoMark`/`ThemeToggle` to a small `app/brand.tsx`. |
| R2 | `Mt5.tsx:24-30` keeps a module-level `statusReq` singleton and polling. This is network/cache logic inside a component file, beside the separate `?count=1` request (`:163`). | Two callers of the same endpoint, with different query semantics, live in one UI file. The D1-quota rule ("minute polls must not COUNT") is only enforced by which call site happens to pass `?count`. | Put both behind `lib/mt5.ts` (`fetchStatus({ count })`), and note the quota rule there next to `functions/api/import/status.ts:6`. |
| R3 | `isJson` now lives in `lib/settings.ts:10` and is imported by `live.ts:2`, `prices.ts:3`, `Mt5.tsx:1`. | A fetch-response helper in a settings module gives settings 3 unrelated dependents. `lib/sync.ts` has its own `authLost` for the same "Access redirected me" concern. | Move `isJson` and `authLost` to `lib/http.ts`. Then settings, live, prices, sync and mt5 all depend on one small module. |
| R4 | `lib/alerts.ts:6` imports `deviceId` from `lib/sync.ts:41`. | Push registration depends on the whole sync engine (Dexie tables, outboxes, timers) to get one localStorage id. | Move `deviceId` to `lib/device.ts` (or `lib/http.ts`), and have sync re-export it. |
| R5 | `lib/sync.ts` (367 lines) now holds: HTTP push, device id, backoff, status store, generic doc sync, trade sync, image upload, undo store, and the new `pullAuthLost` module flag (`:186-187`, reset at `:329`). | Each new doc kind or status rule grows this file. Module-level mutable flags (`lastError`, `pullAuthLost`) are set by one function and read by another, so the result depends on call order. | Don't restructure yet. Have `pull`/`pullDocs` return `'ok' \| 'auth' \| 'offline'` instead of setting `pullAuthLost`. Split out `undo` and `images` when they next change. |
| R6 | EA protocol: in EA 1.21 the `sl` field changed meaning from "current stop" to "initial stop", and the payload has no version (`TradeGateSync.mq5` diff; `shared/mt5.ts:8-13`). The server infers the version from whether `sl_now` is present. | An old EA on a second terminal still sends the trailed stop as `sl`. `noChecklistTrade` (`mt5.ts:203`) and the first link (`applyEntry` with `firstLink`) then compute R from a trailed stop. The server can't detect this or warn about it. | Send `"ea":"1.21"` in the body. Have `parseImport` keep it and `api/import/status` report it, so the Settings panel can say "EA out of date". Stop relying on `sl_now` being present. |
| R7 | `public/TradeGateSync.ex5` is a committed binary built from `TradeGateSync.mq5` by hand. | The compiled EA users download can silently diverge from the source and from the server parser's expectations. | Add a step to the release checklist or e2e `run.ps1` that compares the `.ex5` modification time with the `.mq5`, or embed `EA_VERSION` checking as in R6 so a mismatch shows up. |
| R8 | Similar names, different layers: `lib/prop.ts` vs `shared/prop.ts`, `lib/settings.ts` vs `shared/settings.ts`, `lib/prices.ts` vs `shared/prices.ts`. | Readers can't tell from the import path whether code is server-safe. This is part of how C3 happened. | After C3, use the convention "shared/x.ts = pure domain, lib/x.ts = Dexie/React adapter for x" and state it in one line at the top of each lib file. |
| R9 | God components: `Overlay.tsx` 549 lines, `PropPage.tsx` 582, `JournalPage.tsx` 499. The overlay holds account selection, prop evaluation, the MT5 prefill and the form (`Overlay.tsx:100-130`). | Most diffs touch these files (Overlay +/-59 today), which raises conflict and regression risk. The account-selection logic can't be unit-tested. | Extract pure selectors such as `pickAccount({ challenges, evals, mt5Login, setup, trade })` into `lib/prop.ts`, with a test. Leave the JSX where it is. |
| R10 | `shared/prop.ts:109-121` adds a module-level `dayCache` (50k entries) to a module the server also runs. | Module state shared across requests in a Worker isolate is harmless here because the results are pure, but it is a new kind of statefulness in `shared/`. | Keep it, and add a one-line comment that it is pure memoisation and safe across requests. If it ever keys on user data, move it to the client. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| N1 | Rename `functions/lib/trade-row.ts`'s `parseTrade` usage in backup to go through a `shared/validate.ts` | Puts the trust-boundary validators in one place for both API and restore |
| N2 | A tiny `scripts/check-layers.mjs` (about 15 lines, regex over imports) run in `build` | Enforces C3/R1 permanently, no dependency needed |

## Dependency Map
```
                    +--------------------------- web/public/TradeGateSync.mq5 (EA, external)
                    |  POST /api/import/mt5  (sl / sl_now, no version)  [R6]
                    v
 functions/api/* --------> functions/lib/{env,push,notion,orphans,trade-row,image}
     |   |                         |  trade-row.ts:4, notion.ts:5
     |   +--> src/shared/* <-------+---------------------------+
     |          | mt5.ts:3, notify.ts:4-5, journal.ts:3        |
     |          v                                               |
     +-----> src/lib/trade.ts, src/lib/format.ts   <== [C3] server bundles client lib
                ^                                               |
 src/lib/{sync,backup,live,prices,settings,prop,alerts,...} ----+
     |   backup.ts:5-6 ----> functions/lib/{trade-row,image}   <== [C3] client -> server lib (cycle)
     |   alerts.ts:6 -----> sync.ts (deviceId)                  [R4]
     |   live/prices -----> settings.ts (isJson)               [R3]
     v
 src/app/* pages (lazy)            src/overlay/Overlay.tsx (lazy, PiP)
     app/mt5/Mt5.tsx  <---------------- Overlay.tsx:9   (data hooks in UI file)  [R1]
     app/Shell.tsx    <---------------- Overlay.tsx:13
     app/alerts/Alerts.tsx <---------- Mt5.tsx:11 (pulled into overlay chunk)

 Implicit contracts (no shared symbol):
   sync.ts:153 isGone regex  <~~ text ~~>  notifications/[id].ts:19, import/mt5/[id].ts:22   [C2]
   shared/mt5.ts:219 challengeFor  <~~ same rule ~~>  import/mt5/index.ts:40 (SQL)         [C1]
 Explicit contract (good, new): shared/settings.ts:20-25 retention <- trades/index.ts:1 and lib/backup.ts:9
```

## Boundary Crossing Analysis
| Crossing | From -> To | Clean? | Notes |
|----------|-----------|--------|-------|
| Server uses domain code | functions -> src/shared | Yes | Intended path (`functions/tsconfig.json` include) |
| Shared uses client lib | src/shared -> src/lib/trade, lib/format | No | C3: pulls non-shared files into the Worker |
| Server uses client lib | functions -> src/lib/trade (4 files) | No | C3: type-only in 3, but declares lib as server-visible |
| Client uses server lib | src/lib/backup.ts -> functions/lib/trade-row, image | No | C3: makes a dependency cycle between layers |
| Retention policy | functions/api/trades + src/lib/backup -> src/shared/settings | Yes | New in diff; one source for 365/30/90-day rules |
| "Gone" detection | src/lib/sync -> server error text | No | C2: string coupling drives local deletes |
| Challenge for login | overlay/Mt5 (JS) vs import endpoint (SQL) | No | C1: duplicated policy, only one side tested |
| EA payload | MQL5 EA -> parseImport | Partly | Validated at boundary (good), but unversioned semantics (R6) |
| PiP overlay -> pages | src/overlay -> src/app/mt5, app/Shell, app/controls | Partly | R1: hooks/branding should come from lib or a small shared UI module |
| UI -> network | Mt5.tsx, live.ts, prices.ts -> fetch | Partly | Raw `fetch` calls spread across UI and lib; only `isJson` is shared (R2/R3) |

## Verdict Details
- Dependency Direction: CONCERNS (C3: shared->lib, functions->lib, lib->functions)
- Module Coupling: CONCERNS (C1, C2 implicit cross-tier contracts; R4 alerts->sync)
- Cohesion: CONCERNS (R2/R5: data hooks in Mt5.tsx, sync.ts god module; R9 page-sized components)
- Layer Boundaries: CONCERNS (C3; R1 overlay->app)
- Change Propagation: PASS with notes (retention and `isJson` consolidation reduce it. Changing a 404 message or the challenge-selection rule still needs edits on both tiers that nothing enforces.)
