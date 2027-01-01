// The trade model and its life cycle. Every state change goes through a function here, so the rules live in one place.
// States: DRAFT (checklist incomplete) → TRADEABLE (all required entry rules ticked) → OPEN (entry, SL set)
//   → CLOSED (exit price, exit rules marked) → LOGGED (final, read-only). reopen() steps back before LOGGED.
// Each function returns a new Trade and throws a readable error if the step isn't allowed; callers save the result.
import { ruleNo, type RuleSet } from '../shared/ruleset';

export type Mode = 'LIVE' | 'BACKTEST';
export type Direction = 'long' | 'short';
export type TradeState = 'DRAFT' | 'TRADEABLE' | 'OPEN' | 'CLOSED' | 'LOGGED';
export type ExitMark = 'followed' | 'broken' | 'na';

export const EXIT_REASONS = ['SL hit', 'TP hit', 'trailed stop', 'manual structure break', 'economic event', 'Friday close'] as const;

/** Mirrors the D1 `trades` row (JSON columns as arrays, override as boolean). */
export interface Trade {
  id: string;
  mode: Mode;
  pair: string;
  direction: Direction;
  state: TradeState;
  rules_version: number;
  entry_ticked: string[];
  override: boolean;
  broken_rules: string[]; // entry rules broken via override + exit rules marked Broken
  entry_price: number | null;
  sl: number | null;
  tp: number | null;
  risk_pct: number | null;
  opened_at: string | null;
  exit_price: number | null;
  closed_at: string | null;
  exit_reason: string | null;
  exit_ticked: string[]; // exit rules marked Followed
  result_r: number | null;
  pnl: number | null;
  notes: string | null;
  screenshot_url: string | null;
  created_at: string;
  updated_at: string;
  logged_at: string | null;
  deleted_at: string | null;
  account_id: string | null; // prop challenge this LIVE trade belongs to; null = personal
  lots: number | null; // position size, used for the exact $ result of challenge trades
  // Tags (optional: trades saved before 2026-12-26 have none). The choices come from Settings → Tags.
  setup?: string | null;
  mood?: string | null;
  mistakes?: string[];
}

export const isTagged = (t: Trade) => !!(t.setup || t.mood || t.mistakes?.length);

export function newTrade(p: { id: string; mode: Mode; pair: string; direction: Direction; now: string; account_id?: string | null }, rs: RuleSet): Trade {
  return {
    id: p.id, mode: p.mode, pair: p.pair, direction: p.direction, state: 'DRAFT', rules_version: rs.version,
    entry_ticked: [], override: false, broken_rules: [], entry_price: null, sl: null, tp: null, risk_pct: null,
    opened_at: null, exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [], result_r: null, pnl: null,
    notes: null, screenshot_url: null, created_at: p.now, updated_at: p.now, logged_at: null, deleted_at: null,
    account_id: p.account_id ?? null, lots: null,
  };
}

export const enabledRules = (rs: RuleSet, cat: 'entry' | 'exit') =>
  rs.rules.filter((r) => r.category === cat && r.enabled).sort((a, b) => a.order - b.order);

/** The entry rules a trade is checked against: a rule added after its checklist was started never counts against it. */
export const entryRulesFor = (t: Pick<Trade, 'rules_version'>, rs: RuleSet) => enabledRules(rs, 'entry').filter((r) => r.version <= t.rules_version);

/** The entry rules to list for a past trade: as above, plus the ones since removed that it ticked or broke. */
export const entryRulesOf = (t: Pick<Trade, 'rules_version' | 'entry_ticked' | 'broken_rules'>, rs: RuleSet) =>
  rs.rules.filter((r) => r.category === 'entry' && ((r.enabled && r.version <= t.rules_version) || t.entry_ticked.includes(r.id) || t.broken_rules.includes(r.id)))
    .sort((a, b) => a.order - b.order);

export const missingEntry = (t: Trade, rs: RuleSet): string[] =>
  entryRulesFor(t, rs).filter((r) => r.required && !t.entry_ticked.includes(r.id)).map((r) => r.id);

