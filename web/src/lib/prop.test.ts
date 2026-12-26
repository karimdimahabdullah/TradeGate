import { describe, expect, test } from 'vitest';
import { newTrade, type Trade } from './trade';
import { autoPnl, equityCurve, evaluate, idleClocks, lotPnl, simulate, tradeDollars, untrackedFor } from './prop';
import type { Mt5Doc } from '../shared/mt5';
import { idleNote } from '../shared/notify';
import { PRESETS, parseChallenge, parseProfiles, parseRules, presetRules, tradingDay, type Challenge, type ChallengeRules } from '../shared/prop';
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
  const good = () => ({ ...ch(), id: ID, mt5_login: null, txns: [{ id: 'x1', kind: 'deposit', amount: 155, date: '2026-12-01', note: 'FTMO fee' }] });
  test('MT5 account number: digits or empty', () => {
    expect(parseChallenge({ ...good(), mt5_login: '5012345' }, ID).mt5_login).toBe('5012345');
    expect(parseChallenge({ ...good(), mt5_login: '' }, ID).mt5_login).toBeNull();
    expect(() => parseChallenge({ ...good(), mt5_login: '50-12' }, ID)).toThrow(/mt5_login/);
  });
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

describe('lotPnl (exact $ from price move × lots × contract size)', () => {
  const tr = (pair: string, direction: 'long' | 'short', entry: number, exit: number, lots: number | null) =>
    ({ ...t(null, '2026-12-01T10:00:00.000Z'), pair, direction, entry_price: entry, exit_price: exit, lots });
  test('XAUUSD: 100 oz per lot', () => expect(lotPnl(tr('XAUUSD', 'long', 2000, 2010, 0.5))).toBeCloseTo(500));
  test('EURUSD: quote in USD', () => expect(lotPnl(tr('EURUSD', 'long', 1.08, 1.081, 1))).toBeCloseTo(100));
  test('USDJPY: converted to $ at the exit price; shorts gain when price falls', () =>
    expect(lotPnl(tr('USDJPY', 'short', 150, 149, 1))).toBeCloseTo(100_000 / 149));
  test('crosses without a USD leg, or no lots → null', () => {
    expect(lotPnl(tr('EURJPY', 'long', 160, 161, 1))).toBeNull();
    expect(lotPnl(tr('XAUUSD', 'long', 2000, 2010, null))).toBeNull();
  });
  test('tradeDollars order: typed P&L, then lots, then R × risk % × start', () => {
    expect(tradeDollars({ ...tr('XAUUSD', 'long', 2000, 2010, 1), pnl: 42 }, 100_000)).toBe(42);
    expect(tradeDollars(tr('XAUUSD', 'long', 2000, 2010, 1), 100_000)).toBeCloseTo(1_000);
  });
});

describe('autoPnl (filled in at close for challenge trades)', () => {
  test('lots when given, else R × risk % × the current balance', () => {
    const base = { ...t(null, '2026-12-01T10:00:00.000Z'), pair: 'XAUUSD', entry_price: 2000, exit_price: 2010, result_r: 2, risk_pct: 0.5 };
    expect(autoPnl({ ...base, lots: 0.2 }, 103_000)).toBeCloseTo(200);
    expect(autoPnl({ ...base, lots: null }, 103_000)).toBeCloseTo(1_030); // 2R × 0.5% × 103k
    expect(autoPnl({ ...base, lots: null, risk_pct: null }, 103_000)).toBeNull();
  });
});

describe('equityCurve (deposits & withdrawals, like an account statement)', () => {
  const c = { ...ch(), txns: [
    { id: 'a', kind: 'deposit' as const, amount: 500, date: '2026-11-30', note: 'challenge fee' },
    { id: 'b', kind: 'withdrawal' as const, amount: 1_000, date: '2026-12-03', note: 'payout #1' },
  ] };
  const e = evaluate(c, [t(2_000, '2026-12-01T10:00:00.000Z'), t(-500, '2026-12-02T10:00:00.000Z')]);
  test('both included: deposits add, withdrawals subtract, P&L by trading day', () => {
    const q = equityCurve(c, e, { deposits: true, withdrawals: true });
    expect(q.points.map((p) => [p.date, p.value])).toEqual([['2026-11-30', 500], ['2026-12-01', 2_500], ['2026-12-02', 2_000], ['2026-12-03', 1_000]]);
    expect(q).toMatchObject({ start: 500, end: 1_000 });
    expect(q.changePct).toBeCloseTo(100);
    expect(q.maxDDPct).toBeCloseTo(60); // 2,500 → 1,000
  });
  test('P&L only when both are excluded; change % is N/A from a zero start', () => {
    const q = equityCurve(c, e, { deposits: false, withdrawals: false });
    expect(q.points.map((p) => p.value)).toEqual([2_000, 1_500]);
    expect(q.start).toBe(2_000);
  });
});

