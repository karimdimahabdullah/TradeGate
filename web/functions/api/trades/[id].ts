import type { Env } from '../../lib/env';
import { loggedNote } from '../../../src/shared/notify';
import { drain, markPending } from '../../lib/notion';
import { noteStmts, readForTrade, wakeDevices } from '../../lib/push';
import { COLUMNS, fromRow, parseTrade, toRow, type Row } from '../../lib/trade-row';
import type { Trade } from '../../../src/lib/trade';

// Saves one trade from the browser's sync queue, then triggers the side effects: alerts and the Notion mirror.
// The UPSERT's WHERE is the conflict check: if the stored copy is newer, 0 rows change and we answer 409.
// synced_at = server time of this write; other devices pull changes by it (trades/index.ts).
const cols = [...COLUMNS, 'synced_at'];
const UPSERT = `INSERT INTO trades (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}
WHERE excluded.updated_at >= trades.updated_at AND (? IS NULL OR trades.updated_at <= ?)`;
// The last two ? = X-TG-Base: the server version the device's edit started from. If the server copy changed since
// then (e.g. the MT5 EA filled the entry while the phone was offline), the save is refused with 409 even when the
// device's clock is later, so the device merges field by field (src/lib/merge.ts) instead of overwriting MT5's data.
// No header (older app versions, backup restores) = plain last-write-wins as before.

// PUT /api/trades/:id — last-write-wins by updated_at; 409 + server copy when the server is newer.
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params, waitUntil }) => {
  let trade;
  try {
    trade = parseTrade(await request.json(), String(params.id));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const row = toRow(trade);
  // The state before this save, so loggedNote can tell "just logged now" from "was already logged".
  const prev = await env.DB.prepare('SELECT state FROM trades WHERE id = ?').bind(trade.id).first<{ state: Trade['state'] }>();
  const base = request.headers.get('X-TG-Base')?.slice(0, 40) || null;
  const res = await env.DB.prepare(UPSERT).bind(...COLUMNS.map((c) => row[c]), new Date().toISOString(), base, base).run();
  if (res.meta.changes === 0) {
    const server = await env.DB.prepare('SELECT * FROM trades WHERE id = ?').bind(trade.id).first<Row>();
    return Response.json({ error: 'server copy is newer', server: server && fromRow(server) }, { status: 409 });
  }
  // Alerts: logging a trade settles its open alerts, and tells your other devices (not this one).
  const device = request.headers.get('X-TG-Device')?.slice(0, 64) ?? null;
  const logged = loggedNote(prev, trade, new Date().toISOString(), device);
  if (logged) {
    await env.DB.batch([readForTrade(env, trade.id), ...noteStmts(env, [logged])]);
    waitUntil(wakeDevices(env, device, true).catch(() => 0));
  }
  // Notion mirror: queue logged/deleted trades and send them after responding (never blocks the save).
  if (env.NOTION_TOKEN && (trade.state === 'LOGGED' || trade.deleted_at)) {
    waitUntil(markPending(env, trade.id).then(() => drain(env, 3)).catch((e) => console.error("notion mirror failed", e)));
  }
  return Response.json({ ok: true });
};
