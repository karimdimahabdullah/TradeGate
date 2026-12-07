import type { Env } from '../../lib/env';
import { fromRow, type Row } from '../../lib/trade-row';

const PAGE = 500;
const PURGE_AFTER_MS = 30 * 86_400_000; // soft-deleted records are undoable for 30 days, then removed

// GET /api/trades?since=<synced_at cursor> — trades changed on the server since the cursor (incl. soft-deleted).
// >= re-sends the cursor row so a same-millisecond twin on a page edge is never skipped (client ignores equal versions).
export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const since = new URL(request.url).searchParams.get('since') ?? '';
  const { results } = await env.DB.prepare('SELECT * FROM trades WHERE synced_at >= ? ORDER BY synced_at LIMIT ?').bind(since, PAGE).all<Row & { synced_at: string }>();
  // Housekeeping piggybacks on routine sync calls (Pages Functions have no cron); no-ops when nothing is due.
  const cutoff = new Date(Date.now() - PURGE_AFTER_MS).toISOString();
  waitUntil(env.DB.batch([
    env.DB.prepare('DELETE FROM notion_sync WHERE trade_id IN (SELECT id FROM trades WHERE deleted_at IS NOT NULL AND deleted_at < ?)').bind(cutoff),
    env.DB.prepare('DELETE FROM trades WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM journal_weeks WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM challenges WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(cutoff),
  ]).catch(() => {}));
  return Response.json({ trades: results.map(fromRow), cursor: results.at(-1)?.synced_at ?? since });
};
