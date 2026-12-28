// A pair added in Settings saves at once and shows in the overlay and in this week's journal, not in past weeks.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const now = new Date().toISOString();
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const dow = new Date().getUTCDay();
const monday = day(dow === 0 ? 1 : 1 - dow), lastMonday = day((dow === 0 ? 1 : 1 - dow) - 7);
const empty = { text: '', images: [] };
const week = (id, number, week_start) => ({ id, number, week_start, created_at: now, updated_at: now, deleted_at: null, doc: { v: 1,
  analysis: { intro: 'Principles', pairs: [{ pair: 'XAUUSD', weekly: { text: 'Gold uptrend', images: [] }, daily: empty, scenarios: [] }], reflection: '' },
  review: { pairs: [{ pair: 'XAUUSD', h4: empty }], trades: [], conclusion: '' } } });
const [CUR, OLD] = [crypto.randomUUID(), crypto.randomUUID()];
const get = async (path) => (await fetch(B + path)).json();
for (const w of [week(CUR, 2, monday), week(OLD, 1, lastMonday)]) {
  const r = await fetch(`${B}/api/journal/${w.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(w) });
  ok(r.ok, `week ${w.week_start} saved ${r.ok ? '' : await r.text()}`);
}

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const text = () => p.evaluate(() => document.body.innerText);
const until = (s) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 20000 }, s);
const go = (path) => p.goto(B + path, { waitUntil: 'networkidle0' });
const chips = () => p.$$eval('[aria-label="Current pairs"] .chip', (e) => e.map((x) => x.textContent.trim()).join());
const overlayPairs = () => p.$$eval('[role=radiogroup][aria-label="Pair"] button', (e) => e.map((x) => x.textContent).join());
const add = async (s) => { await p.type('input[placeholder="e.g. GBPUSD"]', s); await p.keyboard.press('Enter'); };
try {
  await p.setViewport({ width: 1280, height: 900 });
  await go('/settings');
  await add('gbpusd'); await until('GBPUSD added');
  await p.screenshot({ path: `${OUT}/settings.png` });
  await p.reload({ waitUntil: 'networkidle0' });
  ok(await chips() === 'XAUUSD,GBPUSD', `still there after a refresh → ${await chips()}`);
  await add('GBPUSD'); await until('already in your list');

  await go(`/journal?week=${CUR}&edit=1`); await until('Sunday · Analysis');
  const tab = (x) => p.evaluate((x) => [...document.querySelectorAll('[role=tab]')].find((b) => b.textContent.startsWith(x)).click(), x);
  await tab('Saturday'); await until('GBPUSD 4hr chart review');
  await tab('Sunday'); await until('GBPUSD weekly chart');
  ok(true, "this week's journal has the new pair in both parts");
  await p.screenshot({ path: `${OUT}/journal.png`, fullPage: true });
  ok((await get('/api/journal')).weeks.find((w) => w.id === CUR).doc.analysis.pairs.length === 1, 'only opening the week saves nothing');
  await p.evaluate(() => { const c = [...document.querySelectorAll('.card')].find((x) => x.querySelector('h2,h3')?.textContent === 'GBPUSD'); [...c.querySelectorAll('button')].find((b) => b.textContent.includes('Buy scenario')).click(); });
  let saved;
  for (let i = 0; i < 40; i++) { saved = (await get('/api/journal')).weeks.find((w) => w.id === CUR).doc; if (saved.analysis.pairs.length > 1) break; await new Promise((r) => setTimeout(r, 250)); }
  ok(saved.analysis.pairs[1]?.scenarios[0]?.name === 'GBPUSD 4hr buy scenario 1' && saved.analysis.pairs[0].weekly.text === 'Gold uptrend', 'a scenario on the new pair is saved; the gold analysis is untouched');
  await go(`/journal?week=${OLD}&edit=1`); await until('Sunday · Analysis'); await tab('Sunday'); await until('XAUUSD weekly chart');
  ok(!(await text()).includes('GBPUSD'), 'a past week keeps its own pairs');

  // an overlay that is already open learns of a pair added on another device when it comes back to view
  await p.setViewport({ width: 340, height: 700 });
  await go('/overlay'); await until('Start checklist');
  ok(await overlayPairs() === 'XAUUSD,GBPUSD', `overlay offers it → ${await overlayPairs()}`);
  const many = ['XAUUSD', 'GBPUSD', 'EURUSD', 'USDJPY', 'BTCUSD', 'US30'];
  await fetch(`${B}/api/settings/pairs`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: many }) });
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await p.waitForFunction(() => document.querySelectorAll('[role=radiogroup][aria-label="Pair"] button').length === 6, { timeout: 10000 });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'six pairs fit the 340px overlay');
  await p.screenshot({ path: `${OUT}/overlay.png` });

  await p.setViewport({ width: 1280, height: 900 });
  await go('/settings'); await p.click('[aria-label="Remove US30"]'); await until('US30 removed');
  ok((await get('/api/settings/pairs')).value.join() === many.slice(0, 5).join(), 'removing saves at once');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); console.log((await text()).slice(0, 1500)); }
await browser.close();
