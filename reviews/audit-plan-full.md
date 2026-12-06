# Full Spectrum Audit: TradeGate v1.0.0

**Date**: 2026-12-06
**Mode**: Repo Health (+ live/local browser testing)
**Source**: `main` @ 3f40feb, fixes on branch `phase-8-audit`
**Lenses Run**: 9/10
**Lenses Skipped**: Backend Engineer (Rust/Tauri) — desktop shell is a thin loader with no business logic; nothing changed there.

---

## Master Verdict: APPROVE WITH CHANGES (changes applied)

The core is solid: local-first writes (Dexie + outbox in one transaction), strict server validation, JWT re-check on every API call, LWW with strictly increasing timestamps, conflicts preserved, 177 unit tests green, Lighthouse Accessibility/Best Practices 100. Four defects were found by testing the running app and are fixed on `phase-8-audit`; none lost data.

## Evidence

| Check | Before | After |
|---|---|---|
| Unit tests (vitest) | 176 pass | 177 pass (+1 RED→GREEN) |
| `tsc -b` / `vite build` | clean / 137 kB gz JS | clean / unchanged |
| Lighthouse /dashboard (desktop) | A11y 100 · BP 100 | — |
| Lighthouse /overlay (mobile) | A11y **95** · CLS **0.244** | A11y **100** · CLS **0.001** |
| Lighthouse /trades (dark theme) | — | A11y 100 · BP 100, no console errors |
| Live site signed-out | 302 → Access login, branded "TradeGate", #F8FAFC, icon.png | — |
| API signed-out | 302 / `Www-Authenticate: Cloudflare-Access` | — |

SEO (82) failures — meta description, robots.txt, llms.txt — are irrelevant: private app behind Access.

## Verdict by Lens

| # | Lens | Verdict | Critical | Recommendations |
|---|------|---------|----------|-----------------|
| 1 | Design Engineer | APPROVE WITH CHANGES | 0 | 1 (fixed) |
| 2 | UX Engineer | APPROVE WITH CHANGES | 0 | 2 (fixed) |
| 3 | Frontend Engineer | APPROVE | 0 | 1 (fixed) |
| 4 | Backend Engineer (Rust) | Skipped | — | — |
| 5 | Structural Engineer | APPROVE | 0 | 0 |
| 6 | Repo Maintainer | APPROVE | 0 | 0 |
| 7 | Production Readiness | APPROVE WITH CHANGES | 0 | 1 (fixed) + 1 open |
| 8 | DX Engineer | APPROVE | 0 | 0 |
| 9 | Performance Engineer | APPROVE WITH CHANGES | 0 | 1 (fixed) |
| 10 | Accessibility Engineer | APPROVE WITH CHANGES | 0 | 1 (fixed) |

## All Critical Issues (Must Fix)

None. No path to data loss, auth bypass, or XSS was found.

## Cross-Cutting Concerns

| Concern | Flagged By | Root Cause | Unified Fix |
|---|---|---|---|
| Overlay jumps ~45 px on every load | UX, Perf, Frontend | Async Dexie reads render a "not loaded" state first: the false "Rules not loaded" banner and the empty new-trade form, then the real state | `useRules()` returns `undefined` (loading) vs `null` (not cached); `<main>` hidden until active trades load |

## All Recommendations

| # | Recommendation | Lens | File(s) | Status |
|---|---|---|---|---|
| 1 | Don't flash "Rules not loaded" while the cache is being read | UX | `src/lib/live.ts`, `src/overlay/Overlay.tsx` | ✅ fixed |
| 2 | Don't paint the empty form then jump to the open trade (CLS 0.244 → 0.001) | Perf/UX | `src/overlay/Overlay.tsx`, `overlay.css` | ✅ fixed |
| 3 | `<kbd>` hints on blue/red buttons 3.34:1 contrast (needs 4.5:1) — drop `opacity: 0.7` | A11y/Design | `src/styles/tokens.css` | ✅ fixed |
| 4 | Pull cursor `synced_at > ?` can skip a same-millisecond twin on a 500-row page edge → never reaches the other device. Now `>=`, client ignores equal versions | Prod | `functions/api/{trades,journal}/index.ts`, `src/lib/sync.ts` | ✅ fixed + test |
| 5 | Access login accent colour `#2563EB` not present in the login HTML (name, bg, logo are) | Design | Zero Trust dashboard | ⏳ user to check |

