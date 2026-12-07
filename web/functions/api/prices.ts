import { parseGoldApi, parseYahoo, priceSource, type Quote } from '../../src/shared/prices';

const TTL = 15; // seconds: free feeds, so one upstream call per pair per 15 s at most

async function quote(pair: string): Promise<Quote | null> {
  const src = priceSource(pair);
  if (!src) return null;
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`https://prices.internal/${pair}`);
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const r = await fetch(src.url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } });
  if (!r.ok) throw new Error(`${pair}: feed ${r.status}`);
  const q = (src.kind === 'gold' ? parseGoldApi : parseYahoo)(await r.json());
  await cache.put(key, new Response(JSON.stringify(q), { headers: { 'Cache-Control': `max-age=${TTL}`, 'Content-Type': 'application/json' } }));
  return q;
}

// GET /api/prices?pairs=XAUUSD,USDJPY → { quotes: { XAUUSD: { price, at } }, errors: { … } }
export const onRequestGet: PagesFunction = async ({ request }) => {
  const pairs = (new URL(request.url).searchParams.get('pairs') ?? '').split(',').filter((p) => /^[A-Z0-9.]{3,12}$/.test(p)).slice(0, 20);
  const quotes: Record<string, Quote> = {};
  const errors: Record<string, string> = {};
  await Promise.all(pairs.map(async (p) => {
    try {
      const q = await quote(p);
      if (q) quotes[p] = q;
    } catch (e) {
      errors[p] = (e as Error).message;
    }
  }));
  return Response.json({ quotes, errors }, { headers: { 'Cache-Control': 'no-store' } });
};
