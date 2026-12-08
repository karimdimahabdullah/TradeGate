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
import type { Trade } from './trade';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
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
  return { merged, lost };
}
