import type { Env } from '../../lib/env';

// GET /api/images — how much space journal screenshots use (Settings → Data shows it and warns near the limit).
// Screenshots are stored in D1 itself (free plan: 500 MB per database), so this is the number that can grow.
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const row = await env.DB.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes FROM images').first<{ count: number; bytes: number }>();
  return Response.json({ count: row?.count ?? 0, bytes: row?.bytes ?? 0 });
};
