// Export (CSV/JSON), full backup (trades + journal + screenshots) and safe restore.
// Restore merges: a record is applied only if it is newer than the copy already here, so an old backup
// can never overwrite recent work; the server's last-write-wins then reconciles across devices.
import type { Table } from 'dexie';
import { parseTrade } from '../../functions/lib/trade-row';
import { sniffImage } from '../../functions/lib/image';
import { imageIdsOf, parseWeek, type Week } from '../shared/journal';
import { parseChallenge, parseProfiles, type Challenge, type Profile } from '../shared/prop';
import { parseMt5Doc, type Mt5Doc } from '../shared/mt5';
import { ruleNo } from '../shared/ruleset';
import { plainText } from './richtext';
import { CLEARED_BEFORE, DEFAULT_TAGS, DELETED_KEEP_MS, parsePairs, parseTags, SEEN_NOTE_KEEP_MS, type Tags } from '../shared/settings';
import { db } from './db';
import { loggedInOrder } from './metrics';
import { saveProfiles, saveTags } from './settings';
import { sync } from './sync';
import type { Trade } from './trade';

export const BACKUP_FORMAT = 'tradegate-backup';

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: 1;
  created_at: string;
  pairs: string[];
  profiles?: Profile[]; // your custom prop-firm profiles (added 2026-12-15)
  trades: Trade[];
  weeks: Week[];
  challenges?: Challenge[]; // added with prop tracking; older backups have none
  mt5?: Mt5Doc[]; // MT5 positions with your Inbox choices, and tag lists (added 2026-12-26)
  tags?: Tags;
  images: { id: string; data: string }[]; // base64 bytes
  // Your versions that lost a sync conflict (db.conflicts), kept for reference only: restore does not apply them.
  conflicts?: unknown[];
}

export const isNewer = (local: { updated_at: string } | undefined, incoming: { updated_at: string }) =>
  !local || incoming.updated_at > local.updated_at;

// CSV export.
const COLS = ['id', 'mode', 'block', 'pair', 'direction', 'opened_at', 'closed_at', 'entry_price', 'sl', 'tp', 'exit_price', 'risk_pct', 'result_r',
  'pnl', 'exit_reason', 'rules_followed', 'broken_rules', 'rules_version', 'notes', 'screenshot_url', 'logged_at', 'setup', 'mood', 'mistakes'] as const;

function cell(v: unknown, text: boolean): string {
  if (v == null) return '';
  let s = String(v);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard (text columns only)
  return /[",\r\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Logged, non-deleted trades (both modes, labelled) with their 20-trade block number. */
export function tradesToCsv(trades: Trade[]): string {
  const block = new Map<string, number>();
  for (const mode of ['LIVE', 'BACKTEST']) {
    loggedInOrder(trades.filter((t) => t.mode === mode)).forEach((t, i) => block.set(t.id, Math.floor(i / 20) + 1));
  }
  const rows = loggedInOrder(trades).map((t) => [
    t.id, t.mode, block.get(t.id), cell(t.pair, true), t.direction, t.opened_at, t.closed_at, t.entry_price, t.sl, t.tp, t.exit_price, t.risk_pct,
    t.result_r, t.pnl, cell(t.exit_reason, true), t.broken_rules.length ? 'no' : 'yes', cell(t.broken_rules.map(ruleNo).join(';'), true), t.rules_version,
    cell(t.notes && plainText(t.notes), true), cell(t.screenshot_url, true), t.logged_at, cell(t.setup, true), cell(t.mood, true), cell(t.mistakes?.join(';'), true),
  // Columns 3, 14, 16, 18, 19, 21–23 (pair, exit_reason, broken_rules, notes, screenshot_url, tags) were already escaped by cell(…, true) above.
  ].map((v, i) => (typeof v === 'string' && [3, 14, 16, 18, 19, 21, 22, 23].includes(i) ? v : cell(v, false))).join(','));
  return [COLS.join(','), ...rows].join('\r\n') + '\r\n';
}

// Backup file validation: every record goes through the same checks the server uses, so a bad file fails here.
function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function parseBackup(text: string) {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not a TradeGate backup (not valid JSON).');
  }
  if (!raw || raw.format !== BACKUP_FORMAT || raw.version !== 1) throw new Error('This file is not a TradeGate backup.');
  const list = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as unknown[]) : []);
  const trades = list('trades').map((x, i) => {
    try { return parseTrade(x, String((x as Trade)?.id)); } catch (e) { throw new Error(`trade ${i + 1}: ${(e as Error).message}`); }
  });
  const weeks = list('weeks').map((x, i) => {
    try { return parseWeek(x, String((x as Week)?.id)); } catch (e) { throw new Error(`journal week ${i + 1}: ${(e as Error).message}`); }
  });
  const challenges = list('challenges').map((x, i) => {
    try { return parseChallenge(x, String((x as Challenge)?.id)); } catch (e) { throw new Error(`prop challenge ${i + 1}: ${(e as Error).message}`); }
  });
  const mt5 = list('mt5').map((x, i) => {
    try { return parseMt5Doc(x, String((x as Mt5Doc)?.id)); } catch (e) { throw new Error(`MT5 position ${i + 1}: ${(e as Error).message}`); }
  });
  const images = list('images').map((x, i) => {
    const o = x as { id?: unknown; data?: unknown };
    try {
      if (typeof o.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(o.id) || typeof o.data !== 'string') throw new Error('id and data required');
      const bytes = b64ToBytes(o.data);
      return { id: o.id, bytes, mime: sniffImage(bytes) };
    } catch (e) {
      throw new Error(`screenshot ${i + 1}: ${(e as Error).message}`);
    }
  });
  const pairs = Array.isArray(raw.pairs) && raw.pairs.length ? parsePairs(raw.pairs) : null;
  const profiles = Array.isArray(raw.profiles) ? parseProfiles(raw.profiles) : null;
  const tags = raw.tags ? parseTags(raw.tags) : null;
  return { trades, weeks, challenges, mt5, images, pairs, profiles, tags, created_at: String(raw.created_at ?? '') };
}

