import { describe, expect, it } from 'vitest';
import { newTrade, type Mode, type Trade } from '../lib/trade';
import type { Mt5Doc } from './mt5';
import type { RuleSet } from './ruleset';
import { blockedEntry, blockedPair, breaks, clash, endFor, isActive, modeLocked, parseConverted, parsePledgeDoc, type Pledge, type PledgeDoc } from './pledge';

const START = '2027-01-04T00:00:00.000Z'; // a Monday
const END = '2027-07-04T00:00:00.000Z';
const NOW = '2027-01-05T10:00:00.000Z'; // Tuesday
const p = (doc: PledgeDoc, over: Partial<Pledge> = {}): Pledge => ({ id: 'p', doc, starts_at: START, ends_at: END, ...over });
const GOLD = p({ kind: 'pairs', pairs: ['XAUUSD'] });
let n = 0;
const trade = (over: Partial<Trade> = {}): Trade => ({
  ...newTrade({ id: `t${++n}`, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: NOW }, { version: 3, rules: [] } as unknown as RuleSet), ...over,
});
const pos = (over: Partial<Mt5Doc> = {}): Mt5Doc => ({
  id: `1-${++n}`, login: '1', position_id: String(n), symbol: 'XAUUSD', pair: 'XAUUSD', direction: 'long', opened_at: NOW, open_price: 1, sl: null, tp: null,
  lots: 1, closed_at: null, close_price: null, profit: null, trade_id: null, inbox: 'open', created_at: NOW, updated_at: NOW, deleted_at: null, ...over,
});

describe('parsePledgeDoc', () => {
  it('cleans valid promises', () => {
    expect(parsePledgeDoc({ kind: 'pairs', pairs: [' xauusd'] })).toEqual({ kind: 'pairs', pairs: ['XAUUSD'] });
    expect(parsePledgeDoc({ kind: 'daily', max: 2 })).toEqual({ kind: 'daily', max: 2 });
    expect(parsePledgeDoc({ kind: 'hours', days: [3, 1, 1], from: '00:00', to: '23:59' })).toEqual({ kind: 'hours', days: [1, 3], from: '00:00', to: '23:59' });
    expect(parsePledgeDoc({ kind: 'rules', extra: 1 })).toEqual({ kind: 'rules' });
  });
  it.each([
    [{ kind: 'pairs', pairs: [] }], [{ kind: 'daily', max: 0 }], [{ kind: 'daily', max: 1.5 }], [{ kind: 'daily', max: 21 }],
    [{ kind: 'hours', days: [], from: '08:00', to: '17:00' }], [{ kind: 'hours', days: [7], from: '08:00', to: '17:00' }],
    [{ kind: 'hours', days: [1], from: '17:00', to: '08:00' }], [{ kind: 'hours', days: [1], from: '25:00', to: '26:00' }],
    [{ kind: 'own', text: '  ' }], [{ kind: 'own', text: 'x'.repeat(201) }], [{ kind: 'nope' }], [null],
  ])('refuses %j', (x) => expect(() => parsePledgeDoc(x)).toThrow());
  it.each(['make $500', 'win 60%', 'earn 1000 a month', 'reach 10R', 'profit every week', 'win at least 5 trades', 'make 5-10% a month', 'win 5-10 trades', 'make $500 a week with low risk', 'win around 60% of my trades', 'win about 7 of 10 trades'])('refuses the target "%s"', (text) =>
    expect(() => parsePledgeDoc({ kind: 'own', text })).toThrow(/result/));
  it.each(['risk at most 1%', 'read my journal every Sunday', 'wait for the 4H close', 'stop trading for the day when I hit 2% loss', 'make at most 2 trades a day and risk 1%', 'after a win wait 30 minutes', 'no new trade once I hit -2R', 'never move my take profit', 'if I win wait 30 minutes'])('allows the action "%s"', (text) =>
    expect(parsePledgeDoc({ kind: 'own', text: ` ${text} ` })).toEqual({ kind: 'own', text }));
});

