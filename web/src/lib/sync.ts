import type Dexie from 'dexie';
import { db } from './db';
import type { Week } from '../shared/journal';
import type { Challenge } from '../shared/prop';
import type { Mt5Doc } from '../shared/mt5';
import type { Note } from '../shared/notify';
import type { Trade } from './trade';
import { mergeTrade } from './merge';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type PushResult<T = Trade> =
  | { kind: 'ok' }
  | { kind: 'conflict'; server: T }
  | { kind: 'offline' }
  | { kind: 'auth' } // Access session expired: needs re-login; queue is kept
  | { kind: 'error'; message: string; code?: string }; // code 'gone' = the server no longer has that row

/** The server answered but failed (HTTP 5xx/4xx on a download): shown as a sync error, unlike being offline. */
class ServerError extends Error {}

const isJson = (r: Response) => (r.headers.get('content-type') ?? '').includes('application/json');
const authLost = (r: Response) => r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400) || r.status === 401 || r.status === 403 || (r.ok && !isJson(r));

// A request that hangs (bad mobile network) must not hold the sync lock forever: it counts as offline and is retried.
const TIMEOUT_MS = 20_000;

/** PUT one record; classifies the outcome so the queue knows whether to keep, drop or reconcile it. */
export async function push<T>(url: string, body: BodyInit, contentType: string, f: typeof fetch = fetch, extra: Record<string, string> = {}): Promise<PushResult<T>> {
  let res: Response;
  try {
    res = await f(url, { method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'content-type': contentType, 'X-TG-Device': deviceId(), ...extra }, body });
  } catch {
    return { kind: 'offline' };
  }
  if (authLost(res)) return { kind: 'auth' };
  if (res.ok) return { kind: 'ok' };
  const json = isJson(res) ? await res.json().catch(() => ({})) : {};
  if (res.status === 409 && json.server) return { kind: 'conflict', server: json.server };
  return { kind: 'error', message: `HTTP ${res.status}${json.error ? `: ${json.error}` : ''}`, ...(typeof json.code === 'string' ? { code: json.code } : {}) };
}

/** This browser's id: the server skips the device that caused an alert when it wakes the others. */
export function deviceId(): string {
  const ls = globalThis.localStorage; // absent in unit tests / workers
  let id = ls?.getItem('tg-device');
  if (!id) { id = crypto.randomUUID(); ls?.setItem('tg-device', id); }
  return id;
}

// base = the server version the edit started from; the server refuses (409) if its copy changed since then.
export const pushOne = (t: Trade, f: typeof fetch = fetch, base?: Trade) =>
  push<Trade>(`/api/trades/${t.id}`, JSON.stringify(t), 'application/json', f, base ? { 'X-TG-Base': base.updated_at } : {});

/**
 * Per-record retry delay for saves the server rejects (e.g. HTTP 400/500): 15 s, doubling up to 1 h, so one bad record
 * never hammers the server every 15 s forever. Offline / signed-out never counts (those stop the whole sync instead).
 * In memory only: a reload retries at once.
 */
export function createBackoff(base = 15_000, max = 3_600_000) {
  const state = new Map<string, { n: number; next: number }>();
  return {
    ready: (id: string, now = Date.now()) => (state.get(id)?.next ?? 0) <= now,
    failed: (id: string, now = Date.now()) => {
      const n = (state.get(id)?.n ?? 0) + 1;
      state.set(id, { n, next: now + Math.min(max, base * 2 ** (n - 1)) });
    },
    ok: (id: string) => void state.delete(id),
  };
}
const retry = createBackoff();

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
/** Everything on this device the server has not stored yet. */
export const pendingCount = async () => (await db.outbox.count()) + (await db.weekOutbox.count()) + (await db.imageOutbox.count()) + (await db.challengeOutbox.count()) + (await db.mt5Outbox.count()) + (await db.noteOutbox.count());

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

/** The server's own "that row doesn't exist" (code 'gone'), not any 404: a route missing after a bad deploy keeps the queue. */
export const isGone = (r: PushResult<unknown>) => r.kind === 'error' && r.code === 'gone';

