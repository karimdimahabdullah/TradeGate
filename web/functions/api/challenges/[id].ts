import { parseChallenge, type Challenge } from '../../../src/shared/prop';
import type { Env } from '../../lib/env';

const MAX_BODY = 200_000;

export type Row = { id: string; doc: string; created_at: string; updated_at: string; deleted_at: string | null };
export const fromRow = (r: Row): Challenge => ({ ...JSON.parse(r.doc), id: r.id, created_at: r.created_at, updated_at: r.updated_at, deleted_at: r.deleted_at });

// PUT /api/challenges/:id — last-write-wins by updated_at; 409 + server copy when the server is newer.
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: 'challenge too large' }, { status: 413 });
  let c;
  try {
    c = parseChallenge(JSON.parse(raw), String(params.id));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const { id, created_at, updated_at, deleted_at, ...doc } = c;
  const res = await env.DB.prepare(
    `INSERT INTO challenges (id, doc, created_at, updated_at, deleted_at, synced_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, synced_at = excluded.synced_at
     WHERE excluded.updated_at >= challenges.updated_at`,
  ).bind(id, JSON.stringify(doc), created_at, updated_at, deleted_at, new Date().toISOString()).run();
  if (res.meta.changes === 0) {
    const server = await env.DB.prepare('SELECT id, doc, created_at, updated_at, deleted_at FROM challenges WHERE id = ?').bind(id).first<Row>();
    return Response.json({ error: 'server copy is newer', server: server && fromRow(server) }, { status: 409 });
  }
  return Response.json({ ok: true });
};
