import type { InboxState } from '../../../../src/shared/mt5';
import type { Env } from '../../../lib/env';
import { docOf } from './index';

const STATES: InboxState[] = ['open', 'pending', 'linked', 'logged', 'dismissed'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// PUT /api/import/mt5/:id — Inbox actions from the app (attach, log, dismiss). Only inbox + trade_id change; LWW by updated_at.
// The position data itself (prices, times) only ever comes from the EA via POST /api/import/mt5.
// LWW = last write wins: the UPDATE only applies if this copy is at least as new as the stored one, else 409.
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const id = String(params.id);
  let b: { inbox?: unknown; trade_id?: unknown; updated_at?: unknown };
  try { b = await request.json(); } catch { return Response.json({ error: 'body: JSON required' }, { status: 400 }); }
  if (!STATES.includes(b.inbox as InboxState)) return Response.json({ error: 'inbox: unknown state' }, { status: 400 });
  if (b.trade_id != null && (typeof b.trade_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(b.trade_id))) return Response.json({ error: 'trade_id: UUID or null' }, { status: 400 });
  if (typeof b.updated_at !== 'string' || !ISO.test(b.updated_at)) return Response.json({ error: 'updated_at: ISO UTC timestamp required' }, { status: 400 });
  const res = await env.DB.prepare('UPDATE mt5_positions SET inbox = ?, trade_id = ?, updated_at = ?, synced_at = ? WHERE id = ? AND ? >= updated_at')
    .bind(b.inbox, b.trade_id ?? null, b.updated_at, new Date().toISOString(), id, b.updated_at).run();
  if (res.meta.changes === 0) {
    const row = await env.DB.prepare('SELECT id, doc, trade_id, inbox, created_at, updated_at FROM mt5_positions WHERE id = ?').bind(id).first<Parameters<typeof docOf>[0]>();
    if (!row) return Response.json({ error: 'unknown position', code: 'gone' }, { status: 404 });
    return Response.json({ error: 'server copy is newer', server: docOf(row) }, { status: 409 });
  }
  return Response.json({ ok: true });
};
