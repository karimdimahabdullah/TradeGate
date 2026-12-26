// Converts trades between the app's shape and a D1 `trades` row, and validates trades sent by the browser.
// Used by api/trades, the MT5 import, notion.ts and backup restore. D1 has no arrays or booleans,
// so the rule-id lists are stored as JSON text and `override` as 0/1.
import type { Trade } from '../../src/lib/trade';
import { MAX_TAG } from '../../src/shared/settings';

// Every column of the trades table. A new trade field needs a migration AND an entry here, or it is silently dropped.
export const COLUMNS = [
  'id', 'mode', 'pair', 'direction', 'state', 'rules_version', 'entry_ticked', 'override', 'broken_rules',
  'entry_price', 'sl', 'tp', 'risk_pct', 'opened_at', 'exit_price', 'closed_at', 'exit_reason', 'exit_ticked',
  'result_r', 'pnl', 'notes', 'screenshot_url', 'created_at', 'updated_at', 'logged_at', 'deleted_at', 'account_id', 'lots',
  'setup', 'mood', 'mistakes',
] as const;

export type Row = Record<(typeof COLUMNS)[number], string | number | null>;

// Exact toISOString() shape so updated_at strings compare correctly for last-write-wins.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const NUMS = ['entry_price', 'sl', 'tp', 'risk_pct', 'exit_price', 'result_r', 'pnl', 'lots'] as const;
const OPT_TIMES = ['opened_at', 'closed_at', 'logged_at', 'deleted_at'] as const;
const LISTS: readonly string[] = ['entry_ticked', 'broken_rules', 'exit_ticked'];

function oneOf(b: Record<string, unknown>, k: string, allowed: readonly string[]) {
  if (!allowed.includes(b[k] as string)) throw new Error(`${k}: must be one of ${allowed.join('|')}`);
}
function str(b: Record<string, unknown>, k: string, max: number, optional = false) {
  const v = b[k];
  if (optional && v == null) return;
  if (typeof v !== 'string' || (!optional && !v) || v.length > max) throw new Error(`${k}: string up to ${max} chars required`);
}

/** Validates an untrusted trade body from PUT /api/trades/:id. Returns only known fields. */
export function parseTrade(input: unknown, urlId: string): Trade {
  if (!input || typeof input !== 'object') throw new Error('body: object required');
  const b = input as Record<string, unknown>;
  // Size limits keep one bad request from filling the database; error messages name the field to help debugging.
  if (b.id !== urlId || !/^[0-9a-f-]{36}$/i.test(urlId)) throw new Error('id: must be a UUID matching the URL');
  oneOf(b, 'mode', ['LIVE', 'BACKTEST']);
  oneOf(b, 'direction', ['long', 'short']);
  oneOf(b, 'state', ['DRAFT', 'TRADEABLE', 'OPEN', 'CLOSED', 'LOGGED']);
  str(b, 'pair', 20);
  if (!Number.isInteger(b.rules_version) || (b.rules_version as number) < 1) throw new Error('rules_version: positive integer required');
  if (typeof b.override !== 'boolean') throw new Error('override: boolean required');
  for (const k of LISTS) {
    const v = b[k];
    if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === 'string' && x.length <= 20)) throw new Error(`${k}: array of rule ids required`);
  }
  for (const k of NUMS) if (b[k] != null && !(typeof b[k] === 'number' && Number.isFinite(b[k]))) throw new Error(`${k}: finite number or null`);
  for (const k of ['created_at', 'updated_at']) if (typeof b[k] !== 'string' || !ISO.test(b[k] as string)) throw new Error(`${k}: ISO UTC timestamp required`);
  for (const k of OPT_TIMES) if (b[k] != null && (typeof b[k] !== 'string' || !ISO.test(b[k] as string))) throw new Error(`${k}: ISO UTC timestamp or null`);
  str(b, 'exit_reason', 40, true);
  str(b, 'setup', MAX_TAG, true);
  str(b, 'mood', MAX_TAG, true);
  const m = b.mistakes ?? [];
  if (!Array.isArray(m) || m.length > 20 || !m.every((x) => typeof x === 'string' && x && x.length <= MAX_TAG)) throw new Error('mistakes: up to 20 tags');
  str(b, 'notes', 10_000, true);
  str(b, 'screenshot_url', 2_000, true);
  if (b.screenshot_url != null && !/^https?:\/\//i.test(b.screenshot_url as string)) throw new Error('screenshot_url: must be http(s)');
  if (b.account_id != null && (typeof b.account_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(b.account_id))) throw new Error('account_id: challenge UUID or null');
  if (b.lots != null && ((b.lots as number) <= 0 || (b.lots as number) > 10_000)) throw new Error('lots: above 0 and at most 10,000, or null');
  if (b.account_id != null && b.mode !== 'LIVE') throw new Error('account_id: only LIVE trades belong to a challenge');
  return { ...Object.fromEntries(COLUMNS.map((k) => [k, b[k] ?? null])), mistakes: m } as unknown as Trade;
}

export function toRow(t: Trade): Row {
  return {
    ...(t as unknown as Row),
    entry_ticked: JSON.stringify(t.entry_ticked),
    broken_rules: JSON.stringify(t.broken_rules),
    exit_ticked: JSON.stringify(t.exit_ticked),
    setup: t.setup ?? null, mood: t.mood ?? null, mistakes: t.mistakes?.length ? JSON.stringify(t.mistakes) : null,
    override: t.override ? 1 : 0,
  };
}

export function fromRow(r: Row): Trade {
  return {
    ...(r as unknown as Trade),
    entry_ticked: JSON.parse(r.entry_ticked as string),
    broken_rules: JSON.parse(r.broken_rules as string),
    exit_ticked: JSON.parse(r.exit_ticked as string),
    mistakes: r.mistakes ? JSON.parse(r.mistakes as string) : [],
    override: r.override === 1,
  };
}
