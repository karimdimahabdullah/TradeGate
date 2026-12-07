import type Dexie from 'dexie';
import { db } from './db';
import type { Week } from '../shared/journal';
import type { Challenge } from '../shared/prop';
import type { Mt5Doc } from '../shared/mt5';
import type { Note } from '../shared/notify';
import type { Trade } from './trade';

export type PushResult<T = Trade> =
  | { kind: 'ok' }
  | { kind: 'conflict'; server: T }
  | { kind: 'offline' }
  | { kind: 'auth' } // Access session expired: needs re-login; queue is kept
  | { kind: 'error'; message: string };

const isJson = (r: Response) => (r.headers.get('content-type') ?? '').includes('application/json');
const authLost = (r: Response) => r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400) || r.status === 401 || r.status === 403 || (r.ok && !isJson(r));

/** PUT one record; classifies the outcome so the queue knows whether to keep, drop or reconcile it. */
export async function push<T>(url: string, body: BodyInit, contentType: string, f: typeof fetch = fetch): Promise<PushResult<T>> {
  let res: Response;
  try {
    res = await f(url, { method: 'PUT', redirect: 'manual', headers: { 'content-type': contentType, 'X-TG-Device': deviceId() }, body });
  } catch {
    return { kind: 'offline' };
  }
  if (authLost(res)) return { kind: 'auth' };
  if (res.ok) return { kind: 'ok' };
  const json = isJson(res) ? await res.json().catch(() => ({})) : {};
  if (res.status === 409 && json.server) return { kind: 'conflict', server: json.server };
  return { kind: 'error', message: `HTTP ${res.status}${json.error ? `: ${json.error}` : ''}` };
}

/** This browser's id: the server skips the device that caused an alert when it wakes the others. */
export function deviceId(): string {
  const ls = globalThis.localStorage; // absent in unit tests / workers
  let id = ls?.getItem('tg-device');
  if (!id) { id = crypto.randomUUID(); ls?.setItem('tg-device', id); }
  return id;
}

export const pushOne = (t: Trade, f: typeof fetch = fetch) => push<Trade>(`/api/trades/${t.id}`, JSON.stringify(t), 'application/json', f);

/** Pull merge: take the server copy unless a local edit is still queued or local is newer. */
export const acceptServer = <T extends { updated_at: string }>(local: T | undefined, server: T, pending: boolean) =>
  !pending && (!local || server.updated_at > local.updated_at);

// ---- status (read by the UI via useSyncExternalStore) ----
export interface SyncStatus { state: 'idle' | 'syncing' | 'offline' | 'auth' | 'error'; pending: number; message?: string; conflict?: string }
let status: SyncStatus = { state: 'idle', pending: 0 };
const listeners = new Set<() => void>();
const setStatus = (s: Partial<SyncStatus>) => { status = { ...status, ...s }; listeners.forEach((l) => l()); };
export const syncStatus = { get: () => status, subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)) };
export const clearConflict = () => setStatus({ conflict: undefined });
const pendingCount = async () => (await db.outbox.count()) + (await db.weekOutbox.count()) + (await db.imageOutbox.count()) + (await db.challengeOutbox.count()) + (await db.mt5Outbox.count()) + (await db.noteOutbox.count());

const bump = (prev: string | undefined) => {
  const now = new Date().toISOString();
  return prev && now <= prev ? new Date(Date.parse(prev) + 1).toISOString() : now; // keep LWW strictly increasing
};

/** Local-first journal save: Dexie + outbox in one transaction, then a best-effort push. */
export async function saveWeek(w: Week): Promise<Week> {
  const saved = await db.transaction('rw', db.weeks, db.weekOutbox, async () => {
    const next = { ...w, updated_at: bump((await db.weeks.get(w.id))?.updated_at) };
    await db.weeks.put(next);
    await db.weekOutbox.put({ id: w.id });
    return next;
  });
  setStatus({ pending: await pendingCount() });
  void sync();
  return saved;
}

/** Local-first prop-challenge save (same LWW scheme as journal weeks). */
export async function saveChallenge(c: Challenge): Promise<Challenge> {
  const saved = await db.transaction('rw', db.challenges, db.challengeOutbox, async () => {
    const next = { ...c, updated_at: bump((await db.challenges.get(c.id))?.updated_at) };
    await db.challenges.put(next);
    await db.challengeOutbox.put({ id: c.id });
    return next;
  });
  setStatus({ pending: await pendingCount() });
  void sync();
  return saved;
}

