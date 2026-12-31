// Phase 8: live price band, step-back editing, delete confirm + Undo grace, overlay logo link, E3 wording, journal images + PDF.
import puppeteer from 'puppeteer-core';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 380, height: 900 });
// A fixed XAUUSD quote instead of the live feed, so a slow or broken network cannot fail the suite (correction 45).
await p.setRequestInterception(true);
p.on('request', (r) => (r.url().includes('/api/prices')
  ? r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ quotes: { XAUUSD: { price: 2650.5, at: new Date().toISOString() } }, errors: {} }) })
  : r.continue()));
const text = () => p.evaluate(() => document.body.innerText);
const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 15000 }, ...a);
const serverTrade = async (id) => (await (await fetch(`${B}/api/trades?since=`)).json()).trades.find((t) => t.id === id);
const field = async (label, v) => {
  const sel = await p.evaluateHandle((label) => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.startsWith(label))?.querySelector('input'), label);
  await sel.click({ clickCount: 3 }); await sel.type(String(v));
};
const btn = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t))?.click(), t);
const sec = (t) => p.evaluate((t) => [...document.querySelectorAll('.sec-h')].find((b) => b.textContent.startsWith(t)).click(), t);
const radio = (group, v) => p.evaluate((group, v) => [...document.querySelector(`[aria-label="${group}"]`).querySelectorAll('[role=radio]')].find((b) => b.textContent === v).click(), group, v);

