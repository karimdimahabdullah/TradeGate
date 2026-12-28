import { describe, expect, test } from 'vitest';
import { fmtPrice, parseGoldApi, parseYahoo, priceSource } from './prices';

describe('priceSource', () => {
  test('metals and BTC from gold-api, FX from Yahoo, unknown = no feed', () => {
    expect(priceSource('XAUUSD')).toEqual({ kind: 'gold', url: 'https://api.gold-api.com/price/XAU' });
    expect(priceSource('BTCUSD')).toEqual({ kind: 'gold', url: 'https://api.gold-api.com/price/BTC' });
    expect(priceSource('USDJPY')).toEqual({ kind: 'yahoo', url: 'https://query1.finance.yahoo.com/v8/finance/chart/USDJPY=X?range=1d&interval=1m' });
    expect(priceSource('US30')).toBeNull();
    expect(priceSource('XAUEUR')).toBeNull();
  });
});

test.each(['BTCUSD', 'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD'])('%s has a live price', (p) => {
  expect(priceSource(p)).not.toBeNull();
});

describe('parsers', () => {
  test('gold-api', () => {
    expect(parseGoldApi({ price: 3788.92, updatedAt: '2026-12-07T09:12:20Z' })).toEqual({ price: 3788.92, at: '2026-12-07T09:12:20.000Z' });
    expect(() => parseGoldApi({ price: 'x' })).toThrow();
  });
  test('yahoo', () => {
    expect(parseYahoo({ chart: { result: [{ meta: { regularMarketPrice: 160.459, regularMarketTime: 1796634763 } }] } }))
      .toEqual({ price: 160.459, at: new Date(1796634763 * 1000).toISOString() });
    expect(() => parseYahoo({ chart: { result: null } })).toThrow();
  });
});

test('fmtPrice: 2 decimals above 100, 5 below', () => {
  expect(fmtPrice(3792.139893)).toBe(3792.14);
  expect(fmtPrice(1.0860123)).toBe(1.08601);
});
