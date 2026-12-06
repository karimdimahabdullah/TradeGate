import { describe, expect, test } from 'vitest';
import rulesFile from '../shared/rules.json';
import { validateRuleSet } from '../shared/ruleset';
import {
  closeTrade, editTrade, heldOverWeekend, isTradeable, isViolation, logTrade, missingEntry, newTrade, openTrade, rr, toggleEntry,
  type Trade,
} from './trade';

const rs = validateRuleSet(rulesFile);
const ALL_ENTRY = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'];
const T0 = '2026-12-07T10:00:00.000Z'; // Monday

const draft = (): Trade => newTrade({ id: 'a', mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: T0 }, rs);
const ticked = (ids = ALL_ENTRY): Trade => ids.reduce((t, id) => toggleEntry(t, id, rs), draft());
const details = { entry_price: 2000, sl: 1990, tp: 2030, risk_pct: 1 };
const opened = (): Trade => openTrade(ticked(), details, rs, T0);

describe('entry checklist', () => {
  test('a new trade is a DRAFT stamped with the rules version', () => {
    const t = draft();
    expect(t.state).toBe('DRAFT');
    expect(t.rules_version).toBe(rs.version);
    expect(t.entry_ticked).toEqual([]);
  });

  test('ticking every required entry rule makes it TRADEABLE; unticking one reverts to DRAFT', () => {
    const t = ticked();
    expect(t.state).toBe('TRADEABLE');
    expect(isTradeable(t, rs)).toBe(true);
    const back = toggleEntry(t, 'E4', rs);
    expect(back.state).toBe('DRAFT');
    expect(missingEntry(back, rs)).toEqual(['E4']);
  });

  test('disabled rules are not required', () => {
    const rs2 = structuredClone(rs);
    rs2.rules.find((r) => r.id === 'E9')!.enabled = false;
    const t = ALL_ENTRY.filter((id) => id !== 'E9').reduce((acc, id) => toggleEntry(acc, id, rs2), draft());
    expect(t.state).toBe('TRADEABLE');
  });

  test('exit rule ids cannot be ticked on the entry checklist', () => {
    expect(() => toggleEntry(draft(), 'X1', rs)).toThrow(/not an entry rule/);
  });
});

describe('rr', () => {
  test('reward:risk from entry/SL/TP for long and short', () => {
    expect(rr(2000, 1990, 2030)).toBe(3);
    expect(rr(1.1, 1.105, 1.09)).toBeCloseTo(2);
    expect(rr(2000, 1990, null)).toBeNull();
  });
});

describe('openTrade', () => {
  test('TRADEABLE → OPEN stores details and timestamp, no violation', () => {
    const t = opened();
    expect(t.state).toBe('OPEN');
    expect(t).toMatchObject({ ...details, opened_at: T0, override: false, broken_rules: [] });
    expect(isViolation(t)).toBe(false);
  });

  test('not tradeable without override → refused', () => {
    expect(() => openTrade(ticked(ALL_ENTRY.slice(1)), details, rs, T0)).toThrow(/override/);
  });

  test('override records the unticked required rules as broken = violation', () => {
    const t = openTrade(ticked(ALL_ENTRY.filter((id) => id !== 'E2' && id !== 'E8')), details, rs, T0, { override: true });
    expect(t.override).toBe(true);
    expect(t.broken_rules).toEqual(['E2', 'E8']);
    expect(isViolation(t)).toBe(true);
  });

  test('E7 is auto-unticked when RR < 2, which then needs an override', () => {
    const low = { ...details, tp: 2015 }; // RR 1.5
    expect(() => openTrade(ticked(), low, rs, T0)).toThrow(/override/);
    const t = openTrade(ticked(), low, rs, T0, { override: true });
    expect(t.entry_ticked).not.toContain('E7');
    expect(t.broken_rules).toEqual(['E7']);
  });

  test('SL on the wrong side of entry is rejected', () => {
    expect(() => openTrade(ticked(), { ...details, sl: 2010 }, rs, T0)).toThrow(/stop loss/i);
    const short = ALL_ENTRY.reduce<Trade>((t, id) => toggleEntry(t, id, rs), { ...draft(), direction: 'short' });
    expect(() => openTrade(short, details, rs, T0)).toThrow(/stop loss/i);
  });

  test('only a DRAFT/TRADEABLE trade can be opened', () => {
    expect(() => openTrade(opened(), details, rs, T0)).toThrow(/cannot open/);
  });
});

describe('heldOverWeekend (Friday close = 21:00 UTC)', () => {
  test.each([
    ['2026-12-07T10:00:00Z', '2026-12-11T20:59:00Z', false], // Mon → Fri before close
    ['2026-12-07T10:00:00Z', '2026-12-11T21:00:00Z', true], // at the close
    ['2026-12-11T20:00:00Z', '2026-12-14T08:00:00Z', true], // Fri → Mon
    ['2026-12-12T09:00:00Z', '2026-12-13T09:00:00Z', false], // opened on Saturday (BTC), closed Sunday
  ])('%s → %s = %s', (o, c, want) => expect(heldOverWeekend(o, c)).toBe(want));
});

