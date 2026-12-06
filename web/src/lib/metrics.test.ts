import { describe, expect, test } from 'vitest';
import { blocks, outcome, summarize, type MetricTrade } from './metrics';

// Hand-calculated fixture: R = [2, -1, 0.05, 3, -1]; trade #4 broke a rule.
//   outcomes: win, loss, BE, win, loss → 2 wins, 2 losses, 1 BE (n = 5)
//   net R = 2 - 1 + 0.05 + 3 - 1 = 3.05 ; expectancy = 3.05 / 5 = 0.61
//   adherence = 4 followed / 5 = 0.8
const t = (r: number, i: number, broken: string[] = []): MetricTrade => ({
  id: `t${i}`, state: 'LOGGED', result_r: r, broken_rules: broken, logged_at: `2026-12-0${i + 1}T10:00:00.000Z`, deleted_at: null,
});
const FIX = [t(2, 0), t(-1, 1), t(0.05, 2), t(3, 3, ['E8']), t(-1, 4)];

describe('outcome (breakeven = |R| < 0.1)', () => {
  test.each([
    [2, 'win'], [0.1, 'win'], [0.099, 'be'], [0, 'be'], [-0.099, 'be'], [-0.1, 'loss'], [-1, 'loss'],
  ] as const)('%s R → %s', (r, want) => expect(outcome(r)).toBe(want));
});

describe('summarize', () => {
  test('hand-calculated fixture', () => {
    const s = summarize(FIX);
    expect(s).toMatchObject({ n: 5, wins: 2, losses: 2, be: 1, followed: 4 });
    expect(s.winRate).toBeCloseTo(0.4);
    expect(s.netR).toBeCloseTo(3.05);
    expect(s.expectancy).toBeCloseTo(0.61);
    expect(s.adherence).toBeCloseTo(0.8);
  });

  test('empty sample gives nulls, not NaN', () => {
    expect(summarize([])).toEqual({ n: 0, wins: 0, losses: 0, be: 0, followed: 0, winRate: null, netR: 0, expectancy: null, adherence: null });
  });
});

describe('blocks (20-trade samples, derived from logging order)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i): MetricTrade => ({
    id: `x${i}`, state: 'LOGGED', result_r: 1, broken_rules: [], logged_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), deleted_at: null,
  }));

  test('23 logged trades → block 1 full (20), block 2 has 3', () => {
    const b = blocks(many(23));
    expect(b.map((x) => [x.number, x.trades.length])).toEqual([[1, 20], [2, 3]]);
  });

  test('orders by logged_at, not input order', () => {
    const b = blocks([...many(3)].reverse());
    expect(b[0].trades.map((x) => x.id)).toEqual(['x0', 'x1', 'x2']);
  });

  test('ignores deleted and not-yet-logged trades, so a delete re-flows the grid', () => {
    const list = many(21);
    list[0] = { ...list[0], deleted_at: '2026-02-01T00:00:00.000Z' };
    list.push({ ...list[1], id: 'open', state: 'OPEN', logged_at: null });
    const b = blocks(list);
    expect(b.map((x) => x.trades.length)).toEqual([20]);
    expect(b[0].trades[0].id).toBe('x1');
  });

  test('each block carries its own summary', () => {
    const b = blocks(FIX);
    expect(b[0].stats.expectancy).toBeCloseTo(0.61);
  });

  test('no trades → no blocks', () => {
    expect(blocks([])).toEqual([]);
  });
});
