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
const paint = () => {
  docs.forEach((d) => (d.documentElement.dataset.theme = current)); // no theme-color: the browser bar keeps its default
  document.querySelector('link[rel="icon"]')?.setAttribute('href', current === 'dark' ? '/favicon-dark.svg' : '/favicon.svg');
};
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

// Shared across devices via /api/settings/theme. A choice made offline stays "pending" (holding when it was made) and is
// sent next time, unless another device chose after it: then the newer server value wins.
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
  try { localStorage.setItem(PENDING, new Date().toISOString()); } catch { /* ignore */ }
  void upload(t);
}

/** Picks up a theme chosen on another device (or sends this device's offline choice). */
export async function pullTheme() {
  try {
    const pending = localStorage.getItem(PENDING);
    const before = picks;
    const r = await api();
    if (!isJson(r)) return;
    const { value: v, updated_at: at } = (await r.json()) as { value: unknown; updated_at?: string | null };
    if (picks !== before) return; // picked while the request was out: the pick wins
    if (pending) {
      // shortcut: compares this device's clock with the server's; fine unless the phone clock is off by more than the
      // gap between two picks. The old '1' marker sorts before any date, so the server wins over it.
      if (!at || pending > at) return void (await upload(current));
      localStorage.removeItem(PENDING); // another device chose after this offline pick: take theirs below
    }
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
