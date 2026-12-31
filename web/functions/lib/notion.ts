// One-way mirror of LOGGED trades to a Notion database. Runs only on the server (token = Pages secret).
// Queue: D1 `notion_sync` (one row per trade), drained after saves via waitUntil and by client-triggered retries.
// Flow: trade saved → markPending() → drain() finds or creates the Notion page → row marked 'synced' or 'failed'.
// A failed row is retried on the next drain until it has failed MAX_ATTEMPTS times; Settings shows the last 10 errors.
import { plainText } from '../../src/lib/richtext';
import type { Trade } from '../../src/lib/trade';
import { ruleNo } from '../../src/shared/ruleset';
import type { Env } from './env';
import { fromRow, type Row } from './trade-row';

const API = 'https://api.notion.com/v1';
const VERSION = '2022-06-28';
const SPACING_MS = 350; // ~3 requests/second (Notion's average limit)
const MAX_ATTEMPTS = 8;

/** Accepts a Notion page link (or raw id) and returns the page id in dashed UUID form. */
export function pageIdFromUrl(input: string): string {
  // The id is the last 32 hex characters of the link (before any ?query), e.g. .../My-Page-1a2b...9f.
  const s = input.trim();
  const isNotion = /^https:\/\/(www\.)?(notion\.so|app\.notion\.com|[\w-]+\.notion\.site)\//.test(s) || /^[0-9a-f-]{32,36}$/i.test(s);
  const hex = s.split('?')[0].replace(/-/g, '').match(/[0-9a-f]{32}$/i)?.[0];
  if (!isNotion || !hex) throw new Error('Paste the Notion page link (••• → Copy link).');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toLowerCase();
}

// Column names and types of the Notion database. Renaming a column in Notion breaks the sync (400 errors).
export const DATABASE_PROPERTIES = {
  'Trade ID': { title: {} },
  'Date Opened': { date: {} },
  'Date Closed': { date: {} },
  Pair: { select: {} },
  Direction: { select: {} },
  Mode: { select: {} },
  Entry: { number: {} },
  SL: { number: {} },
  TP: { number: {} },
  Exit: { number: {} },
  'Risk %': { number: {} },
  'Result R': { number: {} },
  'P&L': { number: {} },
  'Rules Followed': { checkbox: {} },
  'Rules Broken': { multi_select: {} },
  'Exit Reason': { multi_select: {} },
  'Rules Version': { number: {} },
  'Sample Block #': { number: {} },
  Notes: { rich_text: {} },
  'Screenshot URL': { url: {} },
  Account: { select: {} }, // prop challenge name or "Personal" (added in phase 9)
} as const;

export function toNotionProperties(t: Trade, block: number, account: string | null = null): Record<string, unknown> {
  const date = (v: string | null) => ({ date: v ? { start: v } : null });
  return {
    'Trade ID': { title: [{ text: { content: t.id } }] },
    'Date Opened': date(t.opened_at),
    'Date Closed': date(t.closed_at),
    Pair: { select: { name: t.pair } },
    Direction: { select: { name: t.direction } },
    Mode: { select: { name: t.mode } },
    Entry: { number: t.entry_price },
    SL: { number: t.sl },
    TP: { number: t.tp },
    Exit: { number: t.exit_price },
    'Risk %': { number: t.risk_pct },
    'Result R': { number: t.result_r },
    'P&L': { number: t.pnl },
    'Rules Followed': { checkbox: t.broken_rules.length === 0 },
    'Rules Broken': { multi_select: t.broken_rules.map((id) => ({ name: ruleNo(id) })) },
    'Exit Reason': { multi_select: t.exit_reason ? [{ name: t.exit_reason }] : [] },
    'Rules Version': { number: t.rules_version },
    'Sample Block #': { number: block },
    // Notion rejects a text block over 2000 characters, so long notes are cut.
    Notes: { rich_text: t.notes ? [{ text: { content: plainText(t.notes).slice(0, 2000) } }] : [] },
    'Screenshot URL': { url: t.screenshot_url },
    // Select options can't contain commas and max out at 100 characters.
    Account: { select: { name: (account ?? 'Personal').replace(/,/g, '.').slice(0, 100) } },
  };
}

