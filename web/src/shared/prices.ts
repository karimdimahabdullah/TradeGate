// Live market prices for reference in the overlay: which free, keyless feed serves a pair and how to read it.
// No range is enforced (user 2026-12-07: buy/sell stop orders can sit anywhere).

export interface Quote { price: number; at: string }

// gold-api.com serves metals and crypto priced in USD only; everything else is a Yahoo FX symbol like EURUSD=X.
const GOLD_API = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'BTC', 'ETH']);

export function priceSource(pair: string): { kind: 'gold' | 'yahoo'; url: string } | null {
  if (!/^[A-Z]{6}$/.test(pair)) return null;
  const [base, quote] = [pair.slice(0, 3), pair.slice(3)];
  if (GOLD_API.has(base)) return quote === 'USD' ? { kind: 'gold', url: `https://api.gold-api.com/price/${base}` } : null;
  return { kind: 'yahoo', url: `https://query1.finance.yahoo.com/v8/finance/chart/${pair}=X?range=1d&interval=1m` };
}

const finite = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new Error('price feed: no price');
  return v;
};

export function parseGoldApi(j: unknown): Quote {
  const o = j as { price?: unknown; updatedAt?: unknown };
  return { price: finite(o?.price), at: new Date(typeof o.updatedAt === 'string' ? o.updatedAt : Date.now()).toISOString() };
}

export function parseYahoo(j: unknown): Quote {
  const meta = (j as { chart?: { result?: { meta?: { regularMarketPrice?: unknown; regularMarketTime?: unknown } }[] | null } })?.chart?.result?.[0]?.meta;
  const t = typeof meta?.regularMarketTime === 'number' ? meta.regularMarketTime * 1000 : Date.now();
  return { price: finite(meta?.regularMarketPrice), at: new Date(t).toISOString() };
}

/** Feed prices come with up to 6 decimals; show what a broker shows (2 above 100, else 5). */
export const fmtPrice = (p: number) => Number(p.toFixed(p >= 100 ? 2 : 5));