describe('presets (more firms)', () => {
  test('futures: Topstep 50K uses fixed dollars and a trailing end-of-day loss limit', () => {
    const p = PRESETS.find((x) => x.firm === 'Topstep' && x.phase === 'Combine')!;
    expect(presetRules(p, 50_000)).toMatchObject({ profit_target: 3_000, max_dd: 2_000, dd_type: 'trailing_eod', day_boundary: 'ny17' });
  });
  test('Apex 50K: trailing intraday', () => {
    const p = PRESETS.find((x) => x.firm === 'Apex Trader Funding')!;
    expect(presetRules(p, 50_000)).toMatchObject({ profit_target: 3_000, max_dd: 2_500, dd_type: 'trailing_intraday' });
  });
  test('every preset builds valid rules for each of its sizes', () => {
    for (const p of PRESETS) for (const s of p.sizes) expect(() => parseRules(presetRules(p, s))).not.toThrow();
    expect(new Set(PRESETS.map((p) => p.firm)).size).toBeGreaterThanOrEqual(10);
  });
});

describe('parseProfiles (custom firm profiles)', () => {
  const prof = { id: 'p1', name: 'My firm 50K P1', firm: 'My firm', phase: 'Phase 1', rules: base };
  test('valid list round-trips', () => expect(parseProfiles([prof])).toEqual([prof]));
  test('rejects bad rules, empty names and too many', () => {
    expect(() => parseProfiles([{ ...prof, rules: { ...base, max_dd: 0 } }])).toThrow();
    expect(() => parseProfiles([{ ...prof, name: '' }])).toThrow();
    expect(() => parseProfiles(Array.from({ length: 101 }, (_, i) => ({ ...prof, id: `p${i}` })))).toThrow();
  });
});

test('account sizes include $5,000 for percentage-based presets', () => {
  const ftmo = PRESETS.find((x) => x.firm === 'FTMO' && x.phase === 'Phase 1')!;
  expect(ftmo.sizes[0]).toBe(5_000);
  expect(presetRules(ftmo, 5_000)).toMatchObject({ max_dd: 500, daily_loss: 250, profit_target: 500 });
});

describe('untracked MT5 P&L (positions dismissed in the Inbox still moved the prop account)', () => {
  const c = { ...ch({ daily_loss: 1_000 }), mt5_login: '777' };
  const pos = (id: string, profit: number, closed_at: string, extra: Partial<Mt5Doc> = {}): Mt5Doc => ({
    id: `777-${id}`, login: '777', position_id: id, symbol: 'XAUUSD', pair: 'XAUUSD', direction: 'long', opened_at: closed_at, open_price: 2000, sl: null, tp: null, lots: 1,
    closed_at, close_price: 2001, profit, trade_id: null, inbox: 'dismissed', created_at: closed_at, updated_at: closed_at, deleted_at: null, ...extra,
  });
  test('only dismissed, closed positions of this account on/after the start date count', () => {
    const list = untrackedFor(c, [
      pos('1', 100, '2026-12-02T10:00:00.000Z'),
      pos('2', 50, '2026-11-30T10:00:00.000Z'), // before the challenge started
      pos('3', 70, '2026-12-02T11:00:00.000Z', { inbox: 'pending' }), // still waiting: the mismatch warning covers it
      pos('4', 30, '2026-12-02T12:00:00.000Z', { login: '888' }), // another account
      pos('5', 20, '2026-12-02T13:00:00.000Z', { closed_at: null }),
    ], []);
    expect(list.map((x) => x.pnl)).toEqual([100]);
    expect(untrackedFor({ ...c, mt5_login: null }, [pos('1', 100, '2026-12-02T10:00:00.000Z')], [])).toEqual([]);
  });
  test('deleting a trade from TradeGate keeps its MT5 result on the balance; a kept trade is not counted twice', () => {
    const at = '2026-12-02T10:00:00.000Z';
    const kept = t(-40, at), deleted = t(-38.5, at, { deleted_at: at });
    const docs = [pos('1', -40, at, { inbox: 'linked', trade_id: kept.id }), pos('2', -38.5, at, { inbox: 'linked', trade_id: deleted.id }), pos('3', -30.5, at, { inbox: 'logged', trade_id: 'purged' })];
    const e = evaluate(c, [kept, deleted], undefined, docs);
    expect(e.balance).toBeCloseTo(50_000 - 109);
    expect(e).toMatchObject({ untrackedCount: 2, trades: 1 });
  });
  test('a position you logged by hand counts once, whether its MT5 copy was dismissed or its trade deleted', () => {
    const at = '2026-12-02T10:00:00.000Z', near = '2026-12-02T10:05:00.000Z';
    const hand = t(-200, near);
    for (const extra of [{ inbox: 'dismissed' as const }, { inbox: 'logged' as const, trade_id: 'deleted' }]) {
      expect(evaluate(c, [hand], undefined, [pos('1', -200, at, extra)]).balance).toBeCloseTo(50_000 - 200);
      // one hand-logged trade stands for one position only
      expect(evaluate(c, [hand], undefined, [pos('1', -200, at, extra), pos('2', -50, at, extra)]).balance).toBeCloseTo(50_000 - 250);
    }
    expect(evaluate(c, [t(-200, '2026-12-02T14:00:00.000Z')], undefined, [pos('1', -200, at)]).balance).toBeCloseTo(50_000 - 400); // hours apart: two trades
  });
  test('they move balance, drawdown, daily loss and trading days, but not R or the trade count', () => {
    const e = evaluate(c, [t(200, '2026-12-03T10:00:00.000Z')], undefined, [pos('1', 178.96, '2026-12-02T10:00:00.000Z'), pos('2', -1_100, '2026-12-04T10:00:00.000Z')]);
    expect(e.balance).toBeCloseTo(50_000 + 178.96 + 200 - 1_100);
    expect(e.untrackedPnl).toBeCloseTo(178.96 - 1_100);
    expect(e.untrackedCount).toBe(2);
    expect(e.tradingDays).toBe(3);
    expect(e.status).toBe('FAILED'); // −$1,100 in one day breaks the $1,000 daily loss, even though it is not journaled
    expect(e.trades).toBe(1);
    expect(e.rTotal).toBe(1);
  });
});

