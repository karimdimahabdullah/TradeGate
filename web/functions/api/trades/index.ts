import type { Env } from '../../lib/env';
import { fromRow, type Row } from '../../lib/trade-row';

const PAGE = 500;

// GET /api/trades?since=<synced_at cursor> — trades changed on the server since the cursor (incl. soft-deleted).
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const since = new URL(request.url).searchParams.get('since') ?? '';
  const { results } = await env.DB.prepare('SELECT * FROM trades WHERE synced_at > ? ORDER BY synced_at LIMIT ?').bind(since, PAGE).all<Row & { synced_at: string }>();
  return Response.json({ trades: results.map(fromRow), cursor: results.at(-1)?.synced_at ?? since });
};
