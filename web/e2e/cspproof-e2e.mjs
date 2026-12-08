// Proves the CSP is enforced AND that csp-hook.mjs records violations: deliberately breaks the policy 3 ways.
// Run with: node --import ./csp-hook.mjs cspproof-e2e.mjs   (against a local wrangler pages dev serving dist/)
import puppeteer from 'puppeteer-core';
import { readFileSync, existsSync } from 'node:fs';
const B = 'http://127.0.0.1:8788';
const LOG = new URL('./out/csp-violations.txt', import.meta.url); // web/e2e/out (git-ignored)
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const before = existsSync(LOG) ? readFileSync(LOG, 'utf8').length : 0;
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const res = await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
ok(/script-src 'self'/.test(res.headers()['content-security-policy'] ?? ''), 'CSP header is served with the app');
const ran = await p.evaluate(async () => {
  window.__inline = false;
  const s = document.createElement('script'); s.textContent = 'window.__inline = true'; document.body.append(s); // inline script
  const x = document.createElement('script'); x.src = 'https://example.com/evil.js'; document.body.append(x);       // foreign script
  await fetch('https://example.com/steal').catch(() => {});                                                        // foreign connect
  await new Promise((r) => setTimeout(r, 1500));
  return window.__inline;
});
ok(ran === false, 'inline script was blocked');
await new Promise((r) => setTimeout(r, 500));
const added = existsSync(LOG) ? readFileSync(LOG, 'utf8').slice(before) : '';
ok(/inline|unsafe-inline/i.test(added), 'hook recorded the inline-script violation');
ok(/example\.com\/evil/.test(added), 'hook recorded the foreign-script violation');
ok(/example\.com\/steal|connect-src/.test(added), 'hook recorded the foreign-connect violation');
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
