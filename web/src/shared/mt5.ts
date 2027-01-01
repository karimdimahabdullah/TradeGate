// MT5 import: validate what the TradeGateSync EA sends, map broker symbols, match MT5 positions to checklist trades.
// Shared by the import Pages Function (entry matching) and the client (Inbox, exit prefill).
import { enabledRules, heldOverWeekend, isTradeable, missingEntry, openTrade, rMultiple, type Trade } from '../lib/trade';
import type { RuleSet } from './ruleset';
import { PRESETS, parseRules, type Challenge, type ChallengeRules } from './prop';

export interface Mt5Position {
  login: string; position_id: string; symbol: string; direction: 'long' | 'short';
  opened_at: string; open_price: number; sl: number | null; tp: number | null; lots: number;
  closed_at: string | null; close_price: number | null; profit: number | null; // net of commission and swap
  // sl = the INITIAL stop (entry deal) from EA 1.21; sl_now = the stop now / at the close (after trailing).
  // EA 1.20 and older send only `sl`, which is the current stop.
  sl_now?: number | null;
  // Highest and lowest price while it was open (EA 1.23+, closed positions, MT5's 1-minute bars). null = MT5 has no bars.
  high?: number | null; low?: number | null;
}
export type InboxState = 'open' | 'pending' | 'linked' | 'logged' | 'dismissed';
/** Stored per MT5 account + position ticket; `id` = `${login}-${position_id}`. */
export interface Mt5Doc extends Mt5Position {
  id: string; pair: string; trade_id: string | null; inbox: InboxState; created_at: string; updated_at: string; deleted_at: null;
}

const MAX = 500;
type Obj = Record<string, unknown>;
const time = (v: unknown, k: string): string => {
  const ms = typeof v === 'number' ? v * 1000 : typeof v === 'string' ? Date.parse(v) : NaN; // unix seconds (UTC) or ISO
  if (!Number.isFinite(ms) || ms < Date.UTC(2000, 0, 1) || ms > Date.now() + 86_400_000) throw new Error(`${k}: time required`);
  return new Date(ms).toISOString();
};
const price = (v: unknown, k: string, opt = false): number | null => {
  if (opt && (v == null || v === 0)) return null; // MT5 sends 0 for "no SL/TP"
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new Error(`${k}: positive number required`);
  return v;
};

/** Account details the EA sends with each post: broker names (for firm detection), first deposit, live balance/equity. */
export interface Mt5Account { company: string; server: string; deposit: number | null; depositAt: string | null; balance: number | null; equity: number | null; ea: string | null }

/**
 * Validates an untrusted EA body: { login, positions, company?, server?, first_deposit?, first_deposit_at?, balance?, equity? }.
 * At most 500 positions per request (the EA sends small batches). An empty list is the once-a-minute heartbeat.
 */
