// Prop-challenge compliance engine: replays a challenge's closed trades in close order against its rules.
// Breaches are checked on the realized balance after each closed trade (no open-position swings: TradeGate
// records no ticks). Status is decided by the first event (breach or pass) and then frozen; metrics keep running.
import { DD_LABEL, IDLE_LIMIT, tradingDay, type Challenge, type ChallengeRules } from '../shared/prop';
import { findMatch, type Mt5Doc } from '../shared/mt5';
import type { Trade } from './trade';

export type Status = 'ACTIVE' | 'PASSED' | 'FAILED';
export interface DayPoint { day: string; open: number; close: number; low: number; floor: number; peak: number; breach: boolean }
export interface Evaluation {
  status: Status; reason: string | null; failedOn: string | null; passedOn: string | null;
  balance: number; netPnl: number; floor: number; buffer: number; bufferPct: number; peak: number; worstDD: number;
  tradingDays: number; targetPct: number | null; dailyWorstDip: number; dailyBreachDays: number; dailyLeftToday: number | null;
  consistency: { score: number | null; ok: boolean; needed: number } | null;
  rTotal: number; rAvg: number; trades: number; missingDollars: number; days: DayPoint[];
  untrackedPnl: number; untrackedCount: number; // MT5 positions dismissed in the Inbox or whose trade you deleted (not journaled, still real P&L)
}

const METALS: Record<string, number> = { XAU: 100, XAG: 5_000, XPT: 50, XPD: 100 }; // units per standard lot
const CRYPTO = new Set(['BTC', 'ETH']);

/**
 * Exact $ result from price move × lots × contract size (before commission/swap), for USD-quoted pairs and USD-base FX.
 * null when lots or prices are missing or the pair has no USD leg (e.g. EURJPY) — the caller falls back to R × risk %.
 */
export function lotPnl(t: Pick<Trade, 'pair' | 'direction' | 'entry_price' | 'exit_price' | 'lots'>): number | null {
  if (t.lots == null || t.entry_price == null || t.exit_price == null || !/^[A-Z]{6}$/.test(t.pair)) return null;
  const [base, quote] = [t.pair.slice(0, 3), t.pair.slice(3)];
  const size = METALS[base] ?? (CRYPTO.has(base) ? 1 : 100_000);
  // e.g. gold long 1 lot, 2000 → 2010: 10 × 1 × 100 oz = $1,000. The result is in the quote currency.
  const move = (t.exit_price - t.entry_price) * (t.direction === 'long' ? 1 : -1) * t.lots * size;
  if (quote === 'USD') return move;
  // USDJPY etc.: the move is in yen, so divide by the exit rate to get dollars.
  if (base === 'USD') return move / t.exit_price;
  return null;
}

/** Dollar result: the typed P&L, else lots × price move, else R × risk % × starting balance (null if none is known). */
export function tradeDollars(t: Trade, startBalance: number): number | null {
  if (t.pnl != null) return t.pnl;
  const exact = lotPnl(t);
  if (exact != null) return exact;
  if (t.result_r != null && t.risk_pct != null) return (t.result_r * t.risk_pct * startBalance) / 100;
  return null;
}

/** P&L filled in automatically when a challenge trade closes: lots if given, else R × risk % × the balance before the trade. */
export function autoPnl(t: Pick<Trade, 'pair' | 'direction' | 'entry_price' | 'exit_price' | 'lots' | 'result_r' | 'risk_pct'>, currentBalance: number): number | null {
  const exact = lotPnl(t);
  if (exact != null) return Math.round(exact * 100) / 100;
  if (t.result_r == null || t.risk_pct == null) return null;
  return Math.round(t.result_r * t.risk_pct * currentBalance) / 100;
}

/** Dollars lost if the trade stops out at its stop (null while lots / risk % are missing). */
export function riskDollars(t: Parameters<typeof autoPnl>[0] & Pick<Trade, 'sl'>, balance: number): number | null {
  const v = autoPnl({ ...t, exit_price: t.sl, result_r: -1 }, balance);
  return v == null ? null : Math.max(0, -v);
}

/**
 * What this account loses if everything open now stops out: its open trades at MT5's current (trailed) stop, plus positions
 * open in MT5 without a checklist. `noStop` = open MT5 positions without any stop. `except` = the trade being prepared.
 */
