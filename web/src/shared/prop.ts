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

/** Days without a trade before most firms suspend an account; each account can set its own (rules.inactivity_days). */
export const IDLE_LIMIT = 30;

/** All money in account currency ($). null = rule not used. */
export interface ChallengeRules {
  start_balance: number;
  max_dd: number;
  dd_type: DrawdownType;
  lock_level: number | null; // trailing_lock only; null = starting balance
  daily_loss: number | null;
  profit_target: number | null; // null for funded accounts
  min_days: number;
  inactivity_days?: number; // missing (accounts saved before 2026-12-26) = IDLE_LIMIT
  consistency_pct: number | null; // best day ≤ this % of total profit
  day_boundary: DayBoundary;
}

/** Account cash flows (as in an account statement): fees/resets paid in = deposit, payouts = withdrawal. */
export interface Txn { id: string; kind: 'deposit' | 'withdrawal'; amount: number; date: string; note: string }

export interface Challenge {
  id: string;
  name: string;
  firm: string;
  phase: string;
  start_date: string; // YYYY-MM-DD: trades closed before this day don't count
  rules: ChallengeRules;
  txns: Txn[];
  mt5_login?: string | null; // MT5 account number: trades the EA imports from it belong to this challenge
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

// Presets (editable after applying). A preset turns an account size into rules, e.g. FTMO 100K → max DD $10,000.
export interface Preset { firm: string; program: string; phase: string; sizes: number[]; rules: (size: number) => ChallengeRules }

// Rules for forex/CFD firms, given as % of the account size and rounded to whole dollars.
const pctRules = (o: { target: number | null; daily: number; max: number; dd: DrawdownType; days: number; day: DayBoundary }) => (size: number): ChallengeRules => {
  const pct = (x: number) => Math.round((size * x) / 100);
  return { start_balance: size, max_dd: pct(o.max), dd_type: o.dd, lock_level: null, daily_loss: pct(o.daily), profit_target: o.target == null ? null : pct(o.target),
    min_days: o.days, consistency_pct: null, day_boundary: o.day };
};
/** A 2-step forex/CFD program: Phase 1, Phase 2 and the funded account share drawdown rules. */
const twoStep = (firm: string, program: string, o: { p1: number; p2: number; daily: number; max: number; dd?: DrawdownType; days: number; day: DayBoundary; sizes?: number[] }): Preset[] =>
  ([['Phase 1', o.p1], ['Phase 2', o.p2], ['Funded', null]] as const).map(([phase, target]) => ({
    firm, program, phase, sizes: o.sizes ?? SIZES,
    rules: pctRules({ target, daily: o.daily, max: o.max, dd: o.dd ?? 'static', days: phase === 'Funded' ? 0 : o.days, day: o.day }),
  }));
/** A futures evaluation with fixed dollar amounts per account size. */
const futures = (firm: string, program: string, phase: string, table: Record<number, [target: number | null, maxLoss: number]>, o: { dd: DrawdownType; daily?: Record<number, number>; days: number; consistency?: number }): Preset => ({
  firm, program, phase, sizes: Object.keys(table).map(Number),
  rules: (size) => ({ start_balance: size, max_dd: table[size][1], dd_type: o.dd, lock_level: null, daily_loss: o.daily?.[size] ?? null,
    profit_target: table[size][0], min_days: o.days, consistency_pct: o.consistency ?? null, day_boundary: 'ny17' }),
});
export const SIZES = [5_000, 10_000, 25_000, 50_000, 100_000, 200_000];

// shortcut: hand-entered Dec 2026 from each firm's public rules (third-party summaries where the firm's page was unclear);
// programs and numbers change often, so the form says "check with your firm". Update this table when a firm changes rules.
export const PRESETS: Preset[] = [
  ...twoStep('FTMO', '2-Step Challenge', { p1: 10, p2: 5, daily: 5, max: 10, days: 4, day: 'prague' }),
  ...twoStep('FundedNext', 'Stellar 2-Step', { p1: 8, p2: 5, daily: 5, max: 10, days: 5, day: 'mt5' }),
  ...twoStep('The5ers', 'High Stakes', { p1: 8, p2: 5, daily: 5, max: 10, days: 3, day: 'mt5' }),
  ...twoStep('FundingPips', '2-Step', { p1: 8, p2: 5, daily: 5, max: 10, days: 3, day: 'mt5' }),
  ...twoStep('Alpha Capital Group', 'Alpha Pro 8%', { p1: 8, p2: 5, daily: 4, max: 8, days: 3, day: 'mt5' }),
  ...twoStep('Alpha Capital Group', 'Alpha Pro 10%', { p1: 10, p2: 5, daily: 5, max: 10, days: 3, day: 'mt5' }),
  ...twoStep('FXIFY', 'Two Phase Standard', { p1: 10, p2: 5, daily: 4, max: 10, dd: 'trailing_eod', days: 5, day: 'ny17' }),
  ...twoStep('Blue Guardian', 'Standard 2-Step', { p1: 8, p2: 4, daily: 4, max: 8, days: 0, day: 'mt5' }),
  ...twoStep('Maven Trading', '2-Step', { p1: 8, p2: 5, daily: 4, max: 8, days: 3, day: 'mt5' }),
  futures('Topstep', 'Trading Combine', 'Combine', { 50_000: [3_000, 2_000], 100_000: [6_000, 3_000], 150_000: [9_000, 4_500] }, { dd: 'trailing_eod', days: 0, consistency: 50 }),
  futures('Topstep', 'Express Funded', 'Funded', { 50_000: [null, 2_000], 100_000: [null, 3_000], 150_000: [null, 4_500] }, { dd: 'trailing_eod', days: 0 }),
  futures('Apex Trader Funding', 'Intraday Trail Evaluation', 'Evaluation', { 25_000: [1_500, 1_500], 50_000: [3_000, 2_500], 100_000: [6_000, 3_000] }, { dd: 'trailing_intraday', days: 0 }),
];

export const presetRules = (p: Preset, size: number): ChallengeRules => p.rules(size);

// Custom profiles ("My profiles": saved rule sets, reusable for new challenges), stored in settings key prop_profiles.
export interface Profile { id: string; name: string; firm: string; phase: string; rules: ChallengeRules }

/** Validates the custom-profile list stored in settings (server trust boundary). */
export function parseProfiles(input: unknown): Profile[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error('profiles: list of at most 100 required');
  return input.map((x, i) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    if (typeof o.id !== 'string' || !/^[\w-]{1,64}$/.test(o.id)) throw new Error(`profiles[${i}].id: invalid`);
    const name = text(o.name, `profiles[${i}].name`, 80);
    if (!name.trim()) throw new Error(`profiles[${i}].name: required`);
    return { id: o.id, name, firm: text(o.firm, `profiles[${i}].firm`, 60), phase: text(o.phase, `profiles[${i}].phase`, 40), rules: parseRules(o.rules) };
  });
}