export function parseImport(input: unknown): { login: string; positions: Mt5Position[]; account: Mt5Account } {
  const b = (input && typeof input === 'object' ? input : {}) as Obj;
  const login = String(b.login ?? '');
  if (!/^\d{1,20}$/.test(login)) throw new Error('login: MT5 account number required');
  if (!Array.isArray(b.positions) || b.positions.length > MAX) throw new Error(`positions: list of at most ${MAX} required`);
  const positions = b.positions.map((x, i) => {
    const o = (x && typeof x === 'object' ? x : {}) as Obj;
    const at = `positions[${i}]`;
    const position_id = String(o.position_id ?? '');
    if (!/^\d{1,30}$/.test(position_id)) throw new Error(`${at}.position_id: ticket number required`);
    if (typeof o.symbol !== 'string' || !o.symbol.trim() || o.symbol.length > 30) throw new Error(`${at}.symbol: required`);
    const dir = o.direction === 'buy' || o.direction === 'long' ? 'long' : o.direction === 'sell' || o.direction === 'short' ? 'short' : null;
    if (!dir) throw new Error(`${at}.direction: buy or sell`);
    if (typeof o.lots !== 'number' || !Number.isFinite(o.lots) || o.lots <= 0 || o.lots > 10_000) throw new Error(`${at}.lots: above 0 required`);
    const closed_at = o.closed_at == null || o.closed_at === 0 ? null : time(o.closed_at, `${at}.closed_at`);
    if (o.profit != null && (typeof o.profit !== 'number' || !Number.isFinite(o.profit))) throw new Error(`${at}.profit: number or null`);
    return {
      login, position_id, symbol: o.symbol.trim(), direction: dir, opened_at: time(o.opened_at, `${at}.opened_at`), open_price: price(o.open_price, `${at}.open_price`)!,
      sl: price(o.sl, `${at}.sl`, true), tp: price(o.tp, `${at}.tp`, true), lots: o.lots,
      ...(o.sl_now === undefined ? {} : { sl_now: price(o.sl_now, `${at}.sl_now`, true) }),
      ...(o.high === undefined ? {} : { high: price(o.high, `${at}.high`, true), low: price(o.low, `${at}.low`, true) }),
      closed_at, close_price: closed_at ? price(o.close_price, `${at}.close_price`) : null, profit: (o.profit as number | null) ?? null,
    } satisfies Mt5Position;
  });
  const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');
  const dep = typeof b.first_deposit === 'number' && Number.isFinite(b.first_deposit) && b.first_deposit > 0 ? b.first_deposit : null;
  const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const account: Mt5Account = {
    company: str(b.company), server: str(b.server), deposit: dep, depositAt: dep != null && b.first_deposit_at != null ? time(b.first_deposit_at, 'first_deposit_at') : null,
    balance: fin(b.balance), equity: fin(b.equity), ea: /^\d+\.\d+$/.test(String(b.ea ?? '')) ? String(b.ea) : null, // EA 1.21+
  };
  return { login, positions, account };
}