describe('closeTrade', () => {
  const close = (t: Trade, over: Partial<Parameters<typeof closeTrade>[1]> = {}) =>
    closeTrade(t, { exit_price: 2020, closed_at: '2026-12-08T10:00:00.000Z', exit_reason: 'trailed stop', marks: { X1: 'followed' }, ...over }, rs);

  test('OPEN → CLOSED computes result R (long win)', () => {
    const t = close(opened());
    expect(t.state).toBe('CLOSED');
    expect(t.result_r).toBe(2);
    expect(t.exit_ticked).toEqual(['X1']);
    expect(isViolation(t)).toBe(false);
  });

  test('result R for a short loss', () => {
    const short = ALL_ENTRY.reduce<Trade>((t, id) => toggleEntry(t, id, rs), { ...draft(), direction: 'short' });
    const o = openTrade(short, { entry_price: 2000, sl: 2010, tp: 1970, risk_pct: 1 }, rs, T0);
    expect(close(o, { exit_price: 2010 }).result_r).toBe(-1);
  });

  test('only Broken exit marks are violations; N/A is neutral', () => {
    const t = close(opened(), { marks: { X1: 'followed', X2: 'na', X3: 'broken' } });
    expect(t.exit_ticked).toEqual(['X1']);
    expect(t.broken_rules).toEqual(['X3']);
    expect(isViolation(t)).toBe(true);
  });

  test('X5 is auto-flagged broken when held past the Friday close', () => {
    const t = close(opened(), { closed_at: '2026-12-14T08:00:00.000Z', marks: { X1: 'followed', X5: 'followed' } });
    expect(t.broken_rules).toEqual(['X5']);
    expect(t.exit_ticked).toEqual(['X1']);
  });

  test('entry override violations are kept after close', () => {
    const o = openTrade(ticked(ALL_ENTRY.slice(1)), details, rs, T0, { override: true });
    expect(close(o, { marks: { X2: 'broken' } }).broken_rules).toEqual(['E1', 'X2']);
  });

  test('needs at least one exit rule marked Followed or Broken', () => {
    expect(() => close(opened(), { marks: { X1: 'na' } })).toThrow(/at least one exit rule/);
  });

  test('rejects unknown exit reason, close before open, and non-OPEN trades', () => {
    expect(() => close(opened(), { exit_reason: 'vibes' })).toThrow(/exit reason/);
    expect(() => close(opened(), { closed_at: '2026-12-01T00:00:00.000Z' })).toThrow(/before/);
    expect(() => close(ticked())).toThrow(/cannot close/);
  });
});

describe('editTrade (closed/logged trades; entry checklist stays as recorded)', () => {
  const logged = () => logTrade(closeTrade(opened(), { exit_price: 2020, closed_at: '2026-12-08T10:00:00.000Z', exit_reason: 'trailed stop', marks: { X1: 'followed' } }, rs), '2026-12-08T10:01:00.000Z');

  test('changing the exit price recomputes R; state and logged_at stay', () => {
    const e = editTrade(logged(), { exit_price: 2030 }, rs);
    expect(e).toMatchObject({ state: 'LOGGED', logged_at: '2026-12-08T10:01:00.000Z', exit_price: 2030, result_r: 3 });
  });

  test('changing the stop loss recomputes R and is validated', () => {
    expect(editTrade(logged(), { sl: 1995 }, rs).result_r).toBe(4);
    expect(() => editTrade(logged(), { sl: 2001 }, rs)).toThrow(/stop loss/i);
  });

  test('exit marks can be corrected; entry override violations are kept', () => {
    const o = logTrade(closeTrade(openTrade(ticked(ALL_ENTRY.slice(1)), details, rs, T0, { override: true }),
      { exit_price: 2020, closed_at: '2026-12-08T10:00:00.000Z', exit_reason: 'trailed stop', marks: { X1: 'followed' } }, rs), T0);
    const e = editTrade(o, { marks: { X1: 'broken', X2: 'followed' } }, rs);
    expect(e.broken_rules).toEqual(['E1', 'X1']);
    expect(e.exit_ticked).toEqual(['X2']);
  });

  test('without new marks, the recorded ones are kept', () => {
    const e = editTrade(logged(), { notes: 'reviewed' }, rs);
    expect(e.exit_ticked).toEqual(['X1']);
    expect(e.notes).toBe('reviewed');
  });

  test('moving the exit time past the Friday close auto-flags X5', () => {
    expect(editTrade(logged(), { closed_at: '2026-12-14T08:00:00.000Z' }, rs).broken_rules).toEqual(['X5']);
  });

  test('a new TP does not rewrite the entry checklist (honest record)', () => {
    expect(editTrade(logged(), { tp: 2005 }, rs).entry_ticked).toContain('E7');
  });

  test('only CLOSED or LOGGED trades are edited here', () => {
    expect(() => editTrade(opened(), { notes: 'x' }, rs)).toThrow(/cannot edit/);
  });
});

describe('logTrade', () => {
  test('CLOSED → LOGGED with logged_at; other states refused', () => {
    const c = closeTrade(opened(), { exit_price: 1990, closed_at: '2026-12-08T10:00:00.000Z', exit_reason: 'SL hit', marks: { X1: 'followed' } }, rs);
    const l = logTrade(c, '2026-12-08T10:01:00.000Z');
    expect(l).toMatchObject({ state: 'LOGGED', logged_at: '2026-12-08T10:01:00.000Z', result_r: -1 });
    expect(() => logTrade(opened(), T0)).toThrow(/cannot log/);
  });
});
