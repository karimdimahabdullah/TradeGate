// Promises: locked on the server, enforced in the overlay and Settings, shown on the badge.
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2], WEB = process.argv[3];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (path, method, body) => fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = async (path) => (await fetch(B + path)).json();
const list = async () => (await get('/api/promises')).promises;
/** Straight into the throwaway test database: the app itself has no way to remove or age a promise. */
const sql = (q) => execFileSync(process.execPath, [`${WEB}/node_modules/wrangler/bin/wrangler.js`, 'd1', 'execute', 'tradegate', '--local', '--persist-to', process.env.PERSIST, '--command', q], { cwd: WEB, stdio: 'pipe' });
const inMonths = (n) => { const d = new Date(); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString(); };
const promise = (doc, over = {}) => ({ id: crypto.randomUUID(), doc, length: '6m', expect: inMonths(6), ...over });
const gold = { kind: 'pairs', pairs: ['XAUUSD'] };

// ---- server ----
await send('/api/settings/pairs', 'PUT', { value: ['XAUUSD', 'EURUSD'] });
let r = await send('/api/promises', 'POST', promise(gold, { expect: new Date(Date.parse(inMonths(6)) + 3_600_000).toISOString() }));
ok(r.status === 400 && /clock/.test((await r.json()).error), 'an end date that differs from the one shown is refused');
r = await send('/api/promises', 'POST', promise({ kind: 'own', text: 'make $500' }));
ok(r.status === 400, 'a money target is refused by the server');
r = await send('/api/promises', 'POST', promise({ kind: 'hours', days: [6], from: '08:00', to: '17:00' }));
ok(r.status === 400 && /closed/.test((await r.json()).error), 'hours when the market is always closed are refused');
const first = promise(gold);
r = await send('/api/promises', 'POST', first);
ok(r.ok, `gold promise locked ${r.ok ? '' : await r.text()}`);
r = await send('/api/promises', 'POST', first);
ok(r.ok && (await list()).length === 1, 'the same press sent again adds nothing');
r = await send('/api/promises', 'POST', { ...first, doc: { kind: 'pairs', pairs: ['XAUUSD', 'EURUSD'] } });
ok(r.status === 409 && ((j) => /first try did get through.*Trade only XAUUSD/.test(j.error) && j.code === 'used')(await r.json()), 'changed after a lost answer: it says what is really locked');
r = await send('/api/promises', 'POST', promise({ kind: 'pairs', pairs: ['EURUSD'] }));
ok(r.status === 409, 'a second pairs promise is refused');
const before = JSON.stringify(await list());
for (const m of ['PUT', 'DELETE', 'PATCH']) for (const path of ['/api/promises', `/api/promises/${first.id}`]) await send(path, m, { ...first, doc: { kind: 'rules' } });
ok(JSON.stringify(await list()) === before, 'no request changes or removes it');
r = await send('/api/settings/pairs', 'PUT', { value: ['XAUUSD', 'EURUSD', 'GBPUSD'] });
ok(r.ok, 'any pair can still be added (for backtests)');
await send('/api/settings/pairs', 'PUT', { value: ['XAUUSD', 'EURUSD'] });
for (let i = 0; i < 9; i++) await send('/api/promises', 'POST', promise({ kind: 'own', text: `Reminder ${i}` }));
r = await send('/api/promises', 'POST', promise({ kind: 'own', text: 'One more' }));
ok(r.status === 409 && (await list()).length === 10, 'at most 10 at once');

