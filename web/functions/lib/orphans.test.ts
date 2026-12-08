import { describe, expect, it } from 'vitest';
import { orphanImages } from './orphans';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

describe('orphanImages', () => {
  it('returns only images no week mentions', () => {
    const docs = [JSON.stringify({ analysis: { pairs: [{ weekly: { images: [A] } }] } }), JSON.stringify({ review: { trades: [{ postImages: [B] }] } })];
    expect(orphanImages([A, B, C], docs)).toEqual([C]);
  });
  it('a week that is not valid JSON still protects its screenshots (raw text is scanned)', () => {
    expect(orphanImages([A, C], [`{broken ${A}`])).toEqual([C]);
  });
  it('ids are matched case-insensitively', () => {
    expect(orphanImages([A.toUpperCase()], [JSON.stringify({ x: [A] })])).toEqual([]);
  });
  it('no weeks at all: nothing is deleted (an empty journal table is suspicious, not proof)', () => {
    expect(orphanImages([A, B], [])).toEqual([]);
  });
});
