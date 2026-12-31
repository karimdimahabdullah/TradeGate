// Four prop accounts, one in each state (healthy, low buffer, passed, failed), each from one logged LIVE trade.
const B = 'http://127.0.0.1:8788', J = { 'content-type': 'application/json' };
const now = new Date().toISOString(), day = (n, h) => `${new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)}T${h}:00:00.000Z`;
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: null, profit_target: 400, min_days: 1, consistency_pct: null, day_boundary: 'utc' };
let ok = 0;
for (const [name, firm, pnl] of [['Healthy 5K', 'FundingPips', 230], ['Low buffer 100K', 'FTMO', -6600], ['Passed 5K', 'The5ers', 450], ['Failed 5K', 'FundedNext', -520]]) {
  const r100 = name.endsWith('100K') ? { ...rules, start_balance: 100000, max_dd: 10000, profit_target: 8000 } : rules; // long figures must fit too
  const id = crypto.randomUUID(), t = crypto.randomUUID();
  const put = (path, body) => fetch(B + path, { method: 'PUT', headers: J, body: JSON.stringify(body) });
  const c = await put(`/api/challenges/${id}`, { id, name, firm, phase: 'Phase 1', start_date: day(20, '00').slice(0, 10), rules: r100, txns: [], mt5_login: null, created_at: day(20, '08'), updated_at: now, deleted_at: null });
  const r = await put(`/api/trades/${t}`, { id: t, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1, entry_ticked: [], override: false, broken_rules: [], entry_price: 2000, sl: 1990, tp: null, risk_pct: 1, lots: 0.1,
    opened_at: day(10, '09'), exit_price: 2000 + pnl / 10, closed_at: day(10, '12'), exit_reason: 'trailed stop', exit_ticked: [], result_r: pnl / 100, pnl, notes: null, screenshot_url: null, created_at: day(10, '08'), updated_at: now, logged_at: day(10, '13'), deleted_at: null, account_id: id });
  if (c.ok && r.ok) ok++; else console.log(c.status, r.status, await r.text());
}
console.log(`seeded ${ok}/4 prop accounts`);
