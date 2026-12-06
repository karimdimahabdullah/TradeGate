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
const docs = new Set<Document>([document]);
const paint = () => docs.forEach((d) => (d.documentElement.dataset.theme = current));
paint();

export function setTheme(t: Theme) {
  current = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* per-device convenience only */
  }
  paint();
  listeners.forEach((l) => l());
}

/** Keep an extra document (the PiP window) in sync with the theme. Returns an unregister function. */
export function trackDocument(d: Document) {
  docs.add(d);
  paint();
  return () => void docs.delete(d);
}

export const useTheme = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current);