export const isTradeable = (t: Trade, rs: RuleSet) => missingEntry(t, rs).length === 0;

export const isViolation = (t: Trade) => t.broken_rules.length > 0;

const preOpen = (t: Trade) => t.state === 'DRAFT' || t.state === 'TRADEABLE';

export function toggleEntry(t: Trade, ruleId: string, rs: RuleSet): Trade {
  if (!preOpen(t)) throw new Error(`cannot change entry rules of a ${t.state} trade`);
  if (!enabledRules(rs, 'entry').some((r) => r.id === ruleId)) throw new Error(`${ruleId} is not an entry rule`);
  const entry_ticked = t.entry_ticked.includes(ruleId) ? t.entry_ticked.filter((id) => id !== ruleId) : [...t.entry_ticked, ruleId];
  const next = { ...t, entry_ticked };
  return { ...next, state: isTradeable(next, rs) ? 'TRADEABLE' : 'DRAFT' };
}

/** Reward:risk ratio; null until TP is known or when risk is zero. */
export function rr(entry: number, sl: number, tp: number | null): number | null {
  if (tp == null || entry === sl) return null;
  return Math.abs(tp - entry) / Math.abs(entry - sl);
}

export const RR_RULE = 'E7'; // stored id (shown number: ruleNo): "Not near a significant level; RR ≥ 2:1" — auto-unticked when RR < 2

export function openTrade(
  t: Trade,
  d: { entry_price: number; sl: number; tp: number | null; risk_pct: number | null; lots?: number | null },
  rs: RuleSet,
  now: string,
  opts: { override?: boolean } = {},
): Trade {
  if (!preOpen(t)) throw new Error(`cannot open a ${t.state} trade`);
  if (![d.entry_price, d.sl].every(Number.isFinite)) throw new Error('entry and stop loss are required');
  if (t.direction === 'long' ? d.sl >= d.entry_price : d.sl <= d.entry_price)
    throw new Error(`stop loss must be ${t.direction === 'long' ? 'below' : 'above'} entry for a ${t.direction}`);
  // A missing required rule doesn't block the trade if you confirm the override: the trade is opened and
  // the missing rules are recorded as broken, so it shows as a rule violation in your stats.
  const ratio = rr(d.entry_price, d.sl, d.tp);
  const entry_ticked = ratio != null && ratio < 2 ? t.entry_ticked.filter((id) => id !== RR_RULE) : t.entry_ticked;
  const missing = missingEntry({ ...t, entry_ticked }, rs);
  if (missing.length && !opts.override) throw new Error(`not tradeable (${missing.map(ruleNo).join(', ')}): confirm override`);
  // Re-opening after a step back keeps the original open time.
  return { ...t, ...d, entry_ticked, state: 'OPEN', opened_at: t.opened_at ?? now, override: missing.length > 0, broken_rules: missing };
}

const FRIDAY_CLOSE_UTC_HOUR = 22; // broker's Friday close (user decision, 2026-12-06)

/** True if a Friday close falls inside [opened, closed]. */
export function heldOverWeekend(opened: string, closed: string): boolean {
  // Find the first Friday 22:00 UTC after the open time; the trade was held over the weekend if it closed after it.
  const o = new Date(opened);
  const fri = new Date(Date.UTC(o.getUTCFullYear(), o.getUTCMonth(), o.getUTCDate(), FRIDAY_CLOSE_UTC_HOUR));
  fri.setUTCDate(fri.getUTCDate() + ((5 - fri.getUTCDay() + 7) % 7));
  if (fri <= o) fri.setUTCDate(fri.getUTCDate() + 7);
  return new Date(closed) >= fri;
}

/** R from the initial stop; null when the stop sits at entry (no risk to divide by). */
export const rMultiple = (exit: number, entry: number, sl: number) => (entry === sl ? null : (exit - entry) / (entry - sl));

