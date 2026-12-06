// Light formatting for journal text. Stored as plain text with markers (**bold**, *italic* / _italic_,
// "- " list lines) and rendered from data only — never as HTML — so nothing in a note can run code.

export interface Span { text: string; bold: boolean; italic: boolean }
export type Block = { type: 'p'; lines: Span[][] } | { type: 'ul'; items: Span[][] };
interface Edit { value: string; start: number; end: number }

/** Wraps/unwraps the selection in a marker; an empty selection inserts a marker pair around the cursor. */
export function toggleMark(v: string, s: number, e: number, m: '**' | '*'): Edit {
  const n = m.length;
  if (s === e) return { value: v.slice(0, s) + m + m + v.slice(e), start: s + n, end: s + n };
  if (v.slice(s - n, s) === m && v.slice(e, e + n) === m) {
    return { value: v.slice(0, s - n) + v.slice(s, e) + v.slice(e + n), start: s - n, end: e - n };
  }
  return { value: v.slice(0, s) + m + v.slice(s, e) + m + v.slice(e), start: s + n, end: e + n };
}

/** Adds "- " to each selected line, or removes it when every selected line already has it. */
export function toggleBullets(v: string, s: number, e: number): Edit {
  const ls = v.lastIndexOf('\n', s - 1) + 1;
  const found = v.indexOf('\n', e);
  const le = found === -1 ? v.length : found;
  const lines = v.slice(ls, le).split('\n');
  const all = lines.every((l) => l.startsWith('- '));
  const block = lines.map((l) => (all ? l.slice(2) : `- ${l}`)).join('\n');
  return { value: v.slice(0, ls) + block + v.slice(le), start: ls, end: ls + block.length };
}

// Markers only count when not glued to letters/digits/other markers (so "2*3" or "**open" stay literal).
const INLINE = /(?<![\w*])\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*(?![\w*])|(?<![\w*])\*\*(?=\S)(.+?)(?<=\S)\*\*(?![\w*])|(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])|(?<![\w_])_(?=\S)(.+?)(?<=\S)_(?![\w_])/g;

function parseInline(s: string): Span[] {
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
