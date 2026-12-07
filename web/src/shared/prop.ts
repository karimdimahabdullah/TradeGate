// Prop-firm challenges: model, firm presets, trading-day boundaries and validation (client + Pages Functions).
// Rule semantics follow TradesViz's prop-firm compliance write-up: four drawdown types, daily loss from the
// day's opening balance (checked after every closed trade), profit target, minimum trading days, consistency.

export type DrawdownType = 'static' | 'trailing_eod' | 'trailing_intraday' | 'trailing_lock';
export type DayBoundary = 'utc' | 'ny17' | 'prague' | 'mt5';

export const DD_LABEL: Record<DrawdownType, string> = {
  static: 'Static', trailing_eod: 'Trailing end-of-day', trailing_intraday: 'Trailing intraday', trailing_lock: 'Trailing, locks at start',
};
export const DAY_LABEL: Record<DayBoundary, string> = {
  utc: 'Midnight UTC (Accra)', ny17: '17:00 New York', prague: 'Midnight Prague (FTMO)', mt5: 'Midnight MT5 server (GMT+2/+3)',
};

/** All money in account currency ($). null = rule not used. */
export interface ChallengeRules {
  start_balance: number;
  max_dd: number;
  dd_type: DrawdownType;
  lock_level: number | null; // trailing_lock only; null = starting balance
  daily_loss: number | null;
  profit_target: number | null; // null for funded accounts
  min_days: number;
  consistency_pct: number | null; // best day ≤ this % of total profit
  day_boundary: DayBoundary;
}

export interface Txn { id: string; kind: 'fee' | 'payout'; amount: number; date: string; note: string }

