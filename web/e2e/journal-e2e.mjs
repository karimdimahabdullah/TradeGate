// Phase 6 weekly journal: API boundary, create week, paste screenshot, autosave, trade review link, offline, 2nd device.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }

// ---- API boundary ----
const IMG = crypto.randomUUID();
let r = await fetch(`${B}/api/images/${IMG}`, { method: 'PUT', body: '<svg onload="alert(1)"></svg>' + ' '.repeat(40) });
ok(r.status === 400, 'API: SVG/HTML upload rejected (400)');
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(60).fill(7)]);
r = await fetch(`${B}/api/images/${IMG}`, { method: 'PUT', headers: { 'content-type': 'text/html' }, body: png });
ok(r.ok, 'API: PNG bytes accepted even with a lying content-type header');
r = await fetch(`${B}/api/images/${IMG}`);
const back = new Uint8Array(await r.arrayBuffer());
ok(r.headers.get('content-type') === 'image/png' && r.headers.get('x-content-type-options') === 'nosniff' && back.length === png.length && back[59] === 7,
  'API: image served back byte-identical as image/png with nosniff');
r = await fetch(`${B}/api/journal/${crypto.randomUUID()}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'x' }) });
ok(r.status === 400, 'API: malformed journal week rejected (400)');

// Trade opened in the coming week (Tue 8 Dec 2026) so it shows up for review
const tradeId = crypto.randomUUID();
const iso = (d) => new Date(d).toISOString();
await fetch(`${B}/api/rules`); // a fresh database gets its rule set on first read; trades reference it
r = await fetch(`${B}/api/trades/${tradeId}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
  id: tradeId, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1, entry_ticked: ['E1'], override: false, broken_rules: [],
  entry_price: 2000, sl: 1990, tp: 2030, risk_pct: 1, opened_at: iso(Date.UTC(2026, 11, 8, 9)), exit_price: 2020, closed_at: iso(Date.UTC(2026, 11, 8, 15)),
  exit_reason: 'trailed stop', exit_ticked: ['X1'], result_r: 2, pnl: null, notes: null, screenshot_url: null,
  created_at: iso(Date.UTC(2026, 11, 8, 9)), updated_at: iso(Date.UTC(2026, 11, 8, 16)), logged_at: iso(Date.UTC(2026, 11, 8, 16)), deleted_at: null,
}) });
ok(r.ok, `seed: the week's trade saved (${r.status})`);

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: process.env.HEADFUL ? false : true, slowMo: process.env.HEADFUL ? 30 : 0 });
// The week expectations below (Week 1 = 6–12 Dec 2026) assume today is Sat 12 Dec 2026: pin the page clock there, still
// ticking, so the suite passes on any date (it failed on Sun 13 Dec, when "New journal" rightly offers the next week).
const pinClock = (pg) => pg.evaluateOnNewDocument((t0) => {
  const shift = t0 - Date.now(), R = Date;
  globalThis.Date = class extends R { constructor(...a) { super(...(a.length ? a : [R.now() + shift])); } static now() { return R.now() + shift; } };
}, Date.UTC(2026, 11, 12, 12));
const p = await browser.newPage();
await pinClock(p);
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
const text = () => p.evaluate(() => document.body.innerText);
// Pastes a generated 1600×900 PNG "chart" into the n-th screenshot block.
const paste = (n, color) => p.evaluate(async (n, color) => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 900); g.strokeStyle = color; g.lineWidth = 6;
  g.beginPath(); for (let x = 0; x < 1600; x += 40) g.lineTo(x, 450 + Math.sin(x / 90) * 250); g.stroke();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'chart.png', { type: 'image/png' }));
  document.querySelectorAll('.shots')[n].dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, n, color);

