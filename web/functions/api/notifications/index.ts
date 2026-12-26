import type { Env } from '../../lib/env';
import { NOTE_COLS, noteOf } from '../../lib/push';

// GET /api/notifications?since=<synced_at cursor> — alerts changed since the cursor (bell sync).
// GET /api/notifications?recent=1 — alerts from the last 10 minutes, newest first (the service worker shows them after a push).
// `recent` is capped at 5 so one wake-up never floods the phone. 10 minutes covers a push that arrives late.
// An unseen inactivity alert counts at any age: that push often reaches a phone hours late, and it must name the deadline.
// Only unseen ones: a later wake-up must not re-show an alert you already saw (or caused on this device).
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const q = new URL(request.url).searchParams;
  if (q.get('recent')) {
    const { results } = await env.DB.prepare(`SELECT ${NOTE_COLS} FROM notifications WHERE (created_at >= ? OR id LIKE 'idle:%') AND read_at IS NULL ORDER BY created_at DESC LIMIT 5`)
      .bind(new Date(Date.now() - 600_000).toISOString()).all<Parameters<typeof noteOf>[0]>();
    return Response.json({ notifications: results.map(noteOf) });
  }
  const since = q.get('since') ?? '';
  const { results } = await env.DB.prepare(`SELECT ${NOTE_COLS} FROM notifications WHERE synced_at >= ? ORDER BY synced_at LIMIT 500`)
    .bind(since).all<Parameters<typeof noteOf>[0] & { synced_at: string }>();
  return Response.json({ notifications: results.map(noteOf), cursor: results.at(-1)?.synced_at ?? since });
};
