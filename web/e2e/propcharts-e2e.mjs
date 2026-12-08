// Prop challenge charts opened DIRECTLY (fresh browser, dashboard never visited): shapes must use the theme colours,
// not SVG's default black. Pages load on demand, so a chart's styles must come with the chart (charts.css).
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788', OUT = process.argv[2];
let fail = 0; const ok = (c, m) => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const put = (path, body) => fetch(B + path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const CID = crypto.randomUUID(), now = new Date().toISOString();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 500, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
ok((await put(`/api/challenges/${CID}`, { id: CID, name: 'Chart test 5K', firm: 'FundingPips', phase: 'Phase 1', start_date: '2026-11-01', rules, txns: [], mt5_login: null, created_at: now, updated_at: now, deleted_at: null })).ok, 'challenge saved');
for (const [i, pnl] of [[1, 120], [2, -60], [3, 90]]) {
  const d = `2026-11-0${i + 1}T10:00:00.000Z`, c = `2026-11-0${i + 1}T12:00:00.000Z`;
  const t = { id: crypto.randomUUID(), mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'LOGGED', rules_version: 1, entry_ticked: ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'],
    override: false, broken_rules: [], entry_price: 2000, sl: 1990, tp: 2030, risk_pct: 1, opened_at: d, exit_price: pnl > 0 ? 2020 : 1990, closed_at: c, exit_reason: pnl > 0 ? 'TP hit' : 'SL hit',
    exit_ticked: ['X1'], result_r: pnl > 0 ? 2 : -1, pnl, notes: null, screenshot_url: null, created_at: d, updated_at: c, logged_at: c, deleted_at: null, account_id: CID, lots: 0.1 };
  ok((await put(`/api/trades/${t.id}`, t)).ok, `trade ${i} (${pnl}) saved on the challenge`);
}
const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-first-run'] });
for (const [w, theme] of [[1280, 'light'], [1280, 'dark'], [360, 'light']]) {
  const p = await b.newPage();
  await p.emulate({ viewport: { width: w, height: 900, isMobile: w < 700, hasTouch: w < 700 }, userAgent: w < 700 ? 'Mozilla/5.0 (Linux; Android 14) Mobile' : 'Mozilla/5.0 (Windows NT 10.0)' });
  await p.evaluateOnNewDocument((t) => localStorage.setItem('tradegate.theme', t), theme);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${B}/prop?c=${CID}`, { waitUntil: 'domcontentloaded' });
  const n = await p.waitForFunction(() => document.querySelectorAll('.chart svg path.area').length >= 2 && document.querySelectorAll('.chart svg path.line').length >= 2, { timeout: 25000 }).then(() => 2, () => 0);
  const r = await p.evaluate(() => [...document.querySelectorAll('.chart svg')].map((s) => {
    const area = s.querySelector('path.area'), line = s.querySelector('path.line'), cs = (e) => e && getComputedStyle(e);
    return { area: cs(area)?.fill, areaOpacity: cs(area)?.opacity, line: cs(line)?.fill, lineStroke: cs(line)?.stroke, tick: cs(s.querySelector('.tick'))?.fill };
  }));
  const black = (c) => !c || c === 'rgb(0, 0, 0)' || c === '#000000';
  ok(n === 2 && r.length >= 2, `${w}px ${theme}: floor chart + equity curve drawn (${r.length})`);
  r.forEach((c, i) => ok(c.line === 'none' && !black(c.lineStroke) && Number(c.areaOpacity) < 0.5 && !black(c.tick),
    `${w}px ${theme} chart ${i}: line unfilled (${c.line}), stroke ${c.lineStroke}, area opacity ${c.areaOpacity}, labels ${c.tick}`));
  ok(!errs.length, `${w}px ${theme}: no page errors`);
  if (OUT) await p.screenshot({ path: `${OUT}/propcharts-${w}-${theme}.png`, fullPage: true });
  await p.close();
}
await b.close(); process.exitCode = fail ? 1 : 0;