try {
  await p.goto(`${B}/journal`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => document.body.innerText.includes('No journal weeks yet'));
  // Desktop menu: a slim icon rail that opens over the page on hover, so pages get the width.
  const rail = () => p.evaluate(() => ({ w: Math.round(document.querySelector('.side').getBoundingClientRect().width),
    label: getComputedStyle(document.querySelector('.side .nav-item span')).position, pageLeft: Math.round(document.querySelector('.page').getBoundingClientRect().left),
    named: [...document.querySelectorAll('.side nav .nav-item')].every((a) => a.textContent.trim().length > 0) }));
  const r0 = await rail();
  ok(r0.w === 64 && r0.label === 'absolute' && r0.pageLeft === 64 && r0.named, `menu closed: 64 px icon rail, page starts at ${r0.pageLeft}px, links keep their names`);
  await p.hover('.side');
  await wait(400);
  const r1 = await rail();
  ok(r1.w === 240 && r1.label !== 'absolute' && r1.pageLeft === 64, `hovering opens the menu over the page (${r1.w} px, page not pushed)`);
  await p.mouse.move(900, 500);
  await wait(400);
  ok((await rail()).w === 64, 'moving away closes it again');
  await p.click('::-p-text(New journal)');
  await p.waitForSelector('.new-journal input[type=date]');
  ok(await p.evaluate(() => document.querySelector('.new-journal input[type=date]').value) === '2026-12-06', 'first New journal: date picker defaults to this week, shown as its Sunday (6 Dec)');
  await p.click('::-p-text(Create journal)');
  await p.waitForSelector('.week-h');
  ok((await text()).includes('6–12 Dec 2026') && await p.evaluate(() => document.querySelector('.week-num input').value === '1'), 'New week on a Sunday → the coming week (Week 1 · 6–12 Dec 2026)');
  await p.click('[role="tab"]::-p-text(Sunday)');
  await p.type('.jtext .rich-edit', 'I trade only two pairs. Context first, then pullbacks. <b onclick=x>tag</b>');
  // Formatting: selecting words opens a bar; the formatting shows in the box, never as asterisks.
  const select = (w) => p.evaluate((w) => { const box = document.querySelector('.jtext .rich-edit'); box.focus(); const t = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); while (t.nextNode()) { const i = t.currentNode.data.indexOf(w); if (i >= 0) { getSelection().setBaseAndExtent(t.currentNode, i, t.currentNode, i + w.length); return; } } throw new Error('not found: ' + w); }, w);
  const tap = async (name) => { await p.waitForSelector('.rich-pop'); await p.click(`.rich-pop ::-p-text(${name})`); await wait(80); };
  ok(!(await p.$('.rich-pop')), 'no bar while nothing is selected');
  await select('two pairs'); await tap('Bold');
  ok(await p.$eval('.rich-pop button', (x) => x.getAttribute('aria-pressed')) === 'true', 'the bar shows what the selection already has');
  await p.screenshot({ path: `${OUT}/format-bar.png` });
  await select('pullbacks'); await p.keyboard.down('Control'); await p.keyboard.press('i'); await p.keyboard.up('Control');
  const swatch = async (c) => { await tap('Highlight'); await p.click(`.rich-pop [aria-label="${c}"]`); await wait(80); };
  await select('first'); await swatch('yellow');
  await select('then'); await swatch('green'); await swatch('blue');
  await select('Con'); await tap('Bold');
  await select('trade'); await swatch('pink'); await tap('Highlight'); await p.screenshot({ path: `${OUT}/format-colours.png` }); await tap('Remove');
  const html = () => p.$eval('.jtext .rich-edit', (e) => ({ b: [...e.querySelectorAll('b')].map((x) => x.textContent).join(), i: e.querySelector('i')?.textContent, m: [...e.querySelectorAll('span')].filter((x) => x.style.backgroundColor.startsWith('rgb(')).map((x) => `${x.textContent}:${x.style.backgroundColor}`).join('|'), text: e.innerText }));
  const f1 = await html();
  ok(f1.b === 'two pairs,Con' && f1.i === 'pullbacks' && f1.m === 'first:rgb(254, 240, 138)|then:rgb(191, 219, 254)' && !/[*=]{1,2}\w/.test(f1.text.replace('onclick=x', '')), `bold, italic, highlight in colours, colour changed, highlight removed: ${JSON.stringify(f1)}`);
  await p.click('.week-title .muted');
  await wait(100);
  ok(!(await p.$('.rich-pop')), 'clicking away closes the bar');
  await p.click('.jtext .rich-edit'); await p.keyboard.down('Control'); await p.keyboard.press('End'); await p.keyboard.up('Control'); await p.keyboard.type(' More.');
  await p.keyboard.press('Enter'); await p.keyboard.type('Held support'); await select('Held support'); await tap('List'); await tap('Dots');
  await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('Broke out'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  await p.keyboard.type('Plan A'); await select('Plan A'); await tap('List'); await tap('Numbers'); await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('Plan B'); await p.keyboard.press('Enter'); await p.keyboard.type('Oops'); await select('Oops'); await tap('List'); await tap('No list'); await p.keyboard.press('End'); await p.keyboard.press('Enter');
  await p.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/html', '<h1>Pasted <b>big</b></h1>'); dt.setData('text/plain', 'Pasted one\nPasted two'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await wait(900);
  const storedText = () => p.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('tradegate'); q.onsuccess = () => r(q.result); }); return new Promise((r) => { const q = db.transaction('weeks').objectStore('weeks').getAll(); q.onsuccess = () => r(q.result.find((w) => !w.deleted_at).doc.analysis.intro); }); });
  const want = 'I trade only **two pairs**. **Con**\u200btext ==first==, ==(blue)then== *pullbacks*. <b onclick=x>tag</b> More.\n- Held support\n- Broke out\n1. Plan A\n2. Plan B\nOops\nPasted one\nPasted two';
  ok(await storedText() === want, `stored in the same format as before, pasted text plain → ${JSON.stringify(await storedText())}`);
  await p.click('::-p-text(Buy scenario)');
  await wait(200);
  ok(await p.evaluate(() => [...document.querySelectorAll('.scenario-name')].some((i) => i.value === 'XAUUSD 4hr buy scenario 1')), 'scenario auto-named "XAUUSD 4hr buy scenario 1"');
  await paste(0, '#2563eb'); // XAUUSD weekly chart
  await p.waitForSelector('.thumb img', { timeout: 15000 });
  const thumb = await p.evaluate(() => new Promise((res) => { const i = document.querySelector('.thumb img'); i.complete ? res(i.naturalWidth) : (i.onload = () => res(i.naturalWidth)); }));
  ok(thumb === 1600, `Ctrl+V paste adds the screenshot (shown at ${thumb}px wide)`);
  const stored = await p.evaluate(async () => {
    const req = indexedDB.open('tradegate');
    const dbh = await new Promise((r) => (req.onsuccess = () => r(req.result)));
    const all = await new Promise((r) => { const q = dbh.transaction('images').objectStore('images').getAll(); q.onsuccess = () => r(q.result); });
    return all.map((x) => ({ type: x.blob.type, size: x.blob.size }));
  });
  ok(stored.length === 1 && stored[0].type === 'image/webp' && stored[0].size < 1_200_000, `screenshot compressed to WebP (${stored[0]?.size} bytes) and stored locally`);
  await p.click('.thumb-img');
  ok(!!(await p.$('.lightbox')), 'clicking a thumbnail opens it full size');
  await p.keyboard.press('Escape');
  // Each screenshot gets its own description, under the picture.
  ok(await p.evaluate(() => [...document.querySelectorAll('.thumb')].every((t) => t.querySelector('.thumb-cap .rich-edit') && !t.querySelector('input[type^=date]'))), 'every screenshot has its own description box, and no date field');
  await p.type('.shots .thumb .thumb-cap .rich-edit', 'Weekly '); await p.keyboard.down('Control'); await p.keyboard.press('b'); await p.keyboard.up('Control'); await p.keyboard.type('support'); await p.keyboard.down('Control'); await p.keyboard.press('b'); await p.keyboard.up('Control'); await p.keyboard.type(' held; looking for longs.');
  await p.click('.week-h');
  await p.waitForFunction(() => document.querySelector('.week-h [role="status"]').textContent === 'Saved', { timeout: 5000 });
  await wait(1500);
  await p.screenshot({ path: `${OUT}/journal-sunday.png`, fullPage: true });

  await p.reload({ waitUntil: 'networkidle0' });
  await p.waitForSelector('.week-h');
  await p.click('[role="tab"]::-p-text(Sunday)');
  ok(await p.evaluate(() => document.querySelector('.jtext .rich-edit')?.textContent.startsWith('I trade only two pairs')), 'text autosaved (still there after reload)');
  ok(await p.evaluate(() => document.querySelector('.shots .thumb .thumb-cap .rich-edit b')?.textContent === 'support'),
    "a screenshot's description is saved and editable under it after reload");
  await p.click('.shots .thumb .thumb-img');
  await p.waitForSelector('.lightbox');
  ok(await p.evaluate(() => document.querySelector('.lightbox-cap')?.textContent.includes('Weekly support held')), 'the full-size view shows the description');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.lightbox'));

  await p.click('[role="tab"]::-p-text(Saturday)');
  await p.waitForFunction(() => document.querySelectorAll('.treview').length === 1, { timeout: 8000 });
  ok(/Tuesday,? 8 December|Tuesday, December 8/.test(await text()), 'the week’s LIVE trade is listed under its day for review');
  const scenVal = await p.evaluate(() => [...document.querySelector('.scen-sel select').options].find((o) => o.text === 'XAUUSD 4hr buy scenario 1')?.value);
  await p.select('.scen-sel select', scenVal);
  await p.type('.treview > .jtext .rich-edit', 'Normal trade, trailed on structure.');
  await wait(1500);
  await p.screenshot({ path: `${OUT}/journal-saturday.png`, fullPage: true });

  // Offline: write + paste a pre-entry screenshot, reload offline, reconnect
  await p.setOfflineMode(true);
  await p.type('.treview > .jtext .rich-edit', ' Written offline.');
  const preIdx = await p.evaluate(() => [...document.querySelectorAll('.shots')].findIndex((s) => s.querySelector('.shots-h').textContent === 'Pre-entry screenshot'));
  await paste(preIdx, '#dc2626');
  await p.waitForFunction(() => document.querySelectorAll('.treview .thumb img').length === 1, { timeout: 15000 });
  await wait(1500);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.waitForSelector('.week-h', { timeout: 15000 });
  await p.click('[role="tab"]::-p-text(Saturday)');
  await p.waitForSelector('.treview');
  ok(await p.evaluate(() => [...document.querySelectorAll('.treview > .jtext')].some((j) => j.textContent.includes('Written offline.')) && document.querySelectorAll('.treview .thumb').length === 1),
    'offline text and screenshot survive an offline reload');
  await p.setOfflineMode(false);
  await p.evaluate(() => dispatchEvent(new Event('online')));
  await p.waitForFunction(() => document.body.innerText.includes('Synced'), { timeout: 20000 });
  const server = await (await fetch(`${B}/api/journal?since=`)).json();
  const sw = server.weeks.find((w) => w.number === 1);
  const allImgs = sw ? [...sw.doc.analysis.pairs.flatMap((x) => [...x.weekly.images, ...x.daily.images]), ...sw.doc.review.pairs.flatMap((x) => x.h4.images), ...sw.doc.review.trades.flatMap((t) => [...t.preImages, ...t.postImages])] : [];
  ok(sw && sw.doc.review.trades[0].text.includes('Written offline.') && sw.doc.review.trades[0].scenarioId, 'after reconnecting the server has the offline text and the scenario link');
  ok(Object.values(sw?.doc.captions ?? {}).some((t) => t.includes('Weekly **support** held')), 'the screenshot description is stored on the server (other devices, backup, PDF)');
  const imgOk = await Promise.all(allImgs.map(async (id) => (await fetch(`${B}/api/images/${id}`)).status));
  ok(allImgs.length === 2 && imgOk.every((s) => s === 200), `both screenshots uploaded to the server (${imgOk.join(', ')})`);

  const ctx = await browser.createBrowserContext();
  const p2 = await ctx.newPage();
  await pinClock(p2);
  await p2.setViewport({ width: 1366, height: 900 });
  await p2.goto(`${B}/journal`, { waitUntil: 'networkidle0' });
  await p2.waitForSelector('.week-card-open', { timeout: 20000 });
  await p2.click('.week-card-open');
  await p2.waitForSelector('.week-read', { timeout: 20000 });
  await p2.click('::-p-text(Edit)');
  await p2.waitForSelector('.week-h [role="status"]', { timeout: 20000 });
  await p2.click('[role="tab"]::-p-text(Sunday)');
  await p2.waitForSelector('.thumb img');
  const w2 = await p2.evaluate(() => new Promise((res) => { const i = document.querySelector('.thumb img'); i.onerror = () => res(0); i.complete ? res(i.naturalWidth) : (i.onload = () => res(i.naturalWidth)); }));
  ok(w2 === 1600 && await p2.evaluate(() => document.querySelector('.jtext .rich-edit')?.textContent.startsWith('I trade only two pairs')), `second device shows the text and loads the screenshot from the server (${w2}px)`);
  await ctx.close();

  // Save & close → the finished week as one readable page; All weeks → the cards (week, dates, month, a screenshot).
  await p.click('::-p-text(Save & close)');
  await p.waitForSelector('.week-read .read-doc');
  const page1 = await p.evaluate(() => document.querySelector('.read-doc').innerText);
  ok(page1.includes('Sunday · Analysis & scenarios') && page1.includes('I trade only two pairs') && !(await p.$('.week-read .rich-edit')),
    'Save & close shows the week as a finished page (no form fields)');
  ok(await p.evaluate(() => { const v = document.querySelector('.read-doc .rich-out'); return v && v.querySelector('strong')?.textContent === 'two pairs' && v.querySelector('em')?.textContent === 'pullbacks' && v.querySelector('mark')?.textContent === 'first' && v.querySelectorAll('ul li').length === 2 && v.querySelectorAll('ol li').length === 2 && !!v.querySelector('mark.m-blue'); }),
    'the finished page shows bold, italic, highlight colours and both lists');
  ok(await p.evaluate(() => !document.querySelector('.read-doc .rich-out b') && document.querySelector('.read-doc .rich-out').textContent.includes('<b onclick=x>tag</b>')), 'typed HTML stays harmless text');
  ok(await p.evaluate(() => document.querySelector('.read-shot figcaption')?.textContent.includes('Weekly support held') && !!document.querySelector('.read-shot img')),
    'the finished page shows each screenshot with its description');
  ok(page1.includes('Trades this week') && page1.includes('Written offline.') && page1.includes('Scenario: XAUUSD 4hr buy scenario 1') && await p.evaluate(() => document.querySelectorAll('.read-shot img').length === 2),
    'the finished page shows a written-up trade with its scenario and screenshot');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.read-shot .thumb-img')).borderTopWidth === '0px' && getComputedStyle(document.querySelector('.read-doc h2')).borderBottomWidth === '0px'), 'pictures sit on the page without a frame, headings without a line');
  await p.click('[aria-label="All weeks"]');
  await p.waitForSelector('.week-card');
  const card = await p.evaluate(() => document.querySelector('.week-card').innerText);
  ok(/Week 1/.test(card) && card.includes('6–12 Dec 2026') && card.includes('December 2026'), `Save & close → card with week, dates and month (${card.replace(/\n/g, ' | ')})`);
  ok(await p.evaluate(() => new Promise((res) => { const i = document.querySelector('.week-card img'); if (!i) return res(false); i.complete ? res(i.naturalWidth > 0) : (i.onload = () => res(true), i.onerror = () => res(false)); })),
    'card thumbnail is one of the week\'s screenshots');
  ok(new URL(p.url()).search === '', 'closing returns to /journal');
  await p.click('.week-card-open');
  await p.waitForSelector('.week-read .read-doc');
  ok(new URL(p.url()).searchParams.has('week') && !new URL(p.url()).searchParams.has('edit'), 'clicking a card opens the finished page');
  ok(await p.evaluate(() => document.querySelector('.week-read .week-h > button:first-child')?.getAttribute('aria-label') === 'All weeks'), 'a back arrow leads from the week to the cards');
  await p.click('::-p-text(Edit)');
  await p.waitForSelector('.week-h [role="status"]');
  await p.click('[role="tab"]::-p-text(Sunday)');
  ok(await p.evaluate(() => document.querySelector('.jtext .rich-edit')?.textContent.startsWith('I trade only two pairs')), 'Edit opens the form with the text, ready to change');
  await p.goBack();
  await p.waitForSelector('.week-read .read-doc');
  await p.goBack();
  await p.waitForSelector('.week-card');
  ok(true, 'Back steps form → finished page → cards');
  await p.click('::-p-text(New journal)');
  await p.waitForSelector('.new-journal input[type=date]');
  ok(await p.evaluate(() => document.querySelector('.new-journal input[type=date]').value) === '2026-12-13', 'New journal: date defaults to the week after the last journal (Sunday 13 Dec)');
  await p.evaluate(() => { const i = document.querySelector('.new-journal input[type=date]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '2026-12-09'); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(200);
  ok(await p.evaluate(() => document.querySelector('.new-journal').innerText.includes('already have a journal') && document.querySelector('.new-journal button[type=submit]').disabled), 'picking a day of an existing week is refused');
  await p.evaluate(() => { const i = document.querySelector('.new-journal input[type=date]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '2026-12-16'); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(200);
  await p.click('::-p-text(Create journal)');
  await p.waitForSelector('.week-h');
  ok((await text()).includes('13–19 Dec 2026') && await p.evaluate(() => document.querySelector('.week-num input').value === '2'), 'a picked Wednesday → that week (Week 2 · 13–19 Dec 2026)');
  await p.click('::-p-text(Save & close)');
  await p.waitForSelector('.week-read');
  await p.click('[aria-label="All weeks"]');
  await p.waitForFunction(() => document.querySelectorAll('.week-card').length === 2);
  // Search: an icon that opens on hover, ready to type
  const boxW = () => p.$eval('.search', (e) => Math.round(e.getBoundingClientRect().width));
  ok(await boxW() === 40, 'journal search rests as an icon');
  await p.hover('.search'); await wait(400);
  ok(await boxW() > 200 && await p.evaluate(() => document.activeElement.matches('.search input')), 'hovering opens it, ready to type');
  await p.keyboard.type('week 1'); await wait(150);
  ok(await p.evaluate(() => document.querySelectorAll('.week-card').length === 1), 'searching "week 1" leaves that week only');
  await p.screenshot({ path: `${OUT}/journal-search.png` });
  await p.evaluate(() => document.querySelector('.search input').select()); await p.keyboard.type('zzz'); await wait(150);
  ok((await text()).includes('No journal matches'), 'no match says so');
  await p.evaluate(() => document.querySelector('.search input').select()); await p.keyboard.press('Backspace'); await p.mouse.move(700, 700); await wait(400);
  ok(await boxW() === 40 && await p.evaluate(() => document.querySelectorAll('.week-card').length === 2), 'emptied and left: closed again, every week back');
  for (const width of [650, 820, 960, 360]) { // half-screen windows and a phone: the box must stay under the mouse
    await p.setViewport({ width, height: 900 }); await wait(200);
    const top = () => p.$eval('.search', (e) => e.getBoundingClientRect().top);
    const t0 = await top(); await p.hover('.search'); await wait(500);
    ok(await boxW() > 200 && await top() === t0 && await p.evaluate(() => { const r = document.querySelector('.search').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; }), `search opens in place at ${width} px`);
    await p.mouse.move(width / 2, 800); await wait(400);
  }
  await p.setViewport({ width: 1366, height: 900 });
  await p.waitForFunction(() => document.body.innerText.includes('Synced'), { timeout: 20000 });
  const weeksNow = (await (await fetch(`${B}/api/journal?since=`)).json()).weeks.filter((w) => !w.deleted_at);
  ok(weeksNow.length === 2 && weeksNow.some((w) => w.week_start === '2026-12-14'), 'both journals are stored on the server');
  // A journal for a week before all the others is not numbered after the latest one.
  await p.click('::-p-text(New journal)');
  await p.waitForSelector('.new-journal input[type=date]');
  await p.evaluate(() => { const i = document.querySelector('.new-journal input[type=date]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '2026-11-30'); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(200);
  await p.click('::-p-text(Create journal)');
  await p.waitForSelector('.week-h');
  ok(await p.evaluate(() => document.querySelector('.week-num input').value) === '1', 'an earlier week starts at Week 1, not after the latest (Week 3)');
  // Drag and drop (2026-12-13): a file dragged over a screenshot block highlights it, dropping adds it; a link from a web page explains itself.
  const drag = (type, kind) => p.evaluate(async (type, kind) => {
    const dt = new DataTransfer();
    if (kind === 'file') {
      const c = document.createElement('canvas'); c.width = 800; c.height = 450; c.getContext('2d').fillRect(0, 0, 800, 450);
      dt.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'dropped.png', { type: 'image/png' }));
    } else dt.setData('text/uri-list', 'https://example.com/chart.png');
    document.querySelector('.shots .drop').dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, type, kind);
  await drag('dragover', 'file');
  await wait(100);
  ok(await p.evaluate(() => document.querySelector('.shots').classList.contains('is-over')), 'dragging a file over a screenshot block highlights it');
  await drag('drop', 'file');
  await p.waitForFunction(() => document.querySelector('.shots .thumb img'), { timeout: 15000 }).then(() => ok(true, 'dropping an image file adds it to that block'), () => ok(false, 'dropping an image file adds it to that block'));
  ok(await p.evaluate(() => !document.querySelector('.shots.is-over')), 'the highlight goes away after the drop');
  await p.evaluate(async () => {
    const dt = new DataTransfer(); dt.setData('text/uri-list', 'https://example.com/chart.png');
    document.querySelector('.shots').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await wait(200);
  ok(await p.evaluate(() => document.querySelector('.shots').innerText.includes('Images dragged from a web page cannot be added') && location.pathname === '/journal'), 'an image dragged from a web page shows how to add it instead, and stays on the journal');
  await p.click('::-p-text(Save & close)');
  await p.waitForSelector('.week-read');
  await p.click('[aria-label="All weeks"]');
  await p.waitForFunction(() => document.querySelectorAll('.week-card').length === 3);

  await p.setViewport({ width: 390, height: 844 });
  await wait(400);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'journal fits a phone width');
  await p.screenshot({ path: `${OUT}/journal-phone.png`, fullPage: true });
} catch (e) {
  ok(false, e.message);
}
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
