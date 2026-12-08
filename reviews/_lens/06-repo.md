# Repo Maintenance Audit: TradeGate, repo health plus uncommitted changes (2026-12-08)

**Perspective**: Repo Maintainer
**Date**: 2026-12-08
**Scope**: `git diff` working tree (35 files: web/src, web/functions, web/e2e, web/public EA) plus the repo conventions around it

## Summary
This diff is mostly consolidation, which is good. It moves `money`/`band` into `lib/format.ts`, moves `isJson` into one exported helper, puts the retention constants in `shared/settings.ts`, adds a shared `challengeFor` used by both client and server import, has `FloorChart` reuse `useWidth`, moves `.pill`/`.t-*` to tokens.css, and deletes the dead `PAIRS`, `.mark-row` and `.entry-record`. Checks pass on the working tree: `vitest run` gives 22 files and 312 tests passed, and `tsc -p .` and `tsc -p functions` are both clean. What is left is convention drift: an import-order break added three times, a `fetch` helper put in the wrong module, an `any`, a doc comment pulled off its function, `eslint-disable` comments with no ESLint in the repo, no CI for `web/`, and README drift for EA 1.21.

## Files Reviewed
| File | Convention Status | Risk |
|------|------------------|------|
| web/src/lib/settings.ts:10 | `isJson` exported from the settings module, now imported by live/prices/Mt5 | Medium |
| web/src/lib/live.ts:2, web/src/lib/prices.ts:3, web/src/app/mt5/Mt5.tsx:1 | New import placed above external imports (breaks external, then internal order) | Low |
| web/src/lib/backup.ts:4,189 | `Table<T, string, any>` adds `any`; purge rewrite is otherwise clean | Low |
| web/src/shared/prop.ts:108-109 | `/** The trading day … */` doc now sits on `dayCache`, not on `tradingDay` | Low |
| web/src/lib/sync.ts:185-187 | `/** Pulls documents … */` doc now sits on `let pullAuthLost`, not on `pullDocs` | Low |
| web/src/shared/notify.ts:18 | Third copy of the dollar formatter (not migrated to `format.money`) | Low |
| web/src/app/mt5/Mt5.tsx:5,14 | `money as usd` alias, then a local `money` wrapper: two names for one thing | Low |
| web/src/app/dashboard/charts.tsx:2,5 | `useWidth` exported and relies on the CSS side effect of importing charts.tsx | Medium |
| web/src/app/TradesPage.tsx:39,49 | `eslint-disable-line` with no ESLint configured | Low |
| web/functions/api/trades/index.ts:1 | functions imports `../../../src/shared/settings` (existing cross-tree pattern, ok) | Low |
| web/src/overlay/Overlay.tsx (549 lines) | Largest component keeps growing (evals memo, account-follow state) | Medium |
| web/public/TradeGateSync.ex5 / .mq5 | Binary rebuilt with source 1.21; nothing checks they match | Medium |
| README.md:27 | Documents EA up to 1.20; 1.21 initial-stop / `sl_now` behaviour missing | Medium |
| .github/workflows/ | android.yml and desktop.yml only; no workflow runs web tests or typecheck | High |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)
| # | Issue | File(s) | Convention Violated | Fix |
|---|-------|---------|-------------------|-----|
| 1 | No CI gate for `web/`. The 312 vitest tests and both `tsc` projects run only by hand, and `npm run deploy` (build, then `wrangler pages deploy`) has no test step. Impact: a red test or type error can ship, and the server code here guards a trust boundary (`access.ts` sameSitePath, the MT5 import). | .github/workflows/ (only android.yml, desktop.yml); web/package.json `deploy` script | Quality gate | Add `.github/workflows/web.yml`: `npm ci && npm test && npm run build` on push/PR under `web/**`. Also make `deploy` run `npm test &&` first. |
| 2 | `isJson` (a generic "real API answer, not the Access login page" check) is exported from `lib/settings.ts:10`, a feature module for pairs/profiles. `lib/live.ts:2`, `lib/prices.ts:3` and `app/mt5/Mt5.tsx:1` now depend on settings for it. `lib/sync.ts:23` `authLost` is the inverse of the same concept. Impact: wrong home, and a settings → live → settings import cycle is one edit away (settings already uses `useLive`-style code). | web/src/lib/settings.ts:10; live.ts:2; prices.ts:3; Mt5.tsx:1; sync.ts:23 | Util placement | Move `isJson` (and `authLost`) into a small `lib/http.ts`, or into `lib/sync.ts` next to `authLost`, and import from there. |
| 3 | EA 1.21 changes payload semantics: `sl` is now the initial stop and `sl_now` is new. README still documents only 1.20 hardening. Impact: anyone reading the README or debugging an import thinks `sl` is the live stop, and older EAs (only `sl` = current stop) behave differently with nothing written down. | README.md:27; web/public/TradeGateSync.mq5:189-196; web/src/shared/mt5.ts:11-13 | Docs in step with code | Add one README sentence: "EA 1.21: `sl` = initial stop (R), `sl_now` = trailed stop; EA ≤1.20 sends only the current stop, so type the initial SL in the Inbox." |