const INBOX: InboxState[] = ['open', 'pending', 'linked', 'logged', 'dismissed'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** Validates a whole stored position (backup file, or a restored one sent to a server that lost it). */
export function parseMt5Doc(input: unknown, id: string): Mt5Doc {
  const o = (input && typeof input === 'object' ? input : {}) as Obj;
  const p = parseImport({ login: o.login, positions: [o] }).positions[0];
  if (o.id !== id || `${p.login}-${p.position_id}` !== id) throw new Error('id: must be login-position');
  if (typeof o.pair !== 'string' || !/^[A-Z0-9.]{1,30}$/.test(o.pair)) throw new Error('pair: required');
  if (!INBOX.includes(o.inbox as InboxState)) throw new Error('inbox: unknown state');
  if (o.trade_id != null && (typeof o.trade_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(o.trade_id))) throw new Error('trade_id: UUID or null');
  for (const k of ['created_at', 'updated_at']) if (typeof o[k] !== 'string' || !ISO.test(o[k] as string)) throw new Error(`${k}: ISO UTC timestamp required`);
  return { ...p, id, pair: o.pair, trade_id: (o.trade_id as string | null) ?? null, inbox: o.inbox as InboxState, created_at: o.created_at as string, updated_at: o.updated_at as string, deleted_at: null };
}

// Firm names as they appear in MT5 company / server names (letters only, lower case) → TradeGate preset firm.
const FIRM_KEYS: [RegExp, string][] = [
  [/fundingpips/, 'FundingPips'], [/ftmo/, 'FTMO'], [/fundednext|growthnext/, 'FundedNext'], [/the5ers|fivepercent/, 'The5ers'],
  [/alphacapital|acgmarkets/, 'Alpha Capital Group'], [/fxify/, 'FXIFY'], [/blueguardian/, 'Blue Guardian'], [/maven/, 'Maven Trading'],
  [/topstep/, 'Topstep'], [/apextrader|apexfunding/, 'Apex Trader Funding'],
];

/** The prop firm behind an MT5 account, from its company or server name; null for an ordinary broker. */
export function detectFirm(company: string, server: string): string | null {
  const s = `${company} ${server}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  return FIRM_KEYS.find(([re]) => re.test(s))?.[1] ?? null;
}

/**
 * A prop account seen for the first time (user decision: auto-create): the firm's Phase 1 preset sized by the first deposit
 * (nearest listed size for fixed-size futures programs), started on the deposit date, linked to the MT5 login. Editable later.
 */
export function autoChallenge(o: { firm: string; login: string; deposit: number | null; depositAt: string | null; id: string; now: string }): Challenge | null {
  if (o.deposit == null || !o.depositAt) return null;
  const presets = PRESETS.filter((p) => p.firm === o.firm);
  const p = presets.find((x) => x.phase === 'Phase 1') ?? presets[0];
  if (!p) return null;
  const pct = p.sizes.includes(10_000) && p.sizes.includes(25_000); // percentage presets accept any size
  const size = pct ? Math.round(o.deposit) : p.sizes.reduce((a, b) => (Math.abs(b - o.deposit!) < Math.abs(a - o.deposit!) ? b : a));
  let rules: ChallengeRules;
  try { rules = parseRules(p.rules(size)); } catch { return null; }
  const k = size >= 1000 ? `${+(size / 1000).toFixed(1)}K` : String(size);
  return {
    id: o.id, name: `${o.firm} ${k} ${p.phase}`, firm: o.firm, phase: p.phase, start_date: o.depositAt.slice(0, 10), rules, txns: [],
    mt5_login: o.login, created_at: o.now, updated_at: o.now, deleted_at: null,
  };
}

/** The EA version that sends the initial stop separately (`sl` + `sl_now`). Older EAs: R may use a trailed stop. */
export const EA_CURRENT = '1.23'; // 1.23: highest and lowest price during each trade
export const eaOutdated = (v: string | null | undefined) => !v || Number(v) < Number(EA_CURRENT);

const ALIASES: Record<string, string> = { GOLD: 'XAUUSD', SILVER: 'XAGUSD' };

/** Broker symbol → TradeGate pair: "XAUUSD.m" / "xauusdm" / "GOLD" → "XAUUSD"; unknown symbols keep their letters and digits. */
export function normalizeSymbol(symbol: string, pairs: string[]): string {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const alias = Object.keys(ALIASES).find((a) => s.startsWith(a)); // "GOLD.i" → GOLDI → XAUUSD
  if (alias) return ALIASES[alias];
  const known = pairs.find((p) => s.startsWith(p));
  if (known) return known;
  return /^[A-Z]{6}[A-Z]?$/.test(s) ? s.slice(0, 6) : s; // FX with a one-letter broker suffix
}

const MIN = 60_000;
/**
 * The checklist trade an MT5 position belongs to: same pair, direction and account (LIVE, not deleted, not linked yet).
 * A checklist still before entry matches if started up to 4 h before (or 15 min after) the MT5 entry, or up to 7 days before when
 * every required rule is ticked and the MT5 position is still open (a half-filled plan never swallows an unplanned trade); an open trade matches if
 * its open time is within 15 min, or if you opened it by hand later, while the MT5 position was running, at about its price. A finished (closed/logged) trade only matches a finished MT5 position whose open AND close
 * are within 15 min of it (history backfill), so a new entry never attaches to a trade already logged. The closest wins.
 */
export function findMatch(p: Pick<Mt5Position, 'direction' | 'opened_at' | 'closed_at' | 'open_price'> & { pair: string }, trades: Trade[], accountId: string | null, linked: Set<string>, rs?: RuleSet): Trade | undefined {
  const open = Date.parse(p.opened_at);
  let best: { t: Trade; d: number } | undefined;
  for (const t of trades) {
    if (t.mode !== 'LIVE' || t.deleted_at || t.pair !== p.pair || t.direction !== p.direction || (t.account_id ?? null) !== accountId || linked.has(t.id)) continue;
    // d = time gap between the MT5 entry and the checklist trade; the smallest gap wins.
    let d: number;
    if (t.state === 'DRAFT' || t.state === 'TRADEABLE') {
      const c = Date.parse(t.created_at);
      // The stored state can be older than the rules: a checklist whose last open rule was removed is ready too.
      const ready = (t.state === 'TRADEABLE' || (!!rs && isTradeable(t, rs))) && !p.closed_at;
      if (c < open - (ready ? 7 * 24 : 4) * 60 * MIN || c > open + 15 * MIN) continue;
      d = Math.abs(open - c);
    } else {
      if (!t.opened_at) continue;
      d = Math.abs(open - Date.parse(t.opened_at));
      const byHand = t.state === 'OPEN' && t.entry_price != null && Math.abs(t.entry_price - p.open_price) <= p.open_price * 0.0002 // about $0.70 on gold at 3500, so another position nearby isn't taken for it
        && t.opened_at > p.opened_at && (!p.closed_at || t.opened_at < p.closed_at);
      if (d > 15 * MIN && !byHand) continue;
      if (t.state === 'CLOSED' || t.state === 'LOGGED') {
        if (!p.closed_at || !t.closed_at || Math.abs(Date.parse(p.closed_at) - Date.parse(t.closed_at)) > 15 * MIN) continue;
      }
    }
    if (!best || d < best.d) best = { t, d };
  }
  return best?.t;
}

/**
 * The running MT5 position a checklist you are about to open by hand belongs to: same pair, direction and account, not linked yet.
 * It must have opened after you started the checklist (up to 7 days; 15 min of slack), or it is an earlier trade still running beside
 * a new plan. Only when there is exactly one: with two it could be the wrong one.
 */
export function runningFill(t: Trade, docs: Mt5Doc[], accountOf: (login: string) => string | null): Mt5Doc | undefined {
  if (t.mode !== 'LIVE') return undefined;
  const age = (d: Mt5Doc) => Date.parse(d.opened_at) - Date.parse(t.created_at);
  const fits = docs.filter((d) => age(d) >= -15 * MIN && age(d) <= 7 * 1440 * MIN && d.inbox === 'open' && !d.trade_id && !d.closed_at && d.pair === t.pair && d.direction === t.direction && accountOf(d.login) === (t.account_id ?? null));
  return fits.length === 1 ? fits[0] : undefined;
}

/** The entry to store: MT5's own price when you typed about the same one (0.5%, about $18 on gold at 3500), else yours. */
export const entryOf = (typed: number, fill: Pick<Mt5Position, 'open_price'> | undefined) =>
  (fill && Math.abs(typed - fill.open_price) <= fill.open_price * 0.005 ? fill.open_price : typed);

/**
 * MT5 entry → the matched checklist trade. Before entry: opened with MT5's price/SL/TP/lots/time (unticked required rules are
 * recorded as an override: the trade was taken, so it is never dropped). Already open: exact price, lots and time.
 * Returns null when nothing changes (closed/logged trades, or no SL in MT5 so R can't be set).
 */
export function applyEntry(t: Trade, p: Mt5Position, rs: RuleSet, firstLink = true): Trade | null {
  if (t.state === 'OPEN') {
    // R uses the initial stop: MT5's stop is taken on first link only (a trailed stop would flip a win negative), and not when
    // you opened the trade by hand much later than MT5 did: its stop may be trailed by then, yours is the one you typed.
    const takeSl = firstLink && !!t.opened_at && Math.abs(Date.parse(t.opened_at) - Date.parse(p.opened_at)) <= 15 * MIN;
    const next = { ...t, entry_price: p.open_price, lots: p.lots, opened_at: p.opened_at, sl: takeSl ? p.sl ?? t.sl : t.sl, tp: p.tp ?? t.tp };
    const same = next.entry_price === t.entry_price && next.lots === t.lots && next.opened_at === t.opened_at && next.sl === t.sl && next.tp === t.tp;
    return same ? null : next; // nothing changed → no write, no re-sync on every EA resend
  }
  if ((t.state !== 'DRAFT' && t.state !== 'TRADEABLE') || p.sl == null) return null;
  try {
    return openTrade(t, { entry_price: p.open_price, sl: p.sl, tp: p.tp, risk_pct: t.risk_pct, lots: p.lots }, rs, p.opened_at, { override: true });
  } catch {
    return null; // e.g. SL on the wrong side for the checklist's direction: leave it for the user
  }
}

/**
 * MT5 closed a linked OPEN trade: close it with MT5's exit, time, net P&L and lots (user choice: "auto close, you log").
 * Exit rules stay unmarked for the user to review before logging; X5 is recorded if held past the Friday close.
 */
export function autoClose(t: Trade, p: Mt5Position, rs: RuleSet): Trade | null {
  if (t.state !== 'OPEN' || !p.closed_at || p.close_price == null || t.entry_price == null || t.sl == null || !t.opened_at) return null;
  const exitIds = enabledRules(rs, 'exit').map((r) => r.id);
  // R = (exit − entry) / (entry − SL). One formula for both directions: for a short both parts flip sign.
  // e.g. long 2000, SL 1990, exit 2020 → 20 / 10 = +2R. A close stamped before the open (clock skew) is clamped to the open.
  const closed_at = p.closed_at < t.opened_at ? t.opened_at : p.closed_at;
  return {
    ...t, state: 'CLOSED', exit_price: p.close_price, closed_at, exit_reason: guessExitReason(p, t.sl), exit_ticked: [],
    broken_rules: [...t.broken_rules.filter((id) => !exitIds.includes(id)), ...(heldOverWeekend(t.opened_at, closed_at) ? ['X5'] : [])],
    result_r: rMultiple(p.close_price, t.entry_price, t.sl), pnl: p.profit ?? t.pnl, lots: t.lots ?? p.lots,
  };
}

/** Exit reason when MT5 closed at (about) the SL or TP; null otherwise (the user picks). */
export function guessExitReason(p: Pick<Mt5Position, 'sl' | 'sl_now' | 'tp' | 'close_price' | 'open_price'>, initialSl?: number | null): 'SL hit' | 'TP hit' | 'trailed stop' | null {
  if (p.close_price == null) return null;
  // Within 0.02% of the price (about $0.40 on gold at 2000) counts as "at" the level: slippage and spread move the fill.
  const tol = p.open_price * 0.0002;
  // Closed at MT5's stop: if that stop was moved away from the initial one, you trailed it (by structure).
  const stop = p.sl_now ?? p.sl; // the stop at the close (EA 1.21 sends it separately from the initial stop)
  const first = initialSl ?? p.sl;
  if (stop != null && Math.abs(p.close_price - stop) <= tol) return first != null && Math.abs(stop - first) > tol ? 'trailed stop' : 'SL hit';
  if (p.tp != null && Math.abs(p.close_price - p.tp) <= tol) return 'TP hit';
  return null;
}

/** Inbox → "Log as no checklist": a logged LIVE trade with every required entry rule recorded as broken. */
export function noChecklistTrade(p: Mt5Position & { pair: string }, rs: RuleSet, accountId: string | null, id: string, now: string, slTyped?: number): Trade {
  if (!p.closed_at || p.close_price == null) throw new Error('only closed MT5 positions can be logged');
  const sl = slTyped ?? p.sl ?? null; // the initial stop you typed wins: MT5 only keeps the last (trailed) one
  const base: Trade = {
    id, mode: 'LIVE', pair: p.pair, direction: p.direction, state: 'LOGGED', rules_version: rs.version, entry_ticked: [], override: true, broken_rules: [],
    entry_price: p.open_price, sl, tp: p.tp, risk_pct: null, opened_at: p.opened_at, exit_price: p.close_price, closed_at: p.closed_at,
    exit_reason: guessExitReason(p, sl), exit_ticked: [], result_r: sl != null && sl !== p.open_price ? (p.close_price - p.open_price) / (p.open_price - sl) : null,
    pnl: p.profit, notes: `Imported from MT5 position ${p.position_id} without a checklist.`, screenshot_url: null,
    created_at: now, updated_at: now, logged_at: now, deleted_at: null, account_id: accountId, lots: p.lots,
  };
  return { ...base, broken_rules: missingEntry(base, rs) };
}

/** The MT5 account the EA reported most recently (the one you're trading on now), or null if none has reported. */
export const newestLogin = (accounts: { login: string; at: string }[]): string | null =>
  accounts.reduce<{ login: string; at: string } | null>((best, a) => (!best || a.at > best.at ? a : best), null)?.login ?? null;

/** The newest challenge with that MT5 login, as the server import picks it (undefined = personal account). */
export const challengeFor = <C extends { mt5_login?: string | null; deleted_at: string | null; created_at: string }>(cs: C[], login: string) =>
  cs.filter((c) => !c.deleted_at && c.mt5_login === login).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
