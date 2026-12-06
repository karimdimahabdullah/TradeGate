import { db } from './db';
import type { Trade } from './trade';

export type PushResult =
  | { kind: 'ok' }
  | { kind: 'conflict'; server: Trade }
  | { kind: 'offline' }
  | { kind: 'auth' } // Access session expired: needs re-login; queue is kept
  | { kind: 'error'; message: string };

const isJson = (r: Response) => (r.headers.get('content-type') ?? '').includes('application/json');
const authLost = (r: Response) => r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400) || r.status === 401 || r.status === 403 || (r.ok && !isJson(r));

export async function pushOne(t: Trade, f: typeof fetch = fetch): Promise<PushResult> {
  let res: Response;
  try {
    res = await f(`/api/trades/${t.id}`, { method: 'PUT', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) });
  } catch {
    return { kind: 'offline' };
  }
  if (authLost(res)) return { kind: 'auth' };
  if (res.ok) return { kind: 'ok' };
  const body = isJson(res) ? await res.json().catch(() => ({})) : {};
  if (res.status === 409 && body.server) return { kind: 'conflict', server: body.server };
  return { kind: 'error', message: `HTTP ${res.status}${body.error ? `: ${body.error}` : ''}` };
}

/** Pull merge: take the server copy unless a local edit is still queued or local is newer. */
export const acceptServer = (local: Trade | undefined, server: Trade, pending: boolean) =>
  !pending && (!local || server.updated_at >= local.updated_at);

// ---- status (read by the UI via useSyncExternalStore) ----
export interface SyncStatus { state: 'idle' | 'syncing' | 'offline' | 'auth' | 'error'; pending: number; message?: string; conflict?: string }
let status: SyncStatus = { state: 'idle', pending: 0 };
const listeners = new Set<() => void>();
const setStatus = (s: Partial<SyncStatus>) => { status = { ...status, ...s }; listeners.forEach((l) => l()); };
export const syncStatus = { get: () => status, subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)) };
export const clearConflict = () => setStatus({ conflict: undefined });

/** Local-first save: Dexie + outbox in one transaction, then a best-effort push. */
export async function saveTrade(t: Trade): Promise<Trade> {
  const saved = await db.transaction('rw', db.trades, db.outbox, async () => {
    const prev = await db.trades.get(t.id);
    let now = new Date().toISOString();
    if (prev && now <= prev.updated_at) now = new Date(Date.parse(prev.updated_at) + 1).toISOString(); // keep LWW strictly increasing
    const next = { ...t, updated_at: now };
    await db.trades.put(next);
    await db.outbox.put({ id: t.id });
    return next;
  });
  setStatus({ pending: await db.outbox.count() });
  void sync();
  return saved;
}

let running: Promise<void> | null = null;
let again = false;
export function sync(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await runOnce(); } while (again);
  })().finally(() => { running = null; });
  return running;
}

async function runOnce() {
  setStatus({ state: 'syncing' });
  let lastError: string | undefined;
  for (const { id } of await db.outbox.toArray()) {
    const t = await db.trades.get(id);
    if (!t) { await db.outbox.delete(id); continue; }
    const r = await pushOne(t);
    if (r.kind === 'offline' || r.kind === 'auth') {
      setStatus({ state: r.kind, pending: await db.outbox.count() });
      return;
    }
    if (r.kind === 'error') { lastError = r.message; continue; }
    await db.transaction('rw', db.trades, db.outbox, db.conflicts, async () => {
      const cur = await db.trades.get(id);
      if (r.kind === 'conflict') {
        await db.conflicts.add({ at: new Date().toISOString(), local: cur ?? t, server: r.server });
        await db.trades.put(r.server);
        await db.outbox.delete(id);
      } else if (cur?.updated_at === t.updated_at) await db.outbox.delete(id); // edited again mid-push → keep queued
    });
    if (r.kind === 'conflict') setStatus({ conflict: `${t.pair} was changed on another device; that newer version was kept (your copy is saved in conflicts).` });
  }
  const pulled = await pull().catch(() => false);
  setStatus({ state: lastError ? 'error' : pulled ? 'idle' : 'offline', message: lastError, pending: await db.outbox.count() });
}

/** Fetch trades other clients changed since our cursor (server receive time). Returns false if unreachable. */
async function pull(): Promise<boolean> {
  for (;;) {
    const since = (await db.meta.get('cursor'))?.value ?? '';
    const res = await fetch(`/api/trades?since=${encodeURIComponent(since)}`, { redirect: 'manual' });
    if (authLost(res) || !res.ok) return false;
    const { trades, cursor } = (await res.json()) as { trades: Trade[]; cursor: string; more: boolean };
    await db.transaction('rw', db.trades, db.outbox, db.meta, async () => {
      for (const s of trades) {
        if (acceptServer(await db.trades.get(s.id), s, !!(await db.outbox.get(s.id)))) await db.trades.put(s);
      }
      await db.meta.put({ key: 'cursor', value: cursor });
    });
    if (trades.length < 500) return true;
  }
}

/** Start background sync: now, on reconnect, on focus, and every 15 s. */
export function startSync() {
  void sync();
  addEventListener('online', () => void sync());
  addEventListener('focus', () => void sync());
  setInterval(() => void sync(), 15_000);
}
