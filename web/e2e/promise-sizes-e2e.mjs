// The promise badge, its dialog and the overlay card take the shape of any screen: folding, small and large phones, sideways, tablets.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = { 'content-type': 'application/json' };
const week = new Date(Date.now() + 7 * 864e5).toISOString();
await fetch(`${B}/api/settings/pairs`, { method: 'PUT', headers: J, body: '{"value":["XAUUSD","EURUSD"]}' });
for (const doc of [{ kind: 'pairs', pairs: ['XAUUSD'] }, { kind: 'hours', days: [1, 2, 3, 4, 5], from: '08:00', to: '17:00' }, { kind: 'own', text: 'Read my journal every Sunday before the market opens, then plan the week and set my levels' }])
  await fetch(`${B}/api/promises`, { method: 'POST', headers: J, body: JSON.stringify({ id: crypto.randomUUID(), doc, length: '1w', expect: week }) });
const SIZES = [['small fold', 280, 653], ['iPhone SE 1', 320, 568], ['fold outside', 344, 882], ['small Android', 360, 640], ['iPhone SE', 375, 667], ['iPhone', 390, 844], ['Pixel', 412, 915], ['iPhone Max', 430, 932],
  ['small sideways', 568, 320], ['phone sideways', 844, 390], ['small tablet', 600, 960], ['fold open', 717, 512], ['tablet', 768, 1024], ['tablet sideways', 1180, 820]];
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
/** What does not fit: sideways scroll, cut text, controls off the screen's sides or too small to tap. */
const faults = (p, root) => p.evaluate((root) => {
  const out = []; const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > innerWidth) out.push(`page scrolls sideways by ${document.documentElement.scrollWidth - innerWidth}`);
  for (const e of document.querySelectorAll(`${root} :is(button, select, input, textarea, p, dd, h2)`)) {
    if (e.closest('[inert]') || !e.checkVisibility()) continue;
    const r = e.getBoundingClientRect(), name = (e.getAttribute('aria-label') ?? e.textContent).slice(0, 25);
    if (r.left < -1 || r.right > w + 1) out.push(`"${name}" leaves the screen`);
    if (e.matches('p, dd, h2') && e.scrollWidth > e.clientWidth + 1) out.push(`"${name}" is cut`);
    if (e.matches('button, select') && (r.width < 24 || r.height < 24)) out.push(`"${name}" is too small (${Math.round(r.width)}x${Math.round(r.height)})`);
  }
  return out;
}, root);
const press = (p, t) => p.evaluate((t) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim().startsWith(t)).at(-1).click(), t);
async function check([name, width, height]) {
  const c = await browser.createBrowserContext(); const p = await c.newPage(); const bad = [];
  try {
    await p.setViewport({ width, height, isMobile: true, hasTouch: true });
    await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' }); await p.waitForSelector('.pb-card');
    for (let i = 0; i < 3; i++) { await p.evaluate((i) => document.querySelectorAll('.pb-dots button')[i].click(), i); await sleep(700); bad.push(...(await faults(p, '.pb-card'))); }
    await p.screenshot({ path: `${OUT}/${width}x${height}-card.png` });
    await p.evaluate(() => document.querySelector('.pb-add').click()); await p.waitForSelector('.pd'); await sleep(200);
    bad.push(...(await faults(p, '.pd')));
    await p.type('.pd textarea', 'Never trade when I am tired'); await press(p, 'Keep as a reminder'); await p.waitForSelector('.pd-lock'); await sleep(200);
    bad.push(...(await faults(p, '.pd')));
    const order = await p.evaluate(() => { const d = document.querySelector('.pd'); d.scrollTo(0, 1e6); const l = document.querySelector('.pd-lock').getBoundingClientRect(), b = d.getBoundingClientRect();
      const tops = ['.pd-promise', '.pd .banner.warn', '.pd-sure', '.pd-lock'].map((s) => document.querySelector(s).getBoundingClientRect().top);
      return { inOrder: tops.every((v, i) => !i || v > tops[i - 1]), reachable: l.bottom <= innerHeight && l.top >= 0, inside: b.top >= 0 && b.bottom <= innerHeight + 1 }; });
    for (const [k, v] of Object.entries(order)) if (!v) bad.push(`check screen not ${k}`);
    await p.screenshot({ path: `${OUT}/${width}x${height}-check.png` });
    await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' }); await p.waitForSelector('.pb-seal');
    await p.evaluate(() => [...document.querySelectorAll('[aria-label="Pair"] button')].find((b) => b.textContent === 'EURUSD').click()); await p.waitForSelector('.pb-ov'); await sleep(700);
    bad.push(...(await faults(p, '.pb-ov')));
    const seal = await p.$eval('.pb-seal', (e) => [e.offsetWidth, e.offsetHeight]); if (seal[0] !== seal[1]) bad.push(`seal is not round (${seal})`);
    await p.screenshot({ path: `${OUT}/${width}x${height}-overlay.png` });
  } catch (e) { bad.push(e.message); await p.screenshot({ path: `${OUT}/${width}x${height}-fail.png` }).catch(() => {}); }
  ok(!bad.length, `${name} ${width}x${height}${bad.length ? `: ${[...new Set(bad)].join('; ')}` : ''}`);
  await c.close();
}
for (let i = 0; i < SIZES.length; i += 4) await Promise.all(SIZES.slice(i, i + 4).map(check));
await browser.close();