// ---- blocking in the app ----
sql("DELETE FROM promises WHERE kind = 'own'");
const browser = await puppeteer.launch({ executablePath: process.env.E2E_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const text = () => p.evaluate(() => document.body.innerText);
const until = (s) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, s);
const pick = (group, name) => p.evaluate((g, n) => [...document.querySelectorAll(`[role=radiogroup][aria-label="${g}"] button`)].find((b) => b.textContent === n).click(), group, name);
const press = (name) => p.evaluate((n) => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(n)).click(), name);
const trades = async () => (await get('/api/trades')).trades.filter((t) => !t.deleted_at);
const STOP = 'Your probabilistic target stopped this: Trade only XAUUSD';
const summary = () => p.$eval('.sec-h .sec-s', (e) => e.textContent);
const synced = async (f) => { for (let i = 0; i < 40; i++) { const t = await trades(); if (f(t)) return t; await sleep(250); } return trades(); };
try {
  await p.setViewport({ width: 340, height: 700 });
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' }); await until('Start checklist');
  await p.waitForSelector('.pb-seal');
  ok(!(await p.$('.pb-pill')), 'the overlay shows the seal, not the pill');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the header fits 340 px');
  ok(!!(await p.$('[aria-label="Pair"] button:nth-child(2) .seg-lock')), 'EURUSD shows a lock');
  await p.screenshot({ path: `${OUT}/overlay-seal.png` });
  await pick('Pair', 'EURUSD'); await until(STOP);
  ok(!!(await p.$('.pb-ov .is-flash [role=alert]')), 'the card opens and flashes');
  ok((await summary()).startsWith('XAUUSD'), 'the pair stays on gold');
  await sleep(400); await p.screenshot({ path: `${OUT}/overlay-flash.png` });
  await sleep(6500);
  ok(!(await p.$('.pb-ov')), 'the card is gone again after 6 seconds');

  await pick('Mode', 'BACKTEST'); await pick('Pair', 'EURUSD'); await press('Start checklist');
  let t = await synced((x) => x.length === 1);
  ok(t.length === 1 && t[0].pair === 'EURUSD' && t[0].mode === 'BACKTEST', 'a EURUSD backtest starts');
  await p.evaluate(() => document.querySelector('.sec-h').click()); await sleep(200);
  await pick('Mode', 'LIVE'); await until(STOP); await sleep(1200);
  ok((await trades())[0].mode === 'BACKTEST', 'it cannot be switched to live');
  await press('+ New'); await sleep(300); await pick('Mode', 'LIVE'); await sleep(200);
  ok((await summary()).startsWith('XAUUSD'), 'a new live checklist falls back to gold');
  await press('Start checklist');
  t = await synced((x) => x.length === 2);
  ok(t.some((x) => x.pair === 'XAUUSD' && x.mode === 'LIVE'), 'a live gold checklist starts');
  await p.evaluate(() => document.querySelector('.sec-h').click()); await sleep(200);
  await pick('Pair', 'EURUSD'); await until(STOP); await sleep(1200);
  ok((await trades()).filter((x) => x.pair === 'EURUSD').length === 1, 'a gold checklist cannot move to EURUSD');

  // offline: a fresh setup still blocks from this device's copy
  await p.setOfflineMode(true); await sleep(6000);
  await press('+ New'); await sleep(200); await pick('Pair', 'EURUSD'); await until(STOP);
  ok(true, 'it blocks offline too');
  await p.setOfflineMode(false);

  // ends while the overlay stays open
  const ends = Date.now() + 20_000;
  sql(`UPDATE promises SET ends_at = '${new Date(ends).toISOString()}'`);
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' }); await until('+ New');
  await press('+ New'); await sleep(200); await pick('Pair', 'EURUSD'); await until(STOP);
  await sleep(Math.max(0, ends - Date.now()) + 500);
  await pick('Pair', 'EURUSD'); await sleep(200); await press('Start checklist');
  t = await synced((x) => x.length === 3);
  ok(t.filter((x) => x.pair === 'EURUSD' && x.mode === 'LIVE').length === 1, 'once it has ended, EURUSD starts without a reload');

  // a rules promise: no "Take anyway", unless MT5 already holds the trade
  sql("DELETE FROM promises");
  await send('/api/promises', 'POST', promise({ kind: 'rules' }));
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until('Enter only when every entry rule is ticked').catch(() => {});
  await press('+ New'); await sleep(200); await pick('Pair', 'XAUUSD'); await press('Start checklist');
  t = await synced((x) => x.length === 4);
  const mine = t.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const openIt = async () => {
    await p.evaluate(() => [...document.querySelectorAll('.sec-h')].find((b) => b.textContent.includes('Trade details')).click()); await sleep(200);
    const boxes = await p.$$('.sec-b .grid2 input');
    for (const [i, v] of [[0, '2000'], [1, '1990']]) { await boxes[i].click({ clickCount: 3 }); await boxes[i].type(v); }
    await press('Open trade');
  };
  await openIt(); await until('Your probabilistic target stopped this: Enter only when');
  ok(/Not ticked: E1, E2/.test(await text()), 'it says which rules are missing');
  ok(!(await text()).includes('Take anyway'), '"Take anyway" is not offered');
  // a backtest that was opened, stepped back and switched to live is held to the promise like any other
  await press('+ New'); await sleep(200); await pick('Mode', 'BACKTEST'); await press('Start checklist'); await synced((x) => x.length === 5);
  await openIt(); await until('Take anyway'); await press('Take anyway'); await synced((x) => x.some((y) => y.mode === 'BACKTEST' && y.state === 'OPEN'));
  await p.evaluate(() => [...document.querySelectorAll('.sec-h')].find((b) => b.textContent.includes('Trade details')).click()); await sleep(200); await press('Edit details'); await sleep(400);
  await p.evaluate(() => document.querySelector('.sec-h').click()); await sleep(200); await pick('Mode', 'LIVE'); await until('keeps its mode while a target runs'); await sleep(1200);
  ok((await trades()).filter((x) => x.mode === 'BACKTEST' && x.opened_at).length === 1, 'an opened backtest cannot be turned into a live trade');
  // the same position in MT5, linked to this checklist: it was really taken
  const doc = { login: '1', position_id: '77', symbol: 'XAUUSD', direction: 'long', opened_at: new Date().toISOString(), open_price: 2000, sl: null, tp: null, lots: 1, closed_at: null, close_price: null, profit: null, pair: 'XAUUSD' };
  const at = new Date().toISOString();
  sql(`INSERT INTO mt5_positions (id, doc, trade_id, inbox, created_at, updated_at, synced_at) VALUES ('1-77', '${JSON.stringify(doc)}', '${mine.id}', 'open', '${at}', '${at}', '${at}')`);
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' }); await sleep(1500);
  await p.evaluate(() => [...document.querySelectorAll('.tabs button')][1].click()); await sleep(300);
  await openIt(); await until('Take anyway'); await press('Take anyway');
  t = await synced((x) => x.find((y) => y.id === mine.id).state === 'OPEN');
  ok(t.find((x) => x.id === mine.id).state === 'OPEN', 'a trade MT5 already holds can always be opened');
  await p.waitForSelector('.pb-seal'); await p.click('.pb-seal'); await until('Broken 1 time');
  ok(true, 'and it counts as one break');

  // Settings
  sql("DELETE FROM promises"); await send('/api/promises', 'POST', promise(gold));
  await p.setViewport({ width: 1280, height: 900 });
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' }); await until('Trade only XAUUSD');
  await p.type('input[placeholder="e.g. GBPUSD"]', 'gbpusd'); await p.keyboard.press('Enter'); await until('GBPUSD added');
  await p.setViewport({ width: 340, height: 700 }); await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' }); await press('+ New'); await sleep(200);
  await pick('Pair', 'GBPUSD'); await until(STOP);
  ok((await summary()).startsWith('XAUUSD'), 'a pair added during the target is still blocked live');
  await pick('Mode', 'BACKTEST'); await pick('Pair', 'GBPUSD'); await press('Start checklist');
  t = await synced((x) => x.some((y) => y.pair === 'GBPUSD'));
  ok(t.some((x) => x.pair === 'GBPUSD' && x.mode === 'BACKTEST'), 'and can be backtested');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); console.log((await text()).slice(0, 1500)); }
await browser.close();
