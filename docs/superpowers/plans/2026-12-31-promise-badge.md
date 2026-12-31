# Promise badge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A glowing glass badge for promises that lock until their end date and block the live action that would break them.

**Architecture:** One shared module holds validation, blocking and break counting. D1 stores promises behind a list + add API (no edit, no delete). The browser caches them in Dexie `meta`, so blocking also works offline.

**Tech Stack:** React 19, Dexie, Cloudflare Pages Functions + D1, vitest, puppeteer. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-31-promise-badge-design.md`

## Global Constraints

- Blocking types apply to LIVE only. Backtests, closing, logging, deleting, MT5 imports and the MT5 Inbox are never blocked.
- The trades API is not changed: the server never refuses a trade because of a promise.
- One active promise per blocking type, 10 active in total, at most 12 months. Own words: 120 characters.
- Badge open 20 s once per visit; overlay flash 6 s; lock wait 10 s; "Completed" shown 7 days. All times UTC.
- CSS only, existing tokens, `prefers-reduced-motion` respected, fits 280 px. Icon: lucide `BadgeCheck`.
- In code the type is `Pledge` (`Promise` is taken by JavaScript). On screen the word is always "promise".
- Never create a promise on the live site while testing.

## Review Focus

1. The answer to "Lock" is lost on a bad network and the user presses again: one promise, not two (Task 2).
2. The device clock is wrong: the end date locked must be the one shown on the check screen (Task 2).
3. Six months from 31 August: ends 28 February, never 3 March (Task 1).
4. A promise ends while the overlay stays open: blocking stops without a reload (Task 3).
5. Long own words on a 280 px phone: they wrap, with no sideways scroll (Task 4).

---

### Task 1: Shared promise logic

**Files:** Create `web/src/shared/pledge.ts`; test `web/src/shared/pledge.test.ts`

**Interfaces, produces:**

```ts
type PledgeDoc = { kind: 'pairs'; pairs: string[] } | { kind: 'hours'; days: number[]; from: string; to: string }
  | { kind: 'daily'; max: number } | { kind: 'rules' } | { kind: 'own'; text: string };   // days: 0 = Sunday
interface Pledge { id: string; doc: PledgeDoc; starts_at: string; ends_at: string }
type Length = '1w' | '1m' | '3m' | '6m' | '12m' | string;                                 // string = YYYY-MM-DD
parsePledgeDoc(input: unknown): PledgeDoc            // throws a readable Error
endFor(startIso: string, length: Length): string     // throws if past, today or over 12 months
isActive(p: Pledge, now: string): boolean            // starts_at <= now < ends_at
title(d: PledgeDoc): string                          // "Trade only XAUUSD"
shortTitle(d: PledgeDoc): string                     // "XAUUSD only"
blocksText(d: PledgeDoc): string                     // what is refused, for the check screen
blockedPair(ps: Pledge[], pair: string, mode: Mode, now: string): Pledge | null
blockedEntry(ps: Pledge[], t: Trade, ctx: { missing: string[]; linked: boolean; trades: Trade[]; mt5: Mt5Doc[] }, now: string): Pledge | null
breaks(p: Pledge, trades: Trade[], mt5: Mt5Doc[]): number
```

- [ ] **Step 1: Write failing tests**
  - `parsePledgeDoc`: pairs upper-cased through `parsePairs`; `daily.max` whole number 1-20; hours need 1-7 days and `from < to`
    (`to` includes its minute, so 00:00-23:59 is all day); own text trimmed, 1-120 characters.
  - Refused own words: `make $500`, `win 60%`, `earn 1000 a month`, `reach 10R`, `profit every week`.
    Allowed: `risk at most 1%`, `read my journal every Sunday`, `wait for the 4H close`.
  - `endFor('2026-08-31T10:00:00.000Z', '6m') === '2027-02-28T10:00:00.000Z'`;
    `endFor('2026-12-31T10:00:00.000Z', '2027-01-15') === '2027-01-15T23:59:59.999Z'`; today and 13 months away throw.
  - `blockedPair`: EURUSD LIVE blocked, EURUSD BACKTEST and XAUUSD LIVE not, nothing blocked at `ends_at`.
  - `blockedEntry`: null when `linked`, when BACKTEST, and when the checklist was created before `starts_at`; blocks outside
    hours, on entry N+1 of the UTC day, and with `missing` not empty under a rules promise.
  - `breaks`: a trade and its linked MT5 position count once; an unlinked or dismissed position counts; deleted trades
    do not; entries outside the promise's time do not; the daily type counts only entries above N.
- [ ] **Step 2:** `npx vitest run src/shared/pledge.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3:** Implement. Entries = LIVE undeleted trades with `opened_at` in range and `created_at >= starts_at`, plus
  positions in range whose `trade_id` matches no trade on the device. Rule breaks use `override`.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 2: Database and API

**Files:** Create `web/migrations/0010_promises.sql`, `web/functions/api/promises.ts`, `web/e2e/promise-e2e.mjs`;
modify `web/functions/api/settings/[key].ts` (PUT), `web/e2e/run.ps1` (suite list)

**Interfaces:** consumes `parsePledgeDoc`, `endFor`, `blockedPair`. Produces `GET /api/promises` → `{ promises: Pledge[] }` and
`POST /api/promises` `{ id, doc, length, expect }` → `{ promise: Pledge }`; 400 `{ error }` when invalid, 409 `{ error }` when a limit is hit.

