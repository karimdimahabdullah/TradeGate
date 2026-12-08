// ui-e2e setup on an EMPTY local DB: one OPEN XAUUSD LIVE trade "from another client" (ui-e2e deletes it first).
const B = 'http://127.0.0.1:8788';
const now = new Date().toISOString();
const t = { id: crypto.randomUUID(), mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'OPEN', rules_version: 1,
  entry_ticked: ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'], override: false, broken_rules: [], entry_price: 2000, sl: 1990, tp: 2030, risk_pct: 1,
  opened_at: now, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null, notes: null, screenshot_url: null,
  created_at: now, updated_at: now, logged_at: null, deleted_at: null };
const r = await fetch(`${B}/api/trades/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) });
console.log('preseed open trade', r.status);
if (!r.ok) process.exitCode = 1;
