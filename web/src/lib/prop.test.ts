import { describe, expect, test } from 'vitest';
import { newTrade, type Trade } from './trade';
import { evaluate, simulate, tradeDollars } from './prop';
import { PRESETS, parseChallenge, presetRules, tradingDay, type Challenge, type ChallengeRules } from '../shared/prop';
import rulesFile from '../shared/rules.json';
import { validateRuleSet } from '../shared/ruleset';

const rs = validateRuleSet(rulesFile);
const base: ChallengeRules = {
  start_balance: 50_000, max_dd: 2_500, dd_type: 'static', lock_level: null, daily_loss: null,
  profit_target: 3_000, min_days: 0, consistency_pct: null, day_boundary: 'utc',
};
const ch = (r: Partial<ChallengeRules> = {}): Challenge => ({
  id: 'c1', name: 'Test 50K', firm: 'Custom', phase: 'Phase 1', start_date: '2026-12-01', rules: { ...base, ...r }, txns: [],
  created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z', deleted_at: null,
});
let n = 0;
/** A closed challenge trade with a dollar P&L, closed at `at` (UTC). */
const t = (pnl: number | null, at: string, extra: Partial<Trade> = {}): Trade => ({
  ...newTrade({ id: `t${++n}`, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: at }, rs),
  state: 'LOGGED', account_id: 'c1', opened_at: at, closed_at: at, logged_at: at, pnl, result_r: 1, risk_pct: 1, ...extra,
});

describe('tradingDay', () => {
  test('UTC = calendar date', () => expect(tradingDay('2026-12-07T23:30:00.000Z', 'utc')).toBe('2026-12-07'));
  test('New York 17:00 close: an evening trade belongs to the next session', () => {
    expect(tradingDay('2026-12-07T21:59:00.000Z', 'ny17')).toBe('2026-12-07'); // 16:59 NY
    expect(tradingDay('2026-12-07T22:00:00.000Z', 'ny17')).toBe('2026-12-08'); // 17:00 NY
  });
  test('Prague midnight (FTMO)', () => expect(tradingDay('2026-12-07T23:30:00.000Z', 'prague')).toBe('2026-12-08')); // 00:30 CET
});

describe('tradeDollars', () => {
  test('typed P&L wins', () => expect(tradeDollars(t(-120, '2026-12-01T10:00:00.000Z'), 100_000)).toBe(-120));
  test('else R × risk % × start balance', () =>
    expect(tradeDollars(t(null, '2026-12-01T10:00:00.000Z', { result_r: 2, risk_pct: 0.5 }), 100_000)).toBe(1_000));
  test('nothing to go on → null', () => expect(tradeDollars(t(null, '2026-12-01T10:00:00.000Z', { risk_pct: null }), 100_000)).toBeNull());
});

describe('evaluate: drawdown types', () => {
  test('static: floor fixed at start − max DD; reaching it fails', () => {
    const e = evaluate(ch(), [t(1_000, '2026-12-01T10:00:00.000Z'), t(-3_500, '2026-12-02T10:00:00.000Z')]);
    expect(e.floor).toBe(47_500);
    expect(e.balance).toBe(47_500);
    expect(e).toMatchObject({ status: 'FAILED', failedOn: '2026-12-02' });
    expect(e.reason).toMatch(/Max drawdown/);
  });

  test('trailing EOD (blog example): $53,000 end-of-day peak → floor $50,500; intraday spikes ignored', () => {
    const e = evaluate(ch({ dd_type: 'trailing_eod', profit_target: null }), [
      t(4_000, '2026-12-01T10:00:00.000Z'), t(-1_000, '2026-12-01T15:00:00.000Z'), // spike to 54k, closes day at 53k
      t(-2_000, '2026-12-02T10:00:00.000Z'), // 51k: above 50.5k floor
    ]);
    expect(e.days[0]).toMatchObject({ close: 53_000, floor: 50_500 });
    expect(e.floor).toBe(50_500);
    expect(e.buffer).toBe(500);
    expect(e.bufferPct).toBe(20);
    expect(e.status).toBe('ACTIVE');
  });

  test('trailing intraday: floor follows every new realized high', () => {
    const e = evaluate(ch({ dd_type: 'trailing_intraday', profit_target: null }), [
      t(4_000, '2026-12-01T10:00:00.000Z'), t(-2_600, '2026-12-01T15:00:00.000Z'), // peak 54k → floor 51.5k; 51.4k breaches
    ]);
    expect(e).toMatchObject({ status: 'FAILED', floor: 51_500, failedOn: '2026-12-01' });
  });

  test('trailing → static lock: trails until the floor reaches the lock level, then stays', () => {
    const e = evaluate(ch({ dd_type: 'trailing_lock', profit_target: null }), [
      t(1_000, '2026-12-01T10:00:00.000Z'), // close 51k → floor 48.5k
      t(5_000, '2026-12-02T10:00:00.000Z'), // close 56k → would be 53.5k, locked at 50k
      t(2_000, '2026-12-03T10:00:00.000Z'),
    ]);
    expect(e.days.map((d) => d.floor)).toEqual([48_500, 50_000, 50_000]);
  });
});

