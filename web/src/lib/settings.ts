// Settings shared across devices (pair list, prop profiles). Read: cached copy in Dexie first, then refreshed
// from /api/settings/<key>. Write: goes straight to the server (no offline queue), then updates the cache.
import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { parseProfiles, type Profile } from '../shared/prop';
import { DEFAULT_PAIRS, DEFAULT_TAGS, parsePairs, parseTags, parseTrader, type Tags, type Trader } from '../shared/settings';
import { db } from './db';

/** A real API answer, not Cloudflare Access's login page (an expired login redirects to HTML). */
export const isJson = (r: Response) => r.ok && (r.headers.get('content-type') ?? '').includes('json');

/** A server setting cached in Dexie for offline use, refreshed from the server on mount and when the app comes back to view. */
function useSetting<T>(key: string, parse: (v: unknown) => T, fallback: T): T {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    const sub = liveQuery(() => db.meta.get(`settings:${key}`)).subscribe({ next: (row) => row && setValue(JSON.parse(row.value)) });
    const pull = () => {
      fetch(`/api/settings/${key}`, { redirect: 'manual' })
        .then((r) => (isJson(r) ? r.json() : null))
        .then((b) => b && db.meta.put({ key: `settings:${key}`, value: JSON.stringify(parse(b.value)) }))
        .catch(() => {}); // offline: cached copy
    };
    pull();
    const onShow = () => { if (!document.hidden) pull(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { sub.unsubscribe(); document.removeEventListener('visibilitychange', onShow); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

/** Saves a setting. Settings edits need a connection (trades never do). */
async function saveSetting<T>(key: string, parse: (v: unknown) => T, input: unknown): Promise<T> {
  const value = parse(input);
  let res: Response;
  try {
    res = await fetch(`/api/settings/${key}`, { method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  } catch {
    throw new Error('No answer from the server: settings can be changed once you are connected.');
  }
  if (!isJson(res)) throw new Error(res.status === 400 ? (await res.json()).error : 'Could not save: sign in again and retry.');
  const saved = parse((await res.json()).value);
  await db.meta.put({ key: `settings:${key}`, value: JSON.stringify(saved) });
  return saved;
}

/** Pair list. */
export const usePairs = () => useSetting('pairs', parsePairs, DEFAULT_PAIRS);
export const savePairs = (input: string[]) => saveSetting('pairs', parsePairs, input);

/** Setup and mistake tags offered on trades. */
export const useTags = () => useSetting('tags', parseTags, DEFAULT_TAGS);
export const saveTags = (input: Tags) => saveSetting('tags', parseTags, input);

/** Your photo and trading name. */
const NOBODY: Trader = { name: '', photo: null };
export const useTrader = () => useSetting('trader', parseTrader, NOBODY);
export const saveTrader = (input: Trader) => saveSetting('trader', parseTrader, input);

/** Custom prop-firm profiles ("My profiles"). */
const NO_PROFILES: Profile[] = [];
export const useProfiles = () => useSetting('prop_profiles', parseProfiles, NO_PROFILES);
export const saveProfiles = (input: Profile[]) => saveSetting('prop_profiles', parseProfiles, input);