/** Inbox action on an imported MT5 position (attach / logged / dismissed): local first, then synced. */
export async function saveMt5(d: Mt5Doc): Promise<Mt5Doc> {
  const saved = await db.transaction('rw', db.mt5, db.mt5Outbox, async () => {
    const next = { ...d, updated_at: bump((await db.mt5.get(d.id))?.updated_at) };
    await db.mt5.put(next);
    await db.mt5Outbox.put({ id: d.id });
    return next;
  });
  setStatus({ pending: await pendingCount() });
  void sync();
  return saved;
}

/** Marks alerts seen (local first, synced to your other devices). */
export async function markSeen(notes: Note[]) {
  const unread = notes.filter((n) => !n.read_at);
  if (!unread.length) return;
  const now = new Date().toISOString();
  await db.transaction('rw', db.notes, db.noteOutbox, async () => {
    for (const n of unread) {
      await db.notes.put({ ...n, read_at: now, updated_at: bump((await db.notes.get(n.id))?.updated_at) });
      await db.noteOutbox.put({ id: n.id });
    }
  });
  setStatus({ pending: await pendingCount() });
  void sync();
}

// Journal weeks and prop challenges sync the same way: a JSON document per id, LWW by updated_at, pulled by cursor.
type DocKind<T> = {
  table: typeof db.weeks | typeof db.challenges | typeof db.mt5 | typeof db.notes; outbox: typeof db.weekOutbox; url: string; listKey: string; cursorKey: string;
  kind: 'week' | 'challenge' | 'mt5' | 'note'; label: (d: T) => string; page: number; // server page size
};
const WEEKS: DocKind<Week> = { table: db.weeks, outbox: db.weekOutbox, url: '/api/journal', listKey: 'weeks', cursorKey: 'cursor:weeks', kind: 'week', label: (w) => `Week ${w.number}`, page: 100 };
const MT5: DocKind<Mt5Doc> = { table: db.mt5, outbox: db.mt5Outbox, url: '/api/import/mt5', listKey: 'positions', cursorKey: 'cursor:mt5', kind: 'mt5', label: (d) => `MT5 position ${d.position_id}`, page: 500 };
const NOTES: DocKind<Note> = { table: db.notes, outbox: db.noteOutbox, url: '/api/notifications', listKey: 'notifications', cursorKey: 'cursor:notes', kind: 'note', label: (n) => n.title, page: 500 };
const CHALLENGES: DocKind<Challenge> = { table: db.challenges, outbox: db.challengeOutbox, url: '/api/challenges', listKey: 'challenges', cursorKey: 'cursor:challenges', kind: 'challenge', label: (c) => c.name, page: 100 };

/** Pushes one document kind's outbox. Returns 'stop' when offline / signed out (keep everything queued). */
async function pushDocs<T extends { id: string; updated_at: string }>(k: DocKind<T>, onError: (m: string) => void): Promise<'ok' | 'stop'> {
  const table = k.table as unknown as Dexie.Table<T, string>;
  for (const { id } of await k.outbox.toArray()) {
    const d = await table.get(id);
    if (!d) { await k.outbox.delete(id); continue; }
    const r = await push<T>(`${k.url}/${id}`, JSON.stringify(d), 'application/json');
    if (r.kind === 'offline' || r.kind === 'auth') { setStatus({ state: r.kind, pending: await pendingCount() }); return 'stop'; }
    if (r.kind === 'error') { onError(`${k.label(d)} save failed (${r.message})`); continue; }
    await db.transaction('rw', k.table, k.outbox, db.conflicts, async () => {
      const cur = await table.get(id);
      if (r.kind === 'conflict') {
        await db.conflicts.add({ at: new Date().toISOString(), kind: k.kind, local: (cur ?? d) as never, server: r.server as never });
        await table.put(r.server);
        await k.outbox.delete(id);
      } else if (cur?.updated_at === d.updated_at) await k.outbox.delete(id);
    });
    if (r.kind === 'conflict') setStatus({ conflict: `${k.label(d)} was changed on another device; that newer version was kept (your copy is saved in conflicts).` });
  }
  return 'ok';
}

