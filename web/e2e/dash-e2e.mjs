// Phase 5 dashboard: hand-computed KPIs, calendar, filters, units, combined label, mode compare, hover, 35 s refresh, phone.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }

const iso = (d) => new Date(d).toISOString();
const mk = (i, mode) => {
  const loss = i % 4 === 3, viol = i % 5 === 4;
  const t0 = Date.UTC(2026, 10, 2, 9) + i * 3600_000 * 5;
  return {
    id: crypto.randomUUID(), mode, pair: i % 2 ? 'USDJPY' : 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1,
    entry_ticked: ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'].filter((id) => !(viol && id === 'E8')), override: viol,
    broken_rules: viol ? ['E8'] : [], entry_price: 100, sl: 99, tp: 103, risk_pct: 1, opened_at: iso(t0),
    exit_price: loss ? 99 : 102, closed_at: iso(t0 + 3600_000), exit_reason: loss ? 'SL hit' : 'trailed stop', exit_ticked: ['X1'],
    result_r: loss ? -1 : 2, pnl: i < 10 ? (loss ? -100 : 200) : null, notes: null, screenshot_url: null, created_at: iso(t0),
    updated_at: iso(t0 + 3600_000 * 2), logged_at: iso(t0 + 3600_000 * 2), deleted_at: null,
  };
};
const put = (t) => fetch(`${B}/api/trades/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) });
for (const t of [...Array.from({ length: 21 }, (_, i) => mk(i, 'LIVE')), mk(0, 'BACKTEST'), mk(1, 'BACKTEST')]) {
  const r = await put(t);
  if (!r.ok) { console.log('seed failed', r.status, await r.text()); process.exit(1); }
}

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: process.env.HEADFUL ? false : true, slowMo: process.env.HEADFUL ? 30 : 0 });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1440, height: 900 });
const text = () => p.evaluate(() => document.body.innerText);
const tile = (name) => p.evaluate((name) => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('h3').textContent === name)?.innerText.replace(/\n/g, ' ') ?? '', name);

try {
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => document.querySelectorAll('.tile').length === 6, { timeout: 20000 });
  ok((await tile('Net result')).includes('+27.00R'), `Net result +27.00R → ${await tile('Net result')}`);
  ok((await tile('Win rate')).includes('76.2%') && (await tile('Win rate')).includes('16 W'), `Win rate 76.2% (16 W) → ${await tile('Win rate')}`);
  ok((await tile('Expectancy')).includes('+1.29R'), `Expectancy +1.29R → ${await tile('Expectancy')}`);
  ok((await tile('Profit factor')).includes('6.40'), `Profit factor 6.40 → ${await tile('Profit factor')}`);
  ok((await text()).includes('81%'), 'adherence 81% shown');
  ok((await text()).includes('Insufficient sample'), 'sample warning: insufficient (21 < 30)');
  ok((await text()).includes('November 2026'), 'calendar opens on the month of the latest trade');
  ok(await p.evaluate(() => document.querySelectorAll('.cal-cell.pos').length > 0 && document.querySelectorAll('.cal-cell.week.pos-t').length > 0), 'calendar has green days and weekly totals');
  ok(await p.evaluate(() => document.querySelectorAll('.multiples svg').length === 3), 'rolling 20-trade charts drawn (expectancy, win rate, adherence)');
  ok((await text()).includes('LIVE vs BACKTEST') && await p.evaluate(() => { const r = document.querySelector('.cmp tbody tr').innerText; return r.includes('21') && r.includes('2'); }), 'LIVE vs BACKTEST side by side (21 vs 2)');
  await wait(300);
  await p.screenshot({ path: `${OUT}/dash-light.png`, fullPage: true });

  // Hover tooltip on the equity curve
  await p.evaluate(() => document.querySelector('.chart').scrollIntoView({ block: 'center' }));
  await wait(200);
  const box = await (await p.$('.chart svg')).boundingBox();
  await p.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await wait(200);
  ok(await p.evaluate(() => !!document.querySelector('.chart .tooltip')), 'equity curve shows a crosshair tooltip on hover');
  await p.screenshot({ path: `${OUT}/dash-hover.png`, clip: { x: box.x - 20, y: box.y - 80, width: box.width + 40, height: box.height + 100 } });

  // Unit $ → note for trades without P&L
  await p.click('.page-actions [role="radio"]::-p-text($)');
  await wait(200);
  ok((await text()).includes('11 of 21 trades have no P&L'), 'unit $: notes the 11 trades without P&L');
  ok((await tile('Net result')).includes('+$1,400.00'), `unit $: net = 8×200 − 2×100 → ${await tile('Net result')}`);
  await p.click('.page-actions [role="radio"]::-p-text(R)');

  // Filters
  await p.select('select', 'USDJPY');
  await wait(200);
  ok((await text()).includes('10 trades'), 'pair filter USDJPY → 10 trades');
  await p.select('select', '');
  await p.click('.filters [role="radio"]::-p-text(ALL)');
  await wait(200);
  ok((await text()).includes('Combined LIVE + BACKTEST'), 'Mode ALL shows the visible "Combined" label');
  ok((await tile('Net result')).includes('+31.00R'), `combined net = 27 + 2 + 2 → ${await tile('Net result')}`);
  await p.click('.filters [role="radio"]::-p-text(LIVE)');

  // Another device logs a trade → dashboard updates within 35 s
  await put({ ...mk(21, 'LIVE'), updated_at: new Date().toISOString() });
  const t0 = Date.now();
  await p.waitForFunction(() => document.body.innerText.includes('22 trades'), { timeout: 36000 }).then(
    () => ok(true, `trade from another device appeared after ${((Date.now() - t0) / 1000).toFixed(1)} s (limit 35 s)`),
    () => ok(false, 'trade from another device did not appear within 35 s'));

  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; scrollTo(0, 0); });
  const firstTile = await (await p.$('.tile')).boundingBox();
  await p.mouse.move(firstTile.x + 200, firstTile.y + 60, { steps: 3 });
  await wait(400);
  ok(await p.evaluate(() => { const t = document.querySelector('.tile'); return t.style.getPropertyValue('--mx') === '200px' && getComputedStyle(t).getPropertyValue('--light') !== 'rgba(0, 0, 0, 0)'; }), 'the card under the mouse lights up where the mouse is');
  // Segmented control: one piece of glass sits exactly behind the picked option and slides to the next one.
  const glass = () => p.evaluate(() => { const g = getComputedStyle(document.querySelector('.filters .seg'), '::before'); const b = document.querySelector('.filters .seg [aria-checked="true"]'); return [parseFloat(g.left), b.offsetLeft, parseFloat(g.width), b.offsetWidth]; });
  await p.click('.filters .seg button:nth-child(2)'); await wait(120);
  const mid = await glass(); await wait(700); const end = await glass();
  ok(Math.abs(end[0] - end[1]) < 1.5 && Math.abs(end[2] - end[3]) < 1.5, `the glass lands on the picked option (${end.map(Math.round)})`);
  ok(Math.abs(mid[0] - end[0]) > 1, 'and slides there');
  await p.click('.filters .seg button:nth-child(1)'); await wait(700);
  const menu = () => p.evaluate(() => { const g = getComputedStyle(document.querySelector('.side nav'), '::before'); return [parseFloat(g.top), ...[...document.querySelectorAll('.side nav > .nav-item')].map((n) => n.offsetTop)]; });
  let m = await menu();
  const closed = m.slice(1).join();
  ok(Math.abs(m[0] - m[1]) < 1.5, 'menu glass rests on the page you are on');
  await p.hover('.side nav > .nav-item:nth-of-type(4)'); await wait(800); m = await menu();
  ok(Math.abs(m[0] - m[4]) < 1.5, 'and slides to the icon you point at');
  ok(m.slice(1).join() === closed, 'icons stay put when the menu opens');
  await p.screenshot({ path: `${OUT}/menu-glass.png`, clip: { x: 0, y: 0, width: 700, height: 800 } });
  await p.mouse.move(firstTile.x + 200, firstTile.y + 60); await wait(600);
  await p.screenshot({ path: `${OUT}/card-light.png`, clip: { x: 0, y: 0, width: 1200, height: 800 } });
  await p.screenshot({ path: `${OUT}/dash-dark.png`, fullPage: true });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await p.setViewport({ width: 390, height: 844 });
  await wait(500);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'dashboard fits a phone width');
  await p.screenshot({ path: `${OUT}/dash-phone.png`, fullPage: true });
} catch (e) {
  ok(false, e.message);
}
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
