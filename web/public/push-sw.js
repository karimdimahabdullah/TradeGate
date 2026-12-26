// TradeGate alerts in the service worker (imported by the generated sw.js).
// Pushes carry no payload: fetch the latest alerts (Access cookie goes along) and show the ones not shown yet.
// Ids already shown, kept in the Cache API (a service worker has no localStorage). Only the last 200 are kept.
const SHOWN = '/__tg_alerts_shown';
const shownIds = async () => { const r = await (await caches.open('tg-alerts')).match(SHOWN); return r ? r.json() : []; };
const remember = async (ids) => (await caches.open('tg-alerts')).put(SHOWN, Response.json(ids.slice(-200)));

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let notes = [];
    try {
      const r = await fetch('/api/notifications?recent=1', { credentials: 'include', redirect: 'manual' });
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) notes = (await r.json()).notifications || [];
    } catch { /* offline or signed out: generic alert below */ }
    // Changing an icon? Give it a NEW file name (badge-v3.png…): phones keep cached copies of notification images.
    const opts = (n) => ({ body: n.body, tag: n.id, icon: '/icon-192.png', badge: '/badge-v2.png', data: { url: n.url }, timestamp: Date.parse(n.created_at) });
    if (!notes.length) return self.registration.showNotification('TradeGate', { body: 'You have a new alert: open TradeGate to see it.', tag: 'tg-generic', icon: '/icon-192.png', badge: '/badge-v2.png', data: { url: '/dashboard' } });
    const shown = await shownIds();
    const fresh = notes.filter((n) => !shown.includes(n.id)).reverse(); // oldest first
    // Chrome requires every push to show a notification (userVisibleOnly), or it may revoke the subscription.
    // Every push must show something: if all were shown already, refresh the newest quietly (same tag replaces it).
    const list = fresh.length ? fresh : [notes[0]];
    await Promise.all(list.map((n) => self.registration.showNotification(n.title, opts(n))));
    await remember([...shown, ...list.map((n) => n.id)]);
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/trades', self.location.origin).href;
  e.waitUntil((async () => {
    // Reuse an open TradeGate tab if there is one; otherwise open a new window.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((c) => new URL(c.url).origin === self.location.origin);
    if (w) { await w.focus(); return w.navigate(url); }
    return self.clients.openWindow(url);
  })());
});
