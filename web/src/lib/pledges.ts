// Promises on this device: a copy of the server's list (so they also block offline), adding one, and the "blocked" flash.
import { useEffect } from 'react';
import { title, type Converted, type Length, type Pledge, type PledgeDoc } from '../shared/pledge';
import { db } from './db';
import { useLive } from './live';
import { isJson } from './settings';

const KEY = 'promises';
const REFRESH_MS = 5 * 60_000; // the overlay can stay open for days

async function pull() {
  try {
    const r = await fetch('/api/promises', { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    if (!isJson(r)) return;
    const value = JSON.stringify((await r.json()).promises);
    if ((await db.meta.get(KEY))?.value !== value) await db.meta.put({ key: KEY, value }); // unchanged: nothing redraws
  } catch { /* offline: the copy on this device still counts */ }
}

/** Every promise, ended ones too (see isActive). `win` = the window it is shown in: the pop-out stays visible while its main tab is hidden behind MT5. undefined until this device's copy is read. */
export function usePledges(win: Window = window): Pledge[] | undefined {
  const row = useLive(() => db.meta.get(KEY).then((r) => r ?? null), []);
  useEffect(() => {
    const doc = win.document;
    const load = () => { if (!doc.hidden) void pull(); };
    load();
    const t = setInterval(load, REFRESH_MS);
    doc.addEventListener('visibilitychange', load);
    return () => { clearInterval(t); doc.removeEventListener('visibilitychange', load); };
  }, [win]);
  return row === undefined ? undefined : row ? (JSON.parse(row.value) as Pledge[]) : [];
}

/** Locks a promise. The same id sent again (after a lost answer) never makes a second one. */
export async function addPledge(id: string, doc: PledgeDoc, length: Length, expect: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/promises', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, doc, length, expect }) });
  } catch {
    throw new Error('No answer from the server. Check your connection and press Lock again: it will not be set twice.');
  }
  if (!isJson(res)) {
    if (res.status === 409) void pull(); // something is locked that this device may not show yet
    const j = res.status === 400 || res.status === 409 ? await res.json() : { error: 'Could not lock it: sign in again and retry.' };
    throw Object.assign(new Error(j.error), { used: j.code === 'used' }); // used: this id already locked another target
  }
  // Kept from this answer, not from a second request that can fail: it must show and block here at once.
  const { promise } = (await res.json()) as { promise: Pledge };
  await db.transaction('rw', db.meta, async () => {
    const row = await db.meta.get(KEY);
    const had = (row ? JSON.parse(row.value) : []) as Pledge[];
    await db.meta.put({ key: KEY, value: JSON.stringify([...had.filter((p) => p.id !== promise.id), promise]) });
  });
  void pull();
}

/** Your own words → promises the app can enforce, by the free AI. A suggestion to review: nothing is locked. */
export async function convertWords(text: string): Promise<Converted> {
  const r = await fetch('/api/promise-ai', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
    .catch(() => { throw new Error('No answer: check your connection and try again.'); });
  const j = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null;
  if (!isJson(r) || !j?.docs) throw new Error(j?.error ?? 'Could not reach the AI: sign in again and retry.');
  return j;
}

// ---- the badge lights up when a promise stops something ----
let flash: { pledge: Pledge; n: number } | null = null; // n: the same promise can flash twice in a row
const listeners = new Set<() => void>();
export const pledgeFlash = { get: () => flash, subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)) };
/** Lights the badge and returns the message for the form that was stopped. */
export function flashPledge(pledge: Pledge): string {
  flash = { pledge, n: (flash?.n ?? 0) + 1 };
  listeners.forEach((l) => l());
  return `Your probabilistic target stopped this: ${title(pledge.doc)}, until ${fmtDay(pledge.ends_at)}.`;
}

export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
