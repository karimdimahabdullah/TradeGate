import type { Env } from '../../lib/env';

// GET /api/import/status — owner only: is MT5 import switched on, and when did the EA last send something?
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const row = await env.DB.prepare('SELECT MAX(synced_at) AS last, COUNT(*) AS n FROM mt5_positions').first<{ last: string | null; n: number }>();
  return Response.json({ enabled: !!env.ACCESS_SERVICE_CLIENT_ID, last: row?.last ?? null, positions: row?.n ?? 0 });
};