export interface Challenge {
  id: string;
  name: string;
  firm: string;
  phase: string;
  start_date: string; // YYYY-MM-DD: trades closed before this day don't count
  rules: ChallengeRules;
  txns: Txn[];
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

// ───────────── presets (percent of account size; editable after applying) ─────────────
export interface Preset {
  firm: string; phase: string; target_pct: number | null; daily_pct: number; max_pct: number;
  dd_type: DrawdownType; min_days: number; day_boundary: DayBoundary;
}
const firm = (name: string, p1: number, minDays: number, day_boundary: DayBoundary): Preset[] =>
  ([['Phase 1', p1], ['Phase 2', 5], ['Funded', null]] as const).map(([phase, target]) => ({
    firm: name, phase, target_pct: target, daily_pct: 5, max_pct: 10, dd_type: 'static', min_days: phase === 'Funded' ? 0 : minDays, day_boundary,
  }));
// shortcut: hand-entered from the firms' public 2-step rules (Dec 2026); firms change rules, so the form says "check with your firm".
export const PRESETS: Preset[] = [...firm('FTMO', 10, 4, 'prague'), ...firm('FundedNext', 8, 5, 'mt5'), ...firm('The5ers', 8, 3, 'mt5')];
export const SIZES = [10_000, 25_000, 50_000, 100_000, 200_000];

export function presetRules(p: Preset, size: number): ChallengeRules {
  const pct = (x: number) => Math.round((size * x) / 100);
  return {
    start_balance: size, max_dd: pct(p.max_pct), dd_type: p.dd_type, lock_level: null, daily_loss: pct(p.daily_pct),
    profit_target: p.target_pct == null ? null : pct(p.target_pct), min_days: p.min_days, consistency_pct: null, day_boundary: p.day_boundary,
  };
}

// ───────────── trading day ─────────────
const TZ: Record<DayBoundary, string> = { utc: 'UTC', ny17: 'America/New_York', prague: 'Europe/Prague', mt5: 'Europe/Athens' };
const fmt = new Map<DayBoundary, Intl.DateTimeFormat>();

/** The trading day (YYYY-MM-DD) a close time belongs to under the firm's day boundary. */
export function tradingDay(iso: string, b: DayBoundary): string {
  if (!fmt.has(b)) fmt.set(b, new Intl.DateTimeFormat('en-CA', { timeZone: TZ[b], year: 'numeric', month: '2-digit', day: '2-digit' }));
  const ms = Date.parse(iso) + (b === 'ny17' ? 7 * 3_600_000 : 0); // 17:00 New York = start of the next session
  return fmt.get(b)!.format(new Date(ms));
}

// ───────────── validation (server trust boundary) ─────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
type Obj = Record<string, unknown>;

const money = (v: unknown, k: string, opt = false): number | null => {
  if (opt && v == null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9) throw new Error(`${k}: amount 0–1,000,000,000 required`);
  return v;
};
const text = (v: unknown, k: string, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error(`${k}: text up to ${max} chars required`);
  return v;
};

export function parseRules(v: unknown): ChallengeRules {
  const r = (v && typeof v === 'object' ? v : {}) as Obj;
  if (!Object.hasOwn(DD_LABEL, String(r.dd_type))) throw new Error('rules.dd_type: unknown drawdown type');
  if (!Object.hasOwn(DAY_LABEL, String(r.day_boundary))) throw new Error('rules.day_boundary: unknown day boundary');
  if (!Number.isInteger(r.min_days) || (r.min_days as number) < 0 || (r.min_days as number) > 365) throw new Error('rules.min_days: 0–365');
  if (r.consistency_pct != null && (typeof r.consistency_pct !== 'number' || r.consistency_pct <= 0 || r.consistency_pct > 100)) throw new Error('rules.consistency_pct: 1–100 or empty');
  const start = money(r.start_balance, 'rules.start_balance')!;
  if (start <= 0) throw new Error('rules.start_balance: must be above 0');
  const max = money(r.max_dd, 'rules.max_dd')!;
  if (max <= 0) throw new Error('rules.max_dd: must be above 0');
  return {
    start_balance: start, max_dd: max, dd_type: r.dd_type as DrawdownType, lock_level: money(r.lock_level, 'rules.lock_level', true),
    daily_loss: money(r.daily_loss, 'rules.daily_loss', true), profit_target: money(r.profit_target, 'rules.profit_target', true),
    min_days: r.min_days as number, consistency_pct: (r.consistency_pct as number | null) ?? null, day_boundary: r.day_boundary as DayBoundary,
  };
}

/** Validates an untrusted challenge from PUT /api/challenges/:id (unknown fields dropped). */
export function parseChallenge(input: unknown, urlId: string): Challenge {
  const c = (input && typeof input === 'object' ? input : {}) as Obj;
  if (c.id !== urlId || !UUID.test(urlId)) throw new Error('id: must be a UUID matching the URL');
  if (typeof c.start_date !== 'string' || !YMD.test(c.start_date)) throw new Error('start_date: YYYY-MM-DD required');
  for (const k of ['created_at', 'updated_at']) if (typeof c[k] !== 'string' || !ISO.test(c[k] as string)) throw new Error(`${k}: ISO UTC timestamp required`);
  if (c.deleted_at != null && (typeof c.deleted_at !== 'string' || !ISO.test(c.deleted_at))) throw new Error('deleted_at: ISO UTC timestamp or null');
  if (!Array.isArray(c.txns) || c.txns.length > 500) throw new Error('txns: list of at most 500 required');
  const txns = c.txns.map((x, i) => {
    const t = (x && typeof x === 'object' ? x : {}) as Obj;
    if (t.kind !== 'fee' && t.kind !== 'payout') throw new Error(`txns[${i}].kind: fee or payout`);
    if (typeof t.id !== 'string' || !/^[\w-]{1,64}$/.test(t.id)) throw new Error(`txns[${i}].id: invalid`);
    if (typeof t.date !== 'string' || !YMD.test(t.date)) throw new Error(`txns[${i}].date: YYYY-MM-DD required`);
    return { id: t.id, kind: t.kind, amount: money(t.amount, `txns[${i}].amount`)!, date: t.date, note: text(t.note ?? '', `txns[${i}].note`, 200) } as Txn;
  });
  const name = text(c.name, 'name', 80);
  if (!name.trim()) throw new Error('name: required');
  return {
    id: urlId, name, firm: text(c.firm, 'firm', 60), phase: text(c.phase, 'phase', 40), start_date: c.start_date, rules: parseRules(c.rules), txns,
    created_at: c.created_at as string, updated_at: c.updated_at as string, deleted_at: (c.deleted_at as string | null) ?? null,
  };
}