export function closeTrade(
  t: Trade,
  c: { exit_price: number; closed_at: string; exit_reason: string; marks: Record<string, ExitMark>; pnl?: number | null; notes?: string | null; screenshot_url?: string | null },
  rs: RuleSet,
): Trade {
  if (t.state !== 'OPEN' || t.entry_price == null || t.sl == null || !t.opened_at) throw new Error(`cannot close a ${t.state} trade`);
  if (!(EXIT_REASONS as readonly string[]).includes(c.exit_reason)) throw new Error(`unknown exit reason: ${c.exit_reason}`);
  if (!Number.isFinite(c.exit_price)) throw new Error('exit price is required');
  if (new Date(c.closed_at) < new Date(t.opened_at)) throw new Error('exit time is before entry time');
  // X5 (no holding over the weekend) is marked broken automatically when the trade crossed the Friday close.
  const marks = { ...c.marks };
  if (heldOverWeekend(t.opened_at, c.closed_at)) marks.X5 = 'broken';
  const exitIds = enabledRules(rs, 'exit').map((r) => r.id);
  const marked = (m: ExitMark) => exitIds.filter((id) => marks[id] === m);
  if (!marked('followed').length && !marked('broken').length) throw new Error('mark at least one exit rule Followed or Broken');
  const entryBroken = t.broken_rules.filter((id) => !exitIds.includes(id));
  return {
    ...t, state: 'CLOSED', exit_price: c.exit_price, closed_at: c.closed_at, exit_reason: c.exit_reason,
    exit_ticked: marked('followed'), broken_rules: [...entryBroken, ...marked('broken')],
    // R = (exit − entry) / (entry − SL), signed correctly for both directions. e.g. long 2000, SL 1990, exit 2015 → +1.5R.
    result_r: rMultiple(c.exit_price, t.entry_price, t.sl),
    pnl: c.pnl ?? null, notes: c.notes ?? t.notes, screenshot_url: c.screenshot_url ?? t.screenshot_url,
  };
}

const clearedExit = () => ({ exit_price: null, closed_at: null, exit_reason: null, exit_ticked: [] as string[], result_r: null, pnl: null });

/** Step a not-yet-logged trade back so an earlier step can be edited: 'exit' = CLOSED → OPEN, 'entry' = back to the checklist. */
export function reopen(t: Trade, to: 'entry' | 'exit', rs: RuleSet): Trade {
  if (t.state === 'LOGGED') throw new Error('a logged trade is read-only');
  const exitIds = enabledRules(rs, 'exit').map((r) => r.id);
  if (to === 'exit') {
    if (t.state !== 'CLOSED') throw new Error(`cannot reopen the exit of a ${t.state} trade`);
    return { ...t, ...clearedExit(), state: 'OPEN', broken_rules: t.broken_rules.filter((id) => !exitIds.includes(id)) };
  }
  if (t.state !== 'OPEN' && t.state !== 'CLOSED') return t;
  const back = { ...t, ...clearedExit(), override: false, broken_rules: [] };
  return { ...back, state: isTradeable(back, rs) ? 'TRADEABLE' : 'DRAFT' };
}

// shortcut: direction wording kept in code because the stored v1 rule set has one sentence for both sides;
// move into rules.json (label_long/label_short) when Settings can edit rules.
const BY_DIRECTION: Record<string, Record<Direction, { label: string; text: string }>> = {
  E3: {
    long: { label: '4hr Dow structure supported from below by the 4hr 20sma (red)', text: 'Buy: the 4hr Dow structure should be supported from below by the 4hr 20sma (red).' },
    short: { label: '4hr Dow structure suppressed from above by the 4hr 20sma (red)', text: 'Sell: the 4hr Dow structure should be suppressed from above by the 4hr 20sma (red).' },
  },
};

/** Rule wording for the trade's direction (same rule id and version; only the displayed sentence differs). */
export const ruleText = (r: { id: string; label: string; text: string }, d: Direction) => BY_DIRECTION[r.id]?.[d] ?? { label: r.label, text: r.text };

export function logTrade(t: Trade, now: string): Trade {
  if (t.state !== 'CLOSED') throw new Error(`cannot log a ${t.state} trade`);
  return { ...t, state: 'LOGGED', logged_at: now };
}
