import { describe, expect, test } from 'vitest';
import { jpegPdf } from './pdf';

const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe('jpegPdf', () => {
  test('one page per image, valid header/trailer and xref offsets', async () => {
    const bytes = new Uint8Array(await jpegPdf([{ jpeg: fakeJpeg, w: 1240, h: 1754 }, { jpeg: fakeJpeg, w: 1240, h: 1754 }]).arrayBuffer());
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toMatch(/\/Type \/Pages \/Kids \[3 0 R 6 0 R\] \/Count 2/);
    // every xref entry points at "<n> 0 obj"
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1]);
    const entries = text.slice(xrefAt).split('\n').filter((l) => / 00000 n $/.test(l)).map((l) => Number(l.slice(0, 10)));
    expect(entries).toHaveLength(8);
    entries.forEach((off, i) => expect(text.slice(off, off + 10)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    // JPEG bytes embedded untouched
    expect(text).toContain(new TextDecoder('latin1').decode(fakeJpeg));
  });
});
