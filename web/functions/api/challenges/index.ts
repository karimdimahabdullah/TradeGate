import type { Env } from '../../lib/env';
import { fromRow, type Row } from './[id]';

// GET /api/challenges?since=<synced_at cursor> — challenges changed on the server since the cursor (incl. deleted).
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const since = new URL(request.url).searchParams.get('since') ?? '';
  const { results } = await env.DB.prepare(
    'SELECT id, doc, created_at, updated_at, deleted_at, synced_at FROM challenges WHERE synced_at >= ? ORDER BY synced_at LIMIT 100',
  ).bind(since).all<Row & { synced_at: string }>();
  return Response.json({ challenges: results.map(({ synced_at: _, ...r }) => fromRow(r)), cursor: results.at(-1)?.synced_at ?? since });
};
