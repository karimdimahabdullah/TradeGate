import { describe, expect, test } from 'vitest';
import { newTrade } from './trade';
import { GRACE_MS, acceptServer, graceLeft, pushOne } from './sync';

const t = newTrade({ id: 'a', mode: 'LIVE', pair: 'EURUSD', direction: 'long', now: '2026-12-07T10:00:00.000Z' }, { version: 1, rules: [] });
const fetchReturning = (res: Response | Error) => (async () => {
  if (res instanceof Error) throw res;
  return res;
}) as unknown as typeof fetch;

describe('pushOne', () => {
  test('200 → ok', async () => {
    expect(await pushOne(t, fetchReturning(Response.json({ ok: true })))).toEqual({ kind: 'ok' });
  });

  test('409 → conflict carrying the server copy', async () => {
    const server = { ...t, updated_at: '2026-12-07T11:00:00.000Z' };
    expect(await pushOne(t, fetchReturning(Response.json({ server }, { status: 409 })))).toEqual({ kind: 'conflict', server });
  });

  test('network failure → offline (keep queue)', async () => {
    expect(await pushOne(t, fetchReturning(new TypeError('Failed to fetch')))).toEqual({ kind: 'offline' });
  });

  test('expired Access session (redirect / HTML / 401) → auth (keep queue)', async () => {
    expect((await pushOne(t, fetchReturning(new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })))).kind).toBe('auth');
    expect((await pushOne(t, fetchReturning(Response.json({}, { status: 401 })))).kind).toBe('auth');
    expect((await pushOne(t, fetchReturning(new Response(null, { status: 302 })))).kind).toBe('auth');
  });

  test('other server error → error with message (keep queue)', async () => {
    expect(await pushOne(t, fetchReturning(Response.json({ error: 'boom' }, { status: 500 })))).toEqual({ kind: 'error', message: 'HTTP 500: boom' });
  });
});

describe('acceptServer (pull merge)', () => {
  const newer = { ...t, updated_at: '2026-12-07T11:00:00.000Z' };
  test('unknown locally → accept', () => expect(acceptServer(undefined, newer, false)).toBe(true));
  test('newer than local and nothing pending → accept', () => expect(acceptServer(t, newer, false)).toBe(true));
  test('local edit still pending → keep local (push decides)', () => expect(acceptServer(t, newer, true)).toBe(false));
  test('older than local → keep local', () => expect(acceptServer(newer, t, false)).toBe(false));
  // The server re-sends the cursor row (synced_at >= cursor, so same-ms twins are never skipped); don't rewrite it.
  test('same version as local → no rewrite', () => expect(acceptServer(t, { ...t }, false)).toBe(false));
});

describe('graceLeft (a delete reaches the server and Notion only after the Undo window)', () => {
  const t0 = Date.parse('2026-12-07T10:00:00.000Z');
  const del = (iso: string | null) => ({ deleted_at: iso });
  test('just deleted → still in the window', () => expect(graceLeft(del('2026-12-07T10:00:00.000Z'), t0 + 4000)).toBe(GRACE_MS - 4000));
  test('window over → 0 (push now)', () => expect(graceLeft(del('2026-12-07T10:00:00.000Z'), t0 + GRACE_MS)).toBe(0));
  test('not deleted → 0', () => expect(graceLeft(del(null), t0)).toBe(0));
});
