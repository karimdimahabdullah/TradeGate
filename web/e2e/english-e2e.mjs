// "Fix English" in the journal: replaces the text, Undo, errors, and never overwrites typing done meanwhile.
// The AI itself is faked here, so the suite is repeatable and uses none of the daily free allowance.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
const OUT = process.argv[2];
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.evaluateOnNewDocument(() => {
  const real = window.fetch;
  window.fetch = async (u, o) => {
    if (u !== '/api/english') return real(u, o);
    await new Promise((r) => setTimeout(r, 400));
    const { status, body } = window.__ai;
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
});
const ai = (status, body) => p.evaluate((x) => { window.__ai = x; }, { status, body });
const box = () => p.$eval('.jtext .rich-edit', (t) => t.innerText.trim());
const status = (s) => p.waitForFunction((x) => document.querySelector('.fix-en [role=status]').textContent.includes(x), { timeout: 5000 }, s);
const press = (x) => p.evaluate((x) => [...document.querySelectorAll('.fix-en button')].find((b) => b.textContent === x).click(), x);
try {
  await p.setViewport({ width: 1280, height: 900 });
  await p.goto(`${B}/journal`, { waitUntil: 'networkidle0' });
  await p.click('::-p-text(New journal)'); await p.waitForSelector('.new-journal'); await p.click('::-p-text(Create journal)');
  await p.waitForSelector('.week-h'); await p.click('[role="tab"]::-p-text(Sunday)');
  ok(await p.$eval('.fix-en button', (b) => b.disabled), 'nothing to fix in an empty box');
  const mine = 'i was enter late becuase price move fast', good = 'I entered late because the price moved fast.';
  await p.type('.jtext .rich-edit', mine);
  await ai(200, { text: good }); await press('Fix English'); await status('Corrected');
  ok(await box() === good, 'the corrected text replaces yours');
  await p.screenshot({ path: `${OUT}/english.png` });
  await press('Undo'); ok(await box() === mine, 'Undo brings your own text back');
  await press('Fix English'); await p.click('.jtext .rich-edit'); await p.keyboard.press('End'); await p.keyboard.type(' today'); await status('changed while');
  ok((await box()).endsWith(' today'), 'typing during the check is kept');
  await ai(502, { error: 'The AI changed a number, so your text was left as it is. Try again.' });
  await press('Fix English'); await status('changed a number');
  ok((await box()).endsWith(' today'), 'an error leaves the text alone and says why');
  await ai(200, { text: good }); await press('Fix English'); await status('Corrected');
  await p.waitForFunction(() => document.querySelector('.week-h [role="status"]').textContent === 'Saved', { timeout: 5000 });
  await p.reload({ waitUntil: 'networkidle0' }); await p.waitForSelector('.week-h'); await p.click('[role="tab"]::-p-text(Sunday)');
  ok(await box() === good, 'the corrected text is saved');
  await p.setViewport({ width: 360, height: 740 });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  await p.evaluate(() => { const b = document.querySelector('.jtext .rich-edit'); b.scrollIntoView({ block: 'center' }); b.focus(); getSelection().selectAllChildren(b); }); await p.waitForSelector('.rich-pop');
  ok(await p.$eval('.rich-pop', (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'the format bar fits a phone');
  await p.screenshot({ path: `${OUT}/english-phone.png` });
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, e.message); await p.screenshot({ path: `${OUT}/fail.png` }); }
await browser.close();