/** Pushes one document kind's outbox. Returns 'stop' when offline / signed out (keep everything queued). */
async function pushDocs<T extends { id: string; updated_at: string }>(k: DocKind<T>, onError: (m: string) => void): Promise<'ok' | 'stop'> {
  const table = k.table as unknown as Dexie.Table<T, string>;
  for (const { id } of await k.outbox.toArray()) {
    const d = await table.get(id);
    if (!d) { await k.outbox.delete(id); continue; }
    if (!retry.ready(`${k.kind}:${id}`)) { onError(`${k.label(d)} save failed: retrying later`); continue; }
    const r = await push<T>(`${k.url}/${id}`, JSON.stringify(d), 'application/json');
    if (r.kind === 'offline' || r.kind === 'auth') { setStatus({ state: r.kind, pending: await pendingCount() }); return 'stop'; }
    // The server purged it (seen alerts after 90 days): drop it here too, or "Sync error" shows forever.
    if (isGone(r) && (k.kind === 'note' || k.kind === 'mt5')) {
      await db.transaction('rw', k.table, k.outbox, async () => { await table.delete(id); await k.outbox.delete(id); });
      retry.ok(`${k.kind}:${id}`);
      continue;
    }
    if (r.kind === 'error') { retry.failed(`${k.kind}:${id}`); onError(`${k.label(d)} save failed (${r.message})`); continue; }
    retry.ok(`${k.kind}:${id}`);
    await db.transaction('rw', k.table, k.outbox, db.conflicts, async () => {
      const cur = await table.get(id);
      if (r.kind === 'conflict') {
        await db.conflicts.add({ at: new Date().toISOString(), kind: k.kind, local: (cur ?? d) as never, server: r.server as never });
        await table.put(r.server);
        await k.outbox.delete(id);
      } else if (cur?.updated_at === d.updated_at) await k.outbox.delete(id);
    });
    if (r.kind === 'conflict') setStatus({ conflict: `${k.label(d)} was changed on another device; that newer version was kept (your copy is included in your next full backup).` });
  }
  return 'ok';
}

// A pull refused because the Access login expired: shown as "Sign in again", not "Offline" (nothing queued to push).
let pullAuthLost = false;

