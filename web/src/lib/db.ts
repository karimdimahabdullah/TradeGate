import Dexie, { type EntityTable } from 'dexie';
import type { Week } from '../shared/journal';
import type { Challenge } from '../shared/prop';
import type { Trade } from './trade';

/** Local-first store: every write lands here before any network call. */
export const db = new Dexie('tradegate') as Dexie & {
  trades: EntityTable<Trade, 'id'>;
  outbox: EntityTable<{ id: string }, 'id'>; // trade ids whose latest local version is not yet on the server
  conflicts: EntityTable<{ seq?: number; at: string; kind?: 'week' | 'challenge'; local: Trade | Week | Challenge; server: Trade | Week | Challenge }, 'seq'>; // versions that lost LWW
  meta: EntityTable<{ key: string; value: string }, 'key'>;
  weeks: EntityTable<Week, 'id'>;
  weekOutbox: EntityTable<{ id: string }, 'id'>;
  images: EntityTable<{ id: string; blob: Blob; week_id: string }, 'id'>; // screenshots added on this device or fetched for offline
  imageOutbox: EntityTable<{ id: string }, 'id'>;
  challenges: EntityTable<Challenge, 'id'>;
  challengeOutbox: EntityTable<{ id: string }, 'id'>;
};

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

// Ask the browser not to evict IndexedDB under storage pressure (unsynced trades live here).
void navigator.storage?.persist?.();
