import { describe, expect, it } from 'vitest';
import { onRequest } from './_middleware';

const run = (href: string) => {
  const next = () => Promise.resolve(new Response('app'));
  return (onRequest as unknown as (c: unknown) => Response | Promise<Response>)({ request: new Request(href), next });
};

describe('isroot.in shortcut', () => {
  it('forwards the shortcut host to pages.dev, keeping path and query', async () => {
    const r = await run('http://tradegate.isroot.in/overlay?desktop=1');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('https://tradegate-7bv.pages.dev/overlay?desktop=1');
  });
  it('leaves every other host alone', async () => {
    const r = await run('https://tradegate-7bv.pages.dev/api/rules');
    expect(await r.text()).toBe('app');
  });
});
