// Every page on every kind of phone: nothing scrolls sideways, sticks out or gets cut off, in both themes. Seeds: seed100 + seedjournal.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const SIZES = [['fold-closed', 280, 653], ['small', 320, 568], ['android', 360, 800], ['iphone', 393, 852], ['pro-max', 440, 956], ['fold-open', 673, 841], ['tablet', 820, 1180], ['sideways', 852, 393]];
const PAGES = { dashboard: '.tile', trades: '.log tbody tr', journal: '.week-card', prop: '.page', settings: '.panel', overlay: '.sec' };
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
await Promise.all(Object.entries(PAGES).map(async ([name, ready]) => {
  const p = await (await browser.createBrowserContext()).newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewport({ width: 393, height: 852, isMobile: true, hasTouch: true });
  await p.goto(`${B}/${name}`, { waitUntil: 'load' });
  await p.waitForSelector(ready, { timeout: 40000 });
  await new Promise((r) => setTimeout(r, 1500)); // data and late panels
  for (const [i, [size, width, height]] of SIZES.entries()) {
    const theme = i % 2 ? 'dark' : 'light';
    await p.setViewport({ width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await new Promise((r) => setTimeout(r, 400));
    const bad = await p.evaluate(() => {
      const w = document.documentElement.clientWidth, out = [];
      if (document.documentElement.scrollWidth > w) out.push(`page is ${document.documentElement.scrollWidth} wide`);
      for (const e of document.querySelectorAll('button, a, input, select, .card, .sec, h1, h2')) {
        const r = e.getBoundingClientRect();
        if (!r.width || e.closest('.sr, .table-wrap, .tabs, [aria-hidden="true"], .rule-tip')) continue;
        if (r.right > w + 1 || r.left < -1) out.push(`${e.tagName}.${e.className} "${e.textContent.slice(0, 20)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
        else if (e.matches('.btn') && !e.closest('.bell') && e.scrollWidth > e.clientWidth + 1) out.push(`cut-off text in "${e.textContent.slice(0, 24)}"`);
      }
      return out.slice(0, 4);
    });
    ok(!bad.length, `${name} fits ${size} ${width}×${height} ${theme}${bad.length ? `: ${bad.join(' | ')}` : ''}`);
    if (OUT) await p.screenshot({ path: `${OUT}/${name}-${size}.png` });
  }
  const small = await p.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=file]), select, textarea')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length);
  ok(small === 0, `${name}: no field smaller than 16 px (an iPhone would zoom in) (${small})`);
  if (name === 'dashboard') ok(await p.evaluate(() => getComputedStyle(document.querySelector('.side nav'), '::before').content === 'none' && ['Mode', 'Unit', 'Period'].every((l) => { const s = document.querySelector(`.field[aria-label="${l}"] .seg`), g = getComputedStyle(s, '::before'), b = s.querySelector('[aria-checked="true"]'); return Math.abs(parseFloat(g.left) - b.offsetLeft) < 1.5 && Math.abs(parseFloat(g.width) - b.offsetWidth) < 1.5; })), 'phone: glass on Mode, Unit and Period, plain menu');
  if (name === 'overlay') ok(await p.evaluate(() => getComputedStyle(document.querySelector('.ov-h')).backdropFilter.includes('blur')), 'the glass bar really blurs what is behind it');
  ok(!errors.length, `${name}: no page errors ${errors[0] ?? ''}`);
}));
await browser.close();
