import type { Env } from '../../lib/env';
import { fromRow } from './[id]';

// GET /api/journal?since=<synced_at cursor> — weeks changed on the server since the cursor (incl. deleted).
// Same paging as challenges: 100 per call, the client repeats with the returned cursor until it gets none.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const since = new URL(request.url).searchParams.get('since') ?? '';
  const { results } = await env.DB.prepare(
    'SELECT id, number, week_start, doc, created_at, updated_at, deleted_at, synced_at FROM journal_weeks WHERE synced_at >= ? ORDER BY synced_at LIMIT 100',
  ).bind(since).all<Parameters<typeof fromRow>[0] & { synced_at: string }>();
  return Response.json({ weeks: results.map(({ synced_at: _, ...r }) => fromRow(r)), cursor: results.at(-1)?.synced_at ?? since });
};
