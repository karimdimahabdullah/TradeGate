# Full Spectrum Audit: TradeGate (web app, phone app, desktop shell)

**Date**: 2026-12-08
**Mode**: Repo Health (plus the working-tree changes of 2026-12-08)
**Source**: working tree on `main` (base 6b5a8cc)
**Lenses Run**: 10/10
**Lenses Skipped**: none

---

## Master Verdict: APPROVE WITH CHANGES

Nine lenses approve with changes; Accessibility needs rework. No lens found corruption on the main trade path. The
serious findings were the overlay reloading and losing typed input on an update, Esc-Esc deleting a trade while typing,
initial-stop/R edge cases for trailed stops, and the free-tier request budget. Those were fixed the same day (Status
column); the rest are listed as open.

## Verdict by Lens

| # | Lens | Verdict | Critical | Recommendations |
|---|------|---------|----------|-----------------|
| 1 | Design | APPROVE WITH CHANGES | 4 | 10 |
| 2 | UX | APPROVE WITH CHANGES | 4 | 10 |
| 3 | Frontend | APPROVE WITH CHANGES | 4 | 10 |
| 4 | Backend | APPROVE WITH CHANGES | 3 | 10 |
| 5 | Structural | APPROVE WITH CHANGES | 3 | 10 |
| 6 | Repo Maintainer | APPROVE WITH CHANGES | 3 | 10 |
| 7 | Production Readiness | APPROVE WITH CHANGES | 4 | 10 |
| 8 | DX | APPROVE WITH CHANGES | 5 | 10 |
| 9 | Performance | APPROVE WITH CHANGES | 3 | 10 |
| 10 | Accessibility | NEEDS REWORK | 7 | 10 |

## All Critical Issues (Must Fix), deduplicated

| # | Issue | Lens(es) | File(s) | Status |
|---|-------|----------|---------|--------|
| 1 | Overlay reloads when another tab activates a new version (PiP closes, typed input lost) | Frontend, Prod | main.tsx | Fixed: `onNeedReload` skips /overlay |
| 2 | Esc twice deletes the active trade even while typing | A11y | Overlay.tsx | Fixed: Esc in a field only blurs |
| 3 | Initial stop lost when attached after a market fill / EA 1.20 | Backend, UX | import/mt5/index.ts, mt5.ts | Fixed: server keeps the first stored stop; EA 1.21; Inbox Initial SL |
| 4 | Server rewrites unchanged positions every resend → queued Inbox choice refused, possible double log | Prod, Backend | import/mt5/index.ts | Fixed: unchanged rows skipped |
| 5 | EA queue blocked by one 5xx; R ÷0 when stop = entry | Backend | TradeGateSync.mq5, mt5.ts, trade.ts | Fixed: skip after 5 tries at batch 1; `rMultiple` null at stop = entry |
| 6 | Deleted weeks' screenshots kept a year (D1 500 MB cap) | Backend | trades/index.ts | Fixed |
| 7 | Nothing tells the user the EA is outdated | UX, DX | Mt5.tsx, EA | Fixed: EA reports version; Settings warns below 1.21 |
| 8 | Inbox dismiss one tap, no undo | UX | Mt5.tsx | Fixed: two taps |
| 9 | Shared classes (`.field select/small`, `.sr`) only in page stylesheets | Design | prop.css etc. | Fixed: moved to tokens.css |
| 10 | Prop row focus invisible; overlay tick 2.5:1; Inbox inputs 30 px | Design, A11y | prop.css, overlay.css, mt5.css | Fixed |
| 11 | No timeout on sync requests | Prod | sync.ts | Fixed: 20 s |
| 12 | ~33k requests/day per visible tab (free tier 100k) | Perf, Prod | sync.ts | Fixed: 30 s sync (~16k/day/tab) |
| 13 | Blank page on render error / failed chunk | Frontend | main.tsx | Fixed: error boundary + reload on chunk error |
| 14 | Trade drawer steals focus on every sync | Frontend, A11y | TradesPage.tsx | Fixed (focus once, returned on close) |
| 15 | useLive swallows DB errors | Frontend | live.ts | Fixed: shown by the error boundary |
| 16 | Sign-in-expired not announced; PiP has no `lang` | A11y | SyncPill.tsx, Overlay.tsx | Fixed |
| 17 | 404 rule tied to English error text | Structural | sync.ts, [id].ts | Fixed: `code: 'gone'` |
| 18 | e2e runner kills every wrangler process | DX, Prod | e2e/run.ps1 | Fixed: own server + port only |
| 19 | No web CI; deploy not gated | Repo, Prod | .github, package.json | Fixed: web.yml; deploy runs tests first |
| 20 | MT5 panel "Checking…" forever; step 3 missing redeploy | DX | Mt5.tsx | Fixed |
| 21 | README missing EA 1.21 | Repo | README.md | Fixed |
| 22 | API answers every auth failure with a bare `unauthorized` | DX | _middleware.ts | Open |
| 23 | Challenge-for-login rule in JS and SQL | Structural | mt5.ts, import index.ts | Open (JS tested) |
| 24 | Import loop shared ↔ lib ↔ functions | Structural | src/shared, src/lib, functions/lib | Open |
| 25 | Backtest drawer / Lightbox focus trap; overlay step focus; status live regions | A11y | BacktestTools.tsx, JournalPage.tsx, Overlay.tsx, controls.tsx | Open |
| 26 | Logged trades with a wrong (trailed) R can't be corrected | UX | TradesPage.tsx | Open (needs the owner's decision) |
| 27 | Prop simulator O(days × trades) freezes the UI at 10 years | Perf | lib/prop.ts | Open |

## Cross-Cutting Concerns

| Concern | Flagged By | Root Cause | Unified Fix |
|---------|-----------|------------|-------------|
| Styles a component needs living in a page stylesheet | Design, Frontend, Repo | Lazy routes load page CSS on demand | Shared rules in tokens.css; components import their own CSS |
| Initial vs trailed stop | UX, Backend, Structural | MT5 keeps only the last stop | EA 1.21 `sl`/`sl_now`, server keeps the first stop, Inbox Initial SL, Settings EA warning |
| The overlay must never lose typed input | Frontend, Prod, A11y | Auto reloads, Esc shortcuts | No reload on /overlay; Esc only blurs inside fields |
| Free-tier budgets (requests, rows, storage) | Perf, Prod, Backend | Polling, full scans, images in D1 | 30 s sync, COUNT on demand, unchanged rows skipped, image purge |

## All Recommendations

Each lens section below lists its full recommendations table (10 per lens) with file, line and fix.

---

# Lens Reports

---

## 1. Design Engineer

# Design Engineering Audit: TradeGate repo health (incl. uncommitted changes, 2026-12-08)

**Perspective**: Design Engineer
**Date**: 2026-12-08
**Scope**: `web/src` styles and components; working-tree diff (`git diff`), mainly: `.pill`/`.t-*` moved into `styles/tokens.css`, Overlay no longer imports `PropPage`, `money`/`band` moved to `lib/format.ts`, the MT5 Inbox "Initial SL" input, the Prop table phone layout using `pt-name`/`pt-status`, and the shared `useWidth` chart hook.

## Plan Summary
There is no plan; this is a review of the repo as it stands. Today's diff mostly moves things around (shared chip classes, chart hook, formatters). It changes the look in three places: the MT5 Inbox SL input is now always shown and is wider, the Prop "All accounts" phone cards no longer depend on column order, and the overlay stops pulling in the Prop page stylesheet. That last change has a side effect, covered in C1.

## Files Reviewed
| File | Visual Role | Risk |
|------|-------------|------|
| web/src/styles/tokens.css | Token source (light + `[data-theme='dark']`), global controls, new shared `.pill` / `.t-*` | Medium |
| web/src/app/prop/prop.css | Prop cards, table, widgets, forms, floor chart | High |
| web/src/overlay/overlay.css | Compact checklist overlay (core flow) | High |
| web/src/app/mt5/mt5.css | MT5 Inbox rows (changed today) | Medium |
| web/src/app/alerts/alerts.css | Bell, popover, New/Seen marks | Low |
| web/src/app/dashboard/charts.css | Shared chart styles | Low |
| web/src/app/trades.css | Trades log, drawer, chips | Medium |
| web/src/app/journal/journal.css | Journal inputs, thumbs, lightbox | Low |
| web/src/app/shell.css | App shell, logo, nav chips | Low |
| web/src/overlay/Overlay.tsx | Overlay panel (diff: imports, account follow) | Medium |
| web/src/overlay/SyncPill.tsx | Sync status chip (`badge pill`) | Medium |
| web/src/app/mt5/Mt5.tsx | Inbox row markup (diff) | Medium |
| web/src/app/prop/PropPage.tsx | Prop table/cards markup (diff) | Low |
| web/src/app/prop/FloorChart.tsx, web/src/app/dashboard/charts.tsx | Chart sizing hook (diff) | Low |
| web/src/app/TradesPage.tsx | Trades log + drawer (diff: deep link, seen) | Low |
| web/src/main.tsx | Lazy route split, which decides which page CSS is loaded | Medium |

## Verdict: APPROVE WITH CHANGES

The token system is sound. Every colour is a CSS variable, there is a full dark override, there are separate `*-fill` tokens for fills that carry white text, there are contrast notes in the comments, there is a coarse-pointer 44 px block, and most motion is guarded by `prefers-reduced-motion`. Today's diff moves the right things into the right places. The remaining problems:
- generic classes still live in lazy page stylesheets, so how a page looks depends on which routes were visited first
- two focus and contrast misses in dark mode
- the MT5 Inbox row added today is sized for desktop on a 360 px phone

