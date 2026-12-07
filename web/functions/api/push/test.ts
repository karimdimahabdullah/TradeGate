import type { Env } from '../../lib/env';
import { noteStmts, wakeDevices } from '../../lib/push';

// POST /api/push/test — a test alert to every device with alerts on (Settings → Alerts).
export const onRequestPost: PagesFunction<Env> = async ({ env }) => {
  const now = new Date().toISOString();
  await env.DB.batch(noteStmts(env, [{ id: `test:${now}`, kind: 'test', title: 'TradeGate test alert', body: 'Alerts are working on this device.', url: '/trades', trade_id: null, mt5_id: null, created_at: now, updated_at: now, read_at: null, deleted_at: null }]));
  return Response.json({ ok: true, devices: await wakeDevices(env) });
};