export function openRisk(c: Challenge, trades: Trade[], docs: Mt5Doc[], balance: number, except: string): { risk: number; noStop: number } {
  const mine = trades.filter((t) => t.state === 'OPEN' && !t.deleted_at && t.account_id === c.id && t.id !== except);
  const live = docs.filter((d) => c.mt5_login && d.login === c.mt5_login && !d.closed_at && d.trade_id !== except);
  let risk = 0, noStop = 0;
  for (const t of mine) risk += riskDollars({ ...t, sl: live.find((d) => d.trade_id === t.id)?.sl_now ?? t.sl }, balance) ?? 0;
  for (const d of live) {
    if (mine.some((t) => t.id === d.trade_id)) continue;
    const sl = d.sl_now ?? d.sl;
    if (sl == null) noStop++;
    else risk += riskDollars({ pair: d.pair, direction: d.direction, entry_price: d.open_price, exit_price: null, sl, lots: d.lots, result_r: null, risk_pct: null }, balance) ?? 0;
  }
  return { risk, noStop };
}

const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;
const closed = (t: Trade) => !t.deleted_at && t.closed_at != null && (t.state === 'CLOSED' || t.state === 'LOGGED');

/** Trades that count for a challenge: its own, closed, not deleted, closed on/after its start date. */
export const challengeTrades = (c: Challenge, trades: Trade[]) =>
  trades.filter((t) => t.account_id === c.id && closed(t) && tradingDay(t.closed_at!, c.rules.day_boundary) >= c.start_date);

// Consistency rule: best day's profit ÷ total profit must stay at or under consistency_pct.
// `needed` = how much more total profit would bring the best day under the limit.
function consistency(r: ChallengeRules, dayProfits: number[], total: number) {
  if (r.consistency_pct == null) return null;
  const best = Math.max(0, ...dayProfits);
  const score = total > 0 ? (best / total) * 100 : null;
  const needed = Math.max(0, best / (r.consistency_pct / 100) - total);
  return { score, ok: score != null && score <= r.consistency_pct, needed };
}

const UNTRACKED = 'mt5:';
/**
 * MT5 positions of this challenge's account that you dismissed in the Inbox, or whose TradeGate trade you deleted (closed on/after the start): not in your journal,
 * but they moved the real balance, so the rules count them (user choice). Pending ones are left to the mismatch warning.
 * A position you also logged by hand (same pair, direction and times) counts once: through your trade.
 */
export function untrackedFor(c: Challenge, docs: Mt5Doc[], trades: Trade[]): Trade[] {
  if (!c.mt5_login) return [];
  const kept = new Set(trades.filter((t) => !t.deleted_at).map((t) => t.id));
  const outside = (d: Mt5Doc) => d.inbox === 'dismissed' || (d.trade_id != null && !kept.has(d.trade_id));
  const mine = challengeTrades(c, trades);
  const taken = new Set(docs.flatMap((d) => (d.trade_id ? [d.trade_id] : [])));
  const byHand = (d: Mt5Doc) => { const t = findMatch(d, mine, c.id, taken); if (t) taken.add(t.id); return !!t; };
  return docs.filter((d) => d.login === c.mt5_login && outside(d) && d.closed_at && d.profit != null && tradingDay(d.closed_at, c.rules.day_boundary) >= c.start_date && !byHand(d))
    .map((d) => ({
      id: `${UNTRACKED}${d.id}`, mode: 'LIVE', pair: d.pair, direction: d.direction, state: 'LOGGED', rules_version: 0, entry_ticked: [], override: false, broken_rules: [],
      entry_price: d.open_price, sl: d.sl, tp: d.tp, risk_pct: null, opened_at: d.opened_at, exit_price: d.close_price, closed_at: d.closed_at, exit_reason: null, exit_ticked: [],
      result_r: null, pnl: d.profit, notes: null, screenshot_url: null, created_at: d.created_at, updated_at: d.updated_at, logged_at: d.closed_at, deleted_at: null,
      account_id: c.id, lots: d.lots,
    }));
}

