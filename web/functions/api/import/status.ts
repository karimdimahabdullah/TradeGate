import type { Env } from '../../lib/env';

// GET /api/import/status — owner only: is MT5 import switched on, and when did the EA last send something?
// `enabled` only means the service token secret is set. If `last` is old, the EA is not running or can't reach the site.
// Heartbeats update only the balance rows (`accounts[].at`), not `last`.
// COUNT(*) reads every position, so only Settings asks for it (?count=1); the minute polls skip it (D1 read quota).
export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const withCount = new URL(request.url).searchParams.has('count');
  const [row, acc] = await Promise.all([
    env.DB.prepare(withCount ? 'SELECT MAX(synced_at) AS last, COUNT(*) AS n FROM mt5_positions' : 'SELECT MAX(synced_at) AS last, 0 AS n FROM mt5_positions').first<{ last: string | null; n: number }>(),
    env.DB.prepare("SELECT value FROM settings WHERE key LIKE 'mt5_account_%'").all<{ value: string }>(),
  ]);
  const accounts = acc.results.map((r) => JSON.parse(r.value) as { login: string; balance: number; equity: number | null; at: string });
  return Response.json({ enabled: !!env.ACCESS_SERVICE_CLIENT_ID, last: row?.last ?? null, positions: row?.n ?? 0, accounts });
};
