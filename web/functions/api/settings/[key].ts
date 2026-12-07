import { parseProfiles } from '../../../src/shared/prop';
import { DEFAULT_PAIRS, parsePairs } from '../../../src/shared/settings';
import type { Env } from '../../lib/env';

// Whitelisted settings keys → validator + default. Anything else is 404.
const KEYS: Record<string, { parse: (v: unknown) => unknown; fallback: unknown }> = {
  pairs: { parse: parsePairs, fallback: DEFAULT_PAIRS },
  prop_profiles: { parse: parseProfiles, fallback: [] },
};

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  const key = String(params.key);
  const def = KEYS[key];
  if (!def) return Response.json({ error: 'unknown setting' }, { status: 404 });
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return Response.json({ value: row ? JSON.parse(row.value) : def.fallback });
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
  await env.DB.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).bind(key, JSON.stringify(value), new Date().toISOString()).run();
  return Response.json({ value });
};