/** Core replay over already-filtered trades. `dollars` picks each trade's $ result. */
function replay(r: ChallengeRules, trades: Trade[], dollars: (t: Trade) => number | null, now = new Date()): Evaluation {
  // floor = the balance you must stay above (start − max DD). How it moves depends on dd_type:
  //   static: never moves.  trailing_intraday: follows the highest balance after every trade.
  //   trailing_eod: follows the end-of-day balance.  trailing_lock: like eod, but stops rising at the lock level.
  // Daily loss is measured from the day's opening balance (`open`), on closed trades only.
  const start = r.start_balance;
  const lock = r.lock_level ?? start;
  let bal = start, peak = start, floor = start - r.max_dd, worstDD = 0;
  let status: Status = 'ACTIVE', reason: string | null = null, failedOn: string | null = null, passedOn: string | null = null;
  let dailyWorstDip = 0, dailyBreachDays = 0, missing = 0, rTotal = 0, untrackedPnl = 0, untrackedCount = 0;
  const days: DayPoint[] = [];
  const sorted = [...trades].sort((a, b) => a.closed_at!.localeCompare(b.closed_at!));
  const fail = (why: string, day: string) => { if (status === 'ACTIVE') { status = 'FAILED'; reason = why; failedOn = day; } };

  // Outer loop = one trading day; the inner loop eats every trade closed that day.
  for (let i = 0; i < sorted.length;) {
    const day = tradingDay(sorted[i].closed_at!, r.day_boundary);
    const open = bal;
    let low = bal, breach = false;
    for (; i < sorted.length && tradingDay(sorted[i].closed_at!, r.day_boundary) === day; i++) {
      const t = sorted[i];
      const d = dollars(t);
      if (d == null) missing++;
      bal += d ?? 0;
      if (t.id.startsWith(UNTRACKED)) { untrackedPnl += d ?? 0; untrackedCount++; }
      rTotal += t.result_r ?? 0;
      low = Math.min(low, bal);
      peak = Math.max(peak, bal);
      if (r.dd_type === 'trailing_intraday') floor = Math.max(floor, peak - r.max_dd);
      worstDD = Math.max(worstDD, peak - bal);
      if (r.daily_loss != null && open - bal >= r.daily_loss) {
        if (!breach) dailyBreachDays++;
        breach = true;
        fail(`Daily loss limit breached (${usd(r.daily_loss)})`, day);
      }
      if (bal <= floor) fail(`Max drawdown breached (${usd(r.max_dd)} ${DD_LABEL[r.dd_type].toLowerCase()})`, day);
    }
    dailyWorstDip = Math.max(dailyWorstDip, open - low);
    if (r.dd_type === 'trailing_eod') floor = Math.max(floor, bal - r.max_dd);
    if (r.dd_type === 'trailing_lock') floor = Math.max(floor, Math.min(lock, bal - r.max_dd));
    days.push({ day, open, close: bal, low, floor, peak, breach });

    // Pass = target reached, enough trading days, and the consistency rule (if any) holds. Checked at day end.
    if (status === 'ACTIVE' && r.profit_target != null && bal - start >= r.profit_target && days.length >= r.min_days) {
      const c = consistency(r, days.map((x) => x.close - x.open), bal - start);
      if (!c || c.ok) { status = 'PASSED'; passedOn = day; }
    }
  }

  const today = tradingDay(now.toISOString(), r.day_boundary);
  const last = days.at(-1);
  const journaled = sorted.length - untrackedCount; // R figures and the trade count are your journal's only
  return {
    status, reason, failedOn, passedOn, balance: bal, netPnl: bal - start, floor, peak, worstDD,
    buffer: bal - floor, bufferPct: Math.max(0, Math.min(100, ((bal - floor) / r.max_dd) * 100)),
    tradingDays: days.length, targetPct: r.profit_target ? ((bal - start) / r.profit_target) * 100 : null,
    dailyWorstDip, dailyBreachDays,
    dailyLeftToday: r.daily_loss == null ? null : r.daily_loss - (last?.day === today ? last.open - bal : 0),
    consistency: consistency(r, days.map((x) => x.close - x.open), bal - start),
    rTotal, rAvg: journaled ? rTotal / journaled : 0, trades: journaled, missingDollars: missing, days, untrackedPnl, untrackedCount,
  };
}

export function evaluate(c: Challenge, trades: Trade[], now?: Date, mt5: Mt5Doc[] = []): Evaluation {
  return replay(c.rules, [...challengeTrades(c, trades), ...untrackedFor(c, mt5, trades)], (t) => tradeDollars(t, c.rules.start_balance), now);
}

/**
 * Retroactive simulator: would these rules have passed on past LIVE trades? Dollars come from R × risk % ×
 * the simulated account size (personal P&L belongs to a different account size, so it is not used).
 */
