import { describe, expect, test } from 'vitest';
import { parseBlocks, parseInline, spansText } from './richtext';

describe('spansText (what the text box stores) ↔ parseInline', () => {
  const s = (text: string, f = '') => ({ text, bold: f.includes('b'), italic: f.includes('i'), ...(f.includes('m') ? { mark: true } : {}) });
  test.each([
    ['bold, italic, highlight', [s('a '), s('B', 'b'), s(' '), s('i', 'i'), s(' '), s('m', 'm')], 'a **B** *i* ==m=='],
    ['bold inside a highlight', [s('see ', 'm'), s('this', 'bm'), s(' level', 'm')], '==see **this** level=='],
    ['half a word', [s('tra', 'b'), s('ding')], '**tra**\u200bding'],
    ['styles touching each other', [s('a', 'b'), s('b', 'i'), s('c', 'm')], '**a**\u200b*b*\u200b==c=='],
    ['maths stays literal', [s('RR 2*3 == 6')], 'RR 2*3 == 6'],
  ])('%s', (_, spans, text) => {
    expect(spansText(spans)).toBe(text);
    expect(parseInline(text)).toEqual(spans);
  });
  test('spaces selected along with a word go outside the markers', () => expect(spansText([s('a'), s(' word ', 'b'), s('b')])).toBe('a **word** b'));
});

describe('parseBlocks (safe rendering: data only, never HTML)', () => {
  test('paragraphs split on blank lines; single newlines kept as line breaks', () => {
    expect(parseBlocks('a\nb\n\nc').map((b) => b.type)).toEqual(['p', 'p']);
    expect(parseBlocks('a\nb')[0]).toEqual({ type: 'p', lines: [[{ text: 'a', bold: false, italic: false }], [{ text: 'b', bold: false, italic: false }]] });
  });
  test('bold, italic, both', () => {
    const [p] = parseBlocks('x **B** *i* _u_ ***bi***');
    expect(p.type === 'p' && p.lines[0]).toEqual([
      { text: 'x ', bold: false, italic: false }, { text: 'B', bold: true, italic: false }, { text: ' ', bold: false, italic: false },
      { text: 'i', bold: false, italic: true }, { text: ' ', bold: false, italic: false }, { text: 'u', bold: false, italic: true },
      { text: ' ', bold: false, italic: false }, { text: 'bi', bold: true, italic: true },
    ]);
  });
  test('unclosed markers and maths stay literal', () => {
    const [p] = parseBlocks('RR 2*3 and **open');
    expect(p.type === 'p' && p.lines[0].map((s) => s.text).join('')).toBe('RR 2*3 and **open');
  });
  test('consecutive "- " lines become a list', () => {
    expect(parseBlocks('Points:\n- A held\n- **B** failed')).toEqual([
      { type: 'p', lines: [[{ text: 'Points:', bold: false, italic: false }]] },
      { type: 'ul', items: [[{ text: 'A held', bold: false, italic: false }], [{ text: 'B', bold: true, italic: false }, { text: ' failed', bold: false, italic: false }]] },
    ]);
  });
  test('HTML is just text', () => {
    const [p] = parseBlocks('<img src=x onerror=alert(1)>');
    expect(p.type === 'p' && p.lines[0][0].text).toBe('<img src=x onerror=alert(1)>');
  });
});
