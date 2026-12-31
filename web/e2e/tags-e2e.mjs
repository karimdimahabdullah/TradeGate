// Tags, best/worst point, pre-trade risk check and MT5 Inbox choices in a backup.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (method, path, body) => fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const now = new Date().toISOString(), CID = crypto.randomUUID(), TID = crypto.randomUUID();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 500, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
ok((await send('PUT', `/api/challenges/${CID}`, { id: CID, name: 'Gold 5K', firm: 'FundingPips', phase: 'Phase 1', start_date: '2026-11-01', rules, txns: [], mt5_login: '551', created_at: now, updated_at: now, deleted_at: null })).ok, 'challenge saved');
const o = '2026-12-10T10:00:00.000Z', c = '2026-12-10T12:00:00.000Z';
ok((await send('PUT', `/api/trades/${TID}`, { id: TID, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1, entry_ticked: ['E1'], override: false, broken_rules: [], entry_price: 4000, sl: 3990, tp: 4030, risk_pct: 1,
  opened_at: o, exit_price: 4015, closed_at: c, exit_reason: 'trailed stop', exit_ticked: ['X1'], result_r: 1.5, pnl: 150, notes: null, screenshot_url: null, created_at: o, updated_at: now, logged_at: c, deleted_at: null, account_id: CID, lots: 0.1 })).ok, 'a trade without tag fields (older app) is accepted');
