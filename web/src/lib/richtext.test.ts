import { describe, expect, test } from 'vitest';
import { parseBlocks, toggleBullets, toggleMark } from './richtext';

describe('toggleMark (toolbar B / I and Ctrl+B / Ctrl+I)', () => {
  test('wraps the selection and keeps it selected', () => {
    expect(toggleMark('a bold b', 2, 6, '**')).toEqual({ value: 'a **bold** b', start: 4, end: 8 });
    expect(toggleMark('a word b', 2, 6, '*')).toEqual({ value: 'a *word* b', start: 3, end: 7 });
  });
  test('unwraps when the selection is already marked', () => {
    expect(toggleMark('a **bold** b', 4, 8, '**')).toEqual({ value: 'a bold b', start: 2, end: 6 });
  });
  test('no selection inserts a pair of markers with the cursor between', () => {
    expect(toggleMark('ab', 1, 1, '**')).toEqual({ value: 'a****b', start: 3, end: 3 });
  });
});

describe('toggleBullets', () => {
  test('adds "- " to every selected line, or removes it when all have it', () => {
    const t = 'one\ntwo\nthree';
    expect(toggleBullets(t, 0, 7)).toEqual({ value: '- one\n- two\nthree', start: 0, end: 11 });
    expect(toggleBullets('- one\n- two', 0, 11)).toEqual({ value: 'one\ntwo', start: 0, end: 7 });
  });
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
