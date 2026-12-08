// LOCAL TEST DB ONLY: 16 journal weeks × 4 full-size screenshots (2400×1350 JPEG, like phone/PC chart captures),
// uploaded through the real API, to stress the Journal page on a low-RAM phone.
import puppeteer from 'puppeteer-core';
import { randomUUID } from 'node:crypto';
const B = 'http://127.0.0.1:8788';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
// One noisy "chart" image per seed so JPEGs are realistically large (~400–900 KB).
const shot = (seed) => p.evaluate((seed) => new Promise((res) => {
  const c = document.createElement('canvas'); c.width = 2400; c.height = 1350;
  const x = c.getContext('2d'); x.fillStyle = '#0b1220'; x.fillRect(0, 0, 2400, 1350);
  let v = 700, r = seed * 9301 + 49297;
  for (let i = 0; i < 2400; i += 6) { r = (r * 9301 + 49297) % 233280; const d = (r / 233280 - 0.5) * 40; x.fillStyle = d > 0 ? '#16a34a' : '#dc2626'; x.fillRect(i, v, 4, Math.abs(d) + 6); v = Math.max(100, Math.min(1250, v + d)); }
  for (let i = 0; i < 4000; i++) { r = (r * 9301 + 49297) % 233280; x.fillStyle = `rgba(255,255,255,${(r % 100) / 900})`; x.fillRect(r % 2400, (r * 7) % 1350, 2, 2); }
  c.toBlob((b) => b.arrayBuffer().then((a) => res(Array.from(new Uint8Array(a)))), 'image/jpeg', 0.92);
}), seed);
const sec = (images) => ({ text: 'Structure note.', images });
let total = 0;
for (let w = 0; w < 16; w++) {
  const id = randomUUID();
  const ids = [];
  for (let k = 0; k < 4; k++) {
    const img = randomUUID();
    const bytes = Uint8Array.from(await shot(w * 10 + k));
    total += bytes.length;
    const r = await fetch(`${B}/api/images/${img}?week=${id}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: bytes });
    if (!r.ok) throw new Error(`image upload ${r.status} ${await r.text()}`);
    ids.push(img);
  }
  const monday = new Date(Date.UTC(2026, 7, 3 + w * 7)).toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const week = { id, number: w + 1, week_start: monday, created_at: now, updated_at: now, deleted_at: null, doc: { v: 1,
    analysis: { intro: 'Principles.', pairs: [{ pair: 'XAUUSD', weekly: sec([ids[0]]), daily: sec([ids[1]]), scenarios: [] }], reflection: '' },
    review: { pairs: [{ pair: 'XAUUSD', h4: sec([ids[2], ids[3]]) }], trades: [], conclusion: 'Done.' } } };
  const r = await fetch(`${B}/api/journal/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(week) });
  if (!r.ok) throw new Error(`week ${w + 1}: ${r.status} ${await r.text()}`);
}
console.log(`seeded 16 weeks, 64 screenshots, ${(total / 1048576).toFixed(1)} MB`);
await browser.close();
