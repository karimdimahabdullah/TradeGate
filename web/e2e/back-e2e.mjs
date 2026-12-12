// Overlay "App" button: visible at 340px, navigates to the dashboard; desktop mode survives the round trip.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788', out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const page = await browser.newPage(); await page.setViewport({ width: 340, height: 520 });
// No live quotes in tests (the feed needs the internet; no quote = no market-price check).
await page.setRequestInterception(true);
page.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', m); };
await page.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
const btn = await page.$('button[title="Back to the TradeGate app"]');
ok(!!btn, 'App button present');
const box = await btn.boundingBox(); ok(box.x >= 0 && box.x + box.width <= 340, `button inside 340px (${Math.round(box.x)}+${Math.round(box.width)})`);
ok(await page.evaluate(() => document.documentElement.scrollWidth <= 340), 'no horizontal overflow');
await page.screenshot({ path: `${out}/overlay-header.png`, clip: { x: 0, y: 0, width: 340, height: 120 } });
await Promise.all([page.waitForNavigation(), btn.click()]);
ok(new URL(page.url()).pathname === '/', `navigated to app (${page.url()})`);
await page.goto(`${B}/overlay?desktop=1`, { waitUntil: 'networkidle0' });
ok(!(await page.$('button[title^="Pop out"]')), 'desktop: no Pop out');
await page.goto(`${B}/`, { waitUntil: 'networkidle0' });
await page.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
ok(!(await page.$('button[title^="Pop out"]')), 'desktop mode kept after returning via /overlay');
console.log(`${pass} passed, ${fail} failed`); await browser.close(); process.exit(fail ? 1 : 0);
