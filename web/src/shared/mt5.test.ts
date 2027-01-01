import { describe, expect, test } from 'vitest';
import rulesFile from './rules.json';
import { validateRuleSet } from './ruleset';
import { newTrade, toggleEntry, openTrade, type Trade } from '../lib/trade';
import { applyEntry, autoChallenge, challengeFor, eaOutdated, autoClose, detectFirm, entryOf, findMatch, guessExitReason, newestLogin, noChecklistTrade, normalizeSymbol, parseImport, runningFill, type Mt5Doc, type Mt5Position } from './mt5';

const rs = validateRuleSet(rulesFile);
const ALL = ['E0', 'E1', 'E3', 'E4', 'E10', 'E6', 'E7', 'E8', 'E9'];
const PAIRS = ['XAUUSD', 'BTCUSD', 'EURUSD', 'USDJPY'];
const pos = (o: Partial<Mt5Position> = {}): Mt5Position => ({
  login: '1234567', position_id: '987', symbol: 'XAUUSD', direction: 'long', opened_at: '2026-12-08T10:00:00.000Z', open_price: 2000,
  sl: 1990, tp: 2030, lots: 0.5, closed_at: null, close_price: null, profit: null, ...o,
});
let n = 0;
const draft = (at: string, o: Partial<Trade> = {}): Trade => ({ ...newTrade({ id: `t${++n}`, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: at }, rs), ...o });

describe('parseImport (EA body, trust boundary)', () => {
  const body = { login: 1234567, positions: [{ ...pos(), login: undefined, position_id: 987, direction: 'buy' }] };
  test('normalises numbers to strings and buy/sell to long/short', () => {
    const r = parseImport(body);
    expect(r.login).toBe('1234567');
    expect(r.positions[0]).toMatchObject({ login: '1234567', position_id: '987', direction: 'long', lots: 0.5 });
  });
  test.each([
    ['bad login', { ...body, login: 'abc' }],
    ['too many', { ...body, positions: Array.from({ length: 501 }, () => body.positions[0]) }],
    ['bad time', { ...body, positions: [{ ...body.positions[0], opened_at: 'today' }] }],
    ['bad lots', { ...body, positions: [{ ...body.positions[0], lots: -1 }] }],
    ['close without price', { ...body, positions: [{ ...body.positions[0], closed_at: '2026-12-08T12:00:00.000Z', close_price: null }] }],
  ])('rejects %s', (_, b) => expect(() => parseImport(b)).toThrow());
});

describe('normalizeSymbol', () => {
  test.each([['XAUUSD.m', 'XAUUSD'], ['xauusdm', 'XAUUSD'], ['GOLD', 'XAUUSD'], ['USDJPY.pro', 'USDJPY'], ['GBPUSD#', 'GBPUSD'], ['US30.cash', 'US30CASH']])(
    '%s → %s', (s, want) => expect(normalizeSymbol(s, PAIRS)).toBe(want));
});

