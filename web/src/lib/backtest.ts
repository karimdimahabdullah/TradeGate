// Backtest fast entry + CSV import. Every trade goes through the same open → close → log functions as the
// overlay, so rules (RR below 2:1, X5 weekend), R and violations are computed identically.
import { ruleId, ruleNo, type RuleSet } from '../shared/ruleset';
import { toNumber } from './format';
import {
  EXIT_REASONS, closeTrade, enabledRules, logTrade, newTrade, openTrade, toggleEntry, type Direction, type ExitMark, type Trade,
} from './trade';

export interface QuickInput {
  pair: string;
  direction: Direction;
  opened_at: string;
  entry_price: number;
  sl: number;
  tp: number | null;
  risk_pct: number | null;
  closed_at: string;
  exit_price: number;
  exit_reason: string;
  broken: string[]; // entry and/or exit rule ids that were broken
  notes: string | null;
}

export function quickTrade(q: QuickInput, rs: RuleSet, id: string, now: string): Trade {
  const entry = enabledRules(rs, 'entry');
  const exit = enabledRules(rs, 'exit');
  const known = new Set([...entry, ...exit].map((r) => r.id));
  for (const b of q.broken) if (!known.has(b)) throw new Error(`unknown rule ${b}`);
  let t = newTrade({ id, mode: 'BACKTEST', pair: q.pair, direction: q.direction, now: q.opened_at }, rs);
  for (const r of entry) if (!q.broken.includes(r.id)) t = toggleEntry(t, r.id, rs);
  t = openTrade(t, { entry_price: q.entry_price, sl: q.sl, tp: q.tp, risk_pct: q.risk_pct }, rs, q.opened_at, { override: true });
  // Exit rules: the listed ones broken; required ones (X5) followed; situational ones N/A.
  const marks: Record<string, ExitMark> = Object.fromEntries(exit.map((r) => [r.id, q.broken.includes(r.id) ? 'broken' : r.required ? 'followed' : 'na']));
  if (!Object.values(marks).some((m) => m !== 'na') && exit[0]) marks[exit[0].id] = 'followed';
  t = closeTrade(t, { exit_price: q.exit_price, closed_at: q.closed_at, exit_reason: q.exit_reason, marks, notes: q.notes }, rs);
  return logTrade(t, now);
}

/** Identity of a backtest trade for import de-duplication: same pair, side, times and prices = the same trade. */
export const backtestKey = (t: Pick<QuickInput, 'pair' | 'direction' | 'opened_at' | 'closed_at' | 'entry_price' | 'exit_price'>) =>
  [t.pair, t.direction, t.opened_at, t.closed_at, t.entry_price, t.exit_price].join('|');

// ───────────── CSV ─────────────
export const CSV_COLUMNS = ['pair', 'direction', 'opened_at', 'entry', 'sl', 'tp', 'risk_pct', 'closed_at', 'exit_price', 'exit_reason', 'broken_rules', 'notes'] as const;
export const CSV_TEMPLATE = `${CSV_COLUMNS.join(',')}\nXAUUSD,long,2026-03-02 09:00,2000,1990,2030,1,2026-03-02 15:00,2020,trailed stop,,Example row: replace with your trades (times in Accra time)\n`;

/** RFC 4180 CSV → records keyed by lower_snake header names. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim() !== ''));
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

const SYMBOL = /^[A-Z0-9.]{3,12}$/;

function toIso(s: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}${m[3] ?? ':00'}${m[5] ?? 'Z'}`); // no zone given → Accra time (= UTC)
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** One CSV row → a validated QuickInput, or the full list of problems for the preview. */
export function rowToInput(row: Record<string, string>, rs: RuleSet): { input: QuickInput | null; errors: string[] } {
  const errors: string[] = [];
  const num = (k: string, required: boolean) => {
    const v = (row[k] ?? '').trim();
    if (!v) { if (required) errors.push(`${k}: required`); return null; }
    const n = toNumber(v); // "4,123.45" as Excel and charting platforms write it
    if (!Number.isFinite(n)) { errors.push(`${k}: "${v}" is not a number`); return null; }
    return n;
  };
  const pair = (row.pair ?? '').trim().toUpperCase();
  if (!SYMBOL.test(pair)) errors.push(`pair: "${row.pair ?? ''}" is not a valid symbol`);
  const dirRaw = (row.direction ?? '').trim().toLowerCase();
  const direction: Direction | null = dirRaw === 'long' || dirRaw === 'buy' ? 'long' : dirRaw === 'short' || dirRaw === 'sell' ? 'short' : null;
  if (!direction) errors.push(`direction: "${row.direction ?? ''}" — use long/short (or buy/sell)`);
  const opened = toIso(row.opened_at ?? '');
  if (!opened) errors.push('opened_at: use YYYY-MM-DD HH:MM');
  const entry = num('entry', true), sl = num('sl', true), tp = num('tp', false), risk = num('risk_pct', false);
  const closed = toIso(row.closed_at ?? '');
  if (!closed) errors.push('closed_at: use YYYY-MM-DD HH:MM');
  const exit = num('exit_price', true);
  const reason = EXIT_REASONS.find((r) => r.toLowerCase() === (row.exit_reason ?? '').trim().toLowerCase());
  if (!reason) errors.push(`exit_reason: "${row.exit_reason ?? ''}" — use one of: ${EXIT_REASONS.join(', ')}`);
  const ids = new Set(rs.rules.filter((r) => r.enabled).map((r) => ruleNo(r.id)));
  const broken = (row.broken_rules ?? '').split(/[;|,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  for (const b of broken) if (!ids.has(b)) errors.push(`broken_rules: unknown rule ${b}`);
  if (opened && closed && closed < opened) errors.push('closed_at: is before opened_at');
  if (errors.length) return { input: null, errors };
  const input: QuickInput = {
    pair, direction: direction!, opened_at: opened!, entry_price: entry!, sl: sl!, tp, risk_pct: risk, closed_at: closed!,
    exit_price: exit!, exit_reason: reason!, broken: [...new Set(broken.map(ruleId))], notes: (row.notes ?? '').trim() || null,
  };
  try {
    quickTrade(input, rs, 'preview', new Date().toISOString()); // dry run: same checks as a real save
  } catch (e) {
    return { input: null, errors: [(e as Error).message] };
  }
  return { input, errors: [] };
}