describe('idleClocks (30-day inactivity limit)', () => {
  const last = '2026-12-02T10:00:00.000Z';
  const after = (days: number) => new Date(Date.parse(last) + days * 86_400_000);
  const one = (days: number, c = ch(), trades = [t(10, last)], docs: Mt5Doc[] = []) => idleClocks([c], trades, docs, after(days))[0];
  test('warns from 7 days left, over at 30', () => {
    expect(one(22.9)).toMatchObject({ days: 22, left: 8, state: 'ok', traded: true });
    expect(one(23)).toMatchObject({ days: 23, left: 7, state: 'warn', deadline: '2027-01-01T10:00:00.000Z' });
    expect(one(29.9)).toMatchObject({ left: 1, state: 'warn' });
    expect(one(30)).toMatchObject({ left: 0, state: 'over' });
    expect(one(45)).toMatchObject({ days: 45, left: 0, state: 'over' });
  });
  test('an account with its own limit follows it; saved accounts without one get 30', () => {
    expect(one(6, ch({ inactivity_days: 14 }))).toMatchObject({ limit: 14, left: 8, state: 'ok' });
    expect(one(7, ch({ inactivity_days: 14 }))).toMatchObject({ left: 7, state: 'warn', deadline: '2026-12-16T10:00:00.000Z' });
    expect(one(52, ch({ inactivity_days: 60 }))).toMatchObject({ left: 8, state: 'ok' });
    expect(idleNote(one(14, ch({ inactivity_days: 14 })), 'now')!.body).toBe('Test 50K: the 14-day limit has passed. Check with the firm.');
    expect(one(23).limit).toBe(30);
    expect(parseRules({ ...base, inactivity_days: 14 }).inactivity_days).toBe(14);
    for (const bad of [0, 366, 1.5, '14']) expect(() => parseRules({ ...base, inactivity_days: bad })).toThrow(/inactivity_days/);
  });
  test('only this account\'s own real entries reset its clock', () => {
    const later = after(5).toISOString();
    const other = [t(10, last), t(1, later, { account_id: null }), t(1, later, { mode: 'BACKTEST' }), t(1, later, { deleted_at: later }), t(1, after(99).toISOString())];
    expect(one(10, ch(), other).since).toBe(last);
    const doc = { login: '77', opened_at: later, closed_at: null, inbox: 'open' } as Mt5Doc;
    expect(one(10, ch(), other, [doc]).since).toBe(last); // MT5 account not linked to the challenge
    expect(one(10, { ...ch(), mt5_login: '77' }, other, [doc]).since).toBe(later);
  });
  test('no trade yet: counts from the start date; no active challenge: all LIVE trades; nothing at all: no clock', () => {
    expect(one(0, ch(), [])).toMatchObject({ since: '2026-12-01T00:00:00.000Z', traded: false, days: 1 });
    expect(idleClocks([ch({ profit_target: 5 })], [t(10, last)], [], after(3))).toMatchObject([{ challenge: null, days: 3 }]); // passed
    expect(idleClocks([], [], [])).toEqual([]);
  });
  test('alert: none while ok, then a new one each day, and one last when the limit has passed', () => {
    expect(idleNote(one(10), 'now')).toBeNull();
    expect(idleNote(one(23), 'now')).toMatchObject({ id: `idle:c1:${last}:30:7`, title: '7 days left to place a trade', body: 'Test 50K: trade by Fri 1 Jan or the firm may suspend it for inactivity.' });
    expect([23, 23.5, 24, 25, 26, 27, 28, 29, 30, 31, 40].map((d) => idleNote(one(d), 'now')!.id.split(':').at(-1))).toEqual(['7', '7', '6', '5', '4', '3', '2', '1', '0', '0', '0']);
    expect(idleNote(one(31), 'now')).toMatchObject({ title: '31 days without a trade' });
  });
});
