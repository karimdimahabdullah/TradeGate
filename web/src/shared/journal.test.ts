import { describe, expect, test } from 'vitest';
import { newTrade, type Trade } from '../lib/trade';
import {
  defaultWeekStart, imageIdsOf, newWeek, nextWeekStart, parseWeek, scenarioName, syncPairs, syncReviews, tradesInWeek, weekLabel, weekMatches, weekStartOf, type Week,
} from './journal';

describe('new journal week', () => {
  test('defaults to the week after the latest journal (not after the first one listed)', () => {
    expect(nextWeekStart([{ week_start: '2026-11-23' }, { week_start: '2026-11-30' }], new Date('2026-12-12T08:00:00Z'))).toBe('2026-12-07');
  });
  test('no journals yet → the current week', () => {
    expect(nextWeekStart([], new Date('2026-12-12T08:00:00Z'))).toBe('2026-12-07');
  });
  test('any picked day maps to its Monday; Sunday belongs to the coming week', () => {
    expect(weekStartOf('2026-12-10')).toBe('2026-12-07');
    expect(weekStartOf('2026-12-13')).toBe('2026-12-14');
    expect(weekStartOf('2026-12-07')).toBe('2026-12-07');
  });
});

const ID = '7d2c4f0e-1b2a-4c3d-9e8f-0a1b2c3d4e5f';
const IMG = '11111111-2222-4333-8444-555555555555';
const NOW = '2026-11-22T18:00:00.000Z';

const week = (over: Partial<Week> = {}): Week => ({ ...newWeek({ id: ID, weekStart: '2026-11-23', pairs: ['USDJPY', 'XAUUSD'], now: NOW }), ...over });

describe('week dates', () => {
  test('Sunday analysis belongs to the coming Monday’s week', () => {
    expect(defaultWeekStart(new Date('2026-11-22T18:00:00Z'))).toBe('2026-11-23'); // Sunday → next Monday
  });
  test('Mon–Sat → that week’s Monday', () => {
    expect(defaultWeekStart(new Date('2026-11-23T08:00:00Z'))).toBe('2026-11-23');
    expect(defaultWeekStart(new Date('2026-11-28T08:00:00Z'))).toBe('2026-11-23'); // Saturday review
  });
  test('label uses the user’s own week number and the Mon–Sun range', () => {
    // Sunday (market open) → Saturday (review); stored under its Monday
    expect(weekLabel(week({ number: 26 }))).toBe('Week 26 · 22–28 Nov 2026');
    expect(weekLabel(week({ number: 27, week_start: '2026-11-30' }))).toBe('Week 27 · 29 Nov – 5 Dec 2026');
    expect(weekLabel(week({ number: 1, week_start: '2027-01-04' }))).toBe('Week 1 · 3–9 Jan 2027');
  });
});

describe('newWeek', () => {
  test('sections for every pair, empty scenarios and reviews', () => {
    const w = week();
    expect(w.doc.analysis.pairs.map((p) => p.pair)).toEqual(['USDJPY', 'XAUUSD']);
    expect(w.doc.review.pairs.map((p) => p.pair)).toEqual(['USDJPY', 'XAUUSD']);
    expect(w.doc.analysis.pairs[0].scenarios).toEqual([]);
    expect(w.doc.review.trades).toEqual([]);
    expect(w.number).toBe(1);
  });
  test('continues the number and carries the principles forward from the previous week', () => {
    const prev = week({ number: 26 });
    prev.doc.analysis.intro = 'I trade only two pairs, USDJPY and XAUUSD…';
    const next = newWeek({ id: IMG, weekStart: '2026-11-30', pairs: ['USDJPY'], now: NOW, prev });
    expect(next.number).toBe(27);
    expect(next.doc.analysis.intro).toBe('I trade only two pairs, USDJPY and XAUUSD…');
    expect(next.doc.analysis.reflection).toBe('');
  });
});

