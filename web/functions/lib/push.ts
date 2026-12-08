// Alerts on the server: store notes (bell, synced) and wake every subscribed device with a Web Push.
// Pushes carry no payload (so no message encryption): the service worker fetches the unread notes and shows them.
// Callers: the notifications, trades and MT5 import endpoints. The receiving side is public/push-sw.js.
import type { Note } from '../../src/shared/notify';
import type { Env } from './env';

// Base64 in the URL-safe form JWTs need: + → -, / → _, no = padding.
const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b instanceof Uint8Array ? b : new Uint8Array(b);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** VAPID JWT (ES256) for one push service, signed with the private key JWK (Pages secret VAPID_PRIVATE_JWK). */
// The token proves to the push service (Google, Mozilla, Apple) that the push comes from us. It is valid 12 hours;
// the spec allows at most 24. `aud` must be the push service's origin, not ours.
export async function vapidJwt(endpoint: string, privateJwk: string, now = Date.now()): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', JSON.parse(privateJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const unsigned = `${b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://tradegate.cc.cd' }))}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned)); // raw r||s = JWS format
  return `${unsigned}.${b64url(sig)}`;
}

// TTL 86400: the push service keeps the wake-up for up to a day if the phone is offline.
export async function pushRequest(endpoint: string, privateJwk: string, publicKey: string): Promise<Request> {
  return new Request(endpoint, {
    method: 'POST', body: '',
    headers: { Authorization: `vapid t=${await vapidJwt(endpoint, privateJwk)}, k=${publicKey}`, TTL: '86400', Urgency: 'high' },
  });
}

export const NOTE_COLS = 'id, doc, trade_id, read_at, created_at, updated_at, synced_at';
type NoteRow = { id: string; doc: string; read_at: string | null; updated_at: string };
export const noteOf = (r: NoteRow): Note => ({ ...JSON.parse(r.doc), id: r.id, read_at: r.read_at, updated_at: r.updated_at });

/** Insert statements for new notes; an existing id is left alone (resends and repeats never duplicate or re-alert). */
export const noteStmts = (env: Env, notes: Note[]) => notes.map((n) => {
  const { id, read_at, updated_at, ...doc } = n;
  return env.DB.prepare(`INSERT OR IGNORE INTO notifications (${NOTE_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, JSON.stringify(doc), n.trade_id, read_at, n.created_at, updated_at, new Date().toISOString());
});

/** A trade was logged: its open alerts ("closed in MT5: log it") are done. */
export const readForTrade = (env: Env, tradeId: string) => {
  const now = new Date().toISOString();
  return env.DB.prepare('UPDATE notifications SET read_at = ?, updated_at = ?, synced_at = ? WHERE trade_id = ? AND read_at IS NULL').bind(now, now, now, tradeId);
};

/**
 * Wakes every subscribed device except `exceptDevice` (the one that caused it). Expired subscriptions are removed.
 * `throttle`: at most one wake per 15 s (bulk "Log all" sends hundreds of saves; MT5 alerts are never throttled).
 */
export async function wakeDevices(env: Env, exceptDevice: string | null = null, throttle = false): Promise<number> {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) return 0;
  if (throttle) {
    // The 15 s gate lives in D1 (settings 'push_last') because each request may run on a different worker.
    // The UPDATE only happens if the last wake is older than 15 s; 0 changed rows = too soon, skip.
    const now = Date.now();
    const res = await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('push_last', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE CAST(settings.value AS INTEGER) < ?")
      .bind(String(now), new Date(now).toISOString(), now - 15_000).run();
    if (res.meta.changes === 0) return 0;
  }
  const { results } = await env.DB.prepare('SELECT endpoint FROM push_subs WHERE device IS NOT ?').bind(exceptDevice).all<{ endpoint: string }>();
  let sent = 0;
  await Promise.all(results.map(async ({ endpoint }) => {
    try {
      const res = await fetch(await pushRequest(endpoint, env.VAPID_PRIVATE_JWK!, env.VAPID_PUBLIC_KEY!));
      // 404/410 = the browser unsubscribed or the app was uninstalled; that endpoint will never work again.
      if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(endpoint).run();
      else if (res.ok) sent++;
    } catch { /* push service unreachable: the bell still has it */ }
  }));
  return sent;
}
