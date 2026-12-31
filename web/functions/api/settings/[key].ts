import { parseProfiles } from '../../../src/shared/prop';
import { DEFAULT_PAIRS, DEFAULT_TAGS, parseOverlayDraft, parsePairs, parseTags, parseTheme } from '../../../src/shared/settings';
import { blockedPair, title } from '../../../src/shared/pledge';
import type { Env } from '../../lib/env';
import { readPromises } from '../promises';

// GET/PUT /api/settings/:key — small app settings shared by all devices (pair list, custom prop profiles).
// The settings table also holds server-only rows (notion, push_last, purge_last, idle_last, mt5_account_*); the whitelist
// keeps the app from reading or overwriting those.
// Whitelisted settings keys → validator + default. Anything else is 404.
const KEYS: Record<string, { parse: (v: unknown) => unknown; fallback: unknown }> = {
  pairs: { parse: parsePairs, fallback: DEFAULT_PAIRS },
  tags: { parse: parseTags, fallback: DEFAULT_TAGS },
  prop_profiles: { parse: parseProfiles, fallback: [] },
  theme: { parse: parseTheme, fallback: null }, // null = never chosen: the first device to load seeds it with its own choice
  overlay_draft: { parse: parseOverlayDraft, fallback: null },
};

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  const key = String(params.key);
  const def = KEYS[key];
  if (!def) return Response.json({ error: 'unknown setting' }, { status: 404 });
  const row = await env.DB.prepare('SELECT value, updated_at FROM settings WHERE key = ?').bind(key).first<{ value: string; updated_at: string }>();
  // updated_at lets a device tell whether its offline choice is older than another device's (theme).
  return Response.json({ value: row ? JSON.parse(row.value) : def.fallback, updated_at: row?.updated_at ?? null });
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const key = String(params.key);
  const def = KEYS[key];
  if (!def) return Response.json({ error: 'unknown setting' }, { status: 404 });
  let value: unknown;
  try {
    value = def.parse(((await request.json()) as { value?: unknown }).value);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const now = new Date().toISOString();
  // A pairs promise: no other pair can be added while it runs. Pairs already in the list, and removing, stay fine.
  if (key === 'pairs') {
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'pairs'").first<{ value: string }>();
    const had: string[] = row ? JSON.parse(row.value) : DEFAULT_PAIRS;
    const promises = await readPromises(env);
    for (const pair of value as string[]) {
      const by = had.includes(pair) ? null : blockedPair(promises, pair, 'LIVE', now);
      if (by) return Response.json({ error: `pairs: ${pair} can't be added. It goes against your probabilistic target: ${title(by.doc)}, until ${by.ends_at.slice(0, 10)}.` }, { status: 400 });
    }
  }
  // Drafts are ordered by the server's clock, not each device's (a phone running fast must not hide newer typing).
  if (key === 'overlay_draft' && value) (value as { updated_at: string }).updated_at = now;
  await env.DB.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).bind(key, JSON.stringify(value), now).run();
  return Response.json({ value });
};
