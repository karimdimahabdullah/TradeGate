// The MT5 bridge. The TradeGateSync EA posts your account and positions here; the app reads them back with GET.
// Each position is stored once (id = login-position_id), matched to a checklist trade if one fits (shared/mt5.ts
// findMatch), and the matched trade gets its entry/exit filled from MT5. Unmatched closed positions land in the Inbox.
// All writes go out in one D1 batch at the end, so a crash halfway leaves nothing half-saved.
import { parseImport, applyEntry, autoChallenge, autoClose, detectFirm, findMatch, normalizeSymbol, type InboxState, type Mt5Doc } from '../../../../src/shared/mt5';
import { validateRuleSet } from '../../../../src/shared/ruleset';
import { DEFAULT_PAIRS } from '../../../../src/shared/settings';
import { importNotes, type Note } from '../../../../src/shared/notify';
import type { Env } from '../../../lib/env';
import { warnIdle } from '../../../lib/idle';
import { noteStmts, wakeDevices } from '../../../lib/push';
import { COLUMNS, fromRow, toRow, type Row } from '../../../lib/trade-row';
import type { Trade } from '../../../../src/lib/trade';

const MAX_BODY = 1_000_000;
const chunks = <T,>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
type PosRow = { id: string; doc: string; trade_id: string | null; inbox: InboxState; created_at: string; updated_at: string };
export const docOf = (r: PosRow): Mt5Doc => ({ ...JSON.parse(r.doc), id: r.id, trade_id: r.trade_id, inbox: r.inbox, created_at: r.created_at, updated_at: r.updated_at, deleted_at: null });

const cols = [...COLUMNS, 'synced_at'];
const UPSERT_TRADE = `INSERT INTO trades (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}
WHERE excluded.updated_at >= trades.updated_at`; // never overwrite an edit you made while this import ran
// A timestamp strictly newer than `prev`, so the server's write always wins the last-write-wins check,
// even when the phone that wrote `prev` has a clock running ahead of the server.
const later = (prev: string) => { const now = new Date().toISOString(); return now > prev ? now : new Date(Date.parse(prev) + 1).toISOString(); };

