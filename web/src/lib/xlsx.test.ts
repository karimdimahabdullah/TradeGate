import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import rulesFile from '../shared/rules.json';
import { validateRuleSet } from '../shared/ruleset';
import { quickTrade, rowToInput } from './backtest';
import { readXlsx, serialToText } from './xlsx';

// fixtures/backtest-filled.xlsx = tools/backtest-log.py's template filled by openpyxl, the way an AI would fill it:
// real date-times and text dates, numbers, an empty tp, the formula column untouched, one invalid row (row 5).
const file = readFileSync(new URL('./fixtures/backtest-filled.xlsx', import.meta.url));
const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);

describe('Excel (.xlsx) backtest import', () => {
  const rs = validateRuleSet(rulesFile);
  test('reads the Trades sheet: 4 filled rows, the 496 empty template rows are skipped', async () => {
    const rows = await readXlsx(buf, ['result_r']);
    expect(rows.map((r) => r._row)).toEqual(['2', '3', '4', '5']);
    expect(rows[0]).toMatchObject({ pair: 'XAUUSD', direction: 'short', opened_at: '2026-12-14 23:31', entry: '3656.51', tp: '', closed_at: '2026-12-15 00:13', exit_reason: 'SL hit' });
    expect(rows[0].notes).toBe('Stopped at the initial stop & no trail <ok>'); // XML entities decoded
    expect(rows[1].opened_at).toBe('2026-12-08 09:00'); // a text date passes through
  });
  test('valid rows import with TradeGate R; the bad row lists its problems', async () => {
    const rows = await readXlsx(buf, ['result_r']);
    const res = rows.map((r) => rowToInput(r, rs));
    expect(res.slice(0, 3).map((r) => r.errors)).toEqual([[], [], []]);
    expect(res[3].errors.join(' ')).toMatch(/direction/);
    expect(res[3].errors.join(' ')).toMatch(/before opened_at/);
    const t = res.slice(0, 3).map((r, i) => quickTrade(r.input!, rs, `t${i}`, '2026-12-15T00:00:00.000Z'));
    expect(t.map((x) => x.result_r?.toFixed(2))).toEqual(['-1.00', '1.50', '2.00']);
    expect(t[2].broken_rules).toEqual(['E7', 'X4']); // the file says E7, the number shown since rules v4
  });
  test('not a spreadsheet → a clear error', async () => {
    await expect(readXlsx(new TextEncoder().encode('pair,direction\n').buffer as ArrayBuffer)).rejects.toThrow(/xlsx/);
  });
  test('Excel serial dates, both date systems', () => {
    expect(serialToText(46370.979861111)).toBe('2026-12-14 23:31');
    expect(serialToText(46370.979861111 - 1462, true)).toBe('2026-12-14 23:31');
  });
});