describe('findMatch', () => {
  test('a checklist started before the MT5 entry (same pair, direction, account) matches', () => {
    const t = draft('2026-12-08T09:40:00.000Z');
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [t], null, new Set())?.id).toBe(t.id);
  });
  test('wrong direction, other account, too old, already linked, or BACKTEST → no match', () => {
    const p = { pair: 'XAUUSD', ...pos() };
    expect(findMatch(p, [draft('2026-12-08T09:40:00.000Z', { direction: 'short' })], null, new Set())).toBeUndefined();
    expect(findMatch(p, [draft('2026-12-08T09:40:00.000Z', { account_id: 'c1' })], null, new Set())).toBeUndefined();
    expect(findMatch(p, [draft('2026-12-01T04:00:00.000Z')], null, new Set())).toBeUndefined();
    const early = (o = {}) => [draft('2026-12-07T11:00:00.000Z', { state: 'TRADEABLE', ...o })]; // a checklist made the day before
    expect(findMatch(p, early(), null, new Set())).toBeDefined();
    expect(findMatch(p, early({ state: 'DRAFT' }), null, new Set())).toBeUndefined(); // still waiting for its rules
    expect(findMatch({ ...p, closed_at: '2026-12-08T12:00:00.000Z' }, early(), null, new Set())).toBeUndefined();
    const linked = draft('2026-12-08T09:40:00.000Z');
    expect(findMatch(p, [linked], null, new Set([linked.id]))).toBeUndefined();
    expect(findMatch(p, [draft('2026-12-08T09:40:00.000Z', { mode: 'BACKTEST' })], null, new Set())).toBeUndefined();
  });
  test('an already-open or logged trade matches when its open time is within 15 minutes (history backfill)', () => {
    const logged = draft('2026-12-08T09:00:00.000Z', { state: 'LOGGED', opened_at: '2026-12-08T10:05:00.000Z', closed_at: '2026-12-08T12:03:00.000Z' });
    expect(findMatch({ pair: 'XAUUSD', ...pos({ closed_at: '2026-12-08T12:00:00.000Z', close_price: 2010 }) }, [logged], null, new Set())?.id).toBe(logged.id);
    const far = draft('2026-12-08T09:00:00.000Z', { state: 'OPEN', opened_at: '2026-12-08T10:30:00.000Z' }); // 30 min off
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [far], null, new Set())).toBeUndefined();
  });
  test('a trade opened by hand 35 min after the MT5 fill matches at about the same price, not at another one', () => {
    const p = { pair: 'XAUUSD', ...pos() };
    const hand = (entry_price: number) => draft('2026-12-07T11:00:00.000Z', { state: 'OPEN', opened_at: '2026-12-08T10:35:00.000Z', entry_price });
    const near = hand(p.open_price + 0.11);
    expect(findMatch(p, [near], null, new Set())?.id).toBe(near.id);
    expect(findMatch(p, [hand(p.open_price * 1.0006)], null, new Set())).toBeUndefined();
    expect(findMatch({ ...p, closed_at: '2026-12-08T10:20:00.000Z' }, [near], null, new Set())).toBeUndefined(); // MT5 was already out
  });
  test('a checklist that only lacked a rule removed since is ready: it matches a fill 10 hours later', () => {
    const t = draft('2026-12-08T00:00:00.000Z', { rules_version: 3, entry_ticked: ALL.filter((id) => id !== 'E10') }); // all of v3 but E2 and E5
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [t], null, new Set())).toBeUndefined();
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [t], null, new Set(), rs)?.id).toBe(t.id);
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [{ ...t, entry_ticked: ['E0'] }], null, new Set(), rs)).toBeUndefined();
  });
  test('a still-open MT5 position never matches a finished (closed/logged) trade', () => {
    const logged = draft('2026-12-08T09:00:00.000Z', { state: 'LOGGED', opened_at: '2026-12-08T09:58:00.000Z', closed_at: '2026-12-08T09:59:00.000Z' });
    const fresh = draft('2026-12-08T09:59:30.000Z');
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [logged, fresh], null, new Set())?.id).toBe(fresh.id);
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [logged], null, new Set())).toBeUndefined();
  });
  test('a closed MT5 position matches a finished trade only if it also closed within 15 minutes', () => {
    const p = { pair: 'XAUUSD', ...pos({ closed_at: '2026-12-08T12:00:00.000Z', close_price: 2010 }) };
    const near = draft('2026-12-08T09:00:00.000Z', { state: 'LOGGED', opened_at: '2026-12-08T10:01:00.000Z', closed_at: '2026-12-08T12:05:00.000Z' });
    const other = draft('2026-12-08T09:00:00.000Z', { state: 'LOGGED', opened_at: '2026-12-08T10:01:00.000Z', closed_at: '2026-12-08T10:20:00.000Z' });
    expect(findMatch(p, [near], null, new Set())?.id).toBe(near.id);
    expect(findMatch(p, [other], null, new Set())).toBeUndefined();
  });
  test('picks the closest candidate', () => {
    const a = draft('2026-12-08T08:00:00.000Z'), b = draft('2026-12-08T09:55:00.000Z');
    expect(findMatch({ pair: 'XAUUSD', ...pos() }, [a, b], null, new Set())?.id).toBe(b.id);
  });
});

