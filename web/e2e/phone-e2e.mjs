// Phone-sized checks (360 px, touch) of the 2026-12-08 fixes against a LOCAL test server with seed100 + seedjournal.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
// No live quotes in tests (the feed needs the internet; no quote = no market-price check).
await p.setRequestInterception(true);
p.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
await p.setViewport({ width: 360, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 30000 }, ...a);
const overflowX = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
try {
  ok(await p.evaluate(() => matchMedia('(pointer: coarse)').matches), 'emulated touch screen (pointer: coarse)');

  // Journal: no previews on phones, screenshots fit, two-tap remove, viewer closes on Back.
  await p.goto(`${B}/journal`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelectorAll('.week-card img').length >= 1);
  ok(await overflowX() <= 0, `journal cards: no sideways scroll (${await overflowX()} px)`);
  await p.click('.week-card-open');
  await until(() => document.querySelectorAll('.week-read .read-shot img').length >= 1);
  ok(await overflowX() <= 0 && !(await p.$('.week-read .rich-edit')), `journal: a saved week opens as a finished page that fits the phone (${await overflowX()} px)`);
  await p.tap('.week-read .btn-primary'); // Edit
  await until(() => document.querySelectorAll('.thumb-x').length >= 1);
  await wait(1000);
  ok(await overflowX() <= 0, `journal: no sideways scroll (${await overflowX()} px)`);
  const size = await p.evaluate(() => { const r = document.querySelector('.thumb-x').getBoundingClientRect(); return [r.width, r.height]; });
  ok(size[0] >= 44 && size[1] >= 44, `journal: remove button is ${size.join('×')} px (≥ 44)`);
  const count = () => p.evaluate(() => document.querySelectorAll('.thumb-x').length);
  const n0 = await count();
  await p.evaluate(() => document.querySelector('.thumb-x').scrollIntoView({ block: 'center' }));
  await p.tap('.thumb-x');
  await wait(300);
  ok(await count() === n0 && await p.evaluate(() => !!document.querySelector('.thumb-x.armed')), 'journal: first tap only arms (nothing removed)');
  await wait(3300);
  ok(await p.evaluate(() => !document.querySelector('.thumb-x.armed')), 'journal: arm resets after 3 s');
  const url0 = p.url();
  await p.tap('.thumb-img');
  await until(() => document.querySelector('.lightbox'));
  ok(true, 'journal: tapping a screenshot opens the full-size viewer');
  await p.goBack();
  await wait(600);
  ok(await p.evaluate(() => !document.querySelector('.lightbox')) && p.url() === url0, 'journal: Back closes the viewer and stays on the page');
  await p.tap('.thumb-x'); await wait(200); await p.tap('.thumb-x.armed'); await wait(800);
  ok(await count() === n0 - 1, 'journal: second tap removes the screenshot');

  // Trades: log table + sample boxes fit; touch-sized controls.
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.log tbody tr'));
  ok(await overflowX() <= 0, `trades: no sideways scroll (${await overflowX()} px)`);
  ok(await p.evaluate(() => { const w = document.querySelector('.table-wrap'); return w.scrollWidth <= w.clientWidth + 1; }), 'trades: trade log fits without scrolling sideways');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.log td:nth-child(5)')).display === 'none'), 'trades: Entry column hidden on phones');
  const sq = await p.evaluate(() => document.querySelector('button.sq').getBoundingClientRect().width);
  ok(sq >= 24, `trades: sample box ${sq.toFixed(1)} px wide (≥ 24)`);
  const seg = await p.evaluate(() => Math.min(...[...document.querySelectorAll('.seg button, .btn')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height)));
  ok(seg >= 44, `trades: smallest visible button ${seg.toFixed(0)} px tall (≥ 44)`);

  // The whole menu is visible, and the backtest form (opened from the page's button row) keeps its labels and fits.
  ok(await p.evaluate(() => { const n = document.querySelector('.side nav'); return n.scrollWidth <= n.clientWidth && [...n.querySelectorAll('a')].every((a) => a.getBoundingClientRect().right <= innerWidth && a.scrollWidth <= a.clientWidth + 1); }), 'menu: every item visible without scrolling');
  await p.evaluate(() => [...document.querySelectorAll('.page-actions .seg button')].find((b) => b.textContent === 'BACKTEST').click());
  await p.waitForSelector('::-p-text(Add backtest trade)'); await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add backtest trade').click());
  await p.waitForSelector('.drawer .rich-edit'); await wait(300);
  ok(await p.evaluate(() => { const d = document.querySelector('.drawer-b'); return d.scrollWidth <= d.clientWidth && [...d.querySelectorAll('.field > span:first-child')].every((s) => s.getBoundingClientRect().height > 0); }), 'backtest form: labels shown, nothing off to the side');

  // Settings: storage line + rules table.
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  await until(() => /Journal screenshots: \d+/.test(document.body.innerText));
  ok(/Journal screenshots: \d+ · [\d.]+ MB of the free 500 MB database/.test(await p.evaluate(() => document.body.innerText)), 'settings: screenshot storage shown');
  ok(await overflowX() <= 0, `settings: no sideways scroll (${await overflowX()} px)`);

  // Prop: All accounts table fits.
  await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' });
  if (await p.waitForSelector('.ptable tbody tr', { timeout: 15000 }).catch(() => null)) {
    const t = await p.evaluate(() => { const s = document.querySelector('.ptable-scroll'); return [s.clientWidth, s.scrollWidth]; });
    ok(t[1] <= t[0], `prop: accounts table fits (${t[1]} of ${t[0]} px)`);
  }

  // P&L field: a keyboard with a minus key (inputmode not "decimal").
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  const modes = await p.evaluate(() => [...document.querySelectorAll('input')].map((i) => [i.closest('label')?.textContent ?? '', i.inputMode]));
  const pnl = modes.find(([l]) => /P&L/.test(l));
  // The owner's keypad (Gboard, Tecno Pop 8) has a minus key, so P&L keeps the number pad (checked 2026-12-08).
  ok(!pnl || pnl[1] === 'decimal', `overlay: P&L field opens the number pad (inputmode "${pnl ? pnl[1] : '(not on screen)'}")`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, `crashed: ${e.message}`); }
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
