import Dexie, { type EntityTable } from 'dexie';
import type { Trade } from './trade';

/** Local-first store: every write lands here before any network call. */
export const db = new Dexie('tradegate') as Dexie & {
  trades: EntityTable<Trade, 'id'>;
  outbox: EntityTable<{ id: string }, 'id'>; // trade ids whose latest local version is not yet on the server
  conflicts: EntityTable<{ seq?: number; at: string; local: Trade; server: Trade }, 'seq'>; // local versions that lost LWW
  meta: EntityTable<{ key: string; value: string }, 'key'>;
};

db.version(1).stores({
  trades: 'id, updated_at, state, [mode+logged_at]',
  outbox: 'id',
  conflicts: '++seq',
  meta: 'key',
});

// Ask the browser not to evict IndexedDB under storage pressure (unsynced trades live here).
void navigator.storage?.persist?.();
