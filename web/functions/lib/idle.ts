// Inactivity warning: one alert a day (bell + push) while an account has 7 days or less before its no-trade limit (30 days unless its rules say otherwise).
// Pages Functions have no cron, so this piggybacks on the EA's heartbeat (MT5 open) and on sync pulls (TradeGate open).
// shortcut: with both closed for the whole last week nothing runs; move it to a Worker with a cron trigger if that happens.
import { idleClocks } from '../../src/lib/prop';
import type { Mt5Doc } from '../../src/shared/mt5';
import { idleNote } from '../../src/shared/notify';
import { fromRow as challengeOf, type Row as ChallengeRow } from '../api/challenges/[id]';
import type { Env } from './env';
import { noteStmts, wakeDevices } from './push';
import { fromRow, type Row } from './trade-row';

const EVERY_MS = 6 * 3_600_000; // it reads whole tables, and callers come every minute (D1 free tier: 5M rows read/day)

export async function warnIdle(env: Env) {
  try {
    const now = Date.now(), iso = new Date(now).toISOString();
    const due = await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('idle_last', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE CAST(settings.value AS INTEGER) < ?")
      .bind(String(now), iso, now - EVERY_MS).run();
    if (due.meta.changes === 0) return;
    const [challenges, trades, docs] = await Promise.all([
      env.DB.prepare('SELECT id, doc, created_at, updated_at, deleted_at FROM challenges WHERE deleted_at IS NULL').all<ChallengeRow>(),
      env.DB.prepare("SELECT * FROM trades WHERE mode = 'LIVE' AND deleted_at IS NULL").all<Row>(),
      env.DB.prepare('SELECT id, doc, trade_id, inbox FROM mt5_positions').all<{ id: string; doc: string; trade_id: string | null; inbox: string }>(),
    ]);
    const clocks = idleClocks(challenges.results.map(challengeOf), trades.results.map(fromRow), docs.results.map((r) => ({ ...JSON.parse(r.doc), id: r.id, trade_id: r.trade_id, inbox: r.inbox }) as Mt5Doc), new Date(now));
    const notes = clocks.filter((c) => c.challenge).map((c) => idleNote(c, iso)).filter((n) => n != null);
    // Yesterday's countdown is out of date, and after a trade all of it is: mark those seen so the bell shows only what's true now.
    await env.DB.prepare(`UPDATE notifications SET read_at = ?1, updated_at = ?1, synced_at = ?1 WHERE id LIKE 'idle:%' AND read_at IS NULL AND id NOT IN (SELECT value FROM json_each(?2))`)
      .bind(iso, JSON.stringify(notes.map((n) => n.id))).run();
    if (!notes.length) return;
    const saved = await env.DB.batch(noteStmts(env, notes));
    if (saved.some((r) => r.meta.changes > 0)) await wakeDevices(env); // already alerted today: stay quiet
  } catch (e) { console.error('inactivity check failed', e); } // visible in Cloudflare Workers Logs
}
