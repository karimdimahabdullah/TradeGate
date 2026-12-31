// Phase 4: trade log + 20-grid + edit/delete/restore + multi-client propagation.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }

// --- Seed: 21 LIVE (R: i%4==3 → -1 else +2; violation when i%5==4) + 2 BACKTEST ---
const iso = (d) => new Date(d).toISOString();
const mk = (i, mode) => {
  const loss = i % 4 === 3, viol = i % 5 === 4;
  const t0 = Date.UTC(2026, 10, 2, 9) + i * 3600_000 * 5;
  return {
    id: crypto.randomUUID(), mode, pair: i % 2 ? 'USDJPY' : 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1,
    entry_ticked: ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'].filter((id) => !(viol && id === 'E8')), override: viol,
    broken_rules: viol ? ['E8'] : [], entry_price: 100, sl: 99, tp: 103, risk_pct: 1, opened_at: iso(t0),
    exit_price: loss ? 99 : 102, closed_at: iso(t0 + 3600_000), exit_reason: loss ? 'SL hit' : 'trailed stop', exit_ticked: ['X1'],
    result_r: loss ? -1 : 2, pnl: null, notes: null, screenshot_url: null, created_at: iso(t0), updated_at: iso(t0 + 3600_000 * 2),
    logged_at: iso(t0 + 3600_000 * 2), deleted_at: null,
  };
};
const seed = [...Array.from({ length: 21 }, (_, i) => mk(i, 'LIVE')), mk(0, 'BACKTEST'), mk(1, 'BACKTEST')];
for (const t of seed) {
  const r = await fetch(`${B}/api/trades/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) });
  if (!r.ok) { console.log('seed failed', r.status, await r.text()); process.exit(1); }
}
ok(true, 'seeded 21 LIVE + 2 BACKTEST trades via API');

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: process.env.HEADFUL ? false : true, slowMo: process.env.HEADFUL ? 30 : 0 });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
const text = () => p.evaluate(() => document.body.innerText);
const blockText = (n) => p.evaluate((n) => [...document.querySelectorAll('.block')].find((b) => b.querySelector('strong').textContent === `Block ${n}`)?.innerText ?? '', n);

try {
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => document.querySelectorAll('.block').length === 2, { timeout: 20000 });
  ok(true, 'LIVE grid shows 2 blocks (20 + 1)');
  const b1 = await blockText(1);
  ok(/20\/20/.test(b1) && b1.includes('75%') && b1.includes('+1.25R') && b1.includes('+25.00R') && b1.includes('80%'),
    `block 1 stats = hand-calculated (75% · +1.25R · +25.00R · 80%) → ${b1.replace(/\n/g, ' ')}`);
  ok(await p.evaluate(() => document.querySelectorAll('.block')[1].querySelectorAll('.sq.viol').length === 4), 'block 1 has 4 red (violation) boxes');
  ok((await text()).includes('21 live trades'), 'trade log lists 21 live trades');
  await p.screenshot({ path: `${OUT}/trades-light.png`, fullPage: true });

  // Filters: by pair, direction, rules, result…; each trade keeps its own number
  const pick = (label, v) => p.evaluate((label, v) => { const s = [...document.querySelectorAll('.filters .field')].find((x) => x.querySelector('span').textContent === label).querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, v); s.dispatchEvent(new Event('change', { bubbles: true })); }, label, v);
  const rowsShown = () => p.evaluate(() => [...document.querySelectorAll('.log tbody tr')].map((r) => r.innerText));
  await pick('Pair', 'USDJPY'); await wait(200);
  ok((await rowsShown()).every((r) => r.includes('USDJPY')) && (await text()).includes(' of 21 live trades'), 'the Pair filter shows only that pair');
  await pick('Pair', ''); await pick('Rules', 'violated'); await wait(200);
  ok((await rowsShown()).length === 4 && (await rowsShown()).every((r) => r.includes('Broke E9')), 'the Rules filter shows the 4 violations, with the new rule number');
  await p.screenshot({ path: `${OUT}/trades-filters.png`, fullPage: true });
  await pick('Direction', 'short'); await wait(200);
  ok((await text()).includes('No trades match these filters'), 'no match says so');
  await p.click('.filters ::-p-text(Clear)'); await wait(200);
  ok((await rowsShown()).length === 21, 'Clear brings every trade back');
  await p.setViewport({ width: 360, height: 740 }); await wait(200);
  const filtersShown = () => p.evaluate(() => getComputedStyle(document.querySelector('.log-filters')).display !== 'none');
  const hidden = !(await filtersShown()); await p.click('.log-filter-btn'); await wait(200);
  ok(hidden && await filtersShown(), 'phone: the filters open from a Filter button');
  await p.setViewport({ width: 1366, height: 900 }); await wait(200);

  // View: logged trades are read-only (phase 8): the drawer shows the facts, with no editable fields.
  await p.click('[aria-label="View XAUUSD trade #21"]');
  await p.waitForSelector('.drawer');
  await wait(500);
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.drawer')).opacity === '1'), 'drawer is fully opaque after its slide-in');
  await p.screenshot({ path: `${OUT}/trades-drawer.png` });
  ok(await p.evaluate(() => document.querySelectorAll('.drawer input, .drawer textarea').length === 0 && !document.body.innerText.includes('Save changes')), 'logged trade opens read-only (no editable fields)');
  ok((await p.evaluate(() => document.querySelector('.drawer-h').innerText)).includes('+2.00R'), 'drawer header shows the result (+2.00R)');
  await p.click('::-p-text(Delete)');
  ok((await p.evaluate(() => document.querySelector('.drawer-f').innerText)).includes('Delete this trade?'), 'delete asks for confirmation');
  await p.click('::-p-text(Delete this trade?)');
  await p.waitForFunction(() => document.body.innerText.includes('Recently deleted'));
  await wait(300);
  ok(await p.evaluate(() => document.querySelectorAll('.block').length === 1), 'after delete the grid re-flows to 1 block (20 trades)');
  await p.click('.deleted .btn');
  await p.waitForFunction(() => document.querySelectorAll('.block').length === 2);
  ok(!(await text()).includes('Recently deleted'), 'restore brings it back (2 blocks again)');

  // Modes are separate
  await p.click('[role="radio"]::-p-text(BACKTEST)');
  await p.waitForFunction(() => document.body.innerText.includes('2 backtest trades'));
  ok(true, 'BACKTEST shows only its own 2 trades');
  await p.click('[role="radio"]::-p-text(LIVE)');

  // Multi-client: another device edits trade #1 on the server; this page must show it within 35 s
  const target = seed[0];
  const changed = { ...target, exit_price: 104, result_r: 4, updated_at: new Date().toISOString() };
  const r = await fetch(`${B}/api/trades/${target.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(changed) });
  ok(r.ok, 'other device saves an edit (+4.00R) to the server');
  const t0 = Date.now();
  await p.waitForFunction(() => document.body.innerText.includes('+4.00R'), { timeout: 36000 }).then(
    () => ok(true, `change from the other device appeared after ${((Date.now() - t0) / 1000).toFixed(1)} s (limit 35 s)`),
    () => ok(false, 'change from the other device did not appear within 35 s'));

  // Dark + phone
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await p.screenshot({ path: `${OUT}/trades-dark.png`, fullPage: true });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await p.setViewport({ width: 390, height: 844 });
  await wait(300);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'trades page fits a phone width (table scrolls inside its card)');
  await p.screenshot({ path: `${OUT}/trades-phone.png`, fullPage: true });
} catch (e) {
  ok(false, e.message);
}
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
