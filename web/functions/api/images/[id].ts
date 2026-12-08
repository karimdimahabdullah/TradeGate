// Screenshot storage. The browser picks a random UUID per picture and uploads the bytes; the image row is never
// changed afterwards, so the same id always means the same picture (safe to retry, safe to cache forever).
// `week` is the journal week the picture belongs to.
import { sniffImage } from '../../lib/image';
import type { Env } from '../../lib/env';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PUT /api/images/:id?week=<uuid> — raw image bytes. Idempotent (same id = same picture).
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const id = String(params.id);
  const week = new URL(request.url).searchParams.get('week');
  if (!UUID.test(id) || (week && !UUID.test(week))) return Response.json({ error: 'id: UUID required' }, { status: 400 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  let mime;
  try {
    mime = sniffImage(bytes);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  await env.DB.prepare('INSERT OR IGNORE INTO images (id, week_id, mime, bytes, size, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, week, mime, bytes, bytes.length, new Date().toISOString()).run();
  return Response.json({ ok: true, size: bytes.length });
};

// GET /api/images/:id — served with the sniffed type, no browser sniffing, cached forever (immutable ids).
export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  const id = String(params.id);
  if (!UUID.test(id)) return new Response('not found', { status: 404 });
  const row = await env.DB.prepare('SELECT mime, bytes FROM images WHERE id = ?').bind(id).first<{ mime: string; bytes: ArrayBuffer | number[] }>();
  if (!row) return new Response('not found', { status: 404 });
  return new Response(new Uint8Array(row.bytes as ArrayBuffer), {
    headers: {
      'content-type': row.mime,
      // nosniff + a CSP that allows nothing: even a crafted file can't run as a web page.
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  });
};
