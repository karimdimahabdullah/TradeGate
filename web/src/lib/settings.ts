import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { DEFAULT_PAIRS, parsePairs } from '../shared/settings';
import { db } from './db';

const CACHE = 'settings:pairs';
const isJson = (r: Response) => r.ok && (r.headers.get('content-type') ?? '').includes('json');

/** Pair list: cached in Dexie for offline use, refreshed from the server. */
export function usePairs(): string[] {
  const [pairs, setPairs] = useState<string[]>(DEFAULT_PAIRS);
  useEffect(() => {
    const sub = liveQuery(() => db.meta.get(CACHE)).subscribe({ next: (row) => row && setPairs(JSON.parse(row.value)) });
    fetch('/api/settings/pairs', { redirect: 'manual' })
      .then((r) => (isJson(r) ? r.json() : null))
      .then((b) => b && db.meta.put({ key: CACHE, value: JSON.stringify(parsePairs(b.value)) }))
      .catch(() => {}); // offline: cached copy
    return () => sub.unsubscribe();
  }, []);
  return pairs;
}

/** Saves the pair list. Settings edits need a connection (trades never do). */
export async function savePairs(input: string[]): Promise<string[]> {
  const value = parsePairs(input);
  let res: Response;
  try {
    res = await fetch('/api/settings/pairs', { method: 'PUT', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  } catch {
    throw new Error('You are offline: settings can be changed once you reconnect.');
  }
  if (!isJson(res)) throw new Error(res.status === 400 ? (await res.json()).error : 'Could not save: sign in again and retry.');
  const saved = parsePairs((await res.json()).value);
  await db.meta.put({ key: CACHE, value: JSON.stringify(saved) });
  return saved;
}