// Trading day. A firm's daily loss limit resets at its own midnight, not yours, so each close time is
// converted to the firm's calendar day. Europe/Athens is used for 'mt5' because most MT5 servers run
// on GMT+2 in winter and GMT+3 in summer, which is Athens time including its daylight-saving switch.
const TZ: Record<DayBoundary, string> = { utc: 'UTC', ny17: 'America/New_York', prague: 'Europe/Prague', mt5: 'Europe/Athens' };
const fmt = new Map<DayBoundary, Intl.DateTimeFormat>();

const dayCache = new Map<string, string>(); // the same close times are converted many times per evaluation
/** The trading day (YYYY-MM-DD) a close time belongs to under the firm's day boundary. */
export function tradingDay(iso: string, b: DayBoundary): string {
  const key = `${b}|${iso}`;
  const hit = dayCache.get(key);
  if (hit) return hit;
  if (!fmt.has(b)) fmt.set(b, new Intl.DateTimeFormat('en-CA', { timeZone: TZ[b], year: 'numeric', month: '2-digit', day: '2-digit' }));
  // 17:00 New York = start of the next session: adding 7 h moves 17:00 to midnight, so the date flips at 17:00.
  const ms = Date.parse(iso) + (b === 'ny17' ? 7 * 3_600_000 : 0);
  const day = fmt.get(b)!.format(new Date(ms));
  if (dayCache.size > 50_000) dayCache.clear(); // bounded: years of trades fit, memory can't grow without limit
  dayCache.set(key, day);
  return day;
}

// Validation (server trust boundary).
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
  const idle = r.inactivity_days ?? IDLE_LIMIT;
  if (!Number.isInteger(idle) || (idle as number) < 1 || (idle as number) > 365) throw new Error('rules.inactivity_days: 1–365');
  if (r.consistency_pct != null && (typeof r.consistency_pct !== 'number' || r.consistency_pct <= 0 || r.consistency_pct > 100)) throw new Error('rules.consistency_pct: 1–100 or empty');
  const start = money(r.start_balance, 'rules.start_balance')!;
  if (start <= 0) throw new Error('rules.start_balance: must be above 0');
  const max = money(r.max_dd, 'rules.max_dd')!;
  if (max <= 0) throw new Error('rules.max_dd: must be above 0');
  return {
    start_balance: start, max_dd: max, dd_type: r.dd_type as DrawdownType, lock_level: money(r.lock_level, 'rules.lock_level', true),
    daily_loss: money(r.daily_loss, 'rules.daily_loss', true), profit_target: money(r.profit_target, 'rules.profit_target', true),
    min_days: r.min_days as number, ...(r.inactivity_days == null ? {} : { inactivity_days: idle as number }), consistency_pct: (r.consistency_pct as number | null) ?? null, day_boundary: r.day_boundary as DayBoundary,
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
    if (t.kind !== 'deposit' && t.kind !== 'withdrawal') throw new Error(`txns[${i}].kind: deposit or withdrawal`);
    if (typeof t.id !== 'string' || !/^[\w-]{1,64}$/.test(t.id)) throw new Error(`txns[${i}].id: invalid`);
    if (typeof t.date !== 'string' || !YMD.test(t.date)) throw new Error(`txns[${i}].date: YYYY-MM-DD required`);
    return { id: t.id, kind: t.kind, amount: money(t.amount, `txns[${i}].amount`)!, date: t.date, note: text(t.note ?? '', `txns[${i}].note`, 200) } as Txn;
  });
  if (c.mt5_login != null && c.mt5_login !== '' && (typeof c.mt5_login !== 'string' || !/^\d{1,20}$/.test(c.mt5_login))) throw new Error('mt5_login: account number (digits) or empty');
  const name = text(c.name, 'name', 80);
  if (!name.trim()) throw new Error('name: required');
  return {
    id: urlId, name, firm: text(c.firm, 'firm', 60), phase: text(c.phase, 'phase', 40), start_date: c.start_date, rules: parseRules(c.rules), txns,
    mt5_login: (c.mt5_login as string | null | undefined) || null,
    created_at: c.created_at as string, updated_at: c.updated_at as string, deleted_at: (c.deleted_at as string | null) ?? null,
  };
}
