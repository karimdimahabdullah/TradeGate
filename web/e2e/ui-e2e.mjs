// Drives the real overlay in headless Edge at 340x520 against local wrangler (DEV_NO_AUTH).
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const SHOTS = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: process.env.HEADFUL ? false : true, slowMo: process.env.HEADFUL ? 40 : 0, defaultViewport: null, args: ['--no-first-run'] });
const page = await browser.newPage();
// Phase 8 added a LIVE market-price check; these older flows use made-up prices, so stub the feed (no quote = no check).
await page.setRequestInterception(true);
page.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
await page.setViewport({ width: 340, height: 520 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const text = () => page.evaluate(() => document.body.innerText);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const click = async (t) => { await page.locator(`::-p-text(${t})`).click(); await wait(150); };
const key = async (k) => { await page.keyboard.press(k); await wait(150); };
const blur = () => page.evaluate(() => document.activeElement?.blur());
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
const step = async (label, fn) => { try { await fn(); } catch (e) { ok(false, `${label}: ${e.message}`); await shot('fail'); console.log(await text()); await browser.close(); process.exit(1); } };

await step('setup', async () => {
  await page.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => /XAUUSD\s+open/.test(document.body.innerText), { timeout: 20000 });
  ok(true, 'OPEN trade created by another client (API test) was pulled in and shown');
  await click('Delete');
  ok((await text()).includes('Delete this trade?'), 'delete of an OPEN trade needs a second click');
  await click('Delete this trade?');
  await page.waitForFunction(() => document.body.innerText.includes('Start checklist'));
  ok(await page.evaluate(() => [...document.querySelectorAll('.ov .field:has(> .seg)')].every((f) => (getComputedStyle(f.querySelector('.seg'), '::before').content !== 'none') === ['Mode', 'Account'].includes(f.getAttribute('aria-label')))), 'overlay: glass on Mode and Account only, the other tabs plain');
  await shot('1-setup');
});

await step('trade 1 (keyboard, win)', async () => {
  await click('XAUUSD');
  await blur();
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('0/10'));
  for (const k of '1234567890') await key(k);
  ok((await text()).includes('Tradeable'), 'number keys 1-9 and 0 tick all entry rules → Tradeable');
  ok(await page.evaluate(() => !!document.querySelector('.badge.just-met')), 'Tradeable glows when the last rule is ticked');
  await wait(400);
  ok(await page.evaluate(() => [...document.querySelectorAll('.rule .box .icon')].every((i) => getComputedStyle(i).opacity === '1' && parseFloat(getComputedStyle(i).strokeDashoffset) === 0)), 'every tick is fully drawn');
  await key('0');
  ok(await page.evaluate(() => getComputedStyle([...document.querySelectorAll('.rule .box .icon')].at(-1)).opacity) === '0', 'unticking hides the tick');
  await key('0');
  await wait(400);
  await shot('2-entry-tradeable');
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('Tradeable'));
  ok(await page.evaluate(() => !document.querySelector('.badge.just-met')), 'no glow when a finished checklist is reopened');
  await key('Enter');
  await wait(200);
  await page.keyboard.type('2000'); await key('Tab'); await page.keyboard.type('1990'); await key('Tab'); await page.keyboard.type('2030'); await key('Tab'); await page.keyboard.type('1');
  ok((await text()).includes('RR 3.00 : 1'), 'RR computed live (3.00:1)');
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  ok(await noOverflow(), 'details form fits 340px (no horizontal overflow)');
  await page.setViewport({ width: 260, height: 300 });
  ok(await noOverflow(), 'details form fits 260px min window');
  // The window and its 20 boxes fill any width: one row of 20 when wide, two rows of 10 when small.
  const fits = () => page.evaluate(() => {
    const strip = document.querySelector('.strip'), cs = getComputedStyle(strip), b = [...strip.querySelectorAll('.sq')].map((x) => x.getBoundingClientRect());
    const inner = strip.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { fill: b.length === 20 && Math.abs(Math.max(...b.map((r) => r.right)) - b[0].left - inner) < 2, rows: new Set(b.map((r) => Math.round(r.top))).size, box: Math.round(b[0].width) };
  });
  const sizes = [];
  for (const width of [260, 340, 560, 750, 1000, 1536]) { await page.setViewport({ width, height: 713 }); sizes.push({ width, ...(await fits()), over: !(await noOverflow()) }); }
  ok(sizes.every((s) => s.fill && !s.over && s.rows === (s.width > 600 ? 1 : 2)), `the 20 boxes fill every window size (${sizes.map((s) => `${s.width}: ${s.box}px`).join(', ')})`);
  ok(await page.evaluate(() => document.querySelector('.ov').offsetWidth === document.documentElement.clientWidth) && await noOverflow(), 'a maximized window is filled edge to edge');
  await page.setViewport({ width: 340, height: 520 });
  await shot('3-details');
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Close trade'));
  ok(true, 'Enter opens the trade → exit step');
  await blur();
  await key('1');
  await click('TP hit');
  ok(await page.$('input[value="2030"]') != null, 'TP hit pre-fills exit price with TP');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'exit form fits 340px');
  await shot('4-exit');
  await blur();
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Log trade'));
  const t = await text();
  ok(t.includes('+3.00R') && t.includes('Rules followed'), 'closed: +3.00R, rules followed');
  await shot('5-log');
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Start checklist'));
  ok((await text()).includes('1/20'), 'logged → strip shows 1/20');
  ok(await page.$('.sq.win') != null, 'strip box is green (followed + win)');
  ok(await page.$('.logged-flash') != null, '"Trade logged" shows after logging');
  await wait(300);
  await page.screenshot({ path: `${SHOTS}/5b-logged.png` });
  const go = await (await page.$('.btn.go')).boundingBox();
  const top = () => page.evaluate(() => document.querySelector('.btn.go').offsetTop);
  const before = await top();
  await page.mouse.move(go.x + go.width / 2, go.y + go.height / 2);
  await page.mouse.down(); await wait(200);
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.btn.go')).scale) === '0.97', 'a pressed button gives a little');
  await page.mouse.move(2, 2); await page.mouse.up(); await wait(200); // let go elsewhere: no click
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.btn.go')).scale) === 'none', 'and springs back');
  await page.waitForFunction(() => !document.querySelector('.logged-flash'), { timeout: 4000 });
  ok(await top() === before, '"Trade logged" goes away by itself and moves nothing');
});

