import { describe, expect, test } from 'vitest';
import { newWeek } from '../shared/journal';
import { BACKUP_FORMAT, isNewer, isOldSeenNote, parseBackup, tradesToCsv, type Backup } from './backup';
import { newTrade, type Trade } from './trade';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const t = (n: number, over: Partial<Trade> = {}): Trade => ({
  ...newTrade({ id: ID(n), mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: '2026-12-01T10:00:00.000Z' }, { version: 1, rules: [] }),
  state: 'LOGGED', entry_price: 2000, sl: 1990, exit_price: 2020, result_r: 2, opened_at: '2026-12-01T09:00:00.000Z', closed_at: '2026-12-01T10:00:00.000Z',
  logged_at: `2026-12-01T10:0${n}:00.000Z`, exit_reason: 'trailed stop', ...over,
});

describe('tradesToCsv', () => {
  test('header, one row per logged non-deleted trade, block number per mode, safe quoting', () => {
    const csv = tradesToCsv([t(1, { notes: 'held, then "trailed"\nnext line' }), t(2, { mode: 'BACKTEST', broken_rules: ['E8', 'X1'] }), t(3, { deleted_at: '2026-12-02T00:00:00.000Z' })]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('id,mode,block,pair,direction,opened_at,closed_at,entry_price,sl,tp,exit_price,risk_pct,result_r,pnl,exit_reason,rules_followed,broken_rules,rules_version,notes,screenshot_url,logged_at,setup,mood,mistakes');
    expect(csv).toContain('"held, then ""trailed""\nnext line"');
    expect(csv).toContain(',BACKTEST,1,');
    expect(csv).toContain(',no,E8;X1,');
    expect(csv).not.toContain(ID(3));
  });
  test('formula-looking cells are neutralised for spreadsheets', () => {
    expect(tradesToCsv([t(1, { notes: '=HYPERLINK("x")' })])).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('parseBackup', () => {
  const good = (): Backup => ({
    format: BACKUP_FORMAT, version: 1, created_at: '2026-12-06T12:00:00.000Z', pairs: ['XAUUSD'],
    trades: [t(1)], weeks: [newWeek({ id: ID(9), weekStart: '2026-11-30', pairs: ['XAUUSD'], now: '2026-11-29T10:00:00.000Z' })],
    images: [{ id: ID(7), data: btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2)) }],
  });
  test('accepts a valid backup and validates every record', () => {
    const b = parseBackup(JSON.stringify(good()));
    expect(b.trades).toHaveLength(1);
    expect(b.weeks).toHaveLength(1);
    expect(b.images[0].bytes[0]).toBe(0x89);
  });
  test('prop challenges: validated and restored; older backups without them still load', () => {
    const c = { id: ID(5), name: 'FTMO 100K', firm: 'FTMO', phase: 'Phase 1', start_date: '2026-12-01', txns: [],
      rules: { start_balance: 100_000, max_dd: 10_000, dd_type: 'static', lock_level: null, daily_loss: 5_000, profit_target: 10_000, min_days: 4, consistency_pct: null, day_boundary: 'prague' },
      created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z', deleted_at: null };
    expect(parseBackup(JSON.stringify({ ...good(), challenges: [c] })).challenges).toHaveLength(1);
    expect(parseBackup(JSON.stringify(good())).challenges).toEqual([]);
    expect(() => parseBackup(JSON.stringify({ ...good(), challenges: [{ ...c, rules: { ...c.rules, max_dd: -5 } }] }))).toThrow(/prop challenge 1/);
  });
  test('rejects files that are not TradeGate backups', () => {
    expect(() => parseBackup('{"hello":1}')).toThrow(/not a TradeGate backup/);
    expect(() => parseBackup('not json')).toThrow(/not a TradeGate backup/);
  });
  test('names the bad record instead of importing it', () => {
    const b = good();
    (b.trades[0] as unknown as Record<string, unknown>).mode = 'PAPER';
    expect(() => parseBackup(JSON.stringify(b))).toThrow(/trade 1.*mode/);
  });
  test('rejects non-image screenshot data', () => {
    const b = good();
    b.images[0].data = btoa('<svg onload=x>');
    expect(() => parseBackup(JSON.stringify(b))).toThrow(/screenshot 1/);
  });
});

describe('isNewer (restore never overwrites newer data)', () => {
  test.each([
    [undefined, '2026-01-01T00:00:00.000Z', true],
    ['2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', true],
    ['2026-02-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', false],
    ['2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', false],
  ])('local %s vs backup %s → %s', (local, incoming, want) => {
    expect(isNewer(local ? { updated_at: local } : undefined, { updated_at: incoming })).toBe(want);
  });
});

test('only seen alerts older than 90 days are purged from the device', () => {
  const now = Date.parse('2026-12-08T00:00:00.000Z');
  expect(isOldSeenNote({ read_at: '2026-01-02T00:00:00.000Z', created_at: '2026-09-01T00:00:00.000Z' }, now)).toBe(true); // 98 days, seen
  expect(isOldSeenNote({ read_at: null, created_at: '2026-01-01T00:00:00.000Z' }, now)).toBe(false); // never seen: kept
  expect(isOldSeenNote({ read_at: '2026-11-01T00:00:00.000Z', created_at: '2026-10-01T00:00:00.000Z' }, now)).toBe(false); // 68 days
});
