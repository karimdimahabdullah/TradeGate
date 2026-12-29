// Phase 3 web: Document PiP pop-out / back, keyboard inside PiP, desktop shell hides the button.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: process.env.HEADFUL ? false : true, slowMo: process.env.HEADFUL ? 40 : 0, defaultViewport: null });
const page = await browser.newPage();
// Phase 8 added a LIVE market-price check; these older flows use made-up prices, so stub the feed (no quote = no check).
await page.setRequestInterception(true);
page.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const pipText = () => page.evaluate(() => documentPictureInPicture.window?.document.body.innerText ?? null);
const pipKey = (key) => page.evaluate((key) => documentPictureInPicture.window.document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })), key);
const ticked = () => page.evaluate(() => documentPictureInPicture.window.document.querySelectorAll('.rule[aria-checked="true"]').length);

try {
  await page.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => /Reset|Delete/.test(document.body.innerText));
  const popBtn = await page.$('::-p-text(Pop out)');
  ok(!!popBtn, 'browser shows a "Pop out" button');
  await popBtn.click();
  await wait(800);
  const t = await pipText();
  ok(t != null && t.includes('Pair / Mode'), 'overlay renders inside the PiP window');
  ok((await page.evaluate(() => document.body.innerText)).includes('Bring back'), 'tab shows "popped out" placeholder with Bring back');
  const bg = await page.evaluate(() => getComputedStyle(documentPictureInPicture.window.document.documentElement).backgroundColor);
  ok(bg === 'rgb(248, 250, 252)', `styles copied into PiP (page bg ${bg})`);
  if ((await pipText()).includes('Start checklist')) { await pipKey('Enter'); await wait(400); }
  console.log('PIP TEXT:', (await pipText()).slice(0, 300).replace(/\n/g, ' | '));
  const n0 = await ticked();
  await pipKey('1'); await wait(400);
  const n1 = await ticked();
  ok(Math.abs(n1 - n0) === 1, `number key inside PiP toggles a rule (${n0} → ${n1})`);
  // The pickers work in that window too (its elements belong to another window's classes).
  const picked = await page.evaluate(async () => {
    const doc = documentPictureInPicture.window.document, later = () => new Promise((r) => setTimeout(r, 300));
    const i = Object.assign(doc.createElement('input'), { type: 'datetime-local' });
    doc.body.append(i); i.click(); await later();
    const shown = !!doc.querySelector('dialog.pick[open]') && !document.querySelector('dialog.pick');
    doc.querySelector('.pick .btn-primary')?.click(); await later();
    const v = i.value; i.remove();
    return [shown, v];
  });
  ok(picked[0] && /T\d\d:\d\d$/.test(picked[1]), `date and time picker opens inside the PiP window and fills the field (${picked})`);
  await page.evaluate(() => [...documentPictureInPicture.window.document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Back')).click());
  await wait(600);
  ok(await page.evaluate(() => documentPictureInPicture.window == null), 'Back closes the PiP window');
  ok((await page.evaluate(() => document.body.innerText)).includes('Pair / Mode'), 'overlay is back in the tab');

  await page.goto(`${B}/overlay?desktop=1`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => /Reset|Delete/.test(document.body.innerText));
  ok(!(await page.$('::-p-text(Pop out)')), 'desktop shell (?desktop=1) hides Pop out');
} catch (e) {
  ok(false, e.message);
}
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