describe('syncPairs (Settings pairs → an existing week)', () => {
  const shown = (doc: Week['doc']) => [doc.analysis.pairs.map((p) => p.pair), doc.review.pairs.map((p) => p.pair)];
  test('a pair added in Settings gets its sections; what you wrote stays', () => {
    const w = week();
    w.doc.analysis.pairs[0].weekly.text = 'Uptrend';
    const doc = syncPairs(w.doc, ['USDJPY', 'XAUUSD', 'GBPUSD']);
    expect(shown(doc)).toEqual([['USDJPY', 'XAUUSD', 'GBPUSD'], ['USDJPY', 'XAUUSD', 'GBPUSD']]);
    expect(doc.analysis.pairs[0].weekly.text).toBe('Uptrend');
  });
  test('a removed pair goes only where nothing was written', () => {
    const w = week();
    w.doc.analysis.pairs[0].scenarios = [{ id: 's', name: 'n', direction: 'buy', text: '', images: [] }];
    expect(shown(syncPairs(w.doc, ['XAUUSD']))).toEqual([['USDJPY', 'XAUUSD'], ['XAUUSD']]);
  });
});

describe('scenario names', () => {
  test('numbers per pair and direction, like the Word journal', () => {
    const w = week();
    expect(scenarioName('USDJPY', 'buy', w.doc.analysis.pairs[0].scenarios)).toBe('USDJPY 4hr buy scenario 1');
    w.doc.analysis.pairs[0].scenarios.push({ id: 's1', name: 'USDJPY 4hr buy scenario 1', direction: 'buy', text: '', images: [] });
    expect(scenarioName('USDJPY', 'buy', w.doc.analysis.pairs[0].scenarios)).toBe('USDJPY 4hr buy scenario 2');
    expect(scenarioName('USDJPY', 'sell', w.doc.analysis.pairs[0].scenarios)).toBe('USDJPY 4hr sell scenario 1');
  });
});

describe('trades of the week → review entries', () => {
  const t = (id: string, opened: string, over: Partial<Trade> = {}): Trade => ({
    ...newTrade({ id, mode: 'LIVE', pair: 'USDJPY', direction: 'long', now: opened }, { version: 1, rules: [] }),
    state: 'LOGGED', opened_at: opened, logged_at: opened, ...over,
  });
  const list = [
    t('a', '2026-11-24T09:00:00.000Z'),
    t('b', '2026-11-22T23:00:00.000Z'), // Sunday market open: starts this week
    t('h', '2026-11-21T20:00:00.000Z'), // Saturday before: previous week
    t('c', '2026-11-26T08:00:00.000Z'),
    t('d', '2026-11-25T08:00:00.000Z', { mode: 'BACKTEST' }),
    t('e', '2026-11-27T08:00:00.000Z', { deleted_at: '2026-11-28T00:00:00.000Z' }),
    t('f', '2026-11-29T22:00:00.000Z'), // next Sunday's market open: next week
    t('g', '2026-11-25T10:00:00.000Z', { state: 'OPEN', logged_at: null }), // open trades are reviewed too
  ];
  test('LIVE, not deleted, opened Sun 00:00 → next Sun 00:00, in time order', () => {
    expect(tradesInWeek(list, '2026-11-23').map((x) => x.id)).toEqual(['b', 'a', 'g', 'c']);
  });
  test('adds missing review entries, keeps existing text, never deletes', () => {
    const w = week();
    w.doc.review.trades = [{ tradeId: 'c', scenarioId: 's1', text: 'normal trade', preImages: [], postImages: [] },
      { tradeId: 'zzz', scenarioId: null, text: 'trade later deleted', preImages: [], postImages: [] }];
    const next = syncReviews(w.doc, ['a', 'g', 'c']);
    expect(next.review.trades.map((r) => r.tradeId)).toEqual(['a', 'g', 'c', 'zzz']);
    expect(next.review.trades.find((r) => r.tradeId === 'c')!.text).toBe('normal trade');
  });
});

describe('parseWeek (untrusted PUT body)', () => {
  test('accepts a valid week and returns a clean copy', () => {
    const w = week({ number: 26 });
    w.doc.analysis.pairs[0].weekly = { text: 'Uptrend', images: [IMG] };
    expect(parseWeek(JSON.parse(JSON.stringify(w)), ID)).toEqual(w);
  });
  test.each([
    ['id mismatch', (w: Week) => ({ ...w, id: IMG }), /id/],
    ['not a Monday', (w: Week) => ({ ...w, week_start: '2026-11-24' }), /Monday/],
    ['bad number', (w: Week) => ({ ...w, number: -1 }), /number/],
    ['huge text', (w: Week) => { w.doc.analysis.intro = 'x'.repeat(50_001); return w; }, /intro/],
    ['bad image id', (w: Week) => { w.doc.analysis.pairs[0].daily.images = ['../etc/passwd']; return w; }, /image/],
    ['bad scenario direction', (w: Week) => { w.doc.analysis.pairs[0].scenarios = [{ id: 's', name: 'n', direction: 'up' as 'buy', text: '', images: [] }]; return w; }, /direction/],
    ['missing doc', (w: Week) => ({ ...w, doc: undefined as unknown as Week['doc'] }), /doc/],
  ])('rejects %s', (_, mutate, err) => {
    expect(() => parseWeek(mutate(structuredClone(week())), ID)).toThrow(err);
  });
  test('drops unknown fields', () => {
    const w = { ...week(), evil: 1, doc: { ...week().doc, hack: true } };
    const out = parseWeek(w, ID) as unknown as Record<string, unknown>;
    expect(out.evil).toBeUndefined();
    expect((out.doc as Record<string, unknown>).hack).toBeUndefined();
  });
});

