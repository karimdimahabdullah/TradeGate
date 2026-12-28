import { describe, expect, test } from 'vitest';
import { parseBlocks, parseInline, plainText, spansText } from './richtext';

describe('spansText (what the text box stores) ↔ parseInline', () => {
  const s = (text: string, f = '') => ({ text, bold: f.includes('b'), italic: f.includes('i'), ...(f.includes('m') ? { mark: 'yellow' as const } : f.includes('g') ? { mark: 'green' as const } : {}) });
  test.each([
    ['bold, italic, highlight', [s('a '), s('B', 'b'), s(' '), s('i', 'i'), s(' '), s('m', 'm')], 'a **B** *i* ==m=='],
    ['bold inside a highlight', [s('see ', 'm'), s('this', 'bm'), s(' level', 'm')], '==see **this** level=='],
    ['half a word', [s('tra', 'b'), s('ding')], '**tra**\u200bding'],
    ['styles touching each other', [s('a', 'b'), s('b', 'i'), s('c', 'm')], '**a**\u200b*b*\u200b==c=='],
    ['two colours side by side', [s('a', 'm'), s('b', 'g')], '==a==\u200b==(green)b=='],
    ['maths stays literal', [s('RR 2*3 == 6')], 'RR 2*3 == 6'],
  ])('%s', (_, spans, text) => {
    expect(spansText(spans)).toBe(text);
    expect(parseInline(text)).toEqual(spans);
  });
  test('spaces selected along with a word go outside the markers', () => expect(spansText([s('a'), s(' word ', 'b'), s('b')])).toBe('a **word** b'));
});

test('plainText drops the markers, keeps lines and lists', () => {
  expect(plainText('I **waited** for ==the 1H== close\n- *late* entry 2*3')).toBe('I waited for the 1H close\n- late entry 2*3');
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
  test('numbered lines become a numbered list; another number starts a new one; prices are not lists', () => {
    expect(parseBlocks('1. a\n2. b\n- c\n7. d\n1.0702 held').map((b) => [b.type, 'start' in b ? b.start : null, 'items' in b ? b.items.length : 0])).toEqual([['ol', 1, 2], ['ul', null, 1], ['ol', 7, 1], ['p', null, 0]]);
  });
  test('HTML is just text', () => {
    const [p] = parseBlocks('<img src=x onerror=alert(1)>');
    expect(p.type === 'p' && p.lines[0][0].text).toBe('<img src=x onerror=alert(1)>');
  });
});
