// Phase 7a/7b: backtest quick entry + CSV import, exports, full backup → wipe → restore, 30-day purge, reminder.
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const WEB = process.argv[3]; // web/ folder (for wrangler d1 execute)
const DL = join(OUT, 'downloads');
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// The project's own wrangler (npx may try the network); PERSIST = the test server's --persist-to folder.
const d1 = (sql) => execSync(`"${join(WEB, 'node_modules', '.bin', 'wrangler.cmd')}" d1 execute tradegate --local ${process.env.PERSIST ? `--persist-to "${process.env.PERSIST}"` : ''} --command "${sql}"`, { cwd: WEB, stdio: 'pipe', shell: true }).toString();
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }
rmSync(DL, { recursive: true, force: true }); mkdirSync(DL, { recursive: true });

// Seed a journal week with one screenshot on the server (so the backup must include it)
const weekId = crypto.randomUUID(), imgId = crypto.randomUUID();
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(80).fill(9)]);
await fetch(`${B}/api/images/${imgId}?week=${weekId}`, { method: 'PUT', body: png });
const now = new Date().toISOString();
const week = { id: weekId, number: 26, week_start: '2026-11-23', created_at: now, updated_at: now, deleted_at: null, doc: { v: 1,
  analysis: { intro: 'Backup me', pairs: [{ pair: 'XAUUSD', weekly: { text: 'w', images: [imgId] }, daily: { text: '', images: [] }, scenarios: [] }], reflection: '' },
  review: { pairs: [{ pair: 'XAUUSD', h4: { text: '', images: [] } }], trades: [], conclusion: '' } } };
