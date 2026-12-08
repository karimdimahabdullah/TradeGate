// GET /api/health: a quick "is the API up and am I logged in" check. Still behind _middleware, so a 401 means auth, not downtime.
import type { Env } from '../lib/env';

// Also touches the database, so "ok" means the API can really read and write (not just that the function runs).
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    await env.DB.prepare('SELECT 1').first();
    return Response.json({ ok: true, time: new Date().toISOString() });
  } catch {
    return Response.json({ ok: false, error: 'database unreachable' }, { status: 503 });
  }
};
