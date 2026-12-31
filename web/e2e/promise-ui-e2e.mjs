// The promise badge and the dialog that sets one: careful check, lock, 20 s open, fold, several promises, phones, no motion.
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2], WEB = process.argv[3];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = async () => (await (await fetch(`${B}/api/promises`)).json()).promises;
const sql = (q) => execFileSync(process.execPath, [`${WEB}/node_modules/wrangler/bin/wrangler.js`, 'd1', 'execute', 'tradegate', '--local', '--persist-to', process.env.PERSIST, '--command', q], { cwd: WEB, stdio: 'pipe' });
const browser = await puppeteer.launch({ executablePath: process.env.E2E_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
let p = await browser.newPage();
// The AI is faked, so the suite is repeatable and uses none of the daily free allowance.
await p.evaluateOnNewDocument(() => {
  const real = window.fetch;
  window.fetch = async (u, o) => (u === '/api/promise-ai' ? new Response(JSON.stringify(window.__ai.body), { status: window.__ai.status, headers: { 'content-type': 'application/json' } }) : real(u, o));
});
const ai = (status, body) => p.evaluate((x) => { window.__ai = x; }, { status, body });
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const until = (s, timeout = 20000) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, s);
const press = (name) => p.evaluate((n) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim().startsWith(n)).at(-1).click(), name);
const lockable = () => p.$eval('.pd-lock', (b) => !b.disabled);
const open = () => p.$('.pb-card').then(Boolean);
const wide = () => p.evaluate((w) => document.documentElement.scrollWidth - w, p.viewport().width); // the real width: mobile browsers widen innerWidth to what overflows
const go = (path) => p.goto(B + path, { waitUntil: 'networkidle0' });
try {
  await p.setViewport({ width: 1280, height: 900 });
  await go('/dashboard'); await until('Set a promise');
  await p.screenshot({ path: `${OUT}/empty.png` });
  await press('Set a promise'); await until('What do you promise?');
  // own words → the AI's suggestion, reviewed and edited
  await p.type('.pd textarea', 'only gold for 3 months, 2 trades a day, wait after a loss');
  await ai(502, { error: 'The AI is not available right now. Try again later.' });
  await press('Turn into a rule'); await until('not available right now');
  ok(await p.$eval('.pd textarea', (t) => t.value.startsWith('only gold')), 'an AI error keeps what you wrote');
  await ai(200, { docs: [{ kind: 'pairs', pairs: ['XAUUSD'] }, { kind: 'daily', max: 2 }], length: '3m', missed: 'waiting after a loss' });
  await press('Turn into a rule'); await until('Is this what you meant?');
  const sug = await p.$eval('.pd', (d) => d.innerText);
  ok(sug.includes('only gold for 3 months') && sug.includes('Not covered: waiting after a loss'), 'it shows your words and what the app cannot enforce');
  ok(await p.$eval('.pd-picks [aria-pressed=true]', (b) => b.textContent) === 'Trade only XAUUSD' && await p.$eval('[aria-label="For how long?"] [aria-checked=true]', (b) => b.textContent) === '3 months', 'the form is filled in from it');
  await p.screenshot({ path: `${OUT}/words.png` });
  await press('At most 2 trades'); await sleep(200);
  await p.click('.pd input[inputmode=numeric]', { clickCount: 3 }); await p.type('.pd input[inputmode=numeric]', '1');
  await press('Check it'); await until("This can't be undone");
  ok((await p.$eval('.pd-promise', (e) => e.textContent)) === 'At most 1 trade a day' && (await list()).length === 0, 'you can change it, and what you changed is what gets checked; nothing is locked by the AI');
  await press('Go back'); await sleep(200);
  await press('12 months'); await sleep(200);
  ok(!(await p.$('.pd-lock')) && await p.$eval('[aria-label="For how long?"] [aria-checked=true]', (b) => b.textContent) === '12 months', 'picking a length stays on the form');
  await p.focus('.pd input[inputmode=numeric]'); await p.keyboard.press('Enter'); await until("This can't be undone");
  ok((await p.$eval('.pd dl', (e) => e.innerText)).includes(String(new Date().getUTCFullYear() + 1)) && Math.round((Date.parse(await p.$eval('.pd dl strong', (e) => e.textContent.split(',')[0])) - Date.now()) / 864e5) > 300, 'Enter checks it with the length you picked');
  await press('Go back'); await sleep(200);
  await ai(200, { docs: [], length: '', missed: 'waiting after a loss' });
  await p.select('.pd select', 'own'); await sleep(200); await press('Turn into a rule'); await until("can't enforce this one");
  await press('Keep as a reminder'); await until("This can't be undone");
  ok((await p.$eval('.pd', (d) => d.innerText)).includes('only reminds you'), 'what it cannot enforce can stay as a reminder');
  await p.keyboard.press('Escape'); await sleep(300); await press('Set a promise'); await until('What do you promise?');
  await p.select('.pd select', 'pairs'); await sleep(200);
  await press('Check it'); await until('Pick at least one pair');
  ok(true, 'a pair must be picked first');
  await press('XAUUSD'); await sleep(200); await p.screenshot({ path: `${OUT}/dialog.png` });
  await press('Check it'); await until("This can't be undone");
  const said = await p.$eval('.pd', (e) => e.innerText);
  const end = new Date(); const day = end.getUTCDate(); end.setUTCDate(1); end.setUTCMonth(end.getUTCMonth() + 6); end.setUTCDate(Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()));
  const shownEnd = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  ok(said.includes(shownEnd) && said.includes('any pair except XAUUSD') && said.includes('Trade only XAUUSD'), `the check screen shows the end (${shownEnd}) and what is blocked`);
  await p.screenshot({ path: `${OUT}/check.png` });
  await p.click('.pd-sure input');
  ok(!(await lockable()), 'ticked, but the 10 seconds are not over: still closed');
  await sleep(10_800);
  ok(await lockable(), 'after 10 seconds it can be locked');
  await p.click('.pd-sure input'); ok(!(await lockable()), 'without the tick it cannot');
  ok((await list()).length === 0, 'nothing is locked yet');
  await press('Go back'); await sleep(200);
  ok(await p.$eval('.pd-picks [aria-pressed=true]', (b) => b.textContent) === 'XAUUSD', 'going back keeps what was filled in');
  await press('Check it'); await until("This can't be undone"); await p.click('.pd-sure input'); await sleep(10_800);
  await p.click('.pd-lock'); await p.waitForSelector('.pb-card');
  const saved = await list();
  ok(saved.length === 1 && saved[0].ends_at.slice(0, 10) === end.toISOString().slice(0, 10), 'locked once, with the end that was shown');
  ok((await p.$eval('.pb-card', (e) => e.innerText)).includes('Trade only XAUUSD'), 'the badge shows it');
  const left = Math.ceil((Date.parse(saved[0].ends_at) - Date.parse(saved[0].starts_at)) / 864e5);
  ok((await p.$eval('.pb-card', (e) => e.innerText)).includes(`${left} days left`), `it counts ${left} days`);
  await p.mouse.move(1200, 850); await sleep(900); await p.screenshot({ path: `${OUT}/open-light.png` });

  // open 20 s, carried over to the next page, not folding while focused
  await go('/trades'); ok(await open(), 'still open on the next page');
  await p.focus('.pb-add'); await sleep(21_000); ok(await open(), 'stays open while it has the focus');
  await p.evaluate(() => document.activeElement.blur()); await p.waitForSelector('.pb-pill', { timeout: 21_000 });
  ok(true, 'then folds to the pill'); await p.screenshot({ path: `${OUT}/folded.png` });
  await go('/dashboard'); await p.waitForSelector('.pb-pill');
  const edge = await p.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect().toJSON(); return { pill: b('.pb-pill'), unit: b('[aria-label=Unit] .seg'), sub: b('.page-h p') }; });
  ok(edge.pill.top > edge.sub.bottom && Math.abs(edge.pill.bottom - edge.unit.bottom) <= 1, `the pill is under the subtitle, level with the Unit box (${[edge.sub.bottom, edge.pill.top, edge.pill.bottom, edge.unit.bottom].map((x) => x?.toFixed(1))})`);
  await p.screenshot({ path: `${OUT}/inline.png`, clip: { x: 0, y: 0, width: 1280, height: 260 } });
  await go('/journal'); await p.waitForSelector('.pb-pill'); ok(!(await open()), 'the next page starts folded');
  await p.focus('.pb-pill'); await p.keyboard.press('Enter'); await p.waitForSelector('.pb-card');
  ok(await p.evaluate(() => document.activeElement.classList.contains('pb-fold')), 'opens from the keyboard and keeps the focus');
  await p.keyboard.press('Enter'); await p.waitForSelector('.pb-pill');

  // several, one ended yesterday, a long one on the smallest phone, without motion
  const long = 'Wait'.repeat(15) + ' for the four hour candle to close before I touch it, every time';
  const row = (kind, doc, from, to) => `('${crypto.randomUUID()}', '${kind}', '${JSON.stringify(doc)}', '${new Date(Date.now() + from * 864e5).toISOString()}', '${new Date(Date.now() + to * 864e5).toISOString()}')`;
  sql(`INSERT INTO promises (id, kind, doc, starts_at, ends_at) VALUES ${row('own', { kind: 'own', text: long.slice(0, 120) }, -3, 20)}, ${row('daily', { kind: 'daily', max: 2 }, -30, -1)}, ${row('daily', { kind: 'daily', max: 3 }, -60, -30)}`);
  await p.close(); p = await browser.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await p.setViewport({ width: 280, height: 700, isMobile: true, hasTouch: true });
  await go('/dashboard'); await p.waitForSelector('.pb-card');
  ok((await p.$$('.pb-dots button')).length === 3, 'three on the badge: two running, one just ended; the old one is gone');
  ok((await p.$eval('.pb-slide.is-on', (e) => e.innerText)).includes('Reminder only'), 'own words are marked as a reminder');
  ok(await wide() <= 0, `no sideways scroll at 280 px (${await wide()})`);
  await p.screenshot({ path: `${OUT}/long-280.png` });
  ok(await p.evaluate(() => document.getAnimations().filter((a) => a.animationName?.startsWith('pb-')).length) === 0, 'reduced motion: nothing moves');
  await p.click('.pb-dots button:last-child'); await p.waitForFunction(() => /Completed[^]*Kept all the way/.test(document.querySelector('.pb-slide.is-on').innerText), { timeout: 5000 });
  ok(true, 'the one that ended reads Completed');
  await p.click('.pb-fold'); await p.waitForSelector('.pb-pill'); ok(await wide() <= 0, 'the pill fits 280 px too');
  await p.click('.pb-pill'); await p.waitForSelector('.pb-add'); await p.click('.pb-add'); await until('What do you promise?');
  ok(!(await p.$$eval('.pd select option', (o) => o.map((x) => x.value))).includes('pairs'), 'a second pairs promise is not offered');
  await p.select('.pd select', 'hours'); await sleep(200);
  ok(await p.$eval('.pd', (d) => d.scrollWidth <= d.clientWidth), 'the dialog fits 280 px'); await p.screenshot({ path: `${OUT}/dialog-280.png` });
  for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) await press(d);
  await press('Check it'); await until('could not enter a single live trade');
  ok(true, 'Saturday only is refused: with gold that would block everything');
  await press('Mon'); await press('Check it'); await until("This can't be undone");
  const about = await p.$eval('.pd', (d) => d.innerText);
  ok(about.includes('pending order') && about.includes('Trade only XAUUSD, until'), 'the check screen warns about pending orders and lists what is already locked');
  const y = await p.evaluate(() => ['.pd-promise', '.pd .banner.warn', '.pd-sure', '.pd-lock'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
  ok(y.every((v, i) => !i || v > y[i - 1]), `phone: the promise, then the warning, then the tick, then Lock (${y})`);
  await p.screenshot({ path: `${OUT}/check-280.png` });

  // looks: dark, with motion
  await p.close(); p = await browser.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await fetch(`${B}/api/settings/theme`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"value":"dark"}' });
  await p.evaluateOnNewDocument(() => localStorage.setItem('tg-theme', 'dark'));
  for (const [w, h] of [[1280, 800], [390, 800]]) {
    await p.setViewport({ width: w, height: h }); await go('/dashboard'); await p.waitForSelector('.pb-card');
    await p.click('.pb-dots button:nth-of-type(2)'); await p.mouse.move(5, h - 5); await sleep(1300);
    await p.screenshot({ path: `${OUT}/dark-${w}.png` });
  }
  ok(await p.evaluate(() => document.getAnimations().some((a) => a.animationName === 'pb-breathe')), 'the glow breathes');
  // it moves on by itself, slides and pops on arrival; a click goes to that promise and stays
  await p.evaluate(() => sessionStorage.removeItem('tg-promise-open')); await p.setViewport({ width: 700, height: 500 }); await go('/dashboard'); await p.waitForSelector('.pb-card');
  await p.click('.pb-fold'); await p.waitForSelector('.pb-pill'); await p.click('.pb-pill'); await p.waitForSelector('.pb-card'); // opened by hand: the mouse now rests on the card
  const at = () => p.$$eval('.pb-dots button', (b) => b.findIndex((x) => x.getAttribute('aria-pressed') === 'true'));
  const shift = () => p.$eval('.pb-track', (e) => new DOMMatrix(getComputedStyle(e).transform).e / e.clientWidth);
  ok(await at() === 0, 'it starts on the first');
  await p.waitForFunction(() => document.querySelectorAll('.pb-dots button')[1].getAttribute('aria-pressed') === 'true', { timeout: 7000, polling: 20 });
  await sleep(120); const mid = await shift();
  ok(mid < 0 && mid > -1, `it moves on by itself, sliding (part way: ${mid.toFixed(2)})`);
  ok(await p.evaluate(() => ['pb-travel', 'pb-pop', 'pb-burst'].every((n) => document.getAnimations({ subtree: true }).some((a) => a.animationName === n))), 'the marker travels, pops and bursts');
  const bar = () => p.$eval('.pb-slide.is-on .pb-bar', (b) => { const f = b.querySelector('span i').getBoundingClientRect(), t = b.getBoundingClientRect(); return (f.right - t.left) / t.width; });
  const early = await bar(); await sleep(60);
  ok(early < 0.005, `the bar starts from the beginning (${early.toFixed(3)})`);
  await sleep(500); await p.screenshot({ path: `${OUT}/burst.png`, clip: { x: 0, y: 60, width: 640, height: 300 } });
  await sleep(1000); await p.screenshot({ path: `${OUT}/pop.png`, clip: { x: 0, y: 60, width: 640, height: 300 } });
  await sleep(1700);
  ok(await p.$$eval('.pb-tip > *', (e) => e.every((x) => getComputedStyle(x).opacity === '0')), 'after the pop the bar is back to normal');
  await p.click('.pb-dots button:nth-of-type(3)'); await sleep(7000);
  ok(await at() === 2 && Math.abs(await shift() + 2) < 0.01, 'a clicked dot slides to its promise and stays there');
  ok(await p.$$eval('.pb-slide', (s) => s.filter((x) => !x.inert).length) === 1, 'only the shown one can be read or reached');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); console.log((await p.evaluate(() => document.body.innerText)).slice(0, 1500)); }
await browser.close();