await fetch(`${B}/api/journal/${weekId}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(week) });

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: process.env.HEADFUL ? false : true, slowMo: process.env.HEADFUL ? 25 : 0 });
const errors = [];
async function page(ctx = browser) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewport({ width: 1366, height: 900 });
  const cdp = await p.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  return p;
}
const text = (p) => p.evaluate(() => document.body.innerText);
const newest = async (prefix) => { for (let i = 0; i < 40; i++) { const f = readdirSync(DL).filter((x) => x.startsWith(prefix) && !x.endsWith('.crdownload')); if (f.length) { const path = join(DL, f.sort().at(-1)); if (statSync(path).size > 0) { await wait(300); return path; } } await wait(250); } return null; }; // wait until the browser has written the file

try {
  const p = await page();
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  ok((await text(p)).includes('You have not downloaded a backup yet'), 'backup reminder shows before the first backup');
  // It shows when the site opens, tucks away by itself, and stays findable in the alerts bell's dropdown.
  await wait(8500);
  ok(!(await p.$('.backup-nudge')), 'the reminder goes away by itself after a few seconds');
  await p.click('.bell > .btn');
  await p.waitForSelector('.bell-pop');
  ok(await p.evaluate(() => document.querySelector('.bell-backup')?.textContent.includes('Download a full backup')), 'it is still in the alerts bell dropdown');
  await p.keyboard.press('Escape');
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  await wait(1500);
  ok(!(await p.$('.backup-nudge')), 'not shown again on the next page in the same visit');
  ok(await p.evaluate(() => { const b = document.querySelector('.bell > .btn').getBoundingClientRect(); const s = document.querySelector('.page-actions .seg, .page-actions .btn:not(.btn-icon)')?.getBoundingClientRect(); return Math.round(b.height) === 36 && (!s || Math.round(s.height) === 36); }),
    'the bell is the same height as the buttons beside it (36 px)');
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });

  // ---- Backtest quick entry ----
  await p.click('[role="radio"]::-p-text(BACKTEST)');
  await p.click('::-p-text(Add backtest trade)');
  await p.waitForSelector('.drawer');
  const setDt = (i, v) => p.evaluate((i, v) => { const el = document.querySelectorAll('.drawer input[type=datetime-local]')[i]; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, i, v);
  const typeAt = async (i, v) => { const el = (await p.$$('.drawer .grid2 input'))[i]; await el.click({ clickCount: 3 }); await el.type(v); };
  await setDt(0, '2026-03-02T09:00'); await setDt(1, '2026-03-02T15:00');
  await typeAt(2, '2000'); await typeAt(3, '1990'); await typeAt(4, '2030'); await typeAt(5, '2020');
  await p.click('.drawer [role="radio"]::-p-text(trailed stop)');
  await p.click('::-p-text(Save backtest trade)');
  await p.waitForFunction(() => document.querySelector('.drawer .form-msg')?.textContent.includes('Saved'), { timeout: 5000 });
  ok((await p.$eval('.drawer .form-msg', (e) => e.textContent)).includes('+2.00R · rules followed'), 'quick entry saves a BACKTEST trade (+2.00R, rules followed) and clears the form');
  await setDt(0, '2026-03-03T09:00'); await setDt(1, '2026-03-03T12:00');
  await typeAt(2, '2000'); await typeAt(3, '1990'); await typeAt(4, '2030'); await typeAt(5, '1990');
  await p.click('.drawer [role="radio"]::-p-text(SL hit)');
  await p.click('.chip-toggle::-p-text(E8)');
  await p.keyboard.down('Control'); await p.keyboard.press('Enter'); await p.keyboard.up('Control');
  await p.waitForFunction(() => document.querySelector('.drawer .form-msg')?.textContent.includes('broke E8'), { timeout: 5000 });
  ok(true, 'second quick entry with E8 broken saves as a violation (Ctrl+Enter)');
  await p.keyboard.press('Escape');

  // ---- CSV import with one bad row ----
  const csv = ['pair,direction,opened_at,entry,sl,tp,risk_pct,closed_at,exit_price,exit_reason,broken_rules,notes',
    'XAUUSD,buy,2026-03-04 09:00,2000,1990,2030,1,2026-03-04 15:00,2030,TP hit,,"first, with comma"',
    'USDJPY,up,2026-03-05 09:00,150,149,153,1,2026-03-05 15:00,149,SL hit,,bad direction',
    'USDJPY,sell,2026-03-06 09:00,150,151,147,1,2026-03-06 15:00,151,SL hit,X1,'].join('\n');
  const csvPath = join(OUT, 'import.csv'); writeFileSync(csvPath, csv);
  await p.click('::-p-text(Import CSV)');
  await p.waitForSelector('.drawer input[type=file]');
  await (await p.$('.drawer input[type=file]')).uploadFile(csvPath);
  await p.waitForSelector('.preview');
  const prev = await text(p);
  ok(prev.includes('2 of 3 rows are ready to import') && prev.includes('direction: "up"'), 'CSV preview: 2 of 3 valid, bad row explains the problem');
  await p.screenshot({ path: `${OUT}/csv-preview.png` });
  await p.click('::-p-text(Import 2 valid rows)');
  await p.waitForFunction(() => document.body.innerText.includes('Imported 2 backtest trades'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.body.innerText.includes('4 backtest trades'), { timeout: 8000 });
  ok(true, 'after import the BACKTEST log has 4 trades (2 quick + 2 CSV)');
  await p.screenshot({ path: `${OUT}/backtest-grid.png`, fullPage: true });

  // ---- Exports ----
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  await p.click('::-p-text(Export trades (CSV))');
  const csvOut = await newest('tradegate-trades-');
  const lines = csvOut ? readFileSync(csvOut, 'utf8').trim().split('\r\n') : [];
  ok(lines.length === 5 && lines[0].startsWith('id,mode,block') && lines.some((l) => l.includes('"first, with comma"')), `CSV export: header + 4 rows, commas quoted (${lines.length - 1} rows)`);
  rmSync(csvOut, { force: true });
  await p.click('::-p-text(Export trades (JSON))');
  const jsonOut = await newest('tradegate-trades-');
  ok(jsonOut && JSON.parse(readFileSync(jsonOut, 'utf8')).length === 4, 'JSON export has the 4 trades');

  // ---- Full backup ----
  await wait(1500); // let the journal week pull in
  await p.click('::-p-text(Download full backup)');
  await p.waitForFunction(() => document.body.innerText.includes('Backup downloaded'), { timeout: 15000 });
  const bak = await newest('tradegate-backup-');
  const bj = JSON.parse(readFileSync(bak, 'utf8'));
  ok(bj.format === 'tradegate-backup' && bj.trades.length === 4 && bj.weeks.length === 1 && bj.images.length === 1, `backup file: ${bj.trades.length} trades, ${bj.weeks.length} week, ${bj.images.length} screenshot`);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle0' });
  ok(!(await text(p)).includes('backup yet'), 'reminder disappears after a backup');

  // ---- Disaster recovery: wipe the server, restore on a fresh device ----
  d1('DELETE FROM trades; DELETE FROM journal_weeks; DELETE FROM images');
  const ctx = await browser.createBrowserContext();
  const p2 = await page(ctx);
  await p2.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  const inp = await p2.$('input[type=file][accept*="json"]');
  await inp.uploadFile(bak);
  await p2.waitForFunction(() => document.body.innerText.includes('Restored'), { timeout: 15000 });
  ok((await text(p2)).includes('Restored 4 trades, 1 journal weeks and 1 screenshots'), 'restore on a fresh device: 4 trades, 1 week, 1 screenshot');
  await p2.waitForFunction(() => document.body.innerText.includes('Synced'), { timeout: 20000 });
  const st = await (await fetch(`${B}/api/trades?since=`)).json();
  const sj = await (await fetch(`${B}/api/journal?since=`)).json();
  const si = await fetch(`${B}/api/images/${imgId}`);
  ok(st.trades.length === 4 && sj.weeks.length === 1 && si.ok, 'server is whole again after restore (trades, week, screenshot)');
  await p2.evaluate(() => { document.querySelector('.form-msg').textContent = ''; });
  await inp.uploadFile(bak);
  await p2.waitForFunction(() => document.body.innerText.includes('Restored'), { timeout: 15000 });
  ok((await text(p2)).includes('Restored 0 trades, 0 journal weeks and 0 screenshots; 5 records were already up to date'), 'restoring again is a no-op (never overwrites newer/equal data)');
  await ctx.close();

  // ---- 30-day purge ----
  const oldId = crypto.randomUUID();
  const old = new Date(Date.now() - 400 * 86_400_000).toISOString(); // deleted records are kept 365 days (tombstones)
  await fetch(`${B}/api/trades/${oldId}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...bj.trades[0], id: oldId, deleted_at: old, updated_at: new Date().toISOString() }) });
  // Make the purge due only AFTER the old trade exists: the open app page syncs on its own and would otherwise
  // run the purge in between (it then skips a day, so the old trade survived the check).
  d1("DELETE FROM settings WHERE key = 'purge_last'"); // the purge runs at most once a day (D1 quota); make it due
  await fetch(`${B}/api/trades?since=`); await wait(800);
  const after = await (await fetch(`${B}/api/trades?since=`)).json();
  ok(!after.trades.some((t) => t.id === oldId), 'a trade deleted 400 days ago is purged from the server');
} catch (e) {
  ok(false, e.message);
}
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
