// Prop "All accounts" at phone and desktop sizes: every visible cell sits inside the card, no sideways scroll, labels shown.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788', OUT = process.argv[2];
let fail = 0; const ok = (c, m) => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const now = new Date().toISOString();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 500, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
for (const name of ['FundingPips 5K Phase 1', 'The5ers Hyper Growth 100K Phase 2 Evaluation Account']) {
  const c = { id: crypto.randomUUID(), name, firm: 'FundingPips', phase: 'Phase 1', start_date: '2026-11-01', rules, txns: [], mt5_login: null, created_at: now, updated_at: now, deleted_at: null };
  await fetch(`${B}/api/challenges/${c.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) });
}
const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-first-run'] });
for (const w of [320, 360, 412, 1280]) {
  const p = await b.newPage();
  await p.emulate({ viewport: { width: w, height: 800, isMobile: w < 700, hasTouch: w < 700 }, userAgent: w < 700 ? 'Mozilla/5.0 (Linux; Android 14) Mobile' : 'Mozilla/5.0 (Windows NT 10.0)' });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${B}/prop`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.querySelectorAll('.ptable tbody tr').length >= 2, { timeout: 20000 }).catch(() => {});
  const r = await p.evaluate(() => {
    const card = document.querySelector('.ptable-wrap') ?? document.querySelector('.ptable').closest('section');
    const cr = card.getBoundingClientRect();
    const cells = [...document.querySelectorAll('.ptable td, .ptable th')].filter((td) => td.getBoundingClientRect().width > 0);
    const out = cells.filter((td) => { const x = td.getBoundingClientRect(); return x.left < cr.left - 0.5 || x.right > cr.right + 0.5; }).map((td) => td.textContent.slice(0, 20));
    const s = document.querySelector('.ptable-scroll');
    return { rows: document.querySelectorAll('.ptable tbody tr').length, out, scroll: s.scrollWidth - s.clientWidth, page: document.documentElement.scrollWidth - innerWidth,
      labels: getComputedStyle(document.querySelector('.ptable td[data-l]'), '::before').content };
  });
  // Phones: every cell inside the card. Desktop: the 13-column table may scroll inside its own box, never the page.
  ok(r.rows >= 2 && r.page <= 0 && (w >= 700 || (r.out.length === 0 && r.scroll <= 0)), `${w}px: ${r.rows} accounts, cells outside card: ${r.out.length ? r.out : 'none'}, sideways ${r.scroll}/${r.page}px`);
  if (w < 700) ok(r.labels.includes('P&L'), `${w}px: cell labels shown (${r.labels})`); else ok(r.labels === 'none' || r.labels === 'normal', `${w}px: desktop keeps the plain table`);
  ok(!errs.length, `${w}px: no page errors`);
  const el = await p.$('.ptable'); await el.screenshot({ path: `${OUT}/ptable-${w}.png` });
  await p.close();
}
await b.close(); process.exitCode = fail ? 1 : 0;
