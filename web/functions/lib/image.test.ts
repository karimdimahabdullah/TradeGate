import { describe, expect, test } from 'vitest';
import { MAX_IMAGE_BYTES, sniffImage } from './image';

const bytes = (...xs: number[]) => new Uint8Array([...xs, ...new Array(32).fill(0)]);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50); // RIFF....WEBP
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);

describe('sniffImage (type from content, not from the header the client sends)', () => {
  test.each([[WEBP, 'image/webp'], [PNG, 'image/png'], [JPEG, 'image/jpeg']])('%#', (b, mime) => {
    expect(sniffImage(b)).toBe(mime);
  });
  test('rejects SVG/HTML/anything else (no script-capable formats)', () => {
    expect(() => sniffImage(new TextEncoder().encode('<svg onload="alert(1)"></svg>'.padEnd(40)))).toThrow(/not a PNG, JPEG or WebP/);
  });
  test('rejects empty and oversized uploads', () => {
    expect(() => sniffImage(new Uint8Array(0))).toThrow(/empty/);
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set(PNG.slice(0, 8));
    expect(() => sniffImage(big)).toThrow(/too large/);
  });
});
