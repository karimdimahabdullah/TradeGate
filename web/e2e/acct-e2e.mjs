// Overlay Account auto-pick: MT5's latest account → its prop challenge is preselected and used for the new trade;
// a manual pick wins; a personal MT5 account → Personal.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
let fail = 0; const ok = (c, m) => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const LOGIN = '77' + String(Date.now()).slice(-6), OTHER = '88' + String(Date.now()).slice(-6);
const now = new Date().toISOString();
const rules = { start_balance: 5000, max_dd: 500, dd_type: 'static', lock_level: null, daily_loss: 250, profit_target: 500, min_days: 3, consistency_pct: null, day_boundary: 'utc' };
const mk = (name, login) => ({ id: crypto.randomUUID(), name, firm: 'FundingPips', phase: 'Phase 1', start_date: '2026-11-01', rules, txns: [], mt5_login: login, created_at: now, updated_at: now, deleted_at: null });
const fp = mk('FundingPips 5K Phase 1', LOGIN), other = mk('Other 10K', '99999999');
for (const c of [fp, other]) ok((await fetch(`${B}/api/challenges/${c.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) })).ok, `challenge ${c.name} saved`);

const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-first-run'] });
let down = false; // the MT5 status can't be reached
async function overlay(latest) {
  const p = await b.newPage(); await p.setViewport({ width: 340, height: 700 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.setRequestInterception(true);
  p.on('request', (r) => {
    if (down && r.url().includes('/api/import/status')) return r.abort();
    if (r.url().includes('/api/import/status')) return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: true, last: null, positions: 0, accounts: [
      { login: latest, balance: 5000, equity: 5000, at: new Date().toISOString() }, { login: '99999999', balance: 10000, equity: null, at: '2026-12-01T00:00:00.000Z' }] }) });
    if (r.url().includes('/api/prices')) return r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' });
    r.continue();
  });
  await p.goto(B + '/overlay', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.body.innerText.includes('From MT5'), { timeout: 20000 }).catch(() => {});
  return { p, errs };
}
const pressed = (p) => p.evaluate(() => [...document.querySelectorAll('[aria-pressed="true"], [aria-checked="true"], .on, [data-on]')].map((e) => e.textContent.trim()));
const text = (p) => p.evaluate(() => document.body.innerText);

let { p, errs } = await overlay(OTHER);
await p.waitForFunction(() => [...document.querySelectorAll('[role=radio]')].some((x) => x.textContent.trim() === 'Other 10K'), { timeout: 20000 }).catch(() => {}); // a personal MT5 account
let t = await text(p);
ok(t.includes(`From MT5 #${OTHER}: personal account`), 'personal MT5 account → Personal');
ok((await pressed(p)).includes('Personal'), 'Personal preselected');
// manual pick wins over detection
await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Other 10K').click());
await new Promise((r) => setTimeout(r, 500));
ok((await pressed(p)).includes('Other 10K') && !(await text(p)).includes('From MT5'), 'manual pick sticks and hides the hint');
ok(!errs.length, 'no page errors'); await p.close();
({ p, errs } = await overlay(LOGIN));
await p.waitForFunction((l) => document.body.innerText.includes(`From MT5 #${l}: FundingPips`), { timeout: 20000 }, LOGIN).catch(() => {});
t = await text(p);
console.log('SEEN:', t.slice(0, 400).replaceAll(String.fromCharCode(10), ' | '));
ok(t.includes(`From MT5 #${LOGIN}: FundingPips 5K Phase 1`), 'MT5 account on FundingPips → hint names the challenge');
ok((await pressed(p)).includes('FundingPips 5K Phase 1'), 'FundingPips is preselected in Account');
down = true; await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.body.innerText.includes('From MT5'), { timeout: 10000 }).catch(() => {});
ok((await pressed(p)).includes('FundingPips 5K Phase 1'), 'no connection: the last MT5 account is remembered, not Personal');
await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Start checklist')).click());
await p.waitForFunction(() => !document.body.innerText.includes('Start checklist'), { timeout: 10000 }).catch(() => {});
const tr = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('tradegate'); r.onsuccess = () => { const q = r.result.transaction('trades').objectStore('trades').getAll(); q.onsuccess = () => res(q.result); }; }));
ok(tr.length === 1 && tr[0].account_id === fp.id, 'new trade is saved on the FundingPips challenge');
// clean up the draft so the next page starts from setup
await p.evaluate(async () => { const r = indexedDB.open('tradegate'); await new Promise((ok2) => { r.onsuccess = () => { const tx = r.result.transaction(['trades'], 'readwrite'); tx.objectStore('trades').clear(); tx.oncomplete = ok2; }; }); });
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs : '')); await p.close();

await b.close(); process.exitCode = fail ? 1 : 0;