describe('applyEntry', () => {
  const ticked = () => ALL.reduce((t, id) => toggleEntry(t, id, rs), draft('2026-12-08T09:40:00.000Z'));
  test('pre-open checklist → OPEN with MT5 entry, SL, TP, lots and time', () => {
    expect(applyEntry(ticked(), pos(), rs)).toMatchObject({ state: 'OPEN', entry_price: 2000, sl: 1990, tp: 2030, lots: 0.5, opened_at: '2026-12-08T10:00:00.000Z', override: false });
  });
  test('checklist not finished → opened as an override (the trade was taken: never lose it, record the violation)', () => {
    const t = applyEntry(draft('2026-12-08T09:40:00.000Z'), pos(), rs)!;
    expect(t).toMatchObject({ state: 'OPEN', override: true });
    expect(t.broken_rules).toEqual(ALL);
  });
  test('linked long after you opened it by hand → your typed stop stays (MT5 may already have trailed it)', () => {
    const hand = openTrade(ticked(), { entry_price: 2000, sl: 1990, tp: null, risk_pct: 1 }, rs, '2026-12-08T11:00:00.000Z');
    expect(applyEntry(hand, pos({ sl: 2005 }), rs)).toMatchObject({ sl: 1990, lots: 0.5, opened_at: '2026-12-08T10:00:00.000Z' });
  });
  test('no SL in MT5 → left for the user (R needs a stop)', () => expect(applyEntry(ticked(), pos({ sl: null }), rs)).toBeNull());
  test('already OPEN → exact entry, lots and time from MT5', () => {
    const open = openTrade(ticked(), { entry_price: 2001, sl: 1991, tp: null, risk_pct: 1 }, rs, '2026-12-08T10:02:00.000Z');
    expect(applyEntry(open, pos(), rs)).toMatchObject({ state: 'OPEN', entry_price: 2000, sl: 1990, tp: 2030, lots: 0.5, opened_at: '2026-12-08T10:00:00.000Z' });
  });
  test('already linked OPEN trade: a trailed or breakeven MT5 stop never replaces the initial stop (R stays right)', () => {
    const open = applyEntry(ticked(), pos(), rs)!; // linked: SL 1990
    expect(applyEntry(open, pos({ sl: 2010 }), rs, false)).toBeNull(); // trailed into profit: nothing to change
    expect(applyEntry(open, pos({ sl: 2000, tp: 2040 }), rs, false)).toMatchObject({ sl: 1990, tp: 2040 }); // breakeven: TP move kept, SL not
    const closed = autoClose(open, pos({ sl: 2010, closed_at: '2026-12-08T12:00:00.000Z', close_price: 2010 }), rs)!;
    expect(closed.result_r).toBe(1); // +10 / 10, not −1R
  });
  test('closed / logged trades are never changed', () => {
    expect(applyEntry({ ...ticked(), state: 'LOGGED' }, pos(), rs)).toBeNull();
  });
});

