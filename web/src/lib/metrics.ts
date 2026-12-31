import { rMultiple, type Direction, type Mode, type Trade } from './trade';

// The single home for every performance formula (spec rule 7). Pure functions, tested against
// hand-calculated fixtures in metrics.test.ts. The dashboard, sample blocks and CSV export all read from here.
// Most figures are in R (result ÷ initial risk), so trades of different sizes compare fairly.

export type Outcome = 'win' | 'loss' | 'be';

/** The fields metrics need; a full Trade satisfies this. */
export interface MetricTrade {
  id: string;
  state: string;
  result_r: number | null;
  broken_rules: string[];
  logged_at: string | null;
  deleted_at: string | null;
}

const BE_BAND = 0.1; // approved: breakeven = |R| < 0.1

export const outcome = (r: number): Outcome => (Math.abs(r) < BE_BAND ? 'be' : r > 0 ? 'win' : 'loss');

export interface Summary {
  n: number;
  wins: number;
  losses: number;
  be: number;
  followed: number; // trades with no broken rule
  winRate: number | null; // wins / n
  netR: number;
  expectancy: number | null; // mean R per trade
  adherence: number | null; // followed / n
}

export function summarize(trades: MetricTrade[]): Summary {
  const rs = trades.map((t) => t.result_r ?? 0);
  const count = (o: Outcome) => rs.filter((r) => outcome(r) === o).length;
  const n = trades.length;
  const netR = rs.reduce((a, b) => a + b, 0);
  const followed = trades.filter((t) => t.broken_rules.length === 0).length;
  return {
    n, wins: count('win'), losses: count('loss'), be: count('be'), followed,
    winRate: n ? count('win') / n : null,
    netR,
    expectancy: n ? netR / n : null,
    adherence: n ? followed / n : null,
  };
}

/** Logged, non-deleted trades in logging order. */
export const loggedInOrder = <T extends MetricTrade>(trades: T[]): T[] =>
  trades.filter((t) => t.state === 'LOGGED' && !t.deleted_at && t.logged_at)
    .sort((a, b) => a.logged_at!.localeCompare(b.logged_at!));

export interface Block<T extends MetricTrade> { number: number; trades: T[]; stats: Summary }

/** Mark Douglas 20-trade samples. Derived (not stored) so deletes re-flow the grid. Pass one mode at a time. */
export function blocks<T extends MetricTrade>(trades: T[], size = 20): Block<T>[] {
  const list = loggedInOrder(trades);
  const out: Block<T>[] = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    out.push({ number: out.length + 1, trades: chunk, stats: summarize(chunk) });
  }
  return out;
}

// Dashboard metrics. All take trades already in logging order (use loggedInOrder / applyFilters first).

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const R = (t: Trade) => t.result_r ?? 0;

/**
 * Two-sided 95% Student-t critical values; df > 120 → normal 1.96.
 * Used for the expectancy confidence range: with few trades the range is wide, so a small sample can't look certain.
 */
const T95: Record<number, number> = {
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
  11: 2.201, 12: 2.179, 13: 2.16, 14: 2.145, 15: 2.131, 16: 2.12, 17: 2.11, 18: 2.101, 19: 2.093, 20: 2.086,
  21: 2.08, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.06, 26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
};
function t95(df: number): number {
  if (T95[df]) return T95[df];
  return df <= 40 ? 2.021 : df <= 60 ? 2.0 : df <= 120 ? 1.98 : 1.96; // conservative step (uses the smaller df's value)
}

export interface Evaluation {
  n: number;
  winRate: number | null; lossRate: number | null; beRate: number | null; winRateExBE: number | null;
  avgWin: number | null; avgLoss: number | null; payoff: number | null;
  expectancy: number | null; sd: number | null; ci95: [number, number] | null;
  profitFactor: number | null; netR: number;
  sqn: number | null; sharpe: number | null; sortino: number | null;
  equity: { index: number; r: number; at: string | null }[];
  maxDD: number; maxDDPct: number | null; ddDuration: number; recoveryFactor: number | null;
  best: number | null; worst: number | null;
  adherence: number | null; followedExpectancy: number | null; violatedExpectancy: number | null;
}

