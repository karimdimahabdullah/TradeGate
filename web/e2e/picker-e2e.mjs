// iPhone-style pickers for dropdowns, dates and times: a sheet on phones, a pop-up beside the field on computers. Seed: seed100.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 393, height: 852, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const open = () => p.evaluate(() => !!document.querySelector('dialog.pick[open]'));
const tap = async (sel) => { const e = await p.waitForSelector(sel); await e.evaluate((x) => x.scrollIntoView({ block: 'center' })); await wait(100); await e.tap(); await wait(400); };
const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
const txt = (sel) => p.$eval(sel, (e) => e.textContent.trim());
const wheel = async (label, item) => { await p.evaluate((l, t) => [...document.querySelectorAll(`[aria-label="${l}"] button`)].find((b) => b.textContent === t).click(), label, item); await wait(900); };
try {
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await p.waitForSelector('.tile');

  await tap('.filters select');
  ok(await open() && (await txt('.pick-h h2')) === 'Pair', 'tapping a dropdown opens the sheet, titled with its label');
  await shot('options');
  await tap('.pick-opts li:nth-child(2) button');
  ok(!(await open()) && (await p.$eval('.filters select', (s) => s.selectedIndex)) === 1, 'tapping an option picks it and closes the sheet');
  ok(!(await p.evaluate(() => document.querySelector('.sample').textContent.includes('100 trades'))), 'the page really filters by it');

  const from = ".filters input[type='date']";
  await tap(from);
  ok(await open() && (await txt('.pick-h h2')) === 'From', 'tapping a date opens the calendar');
  const days = await p.$$eval('.pick-days button', (b) => [b.length, Number(getComputedStyle(b[0]).gridColumnStart) - 1]);
  const now = new Date();
  ok(days[0] === new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() && days[1] === new Date(now.getFullYear(), now.getMonth(), 1).getDay(), 'this month: right number of days, starting on the right weekday');
  await tap('.pick-x');
  ok(!(await open()) && (await p.$eval(from, (i) => i.value)) === '', 'X closes without changing anything');

  await tap(from);
  await tap('.pick-title');
  await wheel('Month', 'February'); await wheel('Year', '2028');
  await shot('month');
  await tap('.pick-title');
  ok((await txt('.pick-title')) === 'February 2028' && (await p.$$('.pick-days button')).length === 29, 'month and year wheels: February 2028 has 29 days');
  await tap('.pick [aria-label="Previous month"]'); await tap('.pick [aria-label="Previous month"]');
  ok((await txt('.pick-title')) === 'December 2027', 'the arrows cross the year');
  await tap('.pick-days button:nth-of-type(15)');
  await shot('calendar');
  await tap('.pick-h .btn-primary');
  ok((await p.$eval(from, (i) => i.value)) === '2027-12-15', 'Done fills the date in');
  await tap(from);
  const cardBox = await (await p.$('.pick-card')).boundingBox();
  await p.touchscreen.tap(cardBox.x - 6, cardBox.y + 200); await wait(300);
  ok(await open(), 'a tap in the margin inside the sheet does not close it');
  await tap('.pick-title'); await wheel('Month', 'February'); await tap('.pick-h .btn-primary'); await wait(400);
  ok((await p.$eval(from, (i) => i.value)) === '2027-02-15', 'month wheel + Done saves the new month, not the old date');
  await tap(from); await tap('.pick-clear');
  ok((await p.$eval(from, (i) => i.value)) === '', 'Clear empties it');

  await tap(from);
  await p.touchscreen.tap(196, 40); await wait(400);
  ok(!(await open()), 'tapping beside the sheet closes it');
  const b = await (await p.$(from)).boundingBox();
  const f = await p.touchscreen.touchStart(b.x + 30, b.y + 10); await f.move(b.x + 30, b.y - 60); await f.end(); await wait(400);
  ok(!(await open()), 'scrolling with a finger on a field does not open it');

  // Date + time, inside a drawer
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await tap('[role="radio"]::-p-text(BACKTEST)');
  await tap('::-p-text(Add backtest trade)');
  const opened = ".drawer input[type='datetime-local']";
  await tap(opened);
  await tap('.pick-pill:last-child');
  await wheel('Hour', '12'); await wheel('Minute', '45'); await wheel('AM or PM', 'AM');
  await shot('time');
  ok((await txt('.pick-pill:last-child')) === '12:45 AM', 'time wheels: 12:45 AM');
  await wheel('Hour', '2'); await wheel('AM or PM', 'PM');
  await tap('.pick-pill'); await tap('.pick-days button:nth-of-type(3)'); await tap('.pick-h .btn-primary');
  const v = await p.$eval(opened, (i) => i.value);
  ok(/-03T14:45$/.test(v), `date and time land in the form (${v})`);
  ok(await p.$('.drawer') != null, 'the form behind it stays open');
  // Done right after a row is tapped, while the wheel still rolls: the tapped row is saved, not one it passes.
  await tap(opened); await tap('.pick-pill:last-child');
  await p.evaluate(() => { [...document.querySelectorAll('[aria-label="Minute"] button')].find((b) => b.textContent === '10').click(); document.querySelector('.pick-h .btn-primary').click(); });
  await wait(1500);
  ok((await p.$eval(opened, (i) => i.value)).endsWith('T14:10'), `Done while a wheel rolls saves the tapped minute (${await p.$eval(opened, (i) => i.value)})`);
  await tap(opened);
  await p.setViewport({ width: 280, height: 653, isMobile: true, hasTouch: true }); await wait(300);
  const fits = () => p.evaluate(() => { const d = document.querySelector('.pick'), r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && d.scrollWidth <= d.clientWidth; });
  ok(await fits(), 'fits a closed foldable (280 px)');
  await p.setViewport({ width: 852, height: 393, isMobile: true, hasTouch: true }); await wait(300);
  ok(await fits(), 'fits a phone held sideways');
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await p.setViewport({ width: 393, height: 852, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await wait(300);
  await shot('calendar-dark');

  const d = await browser.newPage();
  await d.setViewport({ width: 1280, height: 900 }); // room under the field for a six-row month (January 2027)
  await d.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  d.on('pageerror', (e) => errors.push(e.message));
  await (await d.waitForSelector(from)).click(); await wait(400);
  const gap = await d.evaluate((f) => { const a = document.querySelector(f).getBoundingClientRect(), b = document.querySelector('.pick-pop').getBoundingClientRect(); return [b.top - a.bottom, b.left - a.left, b.bottom <= innerHeight]; }, from);
  ok(Math.abs(gap[0] - 6) < 2 && Math.abs(gap[1]) < 2 && gap[2], `computer: the calendar opens right under the field (${gap})`);
  await d.screenshot({ path: `${OUT}/pc-calendar.png` });
  await d.click('.pick-days button:nth-of-type(9)'); await d.click('.pick-h .btn-primary'); await wait(300);
  ok((await d.$eval(from, (i) => i.value)).endsWith('-09'), 'computer: picking a day and Done fills it in');
  await d.click('.filters select'); await wait(400);
  await d.screenshot({ path: `${OUT}/pc-options.png` });
  await d.keyboard.press('ArrowDown'); await d.keyboard.press('Enter'); await wait(300);
  ok((await d.$eval('.filters select', (x) => x.selectedIndex)) === 1 && !(await d.$('.pick')), 'computer: arrow keys and Enter choose an option');
  ok((await d.evaluate(() => document.activeElement.tagName)) === 'SELECT', 'computer: after choosing, the focus is back on the field');
  await d.focus('.filters select'); await d.keyboard.press('Space'); await wait(300);
  ok(!!(await d.$('.pick-pop')), 'computer: Space opens it from the keyboard');
  await d.keyboard.press('Escape'); await wait(300);
  ok(!(await d.$('.pick')) && (await d.evaluate(() => document.activeElement.tagName)) === 'SELECT', 'computer: Escape closes it and returns to the field');
  await d.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await d.click('[role="radio"]::-p-text(BACKTEST)'); await d.click('::-p-text(Add backtest trade)');
  await (await d.waitForSelector(opened)).click(); await wait(400);
  const inside = await d.evaluate(() => { const r = document.querySelector('.pick').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
  ok(inside, 'computer: stays on the screen beside a field at the right edge');
  await d.click('.pick-pill:last-child'); await wait(300); await d.screenshot({ path: `${OUT}/pc-time.png` });
  await d.keyboard.press('Escape'); await wait(300);
  ok(!(await d.$('.pick')) && !!(await d.$('.drawer')), 'computer: Escape closes only the picker, not the form');
  ok(!errors.length, `no page errors ${errors[0] ?? ''}`);
} catch (e) { ok(false, e.message); await shot('fail'); }
await browser.close();