/** Pulls documents of one kind changed on other devices since its cursor. */
async function pullDocs<T extends { id: string; updated_at: string }>(k: DocKind<T>): Promise<boolean> {
  const table = k.table as unknown as Dexie.Table<T, string>;
  // Page until the server has nothing newer (a full page means more may follow; an unmoved cursor means we're done).
  for (let pages = 0; pages < 50; pages++) {
    const since = (await db.meta.get(k.cursorKey))?.value ?? '';
    const res = await fetch(`${k.url}?since=${encodeURIComponent(since)}`, { redirect: 'manual' });
    if (authLost(res) || !res.ok) return false;
    const body = (await res.json()) as Record<string, unknown> & { cursor: string };
    const list = body[k.listKey] as T[];
    await db.transaction('rw', k.table, k.outbox, db.meta, async () => {
      for (const d of list) {
        if (acceptServer(await table.get(d.id), d, !!(await k.outbox.get(d.id)))) await table.put(d);
      }
      await db.meta.put({ key: k.cursorKey, value: body.cursor });
    });
    if (list.length < k.page || body.cursor === since) return true;
  }
  return true;
}

/** Stores a (compressed) screenshot locally and queues its upload. */
export async function queueImage(id: string, blob: Blob, weekId: string) {
  await db.transaction('rw', db.images, db.imageOutbox, async () => {
    await db.images.put({ id, blob, week_id: weekId });
    await db.imageOutbox.put({ id });
  });
  setStatus({ pending: await pendingCount() });
  void sync();
}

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
  setStatus({ pending: await pendingCount() });
  void sync();
  return saved;
}

/** Undo window after a delete: the deletion stays on this device (queued) and reaches the server and Notion after it. */
export const GRACE_MS = 10_000;
export const graceLeft = (t: { deleted_at: string | null }, now = Date.now()) =>
  t.deleted_at ? Math.max(0, Date.parse(t.deleted_at) + GRACE_MS - now) : 0;

// The trade that can still be undone (one at a time), for the Undo bar.
let undoable: Trade | null = null;
const undoListeners = new Set<() => void>();
const setUndoable = (t: Trade | null) => { undoable = t; undoListeners.forEach((l) => l()); };
export const undoStore = { get: () => undoable, subscribe: (l: () => void) => (undoListeners.add(l), () => undoListeners.delete(l)) };

/** Soft delete (restorable 30 days) with an Undo window before it syncs. */
export async function deleteTrade(t: Trade) {
  const saved = await saveTrade({ ...t, deleted_at: new Date().toISOString() });
  setUndoable(saved);
  setTimeout(() => { if (undoable?.id === saved.id) setUndoable(null); void sync(); }, GRACE_MS + 50);
}

export async function undoDelete() {
  const t = undoable && (await db.trades.get(undoable.id));
  setUndoable(null);
  if (t) await saveTrade({ ...t, deleted_at: null });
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
    if (graceLeft(t) > 0) continue; // still undoable: stays queued; deleteTrade's timer syncs it after the window
    const r = await pushOne(t);
    if (r.kind === 'offline' || r.kind === 'auth') {
      setStatus({ state: r.kind, pending: await pendingCount() });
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
  // Screenshots first (a synced week must never point at a missing picture on another device).
  for (const { id } of await db.imageOutbox.toArray()) {
    const img = await db.images.get(id);
    if (!img) { await db.imageOutbox.delete(id); continue; }
    const r = await push(`/api/images/${id}?week=${img.week_id}`, img.blob, img.blob.type || 'application/octet-stream');
    if (r.kind === 'offline' || r.kind === 'auth') { setStatus({ state: r.kind, pending: await pendingCount() }); return; }
    if (r.kind === 'error') { lastError = `Screenshot upload failed (${r.message})`; continue; } // kept locally, retried next time
    await db.imageOutbox.delete(id);
  }
  const onError = (m: string) => { lastError = m; };
  if ((await pushDocs(CHALLENGES, onError)) === 'stop' || (await pushDocs(WEEKS, onError)) === 'stop' || (await pushDocs(MT5, onError)) === 'stop' || (await pushDocs(NOTES, onError)) === 'stop') return;
  const pulled = (await pull().catch(() => false)) && (await pullDocs(WEEKS).catch(() => false)) && (await pullDocs(CHALLENGES).catch(() => false)) && (await pullDocs(MT5).catch(() => false)) && (await pullDocs(NOTES).catch(() => false));
  // Alerts this device caused (e.g. a trade logged here) are seen here; your other devices show them as New.
  if (pulled) await markSeen(await db.notes.filter((n) => !n.read_at && n.device === deviceId()).toArray());
  setStatus({ state: lastError ? 'error' : pulled ? 'idle' : 'offline', message: lastError, pending: await pendingCount() });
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
  let tick = 0;
  // Every 15 s while visible; once a minute in a hidden tab (keeps D1/Functions free-tier usage low).
  setInterval(() => { if (!document.hidden || ++tick % 4 === 0) void sync(); }, 15_000);
}
