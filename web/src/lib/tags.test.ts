import { describe, expect, test } from 'vitest';
import { fromRow, parseTrade, toRow } from '../../functions/lib/trade-row';
import { parseMt5Doc, parseImport } from '../shared/mt5';
import { DEFAULT_TAGS, parseTags } from '../shared/settings';
import rulesFile from '../shared/rules.json';
import { validateRuleSet } from '../shared/ruleset';
import { mergeTrade } from './merge';
import { byMistake, excursion, excursionStats } from './metrics';
import { restoredMt5 } from './backup';
import { openRisk, riskDollars } from './prop';
import type { Challenge } from '../shared/prop';
import { newTrade, type Trade } from './trade';

const ID = '11111111-1111-4111-8111-111111111111', at = '2026-12-10T10:00:00.000Z';
const t = (x: Partial<Trade> = {}): Trade => ({
  ...newTrade({ id: ID, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: at }, validateRuleSet(rulesFile)),
  entry_price: 4000, sl: 3990, exit_price: 4015, result_r: 1.5, ...x,
});

describe('excursion (best / worst point in R)', () => {
  test('long and short measure from the entry against the initial stop', () => {
    expect(excursion(t(), { high: 4030, low: 3995 })).toEqual({ best: 3, worst: -0.5 });
    expect(excursion(t({ direction: 'short', sl: 4010 }), { high: 4005, low: 3980 })).toEqual({ best: 2, worst: -0.5 });
  });
  test('no MT5 prices, no stop distance → nothing', () => {
    expect(excursion(t(), undefined)).toBeNull();
    expect(excursion(t(), { high: null, low: null })).toBeNull();
    expect(excursion(t({ sl: 4000 }), { high: 4030, low: 3995 })).toBeNull();
  });
  test('stats: share kept from winners only; losers that were up 1R', () => {
    const s = excursionStats([{ r: 1.5, best: 3, worst: -0.5 }, { r: 2.5, best: 5, worst: -0.1 }, { r: -1, best: 1.2, worst: -1 }, { r: -1, best: 0.2, worst: -1 }]);
    expect(s).toMatchObject({ n: 4, wins: 2, losses: 2, avgBest: 4, avgKept: 2, kept: 0.5, maxHeat: -0.5, losersUp1R: 1 });
    expect(s.avgHeat).toBeCloseTo(-0.3);
    expect(excursionStats([])).toMatchObject({ n: 0, kept: null, maxHeat: null });
  });
});

test('byMistake: a trade counts in each of its mistakes, costliest first', () => {
  const g = byMistake([t({ result_r: -1, mistakes: ['FOMO', 'Late entry'] }), t({ result_r: 2, mistakes: ['Late entry'] }), t()]);
  expect(g.map((x) => [x.key, x.stats.n, x.stats.netR])).toEqual([['FOMO', 1, -1], ['Late entry', 2, 1]]);
});

test('riskDollars: lots × stop distance, else risk % of the balance, in both directions', () => {
  expect(riskDollars(t({ lots: 0.5 }), 5000)).toBe(500); // $10 × 0.5 × 100 oz
  expect(riskDollars(t({ direction: 'short', sl: 4010, lots: 0.5 }), 5000)).toBe(500);
  expect(riskDollars(t({ entry_price: null, sl: null, risk_pct: 1 }), 5000)).toBe(50);
  expect(riskDollars(t(), 5000)).toBeNull();
});

describe('openRisk (what else can stop out on this account)', () => {
  const c = { id: 'c1', mt5_login: '5' } as Challenge;
  const open = t({ id: 'a', state: 'OPEN', account_id: 'c1', lots: 0.2, exit_price: null, result_r: null }); // $10 × 0.2 × 100 = $200
  const d = (x: object) => ({ login: '5', pair: 'XAUUSD', direction: 'long', open_price: 4000, sl: 3990, lots: 0.1, closed_at: null, trade_id: null, ...x }) as never;
  test('open trades count at the trailed stop once MT5 reports it', () => {
    expect(openRisk(c, [open], [], 5000, 'new').risk).toBe(200);
    expect(openRisk(c, [open], [d({ trade_id: 'a', sl_now: 3995 })], 5000, 'new').risk).toBe(100);
    expect(openRisk(c, [open], [d({ trade_id: 'a', sl_now: 4005 })], 5000, 'new').risk).toBe(0); // stop in profit
  });
  test('MT5 positions without a checklist count; other accounts, closed ones and the trade itself do not', () => {
    expect(openRisk(c, [], [d({}), d({ sl: null }), d({ login: '6' }), d({ closed_at: at }), d({ trade_id: 'new' })], 5000, 'new')).toEqual({ risk: 100, noStop: 1 });
    expect(openRisk(c, [t({ id: 'b', state: 'OPEN', account_id: 'other', lots: 1 }), { ...open, deleted_at: at }], [], 5000, 'new').risk).toBe(0);
  });
});

