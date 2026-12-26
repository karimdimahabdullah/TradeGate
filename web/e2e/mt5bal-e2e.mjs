// MT5 live balance on the prop challenge: EA body with balance/equity → status → challenge detail shows it and warns on mismatch.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const LOGIN = '55' + String(Date.now()).slice(-6); // unique per run: dismissed positions of an account count on its challenge
const post = (b) => fetch(B + '/api/import/mt5', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

const CID = crypto.randomUUID();
const now = new Date().toISOString();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 400, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
const ch = { id: CID, name: 'Bal test 5K', firm: 'FTMO', phase: 'Phase 1', start_date: '2026-11-01', rules, txns: [], mt5_login: LOGIN, created_at: now, updated_at: now, deleted_at: null };
ok((await fetch(`${B}/api/challenges/${CID}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ch) })).ok, 'challenge linked to the MT5 login saved');
const PID = String(Date.now());
const r = await post({ login: LOGIN, balance: 5100.5, equity: 5080.25, positions: [
  { position_id: PID, symbol: 'XAUUSD', direction: 'buy', opened_at: 1796000000, open_price: 2000, sl: 1990, tp: 2020, lots: 0.1, closed_at: 1796003600, close_price: 2010, profit: 100.5 },
] });
const rj = await r.json();
ok(r.ok && rj.inbox === 1, `EA post with balance accepted (${JSON.stringify(rj)})`);
ok((await post({ login: LOGIN, balance: 'junk', positions: [] })).ok, 'heartbeat with junk balance still accepted (older/odd EAs never refused)');
const st = await (await fetch(B + '/api/import/status')).json();
ok(st.accounts.find((a) => a.login === LOGIN)?.balance === 5100.5, 'status keeps the last valid balance (junk does not overwrite)');

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
try {
  await p.goto(`${B}/prop?c=${CID}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => document.body.innerText.includes('MT5 balance'), { timeout: 20000 });
  const t = await p.evaluate(() => document.body.innerText);
  ok(t.includes('MT5 balance $5,100.50 · equity $5,080.25 · updated'), 'detail: MT5 balance and equity shown with time');
  ok(t.includes('Differs by +$100.50') && t.includes('1 MT5 trade not logged yet: Trades → MT5 Inbox.'), 'detail: mismatch warning names the unlogged Inbox trade');
  const w = await p.$('.pw:has(.pw-sub span.bad)');
  if (w && OUT) await w.screenshot({ path: `${OUT}/mt5-balance.png` });
  // dismiss it in the Inbox → it still counts on the challenge, so the balance now matches MT5
  await fetch(`${B}/api/import/mt5/${LOGIN}-${PID}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ inbox: 'dismissed', trade_id: null, updated_at: new Date(Date.now() + 5000).toISOString() }) });
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => document.body.innerText.includes('Includes +$100.50 from 1 MT5 trade not in your journal (dismissed or deleted)'), { timeout: 20000 });
  const t2 = await p.evaluate(() => document.body.innerText);
  ok(t2.includes('$5,100.50') && !t2.includes('Differs by'), 'dismissed MT5 trade counts on the challenge: balance $5,100.50 matches MT5, no warning');
  ok(t2.includes('$299.50 to go · pass at $5,400.00'), 'profit target: amount to go and the passing balance');
  ok(/R performance\s*\+0\.00R/.test(t2) || t2.includes('0 trades'), 'R performance / trade count untouched by the dismissed trade');
  const w2 = await p.$('.pw:has(.pw-sub)');
  if (OUT) { const cur = await p.evaluateHandle(() => [...document.querySelectorAll('.pw')].find((x) => x.innerText.startsWith('Current balance'))); await cur.asElement().screenshot({ path: `${OUT}/mt5-untracked.png` }); }
  await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => [...document.querySelectorAll('.pcard')].some((c) => c.innerText.includes('Bal test 5K') && c.innerText.includes('MT5 balance')), { timeout: 20000 });
  const card = await p.evaluateHandle(() => [...document.querySelectorAll('.pcard')].find((c) => c.innerText.includes('Bal test 5K')));
  ok((await card.evaluate((c) => c.innerText)).includes('$5,100.50'), 'list card: MT5 balance shown next to the calculated balance');
  if (OUT) await card.asElement().screenshot({ path: `${OUT}/mt5-card.png` });
  ok((await p.evaluate(() => document.querySelector('.ptable').innerText)).includes('$5,100.50'), 'All accounts table: MT5 balance column');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); }
await browser.close();
// cleanup: delete the test challenge, dismiss the test position (local DB only)
await fetch(`${B}/api/challenges/${CID}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ch, deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
await fetch(`${B}/api/import/mt5/${LOGIN}-${PID}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ inbox: 'dismissed', trade_id: null, updated_at: new Date(Date.now() + 5000).toISOString() }) });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