// Browser I/O.
export function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const stamp = () => new Date().toISOString().slice(0, 10);

async function toB64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  // In 32 KB chunks: spreading a whole multi-MB image into fromCharCode overflows the call stack.
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function exportCsv() {
  download(`tradegate-trades-${stamp()}.csv`, new Blob([tradesToCsv(await db.trades.toArray())], { type: 'text/csv' }));
}

export async function exportJson() {
  download(`tradegate-trades-${stamp()}.json`, new Blob([JSON.stringify(loggedInOrder(await db.trades.toArray()), null, 2)], { type: 'application/json' }));
}

/** Full backup file. Screenshots not on this device are fetched from the server; returns how many could not be included. */
export async function downloadBackup(): Promise<{ trades: number; weeks: number; images: number; missing: number }> {
  const [trades, weeks, challenges, pairsRow, profilesRow, conflicts, mt5, tagsRow] = await Promise.all([db.trades.toArray(), db.weeks.toArray(), db.challenges.toArray(), db.meta.get('settings:pairs'), db.meta.get('settings:prop_profiles'), db.conflicts.toArray(), db.mt5.toArray(), db.meta.get('settings:tags')]);
  const ids = [...new Set(weeks.flatMap((w) => imageIdsOf(w.doc)))];
  const images: Backup['images'] = [];
  let missing = 0;
  for (const id of ids) {
    const local = await db.images.get(id);
    const blob = local?.blob ?? (await fetch(`/api/images/${id}`).then((r) => (r.ok ? r.blob() : null)).catch(() => null));
    if (blob) images.push({ id, data: await toB64(blob) }); else missing++;
  }
  const backup: Backup = {
    format: BACKUP_FORMAT, version: 1, created_at: new Date().toISOString(),
    pairs: pairsRow ? JSON.parse(pairsRow.value) : [], profiles: profilesRow ? JSON.parse(profilesRow.value) : [], trades, weeks, challenges, mt5, images, conflicts,
    ...(tagsRow && { tags: JSON.parse(tagsRow.value) as Tags }),
  };
  // Assembled from parts, screenshots last and one part each: years of screenshots never become one giant string
  // (browsers cap a string at about 512 MB). The file is the same JSON as before.
  const { images: _imgs, ...rest } = backup;
  const head = JSON.stringify(rest);
  const parts = [head.slice(0, -1), ',"images":[', ...images.map((im, i) => (i ? ',' : '') + JSON.stringify(im)), ']}'];
  download(`tradegate-backup-${stamp()}.json`, new Blob(parts, { type: 'application/json' }));
  await db.meta.put({ key: 'lastBackupAt', value: backup.created_at });
  return { trades: trades.length, weeks: weeks.length, images: images.length, missing };
}

/**
 * The MT5 position to store when restoring `d` over `local` (null = keep local). Your own choice in the backup beats a copy MT5
 * merely sent again (still pending), however new that is: otherwise dismissed and logged trades return to the Inbox.
 */
export function restoredMt5(local: Mt5Doc | undefined, d: Mt5Doc, now: string): Mt5Doc | null {
  if (local?.inbox === 'pending' && !local.trade_id && (d.trade_id || d.inbox === 'dismissed' || d.inbox === 'logged')) {
    const after = new Date(Date.parse(local.updated_at) + 1).toISOString();
    return { ...local, inbox: d.inbox === 'open' ? 'linked' : d.inbox, trade_id: d.trade_id, updated_at: now > after ? now : after };
  }
  return isNewer(local, d) ? d : null;
}

