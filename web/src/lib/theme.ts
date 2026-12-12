// Light/dark theme: cached in localStorage (first paint) and synced to every device via the server. Sets data-theme on <html>,
// which the CSS tokens read. Also repaints the picture-in-picture overlay window if one is open.
import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'tradegate.theme';
const listeners = new Set<() => void>();

function read(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; // light by default (approved)
  } catch {
    return 'light'; // storage blocked: still render
  }
}

let current: Theme = read();
const chosen = () => { try { return localStorage.getItem(KEY) != null; } catch { return false; } };
const docs = new Set<Document>([document]);
// The browser / Android status bar takes the page background (theme-color), so it matches light and dark.
const BAR = { light: '#f6f4ef', dark: '#0e1116' };
const paint = () => docs.forEach((d) => {
  d.documentElement.dataset.theme = current;
  d.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[current]);
});
paint();

function apply(t: Theme) {
  current = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* the server copy still syncs it */
  }
  paint();
  listeners.forEach((l) => l());
}

// Shared across devices via /api/settings/theme. A choice made offline stays "pending" and is sent next time instead of
// being overwritten by the server's older value.
const PENDING = 'tradegate.theme.pending';
const api = (init?: RequestInit) => fetch('/api/settings/theme', { redirect: 'manual', ...init });
const isJson = (r: Response) => r.ok && (r.headers.get('content-type') ?? '').includes('json');
async function upload(t: Theme) {
  try {
    if (isJson(await api({ method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: t }) }))) localStorage.removeItem(PENDING);
  } catch { /* offline: still pending */ }
}

let picks = 0; // bumped by every setTheme: a pull that started before a pick must not undo it

export function setTheme(t: Theme) {
  picks++;
  apply(t);
  try { localStorage.setItem(PENDING, '1'); } catch { /* ignore */ }
  void upload(t);
}

/** Picks up a theme chosen on another device (or sends this device's offline choice). */
export async function pullTheme() {
  try {
    if (localStorage.getItem(PENDING)) return void (await upload(current));
    const before = picks;
    const r = await api();
    if (!isJson(r)) return;
    const v = (await r.json()).value;
    if (picks !== before) return; // picked while the request was out: the pick wins
    // Nothing on the server yet: a choice saved on this device seeds it. A device still on the default must not, or it
    // would overwrite the dark mode you picked on another device when it happens to load first.
    if (v == null) return void (chosen() && (await upload(current)));
    if ((v === 'light' || v === 'dark') && v !== current) apply(v);
  } catch { /* offline: keep this device's theme */ }
}
void pullTheme();
document.addEventListener('visibilitychange', () => { if (!document.hidden) void pullTheme(); });

/** Keep an extra document (the PiP window) in sync with the theme. Returns an unregister function. */
export function trackDocument(d: Document) {
  docs.add(d);
  paint();
  return () => void docs.delete(d);
}

export const useTheme = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current);