describe('imageIdsOf', () => {
  test('collects every referenced screenshot once', () => {
    const w = week();
    w.doc.analysis.pairs[0].weekly.images = [IMG];
    w.doc.analysis.pairs[1].scenarios = [{ id: 's', name: 'n', direction: 'sell', text: '', images: [IMG, 'a2'] }];
    w.doc.review.trades = [{ tradeId: 't', scenarioId: null, text: '', preImages: ['a3'], postImages: ['a4'] }];
    expect(imageIdsOf(w.doc).sort()).toEqual([IMG, 'a2', 'a3', 'a4'].sort());
  });
});

describe('screenshot descriptions (captions)', () => {
  test('kept through validation; weeks without them stay valid', () => {
    const w = week({ doc: { ...week().doc, captions: { [IMG]: '**HTF** support held' } } });
    expect(parseWeek(JSON.parse(JSON.stringify(w)), ID).doc.captions).toEqual({ [IMG]: '**HTF** support held' });
    expect(parseWeek(JSON.parse(JSON.stringify(week())), ID).doc.captions).toBeUndefined();
  });
  test('refuses keys that are not image ids and over-long text', () => {
    expect(() => parseWeek({ ...week(), doc: { ...week().doc, captions: { 'not-an-id': 'x' } } }, ID)).toThrow(/image ids/);
    expect(() => parseWeek({ ...week(), doc: { ...week().doc, captions: { [IMG]: 'x'.repeat(10_001) } } }, ID)).toThrow(/doc\.captions/);
  });
});

describe('weekMatches (journal search)', () => {
  const w = week({ number: 26, week_start: '2026-12-07', doc: { ...week().doc, review: { ...week().doc.review, conclusion: 'Patience paid. 1 loss. ==(green)Good== **tra**\u200bding.' } } }); // Sun 6 – Sat 12 Dec
  test.each(['', 'week', 'week 26', '26', '2026', 'dec', 'December 2026', '8 dec', '08/12/2026', '2026-12-12', 'patience', 'week 26 paid', 'dec 8', 'trading', '8 dec 2026'])('"%s" finds it', (q) => expect(weekMatches(w, q)).toBe(true));
  test.each(['week 2', 'week 27', '2025', 'nov', '13 dec', '1 dec', '26 dec', 'green', '2026-12-13', 'revenge'])('"%s" does not', (q) => expect(weekMatches(w, q)).toBe(false));
});

describe('screenshot titles and dates', () => {
  test('kept through validation; bad dates and long titles refused', () => {
    const doc = { ...week().doc, titles: { [IMG]: 'XAUUSD 1hr entry' }, shotDates: { [IMG]: '2026-12-08T14:30' } };
    const out = parseWeek(JSON.parse(JSON.stringify(week({ doc }))), ID).doc;
    expect(out.titles).toEqual({ [IMG]: 'XAUUSD 1hr entry' });
    expect(out.shotDates).toEqual({ [IMG]: '2026-12-08T14:30' });
    expect(parseWeek({ ...week(), doc: { ...week().doc, shotDates: { [IMG]: '' } } }, ID).doc.shotDates).toEqual({ [IMG]: '' });
    expect(() => parseWeek({ ...week(), doc: { ...week().doc, shotDates: { [IMG]: 'yesterday' } } }, ID)).toThrow(/shotDates/);
    expect(() => parseWeek({ ...week(), doc: { ...week().doc, titles: { [IMG]: 'x'.repeat(121) } } }, ID)).toThrow(/titles/);
  });
});
