// Renders a journal week as A4 pages on canvas (the same pages feed the PDF and the small preview).
// Each page is drawn top to bottom; `p.y` is the current pen height and room() starts a new page when
// the next item won't fit. Pages are turned into JPEGs and packed into a PDF by pdf.ts.
import { fmtShotDate, weekLabel, type Section, type Week, type WeekDoc } from '../shared/journal';
import { db } from './db';
import { fmtR } from './format';
import { jpegPdf } from './pdf';
import { parseBlocks, type Span } from './richtext';
import { isViolation, type Trade } from './trade';

const W = 1240, H = 1754, M = 96; // A4 at 150 dpi, margin
const INK = '#0F172A', BLACK = '#000000', MUTED = '#64748B', GAIN = '#15803D', LOSS = '#B91C1C', RULE = '#E2E8F0';
// PDF font: Aptos (the user's choice: Microsoft's Office body font), used when the device has it installed. Microsoft's
// licence doesn't allow bundling it, so devices without it fall back to their own system sans (never the site's font).
const SANS = "Aptos, 'Aptos Body', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif", DISPLAY = SANS;
const BODY = `'Aptos Display', ${SANS}`; // body text: Aptos Display has a true Regular (see fontFor)

async function loadImage(id: string): Promise<ImageBitmap | null> {
  try {
    const local = await db.images.get(id);
    const blob = local?.blob ?? (await fetch(`/api/images/${id}`).then((r) => (r.ok ? r.blob() : null)));
    return blob ? await createImageBitmap(blob) : null;
  } catch {
    return null; // a missing picture never blocks the document
  }
}

class Pages {
  canvases: HTMLCanvasElement[] = [];
  ctx!: CanvasRenderingContext2D;
  y = M;
  constructor(private max: number, private footer: string) { this.newPage(); }
  // One page past the limit means stop: the extra page is cut off in renderWeek's final slice.
  get full() { return this.canvases.length > this.max; }
  newPage() {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    this.ctx = c.getContext('2d')!;
    this.ctx.fillStyle = '#fff';
    this.ctx.fillRect(0, 0, W, H);
    this.ctx.textBaseline = 'top';
    this.canvases.push(c);
    this.y = M;
    this.ctx.font = `400 18px ${BODY}`;
    this.ctx.fillStyle = MUTED;
    this.ctx.fillText(`${this.footer} · page ${this.canvases.length}`, M, H - M / 2);
  }
  /** Ensures `h` px fit on this page; starts a new page otherwise. */
  room(h: number) { if (this.y + h > H - M) this.newPage(); }
}

// Headings are plain black; `rule` draws a divider under part headings (Sunday / Saturday) so the levels read at a glance.
function heading(p: Pages, text: string, size: number, gapAbove = 28, rule = false) {
  p.y += gapAbove;
  p.room(size * 1.3 + 12);
  p.ctx.font = `700 ${size}px ${DISPLAY}`;
  p.ctx.fillStyle = BLACK;
  p.ctx.fillText(text, M, p.y);
  p.y += size * 1.3 + 8;
  if (rule) {
    p.ctx.fillStyle = BLACK;
    p.ctx.fillRect(M, p.y - 4, W - 2 * M, 2); // text is drawn from its top edge, so p.y is already below it
    p.y += 14;
  }
}

// Body in Aptos Display Regular, bold in Aptos Bold: without Aptos Regular installed, Aptos 400 is Light (thin); see journal.css.
const fontFor = (s: Span, size: number) => (s.bold ? `${s.italic ? 'italic ' : ''}700 ${size}px ${SANS}` : `${s.italic ? 'italic ' : ''}400 ${size}px ${BODY}`);

/** Word-wraps styled spans into the content width, starting at x0. */
function spansLine(p: Pages, spans: Span[], size: number, x0: number, color = INK) {
  const lh = size * 1.45;
  const words = spans.flatMap((s) => s.text.split(/(\s+)/).filter(Boolean).map((w) => ({ ...s, text: w })));
  let x = x0;
  p.room(lh);
  for (const w of words) {
    p.ctx.font = fontFor(w, size);
    const wd = p.ctx.measureText(w.text).width;
    if (x + wd > W - M && x > x0) {
      p.y += lh; p.room(lh); x = x0;
      if (/^\s+$/.test(w.text)) continue;
    }
    p.ctx.fillStyle = color;
    p.ctx.fillText(w.text, x, p.y);
    x += wd;
  }
  p.y += lh;
}

