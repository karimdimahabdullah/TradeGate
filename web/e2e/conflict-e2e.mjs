// Offline edit vs MT5 fill (data-safety fix): both orders of events must keep BOTH your edit and MT5's entry.
// A: you untick a rule offline, THEN the EA fills the entry.  B: the EA fills the entry, THEN you untick offline.
// Old behaviour: A lost your edit (409 → hidden conflicts), B silently erased MT5's entry (your later clock won).
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (body) => fetch(`${B}/api/import/mt5`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const nowS = () => Math.floor(Date.now() / 1000);
const LOGIN = '51' + String(Date.now()).slice(-6);
const serverTrades = async () => (await (await fetch(`${B}/api/trades?since=`)).json()).trades;

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
// No live quotes in tests (the feed needs the internet; no quote = no market-price check).
await p.setRequestInterception(true);
p.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 25000 }, ...a);
const btn = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t))?.click(), t);
const radio = (group, v) => p.evaluate((group, v) => [...document.querySelector(`[aria-label="${group}"]`).querySelectorAll('[role=radio]')].find((b) => b.textContent === v).click(), group, v);
const syncNow = () => p.evaluate(() => dispatchEvent(new Event('focus')));
const pending = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('tradegate'); r.onsuccess = () => { const q = r.result.transaction('outbox').objectStore('outbox').count(); q.onsuccess = () => res(q.result); }; }));

async function newChecklist() {
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.ov-b') && !document.querySelector('.ov-b').hidden);
  for (let i = 0; i < 10 && await p.$('.tabs'); i++) { await btn('Delete'); await btn('Delete this trade?'); await wait(400); }
  await btn('Reset');
  await radio('Pair', 'XAUUSD'); await radio('Direction', 'long'); await radio('Mode', 'LIVE');
  if (await p.$('[aria-label="Account"]')) await radio('Account', 'Personal');
  await btn('Start checklist');
  await until(() => document.querySelector('.rules'));
  for (let i = 1; i <= 10; i++) { await p.keyboard.press(String(i % 10)); await wait(120); }
  await wait(2500); // synced: TRADEABLE with all entry rules on the server
  const t = (await serverTrades()).find((x) => x.state === 'TRADEABLE' && !x.deleted_at);
  return t;
}
const entry = (id) => ({ position_id: id, symbol: 'XAUUSD', direction: 'buy', opened_at: nowS() - 30, open_price: 2000.5, sl: 1990.5, tp: 2030.5, lots: 0.4, closed_at: null, close_price: null, profit: null });

async function scenario(name, mt5First, posId) {
  const t0 = await newChecklist();
  ok(t0 && t0.entry_ticked.length === 9, `${name}: checklist synced (TRADEABLE, 9 ticks)`);
  await p.setOfflineMode(true);
  if (mt5First) ok((await (await post({ login: LOGIN, positions: [entry(posId)] })).json()).open === 1, `${name}: EA filled the entry on the server`);
  await wait(1100); // make sure the local edit's clock differs from the EA write
  await p.keyboard.press('7'); // untick E7 offline (a local edit)
  await wait(800);
  ok((await pending()) >= 1, `${name}: offline edit queued on the device`);
  if (!mt5First) { await wait(1100); ok((await (await post({ login: LOGIN, positions: [entry(posId)] })).json()).open === 1, `${name}: EA filled the entry on the server`); }
  await p.setOfflineMode(false);
  await syncNow(); await wait(4000); await syncNow(); await wait(3000);
  const s = (await serverTrades()).find((x) => x.id === t0.id);
  ok(s && s.entry_price === 2000.5 && s.lots === 0.4, `${name}: server keeps MT5's entry 2000.5 / 0.4 lots (got ${s?.entry_price} / ${s?.lots}, state ${s?.state})`);
  ok(s && !s.entry_ticked.includes('E7') && s.entry_ticked.length === 8, `${name}: server has your offline untick of E7 (got ${s?.entry_ticked.join(',')})`);
  ok((await pending()) === 0, `${name}: nothing left queued`);
}

try {
  await p.setViewport({ width: 380, height: 900 });
  await scenario('A (edit, then MT5)', false, '9101');
  await scenario('B (MT5, then edit)', true, '9102');
  // C: the trade of 29 Dec 2026. An unfinished checklist from the day before, MT5 in the trade for 93 minutes, opened by hand with a price $0.59 off.
  const id = crypto.randomUUID(), dayAgo = new Date(Date.now() - 25 * 3_600_000).toISOString();
  await fetch(`${B}/api/trades/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, mode: 'LIVE', pair: 'XAUUSD', direction: 'short', state: 'DRAFT', rules_version: 4, entry_ticked: ['E0'], override: false, broken_rules: [],
    entry_price: null, sl: null, tp: null, risk_pct: 0.7, opened_at: null, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null, notes: null, screenshot_url: null, created_at: dayAgo, updated_at: dayAgo, logged_at: null, deleted_at: null, account_id: null, lots: null }) });
  const sell = { position_id: '9103', symbol: 'XAUUSD', direction: 'sell', opened_at: nowS() - 93 * 60, open_price: 3581.21, sl: 3600, tp: null, lots: 0.01, closed_at: null, close_price: null, profit: null };
  await post({ login: LOGIN, positions: [sell] });
  ok((await serverTrades()).find((x) => x.id === id)?.entry_price == null, 'C: an unfinished day-old checklist is not filled by itself');
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.tabs')); await p.evaluate(() => [...document.querySelectorAll('.tabs button')].find((b) => b.textContent.includes('draft'))?.click());
  await until(() => document.body.innerText.includes('XAUUSD · short'));
  await p.evaluate(() => [...document.querySelectorAll('.sec-h')].find((b) => b.textContent.startsWith('Trade details')).click());
  await until(() => document.body.innerText.includes('MT5 filled this at 3581.21'));
  const box = (i) => p.evaluate((i) => document.querySelectorAll('.grid2 input')[i].value, i);
  ok(await box(0) === '3581.21' && await box(1) === '3600', `C: MT5's price and stop are filled in (${await box(0)} / ${await box(1)})`);
  const input = (await p.$$('.grid2 input'))[0]; await input.click({ clickCount: 3 }); await input.type('3581.8');
  await btn('Open trade'); await wait(400); await btn('Take anyway');
  await until(() => document.body.innerText.includes('Close trade')); await wait(2500);
  await post({ login: LOGIN, positions: [{ ...sell, sl: 3573.32, closed_at: nowS(), close_price: 3517.39, profit: 64.03 }] });
  const done = (await serverTrades()).find((x) => x.id === id);
  ok(done.entry_price === 3581.21 && done.sl === 3600 && done.pnl === 64.03 && done.result_r?.toFixed(2) === '3.40' && done.state === 'CLOSED',
    `C: typed 3581.8, stored MT5's 3581.21, first stop 3600, +3.40R, $64.03 (got ${done.entry_price}, ${done.sl}, ${done.result_r?.toFixed(2)}, ${done.pnl}, ${done.state})`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, `crashed: ${e.message}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
