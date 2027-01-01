# Full audit: TradeGate (2027-01-01)

Scope: web app, server functions, Windows shell, Android app. Five groups, as the owner decided, plus a code review of the rules v4 change.
Method: reading the code; 501 unit tests and 32 browser suites on throwaway databases; a scan of 6 pages in light/dark on phone and computer size;
the checklist tapped on the owner's Tecno KL4. Not covered: the MT5 EA's source, screen-reader testing by ear, a test on a real iPhone.

**Verdict: up to standard.** Three serious faults (two that lost ticks, one that could fill in another trade's prices) were found and fixed. Nothing serious is open.

## Found and fixed
| # | Problem | Group | Severity | Update |
|---|---|---|---|---|
| 1 | A tab frozen by the phone kept its database lock: in every other TradeGate tab nothing loaded or saved | Correctness | Serious | 1 |
| 2 | Two quick taps: the second overwrote the first tick | Correctness | Serious | 1 |
| 3 | A checklist that only lacked a removed rule counted as unfinished for MT5 matching | Correctness | Medium | 1 |
| 4 | After a renumbering, old and new Notion rows used one number for different rules | Backend | Medium | 1 |
| 5 | Trade and backtest panels let the Tab key leave; the backtest panel did not take focus | Accessibility | Medium | 2 |
| 6 | Faint text in the backup reminder (contrast 3.4, needs 4.5) | Accessibility | Low | 2 |
| 7 | Heading levels skipped on Prop; no main heading on the checklist | Accessibility | Low | 2 |
| 8 | Prop simulator worked out every trade's date again for every start day (2,500 trades: 5.5 s, now about 1 s) | Speed | Low | 2 |
| 9 | Switching from an MT5-linked trade to another checklist filled the new form with the previous trade's prices | Correctness | Serious | 3 |
| 10 | A trade opened by hand with a mistyped price (over about $0.70 off) kept it instead of MT5's fill | Correctness | Medium | 3 |

## Checked, no problem found
- Security: every API call re-checks the sign-in; cross-site writes refused; all input validated; uploads identified by content; strict content policy;
  no secrets in the files of the public repo; 0 known problems in packages.
- Data: conflicts decided inside the database write; edits from two devices merged field by field; restores only take newer copies.
- Statistics: formulas read against their definitions. Both logged live trades recalculated: R uses the first stop, not the trailed one.
- Windows and Android apps: thin shells, no access for web pages to the PC, one permission (notifications).

## Open (nothing urgent)
| Item | Note |
|---|---|
| Tapping an alert can replace an open checklist window | Typing is saved online and comes back; offline the last words could be lost |
| A trade without a stop counts as 0R | Owner: every trade has a stop, so left as it is |
| Newer font packages (major version 6) | No security reason; do it with the yearly upkeep |
| Deleted/edited trades: a logged entry price can't be corrected in the app | Owner decision still open since December |