describe('opening by hand while MT5 already runs the position', () => {
  const t = newTrade({ id: 't', mode: 'LIVE', pair: 'XAUUSD', direction: 'short', now: '2026-12-28T15:03:15.000Z', account_id: 'c1' }, rs);
  const doc = (o: Partial<Mt5Doc> = {}) => ({ ...pos({ direction: 'short', open_price: 3581.21, sl: 3600, opened_at: '2026-12-29T14:36:50.000Z' }), id: 'm1', pair: 'XAUUSD', trade_id: null, inbox: 'open', created_at: '', updated_at: '', deleted_at: null, ...o }) as Mt5Doc;
  const acc = () => 'c1';
  test('finds it only when it is the one that fits', () => {
    expect(runningFill(t, [doc()], acc)?.id).toBe('m1');
    expect(runningFill(t, [doc(), doc({ id: 'm2' })], acc)).toBeUndefined();
    for (const o of [{ trade_id: 'x' }, { inbox: 'pending' }, { direction: 'long' }, { pair: 'EURUSD' }, { opened_at: '2026-12-28T14:00:00.000Z' }, { opened_at: '2027-01-06T00:00:00.000Z' }] as Partial<Mt5Doc>[]) expect(runningFill(t, [doc(o)], acc)).toBeUndefined();
    expect(runningFill(t, [doc()], () => null)).toBeUndefined();
    expect(runningFill({ ...t, mode: 'BACKTEST' }, [doc()], acc)).toBeUndefined();
  });
  test('a price typed a little off becomes the fill of 29 Dec; a far one stays yours', () => {
    expect(entryOf(3581.8, doc())).toBe(3581.21);
    expect(entryOf(3590, doc())).toBe(3581.21);
    expect(entryOf(3650, doc())).toBe(3650);
    expect(entryOf(3581.8, undefined)).toBe(3581.8);
  });
});

describe('guessExitReason', () => {
  test('closed at SL / TP / elsewhere', () => {
    expect(guessExitReason(pos({ close_price: 1990.1 }))).toBe('SL hit');
    expect(guessExitReason(pos({ close_price: 2029.9 }))).toBe('TP hit');
    expect(guessExitReason(pos({ close_price: 2012 }))).toBeNull();
  });
});

describe('noChecklistTrade (Inbox → "Log as no checklist")', () => {
  test('a logged LIVE trade with every required entry rule broken, exact prices, lots, net P&L and R', () => {
    const t = noChecklistTrade({ ...pos({ closed_at: '2026-12-08T12:00:00.000Z', close_price: 2020, profit: 985.5 }), pair: 'XAUUSD' }, rs, 'c1', 'id1', '2026-12-08T13:00:00.000Z');
    expect(t).toMatchObject({ id: 'id1', mode: 'LIVE', state: 'LOGGED', account_id: 'c1', entry_price: 2000, exit_price: 2020, sl: 1990, lots: 0.5,
      pnl: 985.5, result_r: 2, override: true, logged_at: '2026-12-08T13:00:00.000Z', rules_version: rs.version });
    expect(t.broken_rules).toEqual(ALL);
    expect(t.notes).toMatch(/MT5 position 987/);
  });
  test('an SL typed in the Inbox is used when MT5 had none', () => {
    const t = noChecklistTrade({ ...pos({ sl: null, closed_at: '2026-12-08T12:00:00.000Z', close_price: 1995, profit: -250 }), pair: 'XAUUSD' }, rs, null, 'id2', '2026-12-08T13:00:00.000Z', 1990);
    expect(t).toMatchObject({ sl: 1990, result_r: -0.5 });
  });
});

describe('autoClose (MT5 closed a linked checklist trade: closed for you, you mark exit rules and log)', () => {
  const opened = () => openTrade(ALL.reduce((t, id) => toggleEntry(t, id, rs), draft('2026-12-08T09:40:00.000Z')),
    { entry_price: 2000, sl: 1990, tp: 2030, risk_pct: null, lots: 0.5 }, rs, '2026-12-08T10:00:00.000Z');
  test('CLOSED with MT5 exit, time, net P&L and R; exit rules left for you; reason guessed', () => {
    const t = autoClose(opened(), pos({ closed_at: '2026-12-08T12:00:00.000Z', close_price: 2030, profit: 1497 }), rs)!;
    expect(t).toMatchObject({ state: 'CLOSED', exit_price: 2030, closed_at: '2026-12-08T12:00:00.000Z', pnl: 1497, result_r: 3, exit_reason: 'TP hit', exit_ticked: [], broken_rules: [] });
  });
  test('held past the Friday 22:00 UTC close → X5 recorded as broken', () => {
    expect(autoClose(opened(), pos({ closed_at: '2026-12-14T08:00:00.000Z', close_price: 2010, profit: 490 }), rs)!.broken_rules).toEqual(['X5']);
  });
  test('only OPEN trades with an SL, and only closed positions', () => {
    expect(autoClose(opened(), pos(), rs)).toBeNull();
    expect(autoClose(draft('2026-12-08T09:40:00.000Z'), pos({ closed_at: '2026-12-08T12:00:00.000Z', close_price: 2030, profit: 1 }), rs)).toBeNull();
  });
});