export function evaluate(trades: Trade[]): Evaluation {
  const rs = trades.map(R);
  const n = rs.length;
  const wins = rs.filter((r) => outcome(r) === 'win');
  const losses = rs.filter((r) => outcome(r) === 'loss');
  const be = n - wins.length - losses.length;
  const netR = rs.reduce((a, b) => a + b, 0);
  const expectancy = mean(rs);
  // sd = sample standard deviation of R (divides by n − 1). ci95 = expectancy ± t × sd / √n.
  const sd = n > 1 ? Math.sqrt(rs.reduce((a, r) => a + (r - expectancy!) ** 2, 0) / (n - 1)) : null;
  const half = sd != null ? t95(n - 1) * (sd / Math.sqrt(n)) : null;
  // Profit factor = gross profit R ÷ gross loss R. Payoff = average win ÷ average loss.
  const gp = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0);
  const gl = -rs.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  const avgWin = mean(wins);
  const avgLossRaw = mean(losses);
  const avgLoss = avgLossRaw == null ? null : Math.abs(avgLossRaw);
  // Sortino's downside deviation: like sd, but only losing trades count (wins are treated as 0).
  const downside = n ? Math.sqrt(rs.reduce((a, r) => a + Math.min(r, 0) ** 2, 0) / n) : 0;

  // Equity in R (starts at 0) with drawdown depth and longest run below the previous peak.
  let cum = 0, peak = 0, maxDD = 0, run = 0, ddDuration = 0;
  const equity = trades.map((t, i) => {
    cum += rs[i];
    if (cum >= peak) { peak = cum; run = 0; } else { run += 1; ddDuration = Math.max(ddDuration, run); maxDD = Math.max(maxDD, peak - cum); }
    return { index: i + 1, r: cum, at: t.closed_at };
  });
  // Account drawdown in %: compounds R × risk% per trade; trades without risk % are skipped.
  let acct = 1, acctPeak = 1, maxDDPct = 0, pctSeen = false;
  for (const t of trades) {
    if (t.risk_pct == null) continue;
    pctSeen = true;
    acct *= 1 + (R(t) * t.risk_pct) / 100;
    acctPeak = Math.max(acctPeak, acct);
    maxDDPct = Math.max(maxDDPct, (acctPeak - acct) / acctPeak);
  }
  const followed = trades.filter((t) => t.broken_rules.length === 0).map(R);
  const violated = trades.filter((t) => t.broken_rules.length > 0).map(R);
  return {
    n,
    winRate: n ? wins.length / n : null, lossRate: n ? losses.length / n : null, beRate: n ? be / n : null,
    winRateExBE: wins.length + losses.length ? wins.length / (wins.length + losses.length) : null,
    avgWin, avgLoss, payoff: avgWin != null && avgLoss ? avgWin / avgLoss : null,
    expectancy, sd, ci95: half != null ? [expectancy! - half, expectancy! + half] : null,
    profitFactor: !n ? null : gl > 0 ? gp / gl : gp > 0 ? Infinity : null,
    netR,
    // SQN (Van Tharp) = √N × expectancy ÷ sd, N capped at 100 so a long history doesn't inflate it.
    // Sharpe/Sortino here are per trade, in R (no risk-free rate, not annualised).
    sqn: sd ? (Math.sqrt(Math.min(n, 100)) * expectancy!) / sd : null,
    sharpe: sd ? expectancy! / sd : null,
    sortino: downside ? expectancy! / downside : null,
    // Recovery factor = net R ÷ deepest drawdown in R.
    equity, maxDD, maxDDPct: pctSeen ? maxDDPct : null, ddDuration, recoveryFactor: maxDD > 0 ? netR / maxDD : null,
    best: n ? Math.max(...rs) : null, worst: n ? Math.min(...rs) : null,
    adherence: n ? followed.length / n : null, followedExpectancy: mean(followed), violatedExpectancy: mean(violated),
  };
}

export function streaks(trades: Trade[]) {
  let longestWin = 0, longestLoss = 0, kind: Outcome | null = null, length = 0;
  for (const t of trades) {
    const o = outcome(R(t));
    length = o === kind ? length + 1 : 1;
    kind = o;
    if (o === 'win') longestWin = Math.max(longestWin, length);
    if (o === 'loss') longestLoss = Math.max(longestLoss, length);
  }
  return { longestWin, longestLoss, current: kind ? { kind, length } : null };
}

/** Rolling-window stats (spec: 20 trades). index = 1-based number of the window's last trade. */
export function rolling(trades: Trade[], size = 20) {
  const out: { index: number; expectancy: number; winRate: number; adherence: number }[] = [];
  for (let i = size - 1; i < trades.length; i++) {
    const s = summarize(trades.slice(i - size + 1, i + 1));
    out.push({ index: i + 1, expectancy: s.expectancy!, winRate: s.winRate!, adherence: s.adherence! });
  }
  return out;
}

export function mostBroken(trades: Trade[]) {
  const counts = new Map<string, number>();
  for (const t of trades) for (const id of t.broken_rules) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

/** Approved sessions in Accra time (= UTC): Asia 21–07 (user: 21:00–24:00 counts as Asia), London 07–12, NY 12–21 (overlap counts as NY). */
export function session(iso: string): 'Asia' | 'London' | 'New York' {
  const h = new Date(iso).getUTCHours();
  return h < 7 || h >= 21 ? 'Asia' : h < 12 ? 'London' : 'New York';
}
export const weekday = (iso: string) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso).getUTCDay()];