// POST /api/import/mt5 — from the TradeGateSync EA (service token). Stores positions, links them to checklist trades,
// and fills a matched checklist trade's entry from MT5. Unmatched closed positions wait in the Inbox.
export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: 'too large: send at most 500 positions per request' }, { status: 413 });
  let body;
  try {
    body = parseImport(JSON.parse(raw));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const [pairsRow, rulesRow, challenge] = await Promise.all([
    env.DB.prepare("SELECT value FROM settings WHERE key = 'pairs'").first<{ value: string }>(),
    env.DB.prepare('SELECT rules_json FROM rule_sets ORDER BY version DESC LIMIT 1').first<{ rules_json: string }>(),
    env.DB.prepare("SELECT id, json_extract(doc, '$.name') AS name FROM challenges WHERE deleted_at IS NULL AND json_extract(doc, '$.mt5_login') = ? ORDER BY created_at DESC LIMIT 1").bind(body.login).first<{ id: string; name: string }>(),
  ]);
  if (!rulesRow) return Response.json({ error: 'rules not set up yet: open the app once' }, { status: 409 });
  const rs = validateRuleSet(JSON.parse(rulesRow.rules_json));
  const pairs: string[] = pairsRow ? JSON.parse(pairsRow.value) : DEFAULT_PAIRS;
  // Prop account: linked challenge, else auto-created from the firm detected in MT5's company/server name (user decision).
  const firm = detectFirm(body.account.company, body.account.server);
  const saveBalance = () => env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(`mt5_account_${body.login}`, JSON.stringify({ login: body.login, balance: body.account.balance, equity: body.account.equity, ea: body.account.ea, at: new Date().toISOString() }), new Date().toISOString());
  // Heartbeat (no positions, once a minute): only the live balance. Reading every trade here would cost
  // 1,440 × (all trades) D1 rows a day and exhaust the free tier as the journal grows.
  if (body.positions.length === 0) {
    if (body.account.balance != null) await saveBalance().run();
    waitUntil(warnIdle(env)); // reaches your phone even when you haven't opened TradeGate for weeks
    return Response.json({ ok: true, received: 0, linked: 0, inbox: 0, open: 0, account: challenge ? 'challenge' : 'personal', challenge: challenge?.name ?? null, firm, created: false });
  }
  let linked_challenge = challenge ?? null;
  let created = false;
  if (!linked_challenge && firm) {
    const c = autoChallenge({ firm, login: body.login, deposit: body.account.deposit, depositAt: body.account.depositAt, id: crypto.randomUUID(), now: new Date().toISOString() });
    if (c) {
      const { id, created_at, updated_at, deleted_at, ...doc } = c;
      await env.DB.prepare('INSERT INTO challenges (id, doc, created_at, updated_at, deleted_at, synced_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, JSON.stringify(doc), created_at, updated_at, deleted_at, new Date().toISOString()).run();
      linked_challenge = { id, name: c.name };
      created = true;
    }
  }
  const accountId = linked_challenge?.id ?? null;

  // Each position's stored row (primary-key reads), then only the trades that can matter for this batch: the ones these
  // positions are already linked to, unfinished checklists and open trades, and trades opened within findMatch's 15-minute
  // window of a position. Reading every trade per request would grow with years of history and, on a full resend (new PC,
  // Resend all), could use up D1's daily read allowance.
  const prevs = new Map<string, PosRow>();
  for (const p of body.positions) {
    const id = `${p.login}-${p.position_id}`;
    const row = await env.DB.prepare('SELECT id, doc, trade_id, inbox, created_at, updated_at FROM mt5_positions WHERE id = ?').bind(id).first<PosRow>();
    if (row) prevs.set(id, row);
  }
  const opens = body.positions.map((p) => Date.parse(p.opened_at)).filter(Number.isFinite);
  const from = new Date(Math.min(...opens) - 16 * 60_000).toISOString(), to = new Date(Math.max(...opens) + 16 * 60_000).toISOString();
  const { results: tradeRows } = await env.DB.prepare(`SELECT * FROM trades WHERE mode = 'LIVE' AND deleted_at IS NULL AND state IN ('DRAFT', 'TRADEABLE', 'OPEN')
    UNION SELECT * FROM trades WHERE mode = 'LIVE' AND deleted_at IS NULL AND opened_at BETWEEN ? AND ?`).bind(from, to).all<Row>();
  const trades = new Map(tradeRows.map((r) => { const t = fromRow(r); return [t.id, t]; }));
  const known = [...new Set([...prevs.values()].map((r) => r.trade_id).filter((x): x is string => !!x && !trades.has(x)))];
  for (const ids of chunks(known, 90)) { // D1 allows 100 bound values per statement
    const { results } = await env.DB.prepare(`SELECT * FROM trades WHERE id IN (${ids.map(() => '?').join(', ')}) AND deleted_at IS NULL`).bind(...ids).all<Row>();
    for (const r of results) { const t = fromRow(r); trades.set(t.id, t); }
  }
  // …minus candidates already tied to another MT5 position.
  const linked = new Set<string>();
  for (const ids of chunks([...trades.keys()], 90)) {
    const { results } = await env.DB.prepare(`SELECT trade_id FROM mt5_positions WHERE trade_id IN (${ids.map(() => '?').join(', ')})`).bind(...ids).all<{ trade_id: string }>();
    for (const r of results) linked.add(r.trade_id);
  }
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const count = { received: body.positions.length, linked: 0, inbox: 0, open: 0 };
  const notes: Note[] = [];

  for (const p of body.positions) {
    const id = `${p.login}-${p.position_id}`;
    const prev = prevs.get(id) ?? null;
    const pair = normalizeSymbol(p.symbol, pairs);
    // The first stop ever stored is the initial one: later sends can carry a trailed stop (EA 1.20 and older, or a
    // stop attached after a market fill), and R must be measured from the initial stop.
    const old = prev ? (JSON.parse(prev.doc) as Partial<Mt5Doc>) : null;
    if (old?.sl != null) p.sl = old.sl;
    if (p.high == null && old?.high != null) { p.high = old.high; p.low = old.low; } // MT5 may have dropped its old 1-minute bars since
    // A link, once made, is kept. Positions you dismissed or already logged by hand are never re-matched.
    let tradeId = prev?.trade_id ?? null;
    if (!tradeId && prev?.inbox !== 'dismissed' && prev?.inbox !== 'logged') {
      const m = findMatch({ ...p, pair }, [...trades.values()], accountId, linked, rs);
      if (m) { tradeId = m.id; linked.add(m.id); }
    }
    const t = tradeId ? trades.get(tradeId) : undefined;
    let after: Trade | undefined;
    if (t) {
      // applyEntry/autoClose return null when nothing changes; then no trade write is queued.
      const entered = applyEntry(t, p, rs, prev?.trade_id !== t.id) ?? t; // already linked → keep the initial stop
      const next = (p.closed_at ? autoClose(entered, p, rs) : null) ?? (entered !== t ? entered : null);
      if (next) {
        const saved = { ...next, updated_at: later(t.updated_at) };
        after = saved;
        trades.set(t.id, saved);
        const row = toRow(saved);
        stmts.push(env.DB.prepare(UPSERT_TRADE).bind(...COLUMNS.map((c) => row[c]), now));
      }
    }
    // Inbox state: your own choice (logged/dismissed) sticks; otherwise still open → 'open',
    // closed and matched → 'linked', closed with no match → 'pending' (shown in the Inbox).
    const inbox: InboxState = prev && (prev.inbox === 'logged' || prev.inbox === 'dismissed') ? prev.inbox
      : !p.closed_at ? 'open' : tradeId ? 'linked' : 'pending';
    count[inbox === 'linked' ? 'linked' : inbox === 'pending' ? 'inbox' : 'open']++;
    const doc = { ...p, pair };
    notes.push(...importNotes({ before: t, after, prevInbox: prev?.inbox, inbox, pos: doc, mt5Id: id, now }));
    // Unchanged (the EA resends open and recent positions every 10 min): no write, so devices don't re-download it and
    // an Inbox choice still queued on a device isn't refused as outdated.
    if (prev && prev.doc === JSON.stringify(doc) && prev.trade_id === tradeId && prev.inbox === inbox) continue;
    stmts.push(env.DB.prepare(`INSERT INTO mt5_positions (id, doc, trade_id, inbox, created_at, updated_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, trade_id = excluded.trade_id, inbox = excluded.inbox, updated_at = excluded.updated_at, synced_at = excluded.synced_at`)
      .bind(id, JSON.stringify(doc), tradeId, inbox, prev?.created_at ?? now, later(prev?.updated_at ?? ''), now));
  }
  // Live MT5 balance/equity, shown next to the calculated balance (settings row; not in the settings API whitelist).
  if (body.account.balance != null) stmts.push(saveBalance());
  stmts.push(...noteStmts(env, notes));
  if (stmts.length) await env.DB.batch(stmts);
  if (notes.length) waitUntil(wakeDevices(env)); // alerts: closed in MT5 (log it), entry filled, new in the Inbox
  return Response.json({ ok: true, ...count, account: accountId ? 'challenge' : 'personal', challenge: linked_challenge?.name ?? null, firm, created });
};

// GET /api/import/mt5?since=<synced_at cursor> — positions changed since the cursor (owner only).
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const since = new URL(request.url).searchParams.get('since') ?? '';
  const { results } = await env.DB.prepare(
    'SELECT id, doc, trade_id, inbox, created_at, updated_at, synced_at FROM mt5_positions WHERE synced_at >= ? ORDER BY synced_at LIMIT 500',
  ).bind(since).all<PosRow & { synced_at: string }>();
  return Response.json({ positions: results.map(({ synced_at: _, ...r }) => docOf(r)), cursor: results.at(-1)?.synced_at ?? since });
};
