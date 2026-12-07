import { describe, expect, test } from 'vitest';
import type { Trade } from '../lib/trade';
import { importNotes, loggedNote } from './notify';

const NOW = '2026-12-07T15:00:00.000Z';
const t = (o: Partial<Trade>): Trade => ({
  id: '11111111-1111-1111-1111-111111111111', mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'TRADEABLE', rules_version: 1, entry_ticked: [], override: false, broken_rules: [],
  entry_price: null, sl: null, tp: null, risk_pct: null, opened_at: null, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null,
  notes: null, screenshot_url: null, created_at: NOW, updated_at: NOW, logged_at: null, deleted_at: null, account_id: null, lots: null, ...o,
});
const pos = { login: '1', position_id: '42', symbol: 'XAUUSD', pair: 'XAUUSD', direction: 'long' as const, opened_at: '2026-12-07T14:00:00.000Z', open_price: 2000, sl: 1990, tp: 2020, lots: 0.5, closed_at: null as string | null, close_price: null as number | null, profit: null as number | null };

describe('importNotes (alerts from an MT5 import)', () => {
  test('MT5 entry opened a checklist trade', () => {
    const [n] = importNotes({ before: t({}), after: t({ state: 'OPEN', entry_price: 2000 }), prevInbox: undefined, inbox: 'open', pos, mt5Id: '1-42', now: NOW });
    expect(n).toMatchObject({ id: 'mt5_open:11111111-1111-1111-1111-111111111111', kind: 'mt5_open', trade_id: t({}).id, mt5_id: '1-42', read_at: null, url: '/overlay' });
    expect(n.title).toBe('XAUUSD buy entered in MT5');
  });
  test('MT5 closed a linked trade: log it', () => {
    const closed = { ...pos, closed_at: '2026-12-07T14:50:00.000Z', close_price: 2010, profit: 500 };
    const [n] = importNotes({ before: t({ state: 'OPEN' }), after: t({ state: 'CLOSED' }), prevInbox: 'open', inbox: 'linked', pos: closed, mt5Id: '1-42', now: NOW });
    expect(n).toMatchObject({ kind: 'mt5_closed', title: 'XAUUSD buy closed in MT5 · +$500.00', body: 'Mark the exit rules and log it.' });
  });
  test('new closed position in the Inbox (recent only)', () => {
    const closed = { ...pos, direction: 'short' as const, closed_at: '2026-12-07T14:50:00.000Z', close_price: 2010, profit: -120.5 };
    const [n] = importNotes({ inbox: 'pending', prevInbox: undefined, pos: closed, mt5Id: '1-42', now: NOW });
    expect(n).toMatchObject({ id: 'inbox:1-42', kind: 'inbox', title: 'XAUUSD sell closed in MT5 · −$120.50', url: '/trades#mt5-h', trade_id: null });
    expect(importNotes({ inbox: 'pending', prevInbox: undefined, pos: { ...closed, closed_at: '2026-12-05T10:00:00.000Z' }, mt5Id: '1-42', now: NOW })).toEqual([]); // history backfill: no flood
    expect(importNotes({ inbox: 'pending', prevInbox: 'pending', pos: closed, mt5Id: '1-42', now: NOW })).toEqual([]); // resend: nothing new
  });
  test('nothing changed → no alert', () => {
    expect(importNotes({ before: t({ state: 'OPEN' }), after: t({ state: 'OPEN' }), prevInbox: 'open', inbox: 'open', pos, mt5Id: '1-42', now: NOW })).toEqual([]);
  });
});

describe('loggedNote', () => {
  test('a trade becoming LOGGED alerts, tagged with the device that logged it (that device marks it seen itself)', () => {
    const n = loggedNote(t({ state: 'CLOSED' }), t({ state: 'LOGGED', result_r: 2, pnl: 300 }), NOW, 'dev-1')!;
    expect(n).toMatchObject({ id: `logged:${t({}).id}`, kind: 'logged', title: 'XAUUSD buy logged · +2.00R', read_at: null, device: 'dev-1', url: `/trades?t=${t({}).id}` });
  });
  test('already logged, or not logged → null', () => {
    expect(loggedNote(t({ state: 'LOGGED' }), t({ state: 'LOGGED' }), NOW, null)).toBeNull();
    expect(loggedNote(null, t({ state: 'OPEN' }), NOW, null)).toBeNull();
  });
});