/** Pulls documents of one kind changed on other devices since its cursor. */
async function pullDocs<T extends { id: string; updated_at: string }>(k: DocKind<T>): Promise<boolean> {
  const table = k.table as unknown as Dexie.Table<T, string>;
  // Page until the server has nothing newer (a full page means more may follow; an unmoved cursor means we're done).
  for (let pages = 0; pages < 50; pages++) {
    const since = (await db.meta.get(k.cursorKey))?.value ?? '';
    const res = await fetch(`${k.url}?since=${encodeURIComponent(since)}`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (authLost(res)) { pullAuthLost = true; return false; }
    if (!res.ok) throw new ServerError(`Download failed (${k.kind}: server answered HTTP ${res.status})`);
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
export const saveTrade = (t: Trade): Promise<Trade> => store(t.id, () => t);
/** Changes only some fields of the stored trade, in one step, so it can't undo a save made at the same moment. */
export const patchTrade = (id: string, f: (t: Trade) => Partial<Trade>) =>
  store(id, (cur) => { if (!cur) throw new Error('This trade is no longer on this device.'); return { ...cur, ...f(cur) }; });

async function store(id: string, make: (cur: Trade | undefined) => Trade): Promise<Trade> {
  const saved = await db.transaction('rw', db.trades, db.outbox, async () => {
    const prev = await db.trades.get(id);
    const t = make(prev);
    let now = new Date().toISOString();
    if (prev && now <= prev.updated_at) now = new Date(Date.parse(prev.updated_at) + 1).toISOString(); // keep LWW strictly increasing
    const next = { ...t, updated_at: now };
    await db.trades.put(next);
    // Remember the server version this edit started from. Already queued: keep the older base (the server has not
    // seen any of the queued edits yet). Not queued: the local copy IS the last server version.
    const queued = await db.outbox.get(t.id);
    await db.outbox.put({ id: t.id, base: queued ? queued.base : prev });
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

/** Soft delete (restorable RESTORE_DAYS) with an Undo window before it syncs. */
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
// Logging out: every open tab stops syncing, or it would fill this device again right after it was emptied.
let halted = false;
let tabs: BroadcastChannel | undefined;
const halt = () => { halted = true; setStatus({ state: 'auth', pending: 0 }); };
export const haltSync = () => { halt(); tabs?.postMessage('signout'); };

export function sync(): Promise<void> {
  if (halted) return Promise.resolve();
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
    if (!retry.ready(`trade:${id}`)) { lastError = `${t.pair} trade save failed: retrying later`; continue; }
    const r = await pushOne(t, fetch, (await db.outbox.get(id))?.base);
    if (r.kind === 'offline' || r.kind === 'auth') {
      setStatus({ state: r.kind, pending: await pendingCount() });
      return;
    }
    if (r.kind === 'error') { retry.failed(`trade:${id}`); lastError = r.message; continue; }
    retry.ok(`trade:${id}`);
    let lost: string[] = [];
    await db.transaction('rw', db.trades, db.outbox, db.conflicts, async () => {
      const cur = await db.trades.get(id);
      if (r.kind === 'conflict') {
        // The server copy changed since this edit started (MT5 fill, or an edit on another device). Merge field by
        // field: your changes + the server's changes. Only fields BOTH changed go to the server's value; then your
        // whole copy is kept in db.conflicts (part of the full backup), so nothing is lost.
        const local = cur ?? t;
        const m = mergeTrade((await db.outbox.get(id))?.base, local, r.server);
        lost = m.lost;
        if (lost.length) await db.conflicts.add({ at: new Date().toISOString(), local, server: r.server });
        if (same(m.merged, r.server)) {
          await db.trades.put(r.server);
          await db.outbox.delete(id);
        } else {
          // Re-queue the merged trade on top of the server version; it is pushed in the next round below.
          await db.trades.put({ ...m.merged, updated_at: bump(r.server.updated_at) });
          await db.outbox.put({ id, base: r.server });
          again = true;
        }
      } else if (cur?.updated_at === t.updated_at) await db.outbox.delete(id);
      // Edited again mid-push → keep queued; the server now holds `t`, so that is the new base.
      else await db.outbox.put({ id, base: t });
    });
    if (lost.length) setStatus({ conflict: `${t.pair}: changed here and on the server at the same time (${lost.join(', ')}). The server's version of those was kept; your copy is included in your next full backup.` });
  }
  // Screenshots first (a synced week must never point at a missing picture on another device).
  for (const { id } of await db.imageOutbox.toArray()) {
    const img = await db.images.get(id);
    if (!img) { await db.imageOutbox.delete(id); continue; }
    if (!retry.ready(`image:${id}`)) { lastError = 'Screenshot upload failed: retrying later'; continue; }
    const r = await push(`/api/images/${id}?week=${img.week_id}`, img.blob, img.blob.type || 'application/octet-stream');
    if (r.kind === 'offline' || r.kind === 'auth') { setStatus({ state: r.kind, pending: await pendingCount() }); return; }
    if (r.kind === 'error') { retry.failed(`image:${id}`); lastError = `Screenshot upload failed (${r.message})`; continue; } // kept locally, retried with a growing delay
    retry.ok(`image:${id}`);
    await db.imageOutbox.delete(id);
  }
  const onError = (m: string) => { lastError = m; };
  if ((await pushDocs(CHALLENGES, onError)) === 'stop' || (await pushDocs(WEEKS, onError)) === 'stop' || (await pushDocs(MT5, onError)) === 'stop' || (await pushDocs(NOTES, onError)) === 'stop') return;
  // A network failure means offline; a server that answered with an error is shown as an error (not "offline").
  const step = (f: () => Promise<boolean>) => f().catch((e) => { if (e instanceof ServerError) lastError = e.message; return false; });
  pullAuthLost = false;
  const pulled = (await step(pull)) && (await step(() => pullDocs(WEEKS))) && (await step(() => pullDocs(CHALLENGES))) && (await step(() => pullDocs(MT5))) && (await step(() => pullDocs(NOTES)));
  // Alerts this device caused (e.g. a trade logged here) are seen here; your other devices show them as New.
  if (pulled) await markSeen(await db.notes.filter((n) => !n.read_at && n.device === deviceId()).toArray());
  setStatus({ state: lastError ? 'error' : pulled ? 'idle' : pullAuthLost ? 'auth' : 'offline', message: lastError, pending: await pendingCount() });
}

/** Fetch trades other clients changed since our cursor (server receive time). Returns false if unreachable. */
async function pull(): Promise<boolean> {
  // At most 50 pages per round, and stop if the cursor didn't move (like pullDocs): a stuck cursor must never loop
  // forever and burn the free daily request quota. Anything left is fetched in the next round.
  for (let pages = 0; pages < 50; pages++) {
    const since = (await db.meta.get('cursor'))?.value ?? '';
    const res = await fetch(`/api/trades?since=${encodeURIComponent(since)}`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (authLost(res)) { pullAuthLost = true; return false; }
    if (!res.ok) throw new ServerError(`Download failed (trades: server answered HTTP ${res.status})`);
    const { trades, cursor } = (await res.json()) as { trades: Trade[]; cursor: string; more: boolean };
    await db.transaction('rw', db.trades, db.outbox, db.meta, async () => {
      for (const s of trades) {
        if (acceptServer(await db.trades.get(s.id), s, !!(await db.outbox.get(s.id)))) await db.trades.put(s);
      }
      await db.meta.put({ key: 'cursor', value: cursor });
    });
    if (trades.length < 500 || cursor === since) return true;
  }
  return true;
}

/** Start background sync: now, on reconnect, on focus, and every 30 s. */
export function startSync() {
  tabs = new BroadcastChannel('tg-signout');
  tabs.onmessage = halt;
  void sync();
  addEventListener('online', () => void sync());
  addEventListener('focus', () => void sync());
  // Phone app brought back to the front: the timer may have been frozen in the background.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void sync(); });
  let tick = 0;
  // Every 30 s while visible, every 2 min hidden: each tab stays well under the free 100k requests/day (focus syncs at once).
  setInterval(() => { if (!document.hidden || ++tick % 4 === 0) void sync(); }, 30_000);
}