## Critical Issues (Must Fix)
| # | Issue | File(s) | Impact | Fix |
|---|-------|---------|--------|-----|
| C1 | **Generic selectors live in lazy page stylesheets, so styling depends on route history.** `.field select`, `.field select:focus` and `.field small` exist only in `prop.css`. `.sr` is defined 4 times, in different variants (with and without `white-space: nowrap; border: 0`). Routes are lazy chunks (`main.tsx:29-34`), so these rules apply only after the chunk that holds them has loaded. Today's diff removes the Overlay → `PropPage` import (`Overlay.tsx:575` old `import { band, money } from '../app/prop/PropPage'`), so the overlay no longer loads `prop.css`. As a result `<small className="muted">(empty = now)</small>` in the Exit time field now renders at the `.field` weight of 500 instead of 400. In the app, Dashboard/Journal `.field` selects pick up Prop's select styling only if `/prop` was visited earlier in the session. This is the same class of bug as commit 6cd6247 (charts drawing black until the dashboard loaded). | web/src/app/prop/prop.css:21,77-79; web/src/app/alerts/alerts.css:22; web/src/app/trades.css:27; web/src/app/journal/journal.css:27; web/src/overlay/Overlay.tsx:503; web/src/app/dashboard/Dashboard.tsx:93-95; web/src/main.tsx:29-34 | Weights, radius, padding and focus treatment of form controls change with the user's navigation path. Overlay typography already changed in today's diff. | Move one `.sr` (the full version from alerts.css:22), plus `.field select`, `.field select:focus` and `.field small`, into `tokens.css` next to `.field input`, and delete the four page copies. Use the rule already written at tokens.css:166: shared classes never go in a page stylesheet. |
| C2 | **Keyboard focus on Prop table rows is almost invisible.** `.ptable tbody tr:focus-visible { background: var(--surface-2); outline: none; }`. In dark mode `--surface-2` (#1a2333) on `--surface` (#111827) is about 1.1:1, and the rows are focusable (`tabIndex={0}`, PropPage.tsx:140). The global `:focus-visible` ring (tokens.css:97) is switched off. | web/src/app/prop/prop.css:44; web/src/app/prop/PropPage.tsx:140 | Tabbing through "All accounts" shows no visible focus in dark mode and only a faint one in light mode. | Split hover from focus: `.ptable tbody tr:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }` (inset, like `.bell-item` at alerts.css:10). |
| C3 | **Checked rule box fails non-text contrast in dark mode.** `.box` paints a white check (`color: #fff`) on `--gain` when checked. That gives about 3.8:1 in light mode (#059669) but about 2.5:1 in dark mode (#10b981), below the 3:1 minimum for UI graphics. This is the main control of the core checklist flow. tokens.css:30 already provides `--gain-fill` for exactly this case. | web/src/overlay/overlay.css:48,50 | In dark mode the check mark is hard to read on the main checklist control. | `.rule[aria-checked='true'] .box { background: var(--gain-fill); border-color: var(--gain-fill); }` and `color: var(--on-accent)` instead of `#fff`. |
| C4 | **MT5 Inbox row (changed today) is desktop-sized on the 360 px phone.** `.mt5-actions select, .mt5-sl` are `min-height: 30px` and not in the `@media (pointer: coarse)` block, while the `.btn-sm` next to them grows to 44 px, so the row looks misaligned. The new placeholder `` `Initial SL (${d.sl})` `` (Mt5.tsx:148) is about 20 chars at 13 px, which is about 145 px with padding, but the width is fixed at 130 px (mt5.css:11). The prices that matter get clipped. The previous MT5 stop exists only in a placeholder, which disappears on the first keystroke. | web/src/app/mt5/mt5.css:10-11; web/src/app/mt5/Mt5.tsx:148-149 | Tap targets are below 44 px, the row baseline is ragged, the SL hint is truncated, and the reference value is lost while typing. | Add `.mt5-actions select, .mt5-sl { min-height: 44px; }` under `(pointer: coarse)`. Use `width: 16ch` or `flex: 1 1 130px`. Show MT5's last SL as persistent muted text (e.g. in `.mt5-main`) and keep the placeholder as just "Initial SL". |

## Recommendations
| # | Issue | File(s) | Why | Fix |
|---|-------|---------|-----|-----|
| R1 | There are three chip primitives (`.badge` pill radius 999 / 12 px / no border; `.pill` radius 6 / 13 px / bordered / `inline-block`; `.pstatus` radius 999 / 12 px / dot) and two text-tone sets (`.ok/.bad` vs `.t-ok/.t-warn/.t-bad`). `SyncPill` stacks `badge pill`, so its look depends on the cascade order inside tokens.css: `.pill`'s `display: inline-block` overrides `.badge`'s `inline-flex`, which is why overlay.css:17 has to patch the icon size. | web/src/styles/tokens.css:101-102,115-119,167-173; web/src/overlay/SyncPill.tsx:17-18; web/src/overlay/overlay.css:17; web/src/app/prop/prop.css:8-12 | Visual drift: the same status meaning gets three shapes. | Make `.pill` a modifier of `.badge` (`.badge.pill { border-radius: var(--radius-sm); border: 1px solid ...}`), add `.t-warn` beside `.ok/.bad`, and alias `.t-ok`/`.t-bad` to the existing ones, or rename `band()` output to match. |
| R2 | Hardcoded radii and inconsistent radii inside one form: `.pill` uses a literal `6px`, `.tri/.seg button` uses `6px`, and `.field select` uses `--radius-sm` (6) while `.field input` uses `--radius` (8) in the same Prop forms. | web/src/styles/tokens.css:124,135,167; web/src/app/prop/prop.css:77; web/src/app/journal/journal.css:54,70 | Selects and inputs in the same grid have different corners. | Use `var(--radius)` for every form control and `var(--radius-sm)` instead of the literal 6 px. |
| R3 | Motion that ignores `prefers-reduced-motion`: `.pcard` transition, and `.pbar-f { transition: width 300ms }`, which also animates a layout property. | web/src/app/prop/prop.css:15,33 | Every other transition is guarded (tokens.css:146, overlay.css:74, trades.css:50). Animating width triggers layout on each frame. | Wrap both in `@media (prefers-reduced-motion: no-preference)`. Animate `.pbar-f` with `transform: scaleX()` and `transform-origin: left`, keeping the inline value as a scale. |
| R4 | Form focus ring is faint in dark mode: `.field input:focus` / `.field select:focus` use `outline: none` plus a 3 px `--accent-soft` shadow, which is a 14 % alpha blue on dark. Journal inline inputs drop the outline and only switch to `--border-strong`. | web/src/styles/tokens.css:125; web/src/app/prop/prop.css:78; web/src/app/journal/journal.css:15,47 | Focus is shown mainly by the 1 px border colour change. In journal it is gray-on-gray. | Use `:focus-visible` with `box-shadow: 0 0 0 3px color-mix(in srgb, var(--ring) 35%, transparent)`, and in journal keep `outline` on `:focus-visible`. |
| R5 | The drawer backdrop has one scrim for both themes: `rgb(15 23 42 / 0.35)` over the dark `--bg` (#0b1120) barely separates the drawer from the page. | web/src/app/trades.css:34 | In dark mode the drawer has almost no visual separation from the page behind it. | Add a `--scrim` token: light `rgb(15 23 42 / .35)`, dark `rgb(0 0 0 / .6)`. Reuse it in the journal lightbox (journal.css:56). |
| R6 | The Trades log is `min-width: 760px` and scrolls sideways on the 360 px phone. Prop "All accounts" got a card layout today (prop.css:131-141); Trades did not. | web/src/app/trades.css:17-18 | This is the most-used table, and it is inconsistent with the Prop fix. | Reuse the Prop pattern: under 600 px make `tr` a grid, label cells with `data-l`, and hide the secondary columns. |
| R7 | Hardcoded `#fff` on fills instead of a token. | web/src/styles/tokens.css:111,139,140; web/src/app/alerts/alerts.css:3; web/src/app/trades.css:69; web/src/overlay/overlay.css:48,65; web/src/app/shell.css:6 | `--on-accent` exists but is used inconsistently. A future theme change would miss these. | Replace them with `var(--on-accent)`, or add an `--on-fill` token. |
| R8 | Other touch targets below 44 px that the coarse-pointer block misses: `.chip-toggle` 32 px, journal `.rich-btn` 30 px, `.scen-sel select` 34 px, `.filters select` 36 px. | web/src/app/trades.css:68; web/src/app/journal/journal.css:54,70; web/src/app/dashboard/dashboard.css:5; web/src/styles/tokens.css:157-164 | The phone (Tecno Pop 8) is a primary device, and the 44 px rule is already declared. | Add these selectors to the `(pointer: coarse)` block in tokens.css. |
| R9 | Status colours use `!important` overrides (`.st-*`, the `.k-*` legend chips) to win against generic rules. | web/src/app/prop/prop.css:4-6,96-100 | Specificity hacks make future token or theme changes brittle. | Scope them (`.prop-stats .st-active`, `.fc-legend .k-floor`) and drop `!important`. |
| R10 | `overlay.css:17 .pill .icon` only exists because SyncPill combines two primitives (see R1). Today's comment in `charts.tsx` ("Importing it also loads charts.css") makes `useWidth` a side-effect import that FloorChart depends on for styling. | web/src/overlay/overlay.css:17; web/src/app/dashboard/charts.tsx:4; web/src/app/prop/FloorChart.tsx:3 | The chart styling now depends on an indirect import. If someone later removes the hook import, the charts go black again. | Also import `../dashboard/charts.css` explicitly in FloorChart.tsx (it costs nothing), or move `.chart`/`.tooltip` into tokens.css as C1 suggests. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| N1 | Add `--space-*` usage to the overlay (it uses raw 6/8/10/12/14 px throughout overlay.css). | The overlay is the densest surface. Tokens would keep its rhythm aligned with the app. |
| N2 | `.logo-mark` uses `--accent` with white (dark: about 3.7:1). Switch to `--accent-fill`. | It is consistent with the "fills that carry white" token rule. |
| N3 | Add `font-variant-numeric: tabular-nums` to `.pill.num` / `.badge` counts (`.bell-count`). | Counters and balances jitter when they update live. |

## Design System Compliance
Token fidelity is high. No page stylesheet introduces a raw colour other than white text on fills and fixed scrims/overlays (R5, R7). Every semantic colour has a light value, a dark value, a `-text`, a `-soft` and a `-fill` tier, and today's `.pill` move into tokens.css uses only tokens and `color-mix`. The fragmentation is structural, not chromatic:
- generic utilities (`.sr` ×4, `.field select`, `.field small`) are scattered across lazily loaded page CSS (C1)
- there are three overlapping chip primitives (R1)

Today's diff improves things: `.pill`/`.t-*` are centralised, `money`/`band` are deduplicated, the chart hook is shared, and the Prop phone cards key on class names instead of `nth-child`. The same diff also exposes the route-dependent styling problem in the overlay.

## Visual State Coverage
| Component/Element | Hover | Focus | Active | Disabled | Loading | Empty | Error | Dark Mode |
|-------------------|-------|-------|--------|----------|---------|-------|-------|-----------|
| `.btn` / `.btn-primary` / `.btn-danger` (tokens.css:106-114) | Yes | Yes (global ring) | No (no pressed state) | Yes (opacity .5) | n/a | n/a | n/a | Yes (`*-fill`) |
| `.field input/textarea/select` | n/a | Faint in dark (R4) | n/a | No explicit style | n/a | n/a | No (no invalid style) | Partial |
| Overlay `.rule` + `.box` (overlay.css:44-50) | Yes | Yes (global) | Checked | n/a | n/a | n/a | n/a | **Fails 3:1 check (C3)** |
| Overlay `.sec-h` sections | No | Yes | `.is-open` | Yes (.55) | Hidden until trades load (`Overlay.tsx:421`) | n/a | Banners | Yes |
| `.seg` / `.tri` radios | Text colour only | Yes | `aria-checked` | n/a | n/a | n/a | n/a | Yes |
| Prop `.ptable` rows (prop.css:43-44) | Yes | **Invisible (C2)** | n/a | n/a | n/a | Not checked | n/a | Focus fails |
| Prop `.pcard` | Yes | `focus-within` ring | n/a | n/a | n/a | Not checked | Reason line | Yes |
| `.pbar` progress | n/a | n/a | n/a | n/a | n/a | n/a | Band tones | Yes; motion unguarded (R3) |
| MT5 Inbox row (mt5.css, Mt5.tsx:109-170) | Buttons only | Global ring | n/a | Attach disabled | n/a | Panel handles count 0 | `err` text | Yes; touch size fails (C4) |
| Bell popover items (alerts.css) | Yes | Yes (inset) | n/a | n/a | n/a | `.bell-empty` | n/a | Yes |
| Trades `.log` rows | Yes | No (row not focusable; View button is) | n/a | n/a | n/a | Yes | n/a | Yes; 760 px min width on phone (R6) |
| Drawer (trades.css:34-40) | n/a | Dialog | n/a | n/a | n/a | n/a | n/a | Weak scrim (R5) |
| Charts (`.chart`, FloorChart) | Crosshair + tooltip | svg ring | n/a | n/a | Width 0 until measured | Not checked | n/a | Yes (tokens) |
| `SyncPill` (`badge pill`) | Button variant | Global | n/a | n/a | Status text | n/a | ok/bad/warn | Yes; primitive clash (R1) |

## Verdict Details
- Design Token Fidelity: PASS. All colours come from tokens. Minor issues: `#fff` (R7) and literal radii (R2).
- Visual State Coverage: CONCERNS. Prop row focus (C2), dark form focus (R4), no `:active`/invalid styles.
- Dark Mode Parity: CONCERNS. Check box contrast (C3), scrim (R5), row focus (C2).
- Animation Quality: CONCERNS. Mostly guarded, 120–180 ms, ease-out. `.pbar-f` animates width and is unguarded (R3).
- Visual Consistency: CONCERNS. Route-dependent page CSS (C1), three chip primitives (R1), desktop-sized MT5 Inbox controls on phone (C4), Trades log not adapted to the phone (R6).

Not checked: no rendering in a browser (findings come from reading code; contrast ratios were computed from the hex tokens). The Android TWA and Tauri shell were not inspected visually.

---

## 2. UX Engineer

# UX Audit: TradeGate repo health + uncommitted changes (2026-12-08)

**Perspective**: UX Engineer
**Date**: 2026-12-08
**Scope**: `git diff` (33 files: initial-stop R / "trailed stop", EA 1.21 `sl_now`, alert deep link, Inbox "Initial SL" field, overlay account follow, SW update policy, sync auth state) plus the flows they touch. Code review only, no device run.

## Summary (what changes for the trader)
R is now measured from the initial stop: EA 1.21 sends the initial stop (`sl`) and the trailed one (`sl_now`), a linked trade keeps its first stop, and a close at a moved stop is labelled "trailed stop". The Inbox always shows an "Initial SL" box. Alert taps open the trade even in Backtest. An expired login during a download now shows "Sign in again", not "Offline". Open tabs update after 30+ min away, but the overlay never does.

The logic is sound for EA 1.21. The gaps are on the path the trader actually takes today: an EA that is still 1.20, records that are already wrong, and the one-tap destructive Inbox action.

## User Journey Map

| # | Trigger → Action → Feedback → Outcome | Status |
|---|---|---|
| 1 | Overlay: pick pair/direction → account follows the MT5 account that reported last → "From MT5 #login: <account>. Not right? Pick the account above." (`Overlay.tsx:124,432`) → Start checklist | OK |
| 2 | Enter in MT5 → EA links the position → overlay shows "MT5 position #… · lots at price" (`Overlay.tsx:457`); the SL is taken from MT5 on the first link only (`mt5.ts:158`, `import/mt5/index.ts:93`) | WARN: the first link can still replace the stop you typed with a trailed or late stop, and nothing tells you |
| 3 | Trail the stop by structure → close in MT5 → overlay pre-fills the exit, reason "trailed stop" (`Overlay.tsx:163`, `mt5.ts:188-198`) → mark exit rules → Close → R shown (`Overlay.tsx:486,522`) → Log | OK on EA 1.21. WARN on a manual close: picking "SL hit" pre-fills the initial stop as the exit price (`Overlay.tsx:275`) |
| 4 | Position with no checklist → MT5 Inbox row shows the R preview and an "Initial SL" box (`Mt5.tsx:112-153`) → Log / Attach / Dismiss | FAIL on EA 1.20 and older: the trailed stop is shown and used as the "Initial SL" |
| 5 | Inbox "Log all" → arm → confirm → "Logged n" (`Mt5.tsx:75-96`) | FAIL: rows whose stop was trailed are logged with an inverted R |
| 6 | Inbox row trash icon → dismissed at once (`Mt5.tsx:151`) | FAIL: one tap, no confirm, no undo, no way to restore |
| 7 | Push alert tap → `/trades?t=id` → switches mode if needed → drawer opens, marked seen (`TradesPage.tsx:36-49`) | OK. WARN: a deleted trade opens as if it were live; an unknown id waits with no message |
| 8 | Logged trade has a wrong R → open the drawer → read-only, Delete only (`TradesPage.tsx:154-174`) | FAIL: no way to correct it |
| 9 | Settings → MT5 auto-import → status "Connected · last import …" → download the EA (`Mt5.tsx:159-190`) | WARN: the EA version is never shown and nothing asks you to update to 1.21 |
| 10 | Login expires → the sync pill reads "Sign in again" (button) (`SyncPill.tsx:11,16-17`, `sync.ts:195,343`) | OK (better than before) |
| 11 | New deploy → a tab you come back to after 30+ min updates and reloads; the overlay never updates (`main.tsx:13-21`) | WARN: silent reload elsewhere; the overlay stays on old code |
| 12 | Delete a trade → Undo bar / "Recently deleted" → Restore (`controls.tsx:68-77`, `TradesPage.tsx:122-136`) | OK |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)

| # | Issue | Step | Impact on User | Fix |
|---|---|---|---|---|
| 1 | **Old-EA Inbox rows treat the trailed stop as the initial stop.** With EA ≤1.20, `d.sl` is MT5's last stop (`mt5.ts:11-12`). The Inbox still labels it `Initial SL (${d.sl})` (`Mt5.tsx:148`). The R preview uses it (`Mt5.tsx:114-115,137`). "Log as no checklist" with the box left empty uses it (`Mt5.tsx:127-128` → `noChecklistTrade`, `mt5.ts:203`). "Log all" skips only rows with `sl == null` (`Mt5.tsx:81`). | 4, 5 | Long 2000, initial stop 1990, trailed to 2015 and hit: the row shows **−1.00R**, and "Log all" records a +1.5R structure-trailed winner as a −1R loss. The record is then read-only (#3). This is exactly the case the change was meant to fix. | When `!('sl_now' in d)` (old EA) and `d.sl` is on the profit side of the open price (long `sl >= open`, short `sl <= open`), treat the initial stop as unknown: placeholder "Last MT5 stop 2015 (trailed?)", no R preview, require a typed SL, and have "Log all" skip the row with "n with a trailed stop need your initial SL". Extend the `log()` guard at `Mt5.tsx:127` the same way. |
| 2 | **Nothing tells the trader to update the EA to 1.21.** The initial-stop fix depends on a new `.ex5` (`TradeGateSync.mq5:9,12`). The Settings panel shows only "Connected · last import …" (`Mt5.tsx:172-175`), and `import/status.ts` neither stores nor returns an EA version. | 9 | The trader keeps running 1.20, gets #1 on every trailed trade, and cannot tell why R is still wrong. "Download it below" reads like first-time setup only. | Have the EA send `ea_version` with the import/heartbeat. Store it with the account row and return it from `/api/import/status`. In `Mt5Panel` show "EA 1.20: download 1.21 (needed for R from your initial stop)", and put the same one-line banner on the Inbox when a pending row has no `sl_now`. |
| 3 | **There is no way to correct a logged R that came from a trailed stop.** Logged trades are read-only, with Delete as the only action (`TradesPage.tsx:154,170-174`). Wrong R can already be stored: positions linked before this change took `p.sl` on every resend (old `applyEntry`), old-EA Inbox logs (#1), and the EA falls back to `sl_now` when the entry deal has no SL (`TradeGateSync.mq5:276`). | 8 | Win rate, expectancy, net R and the 20-trade grid stay wrong, and nothing shows which records are affected. Delete-and-redo loses the checklist record. | Flag the bad records automatically: a stop on the profit side of entry (long `sl >= entry_price`, short `sl <= entry_price`) is impossible for an initial stop. List them in a "Check initial stop" card on Trades. Add one audited correction in the drawer, "Correct initial SL", which recomputes `result_r` and appends a note. Keep the rest of the record read-only. |
| 4 | **Inbox row Dismiss takes one tap and cannot be undone.** The trash icon dismisses at once (`Mt5.tsx:151`), while the bulk buttons ask to confirm (`Mt5.tsx:95-96`). Dismissed rows appear nowhere in the UI, but they still count toward prop P&L (`PropPage.tsx:43`, `Overlay.tsx:112`). | 6 | On a 360 px phone the 32 px trash icon sits next to "Log as no checklist" (`mt5.css:9`). A mis-tap silently drops a real trade from the journal, and the trader can't get it back. | Arm on the first tap ("Dismiss?", 3 s timeout, as in `Overlay.tsx:179-182`) or show an Undo bar like `UndoBar`. Add a collapsed "Dismissed (n)" list under the Inbox with Restore, which sets `inbox: 'pending'`. |

## Recommendations

| # | Issue | Impact | Fix |
|---|---|---|---|
| 1 | **The overlay never gets app updates and has no "update available" cue.** `main.tsx:15` returns early on `/overlay`. The PiP/desktop overlay is the window kept open longest, and it is where trades are entered. | Today's `guessExitReason`/initial-stop logic does not reach the overlay until it is reloaded by hand. (Also check that `registerType: 'autoUpdate'` (`vite.config`) does not reload the overlay anyway when another tab activates the new SW.) | Use `onNeedRefresh` / prompt mode: show "New version · Reload" in the overlay header, only while there is no active trade. |
| 2 | **Other tabs reload without warning when you come back after 30+ min** (`main.tsx:16-20`). | Text you were typing in the journal or a drawer can be lost when the reload lands, and nothing says the app just updated. | Reload only when no form is dirty, or show the same "Reload" pill. Show "Updated" after an update reload. |
| 3 | **"SL hit" pre-fills the initial stop as the exit price** (`Overlay.tsx:275`). | On a manual or backtest close after trailing, one tap gives −1R on a winner. The R shows before Log, so the trader can catch it, but only if they look. | Pre-fill only when the reason is "SL hit" and no trailing is known. When the exit price is on the profit side but the reason is "SL hit", suggest "trailed stop?" inline. |
| 4 | **The first MT5 link can replace the stop you typed** (`mt5.ts:158` with `firstLink=true`, `import/mt5/index.ts:93`). If the EA first reports after a trail (MT5 was off, or a restart), or the entry deal has no SL (`mq5:276`), the trailed stop silently becomes the initial one. | Wrong R on a trade that went through the checklist, with no notice. | On first link, keep `t.sl` when MT5's stop is on the profit side of entry. When the two differ, show "MT5 stop X differs from your initial stop Y" on the overlay (next to `Overlay.tsx:457`). |
| 5 | **A deep link to a deleted trade opens a normal drawer** (`TradesPage.tsx:44` uses `db.trades.get` with no `deleted_at` check; the drawer has no deleted state, `:186-190`). An unknown id waits forever with no message (`:45`). | The trader is confused: the alert opens a trade that also sits under "Recently deleted", with a Delete button. | Deleted: open with a "Deleted · Restore" banner. Not found after the first full pull: show "This trade isn't on this device yet" and clear `linked`. |
| 6 | **Attach to an OPEN trade ignores the typed Initial SL without saying so** (`Mt5.tsx:121`, `firstLink = t.state !== 'OPEN'`). | The trader types a stop, clicks Attach, and the value is dropped. | When the selected candidate is OPEN, show "Uses the stop you entered at open (Y)" and disable the box. |
| 7 | **A comma decimal gets a misleading error.** "1990,5" → `Number` NaN → "Initial SL must be a price above 0." (`Mt5.tsx:113,126`). | The value looks valid, so the message reads as a bug. | Accept `,` as the decimal mark, or say "Use a dot for decimals". |
| 8 | **The trade drawer's Delete stays armed forever** (`TradesPage.tsx:158,171`), while the overlay disarms after 3 s (`Overlay.tsx:179-182`) and the Inbox bulk buttons never disarm either (`Mt5.tsx:64,76`). | An armed red button left from earlier can be confirmed by a stray tap. | Use one shared `useArm(3000)` for all three. |
| 9 | **The drawer labels the initial stop "Stop loss"** (`TradesPage.tsx:178`). | Next to "Exit reason: trailed stop", R can look inconsistent ("SL 1990, exit 2015, +1.5R?"). | Rename it "Initial stop" (also the trade-log `SL` column, `TradesPage.tsx:85`). |
| 10 | **The bulk-log result message only mentions missing SLs** (`Mt5.tsx:84`). | Once #1 is fixed, skipped trailed rows need their own reason, or they look like a bug. | "n kept: MT5 sent a trailed stop, type your initial SL." |

## Nice-to-Haves

| # | Suggestion | Rationale |
|---|---|---|
| 1 | Colour the Inbox R preview the same way as the trade log (`Mt5.tsx:137` vs `TradesPage.tsx:102`) | Same meaning, same signal |
| 2 | Show the EA version in the overlay's "MT5 position" line | Quick check that you're on 1.21 |

## Interaction Consistency Check
- **Confirming destructive actions is inconsistent.** Overlay delete: arm plus a 3 s auto-disarm (`Overlay.tsx:179-182,265`). Drawer delete: arm, never disarms (`TradesPage.tsx:171`). Inbox bulk: arm, never disarms (`Mt5.tsx:76`). Inbox row dismiss: no arm (`Mt5.tsx:151`). Journal screenshot delete: no confirm (earlier audit item 11). Deleted trades have Undo and Restore; dismissed MT5 rows have neither.
- **Better than before (the diff):** money and band formatting now live in one place (`format.ts:15-19`), and the overlay no longer imports PropPage. `isJson` is shared (`settings.ts:10`). `.pill` and `.t-*` moved to `tokens.css:167-172`, so the SyncPill looks the same on every page; before, it was only styled once Prop had loaded, so check that the pill change looks right in the sidebar (`shell.css:14`). "Sign in again" now also covers pulls, matching pushes. A tap on an alert's push no longer re-shows alerts you've already seen (`notifications/index.ts:11`).
- **R vocabulary:** the overlay and import code say "initial stop", but the drawer and log still say "Stop loss"/"SL" (Rec 9).
- **Delete wording:** "Dismiss" uses a trash icon, the same as Delete, but behaves like neither Delete (no Undo) nor Archive (no list).

## Verdict Details
- Discoverability: CONCERNS. Nothing in the app asks you to update the EA (C2), and dismissed rows can't be found (C4).
- Flow Completeness: CONCERNS. There is no correction path for wrong R on logged records (C3), and deep links to deleted or unknown trades are dead ends (R5).
- Error Recovery: CONCERNS. Inbox Dismiss can't be undone (C4), logged records can't be fixed (C3), and there is a misleading decimal error (R7).
- Feedback & Status: CONCERNS. The old-EA R preview is wrong (C1), stops are replaced silently (R4), and reloads after an update happen silently (R2). Sync auth status is improved.
- Consistency: CONCERNS. Arm and confirm work differently in different places (R8, C4), and the stop is named differently in different places (R9).

Not checked: real device and PiP, whether the SW `autoUpdate` reload reaches the overlay, the content of earlier stored records (C3's affected count is unknown).

---

## 3. Frontend Engineer

# Frontend Engineering Audit: TradeGate repo health (incl. uncommitted changes, 2026-12-08)

**Perspective**: Frontend Engineer
**Date**: 2026-12-08
**Scope**: `web/src` (React 19 + TS PWA, Dexie + `useLive`, lazy routes, vite-plugin-pwa, Document PiP overlay) plus today's working-tree diff (`git diff -- web/src`).
**Checks run**: `tsc --noEmit -p .` passes (strict). `vite build` succeeds; entry chunk `index-*.js` 358.8 kB (113.7 kB gzip), route chunks 9 to 36 kB. No ESLint config in `web/`.

## Summary
Today's diff moves `money`/`band` to `lib/format.ts` (so the overlay no longer imports `PropPage`), adds `isJson`, folds the overlay's duplicate trade scans into one `useLive` plus memoized `evals`, makes MT5 account polling shared and pauses it while hidden, reworks seen-marking so it reads the DB when called (`Alerts.tsx`), adds an "initial SL" input to the MT5 inbox, and limits SW update checks to tabs that come back after 30+ min away, never on `/overlay`. Most of this is a real improvement. The main problems: the overlay can still be reloaded by an update that another tab triggers; nothing catches render or chunk-load errors; the trade drawer takes focus on every re-render; and `useLive` swallows errors and keeps showing the result of the previous query after its deps change.

## Files Reviewed
| File | Frontend Role | Risk |
|------|--------------|------|
| web/src/main.tsx | Router, SW registration, startup side effects | High |
| web/src/lib/live.ts | `useLive` (liveQuery hook), `useRules` | High (used by 21 call sites) |
| web/src/overlay/Overlay.tsx | Checklist overlay + Document PiP | High |
| web/src/app/TradesPage.tsx | Trades grid/log + read-only drawer + deep link | Medium |
| web/src/app/alerts/Alerts.tsx | `useUnseen`, bell | Medium |
| web/src/app/mt5/Mt5.tsx | MT5 inbox, shared status poll | Medium |
| web/src/app/prop/PropPage.tsx, FloorChart.tsx | Prop tracker, charts | Low/Medium |
| web/src/app/dashboard/charts.tsx | `useWidth`, chart primitives | Low |
| web/src/app/controls.tsx | `useBackCloses`, `Seg` | Low |
| web/src/lib/format.ts, settings.ts, prices.ts, sync.ts | Shared helpers, fetch, sync | Low/Medium |
| web/vite.config.ts | PWA `registerType: 'autoUpdate'` | High (interacts with main.tsx) |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)
| # | Issue | File(s) | Why It Breaks | Code Fix |
|---|-------|---------|---------------|----------|
| 1 | The overlay still reloads during a trade when another tab installs an update. Today's guard (`if (... location.pathname.startsWith('/overlay')) return;`) only stops the overlay from **checking** for updates. With `registerType: 'autoUpdate'`, vite-plugin-pwa's `register.js:40-46` calls `window.location.reload()` on `activated` when `event.isUpdate \|\| event.isExternal`. When a dashboard tab runs `reg.update()` and the new SW activates (skipWaiting + clientsClaim), the overlay tab gets an external `activated` event and reloads. | web/src/main.tsx:11-22, web/vite.config.ts:9, node_modules/vite-plugin-pwa/dist/client/build/register.js:40-46 | The reload closes the PiP window (it lives in the overlay tab's JS realm). It also drops unsaved local state: typed entry/SL/TP/lots (`det`, Overlay.tsx:143) and exit marks/price/reason (`ex`, :144, which are only state until Log). The main.tsx:13 comment says "never in the overlay", which is not true. | Pass `onNeedReload` in `registerSW({...})`: `onNeedReload() { if (!location.pathname.startsWith('/overlay')) location.reload(); }`. Optionally reload the overlay later, when no trade is active and the tab is hidden. |
| 2 | No error boundary and no handling for failed chunk loads. `<Suspense fallback={null}><View/></Suspense>` with no boundary means any render throw unmounts the whole root and leaves a blank page. The same happens when a lazy chunk fails (offline with an uncached chunk, or a stale tab after a deploy replaced the precache). Non-null assertions that can throw sit in the render paths, e.g. `ruleText(rs!.rules.find(...)!, dir)` (Overlay.tsx:472) and `evals.get(c.id)!` (PropPage.tsx:55,58). | web/src/main.tsx:44-50 | The overlay is the tool used while a trade is open. A white screen with no message, and no way back except a manual reload, is the worst way for it to fail. | Add a ~15-line class `ErrorBoundary` around `<Suspense>` that shows "Something broke. Reload" with the error message. Add `addEventListener('vite:preloadError', () => location.reload())` (vite's built-in hook for failed dynamic imports). |
| 3 | The trade drawer takes focus and re-binds its Esc listener on every parent render. `onClose` is an inline arrow (`() => setEditing(null)`, TradesPage.tsx:138), and the drawer effect depends on it: `useEffect(() => { closeBtn.current?.focus(); ...keydown... }, [onClose])` (:163-168). TradesPage re-renders on every liveQuery emission (trades or notes change, a sync pull, and the `seeTrade` write that `open()` itself causes, :36/:39). | web/src/app/TradesPage.tsx:138, 163-168 | While the user reads a long drawer, focus jumps back to Close, which scrolls the drawer to the top. A screen reader announces the Close button again after each sync. `useBackCloses` (controls.tsx:12-26) already solves this with a ref; the drawer does not use that pattern. | Split it: `useEffect(() => closeBtn.current?.focus(), [])`. For Esc, keep the latest callback in a ref (`const close = useRef(onClose); close.current = onClose;`) and bind once with `[]`. |
| 4 | `useLive` swallows errors and can hide the overlay with no message. `liveQuery(query).subscribe({ next: setV, error: console.error })` leaves the value `undefined` forever on failure. Overlay.tsx:421 hides the entire form while `allTradesQ === undefined`. A Dexie failure therefore shows an empty overlay with no message. Causes include a `DatabaseClosedError` after another tab's `db.version(n)` upgrade closes this tab's connection, IndexedDB unavailable in a private window, or quota. Every page has the same silent "Loading" state. | web/src/lib/live.ts:9-16, web/src/overlay/Overlay.tsx:421 | Silent data-layer failure in the trading-time UI. The user cannot tell "no data yet" from "DB broken". | Keep the error in state and throw it during render (`if (err) throw err;`) so the boundary from #2 shows it. At minimum, render a banner when `err` is set. Add `db.on('versionchange', () => location.reload())` only for non-overlay tabs, or show "App updated in another tab, reload". |

## Recommendations
| # | Issue | File(s) | Why | Fix |
|---|-------|---------|-----|-----|
| 1 | `useLive` keeps showing the previous deps' result until the new query emits. | web/src/lib/live.ts:9-16; callers TradesPage.tsx:26 (`[mode]`), Overlay.tsx:134-137 (`logged` by `[mode]`), TradeDrawer TradesPage.tsx:161 | After a mode switch, TradesPage briefly renders LIVE trades under the "Backtest" subtitle, and the overlay `Strip` shows the other mode's block. The deep-link path (:42-49) runs `open()` against a stale `all`. | Store `{deps key, value}` and return `undefined` while the key mismatches (or `setV(undefined)` at the start of the effect). |
| 2 | Evaluations run against empty data before load, and `?? []` gives the memos new deps on every render. `const trades = useLive(...) ?? []` and `dismissed ... ?? []` make a new `[]` each render until loaded, so the `evals` `useMemo` reruns on every render. Before trades load, `evaluate(c, [], ...)` returns wrong status and P&L, which the list and Detail render. | web/src/app/prop/PropPage.tsx:35,43-44,55 | Wrong numbers flash on the prop page (FAILED accounts look ACTIVE at $0). The same pattern in the overlay (`allTradesQ ?? []` in `evals`, Overlay.tsx:115-116) can briefly auto-select a failed challenge as `detectedId` (main is hidden then, but `setup` can be acted on via Enter). | Treat `trades === undefined \|\| dismissed === undefined` as Loading and pass the raw query results to `useMemo`. |
| 3 | Hooks lint is not enforced. There is no ESLint config in `web/`, so the `eslint-disable-line react-hooks/exhaustive-deps` comments (live.ts:14, TradesPage.tsx:39,49, Overlay.tsx:156,168,177) suppress nothing. #3 above is exactly the bug this rule catches. | web/ (no eslint.config.js) | Stale-closure and dependency bugs reach `main` unchecked. | Add a minimal flat config with `eslint-plugin-react-hooks` (rules-of-hooks + exhaustive-deps) and run it in `npm run build`. |
| 4 | The overlay rescans the whole trades table and re-evaluates every challenge on each rule tick. `toggle` saves the trade (Overlay.tsx:211). That re-emits `db.trades.toArray()` (:102) and `logged` (:134), which recomputes `evals` (:115), and each `evaluate` replays the account's full history. | web/src/overlay/Overlay.tsx:102,115-116,211 | Fine at hundreds of trades. At thousands, each keypress (1-9) costs O(challenges × trades) inside the PiP window. Today's memo removed the per-render cost, not the per-write cost. | Compute `evals` from a key that ignores DRAFT/TRADEABLE edits, e.g. a memo keyed on LOGGED/CLOSED trades with `account_id`, or evaluate only `pickable` plus the selected account. |
| 5 | `useUnseen` scales as rows × unread and returns a new object each render. `trade(id)` is `unread.some(...)`, called twice per log row (TradesPage.tsx:89-90) and per MT5 inbox row. | web/src/app/alerts/Alerts.tsx:20-29 | With 1,000+ rows shown ("Show all") and a large unread backlog, that is about 2M comparisons per re-render. | `const ids = useMemo(() => new Set(unread.map(n => n.trade_id)), [unreadQ])` and do `has()` lookups. |
| 6 | Opening a trade marks its alerts seen twice. `open()` calls `seeTrade` (TradesPage.tsx:36), and the new effect (:38-39) fires again because `openNew` is still true until the liveQuery catches up. That gives two `markSeen` transactions on the same notes, two `updated_at` bumps and two outbox puts/syncs. | web/src/app/TradesPage.tsx:36-39 | Extra writes plus sync churn. The second write uses the earlier snapshot of the notes. | Drop `seeTrade` from `open()` and let the effect handle it (it already covers alerts that sync in later). |
| 7 | The entry chunk pulls in backup/import code for every route, the overlay included. `main.tsx:7` statically imports `purgeLocal`, which brings in `lib/backup.ts` and with it `functions/lib/trade-row`, `functions/lib/image` (sniffImage), and the `shared/journal` and `shared/prop` validators. | web/src/main.tsx:7,26; web/src/lib/backup.ts:4-13 | The entry is 358.8 kB / 113.7 kB gz. The overlay should load the minimum it needs. | `void import('./lib/backup').then((m) => m.purgeLocal())` (optionally in `requestIdleCallback`), or move `purgeLocal` into `sync.ts`. |
| 8 | Chart CSS is loaded as a side effect of importing a hook. The new comment says that importing `useWidth` "also loads charts.css (without it SVG fills black)". FloorChart relies on that import. | web/src/app/dashboard/charts.tsx:2-4, web/src/app/prop/FloorChart.tsx:3 | Fragile: anyone who inlines or moves `useWidth` brings back the black-chart bug from commit 6cd6247. | Add an explicit `import '../dashboard/charts.css'` in FloorChart.tsx (one line), or move the SVG fill defaults into `styles/tokens.css`. |
| 9 | Network JSON goes into Dexie without validating its shape. `body[k.listKey] as T[]` and `(await res.json()) as { trades: Trade[]; ... }` in the pulls; `fetchStatus` and `/api/import/status` responses in Mt5.tsx:25-31,163-166. `isJson` only checks status and content-type. | web/src/lib/sync.ts (pullDocs, pull), web/src/app/mt5/Mt5.tsx:25-31 | One server shape regression, or old/new client skew during a deploy, puts bad rows into IndexedDB. Every `useLive` consumer then renders them, and `!` assertions turn them into crashes (see Critical #2). | Run pulled rows through the validators the repo already has (`parseTrade`, `parseChallenge`, `parseWeek`, as `backup.ts` already does) and skip invalid rows with a logged error. |
| 10 | The drawer selection survives a mode switch. `editing` is not cleared in `pickMode`, so the drawer unmounts (`live` becomes undefined) and `useBackCloses` runs `history.back()`. Switching back to the original mode reopens a drawer the user never asked for. | web/src/app/TradesPage.tsx:27-29,34,138 | Confusing UI; a history entry is popped by surprise. | `const pickMode = (m) => { setMode(m); setShown(PAGE); setEditing(null); };` (the deep-link path calls `open` after the mode switch, so it still works). |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| 1 | `useMt5Accounts` (Mt5.tsx:33-42): on `visibilitychange` to visible, call `load()` instead of waiting up to 60 s. Each consumer also runs its own `setInterval`. A module-level store with `useSyncExternalStore` would give one timer. | Fresher balance on the overlay when returning from MT5. |
| 2 | main.tsx:17-20: a tab that stays visible (second monitor) never checks for updates. Add a long timer, e.g. every 6 h, that only checks when `document.hidden`. | The fix in today's diff only covers tabs that get hidden and come back. |
| 3 | `OverlayPanel` (Overlay.tsx:98-535, about 440 lines, 8 `useLive`/poll hooks, 10+ state slices) would benefit from splitting `SetupSection`, `EntrySection` and `ExitSection` into components. | Narrower re-renders and easier reasoning about the `trade?.id` reset effects (:149-170). |

## Render Path Analysis
- **Triggers**: (a) Dexie `liveQuery` emissions. Any write to a table re-runs every query on that table and, when the result changed, emits a fresh array (local saves, sync pulls every 15 s cycle, `markSeen`, `purgeLocal`). (b) `useSyncExternalStore(syncStatus)`, deliberately confined to `ConflictBanner`/`SyncPill` (Overlay.tsx:88-96). (c) Polls: quotes every 30 s (prices.ts), MT5 status every 60 s per hook instance (Mt5.tsx:36-40). (d) Local UI state.
- **Overlay**: `OverlayPanel` subscribes to rules, pairs, all trades, challenges, dismissed MT5 docs, `logged` by mode, MT5-for-trade and quotes. Any trades write (each rule tick, :211) re-renders the whole panel. `active` and `evals` recompute (memoized on the query arrays, so only once per write), and `Strip` recomputes `blocks()` once per change (today's `useMemo`, :539). This is acceptable for a single user, but the per-write cost grows with history (Rec #4). The PiP portal renders the same tree into `pipWin.document.body`, so no extra renders.
- **TradesPage**: three subscriptions (rules, trades by mode, unread notes) plus children (`Mt5Inbox` has its own). Each emission re-renders the 20-box grid, the log (sliced to `shown`) and the drawer. The inline `onClose` makes the drawer focus effect re-run on every one of these renders (Critical #3). `unseen.trade` is O(unread) per cell (Rec #5).
- **PropPage**: `evals` is memoized, but its deps are new `[]` literals every render until the queries load (Rec #2). After load it recomputes only when challenges, trades or dismissed docs change.
- **Unnecessary renders**: `useUnseen` returns a new object each render (cheap, but it gives `useEffect` users unstable deps). `useLive` sets state on every emission even when the result is deep-equal (liveQuery already skips some unchanged results, but not cross-table re-runs that return equal arrays). There are no `React.memo` boundaries, which is fine at this size.

## Type Safety Assessment
- `tsconfig.json` is `strict` with `noUnusedLocals`/`noUnusedParameters`, and `tsc --noEmit` passes on the working tree.
- Trust boundaries: rules are validated with `validateRuleSet` before caching (live.ts:26), and the settings parsers (`parsePairs`, `parseProfiles`) validate settings. Sync pulls and MT5 status are only cast with `as` (Rec #9), so IndexedDB contents are typed by assertion rather than checked.
- Non-null assertions in render paths (`rs!`, `.find(...)!`, `evals.get(...)!`, `b.trades.at(-1)!`) are safe only while the data invariants hold. Without an error boundary, any violation crashes the app (Critical #2).
- `(e as Error).message` is used in several catch blocks (Overlay `run`, Mt5 `log`). A thrown non-Error renders `undefined`, which is minor.
- `useLive<T>` returns `T | undefined`, which is good, but callers mostly collapse it with `?? []` and lose the loading/empty distinction (Rec #2). The deliberate `undefined`/`null` split in `useRules` is a good pattern to copy.
- No implicit `any`. `pipApi` is cast through `unknown` with a local `Pip` type (Overlay.tsx:43-44), which is acceptable for an API that lib.dom does not type yet.

## Verdict Details
- Component Architecture: CONCERNS (OverlayPanel is monolithic; TradeDrawer's effect does not use the existing ref pattern)
- State Management: CONCERNS (overlay reload loses unsaved state; `useLive` stale results and swallowed errors; double markSeen)
- Type Safety: CONCERNS (unvalidated network JSON written to IndexedDB; render-path `!` without a boundary)
- Rendering Performance: PASS with notes (today's memoization helps; per-write full evaluation and O(n×m) unseen lookups remain)
- Bundle Impact: CONCERNS (backup/import validators in the entry chunk; otherwise routes are lazy and lucide imports are per-icon)

---

## 4. Backend Engineer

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

---

## 5. Structural Engineer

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

---

## 6. Repo Maintainer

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

---

## 7. Production Readiness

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

---

## 8. DX Engineer

# DX Audit: TradeGate repo health (incl. uncommitted changes of 2026-12-08)

**Perspective**: Developer Experience Engineer (the "developer" is the owner: a trader who sets up, deploys and runs the app)
**Date**: 2026-12-08
**Scope**: README.md, android/README.md, web/public/TradeGateSync.mq5 (+ .ex5), web/src/app/mt5/Mt5.tsx, web/functions (API errors, middleware), web/e2e/run.ps1, `git diff` working tree (35 files)

## Plan Summary
Today's diff bumps the EA to 1.21 (initial SL sent as `sl`, trailed stop as `sl_now`), makes the Inbox SL field always editable ("Initial SL"), adds port/process clean-up to the e2e runner, shows "Sign in again" when a pull is refused, and cuts D1 reads on the MT5 status poll. Setup and day-to-day paths are mostly well-documented; the weak spots are opaque auth failures for the EA, a Settings status that can hang, and an e2e runner that now kills processes it does not own.

## Files Reviewed
| File | DX Role | Risk |
|------|---------|------|
| README.md | Setup, deploy, install docs | Medium (stale numbers, missing secrets) |
| web/e2e/run.ps1 | Local browser test runner | High (kills unrelated processes; misleading failure text) |
| web/functions/api/_middleware.ts, lib/access.ts | Auth errors for browser + EA | High (one opaque 401 for every cause) |
| web/src/app/mt5/Mt5.tsx | MT5 setup panel + Inbox | Medium (status can hang; missing redeploy step) |
| web/public/TradeGateSync.mq5 / .ex5 | EA the owner installs | Medium (binary may lag source) |
| web/functions/api/import/mt5/index.ts | Import endpoint error replies | Low (messages are good) |
| web/src/app/alerts/Alerts.tsx, src/lib/alerts.ts | Push setup messages | Low |
| web/src/lib/sync.ts, src/overlay/SyncPill.tsx | Sync status messages | Low (improved today) |
| android/README.md | APK build/sign | Low (clear) |

## Verdict: APPROVE WITH CHANGES

## Critical Issues (Must Fix)
| # | Issue | Impact on Developer | Fix |
|---|-------|-------------------|-----|
| 1 | **e2e runner kills processes it does not own** (new today). `web/e2e/run.ps1:22` stops every `node.exe` whose command line contains `wrangler`, `:23` and `:55` stop every `workerd`, `:24-28` stop *any* process listening on 8788, and `:54` repeats the wrangler kill after every suite. | Running the tests while a `wrangler pages dev` (any port), a `wrangler pages deploy`, or `wrangler d1 ... --remote` runs in another terminal silently kills it mid-operation (an interrupted remote migration or deploy is the worst case). No warning is printed. | Track only what the script starts: keep `$srv.Id` and kill its process tree (`taskkill /T /F /PID $srv.Id`). For leftovers, only stop the owner of port 8788 and only if its command line contains `e2e\out` (the `--persist-to` path), and print `stopped leftover test server PID n`. |
| 2 | **Every auth failure is the same `{"error":"unauthorized"}`**. `web/functions/api/_middleware.ts:17-25` swallows the reasons thrown by `verifyServiceJwt` (`web/functions/lib/access.ts:44` "service token not configured", `:51` "service token not allowed") and logs nothing. | The EA panel shows `refused (401): unauthorized` (`TradeGateSync.mq5:312`) whether the `ACCESS_SERVICE_CLIENT_ID` secret is missing, not yet deployed, or holds a different token's ID. The owner cannot tell which of setup steps 1–3 is wrong, and Workers Logs has nothing. | On the import route only, return the reason: `{ error: 'unauthorized', reason: 'ACCESS_SERVICE_CLIENT_ID is not set (Pages secret; redeploy after setting it)' }` / `'this service token is not the one in ACCESS_SERVICE_CLIENT_ID'`, and `console.warn` it. The caller already passed Cloudflare Access, so this leaks nothing useful. Browser routes can keep the bare 401 but should also `console.warn(reason)`. |
| 3 | **MT5 panel status hangs on "Checking…"**. `web/src/app/mt5/Mt5.tsx:163-165`: a 401, an Access login redirect, a 5xx or a network error all end in `setStatus(null)` or a swallowed catch, and `:173` renders `null` as "Checking…" forever. | The one place that should say "you're signed out" or "the server failed" shows a spinner-text with no end; the owner waits or re-does setup steps. | Keep a third state: `fetch(...).then(r => isJson(r) ? r.json() : Promise.reject(r.status))...catch(code => setStatus({ error: code === 0 \|\| code === undefined ? 'Could not reach TradeGate' : 'Signed out or server error (HTTP ' + code + '): reload the page' }))` and render it in the status line. |
| 4 | **Setup step 3 omits the redeploy**. `web/src/app/mt5/Mt5.tsx:180` tells the owner to run `wrangler pages secret put ACCESS_SERVICE_CLIENT_ID` but not to redeploy; README:130 says Pages secrets only apply after `npm run deploy`. | Status stays "Not switched on yet: finish steps 1–3" (`Mt5.tsx:173`) and the EA gets 401 even though the owner did exactly what the panel said. | Append to step 3: "…then run `npm run deploy` (a new secret takes effect on the next deploy)." Also change the `:173` text to "Not switched on yet: finish steps 1–3 and redeploy." |
| 5 | **The "ready to use" `.ex5` may not match the 1.21 source**. `web/public/TradeGateSync.ex5` was written at 09:48:08 and `TradeGateSync.mq5` at 09:54:04 today; the source diff (1.20 → 1.21, `sl_in`/`sl_now`, `QueueSince` now queues close deals) was edited after the last compile. The primary download button (`Mt5.tsx:186`) serves the `.ex5`. | If stale, the owner installs an EA that still sends the trailed stop as `sl` (wrong R) or misses closes, while the source, tests (`src/shared/mt5.test.ts:201`) and server assume 1.21. Nothing in the UI shows which EA version is running against the server. | Recompile in MetaEditor right before committing and check the panel title reads 1.21. Cheap guard: have the EA send `"ea":"1.21"` in the body (`TradeGateSync.mq5:291`), store it with the account row, and show "EA 1.20 on 11270489: update available" in the MT5 panel. |

## Recommendations
| # | Issue | Why | Fix |
|---|-------|-----|-----|
| 1 | `run.ps1:33` discards migration output (`*> $null`) and never checks `$LASTEXITCODE`. | A broken migration shows up later as unrelated suite failures. | `if ($LASTEXITCODE) { "== $suite MIGRATIONS FAILED"; $failed += $suite; continue }` and send output to `migrate-$suite.log`. |
| 2 | `run.ps1:38-39`: without `DEV_NO_AUTH=1` in `web\.dev.vars`, `/api/health` answers 401 and the runner waits 90 s then prints "SERVER DID NOT START". | Wrong diagnosis, 90 s × 19 suites wasted. | Treat 401 as "up but auth on": print `server answered 401: add DEV_NO_AUTH=1 to web\.dev.vars` and stop the run. Also check `Test-Path $Dist\index.html` up front ("run npm run build first"). |
| 3 | README is stale: `README.md:88` says 18 suites, `run.ps1:13-14` has 19; `README.md:27` describes "EA 1.20 hardening" but the EA is 1.21 and the initial-SL change is not mentioned; README's test section (`:91-92`) omits the `.dev.vars` prerequisite that `run.ps1:5` requires. | The README is the owner's only runbook. | Drop the hard-coded suite count ("all suites"), add one line on EA 1.21 (R from the initial stop; reinstall the EA), add "`web\.dev.vars` with `DEV_NO_AUTH=1`" to the test prerequisites. |
| 4 | README one-time setup "Secrets" (`README.md:124-131`) lists only the three Access secrets; `ACCESS_SERVICE_CLIENT_ID` lives only in the Settings panel and `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_JWK` have no generation steps anywhere. | Rebuilding the deployment from the README leaves MT5 import and push off with no list of what is missing. | Add both to step 5 with one line each on where the value comes from (and how to generate the VAPID pair). |
| 5 | `Alerts.tsx:92` "Push is not set up on the server yet." | States the problem, not the fix. | "Push is off on the server: set the Pages secrets VAPID_PUBLIC_KEY and VAPID_PRIVATE_JWK, then redeploy (README → Alerts)." |
| 6 | `npm run deploy` (`web/package.json` scripts) does not check for unapplied remote migrations; README:95-96 relies on memory ("apply it before deploying"). | Deploying code that queries a new column/table before migrating gives 500s on the live app. | Add a `predeploy` that runs `wrangler d1 migrations list tradegate --remote` and fails if anything is listed as unapplied. |
| 7 | Today's EA fix only corrects positions it re-sends. Old Inbox rows imported by 1.20 keep the trailed stop as `sl`; the EA's Sync button re-sends only 7 days (`TradeGateSync.mq5:468`), and a full resend needs the `TradeGateSync_backfilled_<login>` global variable deleted (`:397`), which is not documented. | The owner cannot fix older R values without knowing about MT5 global variables. | Document "Tools → Global Variables → delete `TradeGateSync_backfilled_<login>`, restart the EA" in the MT5 panel, or add an EA input `ResendAllHistory`. |
| 8 | `TradeGateSync.mq5:34-49`: if only one of Client ID / Secret is entered, the EA silently uses the remembered pair from `MQL5\Files\TradeGateSync.cred`. That file holds the secret in plaintext. | Rotating the token by pasting only the new secret keeps using the old ID, and the failure shows as a bare 401 (see Critical 2). | If exactly one input is set, `Alert("enter both Client ID and Secret")` and fail init. Mention in the panel's step 5 that the secret is stored in `MQL5\Files` and how to remove it. |
| 9 | `Mt5.tsx:75-85` "Log all" / "Dismiss all" have no try/catch. | A failure mid-loop leaves some rows done, no message, and the confirm state reset. | Wrap the loop; on error `setMsg('Stopped after ' + done + ': ' + e.message)`. |
| 10 | `web/src/lib/sync.ts:153` (`isGone`) matches the exact server text `unknown position` / `unknown notification` (`functions/api/import/mt5/[id].ts:22`, `notifications/[id].ts:19`). | Rewording one error message silently brings back the endless "Sync error" this change fixes. | Share the strings from one constant in `src/shared` (both sides already import from there), or return `{ gone: true }` and test it in `sync.test.ts`. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| 1 | `run.ps1`: print elapsed time per suite and a final table. | 12-minute runs; the owner wants to see which suite is slow. |
| 2 | MT5 panel: show each reported account's last heartbeat time (`accounts[].at` is already returned by `status.ts:14`). | Shows "EA is running" without opening MT5; `last` only moves on position sends. |
| 3 | A `web/.dev.vars.example` file with `DEV_NO_AUTH=1`. | Zero-config local dev and e2e. |

## Error Message Audit
| Error Scenario | Current Message | What Developer Needs | Suggested Message |
|---------------|----------------|---------------------|-------------------|
| EA: `ACCESS_SERVICE_CLIENT_ID` unset or not deployed | EA panel: `refused (401): unauthorized` (`_middleware.ts:24`, `TradeGateSync.mq5:312`) | Which step is missing | `refused (401): ACCESS_SERVICE_CLIENT_ID is not set on TradeGate (Pages secret, then npm run deploy)` |
| EA: token valid for Access but not the configured one | Same `refused (401): unauthorized` | That the ID doesn't match | `refused (401): this service token is not the one in ACCESS_SERVICE_CLIENT_ID` |
| EA: token not in an Access Service Auth policy / wrong secret | `unexpected reply (sign-in page?): check the service token` (`TradeGateSync.mq5:322`) | Good; could name the step | `Cloudflare Access sent its login page: check step 2 (Service Auth policy) and the Client Secret` |
| EA: URL not allowed in MT5 | `add <url> in Tools > Options > Expert Advisors > Allow WebRequest` (`:305`) | — | PASS |
| EA: no credentials | Alert `enter the Access service token Client ID and Secret in the EA inputs` (`:405`) | — | PASS |
| EA: app never opened | `rules not set up yet: open the app once` (409, `import/mt5/index.ts:42`) | — | PASS |
| EA: malformed position | parser message with path, e.g. `positions[3].sl_now ...` (400, `:35`) | — | PASS |
| Settings MT5 panel: signed out / server error | `Checking…` forever (`Mt5.tsx:173`) | That it failed and why | `Could not load MT5 status (HTTP 401): reload to sign in again` |
| Settings MT5 panel: secret set but not deployed | `Not switched on yet: finish steps 1–3.` | The missing redeploy | `Not switched on yet: finish steps 1–3, then run npm run deploy.` |
| Push not configured | `Push is not set up on the server yet.` (`Alerts.tsx:92`) | How to set it up | `Push is off on the server: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_JWK, then redeploy.` |
| Inbox log without stop | `Enter your initial stop loss (needed for R).` (`Mt5.tsx:127`) | — | PASS |
| Sync pull refused by Access | `Sign in again` pill (`SyncPill.tsx:11`, new today) | — | PASS (was "Offline") |
| e2e: auth bypass missing | `== suite SERVER DID NOT START (see log)` after 90 s (`run.ps1:39`) | The real cause | `== suite: server answered 401: add DEV_NO_AUTH=1 to web\.dev.vars` |
| e2e: migration fails | nothing (`run.ps1:33` output discarded) | That migrations failed | `== suite MIGRATIONS FAILED (see out\migrate-suite.log)` |

## Developer Journey
**First use (setup).** README one-time setup is thorough for Access, D1, domain and Notion, and the MT5 panel's six steps are concrete (exact menu paths, token name, URL to whitelist, generated from `location.origin`). Friction: step 3 lacks "redeploy", so the status line keeps saying "Not switched on yet"; if the owner then checks the EA, it says only `refused (401): unauthorized` for three different mistakes. Push alerts need VAPID secrets that no document explains how to create.

**Daily use.** The EA panel reports status, last batch and balance; Inbox actions are clear and today's "Initial SL" field with the MT5 value as placeholder is a good change. The sync pill now says "Sign in again" instead of "Offline". Friction: after updating the EA source, the downloadable `.ex5` may be older than the source, and nothing shows which EA version is talking to the server. Older Inbox rows keep the trailed stop with no documented way to re-send history.

**Power use (deploy + test).** `npm test` → build → `run.ps1` → `npm run deploy` is a short, documented loop, and the runner's per-suite fresh databases are well done. Friction: the runner now kills any wrangler/workerd process on the machine, hides migration errors, and turns a missing `.dev.vars` into a 90-second "server did not start". `npm run deploy` does not guard against pending remote migrations.

## Verdict Details
- Error Quality: CONCERNS (EA 401s are indistinguishable; MT5 status can hang; e2e misdiagnoses auth)
- Defaults & Config: CONCERNS (secrets list incomplete in README; redeploy step missing in panel; no `.dev.vars` example)
- Keyboard Experience: PASS (overlay `1`–`9`/Enter/Esc, desktop hotkeys documented in README)
- Discoverability: PASS (setup lives in Settings; README links every install path)
- Workflow Integration: CONCERNS (e2e runner kills unrelated processes; deploy has no migration guard; `.ex5` not tied to source)

---

## 9. Performance Engineer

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

---

## 10. Accessibility Engineer

# Accessibility Audit: TradeGate (repo health + uncommitted changes of 2026-12-08)

**Perspective**: Accessibility Engineer
**Date**: 2026-12-08
**Plan**: repo mode: `web/src` working tree, including `git diff` (33 files; UI-relevant: Overlay.tsx, Mt5.tsx/mt5.css, PropPage.tsx/prop.css, FloorChart.tsx, charts.tsx, TradesPage.tsx, Alerts.tsx, tokens.css, sync.ts, main.tsx)

## Plan Summary
TradeGate is a keyboard-driven checklist overlay (also in a Document PiP window) plus app pages with drawers, a bell popover, segmented controls and SVG charts, in light and dark themes. Today's diff mostly moves code around (shared `money`/`band`/`.pill`, `useWidth`, `isJson`). It also changes the always-shown MT5 Inbox "Initial SL" input and adds a new `auth` sync state that pulls can now trigger. Most of the a11y basics hold up: icon buttons have labels, lucide icons get `aria-hidden` by default, colour is never the only signal, charts have a text alternative and arrow-key reading, reduced motion is respected, and contrast tokens pass. But four of the five known leftovers are still open: drawer focus trap, overlay Escape-deletes, PiP `lang` and status regions. The Inbox labels are now fixed.

## Files Reviewed
| File | A11y Role | Risk |
|------|----------|------|
| web/src/overlay/Overlay.tsx | Core keyboard flow (1–9 / Enter / Esc), PiP window, step sections, override confirm | High |
| web/src/app/TradesPage.tsx | Trade drawer (`role=dialog aria-modal`), trade log table | High |
| web/src/app/BacktestTools.tsx | Drawer (dialog), Quick entry form, status messages | High |
| web/src/app/journal/JournalPage.tsx | Lightbox dialog, `rich-view` role=button | Medium |
| web/src/app/controls.tsx | `Seg` radiogroup (used everywhere), `UndoBar` status, `SampleBoxes` | High |
| web/src/overlay/SyncPill.tsx + web/src/lib/sync.ts (diff) | Sync live region; new `auth` state from pulls | Medium |
| web/src/app/alerts/Alerts.tsx | Bell popover, settings status | Low (well done) |
| web/src/app/mt5/Mt5.tsx + mt5.css (diff) | Inbox row: select, Initial SL input, Dismiss | Medium |
| web/src/app/prop/PropPage.tsx + prop.css (diff) | Accounts table rows used as links | Medium |
| web/src/app/dashboard/charts.tsx, web/src/app/prop/FloorChart.tsx (diff) | SVG charts, keyboard crosshair, tooltip status | Low |
| web/src/styles/tokens.css (diff) | Colour tokens, focus ring, `(pointer: coarse)` targets, reduced motion | Medium |
| web/src/app/Shell.tsx | Landmarks, nav `aria-current`, theme toggle | Low |

## Verdict: NEEDS REWORK

Each critical issue is small to fix on its own (1–15 lines), but together they break two WCAG A criteria in the core trade flow (2.4.3 focus order, 3.1.1 language of page) and make modal behaviour unreliable for keyboard and screen-reader users. Four of them are leftovers that earlier audits already flagged.

## Critical Issues (Must Fix)
| # | Issue | WCAG Criterion | File(s) | Impact | Fix |
|---|-------|---------------|---------|--------|-----|
| C1 | **Drawers and the lightbox claim `aria-modal="true"` but trap nothing and return focus nowhere.** Tab leaves the drawer into the page behind it (no trap, no `inert` on the background). On close the component unmounts and focus drops to `<body>`. The Backtest `Drawer` and the `Lightbox` don't even move focus in on open. (Known leftover, still open.) | 2.4.3 Focus Order (A), 2.1.2, 4.1.2 | `web/src/app/TradesPage.tsx:163-168,185`; `web/src/app/BacktestTools.tsx:24-40`; `web/src/app/journal/JournalPage.tsx:486-497` | Keyboard users tab "behind" an overlay they can't see past. Screen-reader users, told the dialog is modal, still get background content in browse mode. After closing, focus restarts at the top of the page. | One shared `useModal(ref)` in `controls.tsx` next to `useBackCloses`: save `document.activeElement` on open; set `inert` on the `.shell` siblings (or on `#root` children other than the portal); focus the first focusable (Close) element; restore the saved element on cleanup. Use it in all three dialogs. |
| C2 | **Escape deletes the trade in the overlay.** A global `keydown` on `win` sends Esc to `reset()`: the first press arms, a second within 3 s soft-deletes. This also fires while typing in an input (the `typing` guard only covers 1–9) and right after the override dialog is dismissed. Arming changes only the button text, which is not announced. (Known leftover, still open.) | 3.3.4 Error Prevention (AA), 3.2.2 On Input (A) | `web/src/overlay/Overlay.tsx:309-313`, `261-271`, `382-384` | Esc is the universal "get me out" key (closing a date picker, leaving a field, a screen reader's focus-mode exit when passed through). Two quick presses destroy the active trade. The only recovery is a silent Undo toast (see C5). | Don't let Esc arm or confirm a destructive action: Esc should close the override, collapse the section or blur the field, and nothing else. Keep delete on the button only (with click-to-confirm). If an Esc shortcut must stay, ignore it when `typing` and announce the armed state through a persistent `aria-live` region. |
| C3 | **Focus is lost on every step change in the overlay.** `sec()` renders only the open section's body. When Open/Close/Log succeeds, or an Edit (step back) runs, the button that had focus unmounts and focus falls to `<body>`. When the override confirmation appears, the "Open trade" button is swapped for a `role="alertdialog"` that never receives focus. | 2.4.3 Focus Order (A), 4.1.3 | `web/src/overlay/Overlay.tsx:338-346`, `466-480`, `219-225`, `255-260` | Screen-reader users hear nothing and lose their place after each action. The `alertdialog` is never announced as a dialog, so its "Take anyway / Cancel" choice is invisible to them. Sighted keyboard users also land at the top of the document for Tab. | After a step transition, focus the newly opened section's header button (`.sec-h`) or its first control (the pattern already used for `entryInput` at line 187). On `confirmOverride`, focus "Cancel" (the safe choice) and give the alertdialog `aria-describedby` pointing to the violation list. |
| C4 | **The PiP window document has no language.** `popOut()` copies styles and sets the title but never sets `lang` on the new document's `<html>`. The main page has `lang="en"` (`web/index.html:2`). (Known leftover, still open.) | 3.1.1 Language of Page (A) | `web/src/overlay/Overlay.tsx:66-73` | Screen readers may read the pop-out checklist (the main trading surface during live trading) with the wrong voice and pronunciation rules. | One line in `popOut`: `w.document.documentElement.lang = document.documentElement.lang \|\| 'en';` |
| C5 | **Status messages are mounted together with their live region, so screen readers often skip them.** `{msg && <p role="status">…}` creates the region and its text in the same render. NVDA, JAWS and VoiceOver commonly announce only changes to a region that already exists. That includes the delete **Undo** toast, which is the only recovery path for C2. (Known leftover, still open.) | 4.1.3 Status Messages (AA) | `web/src/app/controls.tsx:68-76` (UndoBar); `web/src/app/alerts/Alerts.tsx:124`; `web/src/app/BacktestTools.tsx:102,137`; `web/src/app/mt5/Mt5.tsx:99`; `web/src/app/pages.tsx:67,156,219`; `web/src/app/prop/PropPage.tsx:468`; `web/src/overlay/Overlay.tsx:432,457,488,517` | Save and confirm results ("Saved EURUSD long +1.20R…", "Test sent…", "EURUSD trade deleted · Undo") are not heard, so users can't tell whether an action worked or that Undo exists. | Render the region always and change only its contents, e.g. `<p className="form-msg" role="status">{msg && …}</p>` (hide when empty with `:empty { display:none }`). For UndoBar, keep one persistent `role="status"` wrapper in Shell/Overlay and render the bar inside it. (`role="alert"` errors are announced on insertion and can stay.) |
| C6 | **New in today's diff: the "Sign in again" state is not announced.** `sync.ts` now reports `auth` when a pull is refused. In that state `SyncPill` swaps its `role="status"` `<span>` for a `<button>` with no live region, so the change that matters most (queued trades won't upload until you sign in) removes the live region instead of updating it. The same region also announces "Saving → Synced" on every sync cycle, which is chatty. | 4.1.3 Status Messages (AA) | `web/src/overlay/SyncPill.tsx:16-18`; `web/src/lib/sync.ts:333` (diff) | A screen-reader user keeps journaling while nothing syncs and never learns the login expired. Routine announcements every cycle train users to ignore the pill. | Wrap both variants in one persistent `<span role="status" aria-live="polite">` and render the button inside it. Announce only state *class* changes (offline/auth/error/synced), not each "Saving", e.g. visually-hidden text that changes only on those transitions. |
| C7 | **Prop accounts table rows are links with no visible focus and no semantics.** `<tr tabIndex={0} onClick onKeyDown=Enter>`: the CSS sets `outline: none` and shows focus only as `--surface-2` on `--surface` (1.10:1 light, 1.13:1 dark). The row has no role or accessible name saying it opens the account, and Space does nothing. | 2.4.7 Focus Visible (AA), 4.1.2 Name, Role, Value (A), 1.4.11 | `web/src/app/prop/PropPage.tsx:140`; `web/src/app/prop/prop.css:44` | Keyboard users can't see which account row they're on. Screen-reader users hear table cells with no hint they can activate them. | Follow the Trade log's pattern (`TradesPage.tsx:104`): make the account name a real `<button>`/`<a href="/prop?c=…">` inside `td.pt-name`, keep the row click for mouse users, and remove `tabIndex`/`onKeyDown` from the `<tr>`. Or at minimum drop `outline: none` so the global `:focus-visible` ring shows. |

## Recommendations
| # | Issue | WCAG Criterion | Fix |
|---|-------|---------------|-----|
| R1 | `Seg` (and the exit `.tri`) use `role="radiogroup"`/`role="radio"`, but every option is a Tab stop and arrow keys do nothing. Screen readers announce "radio button 1 of 4" and users then press arrows in focus mode, which does nothing. Used for Pair, Direction, Mode, Account, Exit reason and Quick entry (`web/src/app/controls.tsx:29-37`, `web/src/overlay/Overlay.tsx:290-295`). | 4.1.2, 2.1.1 | Add a roving tabindex (`tabIndex={checked ? 0 : -1}`) and ArrowLeft/Right/Up/Down handling in `Seg` (about 10 lines, one place). Or switch to `aria-pressed` toggle buttons, which matches how they behave today. |
| R2 | The single-character shortcuts 1–9 are active page-wide whenever focus isn't in an input (`Overlay.tsx:327-330`), with no way to turn them off. Speech-input users saying "one" or "two" can tick rules by accident. | 2.1.4 Character Key Shortcuts (A) | Add a setting to disable them, or only honour them when focus is inside `.ov-b` (the checklist main) rather than anywhere in the window. |
| R3 | Touch targets that `(pointer: coarse)` misses (project bar: 44 px): Inbox `select` and `.mt5-sl` at 30 px (`web/src/app/mt5/mt5.css:10`, width touched today), overlay trade tabs at 30 px (`web/src/overlay/overlay.css:26`), `.rich-btn` at 30 px and `.thumb-check` at 24 px (`web/src/app/journal/journal.css:70,94`), journal `.tabs-row` at 36 px, `.nav-item` at 38 px, `.field input`/`select` at 38 px. | 2.5.8 / 2.5.5 | Add these selectors to the coarse block in `tokens.css:157-164` (or their own files' coarse blocks), setting `min-height: 44px`. |
| R4 | Form control borders `--border-strong` reach only 1.48:1 (light) and 1.71:1 (dark) against `--surface`, so input, select and segmented-control boundaries are below 3:1. | 1.4.11 Non-text Contrast (AA) | Darken `--border-strong` for inputs (about `#8a99ad` light, `#55657d` dark, both ≥3:1), or add a dedicated `--input-border` token. |
| R5 | The Inbox "Initial SL" validation error (`Mt5.tsx:153`, `role="alert"`) is not tied to the input, which has no `aria-invalid`. The per-row "Dismiss" and "Attach" buttons all have the same name in a list of many rows. | 3.3.1, 2.4.6 | Set `aria-invalid={!!err}` and `aria-describedby` on `.mt5-sl` pointing to the error id. Label rows with context: `aria-label={`Dismiss ${d.pair} #${d.position_id}`}`. |
| R6 | `rich-view` `role="button"` sets `aria-label={`${label}: click to edit`}`, which *replaces* the formatted journal text, so screen-reader users can't read their notes without entering edit mode (`web/src/app/journal/JournalPage.tsx:287`). | 1.3.1, 4.1.2 | Drop the `aria-label` and add `aria-describedby` to a hidden "press Enter to edit" hint. Or render an explicit "Edit" button next to readable text. |
| R7 | Direction icons use `aria-label="long"`/`"short"` on a bare `<svg>` with no `role="img"`, so some screen readers skip them (`Overlay.tsx:411`, `TradesPage.tsx:95`). | 1.1.1 | Add `role="img"`, or use visually hidden text (`<span className="sr">long</span>`) next to an `aria-hidden` icon. |
| R8 | Bell popover: Tab past its last item leaves it open (it closes only on mousedown outside or Esc), and the popover is a `region` not linked to focus (`web/src/app/alerts/Alerts.tsx:43-52,62`). | 2.4.3 | Close on `focusout` when the new `relatedTarget` is outside `box`. Optionally move focus to the first item on open. |
| R9 | Chart tooltips mount with `role="status"` on first hover and announce on every pointer move, which is noisy for screen-reader users using a mouse or touch (`charts.tsx:90`, `FloorChart.tsx:68`). Neither chart supports Home/End. | 4.1.3 | Announce only on keyboard navigation (a persistent visually hidden live region updated from `onKeyDown`) and add Home/End. |
| R10 | There is no skip link. Landmarks exist (`nav aria-label="Main"`, `main` in `Shell.tsx:59,77`), but keyboard-only users go through 8+ nav links on every page load. | 2.4.1 Bypass Blocks (A, met through landmarks only) | Add `<a className="sr skip" href="#main">Skip to content</a>`, shown on focus, plus `id="main"` on `<main>`. |

## Nice-to-Haves
| # | Suggestion | Rationale |
|---|------------|-----------|
| N1 | Add an e2e a11y smoke test (axe-core via the existing `web/e2e` runner) over overlay, trades drawer, prop and settings in both themes | These regressions (C1, C5, C7) keep coming back between audits. An automated gate would catch roughly half of them. |
| N2 | The Strip `aria-label` sits on a plain `div` (`Overlay.tsx:544`), so it is often ignored | Give it `role="group"` (or `role="img"`) so the label is exposed. |
| N3 | `.sec-h:disabled` at `opacity: 0.55` (`overlay.css:36`) | Disabled controls are exempt, but the summary text in disabled section headers ("EURUSD · long · LIVE") carries information and drops below 4.5:1 in dark mode. |

## Keyboard Navigation Walkthrough
| Step | Action | Expected Focus | Expected Announcement | Plan Handles? |
|------|--------|---------------|----------------------|---------------|
| 1 | Open `/overlay`, Tab | Brand link → SyncPill → App → Pop out → theme → Reset | "TradeGate, link"; "Synced, status"; buttons by name | Yes |
| 2 | Tab into Pair `Seg`, press ArrowRight | Next pair selected | "XAUUSD radio button, checked, 2 of 4" | **No**: each radio is a Tab stop and arrows do nothing (R1) |
| 3 | Press Enter (Start checklist) | Entry rules section | "Entry rules, expanded" | **Partly**: works, but focus drops to `<body>` because the setup body unmounts (C3) |
| 4 | Press 1–9 | Rule toggles | "E1 …, checkbox, checked" | Only when focus is on that rule; otherwise a silent toggle and no announcement (C3/R2) |
| 5 | Enter → details | Entry input focused (`Overlay.tsx:187`) | "Entry, edit text" | Yes |
| 6 | Enter with missing rules | Override confirmation | "Override confirmation, alert dialog, Not tradeable…" | **No**: alertdialog never focused (C3) |
| 7 | Esc in an input, then Esc again | Field stays; nothing destroyed | Nothing | **No**: arms, then deletes the trade; Undo toast likely not announced (C2, C5) |
| 8 | Pop out (PiP), keys in the PiP window | Same keyboard flow in PiP | Language: en | Keys yes (`win` listener); `lang` missing (C4) |
| 9 | Trades page: Tab to "View EURUSD trade #12", Enter | Drawer Close button | "EURUSD long +1.2R, dialog" | Yes on open |
| 10 | Tab repeatedly inside the drawer | Cycles inside the drawer | – | **No**: escapes to the page behind (C1) |
| 11 | Esc in the drawer | Back to the View button that opened it | – | **No**: focus goes to `<body>` (C1) |
| 12 | Bell: Enter, arrows/Tab, Esc | Popover items; Esc returns to the bell | "Alerts: 3 new, expanded" | Yes (Esc returns focus); Tab-out leaves it open (R8) |
| 13 | Prop: Tab to an account row, Enter | Visible focus on the row; opens the account | "Account name, link" | **No**: no visible focus, no role (C7) |
| 14 | Dashboard/Prop chart: Tab, ArrowRight | Crosshair moves; value read | "Balance $10,250, floor $9,500…" | Yes (focus ring + status tooltip); noisy on hover (R9) |
| 15 | MT5 Inbox row: type a bad SL, press Log | Error announced, tied to the input | "Initial SL must be a price above 0" | Announced (`role=alert`); not linked to the input (R5) |

## ARIA Checklist
| Element | Role | Label | States | Keyboard | Notes |
|---------|------|-------|--------|----------|-------|
| Overlay section header `.sec-h` | button | title + summary | `aria-expanded`, `disabled` | Enter/Space | Good; focus lost when the body swaps (C3) |
| Entry rule | `role=checkbox` on button | rule label | `aria-checked` | Space/Enter, digit keys | Good |
| Exit mark `.tri` | radiogroup/radio | rule label | `aria-checked` | Tab only | Needs roving tabindex (R1) |
| `Seg` | radiogroup/radio | `aria-label` | `aria-checked` | Tab only | R1 |
| Active trade tabs | `nav` + buttons | "Active trades" | `aria-pressed` | Tab | Fine; icon labels lack `role=img` (R7) |
| Override confirm | alertdialog | "Override confirmation" | – | Enter/Esc via global | Not focused (C3) |
| Trade drawer / Backtest drawer / Lightbox | dialog, `aria-modal` | labelledby/label | – | Esc closes | No trap/inert, no focus return (C1) |
| Bell button | button | "Alerts: N new" | `aria-expanded`, `aria-controls` | Enter, Esc returns focus | Good |
| Bell popover | region | "Alerts" | – | Tab | R8 |
| SyncPill | status ↔ button | text | – | – | Region removed in `auth` (C6) |
| UndoBar | status | text | – | Tab to Undo | Mounted with its content (C5) |
| Charts | img + `tabIndex=0` | title + summary | – | ArrowLeft/Right | Good; add Home/End (R9) |
| Gauges | `aria-hidden` | – | – | – | OK: text counts beside them |
| Prop account row | none (`tr tabIndex`) | none | – | Enter only | C7 |
| Trade log row | `tr onClick` + View button | "View PAIR trade #n" | – | Tab to the button | Good pattern |
| MT5 Inbox controls | select / input / buttons | aria-labels present | – | Tab | Labels fixed (old leftover resolved); R5 |
| `SeenMark` | text | "New" / sr "Seen" | – | – | Good |
| `rich-view` | role=button | overrides the content | – | Enter/Space | R6 |
| Theme toggle | button | "Switch to dark mode" | – | Enter | Good |

## Verdict Details
- Screen Reader Compatibility: CONCERNS. Unannounced status messages (C5, C6); alertdialog never surfaced (C3); PiP has no lang (C4); row semantics (C7, R6).
- Keyboard Navigation: CONCERNS. Esc is destructive (C2); radiogroups lack arrow keys (R1); 2.1.4 character-key shortcuts (R2). Everything is otherwise reachable, and the charts are keyboard-readable.
- Focus Management: CONCERNS. No dialog trap or return (C1); focus lost on every overlay step change (C3); bell popover Esc→bell is correct.
- Color Contrast: PASS for text (computed: `--text-3` dark on `--surface-2` 4.93:1, light 5.02:1; `--warn-text` on `--warn-soft` 4.84:1; on `--surface-2` 4.58:1, which is tight; dark soft-tint badges 5.6–8.4:1; ring 5.17 / 6.98:1). CONCERNS for non-text contrast: input borders 1.48:1 / 1.71:1 (R4) and the prop row focus at 1.10:1 (C7).
- Motion Sensitivity: PASS. All transitions and drawer animations are gated by `prefers-reduced-motion: no-preference` (`tokens.css:146`, `trades.css:50`, `overlay.css:74`); there is no flashing content.

