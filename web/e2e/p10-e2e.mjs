// Phase 10: MT5 import — EA-shaped posts → entry fill, auto close (you mark + log), Inbox (log / SL needed / dismiss), prop mapping.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }
const post = (body) => fetch(`${B}/api/import/mt5`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const nowS = () => Math.floor(Date.now() / 1000);
const LOGIN = '50' + String(Date.now()).slice(-6);
const trades = async () => (await (await fetch(`${B}/api/trades?since=`)).json()).trades;

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const text = () => p.evaluate(() => document.body.innerText);
const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 25000 }, ...a);
const btn = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t))?.click(), t);
const radio = (group, v) => p.evaluate((group, v) => [...document.querySelector(`[aria-label="${group}"]`).querySelectorAll('[role=radio]')].find((b) => b.textContent === v).click(), group, v);
const syncNow = () => p.evaluate(() => dispatchEvent(new Event('focus')));
const rowClick = (ticket, label) => p.evaluate((ticket, label) => [...[...document.querySelectorAll('.mt5-row')].find((r) => r.textContent.includes(`#${ticket}`)).querySelectorAll('button')].find((b) => b.textContent === label).click(), ticket, label);

try {
  ok((await post({ login: 'abc', positions: [] })).status === 400, 'API: bad login → 400');
  ok((await post({ login: LOGIN, positions: [{ position_id: '1', symbol: 'XAUUSD', direction: 'up', opened_at: nowS(), open_price: 1, lots: 1 }] })).status === 400, 'API: bad direction → 400');

  // ---- 1. checklist first, then the MT5 entry fills it ----
  await p.setViewport({ width: 380, height: 900 });
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.ov-b') && !document.querySelector('.ov-b').hidden);
  for (let i = 0; i < 10 && await p.$('.tabs'); i++) { await btn('Delete'); await btn('Delete this trade?'); await wait(400); }
  await btn('Reset');
  await radio('Pair', 'XAUUSD'); await radio('Direction', 'long'); await radio('Mode', 'LIVE');
  if (await p.$('[aria-label="Account"]')) await radio('Account', 'Personal');
  await btn('Start checklist');
  await until(() => document.querySelector('.rules'));
  for (let i = 1; i <= 10; i++) { await p.keyboard.press(String(i % 10)); await wait(120); }
  await wait(2500);
  const T0 = nowS() - 60;
  const pos = { position_id: '9001', symbol: 'XAUUSD.m', direction: 'buy', opened_at: T0, open_price: 2000.5, sl: 1990.5, tp: 2030.5, lots: 0.4, closed_at: null, close_price: null, profit: null };
  let r = await (await post({ login: LOGIN, positions: [pos] })).json();
  ok(r.ok && r.open === 1, `EA entry accepted (${JSON.stringify(r)})`);
  await syncNow();
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Exit rules'));
  ok((await text()).includes('2000.5 / SL 1990.5 / TP 2030.5'), 'entry filled from MT5: checklist trade OPEN at 2000.5 / SL 1990.5 / TP 2030.5');

  // ---- 2. MT5 closes it → closed automatically → you mark exit rules and log ----
  r = await (await post({ login: LOGIN, positions: [{ ...pos, closed_at: nowS(), close_price: 2015.25, profit: 584.6 }] })).json();
  ok(r.linked === 1, 'EA close linked to the checklist trade');
  await syncNow();
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Log') && document.body.innerText.includes('Mark the exit rules, then log'));
  const closedRow = (await trades()).find((t) => t.state === 'CLOSED' && t.pnl === 584.6);
  ok(closedRow && closedRow.exit_price === 2015.25 && closedRow.lots === 0.4, 'server closed it with MT5 exit 2015.25, net $584.60, 0.4 lots');
  await btn('Log trade');
  await until(() => document.body.innerText.includes('mark at least one exit rule') || document.body.innerText.includes('pick an exit reason'));
  ok(true, 'Log needs your exit-rule marks first');
  await p.evaluate(() => [...document.querySelectorAll('.xrule [role=radio]')].find((b) => b.textContent === 'Followed').click());
  if (await p.$('[aria-label="Exit reason"]')) await radio('Exit reason', 'manual structure break');
  await p.screenshot({ path: `${OUT}/p10-overlay-log.png` });
  await btn('Log trade');
  await wait(2500);
  const done = (await trades()).find((t) => t.state === 'LOGGED' && t.pnl === 584.6);
  ok(done && done.exit_ticked.includes('X1') && done.exit_price === 2015.25, 'logged with your X1 mark and MT5 exit/P&L');

  // ---- 3. history without a checklist → Inbox ----
  const H = nowS() - 30 * 86400;
  await post({ login: LOGIN, positions: [
    { position_id: '8001', symbol: 'USDJPY', direction: 'sell', opened_at: H, open_price: 151.2, sl: 151.7, tp: 150.2, lots: 1, closed_at: H + 3600, close_price: 150.2, profit: 990 },
    { position_id: '8002', symbol: 'EURUSDm', direction: 'buy', opened_at: H + 7200, open_price: 1.08, sl: 0, tp: 0, lots: 0.5, closed_at: H + 9000, close_price: 1.079, profit: -55 },
    { position_id: '8003', symbol: 'GOLD', direction: 'buy', opened_at: H + 9000, open_price: 1990, sl: 1980, tp: 0, lots: 0.1, closed_at: H + 9900, close_price: 1985, profit: -50 },
  ] });
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelectorAll('.mt5-row').length >= 3);
  const inboxText = await p.$eval('.mt5-inbox', (e) => e.textContent);
  ok(inboxText.includes('USDJPY') && inboxText.includes('EURUSD') && inboxText.includes('#8003'), 'Inbox lists unmatched MT5 positions (GOLD → XAUUSD, EURUSDm → EURUSD)');
  await p.screenshot({ path: `${OUT}/p10-inbox.png`, fullPage: true });
  await rowClick('8001', 'Log as no checklist');
  await until(() => ![...document.querySelectorAll('.mt5-row')].some((r) => r.textContent.includes('#8001')));
  await wait(2500);
  const jpy = (await trades()).find((t) => t.notes?.includes('position 8001'));
  ok(jpy && jpy.state === 'LOGGED' && jpy.result_r === 2 && jpy.broken_rules.length === 10 && jpy.pnl === 990, 'logged as no checklist: +2R, $990, all 10 entry rules broken');
  await rowClick('8002', 'Log as no checklist');
  await until(() => document.body.innerText.includes('Enter your initial stop loss'));
  ok(true, 'no SL in MT5 → asks for the SL before logging');
  await btn('Dismiss all'); await btn('Dismiss all 2?');
  await until(() => !document.querySelector('.mt5-inbox'));
  ok(true, 'Dismiss all empties the Inbox');

  // ---- 4. prop account mapping by MT5 account number ----
  const CID = crypto.randomUUID();
  const PL = '77' + String(Date.now()).slice(-6);
  await fetch(`${B}/api/challenges/${CID}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    id: CID, name: 'MT5 mapped 100K', firm: 'FTMO', phase: 'Phase 1', start_date: '2026-01-01', mt5_login: PL, txns: [],
    rules: { start_balance: 100000, max_dd: 10000, dd_type: 'static', lock_level: null, daily_loss: 5000, profit_target: 10000, min_days: 4, consistency_pct: null, day_boundary: 'prague' },
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null }) });
  r = await (await post({ login: PL, positions: [{ position_id: '7001', symbol: 'XAUUSD', direction: 'sell', opened_at: H, open_price: 2000, sl: 2010, tp: 0, lots: 1, closed_at: H + 600, close_price: 1990, profit: 1000 }] })).json();
  ok(r.account === 'challenge', "EA post from the challenge's MT5 account is recognised");
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await until(() => [...document.querySelectorAll('.mt5-row')].some((r) => r.textContent.includes('#7001')));
  await rowClick('7001', 'Log as no checklist');
  await wait(2500);
  ok((await trades()).some((t) => t.notes?.includes('position 7001') && t.account_id === CID), 'trade from that MT5 account is logged on the prop challenge');

  // ---- 5. Settings card, $5,000 size, downloads ----
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  await until(() => document.body.innerText.includes('MT5 auto-import'));
  ok((await text()).includes('Not switched on yet'), 'Settings: MT5 card shows it is not switched on (no service token locally)');
  await p.evaluate(() => document.querySelector('#mt5p-h').scrollIntoView());
  await p.screenshot({ path: `${OUT}/p10-settings.png` });
  await p.goto(`${B}/prop?new`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.ppreset'));
  ok(await p.evaluate(() => [...document.querySelectorAll('.ppreset select')].some((s) => [...s.options].some((o) => o.value === '5000'))), 'prop challenge sizes include $5,000');
  const ex5 = await fetch(`${B}/TradeGateSync.ex5`);
  const bytes = new Uint8Array(await ex5.arrayBuffer());
  ok(ex5.ok && bytes.length > 10000, `EA download served (${bytes.length} bytes)`);
  ok((await (await fetch(`${B}/TradeGateSync.mq5`)).text()).includes('TradeGateSync'), 'EA source download served');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  fail++; console.log('FAIL exception', e.message);
  await p.screenshot({ path: `${OUT}/p10-fail.png`, fullPage: true });
}
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