test('restoredMt5: your choice in the backup beats a fresh pending copy; other newer local copies stay', () => {
  const m = (inbox: string, updated_at: string, trade_id: string | null = null) => ({ id: '5-7', inbox, updated_at, trade_id }) as never;
  const old = '2026-12-01T00:00:00.000Z', now = '2026-12-20T00:00:00.000Z';
  expect(restoredMt5(m('pending', at), m('dismissed', old), now)).toMatchObject({ inbox: 'dismissed', updated_at: now });
  expect(restoredMt5(m('pending', now), m('logged', old, ID), at)).toMatchObject({ inbox: 'logged', trade_id: ID, updated_at: '2026-12-20T00:00:00.001Z' });
  expect(restoredMt5(m('dismissed', at), m('pending', old), now)).toBeNull();
  expect(restoredMt5(m('pending', at), m('pending', old), now)).toBeNull();
  expect(restoredMt5(undefined, m('dismissed', old), now)).toMatchObject({ inbox: 'dismissed', updated_at: old });
});

describe('tags in storage and sync', () => {
  test('round trip; a trade without tags stores NULLs', () => {
    const a = parseTrade(t({ setup: 'Breakout', mood: 'Calm', mistakes: ['FOMO'] }), ID);
    expect(fromRow(toRow(a))).toEqual(a);
    expect(toRow(t())).toMatchObject({ setup: null, mood: null, mistakes: null });
    expect(parseTrade(t(), ID).mistakes).toEqual([]);
    expect(() => parseTrade(t({ mistakes: 'FOMO' as unknown as string[] }), ID)).toThrow(/mistakes/);
    expect(() => parseTrade(t({ setup: 'x'.repeat(41) }), ID)).toThrow(/setup/);
  });
  test('tagging offline a trade saved before tags existed survives an MT5 change', () => {
    const base = t(), server = { ...t({ setup: null, mood: null, mistakes: [], exit_price: 4020 }), updated_at: '2026-12-11T10:00:00.000Z' };
    const m = mergeTrade(base, { ...base, setup: 'Breakout', mistakes: ['FOMO'] }, server);
    expect(m.lost).toEqual([]);
    expect(m.merged).toMatchObject({ setup: 'Breakout', mistakes: ['FOMO'], exit_price: 4020 });
  });
  test('parseTags trims, de-duplicates and limits', () => {
    expect(parseTags({ setups: [' A ', 'A', ''], mistakes: [] })).toEqual({ setups: ['A'], mistakes: [] });
    expect(parseTags(DEFAULT_TAGS)).toEqual(DEFAULT_TAGS);
    expect(() => parseTags({ setups: 'A', mistakes: [] })).toThrow(/setups/);
  });
});

describe('MT5 positions', () => {
  const p = { position_id: '7', symbol: 'XAUUSD', direction: 'long', lots: 0.1, opened_at: at, open_price: 4000, sl: 3990, tp: null, closed_at: '2026-12-10T12:00:00.000Z', close_price: 4015, profit: 150 };
  test('high / low are kept when sent, absent from older EAs', () => {
    expect(parseImport({ login: '5', positions: [{ ...p, high: 4030, low: 3995 }] }).positions[0]).toMatchObject({ high: 4030, low: 3995 });
    expect('high' in parseImport({ login: '5', positions: [p] }).positions[0]).toBe(false);
  });
  test('parseMt5Doc accepts a stored position and refuses a mismatched or partial one', () => {
    const d = { ...p, id: '5-7', login: '5', pair: 'XAUUSD', trade_id: null, inbox: 'dismissed', created_at: at, updated_at: at, deleted_at: null };
    expect(parseMt5Doc(d, '5-7')).toEqual(d);
    expect(() => parseMt5Doc(d, '5-8')).toThrow(/id/);
    expect(() => parseMt5Doc({ inbox: 'dismissed', trade_id: null, updated_at: at }, '5-7')).toThrow();
  });
});
