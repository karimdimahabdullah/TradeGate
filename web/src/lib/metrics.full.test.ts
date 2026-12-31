import { describe, expect, test } from 'vitest';
import {
  applyFilters, breakdown, dailyTotals, evaluate, mostBroken, rolling, sampleLabel, session, streaks, unitValue, weekday,
} from './metrics';
import { newTrade, type Trade } from './trade';

// Builds a LOGGED trade; i spaces trades one day apart from Mon 2026-12-07 08:00 UTC.
const mk = (r: number, i: number, over: Partial<Trade> = {}): Trade => {
  const opened = new Date(Date.UTC(2026, 11, 7 + i, 8)).toISOString();
  const closed = new Date(Date.UTC(2026, 11, 7 + i, 10)).toISOString();
  return {
    ...newTrade({ id: `t${i}`, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: opened }, { version: 1, rules: [] }),
    state: 'LOGGED', result_r: r, risk_pct: 1, opened_at: opened, closed_at: closed, logged_at: closed, ...over,
  };
};

// Hand-calculated fixture (see comments for every number).
//   R = [2, -1, 0.05, 3, -1], risk 1% each, trade 4 broke E8.
const FIX = [mk(2, 0), mk(-1, 1), mk(0.05, 2), mk(3, 3, { broken_rules: ['E8'] }), mk(-1, 4)];

describe('evaluate: hand-calculated fixture', () => {
  const e = evaluate(FIX);
  test('rates and averages', () => {
    expect(e.n).toBe(5);
    expect(e.winRate).toBeCloseTo(0.4);
    expect(e.lossRate).toBeCloseTo(0.4);
    expect(e.beRate).toBeCloseTo(0.2);
    expect(e.avgWin).toBeCloseTo(2.5); // (2 + 3) / 2
    expect(e.avgLoss).toBeCloseTo(1); // |(-1 + -1) / 2|
    expect(e.payoff).toBeCloseTo(2.5);
  });
  test('expectancy with 95% CI (t, df = 4 → 2.776)', () => {
    expect(e.expectancy).toBeCloseTo(0.61);
    expect(e.sd).toBeCloseTo(1.812595, 5); // sqrt(13.142 / 4)
    expect(e.ci95![0]).toBeCloseTo(-1.64028, 4); // 0.61 − 2.776 × 1.812595/√5
    expect(e.ci95![1]).toBeCloseTo(2.86028, 4);
  });
  test('profit factor, net R, SQN, Sharpe, Sortino', () => {
    expect(e.profitFactor).toBeCloseTo(2.525); // 5.05 / 2
    expect(e.netR).toBeCloseTo(3.05);
    expect(e.sqn).toBeCloseTo(0.752515, 5); // √5 × 0.61 / 1.812595
    expect(e.sharpe).toBeCloseTo(0.336535, 5); // 0.61 / 1.812595
    expect(e.sortino).toBeCloseTo(0.964494, 5); // 0.61 / √((1 + 1) / 5)
  });
  test('equity curve, drawdown (R and %), duration, recovery factor', () => {
    expect(e.equity.map((p) => +p.r.toFixed(2))).toEqual([2, 1, 1.05, 4.05, 3.05]);
    expect(e.maxDD).toBeCloseTo(1); // peak 2 → 1, and 4.05 → 3.05
    expect(e.maxDDPct).toBeCloseTo(0.01); // 1.02 → 1.0098 = −1.00%
    expect(e.ddDuration).toBe(2); // trades 2 and 3 under the peak of trade 1
    expect(e.recoveryFactor).toBeCloseTo(3.05); // 3.05 / 1
  });
  test('extremes', () => {
    expect(e.best).toBe(3);
    expect(e.worst).toBe(-1);
    expect(e.winRateExBE).toBeCloseTo(0.5); // 2 / (2 + 2)
  });
  test('adherence and followed vs violated', () => {
    expect(e.adherence).toBeCloseTo(0.8);
    expect(e.followedExpectancy).toBeCloseTo(0.0125); // (2 − 1 + 0.05 − 1) / 4
    expect(e.violatedExpectancy).toBeCloseTo(3);
  });
  test('no losses → profit factor is Infinity; empty sample → nulls', () => {
    expect(evaluate([mk(1, 0), mk(2, 1)]).profitFactor).toBe(Infinity);
    const z = evaluate([]);
    expect([z.expectancy, z.sd, z.ci95, z.sqn, z.profitFactor, z.payoff]).toEqual([null, null, null, null, null, null]);
    expect(z.maxDD).toBe(0);
  });
  test('trades without risk % are skipped in % drawdown', () => {
    expect(evaluate([mk(-1, 0, { risk_pct: null }), mk(-1, 1)]).maxDDPct).toBeCloseTo(0.01);
  });
});

