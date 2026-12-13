import { afterEach, expect, test, vi } from 'vitest';
import { onRequest } from './_middleware';

const SITE = 'http://127.0.0.1';
const OTHER = 'http://203.0.113.7';
// DEV_NO_AUTH on a loopback host: a request the CSRF check lets through goes straight to next(), with no JWT lookup.
const env = { DEV_NO_AUTH: '1' };
const net = vi.fn(() => { throw new Error('no network in this test'); });
vi.stubGlobal('fetch', net);
afterEach(() => expect(net).not.toHaveBeenCalled());

async function run(method: string, headers: Record<string, string>) {
  const next = vi.fn(async () => new Response('ok'));
  const res = await onRequest({ request: new Request(`${SITE}/api/import/mt5`, { method, headers }), env, next } as never);
  return { status: res.status, passed: next.mock.calls.length === 1 };
}

test('refuses writes started by another site', async () => {
  const refused = { status: 403, passed: false };
  expect(await run('POST', { 'Sec-Fetch-Site': 'cross-site', Origin: OTHER, 'Content-Type': 'text/plain' })).toEqual(refused);
  expect(await run('POST', { 'Sec-Fetch-Site': 'same-site', Origin: OTHER })).toEqual(refused);
  expect(await run('POST', { Origin: OTHER })).toEqual(refused);
  expect(await run('POST', { Origin: 'null' })).toEqual(refused);
  expect(await run('PUT', { Origin: OTHER })).toEqual(refused);
});

test('lets through same-origin writes, header-less clients (the MT5 EA) and reads', async () => {
  const passed = { status: 200, passed: true };
  expect(await run('POST', { 'Sec-Fetch-Site': 'same-origin', Origin: SITE })).toEqual(passed);
  expect(await run('POST', { Origin: SITE })).toEqual(passed);
  expect(await run('POST', { 'Content-Type': 'application/json' })).toEqual(passed);
  expect(await run('GET', { 'Sec-Fetch-Site': 'cross-site', Origin: OTHER })).toEqual(passed);
});