/** Merges a backup into this device (newer-only) and queues it for the server. */
export async function restoreBackup(file: File) {
  const b = parseBackup(await file.text());
  const count = { trades: 0, weeks: 0, challenges: 0, images: 0, skipped: 0 };
  await db.transaction('rw', [db.trades, db.outbox, db.weeks, db.weekOutbox, db.challenges, db.challengeOutbox, db.mt5, db.mt5Outbox, db.images, db.imageOutbox], async () => {
    for (const t of b.trades) {
      if (!isNewer(await db.trades.get(t.id), t)) { count.skipped++; continue; }
      await db.trades.put(t);
      await db.outbox.put({ id: t.id });
      count.trades++;
    }
    for (const w of b.weeks) {
      if (!isNewer(await db.weeks.get(w.id), w)) { count.skipped++; continue; }
      await db.weeks.put(w);
      await db.weekOutbox.put({ id: w.id });
      count.weeks++;
    }
    for (const c of b.challenges) {
      if (!isNewer(await db.challenges.get(c.id), c)) { count.skipped++; continue; }
      await db.challenges.put(c);
      await db.challengeOutbox.put({ id: c.id });
      count.challenges++;
    }
    for (const d of b.mt5) {
      const put = restoredMt5(await db.mt5.get(d.id), d, new Date().toISOString());
      if (!put) continue;
      await db.mt5.put(put);
      await db.mt5Outbox.put({ id: d.id });
    }
    for (const img of b.images) {
      if (await db.images.get(img.id)) continue;
      await db.images.put({ id: img.id, blob: new Blob([img.bytes as Uint8Array<ArrayBuffer>], { type: img.mime }), week_id: '' });
      await db.imageOutbox.put({ id: img.id }); // server ignores ids it already has
      count.images++;
    }
  });
  // Profiles come back only where this device has none, so an old backup never overwrites newer ones. The pair list is never
  // restored: backups hold whatever the default was that day, and would bring back pairs you stopped trading.
  const local = async (k: string) => (await db.meta.get(`settings:${k}`))?.value;
  if (b.profiles?.length) { const v = await local('prop_profiles'); if (!v || v === '[]') await saveProfiles(b.profiles).catch(() => {}); }
  if (b.tags) { const v = await local('tags'); if (!v || v === JSON.stringify(DEFAULT_TAGS)) await saveTags(b.tags).catch(() => {}); }
  void sync();
  return count;
}

/** A seen alert older than 90 days: the bell only shows the latest 30, and "New" marks need unread ones only. */
export const isOldSeenNote = (n: { read_at: string | null; created_at: string }, now: number) =>
  !!n.read_at && n.created_at < new Date(now - SEEN_NOTE_KEEP_MS).toISOString();
/**
 * Deleted records stay a year here as on the server: hidden after RESTORE_DAYS, but restoring an old backup must still see
 * that they were deleted, or it brings them back only for the server to refuse them.
 * Rows still waiting in an outbox are kept, so a delete that hasn't reached the server yet is not lost.
 * Seen alerts older than 90 days are removed too (unseen ones are always kept), and so is anything cleared before CLEARED_BEFORE.
 */
export async function purgeLocal(now = Date.now()) {
  const cutoff = new Date(now - DELETED_KEEP_MS).toISOString();
  const deletedLongAgo = (x: { deleted_at: string | null }) => !!x.deleted_at && x.deleted_at < cutoff;
  const gone = (x: { deleted_at: string | null }) => !!x.deleted_at && (x.deleted_at < cutoff || x.deleted_at < CLEARED_BEFORE);
  // Read-only scan first, so startup never waits on a write lock when nothing is old enough (the usual case).
  const purge = async <T extends { id: string }>(table: Table<T, string, any>, outbox: Table<{ id: string }, string, any>, old: (r: T) => boolean) => {
    const ids = (await table.filter(old).primaryKeys()) as string[];
    if (!ids.length) return;
    await db.transaction('rw', table, outbox, async () => {
      const queued = new Set((await outbox.bulkGet(ids)).filter(Boolean).map((r) => r!.id));
      await table.bulkDelete(ids.filter((id) => !queued.has(id)));
    });
  };
  await purge(db.trades, db.outbox, gone);
  await purge(db.weeks, db.weekOutbox, gone);
  await purge(db.challenges, db.challengeOutbox, deletedLongAgo);
  await purge(db.notes, db.noteOutbox, (n) => isOldSeenNote(n, now) || n.created_at < CLEARED_BEFORE); // a "seen" not yet sent to the server is kept
}
