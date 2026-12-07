// Prop-challenge compliance engine: replays a challenge's closed trades in close order against its rules.
// Breaches are checked on the realized balance after each closed trade (no open-position swings: TradeGate
// records no ticks). Status is decided by the first event (breach or pass) and then frozen; metrics keep running.
import { DD_LABEL, tradingDay, type Challenge, type ChallengeRules } from '../shared/prop';
import type { Trade } from './trade';

export type Status = 'ACTIVE' | 'PASSED' | 'FAILED';
export interface DayPoint { day: string; open: number; close: number; low: number; floor: number; peak: number; breach: boolean }
export interface Evaluation {
  status: Status; reason: string | null; failedOn: string | null; passedOn: string | null;
  balance: number; netPnl: number; floor: number; buffer: number; bufferPct: number; peak: number; worstDD: number;
  tradingDays: number; targetPct: number | null; dailyWorstDip: number; dailyBreachDays: number; dailyLeftToday: number | null;
  consistency: { score: number | null; ok: boolean; needed: number } | null;
  rTotal: number; rAvg: number; trades: number; missingDollars: number; days: DayPoint[];
}

/** Dollar result: the typed P&L, else R × risk % × starting balance (null if neither is known). */
export function tradeDollars(t: Trade, startBalance: number): number | null {
  if (t.pnl != null) return t.pnl;
  if (t.result_r != null && t.risk_pct != null) return (t.result_r * t.risk_pct * startBalance) / 100;
  return null;
}

const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;
const closed = (t: Trade) => !t.deleted_at && t.closed_at != null && (t.state === 'CLOSED' || t.state === 'LOGGED');

/** Trades that count for a challenge: its own, closed, not deleted, closed on/after its start date. */
export const challengeTrades = (c: Challenge, trades: Trade[]) =>
  trades.filter((t) => t.account_id === c.id && closed(t) && tradingDay(t.closed_at!, c.rules.day_boundary) >= c.start_date);

function consistency(r: ChallengeRules, dayProfits: number[], total: number) {
  if (r.consistency_pct == null) return null;
  const best = Math.max(0, ...dayProfits);
  const score = total > 0 ? (best / total) * 100 : null;
  const needed = Math.max(0, best / (r.consistency_pct / 100) - total);
  return { score, ok: score != null && score <= r.consistency_pct, needed };
}

/** Core replay over already-filtered trades. `dollars` picks each trade's $ result. */
function replay(r: ChallengeRules, trades: Trade[], dollars: (t: Trade) => number | null, now = new Date()): Evaluation {
  const start = r.start_balance;
  const lock = r.lock_level ?? start;
  let bal = start, peak = start, floor = start - r.max_dd, worstDD = 0;
  let status: Status = 'ACTIVE', reason: string | null = null, failedOn: string | null = null, passedOn: string | null = null;
  let dailyWorstDip = 0, dailyBreachDays = 0, missing = 0, rTotal = 0;
  const days: DayPoint[] = [];
  const sorted = [...trades].sort((a, b) => a.closed_at!.localeCompare(b.closed_at!));
  const fail = (why: string, day: string) => { if (status === 'ACTIVE') { status = 'FAILED'; reason = why; failedOn = day; } };

  for (let i = 0; i < sorted.length;) {
    const day = tradingDay(sorted[i].closed_at!, r.day_boundary);
    const open = bal;
    let low = bal, breach = false;
    for (; i < sorted.length && tradingDay(sorted[i].closed_at!, r.day_boundary) === day; i++) {
      const t = sorted[i];
      const d = dollars(t);
      if (d == null) missing++;
      bal += d ?? 0;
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

    if (status === 'ACTIVE' && r.profit_target != null && bal - start >= r.profit_target && days.length >= r.min_days) {
      const c = consistency(r, days.map((x) => x.close - x.open), bal - start);
      if (!c || c.ok) { status = 'PASSED'; passedOn = day; }
    }
  }

  const today = tradingDay(now.toISOString(), r.day_boundary);
  const last = days.at(-1);
  return {
    status, reason, failedOn, passedOn, balance: bal, netPnl: bal - start, floor, peak, worstDD,
    buffer: bal - floor, bufferPct: Math.max(0, Math.min(100, ((bal - floor) / r.max_dd) * 100)),
    tradingDays: days.length, targetPct: r.profit_target ? ((bal - start) / r.profit_target) * 100 : null,
    dailyWorstDip, dailyBreachDays,
    dailyLeftToday: r.daily_loss == null ? null : r.daily_loss - (last?.day === today ? last.open - bal : 0),
    consistency: consistency(r, days.map((x) => x.close - x.open), bal - start),
    rTotal, rAvg: sorted.length ? rTotal / sorted.length : 0, trades: sorted.length, missingDollars: missing, days,
  };
}

export function evaluate(c: Challenge, trades: Trade[], now?: Date): Evaluation {
  return replay(c.rules, challengeTrades(c, trades), (t) => tradeDollars(t, c.rules.start_balance), now);
}

/**
 * Retroactive simulator: would these rules have passed on past LIVE trades? Dollars come from R × risk % ×
 * the simulated account size (personal P&L belongs to a different account size, so it is not used).
 */
export function simulate(r: ChallengeRules, trades: Trade[], windowDays: number) {
  const hist = trades.filter((t) => t.mode === 'LIVE' && closed(t));
  const byR = (t: Trade) => (t.result_r != null && t.risk_pct != null ? (t.result_r * t.risk_pct * r.start_balance) / 100 : null);
  const full = replay(r, hist, byR);
  const starts = [...new Set(hist.map((t) => tradingDay(t.closed_at!, r.day_boundary)))].sort();
  const plus = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const passed = starts.filter((s) => {
    const end = plus(s, windowDays);
    const inWin = hist.filter((t) => { const d = tradingDay(t.closed_at!, r.day_boundary); return d >= s && d < end; });
    return replay(r, inWin, byR).status === 'PASSED';
  }).length;
  return { full, windows: starts.length, passRate: starts.length ? (passed / starts.length) * 100 : 0 };
}
