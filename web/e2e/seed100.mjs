// Seeds 100 realistic LIVE trades into LOCAL wrangler via the real PUT API, then screenshots dashboard + trades.
// Usage: node sim100.mjs <shots-dir>. Seeded RNG so the run is reproducible.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788', OUT = process.argv[2];
let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const iso = (d) => d.toISOString();
const ENTRY = ['E1','E2','E3','E4','E5','E6','E7','E8','E9'], EXIT = ['X1','X2','X3','X4','X5'];
const REASONS = ['SL hit', 'TP hit', 'trailed stop', 'manual structure break', 'Friday close'];
let t0 = new Date('2026-06-01T07:30:00.000Z'), ok = 0;
for (let i = 0; i < 100; i++) {
  t0 = new Date(t0.getTime() + (1 + rnd() * 2.2) * 86400e3);           // ~1-3 days apart → Jun..Dec
  if ([0, 6].includes(t0.getUTCDay())) t0 = new Date(t0.getTime() + 2 * 86400e3);
  const open = new Date(t0); open.setUTCHours(pick([1, 3, 8, 9, 10, 13, 14, 15, 22]), Math.floor(rnd() * 60));
  const close = new Date(open.getTime() + (2 + rnd() * 30) * 3600e3);
  const pair = rnd() < 0.85 ? pick(['USDJPY', 'XAUUSD']) : pick(['EURUSD', 'BTCUSD']);
  const dir = rnd() < 0.55 ? 'long' : 'short';
  const violated = rnd() < 0.18;                                          // ~18% broke a rule
  const broken = violated ? [pick(['E7', 'E8', 'E4', 'X5', 'X1'])] : [];
  const u = rnd();
  // Disciplined trades: ~46% win avg ~2.4R; violations do worse.
  const winP = violated ? 0.3 : 0.46;
  const R = u < winP ? +(1.6 + rnd() * 1.9).toFixed(2) : u < winP + 0.08 ? +((rnd() - 0.5) * 0.15).toFixed(2) : -(violated ? +(1 + rnd() * 0.4).toFixed(2) : 1);
  const entry = pair === 'XAUUSD' ? 2300 + rnd() * 400 : pair === 'USDJPY' ? 140 + rnd() * 15 : pair === 'EURUSD' ? 1.05 + rnd() * .1 : 60000 + rnd() * 30000;
  const risk = entry * 0.004, s = dir === 'long' ? 1 : -1;
  const sl = entry - s * risk, tp = entry + s * risk * 2.5, exit = entry + s * risk * R;
  const reason = R > 1.5 ? pick(['TP hit', 'trailed stop']) : R < -0.5 ? 'SL hit' : pick(['manual structure break', 'Friday close']);
  const brokenExit = broken.filter((b) => b.startsWith('X'));
  const ticked = ENTRY.filter((e) => !broken.includes(e));
  const logged = new Date(close.getTime() + 600e3);
  const id = crypto.randomUUID();
  const t = { id, mode: 'LIVE', pair, direction: dir, state: 'LOGGED', rules_version: 1, entry_ticked: ticked,
    override: broken.some((b) => b.startsWith('E')), broken_rules: broken,
    entry_price: +entry.toFixed(5), sl: +sl.toFixed(5), tp: +tp.toFixed(5), risk_pct: 1, opened_at: iso(open),
    exit_price: +exit.toFixed(5), closed_at: iso(close), exit_reason: reason,
    exit_ticked: EXIT.filter((x) => !brokenExit.includes(x) && rnd() < 0.5), result_r: R, pnl: +(R * 100).toFixed(2),
    notes: 'SIMULATED', screenshot_url: null, created_at: iso(open), updated_at: iso(logged), logged_at: iso(logged), deleted_at: null };
  const r = await fetch(`${B}/api/trades/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) });
  if (r.status === 200) ok++; else console.log('PUT failed', r.status, await r.text());
}
console.log(`seeded ${ok}/100`);
