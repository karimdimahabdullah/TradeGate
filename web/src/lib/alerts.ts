// Alerts on this device: Web Push subscription (Settings → Alerts). The bell and "New" marks work without it.
// Flow: get the server's public key → browser permission → subscribe with the browser's push service →
// POST the endpoint to /api/push. The server then wakes this device; public/push-sw.js shows the alert.
// redirect: 'manual' everywhere: if the Cloudflare Access login has expired, the call fails instead of
// silently fetching the login page as if it were data.
import { deviceId } from './sync';

export type AlertState = 'unsupported' | 'blocked' | 'off' | 'on' | 'not-set-up';
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// The VAPID public key arrives as base64url text; subscribe() needs the raw bytes.
const key = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (body: unknown) => ({ method: 'POST', redirect: 'manual' as const, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function alertState(): Promise<AlertState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
}

/** Asks permission, subscribes this device and registers it with TradeGate. Returns the new state or an error message. */
export async function enableAlerts(): Promise<AlertState | string> {
  if (!supported()) return 'unsupported';
  const cfg = await fetch('/api/push', { redirect: 'manual' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { publicKey: string | null; enabled: boolean } | null;
  if (!cfg) return 'Could not reach TradeGate: check your connection and sign-in.';
  if (!cfg.enabled || !cfg.publicKey) return 'not-set-up';
  if ((await Notification.requestPermission()) !== 'granted') return 'blocked';
  const reg = await navigator.serviceWorker.ready;
  let sub: PushSubscription;
  try {
    sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(cfg.publicKey) });
  } catch (e) {
    // Brave ships with Google's push service off: every site's subscribe fails with "push service error".
    if (/push service/i.test((e as Error).message) && (navigator as { brave?: unknown }).brave) {
      return 'Brave has push messaging switched off. Open brave://settings/privacy, turn on "Use Google services for push messaging", click Relaunch, then try again.';
    }
    return `The browser refused the alert subscription (${(e as Error).message}).`;
  }
  const r = await fetch('/api/push', json({ endpoint: sub.endpoint, device: deviceId() })).catch(() => null);
  return r?.ok ? 'on' : 'Subscribed, but TradeGate did not save it: try again.';
}

export async function disableAlerts(): Promise<AlertState> {
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) {
    await fetch('/api/push', { ...json({ endpoint: sub.endpoint }), method: 'DELETE' }).catch(() => null);
    await sub.unsubscribe();
  }
  return 'off';
}

/**
 * Called at every app start: if this device has alerts on, send its subscription to the server again (the save is an
 * upsert, so repeating it is harmless). Heals the case where the server dropped it (push service said 404/410) or the
 * browser rotated it, which would otherwise leave Settings saying "on" while no alerts arrive.
 * shortcut: no `pushsubscriptionchange` handler in the service worker (Chromium rarely fires it); a rotated
 * subscription is re-sent the next time the app opens. Upgrade if alerts ever stop while the app stays closed for days.
 */
export async function refreshAlerts() {
  if (!supported() || Notification.permission !== 'granted') return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) await fetch('/api/push', json({ endpoint: sub.endpoint, device: deviceId() })).catch(() => null);
}

export const testAlert = () => fetch('/api/push/test', json({})).then((r) => (r.ok ? r.json() as Promise<{ devices: number }> : null)).catch(() => null);