// Notion API calls and the sync queue (server only).
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(env: Env, method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${env.NOTION_TOKEN}`, 'notion-version': VERSION, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; results?: { id: string }[]; message?: string };
  if (!res.ok) throw new Error(`Notion ${res.status}: ${json.message ?? res.statusText}`);
  return json;
}

/** Notion refuses edits to archived (trashed) pages with a 400 that says so. */
export const isArchivedError = (e: unknown) => /^Notion 400: .*archived/i.test(String((e as Error)?.message ?? e));

export async function getConfig(env: Env): Promise<{ database_id: string; page_id: string; account_prop?: boolean } | null> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'notion'").first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}

/** Creates the "TradeGate trades" database under the given page, saves its id in settings and queues every trade. */
export async function setup(env: Env, pageUrl: string) {
  const page_id = pageIdFromUrl(pageUrl);
  const db = await call(env, 'POST', '/databases', {
    parent: { type: 'page_id', page_id },
    title: [{ text: { content: 'TradeGate trades' } }],
    properties: DATABASE_PROPERTIES,
  });
  await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('notion', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify({ database_id: db.id, page_id, account_prop: true }), new Date().toISOString()).run();
  await env.DB.prepare('DELETE FROM notion_sync').run(); // a new database starts empty
  await markAll(env);
}

export async function markPending(env: Env, tradeId: string) {
  await env.DB.prepare(`INSERT INTO notion_sync (trade_id, status, attempts, updated_at) VALUES (?, 'pending', 0, ?)
    ON CONFLICT(trade_id) DO UPDATE SET status = 'pending', attempts = 0, last_error = NULL, updated_at = excluded.updated_at`)
    .bind(tradeId, new Date().toISOString()).run();
}

/** Queues every logged (and every deleted-but-mirrored) trade — "Resync all". */
export async function markAll(env: Env) {
  await env.DB.prepare(`INSERT INTO notion_sync (trade_id, status, attempts, updated_at)
    SELECT id, 'pending', 0, ? FROM trades WHERE state = 'LOGGED' AND deleted_at IS NULL
    ON CONFLICT(trade_id) DO UPDATE SET status = 'pending', attempts = 0, last_error = NULL, updated_at = excluded.updated_at`)
    .bind(new Date().toISOString()).run();
  await env.DB.prepare("UPDATE notion_sync SET status = 'pending', attempts = 0 WHERE page_id IS NOT NULL AND trade_id IN (SELECT id FROM trades WHERE deleted_at IS NOT NULL)").run();
}

export async function status(env: Env) {
  const cfg = await getConfig(env);
  const { results } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM notion_sync GROUP BY status').all<{ status: string; n: number }>();
  const counts = Object.fromEntries(results.map((r) => [r.status, r.n]));
  const failed = await env.DB.prepare("SELECT trade_id, attempts, last_error FROM notion_sync WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 10").all();
  return { token: !!env.NOTION_TOKEN, configured: !!(env.NOTION_TOKEN && cfg), database_id: cfg?.database_id ?? null,
    pending: counts.pending ?? 0, synced: counts.synced ?? 0, failed: counts.failed ?? 0, failures: failed.results };
}

/** Sends up to `max` queued trades to Notion, spaced for the rate limit. Idempotent by Trade ID. */
export async function drain(env: Env, max = 20): Promise<void> {
  if (!env.NOTION_TOKEN) return;
  const cfg = await getConfig(env);
  if (!cfg) return;
  if (!cfg.account_prop) {
    // Databases created before prop tracking lack the Account column: add it once (adding a property is idempotent).
    await call(env, 'PATCH', `/databases/${cfg.database_id}`, { properties: { Account: DATABASE_PROPERTIES.Account } });
    await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'notion'").bind(JSON.stringify({ ...cfg, account_prop: true })).run();
    await sleep(SPACING_MS);
  }
  const { results } = await env.DB.prepare(`SELECT ns.page_id AS ns_page_id, json_extract(c.doc, '$.name') AS account_name, t.* FROM notion_sync ns
    JOIN trades t ON t.id = ns.trade_id LEFT JOIN challenges c ON c.id = t.account_id
    WHERE ns.status != 'synced' AND ns.attempts < ? ORDER BY ns.updated_at LIMIT ?`).bind(MAX_ATTEMPTS, max).all<Row & { ns_page_id: string | null; account_name: string | null }>();
  for (const row of results) {
    const { account_name, ...rest } = row;
    const t = fromRow(rest as Row & { ns_page_id: string | null });
    try {
      // Page id unknown (first sync, or after a new setup): look it up by Trade ID so a retry never makes a duplicate row.
      let pageId = row.ns_page_id;
      if (!pageId) {
        const found = await call(env, 'POST', `/databases/${cfg.database_id}/query`, { filter: { property: 'Trade ID', title: { equals: t.id } }, page_size: 1 });
        pageId = found.results?.[0]?.id ?? null;
        await sleep(SPACING_MS);
      }
      if (t.deleted_at || t.state !== 'LOGGED') {
        // Deleted (or reopened) → archived in Notion. Already archived (e.g. deleted by hand in Notion) is the goal, not a failure.
        if (pageId) await call(env, 'PATCH', `/pages/${pageId}`, { archived: true }).catch((e) => { if (!isArchivedError(e)) throw e; });
      } else {
        // Sample block = which group of 20 logged trades (per mode, in log order) this trade is in: trades 1-20 → 1, 21-40 → 2.
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM trades WHERE mode = ? AND state = 'LOGGED' AND deleted_at IS NULL AND logged_at <= ?")
          .bind(t.mode, t.logged_at).first<{ n: number }>();
        const properties = toNotionProperties(t, Math.floor(((n?.n ?? 1) - 1) / 20) + 1, account_name);
        if (pageId) {
          const update = () => call(env, 'PATCH', `/pages/${pageId}`, { properties });
          // TradeGate is the source of truth: a row deleted by hand in Notion is restored, then updated.
          await update().catch(async (e) => {
            if (!isArchivedError(e)) throw e;
            await call(env, 'PATCH', `/pages/${pageId}`, { archived: false });
            await update();
          });
        } else {
          pageId = (await call(env, 'POST', '/pages', { parent: { database_id: cfg.database_id }, properties })).id!;
        }
      }
      await env.DB.prepare("UPDATE notion_sync SET status = 'synced', page_id = ?, last_error = NULL, updated_at = ? WHERE trade_id = ?")
        .bind(pageId, new Date().toISOString(), t.id).run();
    } catch (e) {
      await env.DB.prepare("UPDATE notion_sync SET status = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ? WHERE trade_id = ?")
        .bind(String((e as Error).message).slice(0, 500), new Date().toISOString(), t.id).run();
      if (/Notion 429/.test(String(e))) break; // rate limited: stop, the next save or retry continues
    }
    await sleep(SPACING_MS);
  }
}
