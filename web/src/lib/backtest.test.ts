import { describe, expect, test } from 'vitest';
import rulesFile from '../shared/rules.json';
import { validateRuleSet } from '../shared/ruleset';
import { CSV_TEMPLATE, parseCsv, quickTrade, rowToInput, type QuickInput } from './backtest';

const rs = validateRuleSet(rulesFile);
const base: QuickInput = {
  pair: 'XAUUSD', direction: 'long', opened_at: '2026-03-02T09:00:00.000Z', entry_price: 2000, sl: 1990, tp: 2030, risk_pct: 1,
  closed_at: '2026-03-02T15:00:00.000Z', exit_price: 2020, exit_reason: 'trailed stop', broken: [], notes: null,
};
const NOW = '2026-12-06T12:00:00.000Z';

describe('quickTrade (backtest fast entry → LOGGED BACKTEST trade through the same rules as the overlay)', () => {
  test('all rules followed → no violation, R from prices, historical times kept', () => {
    const t = quickTrade(base, rs, 'id1', NOW);
    expect(t).toMatchObject({ mode: 'BACKTEST', state: 'LOGGED', result_r: 2, override: false, broken_rules: [], opened_at: base.opened_at, closed_at: base.closed_at, logged_at: NOW, rules_version: rs.version });
    expect(t.entry_ticked).toHaveLength(10);
  });
  test('broken entry and exit rules are recorded as a violation', () => {
    const t = quickTrade({ ...base, broken: ['E8', 'X1'] }, rs, 'id2', NOW);
    expect(t.override).toBe(true);
    expect(t.broken_rules).toEqual(['E8', 'X1']);
  });
  test('RR below 2:1 auto-breaks E7, exactly like the overlay', () => {
    expect(quickTrade({ ...base, tp: 2015 }, rs, 'id3', NOW).broken_rules).toEqual(['E7']);
  });
  test('held past Friday close auto-breaks X5', () => {
    const t = quickTrade({ ...base, opened_at: '2026-03-06T10:00:00.000Z', closed_at: '2026-03-09T10:00:00.000Z' }, rs, 'id4', NOW);
    expect(t.broken_rules).toEqual(['X5']);
  });
  test('wrong-side stop loss is rejected', () => {
    expect(() => quickTrade({ ...base, sl: 2010 }, rs, 'id5', NOW)).toThrow(/stop loss/i);
  });
});

describe('parseCsv', () => {
  test('quoted fields, commas inside quotes, CRLF, header normalised', () => {
    expect(parseCsv('Pair,Notes\r\nXAUUSD,"held, then ""trailed"""\r\n')).toEqual([{ pair: 'XAUUSD', notes: 'held, then "trailed"' }]);
  });
  test('the template parses to one example row', () => {
    expect(parseCsv(CSV_TEMPLATE)).toHaveLength(1);
  });
});

describe('rowToInput (validation preview)', () => {
  const row = { pair: 'xauusd', direction: 'buy', opened_at: '2026-03-02 09:00', entry: '2000', sl: '1990', tp: '2030', risk_pct: '1',
    closed_at: '2026-03-02 15:00', exit_price: '2020', exit_reason: 'Trailed Stop', broken_rules: 'E9; X1', notes: '' };
  test('accepts friendly formats (buy/sell, "YYYY-MM-DD HH:MM" in Accra time, any case, ; separated rules)', () => {
    const r = rowToInput(row, rs);
    expect(r.errors).toEqual([]);
    expect(r.input).toMatchObject({ pair: 'XAUUSD', direction: 'long', opened_at: '2026-03-02T09:00:00.000Z', exit_reason: 'trailed stop', broken: ['E8', 'X1'], notes: null });
  });
  test('lists every problem in the row', () => {
    const r = rowToInput({ ...row, direction: 'up', entry: 'abc', exit_reason: 'vibes', broken_rules: 'E99', closed_at: '2026-03-01 09:00' }, rs);
    expect(r.input).toBeNull();
    expect(r.errors.join(' | ')).toMatch(/direction.*entry.*exit_reason.*E99.*before/);
  });
});

describe('backtestKey (import de-duplication)', () => {
  test('same pair, side, times and prices → same key; any difference → different', async () => {
    const { backtestKey } = await import('./backtest');
    const a = { pair: 'XAUUSD', direction: 'long' as const, opened_at: '2026-03-02T09:00:00.000Z', closed_at: '2026-03-02T15:00:00.000Z', entry_price: 2000, exit_price: 2020 };
    expect(backtestKey(a)).toBe(backtestKey({ ...a }));
    expect(backtestKey(a)).not.toBe(backtestKey({ ...a, exit_price: 2021 }));
    expect(backtestKey(a)).not.toBe(backtestKey({ ...a, direction: 'short' }));
  });
});
