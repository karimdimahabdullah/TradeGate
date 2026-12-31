# Promise badge: design

Date: 2026-12-31. Status: approved by the user 2026-12-31 with two changes (pairs promise live only; seal icon in the overlay).

## Intent

The user sets a promise about how they trade ("trade only gold for 6 months"). A glassy card at the top of TradeGate
keeps it in view and glows. Once set, it is locked until its end date, and the app blocks the action that would break it.

- **Goals:** a constant, attractive reminder; a lock that holds on every device; no surprise about what gets blocked.
- **Non-goals:** money or result targets; stopping orders placed in MT5; AI reading of free text.
- **Failure would be:** a promise set by mistake for months; a real trade that cannot be recorded; a badge in the way.

## Approaches

| | Trade-off |
|---|---|
| **A. Pick a type, fill it in (chosen by the user)** | Blocks only listed types, but shows exactly what is blocked before locking |
| B. Free text turned into a rule by AI | A misreading would be locked in for months |
| C. Free text plus a pair lock | Smallest, but only pairs are ever blocked |

## Decided by the user

- Block only the offending action; the badge flashes to show why. Running trades stay manageable.
- Approach A. No editing or undo once locked. A warning and a careful check come first.
- No monetary targets and no expected trade results.
- The badge stays open for a good while when the app opens, then folds. More promises can be added from it.
- Standing rules: never block logging; no trade may be lost; running cost $0.

## Promise types

| Type | Blocked | Applies to |
|---|---|---|
| Only these pairs | Starting a live checklist on another pair, switching a live checklist to one, switching a backtest on one to live, adding one in Settings | Live |
| Only these days and hours (UTC) | Entering a trade outside them | Live |
| At most N trades a day (UTC day, by entry time) | Entering trade N+1 | Live |
| No entry with a required rule unticked | The override at Enter | Live |
| My own words (up to 120 characters) | Nothing: labelled "Reminder only" | - |

- Days, hours, daily count and rules are checked at **Enter**, not at Start: the user starts checklists a day ahead.
- One active promise per blocking type, so two promises can never contradict each other. At most 10 active in total.
- Checklists started before a promise was set are not affected, except that they cannot be switched to a blocked pair.
- Backtests are never blocked, on any pair already in Settings. Adding a new pair stays refused (user: "EURUSD can't be added").
- Pairs already in Settings stay listed; blocked ones show a lock in the overlay in LIVE mode. Removing pairs still works.
- Own words that ask for money or results ("make $500", "win 60%") are refused, on the device and on the server.
  Risk wording such as "risk at most 1%" is allowed. This is a word check, so clever wording can pass.

## What is never blocked

- Closing, logging, editing notes, deleting and restoring trades.
- MT5 imports and the MT5 Inbox. A checklist linked to an MT5 position can always be entered, because that trade is real.
- CSV / Excel backtest imports and backup restores of trades.
- The server never refuses a trade because of a promise. Refusing would strand it in the sync queue.

A recorded trade that goes against a promise counts as a break. Breaks are calculated from the trades and MT5
positions, not stored, and one position with its linked trade counts once. The badge shows "Kept so far" or "Broken 1 time".

**Known limit:** a trade taken outside the promise at a broker without MT5 sync cannot be entered by hand.

## Setting a promise

1. **Fill in:** type, details, and length (1 week, 1, 3, 6 or 12 months, or an end date up to 12 months away).
2. **Check:** the promise in plain words, what will be blocked, what will not, and the exact end date and time.
   A warning says it cannot be changed or removed before then. "Go back" is the main way out.
3. **Lock:** the button works only after a tick on "I have checked this" and a 10-second wait.

Needs a connection. The server sets the start and end from its own clock.

## The badge

    Open (top of every page)
    ╭────────────────────────────────────────────────╮
    │ ✪  Trade only XAUUSD                          │
    │     181 days left · until 30 Jun 2027          │
    │     ▓▓▓░░░░░░░░░░░░░   Kept so far             │
    │     ● ○                      + Add a promise   │
    ╰────────────────────────────────────────────────╯

    Folded
    ( ✪ XAUUSD only · 181 days  +1 )

- Opens once per visit and stays 20 seconds; it does not fold while pointed at, focused or touched. Then it folds to a
  small pill. A click opens it again. With no promise, the pill reads "Set a promise".
- In the overlay there is no pill: a round icon button in the header, a wax seal with a tick (lucide `BadgeCheck`) with a
  soft still glow, sized like the other header buttons. A click shows the promises; a block opens the card for 6 seconds.
  With no promise the seal is not shown there. The card and the pill on the main pages use the same seal.
- **Motion:** a soft glow breathes around the card and a band of light sweeps the glass while it is open. Folded, it is
  still. A block gives two glow pulses and one line saying which promise stopped it.
- Reduced-motion setting: no movement, a steady glow. The block message is also announced to screen readers.
- Existing finish: glass and accent colours already in the app, Funnel font, lucide seal icon, light and dark,
  280 px phones upward. No amber tint inside dark glass. CSS only, no new library.
- A finished promise shows "Completed" with its break count for 7 days, then leaves the badge. Its record stays.

## How it is built

- **Database:** migration `0010` adds `promises` (id, type, details, start, end). Server routes: list and add. There is no
  route to edit or delete. The one-per-type limit is enforced inside the insert, so two devices cannot race past it.
- **Shared logic** in one tested module used by app and server: validation, end date, "is this blocked?", break count.
- **Pairs setting:** the server refuses a newly added pair outside an active pairs promise.
- **Offline:** promises are cached on the device and still block. Expiry then follows the device clock. A device that has
  not yet downloaded a promise cannot enforce it; the trade counts as a break after sync.
- The lock holds against everything in the app. The owner of the Cloudflare account could still edit the database by hand.

## Checks before it goes live

- Unit tests: each type's block, limits, end dates (including month ends), money wording, break count without doubles.
- Server tests: no edit or delete, one per type, pair list refusal.
- Browser suite: set, check, lock, block in overlay and Settings, MT5-linked entry allowed, fold and reopen, offline.
- All existing suites. Light, dark and phone screenshots, plus the glow on the user's phone.
- Local sample data only. No test promise is ever set on the live site, because it could not be removed there.
- The user sees the badge in a local preview before it is deployed.

## Left to the builder

File names, exact glow timing and spacing, and wording of small labels.

## Changed with the user while building (2026-12-31)

- **Own words become rules:** the free AI fills in the matching promise and says what it can't cover; the user checks and edits it. Own words: up to 200 characters.
- **Contradictions:** hours when the market is always closed and repeated reminders are refused; the check screen warns about pending orders and lists running promises.
- **Several promises:** the badge moves to the next every 5 seconds with the dots; a clicked dot slides to its promise and stays. The marker pops on arrival.
- **Progress bar:** flows from the start to today, then stars and sparks pop there (not for a broken promise).
- **Position:** under the page title and subtitle, level with the controls on the right.
- **Name on screen:** "target" or "probabilistic target", never "promise" (code keeps its names).
- **Backtests are fully free:** pairs can be added in Settings at any time; a pairs target only blocks live checklists.
- **Glow:** the badge glows strongly; prop, account, journal and dashboard cards have a light, still glow in their own colour. The badge keeps moving under the mouse.