describe('detectFirm (prop firm from MT5 company / server name)', () => {
  test.each([
    ['FundingPips Corp', 'FundingPips2-SIM', 'FundingPips'],
    ['FTMO S.R.O.', 'FTMO-Demo', 'FTMO'],
    ['GrowthNext - F.Z.C', 'FundedNext-Server 2', 'FundedNext'],
    ['FIVE PERCENT ONLINE LTD', 'The5ers-Server', 'The5ers'],
    ['Alpha Capital Group', 'ACGMarkets-Live', 'Alpha Capital Group'],
    ['Blue Guardian Ltd', 'BlueGuardian-Server', 'Blue Guardian'],
  ])('%s / %s → %s', (company, server, want) => expect(detectFirm(company, server)).toBe(want));
  test('an ordinary broker is not a prop firm', () => expect(detectFirm('Exness Technologies Ltd', 'Exness-MT5Real8')).toBeNull());
});

describe('autoChallenge (prop account seen for the first time)', () => {
  test('firm Phase 1 preset sized by the first deposit, started on its date, linked to the login', () => {
    const c = autoChallenge({ firm: 'FundingPips', login: '11270489', deposit: 5000, depositAt: '2026-01-08T10:00:00.000Z', id: 'c-1', now: '2026-12-07T14:00:00.000Z' })!;
    expect(c).toMatchObject({ id: 'c-1', name: 'FundingPips 5K Phase 1', firm: 'FundingPips', phase: 'Phase 1', start_date: '2026-01-08', mt5_login: '11270489', txns: [], deleted_at: null });
    expect(c.rules).toMatchObject({ start_balance: 5000, max_dd: 500, daily_loss: 250, profit_target: 400 });
  });
  test('futures firms use their nearest listed size', () => {
    expect(autoChallenge({ firm: 'Topstep', login: '1', deposit: 48_000, depositAt: '2026-01-08T10:00:00.000Z', id: 'c', now: '2026-12-07T14:00:00.000Z' })!.rules)
      .toMatchObject({ start_balance: 50_000, profit_target: 3_000, max_dd: 2_000 });
  });
  test('no deposit known → null (cannot size the account)', () =>
    expect(autoChallenge({ firm: 'FTMO', login: '1', deposit: null, depositAt: null, id: 'c', now: '2026-12-07T14:00:00.000Z' })).toBeNull());
});

describe('parseImport account info', () => {
  test('company, server and first deposit are read when sent', () => {
    const r = parseImport({ login: 1, company: 'FundingPips Corp', server: 'FundingPips2-SIM', first_deposit: 5000, first_deposit_at: 1767866400, positions: [] });
    expect(r.account).toEqual({ company: 'FundingPips Corp', server: 'FundingPips2-SIM', deposit: 5000, depositAt: new Date(1767866400 * 1000).toISOString(), balance: null, equity: null, ea: null });
  });
  test('older EAs without it still work', () => expect(parseImport({ login: 1, positions: [] }).account).toEqual({ company: '', server: '', deposit: null, depositAt: null, balance: null, equity: null, ea: null }));
  test('live balance and equity are read; junk becomes null', () => {
    expect(parseImport({ login: 1, balance: 5100.5, equity: 5080.25, positions: [] }).account).toMatchObject({ balance: 5100.5, equity: 5080.25 });
    expect(parseImport({ login: 1, balance: 'x', equity: Infinity, positions: [] }).account).toMatchObject({ balance: null, equity: null });
  });
});

