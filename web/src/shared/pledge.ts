// Promises: what the user locked themselves to for a period ("trade only gold for 6 months"). Shared by the app (blocking,
// badge) and the server (validation, pair list). Called Pledge in code because Promise is taken by JavaScript.
// Blocking covers LIVE only and never touches closing, logging or MT5 imports: a trade that was really taken is always recorded.
import type { Mode, Trade } from '../lib/trade';
import type { Mt5Doc } from './mt5';
import { parsePairs } from './settings';

export type PledgeDoc =
  | { kind: 'pairs'; pairs: string[] }
  | { kind: 'hours'; days: number[]; from: string; to: string } // days: 0 = Sunday; times UTC, `to` includes its minute
  | { kind: 'daily'; max: number }
  | { kind: 'rules' }
  | { kind: 'own'; text: string }; // a reminder: nothing to block
export interface Pledge { id: string; doc: PledgeDoc; starts_at: string; ends_at: string }
/** 1w, 1m, 3m, 6m, 12m or an end date (YYYY-MM-DD). */
export type Length = string;

export const MAX_ACTIVE = 10;
export const MAX_TEXT = 200;
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// Money and results are left to chance, so they can't be promised. A word check: it catches the obvious wordings only.
const RESULT = [
  /\b(win[\s-]?rate|(?<!take[\s-])profit|profitable|payout|earn)\b/i,
  /(?<!\b(a|an|the|each|every|one|after|big)\s+)\bwin(\s+(?!(wait|stop|pause|rest|take|then|no|only)\b)[\w']+){0,3}\s+\d/i, // "win about 7 of 10", not "after a win wait 30 minutes"
  /\b(make|gain|reach|grow|get|hit|double)\b.*([$€£₵]\s*\d|\d\s*(%|r\b|usd\b|dollars?\b|percent\b))/i,
];
const LIMIT = /\b(loss|losses|lose|losing|risk|drawdown|down)\b|(?<!\d\s*)-\s*\d/i; // "stop when I hit 2% loss" is something you do
/** Phrase by phrase, so a word about risk in one does not excuse a money goal in another. */
const isResult = (text: string) => text.split(/[,;]|\.\s|\b(?:and|with|then|but|while)\b/i).some((x) => !LIMIT.test(x) && RESULT.some((re) => re.test(x)));

/** Validates untrusted input. */
export function parsePledgeDoc(input: unknown): PledgeDoc {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  switch (o.kind) {
    case 'pairs': return { kind: 'pairs', pairs: parsePairs(o.pairs) };
    case 'hours': {
      const days = Array.isArray(o.days) ? [...new Set(o.days as number[])].sort((a, b) => a - b) : [];
      if (!days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error('Pick at least one day.');
      const { from, to } = o;
      if (typeof from !== 'string' || typeof to !== 'string' || !HHMM.test(from) || !HHMM.test(to)) throw new Error('Pick a start and an end time.');
      if (from >= to) throw new Error('The end time must be after the start time.');
      return { kind: 'hours', days, from, to };
    }
    case 'daily': {
      const max = o.max as number;
      if (!Number.isInteger(max) || max < 1 || max > 20) throw new Error('Trades a day: a whole number from 1 to 20.');
      return { kind: 'daily', max };
    }
    case 'rules': return { kind: 'rules' };
    case 'own': {
      const text = typeof o.text === 'string' ? o.text.trim() : '';
      if (!text || text.length > MAX_TEXT) throw new Error(`Write your target in up to ${MAX_TEXT} characters.`);
      if (isResult(text)) throw new Error('That is about money or a result, which nobody controls. Choose something you do.');
      return { kind: 'own', text };
    }
    default: throw new Error('Unknown kind of target.');
  }
}

export interface Converted { docs: PledgeDoc[]; length: Length | ''; missed: string }
/** The AI's version of the user's own words, checked: only promises the app can enforce, one of each kind. The user still reviews it. */
export function parseConverted(reply: unknown): Converted {
  let o: { promises?: unknown; length?: unknown; missed?: unknown };
  try {
    o = typeof reply === 'string' ? JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) : (reply as typeof o);
    if (!Array.isArray(o.promises)) throw new Error();
  } catch { throw new Error('The AI gave an answer the app could not read. Try again, or pick the kind of target yourself.'); }
  const docs: PledgeDoc[] = [];
  let bad = false;
  for (const x of o.promises as unknown[]) {
    try {
      const { days } = (x ?? {}) as { days?: unknown };
      const d = parsePledgeDoc(Array.isArray(days) ? { ...(x as object), days: days.map((n) => DAYS.indexOf(String(n).slice(0, 3))) } : x); // day names: the AI mixes up day numbers
      if (d.kind !== 'own' && !docs.some((y) => y.kind === d.kind)) docs.push(d);
    } catch { bad = true; }
  }
  if (bad && !docs.length) throw new Error('The AI gave an answer the app could not use. Say it another way, or pick the kind of target yourself.');
  const missed = typeof o.missed === 'string' ? o.missed.trim().slice(0, 300) : '';
  return { docs, length: ['1w', '1m', '3m', '6m', '12m'].includes(o.length as string) ? (o.length as string) : '', missed: missed || (bad ? 'one part the AI could not put into a rule' : '') };
}

const addMonths = (iso: string, n: number) => {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); // 31 Aug + 6 months = 28 Feb
  return d.toISOString();
};
export function endFor(startIso: string, length: Length): string {
  if (length === '1w') return new Date(Date.parse(startIso) + 7 * 86_400_000).toISOString();
  const months = { '1m': 1, '3m': 3, '6m': 6, '12m': 12 }[length];
  if (months) return addMonths(startIso, months);
  const end = `${length}T23:59:59.999Z`;
  const ms = Date.parse(end);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(length) || !Number.isFinite(ms) || new Date(ms).toISOString() !== end) throw new Error('Pick an end date.');
  if (length <= startIso.slice(0, 10)) throw new Error('The end date must be after today.');
  if (length > addMonths(startIso, 12).slice(0, 10)) throw new Error('A target can last 12 months at most.');
  return end;
}