## Recommendations
| # | Issue | Why | Fix |
|---|-------|-----|-----|
| 1 | Import order broken in 3 files: the new `isJson` import sits on line 1/2/3 above `dexie`/`lucide-react`/`react` (Mt5.tsx:1, live.ts:2, prices.ts:3). | Every other file orders external, then internal. This was added three times in one diff. | Move each import into the internal group (it moves anyway with Critical #2). |
| 2 | `any` added: `Table<T, string, any>` (backup.ts:189). | First `any` in src (grep finds no other). Strict project. | Use `Table<T, string>` (Dexie's third param has a default), or `EntityTable`. |
| 3 | Doc comment orphaned: `/** The trading day … */` at prop.ts:108 now documents `const dayCache` (109), and `/** Pulls documents of one kind … */` at sync.ts:185 now documents `let pullAuthLost` (187). | Hover docs and readers attach the comment to the wrong symbol. | Put `dayCache` above the doc comment, and move `pullAuthLost` above the `/** Pulls … */` block. |
| 4 | Dollar formatter still copied: shared/notify.ts:18 has the same `toLocaleString('en-US', {min/maxFractionDigits:2})` and sign logic that was just centralised in lib/format.ts:15-16. | The consolidation is half done, and the "−" glyph rule can drift. | Move `money` to `shared/format` (or `shared/notify` imports `lib/format` if the server bundle allows), and use it in notify.ts. |
| 5 | Mt5.tsx:5,14 imports `money as usd` and then defines a local `money` with null handling. | Two names for one concept in one file. A reader looks for `money` in format.ts and finds a different signature. | Rename the local one `moneyOrDash`, or let `format.money` accept `null → '–'`. |
| 6 | `useWidth` is exported from `dashboard/charts.tsx:5`, and its doc says importing it "also loads charts.css". A hook that only works because of a module side effect is fragile: tree-shaking or moving the hook brings the black-SVG bug back (commit 6cd6247). | Hidden coupling between a hook and a stylesheet. | Move the chart base styles that prevent the black fill into tokens.css (as was done for `.pill`), or `import './charts.css'` explicitly in FloorChart.tsx. |
| 7 | 9 `eslint-disable-line react-hooks/exhaustive-deps` comments (TradesPage.tsx:39,49, Overlay.tsx:154,169,177, JournalPage.tsx:109,227, live.ts:14, settings.ts:22), but the repo has no ESLint config or script. | These suppressions suppress nothing, and the hook-deps mistakes they hide are never checked. | Add `eslint` + `eslint-plugin-react-hooks` with a `lint` script (into CI from Critical #1), or delete the comments and note the deliberate deps in plain words. |
| 8 | Overlay.tsx is 549 lines, and this diff adds memoised evals and account-follow state to `OverlayPanel`. | It is the hottest file and the hardest to review. The account-detection logic (lines ~110-130) is now pure enough to extract. | Extract `useSetupAccount(challenges, evals, setup)` into `overlay/account.ts` with one unit test. |
| 9 | `TradeGateSync.ex5` is a committed binary rebuilt by hand next to the `.mq5`. Nothing checks that its version matches `EA_VERSION` 1.21. | A stale .ex5 served from /public silently ships old import behaviour (initial-stop fix missing). | Add a vitest check or an e2e step that reads `#property version` from the .mq5 and greps the version string in the .ex5. At minimum, a README line: "rebuild .ex5 whenever .mq5 changes". |
| 10 | e2e/run.ps1:21-29 kills every `node.exe` whose command line matches `wrangler`, plus every `workerd`, machine-wide, before each suite. | It kills the developer's own `wrangler pages dev` or other projects' workers without warning. | Kill only what listens on 8788 (the loop already does this). Drop the two broad kill lines, or print what is being stopped. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| 1 | `accountFor` (Mt5.tsx:55) now wraps `challengeFor(await db.challenges.toArray(), …)` for one call site. | Could be inlined, but it is fine as a named helper. |
| 2 | `isGone` regex (sync.ts:153) couples to server error strings "unknown notification/position". | Have a server-side constant, or a test on the server route that asserts the exact message. |
| 3 | `tradingDay` cache clears at 50k (prop.ts:118). | Add a `shortcut:` comment for the clear-all eviction. |

## Convention Compliance Checklist
| Convention | Status | Notes |
|-----------|--------|-------|
| File placement | CONCERN | `isJson` in lib/settings.ts; `useWidth` in a page-level chart module carrying a CSS side effect |
| Naming conventions | PASS (minor) | `money as usd` plus a local `money` in Mt5.tsx |
| Barrel exports | N/A | Repo uses direct imports, no index.ts barrels; the diff follows that |
| Import ordering | FAIL | Mt5.tsx:1, live.ts:2, prices.ts:3 |
| Type imports separated | PASS | `import type { Table }` (backup.ts:4); mixed `type X` inline style matches the existing code |
| Path aliases used | N/A | Repo uses relative paths throughout; the diff is consistent |
| No dead code left | PASS | Removed `PAIRS`, `.mark-row`, `.entry-record`, local `money`/`band`, `PURGE_AFTER*`, old `useMt5Current` loop, `ready` flag |
| Structured logging | PASS | Only `console.error` in server purge (trades/index.ts), which is intentional for Workers Logs |
| No lint suppressions | CONCERN | 9 `eslint-disable-line` with no ESLint; one new `any` |
| CLAUDE.md present | N/A | No CLAUDE.md in repo; README is the documentation home, but it is stale for EA 1.21 |

## Reuse Opportunities
- `lib/format.money` should also replace `shared/notify.ts:18 usd`, the last copy.
- `isJson` and `sync.ts:23 authLost` encode the same "Access login page vs API" rule; keep one module.
- Done well in this diff: `challengeFor` shared by overlay and server import (shared/mt5.ts:217), retention constants shared by server and client purge (shared/settings.ts:21-22), `useWidth` reused by FloorChart, `.pill`/`.t-*` moved to tokens.css so lazy-loaded pages share them, and the backup purge collapsed into one generic `purge` helper.

## Verdict Details
- File Organization: CONCERNS (isJson home, useWidth side-effect coupling, Overlay.tsx size)
- Naming Consistency: PASS (one alias wrinkle)
- Import Hygiene: CONCERNS (3 order breaks)
- Code Reuse: PASS (strong consolidation; notify.ts copy left)
- Lint Compliance: CONCERNS (no ESLint, no web CI; tsc strict and 312 tests pass locally)
