// Inactivity timer: 23 days without a trade on a prop account → the EA heartbeat creates one alert, the dashboard card warns;
// 30 days → limit passed; a fresh trade → calm again. Screenshots in light, dark and phone.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const send = (method, path, body) => fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const CID = crypto.randomUUID(), TID = crypto.randomUUID();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 500, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
ok((await send('PUT', `/api/challenges/${CID}`, { id: CID, name: 'Gold 5K', firm: 'FundingPips', phase: 'Phase 1', start_date: ago(60).slice(0, 10), rules, txns: [], mt5_login: '551', created_at: ago(60), updated_at: ago(60), deleted_at: null })).ok, 'challenge saved');
const trade = async (days) => (await send('PUT', `/api/trades/${TID}`, {
  id: TID, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1, entry_ticked: ['E1'], override: false, broken_rules: [], entry_price: 4000, sl: 3990, tp: 4030, risk_pct: 1,
  opened_at: ago(days), exit_price: 4010, closed_at: ago(days - 0.01), exit_reason: 'TP hit', exit_ticked: ['X1'], result_r: 1, pnl: 50, notes: null, screenshot_url: null,
  created_at: ago(days), updated_at: new Date().toISOString(), logged_at: ago(days - 0.02), deleted_at: null, account_id: CID, lots: 0.1,
})).ok;
ok(await trade(23.2), 'trade from 23 days ago saved');
const beat = () => send('POST', '/api/import/mt5', { login: '551', balance: 5050, equity: 5050, positions: [] });
const idle = async () => (await (await fetch(`${B}/api/notifications`)).json()).notifications.filter((n) => n.kind === 'idle');
ok((await beat()).ok, 'EA heartbeat accepted');
for (let i = 0; i < 20 && !(await idle()).length; i++) await new Promise((r) => setTimeout(r, 250));
ok((await idle())[0]?.title === '7 days left to place a trade', `heartbeat created the alert → ${JSON.stringify((await idle()).map((n) => [n.title, n.body]))}`);
await beat();
ok((await idle()).length === 1, 'the next heartbeat does not repeat it');

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1440, height: 900 });
const show = async (state) => { await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' }); await p.waitForSelector(`.idle.${state}`, { timeout: 20000 }); return p.$eval('.idle', (x) => x.innerText.replace(/\s+/g, ' ')); };
const shot = async (n) => (await p.$('.idle')).screenshot({ path: `${OUT}/idle-${n}.png` });
try {
  const warn = await show('warn');
  ok(warn.includes('23 days') && warn.includes('7 days left') && warn.includes('Place a trade on Gold 5K by'), `card warns → ${warn}`);
  ok(await p.$$eval('.idle-bars .spent', (x) => x.length) === 23, '23 of 30 gold bars spent');
  const a = await p.$eval('.idle-hms', (x) => x.textContent); await new Promise((r) => setTimeout(r, 1500));
  ok(a !== await p.$eval('.idle-hms', (x) => x.textContent), 'the clock ticks');
  await shot('warn-light');
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot('warn-dark');
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await show('warn'); await shot('warn-phone');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll');
  await p.setViewport({ width: 1440, height: 900 });
  await trade(31); const over = await show('over'); await shot('over-light');
  ok(over.includes('31 days') && over.includes('Limit passed') && over.includes('may already be suspended'), `limit passed → ${over}`);
  await trade(4.3); const fine = await show('ok'); await shot('ok-light');
  ok(fine.includes('4 days') && fine.includes('26 days left') && !fine.includes('may suspend it'), `new trade resets it → ${fine}`);
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot('ok-dark');
  await p.screenshot({ path: `${OUT}/dashboard-dark.png` });
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); }
await browser.close();
