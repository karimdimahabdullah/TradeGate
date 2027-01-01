// The browser database (IndexedDB via Dexie). The app reads and writes only here; sync.ts copies changes
// to and from the server in the background. Each synced table has an "outbox" twin listing the ids that
// still need uploading, so nothing is lost while offline. To inspect it: DevTools → Application → IndexedDB → tradegate.
import Dexie, { RangeSet, type EntityTable, type Table } from 'dexie';
import type { Week } from '../shared/journal';
import type { Challenge } from '../shared/prop';
import type { Mt5Doc } from '../shared/mt5';
import type { Note } from '../shared/notify';
import type { Trade } from './trade';

/** Local-first store: every write lands here before any network call. */
export const db = new Dexie('tradegate') as Dexie & {
  trades: EntityTable<Trade, 'id'>;
  // Trade ids whose latest local version is not yet on the server. `base` = the server version the queued edit started
  // from (sent as X-TG-Base; lets sync merge field by field when the server copy changed meanwhile, see merge.ts).
  // Not indexed, so no schema version bump is needed.
  outbox: EntityTable<{ id: string; base?: Trade }, 'id'>;
  conflicts: EntityTable<{ seq?: number; at: string; kind?: 'week' | 'challenge' | 'mt5' | 'note'; local: Trade | Week | Challenge | Mt5Doc | Note; server: Trade | Week | Challenge | Mt5Doc | Note }, 'seq'>; // versions that lost LWW
  meta: EntityTable<{ key: string; value: string }, 'key'>;
  weeks: EntityTable<Week, 'id'>;
  weekOutbox: EntityTable<{ id: string }, 'id'>;
  images: EntityTable<{ id: string; blob: Blob; week_id: string }, 'id'>; // screenshots added on this device or fetched for offline
  imageOutbox: EntityTable<{ id: string }, 'id'>;
  challenges: EntityTable<Challenge, 'id'>;
  challengeOutbox: EntityTable<{ id: string }, 'id'>;
  mt5: EntityTable<Mt5Doc, 'id'>; // positions imported from MT5 (Inbox + exit prefill)
  mt5Outbox: EntityTable<{ id: string }, 'id'>;
  notes: EntityTable<Note, 'id'>; // alerts (bell); an unread note marks its trade / Inbox row as New
  noteOutbox: EntityTable<{ id: string }, 'id'>;
};

// Schema history. Never edit an old version: add a new db.version(n) so existing browsers upgrade in place.
// The strings list the indexed fields (fields you can query by); other fields are stored but not indexed.
db.version(1).stores({
  trades: 'id, updated_at, state, [mode+logged_at]',
  outbox: 'id',
  conflicts: '++seq',
  meta: 'key',
});
db.version(2).stores({
  weeks: 'id, week_start',
  weekOutbox: 'id',
  images: 'id',
  imageOutbox: 'id',
});
db.version(3).stores({ challenges: 'id', challengeOutbox: 'id' });
db.version(4).stores({ mt5: 'id, trade_id, inbox', mt5Outbox: 'id' });
db.version(5).stores({ notes: 'id, trade_id, mt5_id, created_at', noteOutbox: 'id' });
db.version(6).stores({ mt5: 'id, trade_id, inbox, opened_at' }); // the promise badge reads only positions since a promise began

// A phone freezes background tabs. One frozen halfway through a transaction kept its lock, so the tab in front could neither load
// nor save a tick. So: cancel what is still running when this page freezes (`write` does it again), and re-read every list on waking.
const running = new Set<IDBTransaction>();
let cancelled = 0; // times a freeze cancelled something
db.use({
  stack: 'dbcore', name: 'release-on-freeze',
  create: (core) => ({
    ...core,
    transaction: (...args) => {
      const t = core.transaction(...args) as unknown as IDBTransaction;
      running.add(t);
      for (const end of ['complete', 'abort']) t.addEventListener(end, () => running.delete(t));
      return t as unknown as ReturnType<typeof core.transaction>;
    },
  }),
});
globalThis.document?.addEventListener('freeze', () => running.forEach((t) => { try { t.abort(); cancelled++; } catch { /* just finished */ } }));
globalThis.document?.addEventListener('resume', () => Dexie.on.storagemutated.fire({ all: new RangeSet(-Infinity, [[]]) }));

/** Saves in one all-or-nothing step. Cancelled because the page froze halfway: done again on waking, so nothing you typed is lost. */
export async function write<T>(tables: Table<any, any>[], save: () => Promise<T>): Promise<T> {
  const before = cancelled;
  try {
    return await db.transaction('rw', tables, save);
  } catch (e) {
    if (cancelled === before) throw e; // (Dexie reports a cancelled save as null, so the error itself can't tell)
    return db.transaction('rw', tables, save);
  }
}

// Ask the browser not to evict IndexedDB under storage pressure (unsynced trades live here).
void navigator.storage?.persist?.();
