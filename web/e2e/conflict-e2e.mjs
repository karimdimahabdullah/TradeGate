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
  ok(t0 && t0.entry_ticked.length === 10, `${name}: checklist synced (TRADEABLE, 10 ticks)`);
  await p.setOfflineMode(true);
  if (mt5First) ok((await (await post({ login: LOGIN, positions: [entry(posId)] })).json()).open === 1, `${name}: EA filled the entry on the server`);
  await wait(1100); // make sure the local edit's clock differs from the EA write
  await p.keyboard.press('8'); // untick E7 (shown as E8) offline (a local edit)
  await wait(800);
  ok((await pending()) >= 1, `${name}: offline edit queued on the device`);
  if (!mt5First) { await wait(1100); ok((await (await post({ login: LOGIN, positions: [entry(posId)] })).json()).open === 1, `${name}: EA filled the entry on the server`); }
  await p.setOfflineMode(false);
  await syncNow(); await wait(4000); await syncNow(); await wait(3000);
  const s = (await serverTrades()).find((x) => x.id === t0.id);
  ok(s && s.entry_price === 2000.5 && s.lots === 0.4, `${name}: server keeps MT5's entry 2000.5 / 0.4 lots (got ${s?.entry_price} / ${s?.lots}, state ${s?.state})`);
  ok(s && !s.entry_ticked.includes('E7') && s.entry_ticked.length === 9, `${name}: server has your offline untick of E7 (got ${s?.entry_ticked.join(',')})`);
  ok((await pending()) === 0, `${name}: nothing left queued`);
}

try {
  await p.setViewport({ width: 380, height: 900 });
  await scenario('A (edit, then MT5)', false, '9101');
  await scenario('B (MT5, then edit)', true, '9102');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, `crashed: ${e.message}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
