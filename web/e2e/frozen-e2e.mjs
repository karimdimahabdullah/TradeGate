// A background tab the browser freezes in the middle of saving must not lock the database for the tab you are using (found on the phone, 2027-01-01).
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const open = async (holds) => {
  const p = await browser.newPage();
  await p.setViewport({ width: 380, height: 900 });
  // While __hold is set, a save never finishes: it keeps asking for one more read, like a save caught halfway by the freeze.
  if (holds) await p.evaluateOnNewDocument(() => {
    const begin = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...a) {
      const t = begin.apply(this, a);
      if (window.__hold === a[1] && t.objectStoreNames.contains('trades')) { window.__held = true; (function spin() { t.objectStore('trades').count().onsuccess = spin; })(); }
      return t;
    };
  });
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle2' });
  return p;
};
const press = (p, t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))?.click(), t);
const ticks = (p) => p.evaluate(() => [...document.querySelectorAll('.rules .rule')].flatMap((e, i) => (e.ariaChecked === 'true' ? [i + 1] : [])).join());
const tick = (p, n) => p.evaluate((n) => document.querySelectorAll('.rules .rule')[n - 1].click(), n);
try {
  const a = await open(true);
  await a.waitForFunction(() => document.querySelector('.ov-b') && !document.querySelector('.ov-b').hidden);
  await press(a, 'Start checklist'); await a.waitForSelector('.rules .rule'); await wait(1500);
  const b = await open(false);
  await b.waitForSelector('.rules .rule');
  await tick(b, 1); await wait(800);
  ok(await ticks(b) === '1', 'two tabs open: a tick is saved');
  await a.evaluate(() => { window.__hold = 'readwrite'; }); await tick(a, 2);
  await a.waitForFunction(() => window.__held);
  const cdp = await a.createCDPSession();
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await b.bringToFront(); await tick(b, 3); await wait(1500);
  ok(await ticks(b) === '1,3', `a tab frozen halfway through a save does not block ticks here (${await ticks(b)})`);
  await a.evaluate(() => { window.__hold = false; }); // only the save caught by the freeze hangs, not its second try
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await a.bringToFront(); await wait(1500);
  ok(await ticks(a) === '1,2,3', `woken up, it has the other tab's tick and its own cancelled save is done again (${await ticks(a)})`);
  await tick(a, 4); await wait(800);
  ok(await ticks(a) === '1,2,3,4', `and it saves again (${await ticks(a)})`);
  // The same while it only reads: the other tab's tick makes it read the trades again.
  await a.evaluate(() => { window.__held = false; window.__hold = 'readonly'; }); await tick(b, 5);
  await a.waitForFunction(() => window.__held);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await b.bringToFront(); await tick(b, 6); await wait(1500);
  ok(await ticks(b) === '1,2,3,4,5,6', `a tab frozen while reading does not block ticks here (${await ticks(b)})`);
  await a.evaluate(() => { window.__hold = false; });
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await a.bringToFront(); await wait(1500);
  ok(await ticks(a) === '1,2,3,4,5,6', `woken up, it reads again and shows everything (${await ticks(a)})`);
} catch (e) { ok(false, `crashed: ${e.message}`); }
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
