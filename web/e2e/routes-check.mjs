// Loads every route on the new (lazy-loaded) build: page renders its heading text, no page errors, no CSP issues.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-first-run'] });
let fail = 0;
for (const [path, want, w] of [['/', 'Net result', 1280], ['/dashboard', 'Net result', 1280], ['/trades', 'Trade', 1280], ['/journal', 'Week', 1280], ['/prop', 'challenge', 1280], ['/settings', 'Add a pair', 1280], ['/overlay', 'Start checklist', 340], ['/nope', 'Page not found', 1280], ['/journal', 'Tap to choose', 360]]) {
  const p = await b.newPage();
  if (w === 360) await p.emulate({ viewport: { width: 360, height: 740, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile' });
  else await p.setViewport({ width: w, height: 800 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(B + path, { waitUntil: 'domcontentloaded' });
  const ok = await p.waitForFunction((t) => document.body.innerText.toLowerCase().includes(t.toLowerCase()), { timeout: 15000 }, want).then(() => true, () => false);
  const kbdHidden = w === 360 ? await p.evaluate(() => [...document.querySelectorAll('kbd')].every((k) => getComputedStyle(k).display === 'none')) : true;
  const good = ok && !errs.length && kbdHidden;
  if (!good) fail++;
  console.log(`${good ? 'PASS' : 'FAIL'} ${path} @${w} "${want}"${errs.length ? ' errors: ' + errs.join(' | ').slice(0, 300) : ''}`);
  await p.close();
}
// Overlay must not pull in the journal/PDF code.
const p = await b.newPage(); const js = [];
p.on('response', (r) => r.url().endsWith('.js') && js.push(new URL(r.url()).pathname));
await p.goto(B + '/overlay', { waitUntil: 'domcontentloaded' });
const heavy = js.filter((s) => /Journal|Dashboard/.test(s));
console.log(`${heavy.length ? 'FAIL' : 'PASS'} /overlay loads only ${js.length} scripts${heavy.length ? ' incl ' + heavy : ''}`);
// (The overlay later loads the Prop page chunk on purpose: it uses its money/band helpers.)
await b.close(); process.exitCode = fail || heavy.length ? 1 : 0;
