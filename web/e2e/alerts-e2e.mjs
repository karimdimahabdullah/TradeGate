// Alerts: MT5 entry / close / Inbox and logged trades create alerts; bell; New → Seen on open; synced read state; push endpoints.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await wait(1000); } }
const J = { 'content-type': 'application/json' };
const post = (body) => fetch(`${B}/api/import/mt5`, { method: 'POST', headers: J, body: JSON.stringify(body) }).then((r) => r.json());
const notes = async () => (await (await fetch(`${B}/api/notifications?since=`)).json()).notifications;
const nowS = () => Math.floor(Date.now() / 1000);
const LOGIN = '60' + String(Date.now()).slice(-6);
const iso = () => new Date().toISOString();
const draft = (o) => ({ id: crypto.randomUUID(), mode: 'LIVE', pair: 'USDJPY', direction: 'short', state: 'DRAFT', rules_version: 1, entry_ticked: [], override: false, broken_rules: [],
  entry_price: null, sl: null, tp: null, risk_pct: 1, opened_at: null, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null,
  notes: null, screenshot_url: null, created_at: iso(), updated_at: iso(), logged_at: null, deleted_at: null, account_id: null, lots: null, ...o });

try {
  // ---- push endpoints ----
  const cfg = await (await fetch(`${B}/api/push`)).json();
  ok(cfg.enabled && cfg.publicKey?.length === 87, 'GET /api/push: push set up, public key served');
  ok((await fetch(`${B}/api/push`, { method: 'POST', headers: J, body: JSON.stringify({ endpoint: 'http://evil', device: crypto.randomUUID() }) })).status === 400, 'push subscribe: non-https endpoint → 400');
  ok((await fetch(`${B}/api/push`, { method: 'POST', headers: J, body: JSON.stringify({ endpoint: 'https://push.example/x', device: 'nope' }) })).status === 400, 'push subscribe: bad device id → 400');
  ok((await fetch(`${B}/push-sw.js`)).ok, 'service worker push handler is served');

  // ---- MT5 entry and close on a checklist trade ----
  const T = draft({});
  ok((await fetch(`${B}/api/trades/${T.id}`, { method: 'PUT', headers: J, body: JSON.stringify(T) })).ok, 'checklist trade started (draft)');
  const pos = { position_id: '7101', symbol: 'USDJPY', direction: 'sell', opened_at: nowS() - 30, open_price: 150.5, sl: 151, tp: 149.5, lots: 0.3, closed_at: null, close_price: null, profit: null };
  await post({ login: LOGIN, positions: [pos] });
  let n = await notes();
  ok(n.some((x) => x.id === `mt5_open:${T.id}` && x.title === 'USDJPY sell entered in MT5' && !x.read_at), 'alert: MT5 entry filled the checklist trade');
  await post({ login: LOGIN, positions: [{ ...pos, closed_at: nowS(), close_price: 150, profit: 98.7 }] });
  n = await notes();
  const closed = n.find((x) => x.id === `mt5_closed:${T.id}`);
  ok(closed && closed.title === 'USDJPY sell closed in MT5 · +$98.70' && closed.body === 'Mark the exit rules and log it.' && closed.url === '/overlay', 'alert: MT5 closed it → mark the exit rules and log it');

  // ---- Inbox: recent close alerts, history does not, resend does not duplicate ----
  const inboxPos = { position_id: '7102', symbol: 'ETHUSD', direction: 'buy', opened_at: nowS() - 900, open_price: 2000, sl: 1990, tp: 0, lots: 0.1, closed_at: nowS() - 60, close_price: 1995, profit: -50 };
  const oldPos = { ...inboxPos, position_id: '7103', opened_at: nowS() - 5 * 86400, closed_at: nowS() - 4 * 86400 };
  await post({ login: LOGIN, positions: [inboxPos, oldPos] });
  await post({ login: LOGIN, positions: [inboxPos, oldPos] }); // EA resend
  n = await notes();
  ok(n.filter((x) => x.id === `inbox:${LOGIN}-7102`).length === 1 && n.find((x) => x.id === `inbox:${LOGIN}-7102`).title === 'ETHUSD buy closed in MT5 · −$50.00', 'alert: new closed position in the Inbox (once, even after a resend)');
  ok(!n.some((x) => x.id === `inbox:${LOGIN}-7103`), 'no alert for old history (backfill does not flood)');
  const recent = (await (await fetch(`${B}/api/notifications?recent=1`)).json()).notifications;
  ok(recent.length >= 3 && recent[0].created_at >= recent.at(-1).created_at, 'service worker feed: recent alerts, newest first');

  // ---- browser: bell, New → Seen ----
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setViewport({ width: 1366, height: 900 });
  const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 25000 }, ...a);
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await until(() => Number(document.querySelector('.bell-count')?.textContent) >= 3);
  ok(true, 'bell shows the unread count');
  await until(() => [...document.querySelectorAll('.mt5-row')].some((r) => r.textContent.includes('#7102') && r.querySelector('.badge.new')));
  ok(true, 'Inbox row from the alert shows New');
  await p.click('.bell > .btn');
  await until(() => document.querySelector('.bell-pop')?.innerText.includes('USDJPY sell closed in MT5'));
  ok(true, 'bell list shows the MT5 close alert');
  if (OUT) await (await p.$('.bell-pop')).screenshot({ path: `${OUT}/alerts-bell.png` });
  await p.keyboard.press('Escape');

  // logged on "another device" → New in the trade log until opened
  const other = crypto.randomUUID();
  const L = draft({ pair: 'EURUSD', direction: 'long', state: 'LOGGED', entry_price: 1.1, sl: 1.09, tp: 1.12, opened_at: iso(), exit_price: 1.12, closed_at: iso(), exit_reason: 'TP hit', result_r: 2, pnl: 200, logged_at: iso(), override: true, broken_rules: ['E1'] });
  const r = await fetch(`${B}/api/trades/${L.id}`, { method: 'PUT', headers: { ...J, 'X-TG-Device': other }, body: JSON.stringify(L) });
  ok(r.ok, `trade logged from another device ${r.ok ? '' : await r.text()}`);
  n = await notes();
  ok(n.some((x) => x.id === `logged:${L.id}` && x.device === other && !x.read_at && x.title === 'EURUSD buy logged · +2.00R'), 'alert: trade logged (unread here, tagged with the device that logged it)');
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await until(() => document.querySelector('.log tr.is-new .badge.new'));
  ok(true, 'trade log: the new trade shows New');
  if (OUT) await (await p.$('.log')).screenshot({ path: `${OUT}/alerts-log-new.png` });
  const newBefore = await p.evaluate(() => document.querySelectorAll('.log tr.is-new').length);
  await p.evaluate((id) => { location.href = `/trades?t=${id}`; }, L.id);
  await until(() => document.querySelector('.drawer'));
  ok(true, 'alert link /trades?t=<id> opens that trade');
  await p.evaluate(() => [...document.querySelectorAll('.drawer button')].find((b) => b.textContent === 'Close')?.click());
  await until((n) => document.querySelectorAll('.log tr.is-new').length === n - 1 && document.querySelector('.log .seen'), newBefore);
  ok(true, 'opened → marked Seen');
  await wait(3000);
  n = await notes();
  ok(!!n.find((x) => x.id === `logged:${L.id}`).read_at, 'seen synced to the server (your other devices see it as seen)');

  // logging settles the "log it" alert; a trade logged on THIS device is seen here automatically
  const me = await p.evaluate(() => localStorage.getItem('tg-device'));
  const closedTrade = (await (await fetch(`${B}/api/trades?since=`)).json()).trades.find((t) => t.id === T.id);
  const loggedT = { ...closedTrade, state: 'LOGGED', exit_ticked: ['X1'], exit_reason: closedTrade.exit_reason ?? 'TP hit', logged_at: iso(), updated_at: iso() };
  const lr = await fetch(`${B}/api/trades/${T.id}`, { method: 'PUT', headers: { ...J, 'X-TG-Device': me }, body: JSON.stringify(loggedT) });
  ok(lr.ok, `MT5-closed trade logged on this device ${lr.ok ? '' : await lr.text()}`);
  n = await notes();
  ok(!!n.find((x) => x.id === `mt5_closed:${T.id}`).read_at && !!n.find((x) => x.id === `mt5_open:${T.id}`).read_at, 'logging it settled its MT5 alerts');
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await wait(4000);
  n = await notes();
  ok(!!n.find((x) => x.id === `logged:${T.id}`)?.read_at, 'a trade logged on this device is seen here automatically');

  // mark all seen + test alert
  await p.click('.bell > .btn');
  await until(() => document.querySelector('.bell-pop'));
  await p.evaluate(() => [...document.querySelectorAll('.bell-pop button')].find((b) => b.textContent.includes('Mark all seen')).click());
  await until(() => !document.querySelector('.bell-count'));
  ok(true, 'Mark all seen clears the count');
  const t = await (await fetch(`${B}/api/push/test`, { method: 'POST', headers: J, body: '{}' })).json();
  ok(t.ok && typeof t.devices === 'number', `test alert endpoint works (${t.devices} devices subscribed locally)`);
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('#alerts-h') && !document.body.innerText.includes('Checking…'));
  await p.evaluate(() => document.querySelector('#alerts-h').scrollIntoView());
  if (OUT) await (await p.$('section[aria-labelledby="alerts-h"]')).screenshot({ path: `${OUT}/alerts-settings.png` });
  ok((await p.evaluate(() => document.body.innerText)).includes('Turn on alerts on this device'), 'Settings: Alerts card with Turn on');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  // cleanup: test Inbox rows dismissed (local DB only)
  for (const id of ['7102', '7103']) await fetch(`${B}/api/import/mt5/${LOGIN}-${id}`, { method: 'PUT', headers: J, body: JSON.stringify({ inbox: 'dismissed', trade_id: null, updated_at: new Date(Date.now() + 5000).toISOString() }) });
} catch (e) { ok(false, `exception ${e.message}`); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
