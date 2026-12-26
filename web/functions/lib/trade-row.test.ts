import { describe, expect, test } from 'vitest';
import { newTrade, type Trade } from '../../src/lib/trade';
import { fromRow, parseTrade, toRow } from './trade-row';

const ID = '7d2c4f0e-1b2a-4c3d-9e8f-0a1b2c3d4e5f';
const base = (): Trade => ({
  ...newTrade({ id: ID, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: '2026-12-07T10:00:00.000Z' }, { version: 1, rules: [] }),
  entry_ticked: ['E1'],
  notes: 'ok',
});

describe('parseTrade (untrusted PUT body)', () => {
  test('accepts a valid trade', () => {
    expect(parseTrade(base(), ID)).toEqual({ ...base(), setup: null, mood: null, mistakes: [] });
  });

  test('rejects a body whose id does not match the URL', () => {
    expect(() => parseTrade(base(), '00000000-0000-4000-8000-000000000000')).toThrow(/id/);
  });

  test.each([
    ['mode', 'PAPER'],
    ['state', 'WHATEVER'],
    ['direction', 'up'],
    ['rules_version', 1.5],
    ['entry_ticked', 'E1'],
    ['broken_rules', [1]],
    ['entry_price', Number.NaN],
    ['entry_price', '2000'],
    ['override', 1],
    ['updated_at', 'yesterday'],
    ['notes', 'x'.repeat(10_001)],
    ['screenshot_url', 'javascript:alert(1)'],
    ['pair', ''],
    ['account_id', 'not-a-uuid'],
  ])('rejects bad %s', (field, value) => {
    expect(() => parseTrade({ ...base(), [field]: value }, ID)).toThrow(new RegExp(field));
  });

  test('account_id: a challenge UUID on LIVE trades only', () => {
    expect(parseTrade({ ...base(), account_id: ID }, ID).account_id).toBe(ID);
    expect(() => parseTrade({ ...base(), mode: 'BACKTEST', account_id: ID }, ID)).toThrow(/only LIVE/);
  });

  test('older clients without account_id → personal (null)', () => {
    const { account_id: _, ...old } = base();
    expect(parseTrade(old, ID).account_id).toBeNull();
  });

  test('ignores unknown extra fields', () => {
    expect(parseTrade({ ...base(), evil: 'x' }, ID)).not.toHaveProperty('evil');
  });
});

describe('row mapping', () => {
  test('toRow/fromRow round-trip (JSON columns + override as 0/1)', () => {
    const t = { ...base(), override: true, broken_rules: ['E2'] };
    const row = toRow(t);
    expect(row.entry_ticked).toBe('["E1"]');
    expect(row.override).toBe(1);
    expect(fromRow(row)).toEqual({ ...t, setup: null, mood: null, mistakes: [] });
  });
});