const pos = { position_id: '9001', symbol: 'XAUUSD', direction: 'buy', lots: 0.1, opened_at: Date.parse(o) / 1000, open_price: 4000, sl: 3990, tp: 4030, closed_at: Date.parse(c) / 1000, close_price: 4015, profit: 150 };
const imp = await (await send('POST', '/api/import/mt5', { login: '551', balance: 5150, equity: 5150, ea: '1.23', positions: [{ ...pos, high: 4030, low: 3995 }] })).json();
ok(imp.linked === 1, `position linked → ${JSON.stringify(imp)}`);
await send('POST', '/api/import/mt5', { login: '551', positions: [pos] });
const docs = async () => (await (await fetch(`${B}/api/import/mt5`)).json()).positions;
ok((await docs())[0].high === 4030, 'a resend without prices keeps the stored highest and lowest');
// a server that lost the row: the app's full copy recreates it, a partial one doesn't
const lost = { ...(await docs())[0], id: '551-9002', position_id: '9002', inbox: 'dismissed', trade_id: null };
ok((await send('PUT', '/api/import/mt5/551-9002', { inbox: 'dismissed', trade_id: null, updated_at: now })).status === 404, 'unknown position with only an Inbox choice: 404');
ok((await send('PUT', '/api/import/mt5/551-9002', lost)).ok && (await docs()).some((d) => d.id === '551-9002' && d.inbox === 'dismissed'), 'restored position is stored again with its Inbox choice');

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const text = () => p.evaluate(() => document.body.innerText);
const until = (s) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, s);
const tap = async (x) => { await p.evaluate((x) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(x)).click(), x); await wait(250); };
try {
  // drawer: tag a logged trade once
  await p.setViewport({ width: 1440, height: 1000 });
  await p.goto(`${B}/trades?t=${TID}`, { waitUntil: 'networkidle0' });
  if (!(await p.$('.drawer'))) { await p.waitForSelector('button.sq'); await p.click('button.sq'); }
  await until('Best point');
  ok(/Best point\s*\+3\.00R/.test(await text()) && /Worst point\s*-0\.50R/.test(await text()), 'drawer shows the best point +3.00R and worst −0.50R');
  await tap('Breakout'); await tap('Calm'); await tap('FOMO'); await tap('Late entry');
  await p.screenshot({ path: `${OUT}/drawer-tags.png` });
  await tap('Save tags');
  await until('FOMO, Late entry');
  ok(!(await text()).includes('Save tags'), 'saved tags are part of the read-only record');
  for (let i = 0; i < 40 && !(await (await fetch(`${B}/api/trades`)).json()).trades[0].setup; i++) await wait(250);
  const st = (await (await fetch(`${B}/api/trades`)).json()).trades[0];
  ok(st.setup === 'Breakout' && st.mood === 'Calm' && st.mistakes.join() === 'FOMO,Late entry', 'tags synced to the server');
  // dashboard
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await until('Share of the best point kept');
  const d = await text();
  ok(/Winners: best point → banked\s*\+3\.00R → \+1\.50R/.test(d) && /kept\s*50%/.test(d), 'dashboard: +3.00R offered, +1.50R banked, 50% kept');
  ok(d.includes('Breakout') && d.includes('Late entry'), 'dashboard: results per setup and mistake');
  const row = await p.evaluateHandle(() => document.querySelector('#ex-h').closest('.row2'));
  await row.asElement().screenshot({ path: `${OUT}/dash-light.png` });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await row.asElement().screenshot({ path: `${OUT}/dash-dark.png` });
  // settings
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  const inp = await p.waitForSelector('section[aria-labelledby="tags-h"] input');
  await inp.click(); await p.keyboard.press('End'); await inp.type(', News fade'); await tap('Save tags'); await until('Tags saved.');
  // overlay: risk check + tags before entry, with another position open in MT5 without a checklist ($100 at its stop)
  await send('POST', '/api/import/mt5', { login: '551', positions: [{ ...pos, position_id: '9003', opened_at: Math.floor(Date.now() / 1000) - 3600, closed_at: null, close_price: null, profit: null }] });
  await p.setViewport({ width: 340, height: 700 });
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until('Start checklist'); await tap('Gold 5K'); await tap('Start checklist'); await until('0/10');
  await p.evaluate(() => document.activeElement?.blur()); for (const k of '1234567890') { await p.keyboard.press(k); await wait(120); }
  await p.keyboard.press('Enter'); await until('Take profit'); await wait(200);
  for (const v of ['4000', '3990', '4030', '', '0.1']) { await p.keyboard.type(v); await p.keyboard.press('Tab'); }
  await until('Risk $100.00');
  ok((await text()).includes('+ $100.00 open'), 'risk check counts a position open in MT5 without a checklist');
  ok((await text()).includes("$250.00 left before today's loss limit"), 'risk check: $100 against the $250 left today');
  ok((await text()).includes('News fade'), 'a setup added in Settings is offered');
  await tap('News fade'); await tap('Confident');
  await p.screenshot({ path: `${OUT}/overlay-risk-ok.png`, fullPage: true });
  const lots = (await p.$$('.sec.is-open .grid2 input'))[4];
  await lots.click({ clickCount: 3 }); await lots.type('0.3'); await until('Too much risk');
  ok((await text()).includes('It would fail Gold 5K'), 'risk above the limit: warned');
  await p.screenshot({ path: `${OUT}/overlay-risk-over.png`, fullPage: true });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overlay fits 340px');
  await p.evaluate(() => { const b = (x) => [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith(x)); b('Tired').click(); b('Open trade').click(); }); // tag, then Open at once
  await until('Close trade');
  const openT = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('tradegate'); r.onsuccess = () => { const q = r.result.transaction('trades').objectStore('trades').getAll(); q.onsuccess = () => res(q.result.find((t) => t.state === 'OPEN')); }; }));
  ok(openT?.mood === 'Tired' && openT?.setup === 'News fade', `a tag tapped right before Open is kept → ${openT?.mood}`);
  ok(true, 'the warning does not block opening');
  // backup carries the Inbox choices
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  const file = await p.evaluate(() => new Promise((res) => {
    const make = URL.createObjectURL; URL.createObjectURL = (b) => { if (b.type === 'application/json') void b.text().then(res); return make.call(URL, b); };
    [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Download full backup')).click();
  }));
  const bk = JSON.parse(file);
  ok(bk.mt5.length === 3 && bk.mt5.some((x) => x.inbox === 'dismissed') && bk.tags.setups.includes('News fade'), 'backup holds MT5 Inbox choices and tag lists');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); console.log((await text()).slice(0, 1500)); }
await browser.close();