describe('parseConverted (what the AI made of your words)', () => {
  it('reads JSON, also inside a code block', () =>
    expect(parseConverted('```json\n{"promises":[{"kind":"pairs","pairs":["xauusd"]},{"kind":"daily","max":2}],"length":"6m","missed":" risk size "}\n```'))
      .toEqual({ docs: [{ kind: 'pairs', pairs: ['XAUUSD'] }, { kind: 'daily', max: 2 }], length: '6m', missed: 'risk size' }));
  it('keeps one of each kind, never an own-words one, and no made-up length', () =>
    expect(parseConverted({ promises: [{ kind: 'daily', max: 2 }, { kind: 'daily', max: 3 }, { kind: 'own', text: 'x' }], length: 'forever' })).toEqual({ docs: [{ kind: 'daily', max: 2 }], length: '', missed: '' }));
  it('takes days by name only', () => {
    const hours = (days: unknown[]) => parseConverted({ promises: [{ kind: 'hours', days, from: '08:00', to: '17:00' }] });
    expect(hours(['Mon', 'Friday']).docs).toEqual([{ kind: 'hours', days: [1, 5], from: '08:00', to: '17:00' }]);
    expect(() => hours([1, 5])).toThrow(/^The AI /);
  });
  it('says so when one part was unusable', () =>
    expect(parseConverted({ promises: [{ kind: 'rules' }, { kind: 'daily', max: 99 }] }).missed).toMatch(/one part/));
  it('nothing the app can enforce is a valid answer', () => expect(parseConverted('{"promises":[],"missed":"wait after a loss"}')).toEqual({ docs: [], length: '', missed: 'wait after a loss' }));
  it.each(['', 'Sure! Here it is', '{"promises":"gold"}', null, '{"promises":[{"kind":"daily","max":99}]}'])('refuses %j', (x) => expect(() => parseConverted(x)).toThrow(/^The AI /));
});

describe('endFor', () => {
  it('adds calendar months, staying inside a shorter month', () => {
    expect(endFor('2026-08-31T10:00:00.000Z', '6m')).toBe('2027-02-28T10:00:00.000Z');
    expect(endFor('2026-12-31T10:00:00.000Z', '1w')).toBe('2027-01-07T10:00:00.000Z');
    expect(endFor('2026-12-31T10:00:00.000Z', '12m')).toBe('2027-12-31T10:00:00.000Z');
  });
  it('takes a date up to its last moment', () => expect(endFor('2026-12-31T10:00:00.000Z', '2027-01-15')).toBe('2027-01-15T23:59:59.999Z'));
  it.each(['2026-12-31', '2026-12-01', '2028-01-31', '2027-02-30', 'soon', ''])('refuses %s', (l) => expect(() => endFor('2026-12-31T10:00:00.000Z', l)).toThrow());
});

