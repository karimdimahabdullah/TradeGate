import { describe, expect, test } from 'vitest';
import { DEFAULT_PAIRS, parsePairs } from './settings';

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

  test('defaults keep the original four pairs', () => {
    expect(DEFAULT_PAIRS).toEqual(['XAUUSD', 'BTCUSD', 'EURUSD', 'USDJPY']);
  });
});
