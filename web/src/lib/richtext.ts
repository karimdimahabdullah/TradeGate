// Light formatting for journal text. Stored as plain text with markers (**bold**, *italic* / _italic_, ==highlight==,
// "- " list lines) and rendered from data only — never as HTML — so nothing in a note can run code.

export interface Span { text: string; bold: boolean; italic: boolean; mark?: boolean }
export type Block = { type: 'p'; lines: Span[][] } | { type: 'ul'; items: Span[][] };

// A marker right against a letter or another marker would stay literal, so half a word in bold is stored with this
// invisible character in between ("**tra**·ding"); reading removes it.
const GLUE = '\u200b';
const wrap = (text: string, m: string) => {
  const [, lead, core, trail] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
  return m && core ? lead + m + core + m + trail : text; // "**word **" would not count: spaces go outside
};
const join = (parts: string[]) => parts.reduce((out, p) => out + ((/[\w*=]$/.test(out) && /^[*=]/.test(p)) || (/[*=]$/.test(out) && /^[\w*=]/.test(p)) ? GLUE : '') + p, '');

/** One line of styled text → stored text with markers; the reverse of parseInline. */
export function spansText(spans: Span[]): string {
  const runs: Span[] = [];
  for (const s of spans) {
    const last = runs.at(-1);
    if (last && last.bold === s.bold && last.italic === s.italic && !!last.mark === !!s.mark) last.text += s.text;
    else runs.push({ ...s });
  }
  const parts: string[] = [];
  for (let i = 0; i < runs.length;) {
    let j = i;
    while (j < runs.length && !!runs[j].mark === !!runs[i].mark) j++;
    const text = join(runs.slice(i, j).map((r) => wrap(r.text, (r.bold ? '**' : '') + (r.italic ? '*' : ''))));
    parts.push(runs[i].mark ? wrap(text, '==') : text);
    i = j;
  }
  return join(parts);
}

// Markers only count when not glued to letters/digits/other markers (so "2*3" or "**open" stay literal).
const INLINE = /(?<![\w*])\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*(?![\w*])|(?<![\w*])\*\*(?=\S)(.+?)(?<=\S)\*\*(?![\w*])|(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])|(?<![\w_])_(?=\S)(.+?)(?<=\S)_(?![\w_])/g;

const HIGHLIGHT = /(?<![\w=])==(?=[^\s=])(.+?)(?<=[^\s=])==(?![\w=])/g;

/** One line of stored text → styled pieces. */
export function parseInline(s: string): Span[] {
  const out: Span[] = [];
  let last = 0;
  for (const m of s.matchAll(HIGHLIGHT)) {
    if (m.index > last) out.push(...parseMarks(s.slice(last, m.index)));
    out.push(...parseMarks(m[1]).map((x) => ({ ...x, mark: true })));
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

/** Blank line = new paragraph; single newline = line break; consecutive "- " lines = bullet list. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: Span[][] | null = null;
  let list: Span[][] | null = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) {
      para = null;
      if (!list) blocks.push({ type: 'ul', items: (list = []) });
      list.push(parseInline(line.slice(2)));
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
