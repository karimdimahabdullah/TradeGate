// Phase 9: prop challenges — API boundary, create from preset, overlay Account + strip, rules engine in the UI, payouts, simulator.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }
const put = (path, body) => fetch(B + path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// ---- API boundary ----
const CID = crypto.randomUUID();
const rules = { start_balance: 100000, max_dd: 10000, dd_type: 'static', lock_level: null, daily_loss: 5000, profit_target: 10000, min_days: 4, consistency_pct: null, day_boundary: 'utc' };
const ch = { id: CID, name: 'API test 100K', firm: 'FTMO', phase: 'Phase 1', start_date: '2026-11-01', rules, txns: [], created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z', deleted_at: null };
ok((await put(`/api/challenges/${CID}`, { ...ch, rules: { ...rules, dd_type: 'yolo' } })).status === 400, 'API: invalid drawdown type → 400');
ok((await put(`/api/challenges/${CID}`, ch)).ok, 'API: valid challenge saved');
const listed = await (await fetch(`${B}/api/challenges?since=`)).json();
ok(listed.challenges.some((c) => c.id === CID && c.rules.max_dd === 10000), 'API: GET returns the challenge with its rules');
ok((await put(`/api/challenges/${CID}`, { ...ch, updated_at: '2026-10-01T00:00:00.000Z' })).status === 409, 'API: older copy → 409 (last-write-wins)');
const badTrade = { id: crypto.randomUUID(), mode: 'BACKTEST', pair: 'XAUUSD', direction: 'long', state: 'DRAFT', rules_version: 1, entry_ticked: [], override: false, broken_rules: [],
  entry_price: null, sl: null, tp: null, risk_pct: null, opened_at: null, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null,
  notes: null, screenshot_url: null, created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z', logged_at: null, deleted_at: null, account_id: CID };
ok((await put(`/api/trades/${badTrade.id}`, badTrade)).status === 400, 'API: a BACKTEST trade cannot belong to a challenge');
await put(`/api/challenges/${CID}`, { ...ch, deleted_at: '2026-12-07T00:00:00.000Z', updated_at: '2026-12-07T00:00:00.000Z' }); // keep the UI list clean

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const badPuts = [];
p.on('response', async (r) => { if (r.request().method() === 'PUT' && !r.ok()) badPuts.push(`${r.status()} ${r.url().replace(B, '')} ${await r.text().catch(() => '')}`); });
await p.setViewport({ width: 1366, height: 900 });
const text = () => p.evaluate(() => document.body.innerText);
const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 15000 }, ...a);
const btn = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t))?.click(), t);
const radio = (group, v) => p.evaluate((group, v) => [...document.querySelector(`[aria-label="${group}"]`).querySelectorAll('[role=radio]')].find((b) => b.textContent === v).click(), group, v);
const select = (label, v) => p.evaluate((label, v) => {
  const s = [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.startsWith(label)).querySelector('select');
  s.value = v; s.dispatchEvent(new Event('change', { bubbles: true }));
}, label, v);

