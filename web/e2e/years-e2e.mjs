// Long-term load test on a THROWAWAY local DB: ~10 years of dummy trading, then time the pages and the EA import.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const TRADES = Number(process.env.TRADES ?? 3000), POSITIONS = Number(process.env.POSITIONS ?? 6000);
const J = { 'content-type': 'application/json' };
const pairs = ['XAUUSD', 'USDJPY', 'EURUSD', 'BTCUSD'];
const t0 = Date.UTC(2017, 0, 2);
const span = Date.UTC(2026, 11, 1) - t0;
const log = (m) => console.log(m);

// 1. logged trades (as if logged over 10 years)
let s = Date.now();
const batch = [];
for (let i = 0; i < TRADES; i++) {
  const at = new Date(t0 + (span * i) / TRADES).toISOString();
  const r = Math.round((Math.random() * 5 - 1.5) * 100) / 100;
  const tr = { id: crypto.randomUUID(), mode: i % 5 === 0 ? 'BACKTEST' : 'LIVE', pair: pairs[i % 4], direction: i % 2 ? 'long' : 'short', state: 'LOGGED', rules_version: 1,
    entry_ticked: [], override: true, broken_rules: ['E1'], entry_price: 100, sl: i % 2 ? 99 : 101, tp: null, risk_pct: 1, opened_at: at, exit_price: 100 + (i % 2 ? r : -r), closed_at: at,
    exit_reason: 'TP hit', exit_ticked: [], result_r: r, pnl: r * 50, notes: `dummy ${i}`, screenshot_url: null, created_at: at, updated_at: at, logged_at: at, deleted_at: null, account_id: null, lots: 0.1 };
  batch.push(fetch(`${B}/api/trades/${tr.id}`, { method: 'PUT', headers: J, body: JSON.stringify(tr) }).then((x) => x.ok));
  if (batch.length >= 25) { const ok = await Promise.all(batch.splice(0)); if (ok.includes(false)) throw new Error('trade PUT failed'); }
}
await Promise.all(batch);
log(`seeded ${TRADES} logged trades in ${((Date.now() - s) / 1000).toFixed(1)} s`);

// 2. MT5 history: POSITIONS closed positions for one account, sent like the EA (100 per request here)
const LOGIN = '9' + String(Date.now()).slice(-7);
s = Date.now();
for (let i = 0; i < POSITIONS; i += 100) {
  const positions = [];
  for (let k = i; k < Math.min(i + 100, POSITIONS); k++) {
    const open = Math.floor((t0 + (span * k) / POSITIONS) / 1000);
    positions.push({ position_id: String(100000 + k), symbol: pairs[k % 4], direction: k % 2 ? 'buy' : 'sell', opened_at: open, open_price: 100, sl: 99, tp: 0, lots: 0.1, closed_at: open + 3600, close_price: 100.5, profit: (k % 3) - 1 });
  }
  const r = await fetch(`${B}/api/import/mt5`, { method: 'POST', headers: J, body: JSON.stringify({ login: LOGIN, balance: 5000, equity: 5000, positions }) });
  if (!r.ok) throw new Error(`import ${r.status} ${await r.text()}`);
}
log(`seeded ${POSITIONS} MT5 positions in ${((Date.now() - s) / 1000).toFixed(1)} s`);

// 3. EA heartbeat and a single-position post with the big history in place (runs every minute in real life)
const time = async (f) => { const a = performance.now(); await f(); return Math.round(performance.now() - a); };
const beats = [];
for (let i = 0; i < 5; i++) beats.push(await time(() => fetch(`${B}/api/import/mt5`, { method: 'POST', headers: J, body: JSON.stringify({ login: LOGIN, balance: 5000, equity: 5000, positions: [] }) })));
log(`EA heartbeat with ${TRADES} trades in the DB: ${beats.join(', ')} ms`);
const one = await time(() => fetch(`${B}/api/import/mt5`, { method: 'POST', headers: J, body: JSON.stringify({ login: LOGIN, balance: 5000, equity: 5000, positions: [{ position_id: '1', symbol: 'XAUUSD', direction: 'buy', opened_at: Math.floor(Date.now() / 1000) - 60, open_price: 2000, sl: 1990, tp: 0, lots: 0.1, closed_at: null, close_price: null, profit: null }] }) }));
log(`EA new-entry post (matches against all trades): ${one} ms`);

// 4. browser: first sync of everything on a new device, then page loads
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
s = Date.now();
await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
await p.waitForFunction((n) => { const m = document.body.innerText.match(/(\d+) live trades, newest first/); return m && Number(m[1]) >= n; }, { timeout: 180000 }, Math.floor(TRADES * 0.8) - 5);
log(`new device: full first sync + Trades page ready in ${((Date.now() - s) / 1000).toFixed(1)} s`);
for (const path of ['/trades', '/dashboard', '/journal', '/prop', '/settings', '/overlay']) {
  const a = Date.now();
  await p.goto(`${B}${path}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => document.querySelector('h1, .ov-b, .rules, .tabs'), { timeout: 60000 });
  const heap = await p.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null));
  log(`${path.padEnd(11)} loaded in ${Date.now() - a} ms · JS heap ${heap} MB`);
}
const a = Date.now();
await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
await p.click('.log tbody tr');
await p.waitForSelector('.drawer');
log(`open a trade in the log: ${Date.now() - a} ms (incl. page load)`);
log(`page errors: ${errors.length ? errors.join(' | ') : 'none'}`);
await browser.close();
