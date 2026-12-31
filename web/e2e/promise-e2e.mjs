// Promises: locked on the server, enforced in the overlay and Settings, shown on the badge.
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2], WEB = process.argv[3];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (path, method, body) => fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = async (path) => (await fetch(B + path)).json();
const list = async () => (await get('/api/promises')).promises;
/** Straight into the throwaway test database: the app itself has no way to remove or age a promise. */
const sql = (q) => execFileSync(process.execPath, [`${WEB}/node_modules/wrangler/bin/wrangler.js`, 'd1', 'execute', 'tradegate', '--local', '--persist-to', process.env.PERSIST, '--command', q], { cwd: WEB, stdio: 'pipe' });
const inMonths = (n) => { const d = new Date(); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString(); };
const promise = (doc, over = {}) => ({ id: crypto.randomUUID(), doc, length: '6m', expect: inMonths(6), ...over });
const gold = { kind: 'pairs', pairs: ['XAUUSD'] };

// ---- server ----
await send('/api/settings/pairs', 'PUT', { value: ['XAUUSD', 'EURUSD'] });
let r = await send('/api/promises', 'POST', promise(gold, { expect: new Date(Date.parse(inMonths(6)) + 3_600_000).toISOString() }));
ok(r.status === 400 && /clock/.test((await r.json()).error), 'an end date that differs from the one shown is refused');
r = await send('/api/promises', 'POST', promise({ kind: 'own', text: 'make $500' }));
ok(r.status === 400, 'a money target is refused by the server');
const first = promise(gold);
r = await send('/api/promises', 'POST', first);
ok(r.ok, `gold promise locked ${r.ok ? '' : await r.text()}`);
r = await send('/api/promises', 'POST', first);
ok(r.ok && (await list()).length === 1, 'the same press sent again adds nothing');
r = await send('/api/promises', 'POST', promise({ kind: 'pairs', pairs: ['EURUSD'] }));
ok(r.status === 409, 'a second pairs promise is refused');
const before = JSON.stringify(await list());
for (const m of ['PUT', 'DELETE', 'PATCH']) for (const path of ['/api/promises', `/api/promises/${first.id}`]) await send(path, m, { ...first, doc: { kind: 'rules' } });
ok(JSON.stringify(await list()) === before, 'no request changes or removes it');
r = await send('/api/settings/pairs', 'PUT', { value: ['XAUUSD', 'EURUSD', 'GBPUSD'] });
ok(r.status === 400 && /Trade only XAUUSD/.test((await r.json()).error), 'the server refuses a new pair and names the promise');
ok((await send('/api/settings/pairs', 'PUT', { value: ['XAUUSD', 'EURUSD'] })).ok, 'the pairs you already had stay fine');
for (let i = 0; i < 9; i++) await send('/api/promises', 'POST', promise({ kind: 'own', text: `Reminder ${i}` }));
r = await send('/api/promises', 'POST', promise({ kind: 'own', text: 'One more' }));
ok(r.status === 409 && (await list()).length === 10, 'at most 10 at once');
