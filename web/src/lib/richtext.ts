// Light formatting for journal text. Stored as plain text with markers (**bold**, *italic* / _italic_, ==highlight== (yellow) or
// ==(green)highlight==,
// "- " list lines) and rendered from data only — never as HTML — so nothing in a note can run code.

/** Highlight colours: name → the colour in the text box and the PDF (dark mode has its own in tokens.css). */
export const MARKS = {
  yellow: 'rgb(254, 240, 138)', green: 'rgb(187, 247, 208)', blue: 'rgb(191, 219, 254)', pink: 'rgb(251, 207, 232)', orange: 'rgb(254, 215, 170)',
};
export type Mark = keyof typeof MARKS;
export interface Span { text: string; bold: boolean; italic: boolean; mark?: Mark }
export type Block = { type: 'p'; lines: Span[][] } | { type: 'ul'; items: Span[][] } | { type: 'ol'; start: number; items: Span[][] };

// A marker right against a letter or another marker would stay literal, so half a word in bold is stored with this
// invisible character in between ("**tra**·ding"); reading removes it.
const GLUE = '\u200b';
const wrap = (text: string, m: string, tag = '') => {
  const [, lead, core, trail] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
  return m && core ? lead + m + tag + core + m + trail : text; // "**word **" would not count: spaces go outside
};
const join = (parts: string[]) => parts.reduce((out, p) => out + ((/[\w*=]$/.test(out) && /^[*=]/.test(p)) || (/[*=]$/.test(out) && /^[\w*=]/.test(p)) ? GLUE : '') + p, '');

/** One line of styled text → stored text with markers; the reverse of parseInline. */
export function spansText(spans: Span[]): string {
  const runs: Span[] = [];
  for (const s of spans) {
    const last = runs.at(-1);
    if (last && last.bold === s.bold && last.italic === s.italic && last.mark === s.mark) last.text += s.text;
    else runs.push({ ...s });
  }
  const parts: string[] = [];
  for (let i = 0; i < runs.length;) {
    let j = i;
    while (j < runs.length && runs[j].mark === runs[i].mark) j++;
    const text = join(runs.slice(i, j).map((r) => wrap(r.text, (r.bold ? '**' : '') + (r.italic ? '*' : ''))));
    const mark = runs[i].mark;
    parts.push(mark ? wrap(text, '==', mark === 'yellow' ? '' : `(${mark})`) : text);
    i = j;
  }
  return join(parts);
}

// Markers only count when not glued to letters/digits/other markers (so "2*3" or "**open" stay literal).
const INLINE = /(?<![\w*])\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*(?![\w*])|(?<![\w*])\*\*(?=\S)(.+?)(?<=\S)\*\*(?![\w*])|(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])|(?<![\w_])_(?=\S)(.+?)(?<=\S)_(?![\w_])/g;

const HIGHLIGHT = /(?<![\w=])==(?:\((green|blue|pink|orange)\))?(?=[^\s=])(.+?)(?<=[^\s=])==(?![\w=])/g;
/** A list line: "- item" or "1. item" (number in group 1). */
export const LIST = /^(?:- |([1-9]\d{0,2})\. )/;

/** One line of stored text → styled pieces. */
export function parseInline(s: string): Span[] {
  const out: Span[] = [];
  let last = 0;
  for (const m of s.matchAll(HIGHLIGHT)) {
    if (m.index > last) out.push(...parseMarks(s.slice(last, m.index)));
    out.push(...parseMarks(m[2]).map((x) => ({ ...x, mark: (m[1] ?? 'yellow') as Mark })));
    last = m.index + m[0].length;
  }
  if (last < s.length || out.length === 0) out.push(...parseMarks(s.slice(last)));
  return out.map((x) => ({ ...x, text: x.text.replaceAll(GLUE, '') })).filter((x, _, all) => x.text || all.length === 1);
}

function parseMarks(s: string): Span[] {
  const out: Span[] = [];
  let last = 0;
  for (const m of s.matchAll(INLINE)) {
    if (m.index! > last) out.push({ text: s.slice(last, m.index), bold: false, italic: false });
    if (m[1] != null) out.push({ text: m[1], bold: true, italic: true });
    else if (m[2] != null) out.push({ text: m[2], bold: true, italic: false });
    else out.push({ text: (m[3] ?? m[4])!, bold: false, italic: true });
    last = m.index! + m[0].length;
  }
  if (last < s.length || out.length === 0) out.push({ text: s.slice(last), bold: false, italic: false });
  return out;
}

/** Stored text without its markers, for places that can't show formatting (CSV, Notion). */
export const plainText = (text: string) => text.split('\n').map((l) => parseInline(l).map((s) => s.text).join('')).join('\n');

/** Blank line = new paragraph; single newline = line break; consecutive "- " or "1. ", "2. " lines = a list. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: Span[][] | null = null;
  let list: Extract<Block, { items: unknown }> | null = null;
  for (const line of text.split('\n')) {
    const item = LIST.exec(line);
    if (item) {
      para = null;
      const n = item[1] ? Number(item[1]) : null;
      const goesOn = list && (n == null ? list.type === 'ul' : list.type === 'ol' && n === list.start + list.items.length);
      if (!goesOn) blocks.push((list = n == null ? { type: 'ul', items: [] } : { type: 'ol', start: n, items: [] }));
      list!.items.push(parseInline(line.slice(item[0].length)));
    } else if (line.trim() === '') {
      para = null;
      list = null;
    } else {
      list = null;
      if (!para) blocks.push({ type: 'p', lines: (para = []) });
      para.push(parseInline(line));
    }
  }
  return blocks;
}
