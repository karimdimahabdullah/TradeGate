// Promises: list and add. There is deliberately no route to change or delete one before it ends.
import { clash, endFor, isActive, MAX_ACTIVE, parsePledgeDoc, title, type Pledge } from '../../src/shared/pledge';
import { DEFAULT_PAIRS } from '../../src/shared/settings';
import type { Env } from '../lib/env';

type Row = { id: string; doc: string; starts_at: string; ends_at: string };
const fromRow = (r: Row): Pledge => ({ id: r.id, doc: JSON.parse(r.doc), starts_at: r.starts_at, ends_at: r.ends_at });
const COLS = 'id, doc, starts_at, ends_at';
const CLOCK_SLACK_MS = 5 * 60_000;

export const readPromises = async (env: Env): Promise<Pledge[]> =>
  (await env.DB.prepare(`SELECT ${COLS} FROM promises ORDER BY starts_at`).all<Row>()).results.map(fromRow);

/** The same id again: fine when it is the same promise (a retry), but never "done" for one that was changed in between. */
const again = (stored: Pledge, asked: Pledge) =>
  JSON.stringify(stored.doc) === JSON.stringify(asked.doc) && Math.abs(Date.parse(stored.ends_at) - Date.parse(asked.ends_at)) < 3_600_000
    ? Response.json({ promise: stored })
    : Response.json({ error: `Your first try did get through: "${title(stored.doc)}" is locked until ${stored.ends_at.slice(0, 10)}. The changed one was not locked. Check it again to lock it too.`, code: 'used' }, { status: 409 });

// GET /api/promises
export const onRequestGet: PagesFunction<Env> = async ({ env }) => Response.json({ promises: await readPromises(env) });

// POST /api/promises { id, doc, length, expect } — expect = the end the check screen showed.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const now = new Date().toISOString();
  let p: Pledge;
  try {
    const b = (await request.json()) as Record<string, unknown> | null;
    const id = String(b?.id);
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('id: UUID required');
    p = { id, doc: parsePledgeDoc(b?.doc), starts_at: now, ends_at: endFor(now, String(b?.length)) };
    const stored = await env.DB.prepare(`SELECT ${COLS} FROM promises WHERE id = ?`).bind(id).first<Row>();
    if (stored) return again(fromRow(stored), p);
    const list = await env.DB.prepare("SELECT value FROM settings WHERE key = 'pairs'").first<{ value: string }>();
    const why = clash(p.doc, (await readPromises(env)).filter((x) => isActive(x, now)).map((x) => x.doc), list ? JSON.parse(list.value) : DEFAULT_PAIRS);
    if (why) throw new Error(why);
    // It can't be undone, so what gets locked must be what was shown.
    if (!(Math.abs(Date.parse(String(b?.expect)) - Date.parse(p.ends_at)) <= CLOCK_SLACK_MS)) throw new Error("This device's clock is wrong, so the end date shown was not right. Set the clock and try again.");
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  // Both limits are inside the insert, so two devices can't get past them together.
  const res = await env.DB.prepare(
    `INSERT INTO promises (id, kind, doc, starts_at, ends_at) SELECT ?1, ?2, ?3, ?4, ?5
     WHERE (SELECT COUNT(*) FROM promises WHERE ends_at > ?4) < ?6
       AND (?2 = 'own' OR NOT EXISTS (SELECT 1 FROM promises WHERE kind = ?2 AND ends_at > ?4))
     ON CONFLICT(id) DO NOTHING`,
  ).bind(p.id, p.doc.kind, JSON.stringify(p.doc), p.starts_at, p.ends_at, MAX_ACTIVE).run();
  if (res.meta.changes === 0) {
    const twin = await env.DB.prepare(`SELECT ${COLS} FROM promises WHERE id = ?`).bind(p.id).first<Row>(); // pressed twice at once
    if (twin) return again(fromRow(twin), p);
    return Response.json({ error: `You already have a target of this kind running, or ${MAX_ACTIVE} targets in all.` }, { status: 409 });
  }
  return Response.json({ promise: p });
};
