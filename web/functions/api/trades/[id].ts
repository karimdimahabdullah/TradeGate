import type { Env } from '../../lib/env';
import { COLUMNS, fromRow, parseTrade, toRow, type Row } from '../../lib/trade-row';

const cols = [...COLUMNS, 'synced_at'];
const UPSERT = `INSERT INTO trades (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}
WHERE excluded.updated_at >= trades.updated_at`;

// PUT /api/trades/:id — last-write-wins by updated_at; 409 + server copy when the server is newer.
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  let trade;
  try {
    trade = parseTrade(await request.json(), String(params.id));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const row = toRow(trade);
  const res = await env.DB.prepare(UPSERT).bind(...COLUMNS.map((c) => row[c]), new Date().toISOString()).run();
  if (res.meta.changes === 0) {
    const server = await env.DB.prepare('SELECT * FROM trades WHERE id = ?').bind(trade.id).first<Row>();
    return Response.json({ error: 'server copy is newer', server: server && fromRow(server) }, { status: 409 });
  }
  return Response.json({ ok: true });
};
