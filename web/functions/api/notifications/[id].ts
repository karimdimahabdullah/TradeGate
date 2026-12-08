import type { Env } from '../../lib/env';
import { NOTE_COLS, noteOf } from '../../lib/push';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// PUT /api/notifications/:id — seen / not seen from the app. Only read_at changes; LWW by updated_at.
// The alert text itself is written only by the server (lib/push.ts noteStmts), so the app can't edit it here.
// 0 rows changed means the stored copy is newer (409 + server copy) or the id doesn't exist (404).
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  let b: { read_at?: unknown; updated_at?: unknown };
  try { b = await request.json(); } catch { return Response.json({ error: 'body: JSON required' }, { status: 400 }); }
  if (b.read_at != null && (typeof b.read_at !== 'string' || !ISO.test(b.read_at))) return Response.json({ error: 'read_at: ISO UTC timestamp or null' }, { status: 400 });
  if (typeof b.updated_at !== 'string' || !ISO.test(b.updated_at)) return Response.json({ error: 'updated_at: ISO UTC timestamp required' }, { status: 400 });
  const id = String(params.id);
  const res = await env.DB.prepare('UPDATE notifications SET read_at = ?, updated_at = ?, synced_at = ? WHERE id = ? AND ? >= updated_at')
    .bind(b.read_at ?? null, b.updated_at, new Date().toISOString(), id, b.updated_at).run();
  if (res.meta.changes === 0) {
    const row = await env.DB.prepare(`SELECT ${NOTE_COLS} FROM notifications WHERE id = ?`).bind(id).first<Parameters<typeof noteOf>[0]>();
    if (!row) return Response.json({ error: 'unknown notification', code: 'gone' }, { status: 404 });
    return Response.json({ error: 'server copy is newer', server: noteOf(row) }, { status: 409 });
  }
  return Response.json({ ok: true });
};