describe('streaks', () => {
  test('longest win / loss and current (BE breaks a streak)', () => {
    const s = streaks([1, 1, 1, -1, -1, 0, 1].map((r, i) => mk(r, i)));
    expect(s).toEqual({ longestWin: 3, longestLoss: 2, current: { kind: 'win', length: 1 } });
  });
});

describe('rolling window', () => {
  test('20-trade style window, here size 3', () => {
    const r = rolling([1, 2, 3, 4].map((x, i) => mk(x, i, { broken_rules: i === 3 ? ['E1'] : [] })), 3);
    expect(r.map((p) => p.expectancy)).toEqual([2, 3]);
    expect(r.map((p) => p.winRate)).toEqual([1, 1]);
    expect(r.map((p) => +p.adherence.toFixed(3))).toEqual([1, 0.667]);
    expect(r[0].index).toBe(3);
  });
});

describe('most broken rules', () => {
  test('counts and sorts', () => {
    expect(mostBroken([mk(1, 0, { broken_rules: ['E8'] }), mk(1, 1, { broken_rules: ['E8', 'X1'] }), mk(1, 2)]))
      .toEqual([{ id: 'E8', count: 2 }, { id: 'X1', count: 1 }]);
  });
});

describe('sessions (Accra = UTC) and weekdays', () => {
  test.each([
    ['2026-12-07T06:59:00.000Z', 'Asia'], ['2026-12-07T07:00:00.000Z', 'London'], ['2026-12-07T11:59:00.000Z', 'London'],
    ['2026-12-07T12:00:00.000Z', 'New York'], ['2026-12-07T20:59:00.000Z', 'New York'], ['2026-12-07T21:00:00.000Z', 'Asia'], ['2026-12-07T23:59:00.000Z', 'Asia'],
  ])('%s → %s', (iso, want) => expect(session(iso)).toBe(want));
  test('2026-12-07 is a Monday', () => expect(weekday('2026-12-07T10:00:00.000Z')).toBe('Mon'));
});

describe('breakdown', () => {
  test('groups with a summary per key', () => {
    const b = breakdown([mk(2, 0), mk(-1, 1, { pair: 'USDJPY' }), mk(1, 2)], (t) => t.pair);
    expect(b.map((g) => [g.key, g.stats.n, g.stats.netR])).toEqual([['XAUUSD', 2, 3], ['USDJPY', 1, -1]]);
  });
});

describe('units and calendar', () => {
  test('R, $ (needs P&L) and % (needs risk %)', () => {
    const t = mk(2, 0, { pnl: 150, risk_pct: 0.5 });
    expect([unitValue(t, 'R'), unitValue(t, '$'), unitValue(t, '%')]).toEqual([2, 150, 1]);
    expect(unitValue(mk(2, 0), '$')).toBeNull();
  });
  test('daily totals by close date (UTC)', () => {
    const d = dailyTotals([mk(2, 0), mk(-1, 0, { id: 'b' }), mk(1, 1)], 'R');
    expect(d.get('2026-12-07')).toEqual({ value: 1, count: 2, missing: 0 });
    expect(d.get('2026-12-08')).toEqual({ value: 1, count: 1, missing: 0 });
  });
});

describe('sample size label', () => {
  test.each([[29, 'insufficient'], [30, 'preliminary'], [99, 'preliminary'], [100, 'meaningful']] as const)('%i → %s', (n, l) =>
    expect(sampleLabel(n)).toBe(l));
});

describe('filters', () => {
  const list = [mk(2, 0), mk(-1, 1, { pair: 'USDJPY', direction: 'short' }), mk(1, 2, { broken_rules: ['E1'], mode: 'BACKTEST' })];
  test('mode, pair, direction, rules, date range, result, exit reason', () => {
    expect(applyFilters(list, { mode: 'ALL', result: 'loss' }).map((t) => t.id)).toEqual(['t1']);
    expect(applyFilters(list, { mode: 'ALL', reason: 'economic event' })).toEqual([]);
    expect(applyFilters(list, { mode: 'LIVE' }).map((t) => t.id)).toEqual(['t0', 't1']);
    expect(applyFilters(list, { mode: 'ALL', pair: 'USDJPY' }).map((t) => t.id)).toEqual(['t1']);
    expect(applyFilters(list, { mode: 'ALL', direction: 'long' }).map((t) => t.id)).toEqual(['t0', 't2']);
    expect(applyFilters(list, { mode: 'ALL', rules: 'violated' }).map((t) => t.id)).toEqual(['t2']);
    expect(applyFilters(list, { mode: 'ALL', from: '2026-12-08', to: '2026-12-08' }).map((t) => t.id)).toEqual(['t1']);
  });
});
