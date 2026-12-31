// Cross-device carry-over (2026-12-12): dark mode chosen on one device shows on the others, and a half-filled overlay
// (ticks + typed trade details) continues on a second device. Two separate browser profiles = two devices.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
let fail = 0;
const ok = (c, m) => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const errors = [];
async function device() {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: 380, height: 900 });
  p.on('pageerror', (e) => errors.push(e.message));
  // No live quotes in tests (no quote = no market-price check).
  await p.setRequestInterception(true);
  p.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
  return p;
}
const until = (p, fn, ...a) => p.waitForFunction(fn, { timeout: 20000 }, ...a);
const btn = (p, t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t))?.click(), t);
const sec = (p, t) => p.evaluate((t) => [...document.querySelectorAll('.sec-h')].find((b) => b.textContent.startsWith(t))?.click(), t);
const val = (p, label) => p.evaluate((label) => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.startsWith(label))?.querySelector('input')?.value ?? null, label);
const field = async (p, label, v) => {
  const el = await p.evaluateHandle((label) => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.startsWith(label))?.querySelector('input'), label);
  await el.click({ clickCount: 3 }); await el.type(String(v));
};
const setting = async (k) => (await (await fetch(`${B}/api/settings/${k}`)).json()).value;

try {
  const a = await device();
  const b = await device();

  // ---------- theme ----------
  // A device that picked dark before themes synced (server has no theme yet) keeps dark and seeds the server with it.
  ok(await setting('theme') == null, 'fresh server: no theme chosen yet');
  // Device B opens first on the default (never picked): it must not seed the server with light.
  await b.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await wait(1500);
  ok(await setting('theme') == null, 'a device that never picked a theme does not seed the server');
  // Device A picked dark with the old app (choice in localStorage before this version first runs).
  await a.goto(`${B}/api/health`); // same origin, no app code: set storage as the old version left it
  await a.evaluate(() => localStorage.setItem('tradegate.theme', 'dark'));
  await a.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await wait(1500);
  ok(await a.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'existing dark-mode device stays dark after the update');
  ok(await a.evaluate(() => document.querySelector('link[rel="icon"]').getAttribute('href')) === '/favicon-dark.svg', 'dark mode: amber browser icon');
  ok(await setting('theme') === 'dark', 'its choice seeds the server (not overwritten with light)');
  await b.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await until(b, () => document.documentElement.dataset.theme === 'dark').then(() => ok(true, 'device B opens in dark mode'), () => ok(false, 'device B opens in dark mode'));
  ok(await b.evaluate(() => { document.querySelector('[aria-label="Switch to light mode"]').click(); return document.querySelector('.theme-sw i').getAnimations().length > 0; }), 'the theme switch slides');
  await wait(1500);
  await a.reload({ waitUntil: 'networkidle0' });
  await until(a, () => document.documentElement.dataset.theme === 'light').then(() => ok(true, 'light picked on B → A light again'), () => ok(false, 'light picked on B → A light again'));
  ok(await a.evaluate(() => document.querySelector('link[rel="icon"]').getAttribute('href')) === '/favicon.svg', 'light mode: blue browser icon');
  const bad = await fetch(`${B}/api/settings/theme`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: 'purple' }) });
  ok(bad.status === 400, 'server refuses an unknown theme (400)');
  // 2026-12-13 phone bug: an old offline pick (dark) was sent on open and overwrote the newer light chosen on another device.
  await a.evaluate(() => { localStorage.setItem('tradegate.theme', 'dark'); localStorage.setItem('tradegate.theme.pending', '2000-01-01T00:00:00.000Z'); });
  await a.reload({ waitUntil: 'networkidle0' });
  await wait(1500);
  ok(await setting('theme') === 'light', 'stale offline pick does not overwrite the newer choice from another device');
  ok(await a.evaluate(() => document.documentElement.dataset.theme) === 'light' && await a.evaluate(() => localStorage.getItem('tradegate.theme.pending')) == null, 'that device takes the newer light and drops its stale pick');
  await a.evaluate(() => { localStorage.setItem('tradegate.theme', 'dark'); localStorage.setItem('tradegate.theme.pending', new Date(Date.now() + 60000).toISOString()); });
  await a.reload({ waitUntil: 'networkidle0' });
  await wait(1500);
  ok(await setting('theme') === 'dark', 'an offline pick newer than the server is still sent');

  // ---------- overlay: start on A, continue on B ----------
  await a.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(a, () => document.body.innerText.includes('Start checklist'));
  await btn(a, 'Start checklist');
  await until(a, () => document.querySelector('.rules'));
  for (let i = 1; i <= 10; i++) { await a.keyboard.press(String(i % 10)); await wait(120); }
  await a.keyboard.press('Enter'); // → trade details
  await until(a, () => [...document.querySelectorAll('label.field span')].some((s) => s.textContent === 'Entry'));
  await field(a, 'Entry', '1234.5');
  await field(a, 'Stop loss', '1220');
  await wait(1500);
  const draft = await setting('overlay_draft');
  ok(draft?.det.entry === '1234.5' && draft.det.sl === '1220' && draft.state === 'details', `typed details reach the server as a draft (${JSON.stringify(draft?.det)})`);

  await b.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(b, () => document.querySelector('.rules'));
  ok(await b.evaluate(() => document.querySelectorAll('.rule[aria-checked="true"]').length) === 10, 'device B shows the same trade with all 10 ticks');
  await sec(b, 'Trade details');
  await until(b, () => [...document.querySelectorAll('label.field span')].some((s) => s.textContent === 'Entry'));
  await until(b, () => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent === 'Entry')?.querySelector('input').value === '1234.5')
    .catch(() => {});
  ok(await val(b, 'Entry') === '1234.5' && await val(b, 'Stop loss') === '1220', `device B continues with A's typed details (entry ${await val(b, 'Entry')}, SL ${await val(b, 'Stop loss')})`);
  await field(b, 'Take profit', '1270');
  await wait(1500);
  await a.reload({ waitUntil: 'networkidle0' });
  await until(a, () => document.querySelector('.rules'));
  await sec(a, 'Trade details');
  await until(a, () => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.startsWith('Take profit'))?.querySelector('input').value === '1270')
    .catch(() => {});
  ok(await val(a, 'Take profit') === '1270' && await val(a, 'Entry') === '1234.5', 'and back: B\'s take profit shows on A, A\'s entry kept');
  await btn(b, 'Open trade');
  await until(b, () => document.body.innerText.includes('Exit')).catch(() => {});
  await wait(1500);
  const t = (await (await fetch(`${B}/api/trades?since=`)).json()).trades.find((x) => x.state === 'OPEN');
  ok(t && t.entry_price === 1234.5 && t.sl === 1220 && t.tp === 1270, `B opens the trade with the combined details (${t && [t.entry_price, t.sl, t.tp].join(' / ')})`);
  await b.screenshot({ path: `${OUT}/handoff-b.png` });
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, e.message);
}
await browser.close();
process.exit(fail ? 1 : 0);
