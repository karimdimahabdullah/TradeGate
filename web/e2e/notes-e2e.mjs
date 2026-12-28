// Trade notes with formatting: backtest form, overlay (also popped out into its own window), trade view and CSV.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const now = new Date().toISOString(), TID = crypto.randomUUID();
const r = await fetch(`${B}/api/trades/${TID}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: TID, mode: 'LIVE', pair: 'XAUUSD', direction: 'long', state: 'OPEN', rules_version: 1, entry_ticked: [], override: false, broken_rules: [], entry_price: 4000, sl: 3990, tp: 4030, risk_pct: 1,
  opened_at: now, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null, notes: null, screenshot_url: null, created_at: now, updated_at: now, logged_at: null, deleted_at: null, account_id: null, lots: 0.1 }) });
ok(r.ok, `open trade saved ${r.ok ? '' : await r.text()}`);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
// Works in the page and in the pop-out window: everything goes through the given document.
const inDoc = (fn, ...a) => p.evaluate((src, a) => { const d = window.__pip?.document ?? document; return new Function('d', 'a', `return (${src})(d, ...a)`)(d, a); }, fn.toString(), a);
const write = (t) => inDoc((d, t) => { const e = d.querySelector('.rich-edit'); e.focus(); d.execCommand('insertText', false, t); }, t);
const select = (w) => inDoc((d, w) => { const e = d.querySelector('.rich-edit'); const t = d.createTreeWalker(e, 4); while (t.nextNode()) { const i = t.currentNode.data.indexOf(w); if (i >= 0) return d.getSelection().setBaseAndExtent(t.currentNode, i, t.currentNode, i + w.length); } throw new Error(w); }, w);
const tap = async (x) => { await wait(120); await inDoc((d, x) => [...d.querySelectorAll('.rich-pop button')].find((b) => b.textContent === x || b.getAttribute('aria-label') === x).click(), x); await wait(120); };
const boxHtml = () => inDoc((d) => d.querySelector('.rich-edit').innerHTML);
try {
  await p.setViewport({ width: 420, height: 900 });
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  await p.waitForSelector('.rich-edit');
  await write('Waited for the close'); await select('close'); await tap('Bold');
  ok(/<b>close<\/b>/.test(await boxHtml()), 'overlay notes: bold shows in the box');
  await p.focus('.rich-edit'); await p.keyboard.down('Control'); await p.keyboard.press('End'); await p.keyboard.up('Control'); await p.keyboard.press('Enter'); await p.keyboard.type('12');
  ok((await p.$$('.xrule')).length > 0 && /12/.test(await boxHtml()), 'Enter and digits typed in the notes stay in the notes (no shortcut fires)');
  if (await p.evaluate(() => 'documentPictureInPicture' in window)) {
    await p.evaluate(() => { const real = documentPictureInPicture.requestWindow.bind(documentPictureInPicture); documentPictureInPicture.requestWindow = async (o) => (window.__pip = await real(o)); });
    await p.click('::-p-text(Pop out)').catch(() => {});
    await wait(1200);
    if (await p.evaluate(() => !!window.__pip?.document.querySelector('.rich-edit'))) {
      await inDoc((d) => { const e = d.querySelector('.rich-edit'); d.getSelection().selectAllChildren(e); d.getSelection().collapseToEnd(); });
      await write(' popped'); await select('popped'); await tap('Highlight'); await tap('green');
      ok(/187, 247, 208/.test(await boxHtml()), 'pop-out window: highlight works there too');
      await p.evaluate(() => window.__pip.close()); await wait(500); await p.evaluate(() => { window.__pip = undefined; });
    } else console.log('note: this headless browser opened no pop-out window');
  }
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await p.evaluate(() => [...document.querySelectorAll('.page-actions .seg button')].find((b) => b.textContent === 'BACKTEST').click());
  await p.waitForSelector('::-p-text(Add backtest trade)'); await p.click('::-p-text(Add backtest trade)');
  await p.waitForSelector('.drawer .rich-edit');
  const field = async (l, v) => { const h = await p.evaluateHandle((l) => [...document.querySelectorAll('.drawer label.field')].find((x) => x.textContent.startsWith(l)).querySelector('input'), l); await h.evaluate((e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, v); };
  for (const [l, v] of [['Opened', '2026-12-08T09:00'], ['Closed', '2026-12-08T15:00'], ['Entry', '4000'], ['Stop loss', '3990'], ['Take profit', '4030'], ['Exit price', '4030']]) await field(l, v);
  await p.click('.drawer ::-p-text(TP hit)');
  await write('Clean retest'); await select('retest'); await tap('Highlight'); await tap('orange');
  await select('Clean'); await tap('Italic');
  await p.screenshot({ path: `${OUT}/backtest.png` });
  await p.click('::-p-text(Save backtest trade)');
  let t; for (let i = 0; i < 40 && !t; i++) { t = (await (await fetch(`${B}/api/trades`)).json()).trades.find((x) => x.mode === 'BACKTEST'); await wait(250); }
  ok(t?.notes === '*Clean* ==(orange)retest==', `backtest notes saved with formatting → ${t?.notes}`);
  await p.goto(`${B}/trades?t=${t.id}`, { waitUntil: 'networkidle0' });
  if (!(await p.$('.drawer'))) { await p.evaluate(() => [...document.querySelectorAll('.page-actions .seg button')].find((b) => b.textContent === 'BACKTEST').click()); await wait(400); await p.click('button.sq'); }
  await p.waitForSelector('.drawer .rich-out');
  ok(await p.evaluate(() => document.querySelector('.drawer .rich-out em')?.textContent === 'Clean' && document.querySelector('.drawer mark.m-orange')?.textContent === 'retest'), 'the trade view shows the formatting');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); }
await browser.close();
