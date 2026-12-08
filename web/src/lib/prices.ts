// Live price reference for the overlay. Polls /api/prices every 30 s while the tab is visible and caches
// the last quotes in Dexie (meta key 'quotes'), so a last-known price still shows offline.
import { useEffect } from 'react';
import type { Quote } from '../shared/prices';
import { db } from './db';
import { useLive } from './live';

export type Quotes = Record<string, Quote & { fetched: string }>;
const POLL_MS = 30_000;

/** Last known market prices: refreshed from /api/prices while online, kept in Dexie so they still show offline. */
export function useQuotes(pairs: string[]): Quotes {
  const key = pairs.join(',');
  useEffect(() => {
    if (!key) return;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      fetch(`/api/prices?pairs=${key}`, { redirect: 'manual' })
        .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null))
        .then(async (j: { quotes: Record<string, Quote> } | null) => {
          if (!j || !Object.keys(j.quotes).length) return;
          const fetched = new Date().toISOString();
          const prev = await db.meta.get('quotes');
          const merged: Quotes = { ...(prev ? JSON.parse(prev.value) : {}) };
          for (const [p, q] of Object.entries(j.quotes)) merged[p] = { ...q, fetched };
          await db.meta.put({ key: 'quotes', value: JSON.stringify(merged) });
        })
        .catch(() => {}); // offline: keep the cached quotes
    };
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [key]);
  const cached = useLive(() => db.meta.get('quotes'), []);
  return cached ? JSON.parse(cached.value) : {};
}

export const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