describe('blocking', () => {
  it.each<[string, Mode, string, boolean]>([
    ['EURUSD', 'LIVE', NOW, true], ['EURUSD', 'BACKTEST', NOW, false], ['XAUUSD', 'LIVE', NOW, false], ['EURUSD', 'LIVE', END, false], ['EURUSD', 'LIVE', START, true],
  ])('%s %s at %s → blocked: %s', (pair, mode, now, want) => expect(!!blockedPair([GOLD], pair, mode, now)).toBe(want));
  it('isActive ends exactly at the end', () => expect([isActive(GOLD, START), isActive(GOLD, END)]).toEqual([true, false]));
  it('blocks at once on a device whose clock runs a little behind', () => expect(blockedPair([GOLD], 'EURUSD', 'LIVE', '2027-01-03T23:59:30.000Z')).toBe(GOLD));

  const ctx = { missing: [] as string[], linked: false, trades: [] as Trade[], mt5: [] as Mt5Doc[] };
  const hours = p({ kind: 'hours', days: [2], from: '08:00', to: '10:00' });
  it('hours: the closing minute is still allowed', () => {
    expect(blockedEntry([hours], trade(), ctx, NOW)).toBeNull();
    expect(blockedEntry([hours], trade(), ctx, '2027-01-05T10:01:00.000Z')).toBe(hours);
    expect(blockedEntry([hours], trade(), ctx, '2027-01-06T09:00:00.000Z')).toBe(hours);
  });
  it('daily: blocks entry N+1 of the UTC day, counting unlinked MT5 positions', () => {
    const two = p({ kind: 'daily', max: 2 });
    const first = trade({ state: 'OPEN', opened_at: '2027-01-05T01:00:00.000Z' });
    expect(blockedEntry([two], trade(), { ...ctx, trades: [first] }, NOW)).toBeNull();
    expect(blockedEntry([two], trade(), { ...ctx, trades: [first], mt5: [pos({ direction: 'short' })] }, NOW)).toBe(two);
    expect(blockedEntry([two], trade(), { ...ctx, trades: [first], mt5: [pos({ direction: 'short' })] }, '2027-01-06T00:00:00.000Z')).toBeNull();
  });
  it('a position MT5 already holds never counts against its own checklist, and only once', () => {
    const one = p({ kind: 'daily', max: 1 });
    const mine = trade({ created_at: '2027-01-05T04:00:00.000Z' });
    expect(blockedEntry([one], mine, { ...ctx, mt5: [pos()] }, NOW)).toBeNull();
    const taken = trade({ state: 'OPEN', opened_at: NOW }); // that position, already opened by hand from another checklist
    expect(blockedEntry([one], mine, { ...ctx, trades: [taken], mt5: [pos()] }, NOW)).toBe(one);
  });
  it('a closed MT5 position does not switch the targets off for the next trade', () => {
    const one = p({ kind: 'daily', max: 1 });
    expect(blockedEntry([one], trade({ created_at: '2027-01-05T04:00:00.000Z' }), { ...ctx, mt5: [pos({ closed_at: NOW, inbox: 'pending' })] }, NOW)).toBe(one);
  });
  it('mode: fixed once opened, and an older backtest cannot go live', () => {
    const own = p({ kind: 'own', text: 'x' });
    const back = trade({ mode: 'BACKTEST' });
    expect(modeLocked([GOLD], back, 'LIVE', NOW)).toBeNull();
    expect(modeLocked([GOLD], { ...back, opened_at: NOW }, 'LIVE', NOW)).toBe(GOLD);
    expect(modeLocked([GOLD], trade({ opened_at: NOW }), 'BACKTEST', NOW)).toBe(GOLD);
    expect(modeLocked([GOLD], { ...back, created_at: '2027-01-03T20:00:00.000Z' }, 'LIVE', NOW)).toBe(GOLD);
    expect(modeLocked([GOLD], trade({ opened_at: NOW }), 'LIVE', NOW)).toBeNull();
    expect(modeLocked([own], { ...back, opened_at: NOW }, 'LIVE', NOW)).toBeNull();
    expect(modeLocked([GOLD], { ...back, opened_at: NOW }, 'LIVE', END)).toBeNull();
  });
  it('holds a checklist started just after locking, on a device whose clock is 3 minutes slow', () => {
    const rules = p({ kind: 'rules' });
    const t = trade({ created_at: '2027-01-03T23:58:00.000Z' });
    expect(blockedEntry([rules], t, { ...ctx, missing: ['E1'] }, NOW)).toBe(rules);
    expect(breaks(rules, [{ ...t, state: 'OPEN', opened_at: NOW, override: true }], [])).toBe(1);
  });
  it('rules: blocks an entry with a missing rule', () => {
    const rules = p({ kind: 'rules' });
    expect(blockedEntry([rules], trade(), ctx, NOW)).toBeNull();
    expect(blockedEntry([rules], trade(), { ...ctx, missing: ['E1'] }, NOW)).toBe(rules);
  });
  it('never blocks a real MT5 trade, a backtest or a checklist older than the promise', () => {
    const late = '2027-01-06T09:00:00.000Z';
    expect(blockedEntry([hours], trade(), { ...ctx, linked: true }, late)).toBeNull();
    expect(blockedEntry([hours], trade({ mode: 'BACKTEST' }), ctx, late)).toBeNull();
    expect(blockedEntry([hours], trade({ opened_at: NOW }), ctx, late)).toBeNull(); // stepped back to correct it
    expect(blockedEntry([hours], trade({ created_at: '2027-01-03T20:00:00.000Z' }), ctx, late)).toBeNull();
  });
  it('a pair promise also stops an entry (a checklist started on a device that did not know it yet)', () =>
    expect(blockedEntry([GOLD], trade({ pair: 'EURUSD' }), ctx, NOW)).toBe(GOLD));
});

