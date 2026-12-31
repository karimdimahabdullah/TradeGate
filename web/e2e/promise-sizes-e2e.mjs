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
const faults = (p, root) => p.evaluate((root, w) => { // w = the phone's real width: a mobile browser widens innerWidth to whatever overflows
  const out = [];
  if (document.documentElement.scrollWidth > w) out.push(`page is ${document.documentElement.scrollWidth - w} px too wide`);
  for (const e of document.querySelectorAll('.page-h button')) if (e.checkVisibility() && e.getBoundingClientRect().right > w) out.push(`"${(e.getAttribute('aria-label') ?? e.textContent).slice(0, 25)}" leaves the screen`);
  for (const e of document.querySelectorAll(`${root} :is(button, select, input, textarea, p, dd, h2)`)) {
    if (e.closest('[inert]') || !e.checkVisibility()) continue;
    const r = e.getBoundingClientRect(), name = (e.getAttribute('aria-label') ?? e.textContent).slice(0, 25);
    if (r.left < -1 || r.right > w + 1) out.push(`"${name}" leaves the screen`);
    if (e.matches('p, dd, h2') && e.scrollWidth > e.clientWidth + 1) out.push(`"${name}" is cut`);
    if (e.matches('button, select') && (r.width < 24 || r.height < 24)) out.push(`"${name}" is too small (${Math.round(r.width)}x${Math.round(r.height)})`);
  }
  for (const k of document.querySelectorAll('.pcard-kpis > div')) if (k.scrollWidth > k.clientWidth + 1) out.push(`"${k.textContent.slice(0, 20)}" runs into the next figure`);
  for (const g of document.querySelectorAll('.glow')) { const a = g.getBoundingClientRect(), b = g.querySelector('.pb-glass').getBoundingClientRect(); if (Math.abs(a.width - b.width) + Math.abs(a.height - b.height) > 2) out.push('a box does not fill its glowing frame'); }
  return out;
}, root, p.viewport().width);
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
    // the prop firm cards share the design
    await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' }); await p.waitForFunction(() => document.querySelectorAll('.pcard').length === 4, { timeout: 15000 }); await sleep(300);
    bad.push(...(await faults(p, '.pcard')));
    const tones = await p.$$eval('.pcard', (c) => c.map((x) => x.className.match(/tone-\w+/)?.[0] ?? 'accent').sort().join());
    if (tones !== 'accent,tone-bad,tone-ok,tone-warn') bad.push(`prop glow colours: ${tones}`);
    if (await p.$$eval('.pcard', (c) => c.filter((x) => x.querySelector('.is-star')).length) !== 3) bad.push('stars belong on every account but the failed one');
    await p.screenshot({ path: `${OUT}/${width}x${height}-prop.png`, fullPage: true });
    await p.evaluate(() => [...document.querySelectorAll('.pcard-link')].find((a) => a.textContent.includes('Low buffer')).click()); await p.waitForSelector('.pw'); await sleep(200);
    bad.push(...(await faults(p, '.pw'))); await p.screenshot({ path: `${OUT}/${width}x${height}-account.png`, fullPage: true });
    await p.goto(`${B}/journal`, { waitUntil: 'networkidle0' }); await p.waitForSelector('.week-card'); await sleep(200);
    bad.push(...(await faults(p, '.week-card')));
    const moving = await p.evaluate(() => new Set(document.getAnimations({ subtree: true }).filter((a) => a.effect.target.closest('.week-card')).map((a) => a.effect.target.closest('.week-card'))).size);
    if (moving) bad.push(`${moving} journal cards move by themselves`);
    await p.screenshot({ path: `${OUT}/${width}x${height}-journal.png` });
  } catch (e) { bad.push(e.message); await p.screenshot({ path: `${OUT}/${width}x${height}-fail.png` }).catch(() => {}); }
  ok(!bad.length, `${name} ${width}x${height}${bad.length ? `: ${[...new Set(bad)].join('; ')}` : ''}`);
  await c.close();
}
for (let i = 0; i < SIZES.length; i += 4) await Promise.all(SIZES.slice(i, i + 4).map(check));
await browser.close();
