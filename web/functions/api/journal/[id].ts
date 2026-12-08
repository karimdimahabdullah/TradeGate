// Saves one journal week sent by the browser's sync. The week's text lives as JSON in `doc`; pictures are
// uploaded separately to /api/images. Also exports the row converter used by journal/index.ts.
import { parseWeek } from '../../../src/shared/journal';
import type { Env } from '../../lib/env';

const MAX_BODY = 1_000_000; // text only (screenshots are separate), far above a long week of writing

type Row = { id: string; number: number; week_start: string; doc: string; created_at: string; updated_at: string; deleted_at: string | null };
export const fromRow = (r: Row) => ({ ...r, doc: JSON.parse(r.doc) });

// PUT /api/journal/:id — last-write-wins by updated_at; 409 + server copy when the server is newer.
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: 'journal week too large' }, { status: 413 });
  let w;
  try {
    w = parseWeek(JSON.parse(raw), String(params.id));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const res = await env.DB.prepare(
    `INSERT INTO journal_weeks (id, number, week_start, doc, created_at, updated_at, deleted_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET number = excluded.number, week_start = excluded.week_start, doc = excluded.doc,
       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, synced_at = excluded.synced_at
     WHERE excluded.updated_at >= journal_weeks.updated_at`,
  ).bind(w.id, w.number, w.week_start, JSON.stringify(w.doc), w.created_at, w.updated_at, w.deleted_at, new Date().toISOString()).run();
  if (res.meta.changes === 0) {
    const server = await env.DB.prepare('SELECT id, number, week_start, doc, created_at, updated_at, deleted_at FROM journal_weeks WHERE id = ?').bind(w.id).first<Row>();
    return Response.json({ error: 'server copy is newer', server: server && fromRow(server) }, { status: 409 });
  }
  return Response.json({ ok: true });
};
