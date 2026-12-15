import { describe, expect, it } from 'vitest';
import { mergeTrade } from './merge';
import type { Trade } from './trade';

// A trade as it was on the server when you started editing it offline (the "base").
const base: Trade = {
  id: 't1', mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'TRADEABLE', rules_version: 1,
  entry_ticked: ['E1', 'E2'], override: false, broken_rules: [], entry_price: null, sl: null, tp: null, risk_pct: 0.5,
  opened_at: null, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null,
  notes: null, screenshot_url: null, created_at: '2026-12-08T10:00:00.000Z', updated_at: '2026-12-08T10:00:00.000Z',
  logged_at: null, deleted_at: null, account_id: null, lots: null,
};

describe('mergeTrade (offline edit meets a newer server copy)', () => {
  it('keeps your offline edits AND the MT5 entry fill', () => {
    const local = { ...base, entry_ticked: ['E1', 'E2', 'E3'], notes: 'clean pullback', updated_at: '2026-12-08T10:10:00.000Z' };
    const server = { ...base, state: 'OPEN' as const, entry_price: 2000, sl: 1990, opened_at: '2026-12-08T10:05:00.000Z', lots: 0.1, updated_at: '2026-12-08T10:05:00.001Z' };
    const { merged, lost } = mergeTrade(base, local, server);
    expect(merged.entry_ticked).toEqual(['E1', 'E2', 'E3']);
    expect(merged.notes).toBe('clean pullback');
    expect(merged.state).toBe('OPEN');
    expect(merged.entry_price).toBe(2000);
    expect(merged.lots).toBe(0.1);
    expect(lost).toEqual([]);
  });

  it("recomputes R when your offline close meets MT5's fill and initial stop", () => {
    const opened = { ...base, state: 'OPEN' as const, entry_price: 2000, sl: 1990, opened_at: '2026-12-08T10:05:00.000Z' };
    const local = { ...opened, state: 'CLOSED' as const, exit_price: 2020, closed_at: '2026-12-08T12:00:00.000Z', exit_reason: 'trailed stop', result_r: 2 };
    const server = { ...opened, entry_price: 2001.2, sl: 1985, updated_at: '2026-12-08T10:06:00.000Z' };
    const { merged } = mergeTrade(opened, local, server);
    expect(merged.entry_price).toBe(2001.2);
    expect(merged.exit_price).toBe(2020);
    expect(merged.result_r).toBeCloseTo((2020 - 2001.2) / (2001.2 - 1985), 10); // ≈ 1.16R, not the stale 2R
  });

  it('server wins a field both sides changed, and reports it', () => {
    const local = { ...base, notes: 'mine' };
    const server = { ...base, notes: 'from the PC' };
    const { merged, lost } = mergeTrade(base, local, server);
    expect(merged.notes).toBe('from the PC');
    expect(lost).toEqual(['notes']);
  });

  it('the same change on both sides is not a loss', () => {
    const { lost } = mergeTrade(base, { ...base, notes: 'x' }, { ...base, notes: 'x' });
    expect(lost).toEqual([]);
  });

  it('logged_at always travels with the state it belongs to', () => {
    // You logged it offline (CLOSED → LOGGED) while MT5 also closed it: the state clash goes to the server,
    // so logged_at must not say "logged" on a trade that is not.
    const b = { ...base, state: 'OPEN' as const };
    const local = { ...b, state: 'LOGGED' as const, logged_at: '2026-12-08T11:00:00.000Z', exit_ticked: ['X1'] };
    const server = { ...b, state: 'CLOSED' as const, exit_price: 2020, closed_at: '2026-12-08T10:50:00.000Z' };
    const { merged, lost } = mergeTrade(b, local, server);
    expect(merged.state).toBe('CLOSED');
    expect(merged.logged_at).toBeNull();
    expect(merged.exit_ticked).toEqual(['X1']); // your exit-rule marks survive
    expect(lost).toContain('state');
  });

  it('without a base it cannot tell who changed what: server copy, everything reported', () => {
    const server = { ...base, notes: 's' };
    const { merged, lost } = mergeTrade(undefined, { ...base, notes: 'l' }, server);
    expect(merged).toEqual(server);
    expect(lost).toEqual(['*']);
  });
});