function richText(p: Pages, text: string, size = 22) {
  if (!text.trim()) return;
  for (const b of parseBlocks(text)) {
    if (b.type === 'ul') {
      for (const it of b.items) {
        p.room(size * 1.45);
        p.ctx.font = `400 ${size}px ${BODY}`;
        p.ctx.fillStyle = INK;
        p.ctx.fillText('•', M + 6, p.y);
        spansLine(p, it, size, M + 32);
      }
    } else {
      for (const line of b.lines) spansLine(p, line, size, M);
    }
    p.y += size * 0.5;
  }
}

// Each screenshot: its title and date above it, its description (doc.captions) under it, so the PDF reads like the page.
async function images(p: Pages, ids: string[], doc: WeekDoc) {
  for (const id of ids) {
    if (p.full) return;
    const img = await loadImage(id);
    if (!img) continue;
    const w = W - 2 * M;
    const h = Math.min((w * img.height) / img.width, H - 2 * M - 40);
    const dw = (h * img.width) / img.height;
    const title = doc.titles?.[id]?.trim(), date = fmtShotDate(doc.shotDates?.[id] ?? '');
    p.room(h + 16 + (title ? 34 : 0) + (date ? 28 : 0)); // the title stays on the same page as its picture
    if (title) spansLine(p, [{ text: title, bold: true, italic: false }], 23, M);
    if (date) spansLine(p, [{ text: date, bold: false, italic: false }], 18, M, MUTED);
    if (title || date) p.y += 6;
    p.ctx.drawImage(img, M, p.y, dw, h);
    p.ctx.strokeStyle = RULE;
    p.ctx.strokeRect(M, p.y, dw, h);
    p.y += h + 16;
    img.close();
    const cap = doc.captions?.[id];
    if (cap?.trim()) { richText(p, cap, 20); p.y += 12; }
  }
}

async function section(p: Pages, title: string, s: Section, caps: WeekDoc) {
  if (!s.text.trim() && !s.images.length) return;
  p.room(s.images.length ? 500 : 120); // keep a heading with the start of what it introduces
  heading(p, title, 26, 16);
  await images(p, s.images, caps);
  richText(p, s.text);
}

function tradeLine(p: Pages, t: Trade | undefined) {
  p.room(40);
  p.ctx.font = `700 24px ${SANS}`;
  if (!t) { p.ctx.fillStyle = MUTED; p.ctx.fillText('Trade no longer in the log', M, p.y); p.y += 40; return; }
  const parts: [string, string][] = [
    [`${t.pair} ${t.direction === 'long' ? 'buy' : 'sell'}  `, INK],
    [`${t.entry_price} → ${t.exit_price ?? 'open'}  `, MUTED],
    [`${t.result_r == null ? t.state.toLowerCase() : fmtR(t.result_r)}  `, (t.result_r ?? 0) >= 0 ? GAIN : LOSS],
    [isViolation(t) ? `Broke ${t.broken_rules.join(', ')}` : 'Rules followed', isViolation(t) ? LOSS : GAIN],
  ];
  let x = M;
  for (const [s, c] of parts) { p.ctx.fillStyle = c; p.ctx.fillText(s, x, p.y); x += p.ctx.measureText(s).width; }
  p.y += 40;
}