test('the overlay picks the MT5 account that reported most recently', () => {
  expect(newestLogin([])).toBeNull();
  expect(newestLogin([{ login: '111', at: '2026-12-08T09:00:00.000Z' }, { login: '11270489', at: '2026-12-08T10:00:00.000Z' }, { login: '222', at: '2026-12-07T23:00:00.000Z' }])).toBe('11270489');
});

test('the overlay links an MT5 account to the same challenge the server import does: the newest, never a deleted one', () => {
  const c = (id: string, created_at: string, mt5_login: string | null, deleted_at: string | null = null) => ({ id, created_at, mt5_login, deleted_at });
  const cs = [c('p1', '2026-01-02T00:00:00.000Z', '123'), c('p2', '2026-06-01T00:00:00.000Z', '123'), c('gone', '2026-09-01T00:00:00.000Z', '123', '2026-10-01T00:00:00.000Z'), c('other', '2026-12-01T00:00:00.000Z', '999')];
  expect(challengeFor(cs, '123')?.id).toBe('p2');
  expect(challengeFor(cs, '555')).toBeUndefined(); // personal account
});

test('closed at a trailed stop → "trailed stop" and R from the initial stop (a trailed winner is a win)', () => {
  // long 2000, initial SL 1990, stop trailed by structure to 2015 and hit
  const p = pos({ sl: 2015, close_price: 2015, closed_at: '2026-12-08T12:00:00.000Z' });
  expect(guessExitReason(p, 1990)).toBe('trailed stop');
  expect(guessExitReason(pos({ close_price: 1990.1 }), 1990)).toBe('SL hit'); // initial stop never moved
  const t = noChecklistTrade({ ...p, pair: 'XAUUSD' }, rs, null, '00000000-0000-4000-8000-000000000001', '2026-12-08T12:01:00.000Z', 1990);
  expect(t).toMatchObject({ sl: 1990, exit_reason: 'trailed stop', result_r: 1.5 });
});

test('EA 1.21 sends the initial stop as sl and the trailed one as sl_now: R from the initial, reason "trailed stop"', () => {
  const r = parseImport({ login: 1, positions: [{ position_id: 5, symbol: 'XAUUSD', direction: 'buy', opened_at: 1796700000, open_price: 2000, sl: 1990, sl_now: 2015, tp: 0, lots: 0.5, closed_at: 1796710000, close_price: 2015, profit: 150 }] });
  const p = r.positions[0];
  expect(p).toMatchObject({ sl: 1990, sl_now: 2015, tp: null });
  expect(guessExitReason(p)).toBe('trailed stop');
  expect(noChecklistTrade({ ...p, pair: 'XAUUSD' }, rs, null, '00000000-0000-4000-8000-000000000002', '2026-12-08T12:01:00.000Z')).toMatchObject({ sl: 1990, result_r: 1.5, exit_reason: 'trailed stop' });
  // EA 1.20 and older: no sl_now field at all
  expect('sl_now' in parseImport({ login: 1, positions: [{ position_id: 6, symbol: 'XAUUSD', direction: 'buy', opened_at: 1796700000, open_price: 2000, sl: 1990, tp: 0, lots: 0.5, closed_at: null, close_price: null, profit: null }] }).positions[0]).toBe(false);
});

test('broker suffixes on alias symbols still map: GOLD.i / GOLDm → XAUUSD', () => {
  for (const sym of ['GOLD', 'GOLD.i', 'GOLDm', 'gold#']) expect(normalizeSymbol(sym, ['XAUUSD', 'USDJPY'])).toBe('XAUUSD');
});

test('EA version: 1.21 reports itself; missing or older counts as outdated (Settings asks for the update)', () => {
  expect(parseImport({ login: 1, ea: '1.21', positions: [] }).account.ea).toBe('1.21');
  expect(parseImport({ login: 1, ea: '<b>', positions: [] }).account.ea).toBeNull();
  expect(eaOutdated('1.23')).toBe(false);
  expect(eaOutdated('1.22')).toBe(true); // 1.23: highest and lowest price during each trade
  expect(eaOutdated('1.20')).toBe(true);
  expect(eaOutdated(null)).toBe(true);
});
