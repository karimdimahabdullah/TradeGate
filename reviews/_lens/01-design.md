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