- [ ] **Step 1: Write the API half of `promise-e2e.mjs`:** a valid POST is listed by GET; the same POST again returns the same
  promise and the list still has one; a second pairs promise → 409; an 11th active one → 409; `expect` an hour off → 400
  mentioning the clock; PUT and DELETE change nothing in the list; PUT pairs `[XAUUSD, EURUSD]` → 400 naming the promise.
- [ ] **Step 2:** `npx vite build; & .\e2e\run.ps1 -Suites promise-e2e`. Expected: FAIL.
- [ ] **Step 3: Migration:** table `promises(id TEXT PRIMARY KEY, kind TEXT NOT NULL, doc TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL)`.
- [ ] **Step 4: API:** `id` is a UUID made by the browser; an existing id returns its stored row. Start = server time, end =
  `endFor`. Refuse when `expect` (the end shown to the user) differs by more than 5 minutes. Both limits sit in the
  `WHERE` of one `INSERT … SELECT`; 0 changed rows → 409.
- [ ] **Step 5: Pairs guard:** in the settings PUT, refuse pairs that are not in the stored list and that `blockedPair` blocks.
- [ ] **Step 6:** Same command. Expected: PASS. Commit.

### Task 3: Blocking in the app

**Files:** Create `web/src/lib/pledges.ts`; modify `web/src/overlay/Overlay.tsx` (`start`, `patchSetup`, `doOpen`, pair and mode
choices), `web/src/app/pages.tsx` (`add`), `web/src/app/controls.tsx` (`Seg`: optional `locked?: (o: T) => boolean`)

**Interfaces, produces:** `usePledges(): Pledge[]`; `addPledge(doc, length, expect, id): Promise<Pledge>`;
`readPledges(): Promise<Pledge[]>`; `flashPledge(p: Pledge)`; `pledgeFlash` (store for `useSyncExternalStore`, same shape as `undoStore`).

- [ ] **Step 1: Extend `promise-e2e.mjs`** with a gold promise and EURUSD already in Settings: starting it LIVE makes no trade
  and shows the promise's title; BACKTEST starts; switching that backtest to LIVE is refused; switching a gold checklist
  to EURUSD is refused; Settings refuses GBPUSD; offline after one load still blocks; with the cached `ends_at` moved to
  the past while the overlay is open, EURUSD starts. With a rules promise "Take anyway" is not offered, and an
  MT5-linked checklist still opens.
- [ ] **Step 2:** Run the suite. Expected: the new checks FAIL.
- [ ] **Step 3:** Implement. Cache under Dexie `meta` key `promises`; pull on load, on return to view and every 5 minutes. Every
  check calls `readPledges()` with the current time, then `flashPledge` and an error line on a block.
- [ ] **Step 4:** Run `promise-e2e,pairs-e2e,acct-e2e,p10-e2e,pip-e2e`. Expected: all pass. Commit.

### Task 4: Badge, dialog and seal

**Files:** Create `web/src/app/promise/PromiseBadge.tsx`, `PromiseDialog.tsx`, `promise.css`; modify `web/src/app/Shell.tsx` (above
`page-h`), `web/src/overlay/Overlay.tsx` (header seal)

**Interfaces:** consumes Task 3. Produces `<PromiseBadge />`, `<PromiseSeal />` (overlay) and `<PromiseDialog onClose />`.

- [ ] **Step 1: Extend `promise-e2e.mjs`:** "Set a promise" opens the dialog; the check screen shows the exact end date and what is
  blocked; Lock stays disabled without the tick and before 10 s; after locking, the card shows the title; it folds
  after 20 s but not while focused; a second page in the same visit starts folded; a click reopens it; two promises
  can both be reached; the overlay has a seal, no pill, and a block opens the card for 6 s; 120 characters at 280 px give
  no sideways scroll; reduced motion runs no animation; a promise that ended yesterday reads "Completed".
- [ ] **Step 2:** Run the suite. Expected: the new checks FAIL.
- [ ] **Step 3:** Implement. Native `<dialog>` with `showModal`, `useBackCloses` for the phone Back button, one UUID per dialog.
  Date and time fields are plain inputs (Picker.tsx takes over). Glow and light band are pseudo-elements animating only
  `opacity` and `transform`. The block message has `role="alert"`.
- [ ] **Step 4:** Run `promise-e2e,ui-e2e,phone-e2e,sizes-e2e,pip-e2e`. Expected: all pass. Commit.

### Task 5: Preview, full check, release

**Files:** Modify `README.md` (what a promise blocks, that it cannot be undone, the MT5 limit)

- [ ] **Step 1:** `npm test; npm run build; & .\e2e\run.ps1`. Expected: all unit tests and all 28 suites pass.
- [ ] **Step 2:** Screenshots at 1280, 390 and 280 px, light and dark, open, folded and flashing. Fix what looks wrong.
- [ ] **Step 3:** Local preview with sample data for the user, on their PC and on their phone through `adb reverse`.
- [ ] **Step 4: Wait for the user to say they like the badge.** Then `npm run db:migrate:remote`, `npm run deploy`, push.
- [ ] **Step 5:** On the live site, only confirm that `GET /api/promises` answers with an empty list and the badge says "Set a promise".