describe('clash', () => {
  const at = (days: number[], from = '08:00', to = '17:00'): PledgeDoc => ({ kind: 'hours', days, from, to });
  it.each<[string, PledgeDoc, PledgeDoc[], string[], boolean]>([
    ['Saturday only, gold', at([6]), [], ['XAUUSD'], true],
    ['Sunday before the open, gold', at([0]), [], ['XAUUSD'], true],
    ['Sunday evening, gold', at([0], '22:00', '23:59'), [], ['XAUUSD'], false],
    ['Friday after the close, gold', at([5], '21:30', '23:59'), [], ['XAUUSD'], true],
    ['Saturday and Monday, gold', at([1, 6]), [], ['XAUUSD'], false],
    ['Saturday only, bitcoin in the list', at([6]), [], ['XAUUSD', 'BTCUSD'], false],
    ['Saturday only, promised to gold', at([6]), [GOLD.doc], ['XAUUSD', 'BTCUSD'], true],
    ['gold, promised to Saturdays', GOLD.doc, [at([6])], ['XAUUSD', 'BTCUSD'], true],
    ['the same reminder twice', { kind: 'own', text: 'Read my journal' }, [{ kind: 'own', text: 'read my Journal' }], [], true],
    ['another reminder', { kind: 'own', text: 'Read my journal' }, [{ kind: 'own', text: 'Sleep' }, at([6])], ['XAUUSD'], false],
  ])('%s', (_, next, running, pairs, want) => expect(!!clash(next, running, pairs)).toBe(want));
});

describe('breaks', () => {
  it('counts a trade and its MT5 position once', () => {
    const t = trade({ pair: 'EURUSD', state: 'OPEN', opened_at: NOW });
    expect(breaks(GOLD, [t], [pos({ pair: 'EURUSD', trade_id: t.id })])).toBe(1);
  });
  it('counts dismissed positions, not deleted trades, backtests or entries outside its time', () => {
    const bad = { pair: 'EURUSD', state: 'OPEN' as const, opened_at: NOW };
    expect(breaks(GOLD, [], [pos({ pair: 'EURUSD', inbox: 'dismissed' })])).toBe(1);
    expect(breaks(GOLD, [trade({ ...bad, deleted_at: NOW }), trade({ ...bad, mode: 'BACKTEST' }), trade({ ...bad, opened_at: END }), trade({ ...bad, opened_at: null })], [])).toBe(0);
    expect(breaks(GOLD, [], [pos({ pair: 'EURUSD', opened_at: '2027-01-03T00:00:00.000Z' })])).toBe(0);
  });
  it('leaves out a trade opened before the promise but logged after it', () =>
    expect(breaks(GOLD, [trade({ pair: 'EURUSD', state: 'LOGGED', opened_at: '2027-01-03T10:00:00.000Z', created_at: NOW })], [])).toBe(0));
  it('leaves out a checklist started before the promise, with its position', () => {
    const t = trade({ pair: 'EURUSD', state: 'OPEN', opened_at: NOW, created_at: '2027-01-03T20:00:00.000Z' });
    expect(breaks(GOLD, [t], [pos({ pair: 'EURUSD', trade_id: t.id })])).toBe(0);
  });
  it('daily counts only what is above the limit, per day', () => {
    const at = (opened_at: string) => trade({ state: 'OPEN', opened_at });
    const day1 = [at('2027-01-05T01:00:00.000Z'), at('2027-01-05T02:00:00.000Z'), at('2027-01-05T03:00:00.000Z')];
    expect(breaks(p({ kind: 'daily', max: 1 }), [...day1, at('2027-01-06T01:00:00.000Z')], [])).toBe(2);
  });
  it('rules count overrides; own words never break', () => {
    const t = trade({ state: 'OPEN', opened_at: NOW, override: true });
    expect(breaks(p({ kind: 'rules' }), [t, trade({ state: 'OPEN', opened_at: NOW })], [pos()])).toBe(1);
    expect(breaks(p({ kind: 'own', text: 'x' }), [t], [pos()])).toBe(0);
  });
});
