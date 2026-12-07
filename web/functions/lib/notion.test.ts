import { describe, expect, test } from 'vitest';
import { newTrade, type Trade } from '../../src/lib/trade';
import { DATABASE_PROPERTIES, isArchivedError, pageIdFromUrl, toNotionProperties } from './notion';

describe('isArchivedError', () => {
  test('matches Notion\'s archived-page refusal (seen live)', () => {
    expect(isArchivedError(new Error("Notion 400: Can't edit block that is archived. You must unarchive the block before editing."))).toBe(true);
  });
  test('ignores other failures', () => {
    expect(isArchivedError(new Error('Notion 400: body failed validation'))).toBe(false);
    expect(isArchivedError(new Error('Notion 429: rate limited'))).toBe(false);
    expect(isArchivedError(new Error('Notion 404: archived page not shared'))).toBe(false);
  });
});

const t: Trade = {
  ...newTrade({ id: '7d2c4f0e-1b2a-4c3d-9e8f-0a1b2c3d4e5f', mode: 'LIVE', pair: 'XAUUSD', direction: 'long', now: '2026-12-08T09:00:00.000Z' }, { version: 1, rules: [] }),
  state: 'LOGGED', entry_price: 2000, sl: 1990, tp: 2030, exit_price: 2020, risk_pct: 1, result_r: 2, pnl: 150, opened_at: '2026-12-08T09:00:00.000Z',
  closed_at: '2026-12-08T15:00:00.000Z', exit_reason: 'trailed stop', broken_rules: ['E8'], notes: 'x'.repeat(2500), screenshot_url: 'https://tradingview.com/x',
};

describe('pageIdFromUrl', () => {
  test.each([
    ['https://www.notion.so/fx0/TradeGate-1c08be59c47780088f69e120cd8b0c01', '1c08be59-c477-8008-8f69-e120cd8b0c01'],
    ['https://app.notion.com/p/TradeGate-1c08be59c47780088f69e120cd8b0c01?pvs=4', '1c08be59-c477-8008-8f69-e120cd8b0c01'],
    ['1c08be59-c477-8008-8f69-e120cd8b0c01', '1c08be59-c477-8008-8f69-e120cd8b0c01'],
  ])('%s', (url, id) => expect(pageIdFromUrl(url)).toBe(id));
  test('rejects non-Notion input', () => expect(() => pageIdFromUrl('https://evil.example/abc')).toThrow(/Notion page link/));
});

describe('database layout (spec fields)', () => {
  test('has every property from the spec, Trade ID as the title', () => {
    expect(Object.keys(DATABASE_PROPERTIES)).toEqual(['Trade ID', 'Date Opened', 'Date Closed', 'Pair', 'Direction', 'Mode', 'Entry', 'SL', 'TP', 'Exit',
      'Risk %', 'Result R', 'P&L', 'Rules Followed', 'Rules Broken', 'Exit Reason', 'Rules Version', 'Sample Block #', 'Notes', 'Screenshot URL', 'Account']);
    expect(DATABASE_PROPERTIES['Trade ID']).toEqual({ title: {} });
  });
});

describe('toNotionProperties', () => {
  const p = toNotionProperties(t, 3);
  test('typed values for every field', () => {
    expect(p['Trade ID']).toEqual({ title: [{ text: { content: t.id } }] });
    expect(p['Date Opened']).toEqual({ date: { start: t.opened_at } });
    expect(p.Pair).toEqual({ select: { name: 'XAUUSD' } });
    expect(p.Mode).toEqual({ select: { name: 'LIVE' } });
    expect(p['Result R']).toEqual({ number: 2 });
    expect(p['Rules Followed']).toEqual({ checkbox: false });
    expect(p['Rules Broken']).toEqual({ multi_select: [{ name: 'E8' }] });
    expect(p['Exit Reason']).toEqual({ multi_select: [{ name: 'trailed stop' }] });
    expect(p['Sample Block #']).toEqual({ number: 3 });
    expect(p['Screenshot URL']).toEqual({ url: 'https://tradingview.com/x' });
  });
  test('Account: challenge name, or Personal', () => {
    expect(p.Account).toEqual({ select: { name: 'Personal' } });
    expect(toNotionProperties(t, 3, 'FTMO 100K, Phase 1').Account).toEqual({ select: { name: 'FTMO 100K. Phase 1' } }); // commas aren't allowed in select names
  });
  test('notes are cut to Notion’s 2000-character text limit', () => {
    expect((p.Notes as { rich_text: { text: { content: string } }[] }).rich_text[0].text.content).toHaveLength(2000);
  });
  test('missing values become empty, not errors', () => {
    const q = toNotionProperties({ ...t, tp: null, pnl: null, notes: null, screenshot_url: null, closed_at: null }, 1);
    expect([q.TP, q['P&L'], q.Notes, q['Screenshot URL'], q['Date Closed']]).toEqual([{ number: null }, { number: null }, { rich_text: [] }, { url: null }, { date: null }]);
  });
});
