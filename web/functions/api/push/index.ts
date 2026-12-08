// Push subscriptions: one row per browser that turned alerts on (push_subs table).
// `endpoint` is the browser's push address (from its push service); `device` is the app's own id for this device,
// used so the device that logged a trade isn't woken for its own action (see wakeDevices in lib/push.ts).
import type { Env } from '../../lib/env';

const DEVICE = /^[0-9a-f-]{36}$/i;
const validEndpoint = (v: unknown): v is string => {
  if (typeof v !== 'string' || v.length > 1000) return false;
  try { return new URL(v).protocol === 'https:'; } catch { return false; }
};

// GET /api/push — the server's public key (to subscribe) and whether push is set up.
export const onRequestGet: PagesFunction<Env> = async ({ env }) =>
  Response.json({ publicKey: env.VAPID_PUBLIC_KEY ?? null, enabled: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK) });

// POST /api/push { endpoint, device } — this device turned alerts on.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const b = (await request.json().catch(() => ({}))) as { endpoint?: unknown; device?: unknown };
  if (!validEndpoint(b.endpoint)) return Response.json({ error: 'endpoint: https URL required' }, { status: 400 });
  if (typeof b.device !== 'string' || !DEVICE.test(b.device)) return Response.json({ error: 'device: id required' }, { status: 400 });
  await env.DB.prepare('INSERT INTO push_subs (endpoint, device, created_at) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET device = excluded.device')
    .bind(b.endpoint, b.device, new Date().toISOString()).run();
  return Response.json({ ok: true });
};

// DELETE /api/push { endpoint } — this device turned alerts off.
export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const b = (await request.json().catch(() => ({}))) as { endpoint?: unknown };
  if (!validEndpoint(b.endpoint)) return Response.json({ error: 'endpoint: https URL required' }, { status: 400 });
  await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(b.endpoint).run();
  return Response.json({ ok: true });
};
