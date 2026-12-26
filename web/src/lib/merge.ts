// Three-way merge for a trade edited on this device while the server copy also changed
// (typically: you ticked rules / wrote notes offline while the MT5 EA filled the entry or closed the trade).
//
// base   = the server version your offline edit started from (stored with the outbox entry, see sync.ts)
// local  = your version now
// server = the newer server version that came back with the 409
//
// For each field: changed only by you → yours; changed only on the server → server's; changed by both to
// different values → server's, and the field is reported in `lost` (your whole copy then goes to db.conflicts,
// which is included in the full backup). Nothing is silently dropped.
import { rMultiple, type Trade } from './trade';

// A field an older copy doesn't have yet equals an empty one (null / []), so adding a field never looks like a change.
const norm = (v: unknown) => (v == null || (Array.isArray(v) && !v.length) ? null : v);
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
const SKIP = new Set<keyof Trade>(['id', 'created_at', 'updated_at', 'logged_at']); // logged_at follows state (below)

export function mergeTrade(base: Trade | undefined, local: Trade, server: Trade): { merged: Trade; lost: string[] } {
  // Old queued edits (made before this merge existed) have no base: we cannot tell who changed what.
  if (!base) return { merged: server, lost: ['*'] };
  const merged: Trade = { ...server };
  const lost: string[] = [];
  const out = merged as unknown as Record<string, unknown>;
  for (const k of Object.keys(server) as (keyof Trade)[]) {
    if (SKIP.has(k)) continue;
    const mine = !same(local[k], base[k]);
    const theirs = !same(server[k], base[k]);
    if (mine && !theirs) out[k] = local[k];
    else if (mine && theirs && !same(local[k], server[k])) lost.push(k);
  }
  // "Logged at" only makes sense together with the state it was set with.
  merged.logged_at = merged.state === local.state && !same(local.state, server.state) ? local.logged_at : server.logged_at;
  // R depends on entry, stop and exit, which may now come from different sides (e.g. MT5 set the fill and initial stop
  // while you closed offline): recompute it so the stored R always matches the stored prices.
  if (merged.exit_price != null && merged.entry_price != null && merged.sl != null) {
    const r = rMultiple(merged.exit_price, merged.entry_price, merged.sl);
    if (!same(r, merged.result_r)) merged.result_r = r;
  }
  return { merged, lost };
}
