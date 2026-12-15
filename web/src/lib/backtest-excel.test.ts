// The Excel backtest log (TradeGate-backtest-log.xlsx) saved as "CSV UTF-8" must import as-is: BOM, CRLF, quoted fields, the extra result_r column.
import { describe, expect, test } from 'vitest';
import rulesFile from '../shared/rules.json';
import { validateRuleSet } from '../shared/ruleset';
import { parseCsv, quickTrade, rowToInput } from './backtest';

const csv = '\ufeffpair,direction,opened_at,entry,sl,tp,risk_pct,closed_at,exit_price,exit_reason,broken_rules,notes,result_r\r\n'
  + 'XAUUSD,short,2026-12-14 23:31,3656.51,3667.84,,1,2026-12-15 00:13,3667.84,SL hit,,"Stopped at the initial stop, no trail",-1.00R\r\n'
  + 'XAUUSD,long,2026-12-08 09:00,"4,120.50",4110.5,,1,2026-12-08 15:00,4135.5,trailed stop,X1,Trailed,+1.50R\r\n'
  + 'EURUSD,long,2026-12-09 09:00,1.0850,1.0830,1.0890,0.5,2026-12-09 12:00,1.089,TP hit,E7;X4,,+2.00R\r\n';

describe('Excel backtest log → import', () => {
  const rs = validateRuleSet(rulesFile);
  test('every row is valid and R is computed by TradeGate', () => {
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(3);
    const res = rows.map((r) => rowToInput(r, rs));
    expect(res.map((r) => r.errors)).toEqual([[], [], []]);
    const t = res.map((r, i) => quickTrade(r.input!, rs, `t${i}`, '2026-12-15T00:00:00.000Z'));
    expect(t.map((x) => x.result_r?.toFixed(2))).toEqual(['-1.00', '1.50', '2.00']);
    expect(t.map((x) => x.mode)).toEqual(['BACKTEST', 'BACKTEST', 'BACKTEST']);
    expect(t[0].tp).toBeNull();
    expect(t[1].entry_price).toBe(4120.5);
    expect(t[2].broken_rules).toEqual(['E7', 'X4']);
  });
});
