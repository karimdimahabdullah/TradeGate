// Phone-sized checks (360 px, touch) of the 2026-12-08 fixes against a LOCAL test server with seed100 + seedjournal.
import puppeteer from 'puppeteer-core';
const B = 'http://127.0.0.1:8788';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await browser.newPage();
// No live quotes in tests (the feed needs the internet; no quote = no market-price check).
await p.setRequestInterception(true);
p.on('request', (r) => (r.url().includes('/api/prices') ? r.respond({ status: 200, contentType: 'application/json', body: '{"quotes":{},"errors":{}}' }) : r.continue()));
await p.setViewport({ width: 360, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const until = (fn, ...a) => p.waitForFunction(fn, { timeout: 30000 }, ...a);
const overflowX = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
try {
  ok(await p.evaluate(() => matchMedia('(pointer: coarse)').matches), 'emulated touch screen (pointer: coarse)');

  // Journal: no previews on phones, screenshots fit, two-tap remove, viewer closes on Back.
  await p.goto(`${B}/journal`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelectorAll('.week-card img').length >= 1);
  ok(await overflowX() <= 0, `journal cards: no sideways scroll (${await overflowX()} px)`);
  await p.click('.week-card-open');
  await until(() => document.querySelectorAll('.week-read .read-shot img').length >= 1);
  ok(await overflowX() <= 0 && !(await p.$('.week-read .rich-edit')), `journal: a saved week opens as a finished page that fits the phone (${await overflowX()} px)`);
  await p.tap('.week-read .btn-primary'); // Edit
  await until(() => document.querySelectorAll('.thumb-x').length >= 1);
  await wait(1000);
  ok(await overflowX() <= 0, `journal: no sideways scroll (${await overflowX()} px)`);
  const size = await p.evaluate(() => { const r = document.querySelector('.thumb-x').getBoundingClientRect(); return [r.width, r.height]; });
  ok(size[0] >= 44 && size[1] >= 44, `journal: remove button is ${size.join('×')} px (≥ 44)`);
  const count = () => p.evaluate(() => document.querySelectorAll('.thumb-x').length);
  const n0 = await count();
  await p.evaluate(() => document.querySelector('.thumb-x').scrollIntoView({ block: 'center' }));
  await p.tap('.thumb-x');
  await wait(300);
  ok(await count() === n0 && await p.evaluate(() => !!document.querySelector('.thumb-x.armed')), 'journal: first tap only arms (nothing removed)');
  await wait(3300);
  ok(await p.evaluate(() => !document.querySelector('.thumb-x.armed')), 'journal: arm resets after 3 s');
  const url0 = p.url();
  await p.tap('.thumb-img');
  await until(() => document.querySelector('.lightbox'));
  ok(true, 'journal: tapping a screenshot opens the full-size viewer');
  await p.goBack();
  await wait(600);
  ok(await p.evaluate(() => !document.querySelector('.lightbox')) && p.url() === url0, 'journal: Back closes the viewer and stays on the page');
  await p.tap('.thumb-x'); await wait(200); await p.tap('.thumb-x.armed'); await wait(800);
  ok(await count() === n0 - 1, 'journal: second tap removes the screenshot');

  // Trades: log table + sample boxes fit; touch-sized controls.
  await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' });
  await until(() => document.querySelector('.log tbody tr'));
  ok(await overflowX() <= 0, `trades: no sideways scroll (${await overflowX()} px)`);
  ok(await p.evaluate(() => { const w = document.querySelector('.table-wrap'); return w.scrollWidth <= w.clientWidth + 1; }), 'trades: trade log fits without scrolling sideways');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.log td:nth-child(5)')).display === 'none'), 'trades: Entry column hidden on phones');
  const sq = await p.evaluate(() => document.querySelector('button.sq').getBoundingClientRect().width);
  ok(sq >= 24, `trades: sample box ${sq.toFixed(1)} px wide (≥ 24)`);
  const seg = await p.evaluate(() => Math.min(...[...document.querySelectorAll('.seg button, .btn')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height)));
  ok(seg >= 44, `trades: smallest visible button ${seg.toFixed(0)} px tall (≥ 44)`);

  // The whole menu is visible, and the backtest form (opened from the page's button row) keeps its labels and fits.
  ok(await p.evaluate(() => { const n = document.querySelector('.side nav'); return n.scrollWidth <= n.clientWidth && [...n.querySelectorAll('a')].every((a) => a.getBoundingClientRect().right <= innerWidth && a.scrollWidth <= a.clientWidth + 1); }), 'menu: every item visible without scrolling');
  await p.evaluate(() => [...document.querySelectorAll('.page-actions .seg button')].find((b) => b.textContent === 'BACKTEST').click());
  await p.waitForSelector('::-p-text(Add backtest trade)'); await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add backtest trade').click());
  await p.waitForSelector('.drawer .rich-edit'); await wait(300);
  ok(await p.evaluate(() => { const d = document.querySelector('.drawer-b'); return d.scrollWidth <= d.clientWidth && [...d.querySelectorAll('.field > span:first-child')].every((s) => s.getBoundingClientRect().height > 0); }), 'backtest form: labels shown, nothing off to the side');

  // Settings: storage line + rules table.
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle0' });
  await until(() => /Journal screenshots: \d+/.test(document.body.innerText));
  ok(/Journal screenshots: \d+ · [\d.]+ MB of the free 500 MB database/.test(await p.evaluate(() => document.body.innerText)), 'settings: screenshot storage shown');
  ok(await overflowX() <= 0, `settings: no sideways scroll (${await overflowX()} px)`);

  // Prop: All accounts table fits.
  await p.goto(`${B}/prop`, { waitUntil: 'networkidle0' });
  if (await p.waitForSelector('.ptable tbody tr', { timeout: 15000 }).catch(() => null)) {
    const t = await p.evaluate(() => { const s = document.querySelector('.ptable-scroll'); return [s.clientWidth, s.scrollWidth]; });
    ok(t[1] <= t[0], `prop: accounts table fits (${t[1]} of ${t[0]} px)`);
  }

  // P&L field: a keyboard with a minus key (inputmode not "decimal").
  await p.goto(`${B}/overlay`, { waitUntil: 'networkidle0' });
  const modes = await p.evaluate(() => [...document.querySelectorAll('input')].map((i) => [i.closest('label')?.textContent ?? '', i.inputMode]));
  const pnl = modes.find(([l]) => /P&L/.test(l));
  // The owner's keypad (Gboard, Tecno Pop 8) has a minus key, so P&L keeps the number pad (checked 2026-12-08).
  ok(!pnl || pnl[1] === 'decimal', `overlay: P&L field opens the number pad (inputmode "${pnl ? pnl[1] : '(not on screen)'}")`);

  // Checklist: tapping a rule opens its full wording under it, without covering the next rule; unticking closes it.
  const press = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))?.click(), t);
  await press('+ New'); await wait(300);
  await p.evaluate(() => [...document.querySelectorAll('[aria-label="Pair"] [role=radio]')].find((b) => b.textContent === 'XAUUSD').click());
  await press('Start checklist');
  await until(() => document.querySelectorAll('.rules .rule').length === 9);
  const cards = () => p.evaluate(() => [...document.querySelectorAll('.rules > li')].flatMap((li, i) => {
    const c = li.querySelector('.rule-tip').getBoundingClientRect();
    const covers = (r) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top;
    return c.height ? [{ i, text: li.querySelector('.rule-tip').textContent, under: c.top >= li.firstElementChild.getBoundingClientRect().bottom, clear: ![...document.querySelectorAll('.rules .rule')].some((e) => covers(e.getBoundingClientRect())) }] : [];
  }));
  ok((await cards()).length === 0, 'checklist: no rule card before you tap');
  for (const i of [0, 8, 4]) {
    const rule = (await p.$$('.rules .rule'))[i];
    await rule.evaluate((e) => e.scrollIntoView({ block: 'center' })); await rule.tap(); await wait(400);
    const c = await cards();
    ok(c.length === 1 && c[0].i === i && c[0].under && c[0].clear && await rule.evaluate((e) => e.ariaChecked === 'true'), `checklist: tapping rule ${i + 1} ticks it and shows only its card, next rule not covered (${JSON.stringify(c).slice(0, 120)})`);
  }
  ok((await cards())[0].text.includes('E5 ·') && (await cards())[0].text.includes('I do not take the trade'), 'checklist: rule 5 is the extended-move rule');
  if (process.argv[2]) await p.screenshot({ path: `${process.argv[2]}/rule-card.png` });
  await (await p.$$('.rules .rule'))[4].tap(); await wait(400);
  ok((await cards()).length === 0, 'checklist: unticking closes the card');
  ok(await overflowX() <= 0, `checklist: no sideways scroll (${await overflowX()} px)`);
  // Quick taps: the second one comes before the screen has redrawn the first. Both must stay ticked.
  const ticked = () => p.evaluate(() => [...document.querySelectorAll('.rules .rule')].flatMap((e, i) => (e.ariaChecked === 'true' ? [i + 1] : [])).join());
  const before = await ticked();
  await p.evaluate(() => { const r = document.querySelectorAll('.rules .rule'); r[5].click(); r[6].click(); r[7].click(); }); await wait(600);
  ok(before === '1,9' && await ticked() === '1,6,7,8,9', `checklist: three quick taps all stay ticked (${before} → ${await ticked()})`);
  // Desktop: two columns; hovering previews the full wording, ticking opens nothing and moves nothing.
  await p.setViewport({ width: 1280, height: 900 }); await p.reload({ waitUntil: 'networkidle0' });
  await until(() => document.querySelectorAll('.rules .rule').length === 9);
  ok(await p.evaluate(() => new Set([...document.querySelectorAll('.rules > li')].map((li) => li.getBoundingClientRect().left)).size === 2), 'desktop checklist: rules in two columns');
  const spots = () => p.evaluate(() => [...document.querySelectorAll('.rules .rule')].map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.height].map(Math.round); }).join());
  const previews = () => p.evaluate(() => [...document.querySelectorAll('.rules > li')].flatMap((li, i) => (li.querySelector('.rule-tip').checkVisibility({ visibilityProperty: true, opacityProperty: true }) ? [i + 1] : [])).join());
  const was = await spots();
  await p.mouse.move(5, 5); await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('5'); await wait(600);
  ok(await ticked() === '1,5,6,7,8,9' && await previews() === '' && await spots() === was, `desktop checklist: key 5 ticks E5, opens nothing and moves nothing (${await ticked()})`);
  await (await p.$$('.rules .rule'))[2].hover(); await wait(700);
  ok(await previews() === '3' && await spots() === was, `desktop checklist: hovering previews that rule only (${await previews()})`);
  if (process.argv[2]) await p.screenshot({ path: `${process.argv[2]}/rule-card-desktop.png` });
  await p.mouse.move(5, 5); await wait(500);
  ok(await previews() === '', 'desktop checklist: the preview goes away with the mouse');
  // Ticking throws stars once and leaves the row where it was; unticking does not.
  const stars = () => p.evaluate(() => document.querySelectorAll('.rule.pop .star').length);
  await (await p.$$('.rules .rule'))[1].click(); const thrown = await stars(); await wait(1000);
  ok(thrown === 8 && await stars() === 0 && await spots() === was, `desktop checklist: a tick throws ${thrown} stars, then everything is back in place`);
  await (await p.$$('.rules .rule'))[1].click(); ok(await stars() === 0, 'desktop checklist: unticking throws none');

  // Exit rules: stars for Followed only.
  await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Enter'); await wait(400); await p.keyboard.type('2000'); await p.keyboard.press('Tab'); await p.keyboard.type('1990'); await p.keyboard.press('Enter'); await wait(500);
  await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Take anyway'))?.click()); await p.waitForSelector('.xrule .t-followed');
  const exitStars = async (sel) => { await p.evaluate((s) => document.querySelector(s).click(), sel); await wait(60); return p.evaluate(() => document.querySelectorAll('.xrule .star').length); };
  const got = [await exitStars('.xrule .t-followed')]; await wait(1000); got.push(await exitStars('.xrule .t-broken'), await exitStars('.xrule .t-na'));
  await p.evaluate(() => { document.querySelectorAll('.xrule .t-followed')[1].click(); }); await wait(60); await p.evaluate(() => document.getAnimations().filter((x) => ['star', 'rule-pop'].includes(x.animationName)).forEach((x) => { x.pause(); x.currentTime = 220; }));
  if (process.argv[2]) await p.screenshot({ path: `${process.argv[2]}/stars-exit.png` });
  ok(got.join() === '8,0,0', `exit rules: stars for Followed, none for Broken or N/A (${got})`);

  // Side panels keep the keyboard inside, and give it back when they close.
  for (const [what, open] of [['trade', '.log tbody tr button, .log tbody tr'], ['backtest', 'Add backtest trade']]) {
    await p.goto(`${B}/trades`, { waitUntil: 'networkidle0' }); await until(() => document.querySelector('.log tbody tr'));
    if (what === 'backtest') { await p.evaluate(() => [...document.querySelectorAll('.page-actions .seg button')].find((b) => b.textContent === 'BACKTEST').click()); await p.waitForSelector('::-p-text(Add backtest trade)');
      await p.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent === t); b.focus(); b.click(); }, open); }
    else await p.evaluate(() => { const b = document.querySelector('button.sq'); b.focus(); b.click(); });
    await p.waitForSelector('.drawer'); await wait(200);
    const inside = () => p.evaluate(() => !!document.activeElement.closest('.drawer'));
    let held = await inside();
    for (let i = 0; i < 45; i++) { await p.keyboard.press('Tab'); held &&= await inside(); }
    await p.keyboard.down('Shift'); for (let i = 0; i < 45; i++) { await p.keyboard.press('Tab'); held &&= await inside(); } await p.keyboard.up('Shift');
    await p.keyboard.press('Escape'); await wait(400);
    ok(held && await p.evaluate(() => !document.querySelector('.drawer') && document.activeElement.tagName === 'BUTTON'), `${what} panel: Tab stays inside, Esc closes it and focus returns`);
  }
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, `crashed: ${e.message}`); }
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