await step('trade 2 (override, violation)', async () => {
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('0/10'));
  for (const k of '1234567') await key(k); // skip E8, E9, E10
  await key('Enter');
  await wait(200);
  await page.keyboard.type('1.1'); await key('Tab'); await page.keyboard.type('1.105');
  await key('Enter');
  ok((await text()).toLowerCase().includes('stop loss must be below'), 'wrong-side SL shows a clear error');
  await click('Pair / Mode');
  await click('short');
  await click('Trade details');
  await page.focus('input[inputmode="decimal"]');
  await key('Enter');
  const t = await text();
  ok(t.includes('Not tradeable') && ['E8', 'E9', 'E10'].every((x) => t.includes(x)), 'override confirm lists E8, E9, E10');
  await shot('6-override');
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Close trade'));
  await blur();
  await key('1'); await key('1'); // X1 → followed → broken
  await click('SL hit');
  await blur();
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Log trade'));
  const t2 = await text();
  ok(t2.includes('-1.00R') && t2.includes('Violation: E8, E9, E10, X1'), 'short SL hit = -1.00R, violation E8, E9, E10, X1');
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('2/20'));
  ok(await page.$('.sq.viol') != null, 'strip box is red (violation)');
});

await step('offline', async () => {
  await page.reload({ waitUntil: 'networkidle0' }); // ensure the service worker controls the page
  await page.waitForFunction(() => navigator.serviceWorker.controller != null, { timeout: 10000 });
  await page.setOfflineMode(true);
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('0/10'));
  for (const k of '1234567890') await key(k);
  await key('Enter');
  await wait(200);
  await page.keyboard.type('150'); await key('Tab'); await page.keyboard.type('149');
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Close trade'));
  await blur();
  await key('1');
  await click('trailed stop');
  await page.focus('input[inputmode="decimal"]'); await page.keyboard.type('152');
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Log trade'));
  await blur();
  await key('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('3/20'));
  await wait(800);
  const t = await text();
  ok(t.includes('Offline') && t.includes('queued'), `offline: pill shows queued ("${t.split('\n').slice(0, 2).join(' | ')}")`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('3/20'), { timeout: 10000 });
  ok(true, 'reload while offline: app loads from service worker, 3/20 still shown (Dexie)');
  await shot('7-offline');
  await page.setOfflineMode(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.waitForFunction(() => document.body.innerText.includes('Synced'), { timeout: 20000 });
  ok(true, 'back online → Synced');
  const server = await page.evaluate(async () => (await (await fetch('/api/trades?since=')).json()).trades);
  const logged = server.filter((x) => x.state === 'LOGGED' && !x.deleted_at);
  ok(logged.some((x) => x.entry_price === 150 && x.result_r === 2), `server has the offline-logged trade (+2R); ${logged.length} logged total`);
  await shot('8-synced');
});

await step('resize', async () => {
  await page.setViewport({ width: 260, height: 300 });
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'no horizontal overflow at 260x300 (min window size)');
  await shot('9-min');
});

ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