/** A promise starts the moment it is locked, so only the end is compared: a device clock a little behind must not miss a new one. */
export const isActive = (p: Pledge, now: string) => now < p.ends_at;

const list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
const daysText = (d: number[]) => (d.length === 7 ? 'every day' : d.join() === '1,2,3,4,5' ? 'Monday to Friday' : list(d.map((x) => DAYS[x])));
export function title(d: PledgeDoc): string {
  switch (d.kind) {
    case 'pairs': return `Trade only ${list(d.pairs)}`;
    case 'hours': return `Enter trades only ${daysText(d.days)}, ${d.from}–${d.to} UTC`;
    case 'daily': return `At most ${d.max} ${d.max === 1 ? 'trade' : 'trades'} a day`;
    case 'rules': return 'Enter only when every entry rule is ticked';
    case 'own': return d.text;
  }
}
export function shortTitle(d: PledgeDoc): string {
  switch (d.kind) {
    case 'pairs': return d.pairs.length > 2 ? `${d.pairs.length} pairs only` : `${d.pairs.join(' + ')} only`;
    case 'hours': return `${d.from}–${d.to} UTC only`;
    case 'daily': return `Max ${d.max} a day`;
    case 'rules': return 'Every rule ticked';
    case 'own': return d.text;
  }
}
/** What the app will refuse, for the check screen. */
export function blocksText(d: PledgeDoc): string {
  switch (d.kind) {
    case 'pairs': return `Starting a live checklist on any pair except ${list(d.pairs)}.`;
    case 'hours': return `Opening a live trade at any time except ${daysText(d.days)}, ${d.from} to ${d.to} UTC.`;
    case 'daily': return `Opening live trade number ${d.max + 1} on the same day. A day runs from 00:00 to 24:00 UTC.`;
    case 'rules': return 'Opening a live trade while any required entry rule is unticked. "Take anyway" goes away.';
    case 'own': return 'Nothing. The app cannot check this one, so it only reminds you.';
  }
}

const CRYPTO = /^(BTC|ETH|SOL|XRP|LTC)/; // trades at the weekend too
/** Why these promises together would block every live trade (or say the same thing twice), else null. `pairs` = the list in Settings. */
export function clash(next: PledgeDoc, running: PledgeDoc[], pairs: string[]): string | null {
  if (next.kind === 'own' && running.some((d) => d.kind === 'own' && d.text.toLowerCase() === next.text.toLowerCase())) return 'You already have this target running.';
  if (next.kind !== 'hours' && next.kind !== 'pairs') return null;
  const all = [next, ...running];
  const hours = all.find((d) => d.kind === 'hours');
  const allowed = all.find((d) => d.kind === 'pairs')?.pairs ?? pairs;
  if (!hours || allowed.some((p) => CRYPTO.test(p))) return null;
  // Gold and forex: Sunday 22:00 to Friday 21:00 UTC is open all year (an hour more on one side in summer or winter).
  const open = hours.days.some((d) => (d >= 1 && d <= 4) || (d === 5 && hours.from < '21:00') || (d === 0 && hours.to >= '22:00'));
  return open ? null : `The market for ${list(allowed)} is closed at all of these times (${title(hours)}), so you could not enter a single live trade.`;
}
/** Something the user may not expect of this promise, said before it is locked. */
export const caution = (d: PledgeDoc): string | null =>
  d.kind === 'hours' ? 'A pending order that fills in MT5 outside these hours counts as broken. Cancel it before they end.'
    : d.kind === 'daily' ? `If you leave more than ${d.max} pending ${d.max === 1 ? 'order' : 'orders'} in MT5, each extra one that fills counts as broken.`
      : d.kind === 'rules' ? 'With a reward below 2:1, rule E7 counts as unticked, so that trade is blocked too.' : null;