describe('evaluate: daily loss, target, days, consistency', () => {
  test('daily loss counts the dip from the day open even if the day recovers', () => {
    const e = evaluate(ch({ daily_loss: 1_000, profit_target: null }), [
      t(-1_200, '2026-12-01T10:00:00.000Z'), t(1_500, '2026-12-01T15:00:00.000Z'),
    ]);
    expect(e).toMatchObject({ status: 'FAILED', dailyWorstDip: 1_200, dailyBreachDays: 1 });
    expect(e.reason).toMatch(/Daily loss/);
  });

  test('passes only once the target AND the minimum trading days are met', () => {
    const trades = [t(2_000, '2026-12-01T10:00:00.000Z'), t(1_500, '2026-12-02T10:00:00.000Z'), t(100, '2026-12-03T10:00:00.000Z')];
    const e = evaluate(ch({ min_days: 3 }), trades);
    expect(e).toMatchObject({ status: 'PASSED', passedOn: '2026-12-03', tradingDays: 3 });
    expect(evaluate(ch({ min_days: 4 }), trades).status).toBe('ACTIVE');
    expect(e.targetPct).toBeCloseTo(120);
  });

  test('consistency: best day share of total profit, and the profit still needed', () => {
    // days +2,000 / +500 / +500 → total 3,000, best 2,000 = 66.7%; ≤ 40% needs total 5,000 → 2,000 more
    const e = evaluate(ch({ consistency_pct: 40, profit_target: 3_000 }), [
      t(2_000, '2026-12-01T10:00:00.000Z'), t(500, '2026-12-02T10:00:00.000Z'), t(500, '2026-12-03T10:00:00.000Z'),
    ]);
    expect(e.consistency!.score).toBeCloseTo(66.67, 1);
    expect(e.consistency!.ok).toBe(false);
    expect(e.consistency!.needed).toBeCloseTo(2_000);
    expect(e.status).toBe('ACTIVE'); // target hit but consistency not met
  });

  test('worst drawdown, R totals, and trades without a dollar value are counted', () => {
    const e = evaluate(ch({ profit_target: null }), [
      t(1_000, '2026-12-01T10:00:00.000Z', { result_r: 2 }), t(-700, '2026-12-02T10:00:00.000Z', { result_r: -1 }),
      t(null, '2026-12-03T10:00:00.000Z', { risk_pct: null, result_r: 0.5 }),
    ]);
    expect(e).toMatchObject({ worstDD: 700, rTotal: 1.5, trades: 3, missingDollars: 1, balance: 50_300 });
  });

  test('only closed trades of this challenge, on or after its start date', () => {
    const e = evaluate(ch(), [
      t(500, '2026-12-01T10:00:00.000Z'),
      t(500, '2026-12-01T11:00:00.000Z', { account_id: 'other' }),
      t(500, '2026-11-30T10:00:00.000Z'),
      t(500, '2026-12-01T12:00:00.000Z', { deleted_at: '2026-12-01T13:00:00.000Z' }),
      { ...t(500, '2026-12-01T12:00:00.000Z'), state: 'OPEN', closed_at: null },
    ]);
    expect(e.balance).toBe(50_500);
  });
});

describe('presets', () => {
  test('percent rules scale with account size', () => {
    const p = PRESETS.find((x) => x.firm === 'FTMO' && x.phase === 'Phase 1')!;
    expect(presetRules(p, 100_000)).toMatchObject({ start_balance: 100_000, max_dd: 10_000, daily_loss: 5_000, profit_target: 10_000, dd_type: 'static', day_boundary: 'prague' });
  });
});

describe('simulate (retroactive, R-based)', () => {
  test('full-history result plus pass rate over rolling windows', () => {
    const rules = { ...base, start_balance: 10_000, max_dd: 1_000, profit_target: 300 };
    const hist = [ // risk 1% of 10k = $100 per R
      t(null, '2026-12-01T10:00:00.000Z', { result_r: 2, account_id: null }),
      t(null, '2026-12-02T10:00:00.000Z', { result_r: 2, account_id: null }),
      t(null, '2026-12-10T10:00:00.000Z', { result_r: -1, account_id: null }),
    ];
    const s = simulate(rules, hist, 3);
    expect(s.full).toMatchObject({ status: 'PASSED', passedOn: '2026-12-02' });
    expect(s.windows).toBe(3); // windows starting 12-01, 12-02, 12-10
    expect(s.passRate).toBeCloseTo(100 / 3); // only the 12-01 window reaches +$300
  });
});

describe('parseChallenge (untrusted PUT body)', () => {
  const ID = '7d2c4f0e-1b2a-4c3d-9e8f-0a1b2c3d4e5f';
  const good = () => ({ ...ch(), id: ID, txns: [{ id: 'x1', kind: 'fee', amount: 155, date: '2026-12-01', note: 'FTMO fee' }] });
  test('accepts a valid challenge and drops unknown fields', () => {
    const c = parseChallenge({ ...good(), evil: 1 }, ID);
    expect(c).toEqual(good());
    expect(c).not.toHaveProperty('evil');
  });
  test.each([
    ['id mismatch', { id: 'c1' }],
    ['bad drawdown type', { rules: { ...base, dd_type: 'yolo' } }],
    ['negative max DD', { rules: { ...base, max_dd: -1 } }],
    ['zero start balance', { rules: { ...base, start_balance: 0 } }],
    ['consistency over 100', { rules: { ...base, consistency_pct: 150 } }],
    ['bad start date', { start_date: 'Monday' }],
    ['empty name', { name: '  ' }],
    ['bad txn kind', { txns: [{ id: 'x', kind: 'gift', amount: 1, date: '2026-12-01', note: '' }] }],
  ])('rejects %s', (_, patch) => {
    expect(() => parseChallenge({ ...good(), ...patch }, ID)).toThrow();
  });
});
