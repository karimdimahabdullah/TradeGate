// Inactivity timer: 23 days without a trade on a prop account → the EA heartbeat creates one alert, the dashboard card warns;
// a day later → a new alert replaces it; 30 days → limit passed; a fresh trade → calm again. One row per account.
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2], WEB = process.argv[3];
const d1 = (sql) => execSync(`"${join(WEB, 'node_modules', '.bin', 'wrangler.cmd')}" d1 execute tradegate --local --persist-to "${process.env.PERSIST}" --command "${sql}"`, { cwd: WEB, stdio: 'pipe', shell: true });
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const send = (method, path, body) => fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const CID = crypto.randomUUID(), FID = crypto.randomUUID(), TID = crypto.randomUUID();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 500, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
const account = async (id, name, firm, start) => (await send('PUT', `/api/challenges/${id}`, { id, name, firm, phase: 'Phase 1', start_date: ago(start).slice(0, 10), rules, txns: [], mt5_login: id === CID ? '551' : null, created_at: ago(60), updated_at: ago(60), deleted_at: null })).ok;
ok(await account(CID, 'Gold 5K', 'FundingPips', 60), 'challenge saved');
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
d1("UPDATE notifications SET created_at = '2026-12-01T00:00:00.000Z' WHERE id LIKE 'idle:%'");
ok((await (await fetch(`${B}/api/notifications?recent=1`)).json()).notifications.some((n) => n.kind === 'idle' && n.title === '7 days left to place a trade'), 'a push that arrives late still gets the inactivity alert text');
ok((await idle()).length === 1, 'the next heartbeat the same day does not repeat it');
// the next day (trade moved back a day, 6-hour check due again)
await trade(24.2); d1("DELETE FROM settings WHERE key = 'idle_last'"); await beat();
for (let i = 0; i < 20 && (await idle()).length < 2; i++) await new Promise((r) => setTimeout(r, 250));
const two = await idle();
ok(two.length === 2 && two.find((n) => n.title.startsWith('6 days left'))?.read_at === null && two.find((n) => n.title.startsWith('7 days left'))?.read_at, `next day: a new alert, yesterday's marked seen → ${JSON.stringify(two.map((n) => [n.title, !!n.read_at]))}`);
await trade(4.3); d1("DELETE FROM settings WHERE key = 'idle_last'"); await beat();
for (let i = 0; i < 20 && (await idle()).some((n) => !n.read_at); i++) await new Promise((r) => setTimeout(r, 250));
ok((await idle()).every((n) => n.read_at), 'after a trade no inactivity alert stays unread');
await trade(23.2);
ok(await account(FID, 'FTMO 100K', 'FTMO', 12) && await account(crypto.randomUUID(), 'The5ers 20K High Stakes', 'The5ers', 2), 'two more accounts saved');

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1440, height: 900 });
const show = async (state) => { await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' }); await p.waitForSelector(`.idle-row:first-child.idle-${state}`, { timeout: 20000 }); return p.$eval('.idle', (x) => x.innerText.replace(/\s+/g, ' ')); };
const shot = async (n) => (await p.$('.idle')).screenshot({ path: `${OUT}/idle-${n}.png` });
try {
  const warn = await show('warn');
  ok(warn.includes('23 days') && warn.includes('7 days left') && warn.includes('of 30 · trade by'), `card warns → ${warn}`);
  ok(await p.$$eval('.idle-row .idle-who strong', (x) => x.map((e) => e.textContent).join()) === 'Gold 5K,FTMO 100K,The5ers 20K High Stakes', 'one row per account, most urgent first');
  ok(await p.$eval('.idle', (x) => x.offsetHeight) < 260, 'three accounts stay compact');
  ok(await p.$$eval('.idle-row:first-child .spent', (x) => x.length) === 23, '23 of 30 bars spent');
  const a = await p.$eval('.idle-hms', (x) => x.textContent); await new Promise((r) => setTimeout(r, 1500));
  ok(a !== await p.$eval('.idle-hms', (x) => x.textContent), 'the clock ticks');
  await shot('warn-light');
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot('warn-dark');
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await show('warn'); await shot('warn-phone');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll');
  await p.setViewport({ width: 1440, height: 900 });
  await trade(31); const over = await show('over'); await shot('over-light');
  ok(over.includes('31 days') && over.includes('Limit passed') && over.includes('Check with the firm'), `limit passed → ${over}`);
  await trade(4.3); const fine = await show('ok'); await shot('ok-light');
  ok(fine.includes('4 days') && fine.includes('26 days left'), `new trade resets it → ${fine}`);
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot('ok-dark');
  await p.screenshot({ path: `${OUT}/dashboard-dark.png` });
  // Edit rules → Inactivity limit 14 on the 12-day-old account: it now has 2 days left
  await p.goto(`${B}/prop?edit=${FID}`, { waitUntil: 'networkidle0' });
  const box = await p.waitForSelector('::-p-xpath(//label[contains(., "Inactivity limit")]//input)');
  ok(await box.evaluate((x) => x.value) === '30', 'Edit rules: the limit starts at 30');
  await box.click({ clickCount: 3 }); await box.press('Backspace'); await p.click('::-p-text(Save changes)');
  ok(await p.evaluate(() => document.body.innerText.includes('Inactivity limit must be between 1 and 365 days')), 'an empty limit is refused');
  await box.click(); await box.type('14'); await p.click('::-p-text(Save changes)');
  await p.waitForFunction(() => !location.search.includes('edit='));
  const own = await show('warn'); await shot('own-limit');
  ok(own.includes('2 days left of 14') && await p.$$eval('.idle-row:first-child .idle-bars i', (x) => x.length) === 14, `the row follows its own limit → ${own}`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); }
await browser.close();