---

# Lens Reports

## 1. Design Engineer — APPROVE WITH CHANGES
- Tokens in `styles/tokens.css`, light default + dark theme via `data-theme`, `color-scheme` set per theme; PiP window kept in sync (`trackDocument`).
- Visual state coverage: loading / empty / offline / auth-expired / error / conflict all have distinct text+icon states (`SyncPill`, banners). Never colour alone.
- Issue: `kbd` used `opacity: 0.7`, failing contrast on primary/danger buttons. Fixed.
- Note: manifest `theme_color`/`background_color` are `#020617` (dark) while the app defaults to light; and `index.html` declares `color-scheme: dark`. Cosmetic (PWA title bar/splash); left as is.

## 2. UX Engineer — APPROVE WITH CHANGES
- Journey: open overlay → setup → entry rules (number keys) → details → open → exit → log. Keyboard-first (Enter/Esc), override needs explicit "Take anyway".
- Issue: false "Rules not loaded" warning flashed on each load. Fixed.
- Issue: panel jumped from empty form to the active trade. Fixed.
- Expired login: pill becomes "Sign in again · N queued", click reloads; queue kept. Good.

## 3. Frontend Engineer — APPROVE
- Render path: routes by pathname, `useLive` (Dexie liveQuery) subscriptions cleaned up, `useSyncExternalStore` for sync/theme.
- Type safety: strict TS, clean `tsc -b`. Server parsers return only known fields.
- Fixed `useRules` tri-state (`RuleSet | null | undefined`); the other callers only test truthiness, unchanged.

## 5. Structural Engineer — APPROVE
- `src/shared/*` used by both client and Functions (rules, settings, journal validation) — single source of truth. Metrics in one tested module (`lib/metrics.ts`) per hard rule 7.

## 6. Repo Maintainer — APPROVE
- Conventions consistent; comments explain *why*; `shortcut:` notes present. `handoff*.md` git-ignored.

## 7. Production Readiness — APPROVE WITH CHANGES
| Failure mode | Behaviour |
|---|---|
| Network drops mid-trade | Dexie + outbox in one transaction; retried on online/focus/15 s ✅ |
| Access session expires | `redirect: 'manual'` detects it, queue kept, "Sign in again" ✅ |
| Two devices edit | LWW by `updated_at`, loser stored in `conflicts`, banner ✅ |
| Server rejects a record (400) | Stays queued, "Sync error" pill with message (never dropped) ✅ |
| Same-ms twins on page edge | Could be skipped on pull → **fixed** (`>=` cursor) |
| Storage eviction | `navigator.storage.persist()` requested ✅ |
| Notion down | Queued, never blocks saving ✅ |
- Headers: Pages adds `nosniff` + `strict-origin-when-cross-origin`; images served with `default-src 'none'` CSP. No page CSP — acceptable for a single-user app behind Access.

## 8. DX Engineer — APPROVE
- Server errors name the field (`pair: string up to 20 chars required`); Notion missing-token error names the exact dashboard path.

## 9. Performance Engineer — APPROVE WITH CHANGES
- JS 439 kB (137 kB gz), CSS 6.8 kB gz, precache 548 KiB; 15 s sync interval is one small GET when idle.
- CLS 0.244 on overlay → 0.001 (fixed). Equal-version pulls no longer rewrite Dexie (no needless re-render every 15 s from the re-sent cursor row).

## 10. Accessibility Engineer — APPROVE WITH CHANGES
- Keyboard: focus-visible ring, dialogs `role=dialog aria-modal`, Escape closes, focus moved to close button; row clicks backed by labelled buttons; `prefers-reduced-motion` respected; status pill `role=status`.
- Fixed kbd contrast. Lighthouse A11y 100 on dashboard, overlay (light), trades (dark).
