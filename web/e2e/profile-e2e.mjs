// Profile: a round photo and a trading name on every device; logging out loses nothing unsaved and leaves nothing behind.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (path) => (await fetch(B + path)).json();
const put = (value) => fetch(`${B}/api/settings/trader`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
ok((await put({ name: 'x', photo: 'data:image/svg+xml;base64,PHN2Zz4=' })).status === 400, 'the server refuses a picture that could carry script');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const errors = [];
const device = async (w, h) => {
  const c = await browser.createBrowserContext(); const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600 });
  await p.evaluateOnNewDocument(() => { const real = window.fetch; window.fetch = (u, o) => (localStorage.getItem('fail') && String(u).startsWith('/api/trades/') && o?.method === 'PUT' ? Promise.resolve(new Response('{"error":"test"}', { status: 500, headers: { 'content-type': 'application/json' } })) : real(u, o)); });
  return p;
};
const p = await device(1280, 900);
const until = (s, q = p) => q.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, s);
const press = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t)).click(), t);
const rows = () => p.evaluate(() => new Promise((r) => { const q = indexedDB.open('tradegate'); q.onsuccess = () => { const d = q.result, n = {}; const t = d.transaction([...d.objectStoreNames]); for (const s of d.objectStoreNames) t.objectStore(s).count().onsuccess = (e) => { if (e.target.result) n[s] = e.target.result; }; t.oncomplete = () => { d.close(); r(n); }; }; }));
try {
  // a tall photo: red top, green middle, blue bottom
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' }); await until('Trading name');
  await p.waitForFunction(() => !document.querySelector('[autocomplete=nickname]').disabled);
  await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 900; const g = c.getContext('2d'); ['#f00', '#0f0', '#00f'].forEach((f, i) => { g.fillStyle = f; g.fillRect(0, i * 300, 300, 300); });
    const file = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'me.png', { type: 'image/png' });
    const dt = new DataTransfer(); dt.items.add(file); const i = document.querySelector('.me-edit input[type=file]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await p.waitForSelector('.me-edit input[type=range]');
  const color = (q, sel) => q.$eval(sel, async (i) => { await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 9; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 9, 9); const [r, gr, b] = g.getImageData(4, 4, 1, 1).data; return r > gr && r > b ? 'red' : gr > b ? 'green' : 'blue'; });
  const slide = (v) => p.$eval('.me-edit input[type=range]', (r, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, v); r.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await slide('100'); await sleep(200); ok(await color(p, '.me-edit img') === 'blue', 'the photo moves inside the circle');
  await slide('0'); await sleep(200); ok(await color(p, '.me-edit img') === 'red', 'and back to the top');
  ok(await p.$eval('.me-edit .avatar', (a) => getComputedStyle(a).borderRadius === '50%' && a.offsetWidth === a.offsetHeight), 'it is a circle');
  await p.type('[autocomplete=nickname]', 'Gold Hunter'); await press('Save profile'); await until('Profile saved');
  const saved = (await get('/api/settings/trader')).value;
  ok(saved.name === 'Gold Hunter' && saved.photo.length < 100_000, `saved (${Math.round(saved.photo.length / 1024)} KB)`);
  await p.screenshot({ path: `${OUT}/settings.png` });
  ok(await p.$eval('.me', (m) => m.textContent) === 'Gold Hunter' && await color(p, '.me img') === 'red', 'the menu shows both');
  const foot = () => p.evaluate(() => { // centre of each picture and where each label starts
    const mid = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return Math.round((r.left + r.width / 2) * 2) / 2; };
    const label = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); const r = document.createRange(); r.selectNodeContents(w.nextNode()); return Math.round(r.getBoundingClientRect().left); };
    const rows = ['.me', '.theme-btn', '.pill'].map((s) => document.querySelector(`.side-foot ${s}`));
    return { mids: ['.side nav .icon', '.me .avatar', '.theme-sw', '.pill .icon'].map((s) => mid(s.startsWith('.side') ? s : `.side-foot ${s}`)), labels: rows.map(label), tops: rows.map((e) => e.getBoundingClientRect().top) };
  });
  const same = (a) => Math.max(...a) - Math.min(...a) <= 1;
  await p.mouse.move(900, 500); await sleep(400); const shut = await foot();
  ok(same(shut.mids), `closed menu: photo, switch and status sit under the menu icons (${shut.mids})`);
  await p.mouse.move(30, 300); await sleep(500); const wide = await foot();
  ok(same(wide.mids) && same(wide.labels), `open menu: the same line, and the labels start together (${wide.labels})`);
  ok(wide.tops[0] < wide.tops[1] && wide.tops[1] < wide.tops[2], 'profile, then the switch, then the status');
  await p.screenshot({ path: `${OUT}/menu.png`, clip: { x: 0, y: 640, width: 300, height: 260 } }); await p.mouse.move(900, 500);
  for (const [w, h] of [[390, 800], [280, 653]]) {
    const q = await device(w, h); await q.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' }); await q.waitForSelector('.me img');
    const m = await q.$eval('.me', (e) => { const r = e.getBoundingClientRect(); return { right: r.right, top: r.top, w: r.width, h: r.height }; });
    const row = await q.$eval('.side .logo', (e) => e.getBoundingClientRect().bottom);
    ok(m.right <= w && m.w >= 44 && m.h >= 44 && m.top < row && await q.evaluate((w) => document.documentElement.scrollWidth <= w, w), `another device, ${w} px: the photo sits beside the logo and fits`);
    const xs = await q.evaluate(() => ['.pill', '.theme-btn', '.me'].map((s) => Math.round(document.querySelector(`.side-foot ${s}`).getBoundingClientRect().left)));
    ok(xs[0] < xs[1] && xs[1] < xs[2], `${w} px: status, switch, photo from left to right, as before (${xs})`);
    await q.screenshot({ path: `${OUT}/phone-${w}.png` });
    if (w === 280) { await q.goto(`${B}/settings`, { waitUntil: 'networkidle0' }); ok(await q.evaluate((w) => document.documentElement.scrollWidth <= w, w), 'the profile fits 280 px'); }
  }

  // logging out with something unsaved: refused, nothing removed
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' }); await until('Start checklist');
  await p.evaluate(() => localStorage.setItem('fail', '1')); await press('Start checklist'); await sleep(1500);
  const out = async () => { await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' }); await until('Log out'); await press('Log out'); await until('Yes, log out'); };
  await out(); await p.screenshot({ path: `${OUT}/logout.png` }); await press('Yes, log out'); await until('1 change is not saved');
  ok((await rows()).trades === 1, 'an unsaved trade stops the log-out and stays on the device');
  await p.evaluate(() => localStorage.removeItem('fail'));
  await out(); await p.setOfflineMode(true); await press('Yes, log out'); await until('not saved on the server yet').catch(() => {});
  ok((await rows()).trades === 1, 'offline: nothing is removed'); await p.setOfflineMode(false);

  // saved, then logged out: the device is empty, the server has the trade, the other tab stays empty too
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  for (let i = 0; i < 40 && !(await get('/api/trades')).trades.length; i++) await sleep(500);
  const other = await p.browserContext().newPage(); await other.goto(`${B}/trades`, { waitUntil: 'networkidle0' }); await p.bringToFront();
  await out();
  await p.setRequestInterception(true); // Cloudflare's log-out page: this server has none and would open the app again
  p.on('request', (r) => (r.url().includes('/cdn-cgi/') ? r.respond({ status: 200, contentType: 'text/plain', body: 'logged out' }) : r.continue()));
  const left = p.waitForRequest((r) => r.isNavigationRequest() && r.url().includes('/cdn-cgi/access/logout'), { timeout: 20000 });
  await press('Yes, log out'); const url = (await left).url();
  ok(decodeURIComponent(url).endsWith('/api/signin?to=/dashboard'), 'it goes to the log-out address and ends at sign-in');
  await sleep(1500); await other.bringToFront(); await other.evaluate(() => dispatchEvent(new Event('focus'))); await sleep(1500);
  ok(await p.evaluate(() => document.body.innerText) === 'logged out', 'this tab has left the app');
  const n = await other.evaluate(() => new Promise((r) => { const q = indexedDB.open('tradegate'); q.onsuccess = () => { const d = q.result; const t = d.transaction(['trades', 'weeks', 'mt5']); let c = 0; for (const s of ['trades', 'weeks', 'mt5']) t.objectStore(s).count().onsuccess = (e) => { c += e.target.result; }; t.oncomplete = () => { d.close(); r(c); }; }; }));
  ok(n === 0, 'no trades or journal left on this device, also with a second tab open');
  ok(await other.$eval('.side-foot .pill', (e) => e.textContent) === 'Sign in again', 'the other tab asks to sign in again');
  ok((await get('/api/trades')).trades.length === 1, 'the server still has the trade');
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  for (let i = 0; i < 20 && !(await rows()).trades; i++) await sleep(300);
  ok((await rows()).trades === 1, 'after signing in again everything comes back');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); console.log((await p.evaluate(() => document.body.innerText)).slice(0, 800)); }
await browser.close();