/** Groups trades by a key (first-seen order) with a summary per group. */
export function breakdown(trades: Trade[], key: (t: Trade) => string) {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) groups.set(key(t), [...(groups.get(key(t)) ?? []), t]);
  return [...groups].map(([k, list]) => ({ key: k, stats: summarize(list) }));
}

export type Unit = 'R' | '$' | '%';
/** R always exists; $ needs the optional P&L; % needs risk %. */
export function unitValue(t: Trade, unit: Unit): number | null {
  if (unit === 'R') return t.result_r;
  if (unit === '$') return t.pnl;
  // % of account = R × risk %, e.g. +2R at 1% risk = +2%.
  return t.result_r != null && t.risk_pct != null ? t.result_r * t.risk_pct : null;
}

/** Profit calendar: totals per close date (YYYY-MM-DD, UTC = Accra). missing = trades with no value in this unit. */
export function dailyTotals(trades: Trade[], unit: Unit) {
  const days = new Map<string, { value: number; count: number; missing: number }>();
  for (const t of trades) {
    if (!t.closed_at) continue;
    const d = t.closed_at.slice(0, 10);
    const cur = days.get(d) ?? { value: 0, count: 0, missing: 0 };
    const v = unitValue(t, unit);
    days.set(d, { value: cur.value + (v ?? 0), count: cur.count + 1, missing: cur.missing + (v == null ? 1 : 0) });
  }
  return days;
}

// How much to trust the stats: under 30 trades is noise, 100+ is a meaningful sample.
export const sampleLabel = (n: number) => (n < 30 ? 'insufficient' : n < 100 ? 'preliminary' : 'meaningful');

export interface Filters {
  mode: Mode | 'ALL';
  pair?: string;
  direction?: Direction;
  rules?: 'followed' | 'violated';
  session?: ReturnType<typeof session>;
  result?: Outcome;
  reason?: string; // exit reason
  from?: string; // YYYY-MM-DD, inclusive, by close date
  to?: string;
}

export function applyFilters(trades: Trade[], f: Filters): Trade[] {
  return loggedInOrder(trades).filter((t) =>
    (f.mode === 'ALL' || t.mode === f.mode)
    && (!f.pair || t.pair === f.pair)
    && (!f.direction || t.direction === f.direction)
    && (!f.rules || (f.rules === 'violated') === t.broken_rules.length > 0)
    && (!f.session || (t.opened_at != null && session(t.opened_at) === f.session))
    && (!f.result || outcome(t.result_r ?? 0) === f.result)
    && (!f.reason || t.exit_reason === f.reason)
    && (!f.from || (t.closed_at ?? '').slice(0, 10) >= f.from)
    && (!f.to || (t.closed_at ?? '').slice(0, 10) <= f.to));
}

/** Best and worst point while a trade was open, in R (MFE / MAE), from MT5's highest and lowest price. best ≥ 0 ≥ worst. */
export function excursion(t: Trade, p: { high?: number | null; low?: number | null } | undefined): { best: number; worst: number } | null {
  if (p?.high == null || p.low == null || t.entry_price == null || t.sl == null) return null;
  const [fav, adv] = t.direction === 'long' ? [p.high, p.low] : [p.low, p.high];
  const best = rMultiple(fav, t.entry_price, t.sl), worst = rMultiple(adv, t.entry_price, t.sl);
  return best == null || worst == null ? null : { best: Math.max(0, best), worst: Math.min(0, worst) };
}

/** What the best and worst points say about exits and stops. Trades without MT5 prices are left out (`n` = those counted). */
export function excursionStats(list: { r: number; best: number; worst: number }[]) {
  const wins = list.filter((x) => outcome(x.r) === 'win'), losses = list.filter((x) => outcome(x.r) === 'loss');
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const offered = sum(wins.map((x) => x.best));
  return {
    n: list.length, wins: wins.length, losses: losses.length,
    avgBest: mean(wins.map((x) => x.best)), avgKept: mean(wins.map((x) => x.r)),
    kept: offered > 0 ? Math.min(1, sum(wins.map((x) => x.r)) / offered) : null, // share of the best point you banked
    avgHeat: mean(wins.map((x) => x.worst)), maxHeat: wins.length ? Math.min(...wins.map((x) => x.worst)) : null,
    losersUp1R: losses.filter((x) => x.best >= 1).length,
  };
}

/** One row per mistake tag; a trade with two mistakes counts in both rows. */
export const byMistake = (trades: Trade[]) =>
  [...new Set(trades.flatMap((t) => t.mistakes ?? []))].map((key) => ({ key, stats: summarize(trades.filter((t) => t.mistakes?.includes(key))) }))
    .sort((a, b) => a.stats.netR - b.stats.netR);
