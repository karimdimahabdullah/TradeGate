import { describe, expect, test, it } from 'vitest';
import { DEFAULT_PAIRS, parsePairs, parseTrader } from './settings';

describe('parseTrader (photo and trading name)', () => {
  const photo = 'data:image/webp;base64,UklGRg==';
  it('trims the name and keeps a small picture', () => expect(parseTrader({ name: ' Gold Hunter ', photo })).toEqual({ name: 'Gold Hunter', photo }));
  it('both are optional', () => expect(parseTrader({})).toEqual({ name: '', photo: null }));
  it.each(['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/me.jpg', 'data:text/html;base64,PGI+', `data:image/webp;base64,${'A'.repeat(100_001)}`, 'data:image/webp;base64,AA=="onerror=x', 5])('refuses the photo %#', (x) => expect(() => parseTrader({ name: 'x', photo: x })).toThrow(/photo/));
  it('refuses a long name', () => expect(() => parseTrader({ name: 'x'.repeat(41) })).toThrow(/40/));
});

describe('parsePairs (editable pair list, validated on client and server)', () => {
  test('accepts and normalises a list of symbols', () => {
    expect(parsePairs([' usdjpy', 'XAUUSD '])).toEqual(['USDJPY', 'XAUUSD']);
  });

  test('removes duplicates, keeping first order', () => {
    expect(parsePairs(['XAUUSD', 'usdjpy', 'xauusd'])).toEqual(['XAUUSD', 'USDJPY']);
  });

  test('allows broker suffixes and indices (dots, digits)', () => {
    expect(parsePairs(['US30', 'XAUUSD.m', 'GER40'])).toEqual(['US30', 'XAUUSD.M', 'GER40']);
  });

  test.each([
    [[], /at least one/],
    ['XAUUSD', /list/],
    [['XA'], /XA/],
    [['XAU USD'], /XAU USD/],
    [['<script>'], /<SCRIPT>/],
    [Array.from({ length: 21 }, (_, i) => `PAIR${i}`), /20/],
  ])('rejects %j', (input, msg) => {
    expect(() => parsePairs(input)).toThrow(msg);
  });

  test('default is XAUUSD only', () => {
    expect(DEFAULT_PAIRS).toEqual(['XAUUSD']);
  });
});
