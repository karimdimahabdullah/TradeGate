// Alerts: which events notify you (bell + push), shared by the Pages Functions that create them and the client that shows them.
// Note ids are built from the event + trade/position id (e.g. mt5_closed:<trade id>), so the same event is stored once
// even if the EA sends the position again; the server uses INSERT OR IGNORE on that id.
import { fmtR } from '../lib/format';
import type { IdleClock } from '../lib/prop';
import type { Trade } from '../lib/trade';
import type { InboxState, Mt5Position } from './mt5';

export type NoteKind = 'mt5_open' | 'mt5_closed' | 'inbox' | 'logged' | 'idle' | 'test';
/** One alert. `read_at` null = not seen yet; a trade with an unread note shows as "New". id is deterministic, so resends never duplicate. */
export interface Note {
  id: string; kind: NoteKind; title: string; body: string; url: string; trade_id: string | null; mt5_id: string | null;
  created_at: string; updated_at: string; read_at: string | null; deleted_at: null;
  device?: string | null; // the device that caused it (it marks the note seen itself; the others show it as New)
}

const RECENT_MS = 24 * 3_600_000; // older Inbox arrivals are history backfill: stored silently, no alert
const dir = (d: 'long' | 'short') => (d === 'long' ? 'buy' : 'sell');
const usd = (v: number | null) => (v == null ? '' : ` · ${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const note = (o: Omit<Note, 'created_at' | 'updated_at' | 'read_at' | 'deleted_at'>, now: string): Note =>
  ({ ...o, created_at: now, updated_at: now, read_at: null, deleted_at: null });

/** Alerts from one imported MT5 position: entry filled a checklist trade, MT5 closed a linked trade, or a recent close landed in the Inbox. */
export function importNotes(o: {
  before?: Trade; after?: Trade; prevInbox: InboxState | undefined; inbox: InboxState; pos: Mt5Position & { pair: string }; mt5Id: string; now: string;
}): Note[] {
  const { before: b, after: a, pos: p, mt5Id, now } = o;
  const name = `${p.pair} ${dir(p.direction)}`;
  const out: Note[] = [];
  if (b && a && (b.state === 'DRAFT' || b.state === 'TRADEABLE') && a.state === 'OPEN') {
    out.push(note({ id: `mt5_open:${a.id}`, kind: 'mt5_open', title: `${name} entered in MT5`, body: `${p.lots} lots at ${p.open_price}: your checklist trade is now open.`, url: '/overlay', trade_id: a.id, mt5_id: mt5Id }, now));
  }
  if (b && a && b.state === 'OPEN' && a.state === 'CLOSED') {
    out.push(note({ id: `mt5_closed:${a.id}`, kind: 'mt5_closed', title: `${name} closed in MT5${usd(p.profit)}`, body: 'Mark the exit rules and log it.', url: '/overlay', trade_id: a.id, mt5_id: mt5Id }, now));
  }
  if (o.inbox === 'pending' && o.prevInbox !== 'pending' && p.closed_at && Date.parse(now) - Date.parse(p.closed_at) <= RECENT_MS) {
    out.push(note({ id: `inbox:${mt5Id}`, kind: 'inbox', title: `${name} closed in MT5${usd(p.profit)}`, body: 'No checklist matched: it is waiting in the MT5 Inbox.', url: '/trades#mt5-h', trade_id: null, mt5_id: mt5Id }, now));
  }
  return out;
}

/** A trade just became LOGGED: alert your other devices (`device` logged it, so it marks this seen on its own). */
export function loggedNote(prev: Pick<Trade, 'state'> | null | undefined, next: Trade, now: string, device: string | null): Note | null {
  if (next.state !== 'LOGGED' || prev?.state === 'LOGGED' || next.deleted_at) return null;
  return note({ id: `logged:${next.id}`, kind: 'logged', title: `${next.pair} ${dir(next.direction)} logged · ${fmtR(next.result_r)}`, body: next.pnl == null ? 'Added to your trade log.' : `Added to your trade log${usd(next.pnl)}.`, url: `/trades?t=${next.id}`, trade_id: next.id, mt5_id: null, device }, now);
}

/** An account has a week or less before the firm's inactivity limit. One alert a day: the id holds the last trade's time, the limit (changing it starts a new countdown) and the days left (0 = the limit passed, said once). */
export function idleNote(c: IdleClock, now: string): Note | null {
  if (c.state === 'ok') return null;
  const by = new Date(c.deadline).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return note({
    id: `idle:${c.challenge?.id ?? 'live'}:${c.since}:${c.limit}:${c.left}`, kind: 'idle', url: '/dashboard', trade_id: null, mt5_id: null,
    title: c.state === 'over' ? `${c.days} days without a trade` : `${c.left} day${c.left === 1 ? '' : 's'} left to place a trade`,
    body: `${c.challenge?.name ?? 'Your account'}: ${c.state === 'over' ? `the ${c.limit}-day limit has passed. Check with the firm.` : `trade by ${by} or the firm may suspend it for inactivity.`}`,
  }, now);
}