const offPair = (d: PledgeDoc, pair: string) => d.kind === 'pairs' && !d.pairs.includes(pair);
const offHours = (d: PledgeDoc, at: string) =>
  d.kind === 'hours' && (!d.days.includes(new Date(at).getUTCDay()) || at.slice(11, 16) < d.from || at.slice(11, 16) > d.to);

const SLACK_MS = 5 * 60_000; // device clocks may run this far behind the server's
/** Started before the promise was locked: not held to it. */
const older = (p: Pledge, t: Trade) => Date.parse(t.created_at) < Date.parse(p.starts_at) - SLACK_MS;

export const blockedPair = (ps: Pledge[], pair: string, mode: Mode, now: string): Pledge | null =>
  (mode === 'LIVE' && ps.find((p) => isActive(p, now) && offPair(p.doc, pair))) || null;

interface Entry { pair: string; at: string; override: boolean }
/** Live trades really entered while the promise ran. A position and its trade are one entry; checklists older than the promise are left out. */
function entries(p: Pledge, trades: Trade[], mt5: Mt5Doc[]): Entry[] {
  const live = trades.filter((t) => t.mode === 'LIVE' && !t.deleted_at);
  const ids = new Set(live.map((t) => t.id));
  return [
    ...live.filter((t) => !older(p, t) && !!t.opened_at && t.opened_at >= p.starts_at && t.opened_at < p.ends_at).map((t) => ({ pair: t.pair, at: t.opened_at!, override: t.override })),
    ...mt5.filter((m) => !(m.trade_id && ids.has(m.trade_id)) && m.opened_at >= p.starts_at && m.opened_at < p.ends_at).map((m) => ({ pair: m.pair, at: m.opened_at, override: false })),
  ];
}

/** MT5 holds an open position that can only be this checklist's, though the import has not linked them (it links within 4 hours). */
function inMt5(t: Trade, trades: Trade[], mt5: Mt5Doc[]): boolean {
  const fits = (x: { pair: string; direction: string; opened_at: string | null }) => x.pair === t.pair && x.direction === t.direction && !!x.opened_at && x.opened_at >= t.created_at;
  const free = mt5.filter((m) => !m.trade_id && !m.closed_at && m.inbox !== 'dismissed' && fits(m)).length;
  const others = trades.filter((x) => x.id !== t.id && x.mode === 'LIVE' && !x.deleted_at && fits(x) && !mt5.some((m) => m.trade_id === x.id)).length; // opened by hand: one position each
  return free > others;
}

/** The promise that stops this entry, if any. `linked` = MT5 already holds the position: a real trade is never refused. */
export function blockedEntry(ps: Pledge[], t: Trade, ctx: { missing: string[]; linked: boolean; trades: Trade[]; mt5: Mt5Doc[] }, now: string): Pledge | null {
  if (t.mode !== 'LIVE' || ctx.linked || t.opened_at || inMt5(t, ctx.trades, ctx.mt5)) return null; // opened_at: stepped back to correct a trade that was already taken
  return ps.find((p) => {
    if (!isActive(p, now) || older(p, t)) return false;
    if (p.doc.kind === 'rules') return ctx.missing.length > 0;
    if (p.doc.kind === 'daily') return entries(p, ctx.trades.filter((x) => x.id !== t.id), ctx.mt5).filter((e) => e.at.slice(0, 10) === now.slice(0, 10)).length >= p.doc.max;
    return offPair(p.doc, t.pair) || offHours(p.doc, now);
  }) ?? null;
}

/**
 * The target that keeps a checklist from changing between backtest and live, if any. Once opened, the mode is part of the record
 * (switching would dodge a target, or lose the real entry time). A backtest older than the target would go live unchecked.
 */
export const modeLocked = (ps: Pledge[], t: Trade, to: Mode, now: string): Pledge | null =>
  (to !== t.mode && ps.find((p) => p.doc.kind !== 'own' && isActive(p, now) && (!!t.opened_at || (to === 'LIVE' && older(p, t))))) || null;

/** How many recorded trades went against the promise (calculated, never stored). */
export function breaks(p: Pledge, trades: Trade[], mt5: Mt5Doc[]): number {
  const all = entries(p, trades, mt5);
  const { doc } = p;
  if (doc.kind === 'daily') {
    const perDay = new Map<string, number>();
    for (const e of all) perDay.set(e.at.slice(0, 10), (perDay.get(e.at.slice(0, 10)) ?? 0) + 1);
    return [...perDay.values()].reduce((sum, c) => sum + Math.max(0, c - doc.max), 0);
  }
  return all.filter((e) => (doc.kind === 'rules' ? e.override : offPair(doc, e.pair) || offHours(doc, e.at))).length;
}
