// Loaded with node --import: records every Content-Security-Policy violation any e2e suite's browser pages report.
import puppeteer from 'puppeteer-core';
import { appendFileSync } from 'node:fs';
const LOG = new URL('./out/csp-violations.txt', import.meta.url); // web/e2e/out (git-ignored)
const watch = (p, where) => p.on('console', (m) => {
  if (/Content.Security.Policy|Refused to (load|execute|apply|connect|create)/i.test(m.text())) appendFileSync(LOG, `${process.argv[1].split(/[\\/]/).pop()} · ${where} · ${m.text()}\n`);
});
const launch = puppeteer.launch.bind(puppeteer);
puppeteer.launch = async (opts) => {
  const b = await launch(opts);
  for (const p of await b.pages()) watch(p, 'first page');
  b.on('targetcreated', async (t) => { const p = await t.page().catch(() => null); if (p) watch(p, t.url()); });
  return b;
};
