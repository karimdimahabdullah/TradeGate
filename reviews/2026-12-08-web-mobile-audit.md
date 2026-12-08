# TradeGate web: small-Android audit (360 CSS px, Android Go, Brave TWA)

2026-12-08 · a11y, frontend, UX lenses · code review only, no device run. **[UV]** = unverified, check on the phone.

## High

1. **Journal can run the phone out of memory.** `JournalPage.tsx:53,219-223`, `weekpdf.ts:13-17,186-191`: every week's `PdfThumb` renders a 1240×1754 canvas plus 2400 px screenshots at once, and the current week re-renders after each 700 ms autosave. Bitmaps are never closed; PDF pages encode in parallel. Fix: hide or lazy-load previews on phones, `close()` bitmaps, encode pages one by one. [UV]
2. **Android Back leaves the page instead of closing overlays:** TradeDrawer (`TradesPage.tsx:176`), Backtest drawer (`BacktestTools.tsx:31`), Lightbox (`JournalPage.tsx:475`), bell (`Alerts.tsx:508`). On the first page it closes the TWA. Fix: `pushState` on open, close on `popstate`, as `PropPage.tsx:41-46` does.
3. **Sample-grid boxes are about 8.6 px wide** (`trades.css:6,11,60`, `controls.tsx:37`), failing WCAG 2.5.8 (24 px). Fix: 10 columns at 600 px and below.
4. **Bell popover goes off-screen left.** The header wraps at 360 px, putting the bell near the left edge; `right:0; width:336px` then overflows (`alerts.css:4`). Fix: at 600 px and below, `position:fixed; left:12px; right:12px`. [UV]
5. **Negative P&L may be impossible to type.** `controls.tsx:23` gives P&L (`Overlay.tsx:479`) `inputMode="decimal"`; many Android decimal keypads have no minus key. Fix: `inputMode="text"` on signed fields. [UV]
6. **Journal screenshot grid overflows:** `minmax(320px,1fr)` in a 280 px card (`journal.css:31`). Fix: `minmax(min(320px,100%),1fr)`.

## Medium

7. **Alert help assumes an address bar** (`Alerts.tsx:537`, `alerts.ts:604`); a TWA has none. Fix: give Android Settings → Apps → Notifications steps.
8. **Push badge is an SVG** (`push-sw.js:14`); Android needs a monochrome PNG. Fix: 96 px `badge.png`, 192 px icon. [UV]
9. **Wide tables scroll sideways with no cue:** trade log 760 px (`trades.css:18`), prop table 13 columns (`PropPage.tsx:141`). Fix: stacked rows on phones.
10. **Touch targets under 44 px:** `.btn-sm` 30, `.btn-icon` 32, `.seg`/`.tri` 30 (`tokens.css:339-360`), chip remove 22 (`shell.css:204`), `thumb-x` 28 (`journal.css:35`). Fix: 44 px minimum under `(pointer:coarse)`.
11. **One tap deletes a screenshot, no confirm or undo,** and the button sits on the image (`JournalPage.tsx:466`). Fix: arm, then confirm.
12. **Overlay re-renders twice every 15 s:** `Overlay.tsx:93` subscribes to all of `syncStatus`, re-running `evaluate()` per challenge over all trades (`:105-112`). Fix: own component for the conflict banner, `useMemo` evaluations.
13. **Keyboard can hide drawer footers:** no `interactive-widget` (`index.html:5`). Fix: `interactive-widget=resizes-content`. [UV]

## Low

14. **Sync may lag on resume** (`sync.ts:311-317`). Fix: `sync()` on `visibilitychange`. [UV]
15. **`notes` is never purged** (`backup.ts:174`) but fully scanned (`Alerts.tsx:469`, `sync.ts:289`). Fix: purge seen alerts after 90 days.
16. **Chart tooltips stick after a tap** (mouse events only, `charts.tsx:63`, `FloorChart.tsx:37`). Fix: pointer events.
17. **Desktop hints on the phone:** `kbd` badges, "Ctrl+V / drop" (`JournalPage.tsx:446`). Fix: hide under `(pointer:coarse)`.
18. **Pair input autocorrects** (`pages.tsx:62`). Fix: `autoCapitalize="characters" autoCorrect="off"`.
19. **All routes load at start** (`main.tsx:21-28`), even on `/overlay`. Fix: `React.lazy` per route.

Not checked: real device, TWA notification delegation and Android 13+ permission, memory profiling.