export function simulate(r: ChallengeRules, trades: Trade[], windowDays: number) {
  const hist = trades.filter((t) => t.mode === 'LIVE' && closed(t));
  const byR = (t: Trade) => (t.result_r != null && t.risk_pct != null ? (t.result_r * t.risk_pct * r.start_balance) / 100 : null);
  const full = replay(r, hist, byR);
  const days = hist.map((t) => tradingDay(t.closed_at!, r.day_boundary)); // worked out once: slow per trade, and every start below needs them all
  const starts = [...new Set(days)].sort();
  const plus = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  // Rolling test: start a fresh challenge on each trading day in history and see if it passes within windowDays.
  const passed = starts.filter((s) => {
    const end = plus(s, windowDays);
    const inWin = hist.filter((_, i) => days[i] >= s && days[i] < end);
    return replay(r, inWin, byR).status === 'PASSED';
  }).length;
  return { full, windows: starts.length, passRate: starts.length ? (passed / starts.length) * 100 : 0 };
}

/** Account value over time from realized P&L plus (optionally) deposits and minus withdrawals, by date. */
export function equityCurve(c: Challenge, e: Evaluation, include: { deposits: boolean; withdrawals: boolean }) {
  const flows = new Map<string, number>();
  const add = (d: string, v: number) => flows.set(d, (flows.get(d) ?? 0) + v);
  for (const d of e.days) add(d.day, d.close - d.open);
  for (const t of c.txns) {
    if (t.kind === 'deposit' && include.deposits) add(t.date, t.amount);
    if (t.kind === 'withdrawal' && include.withdrawals) add(t.date, -t.amount);
  }
  // Running total of daily P&L and cash flows; the curve starts at the first day's change, not at the account size.
  let v = 0;
  const points = [...flows].sort(([a], [b]) => a.localeCompare(b)).map(([date, delta]) => ({ date, value: (v += delta) }));
  const start = points[0]?.value ?? 0;
  const end = points.at(-1)?.value ?? 0;
  let peak = -Infinity, maxDDPct: number | null = null;
  for (const p of points) {
    peak = Math.max(peak, p.value);
    if (peak > 0) maxDDPct = Math.max(maxDDPct ?? 0, ((peak - p.value) / peak) * 100);
  }
  return { points, start, end, changePct: start > 0 ? ((end - start) / start) * 100 : null, maxDDPct };
}

const DAY = 86_400_000;
/** TradeGate warns when this many days are left before the account's inactivity limit. */
export const IDLE_WARN = 7;
/** `since` = the last trade's entry, or the challenge's start when it has none (`traded` false). `left` stops at 0. */
export interface IdleClock { challenge: Challenge | null; since: string; traded: boolean; limit: number; days: number; left: number; deadline: string; state: 'ok' | 'warn' | 'over' }

/**
 * Inactivity clock per ACTIVE challenge: a trade on another account doesn't keep this one alive. With no active
 * challenge, one clock over all LIVE trades. MT5 positions count whatever their Inbox state: the firm saw them.
 */
export function idleClocks(challenges: Challenge[], trades: Trade[], docs: Mt5Doc[], now = new Date()): IdleClock[] {
  const at = now.toISOString();
  const clock = (challenge: Challenge | null, entries: (string | null)[]): IdleClock | null => {
    const last = entries.filter((x): x is string => x != null && x <= at).sort().at(-1); // a mistyped future date must not silence the warning
    const start = challenge && `${challenge.start_date}T00:00:00.000Z`;
    const traded = last != null && (!start || last >= start);
    const since = traded ? last : start;
    if (!since) return null;
    const days = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / DAY));
    const limit = challenge?.rules.inactivity_days ?? IDLE_LIMIT;
    const left = Math.max(0, limit - days);
    return { challenge, since, traded, limit, days, left, deadline: new Date(Date.parse(since) + limit * DAY).toISOString(), state: left === 0 ? 'over' : left <= IDLE_WARN ? 'warn' : 'ok' };
  };
  const live = trades.filter((t) => t.mode === 'LIVE' && !t.deleted_at);
  const active = challenges.filter((c) => !c.deleted_at && evaluate(c, live, now, docs).status === 'ACTIVE');
  const clocks = active.length
    ? active.map((c) => clock(c, [...live.filter((t) => t.account_id === c.id).map((t) => t.opened_at), ...docs.filter((d) => c.mt5_login && d.login === c.mt5_login).map((d) => d.opened_at)]))
    : [clock(null, [...live, ...docs].map((x) => x.opened_at))];
  return clocks.filter((c) => c != null).sort((a, b) => a.left - b.left);
}
