import { DELETED_KEEP_MS, ORPHAN_IMAGE_KEEP_MS, SEEN_NOTE_KEEP_MS } from '../../../src/shared/settings';
import type { Env } from '../../lib/env';
import { warnIdle } from '../../lib/idle';
import { orphanImages } from '../../lib/orphans';
import { fromRow, type Row } from '../../lib/trade-row';

// The pull half of trade sync (the push half is trades/[id].ts). Also runs the daily clean-up of old deleted rows.
const PAGE = 500;

// GET /api/trades?since=<synced_at cursor> — trades changed on the server since the cursor (incl. soft-deleted).
// >= re-sends the cursor row so a same-millisecond twin on a page edge is never skipped (client ignores equal versions).
export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const since = new URL(request.url).searchParams.get('since') ?? '';
  const { results } = await env.DB.prepare('SELECT * FROM trades WHERE synced_at >= ? ORDER BY synced_at LIMIT ?').bind(since, PAGE).all<Row & { synced_at: string }>();
  // Housekeeping piggybacks on routine sync calls (Pages Functions have no cron); no-ops when nothing is due.
  const cutoff = new Date(Date.now() - DELETED_KEEP_MS).toISOString();
  waitUntil(purgeDaily(env, cutoff));
  waitUntil(warnIdle(env));
  return Response.json({ trades: results.map(fromRow), cursor: results.at(-1)?.synced_at ?? since });
};

// At most once a day: these DELETEs scan whole tables, and sync pulls every 15 s (D1 free tier: 5M rows read/day).
async function purgeDaily(env: Env, cutoff: string) {
  const now = Date.now();
  const due = await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('purge_last', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE CAST(settings.value AS INTEGER) < ?")
    .bind(String(now), new Date(now).toISOString(), now - 86_400_000).run();
  if (due.meta.changes === 0) return;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notion_sync WHERE trade_id IN (SELECT id FROM trades WHERE deleted_at IS NOT NULL AND deleted_at < ?)').bind(cutoff),
    env.DB.prepare('DELETE FROM trades WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM journal_weeks WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM challenges WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff),
    // seen alerts older than 90 days (the bell shows the latest 30; "New" marks only need unread ones)
    env.DB.prepare('DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?').bind(new Date(now - SEEN_NOTE_KEEP_MS).toISOString()),
  ]).catch((e) => console.error("daily purge failed", e)); // visible in Cloudflare Workers Logs
  await purgeOrphanImages(env, new Date(now - ORPHAN_IMAGE_KEEP_MS).toISOString()).catch((e) => console.error('screenshot purge failed', e));
}

// Screenshots older than 30 days that no journal week mentions (see lib/orphans.ts for the safety rules). The 30 days
// keep the restore window and never race an upload whose week hasn't synced yet. Weeks are read once, not per image,
// so this stays cheap on D1's daily row-read quota even after years of journaling.
async function purgeOrphanImages(env: Env, cutoff: string) {
  // A week deleted more than 30 days ago (past Undo) no longer keeps its screenshots, even though its record stays a year.
  const weeks = await env.DB.prepare('SELECT doc FROM journal_weeks WHERE deleted_at IS NULL OR deleted_at >= ?').bind(cutoff).all<{ doc: string }>();
  const old = await env.DB.prepare('SELECT id FROM images WHERE created_at < ?').bind(cutoff).all<{ id: string }>();
  const gone = orphanImages(old.results.map((r) => r.id), weeks.results.map((w) => w.doc));
  for (let i = 0; i < gone.length; i += 50) {
    await env.DB.batch(gone.slice(i, i + 50).map((id) => env.DB.prepare('DELETE FROM images WHERE id = ?').bind(id)));
  }
}