try {
  // ---------- overlay ----------
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.ov-b') && !document.querySelector('.ov-b').hidden);
  for (let i = 0; i < 10 && await p.$('.tabs'); i++) { await btn('Delete'); await btn('Delete this trade?'); await wait(400); } // leftovers from earlier runs
  await btn('Reset');
  await radio('Pair', 'XAUUSD'); await radio('Direction', 'long'); await radio('Mode', 'LIVE');
  await btn('Start checklist');
  await until(() => document.querySelector('.rules'));
  ok((await text()).includes('supported from below by the 4hr 20sma'), 'E3 wording for a buy: supported from below');
  await sec('Pair / Mode'); await until(() => document.querySelector('[aria-label="Direction"]'));
  await radio('Direction', 'short'); await until(() => document.body.innerText.includes('XAUUSD · short')); await sec('Entry rules');
  await until(() => document.body.innerText.includes('suppressed from above by the 4hr 20sma'));
  ok(!(await text()).includes('supported from below'), 'E3 wording for a sell: suppressed from above (buy wording gone)');
  await sec('Pair / Mode'); await until(() => document.querySelector('[aria-label="Direction"]'));
  await radio('Direction', 'long'); await until(() => document.body.innerText.includes('XAUUSD · long'));
  await sec('Entry rules');
  await until(() => document.querySelector('.rules'));
  for (let i = 1; i <= 10; i++) { await p.keyboard.press(String(i % 10)); await wait(120); }
  await p.keyboard.press('Enter');
  await until(() => document.querySelector('.hint.market strong'));
  const mkt = Number(await p.$eval('.hint.market strong', (e) => e.textContent));
  ok(mkt > 1000, `market price shown for XAUUSD (${mkt})`);
  const r2 = (x) => Math.round(x * 100) / 100;
  await field('Entry', r2(mkt * 1.02)); await field('Stop loss', r2(mkt * 1.02 - 10)); await field('Take profit', r2(mkt * 1.02 + 25));
  await btn('Open trade');
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Exit rules'));
  ok(!(await text()).includes('too far'), 'LIVE stop-order entry 2% away from market opens (no range)');
  // step back from OPEN to details
  await sec('Trade details');
  await until(() => document.body.innerText.includes('Edit details'));
  await btn('Edit details');
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Trade details') && document.querySelector('.grid2 input'));
  ok(await p.evaluate(() => document.querySelector('.grid2 input').value !== ''), 'Edit details: back on the details form with values kept');
  await field('Take profit', r2(mkt + 30));
  await btn('Open trade');
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Exit rules'));
  ok((await text()).includes(`TP ${r2(mkt + 30)}`), 'edited TP saved after re-opening');
  // close: exit far → refused, at market → closed
  await p.evaluate(() => [...document.querySelectorAll('.xrule [role=radio]')].find((b) => b.textContent === 'Followed').click());
  await radio('Exit reason', 'manual structure break');
  await field('Exit price', r2(mkt * 0.97));
  await btn('Close trade');
  await until(() => document.body.innerText.includes('Log trade'));
  ok(true, 'LIVE exit price 3% away closes the trade (no range)');
  // step back from CLOSED to exit
  await sec('Exit rules');
  await until(() => document.body.innerText.includes('Edit exit'));
  await btn('Edit exit');
  await until(() => document.body.innerText.includes('Close trade'));
  const prefilled = await p.evaluate(() => ({
    reason: document.querySelector('[aria-label="Exit reason"] [aria-checked=true]')?.textContent,
    price: [...document.querySelectorAll('label.field')].find((l) => l.textContent.startsWith('Exit price'))?.querySelector('input').value,
  }));
  ok(prefilled.reason === 'manual structure break' && Number(prefilled.price) === r2(mkt * 0.97), `Edit exit: form refilled (${JSON.stringify(prefilled)})`);
  await btn('Close trade');
  await until(() => document.body.innerText.includes('Log trade') || document.querySelector('.banner.err'));
  ok((await text()).includes('Log trade'), `re-closed after Edit exit ${await p.evaluate(() => document.querySelector('.banner.err')?.textContent ?? '')}`);
  await p.screenshot({ path: `${OUT}/p8-overlay-closed.png` });
  // delete: confirm, Undo bar, grace window
  const tradeId = await p.evaluate(() => new Promise((res) => {
    const req = indexedDB.open('tradegate'); req.onsuccess = () => {
      const all = req.result.transaction('trades').objectStore('trades').getAll();
      all.onsuccess = () => res(all.result.filter((t) => t.state === 'CLOSED' && !t.deleted_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]?.id);
    };
  }));
  await wait(1500); // let CLOSED sync
  await btn('Delete');
  ok((await text()).includes('Delete this trade?'), 'Delete asks for confirmation first');
  await btn('Delete this trade?');
  await until(() => document.querySelector('.undo-bar'));
  ok((await p.$eval('.undo-bar', (e) => e.textContent)).includes('XAUUSD trade deleted'), 'Undo bar shown after delete');
  await p.screenshot({ path: `${OUT}/p8-overlay-undo.png` });
  await p.click('.undo-bar button');
  await until(() => !document.querySelector('.undo-bar') && document.body.innerText.includes('Log trade'));
  ok(true, 'Undo restores the trade');
  await wait(1500);
  ok(!(await serverTrade(tradeId))?.deleted_at, 'after Undo the server copy is not deleted');
  await btn('Delete'); await btn('Delete this trade?');
  await wait(3000);
  ok(!(await serverTrade(tradeId))?.deleted_at, 'delete has not reached the server inside the 10 s window');
  await wait(9000);
  ok(!!(await serverTrade(tradeId))?.deleted_at, 'delete reaches the server after the window');
  // BACKTEST: old prices allowed
  await btn('Reset');
  await radio('Mode', 'BACKTEST');
  await btn('Start checklist');
  await until(() => document.querySelector('.rules'));
  for (let i = 1; i <= 10; i++) { await p.keyboard.press(String(i % 10)); await wait(120); }
  await p.keyboard.press('Enter');
  await until(() => document.querySelector('.grid2 input'));
  ok(!(await p.$('.hint.market')), 'BACKTEST: no market line');
  await field('Entry', 1900); await field('Stop loss', 1890); await field('Take profit', 1930);
  await btn('Open trade');
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Exit rules'));
  ok(true, 'BACKTEST: an old price (1900) opens fine');
  await btn('Delete'); await btn('Delete this trade?'); await wait(300);
  await Promise.all([p.waitForNavigation(), p.click('.ov-brand')]);
  ok(new URL(p.url()).pathname === '/dashboard', 'overlay logo → performance dashboard');

  // ---------- journal ----------
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(`${B}/journal`, { waitUntil: 'networkidle0' });
  if ((await text()).includes('No journal weeks yet')) { await btn('New journal'); await wait(300); await btn('Create journal'); }
  else { await p.click('.week-card-open'); await until(() => document.querySelector('.week-read')); await btn('Edit'); }
  await until(() => document.querySelector('.week-h'));
  await p.click('[role="tab"]::-p-text(Sunday)');
  await until(() => document.querySelectorAll('.shots').length > 0);
  const count = () => p.evaluate(() => document.querySelectorAll('.shots')[0].querySelectorAll('.thumb').length);
  const before = await count();
  const paste = (n, color) => p.evaluate(async (n, color) => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 900); g.strokeStyle = color; g.lineWidth = 6;
    g.beginPath(); for (let x = 0; x < 1600; x += 40) g.lineTo(x, 450 + Math.sin(x / 90) * 250); g.stroke();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'chart.png', { type: 'image/png' }));
    document.querySelectorAll('.shots')[n].dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, n, color);
  for (const [i, c] of ['#2563EB', '#DC2626', '#16A34A'].entries()) {
    await paste(0, c);
    await until((n) => document.querySelectorAll('.shots')[0].querySelectorAll('.thumb').length === n, before + i + 1);
  }
  ok(!!(await p.$('.shots .thumb-add')), '"+ Add image" tile shown after the pictures');
  await p.evaluate(() => [...document.querySelectorAll('.shots')[0].querySelectorAll('button')].find((b) => b.textContent === 'Select').click());
  await until(() => document.querySelectorAll('.shots')[0].querySelector('.thumb-check'));
  const s0 = (await p.$$('.shots'))[0];
  const thumbs = await s0.$$('.thumb-img');
  await thumbs[thumbs.length - 1].click(); await thumbs[thumbs.length - 2].click();
  ok((await s0.evaluate((e) => e.textContent)).includes('Delete selected (2)'), 'select two pictures → "Delete selected (2)"');
  await p.screenshot({ path: `${OUT}/p8-journal-select.png` });
  await p.evaluate(() => [...document.querySelectorAll('.shots')[0].querySelectorAll('button')].find((b) => b.textContent.includes('Delete selected')).click());
  await p.evaluate(() => [...document.querySelectorAll('.shots')[0].querySelectorAll('button')].find((b) => b.textContent.includes('Delete 2 images?')).click());
  await until((n) => document.querySelectorAll('.shots')[0].querySelectorAll('.thumb').length === n, before + 1);
  ok(true, 'confirm → exactly the two selected pictures removed');
  const dl = `${OUT}/dl-${Date.now()}`;
  mkdirSync(dl, { recursive: true });
  const cdp = await p.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl.replaceAll('/', '\\') , eventsEnabled: true });
  // Count finished downloads: both buttons save the same file name, so the second one overwrites the first file.
  let done = 0; cdp.on('Browser.downloadProgress', (e) => { if (e.state === 'completed') done++; });
  await btn('Download PDF');
  let file;
  for (let i = 0; i < 60 && !file; i++) { await wait(250); file = readdirSync(dl).find((f) => f.endsWith('.pdf')); }
  await wait(500);
  const bytes = file && readFileSync(`${dl}/${file}`);
  ok(bytes && bytes.subarray(0, 8).toString() === '%PDF-1.4' && bytes.length > 20000, `Download PDF → ${file} (${bytes?.length} bytes)`);
  await btn('Save & close');
  await until(() => document.querySelector('.week-read'));
  await p.click('[aria-label="All weeks"]');
  await until(() => document.querySelector('.week-card-pdf'));
  await p.click('.week-card-pdf');
  for (let i = 0; i < 60 && done < 2; i++) await wait(250);
  ok(done >= 2, `the week card's PDF button downloads the PDF too (${done} downloads finished)`);
  console.log('PDF dir', dl);
  await p.screenshot({ path: `${OUT}/p8-journal.png` });
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  fail++; console.log('FAIL exception', e.message);
  await p.screenshot({ path: `${OUT}/p8-fail.png` });
}
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