try {
  // ---- create from preset ----
  await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' });
  await until(() => document.body.innerText.includes('Prop challenges'));
  ok(!!(await p.$('a[href="/prop"][aria-current="page"]')), 'nav: Prop challenges item is active');
  await btn('New challenge');
  await until(() => document.body.innerText.includes('Start from a firm'));
  await select('Firm', 'FTMO'); await select('Program · phase', '0'); await select('Account size', '100000');
  await p.evaluate(() => [...document.querySelectorAll('.ppreset button')][0].click());
  await wait(200);
  const form = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('label.field')].map((l) => [l.querySelector('span').textContent, l.querySelector('input,select')?.value])));
  ok(form['Name'] === 'FTMO 100K Phase 1' && form['Max drawdown ($)'] === '10000' && form['Profit target ($) (empty = none)'] === '10000', `preset fills name and rules (${form['Name']}, DD ${form['Max drawdown ($)']})`);
  // custom profile: save these rules under my own name
  await p.evaluate(() => { const i = [...document.querySelectorAll('.psave input')][0]; i.focus(); });
  await p.keyboard.type('My FTMO-style 100K');
  await btn('Save profile');
  await until(() => document.body.innerText.includes('Saved "My FTMO-style 100K" to My profiles.'));
  ok(true, 'custom profile saved to My profiles');
  await btn('Create challenge');
  await until(() => document.body.innerText.includes('In progress'));
  ok((await text()).includes('Drawdown buffer') && (await text()).includes('$10,000.00'), 'detail: new challenge is Active with a full $10,000 buffer');
  const cid = new URL(p.url()).searchParams.get('c');

  // ---- overlay: Account choice + strip ----
  await p.setViewport({ width: 380, height: 900 });
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.ov-b') && !document.querySelector('.ov-b').hidden);
  for (let i = 0; i < 10 && await p.$('.tabs'); i++) { await btn('Delete'); await btn('Delete this trade?'); await wait(400); }
  await btn('Reset');
  await radio('Mode', 'LIVE');
  await until(() => document.querySelector('[aria-label="Account"]'));
  ok(true, 'overlay: Account choice appears for LIVE');
  await radio('Account', 'FTMO 100K Phase 1');
  await until(() => document.querySelector('.ov-prop'));
  ok((await p.$eval('.ov-prop', (e) => e.textContent)).includes('Buffer'), 'overlay: challenge strip shows the buffer');
  await radio('Mode', 'BACKTEST');
  ok(!(await p.$('[aria-label="Account"]')) && !(await p.$('.ov-prop')), 'overlay: no Account for BACKTEST');
  await radio('Mode', 'LIVE'); await radio('Account', 'FTMO 100K Phase 1');
  await btn('Start checklist');
  await until(() => document.querySelector('.rules'));
  for (let i = 1; i <= 10; i++) { await p.keyboard.press(String(i % 10)); await wait(120); }
  await p.keyboard.press('Enter');
  await until(() => document.querySelector('.grid2 input'));
  const field = async (label, v) => {
    const el = await p.evaluateHandle((label) => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.startsWith(label))?.querySelector('input'), label);
    await el.click({ clickCount: 3 }); await el.type(String(v));
  };
  await field('Entry', 2000); await field('Stop loss', 1990); await field('Take profit', 2030);
  await btn('Open trade');
  await until(() => document.body.innerText.includes('Enter Lots or Risk %'));
  ok(true, 'challenge trade without Lots or Risk % is refused (no $0 trades)');
  await field('Lots', 0.5);
  await btn('Open trade');
  await until(() => document.querySelector('.sec.is-open')?.textContent.startsWith('Exit rules'));
  await p.evaluate(() => [...document.querySelectorAll('.xrule [role=radio]')].find((b) => b.textContent === 'Followed').click());
  await radio('Exit reason', 'TP hit');
  await until(() => document.body.innerText.includes('Auto P&L'));
  ok((await text()).includes('+$1,500.00'), 'exit form previews the auto P&L: 0.5 lots × $30 × 100 oz = +$1,500');
  await btn('Close trade');
  await until(() => document.body.innerText.includes('Log trade'));
  await until(() => /Target\s*15%/.test(document.querySelector('.ov-prop')?.textContent ?? ''));
  ok(true, 'overlay: strip shows target 15% after the exact +$1,500 (lots × price move)');
  await p.screenshot({ path: `${OUT}/p9-overlay.png` });
  await btn('Log trade');
  await wait(500);

  // ---- seed a losing day (via API, as another device would) → daily loss breach ----
  const now = new Date();
  const iso = (h) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h)).toISOString();
  const seed = async (r, h) => {
    const id = crypto.randomUUID();
    await put(`/api/trades/${id}`, { ...badTrade, id, mode: 'LIVE', state: 'LOGGED', account_id: cid, entry_price: 2000, sl: 1990, risk_pct: 1, result_r: r,
      opened_at: iso(h), closed_at: iso(h), logged_at: iso(h), created_at: iso(h), updated_at: iso(h), exit_reason: 'SL hit', exit_price: 2000 + r * 10 });
  };
  await seed(-4, 0); await seed(-4, 0);
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(`${B}/prop?c=${cid}`, { waitUntil: 'networkidle0' });
  await until(() => document.body.innerText.includes('Daily loss limit breached'));
  ok(!!(await p.$('.banner-fail')) && (await text()).includes('Failed on'), 'detail: −8R in one day (−$8,000 > $5,000 limit) → FAILED with the reason and date');
  ok(!!(await p.$('.floor-chart svg')) && !!(await p.$('.floor-chart .fc-breach')), 'detail: floor chart with a breach marker');

  // ---- payouts & fees ----
  const addTx = async (kind, amount) => {
    await p.evaluate((kind) => { const s = document.querySelector('.ptx-form select'); s.value = kind; s.dispatchEvent(new Event('change', { bubbles: true })); }, kind);
    await p.evaluate(() => [...document.querySelectorAll('.ptx-form label.field')].find((l) => l.textContent.startsWith('Amount')).querySelector('input').focus());
    await p.keyboard.type(String(amount));
    await p.evaluate(() => document.querySelector('.ptx-form .btn-primary').click());
    await wait(400);
  };
  await addTx('deposit', 540);
  await addTx('withdrawal', 1000);
  await until(() => document.querySelectorAll('.ptx-card .ptx li').length === 2);
  const net = await p.$eval('.ptx-card .pnet', (e) => e.textContent);
  ok(net.includes('Deposits$540.00') && net.includes('Withdrawals$1,000.00'), 'deposits & withdrawals recorded');
  ok(!!(await p.$('.ptx-card .chart svg')), 'equity curve drawn from P&L + deposits − withdrawals');
  await p.evaluate(() => [...document.querySelectorAll('.ptx-toggles input')][1].click());
  await wait(200);
  ok((await p.$eval('.ptx-card .pnet', (e) => e.textContent)) !== net, 'excluding withdrawals changes the equity figures');
  await p.screenshot({ path: `${OUT}/p9-detail-light.png`, fullPage: true });

  // ---- overview cards + table ----
  await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.pcard'));
  const stats = await p.$eval('.prop-stats', (e) => e.textContent);
  ok(/Failed\s*[1-9]/.test(stats), `overview: aggregate stats (${stats.replace(/\s+/g, ' ')})`);
  ok((await p.$eval('.ptable', (e) => e.textContent)).includes('Daily loss limit breached'), 'overview: table shows the failure reason');

  // ---- My profiles: listed, and usable as a preset ----
  ok((await text()).includes('My FTMO-style 100K'), 'My profiles card lists the saved profile');
  // ---- simulator ----
  await p.evaluate(() => document.querySelector('.psim').scrollIntoView());
  await p.evaluate(() => { const s = document.querySelector('.psim .ppreset select'); s.value = 'My profiles'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(200);
  await p.evaluate(() => document.querySelector('.psim .ppreset button').click());
  await btn('Run simulation');
  await until(() => document.querySelector('.psim-res'));
  ok((await p.$eval('.psim-res', (e) => e.textContent)).includes('windows passed'), 'simulator: result with rolling-window pass rate');
  await p.screenshot({ path: `${OUT}/p9-overview-light.png`, fullPage: true });

  // ---- dark + phone ----
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await p.goto(`${B}/prop?c=${cid}`, { waitUntil: 'networkidle0' });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await until(() => document.querySelector('.floor-chart svg'));
  await p.screenshot({ path: `${OUT}/p9-detail-dark.png`, fullPage: true });
  await p.setViewport({ width: 390, height: 844 });
  await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.pcard'));
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no horizontal page scroll');
  await p.screenshot({ path: `${OUT}/p9-phone.png`, fullPage: true });
  await wait(41000); // delete Undo window (10 s) + one background sync tick (30 s)
  ok(/Synced/.test(await p.evaluate(() => document.body.innerText)), 'sync pill settles to Synced (nothing stuck in the queue)');
  ok(badPuts.length === 0, `every sync PUT accepted ${badPuts.join(' | ')}`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  fail++; console.log('FAIL exception', e.message);
  await p.screenshot({ path: `${OUT}/p9-fail.png`, fullPage: true });
}
await browser.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