/** Draws the week; stops after `maxPages` pages (1 for the preview). */
export async function renderWeek(week: Week, trades: Trade[], maxPages = Infinity): Promise<HTMLCanvasElement[]> {
  // Wait for the web fonts, or the first render would measure and draw text in the fallback font.
  await Promise.all([`700 20px ${DISPLAY}`, `400 20px ${BODY}`, `700 20px ${SANS}`].map((f) => document.fonts.load(f).catch(() => null)));
  const label = weekLabel(week);
  const p = new Pages(maxPages, `TradeGate · ${label}`);
  const { analysis: a, review: r } = week.doc;
  const caps = week.doc;

  p.ctx.fillStyle = BLACK;
  p.ctx.fillRect(M, p.y, 64, 8);
  p.y += 28;
  p.ctx.font = `700 52px ${DISPLAY}`;
  p.ctx.fillStyle = BLACK;
  p.ctx.fillText(label.split(' · ')[0], M, p.y);
  p.y += 66;
  p.ctx.font = `400 26px ${BODY}`;
  p.ctx.fillStyle = MUTED;
  p.ctx.fillText(label.split(' · ')[1], M, p.y);
  p.y += 40;

  const steps: (() => Promise<void> | void)[] = [
    () => heading(p, 'Sunday · Analysis & scenarios', 36, 32, true),
    () => { if (a.intro.trim()) { heading(p, 'Principles & context', 28); richText(p, a.intro); } },
    ...a.pairs.filter((pr) => [pr.weekly, pr.daily, ...pr.scenarios].some((x) => x.text.trim() || x.images.length)).flatMap((pr) => [
      () => { p.room(600); heading(p, pr.pair, 32); },
      () => section(p, `${pr.pair} weekly chart`, pr.weekly, caps),
      () => section(p, `${pr.pair} daily chart`, pr.daily, caps),
      ...pr.scenarios.map((s) => () => section(p, `${s.name} (${s.direction})`, { text: s.text, images: s.images }, caps)),
    ]),
    () => { if (a.reflection.trim()) { heading(p, 'Reflection', 28); richText(p, a.reflection); } },
    () => heading(p, 'Saturday · Review & conclusion', 36, 48, true),
    ...r.pairs.map((pr) => () => section(p, `${pr.pair} 4hr review`, pr.h4, caps)),
    () => { if (r.trades.length) heading(p, 'Trades this week', 28); },
    ...r.trades.map((tr) => async () => {
      p.y += 12;
      tradeLine(p, trades.find((t) => t.id === tr.tradeId));
      const scen = a.pairs.flatMap((x) => x.scenarios).find((s) => s.id === tr.scenarioId);
      if (scen) spansLine(p, [{ text: `Scenario: ${scen.name}`, bold: false, italic: true }], 20, M, MUTED);
      await images(p, tr.preImages, caps);
      richText(p, tr.text);
      await images(p, tr.postImages, caps);
    }),
    () => { if (r.conclusion.trim()) { heading(p, 'Conclusion', 28); richText(p, r.conclusion); } },
  ];
  for (const step of steps) {
    if (p.full) break;
    await step();
  }
  return p.canvases.slice(0, maxPages);
}

const toJpeg = (c: HTMLCanvasElement) =>
  new Promise<Uint8Array>((res, rej) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a))) : rej(new Error('render failed'))), 'image/jpeg', 0.88));

export async function downloadWeekPdf(week: Week, trades: Trade[]) {
  const pages = await renderWeek(week, trades);
  // One page at a time, freeing each full-size canvas once encoded: low-RAM phones can't hold them all at once.
  const jpegs: { jpeg: Uint8Array; w: number; h: number }[] = [];
  for (const c of pages) {
    jpegs.push({ jpeg: await toJpeg(c), w: c.width, h: c.height });
    c.width = c.height = 0;
  }
  const blob = jpegPdf(jpegs);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `TradeGate week ${week.number} (${week.week_start}).pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

const previews = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve(); // previews render one after another, never all weeks at once
/** Small image of page 1, cached per saved version of the week. */
export function weekPreview(week: Week, trades: Trade[]): Promise<string> {
  const key = `${week.id}@${week.updated_at}`;
  if (!previews.has(key)) {
    for (const k of previews.keys()) if (k.startsWith(`${week.id}@`)) previews.delete(k); // drop older versions
    const job = queue.then(() => renderWeek(week, trades, 1)).then(([c]) => {
      const s = document.createElement('canvas');
      s.width = 124; s.height = 175;
      const x = s.getContext('2d')!;
      x.imageSmoothingQuality = 'high';
      x.drawImage(c, 0, 0, s.width, s.height);
      const url = s.toDataURL('image/png');
      c.width = c.height = 0; // free the full-size page now
      return url;
    });
    queue = job.catch(() => {});
    previews.set(key, job);
  }
  return previews.get(key)!;
}
