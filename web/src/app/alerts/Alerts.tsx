import { Bell, BellOff, CheckCheck, Eye, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { alertState, disableAlerts, enableAlerts, testAlert, type AlertState } from '../../lib/alerts';
import { db } from '../../lib/db';
import { useLive } from '../../lib/live';
import { useBackCloses } from '../controls';
import { markSeen } from '../../lib/sync';
import type { Note } from '../../shared/notify';
import './alerts.css';

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
};

/** Newest alerts first (the bell shows the last 30). */
export const useNotes = () => useLive(() => db.notes.orderBy('created_at').reverse().limit(30).toArray(), []) ?? [];

/** Trade ids and MT5 position ids that have an alert you haven't seen yet ("New"). */
export function useUnseen() {
  const unread = useLive(() => db.notes.filter((n) => !n.read_at).toArray(), []) ?? [];
  return {
    trade: (id: string) => unread.some((n) => n.trade_id === id),
    mt5: (id: string) => unread.some((n) => n.mt5_id === id),
    /** Opening a trade / acting on an Inbox row marks its alerts seen (read at call time, not from the last render). */
    seeTrade: (id: string) => void db.notes.where('trade_id').equals(id).filter((n) => !n.read_at).toArray().then(markSeen),
    seeMt5: (id: string) => void db.notes.where('mt5_id').equals(id).filter((n) => !n.read_at).toArray().then(markSeen),
  };
}

/** "New" until seen; then a quiet "Seen" mark. */
export const SeenMark = ({ isNew }: { isNew: boolean }) => isNew
  ? <span className="badge new" title="New: you haven't opened this yet">New</span>
  : <span className="seen" title="Seen"><Eye className="icon" aria-hidden /><span className="sr">Seen</span></span>;

/** Header bell: unread count, latest alerts, click to open (marks it seen), mark all seen. */
const WEEK = 7 * 86_400_000;
/** The backup reminder's text, or null when a full backup was downloaded in the last 7 days (or there is nothing yet). */
export function useBackupDue(): string | null {
  const state = useLive(async () => ({ last: (await db.meta.get('lastBackupAt'))?.value ?? null, n: await db.trades.count() + await db.weeks.count() }), []);
  if (!state || state.n === 0 || (state.last && Date.now() - Date.parse(state.last) < WEEK)) return null;
  const days = state.last ? Math.floor((Date.now() - Date.parse(state.last)) / 86_400_000) : null;
  return days == null ? 'You have not downloaded a backup yet.' : `Your last backup was ${days} days ago.`;
}

export function AlertBell() {
  const backup = useBackupDue();
  const notes = useNotes();
  const unread = notes.filter((n) => !n.read_at);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const bellBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); bellBtn.current?.focus(); } // focus back on the bell
      } else if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener('mousedown', close); addEventListener('keydown', close);
    return () => { removeEventListener('mousedown', close); removeEventListener('keydown', close); };
  }, [open]);
  useBackCloses(open, () => setOpen(false));
  const go = async (n: Note) => { await markSeen([n]); location.href = n.url; };
  return (
    <div className="bell" ref={box}>
      <button ref={bellBtn} className="btn btn-icon" aria-label={`Alerts${unread.length ? `: ${unread.length} new` : ''}`} aria-expanded={open} aria-controls="bell-pop" onClick={() => setOpen(!open)}>
        <Bell className="icon" aria-hidden />
        {unread.length > 0 && <span className="bell-count num" aria-hidden>{unread.length > 99 ? '99+' : unread.length}</span>}
      </button>
      {open && (
        <div id="bell-pop" className="bell-pop card" role="region" aria-label="Alerts">
          <header>
            <strong>Alerts</strong>
            <button className="btn btn-sm" aria-disabled={!unread.length} onClick={() => { if (unread.length) void markSeen(unread); }}><CheckCheck className="icon" aria-hidden />Mark all seen</button>
          </header>
          {backup && <p className="bell-backup" role="note">{backup} <a href="/settings#data-h">Download a full backup</a></p>}
          {notes.length === 0 ? <p className="muted bell-empty">No alerts yet. MT5 entries and closes, new Inbox trades and logged trades show up here.</p> : (
            <ul>
              {notes.map((n) => (
                <li key={n.id}>
                  <button className={`bell-item ${n.read_at ? '' : 'unread'}`} onClick={() => void go(n)}>
                    <span className="bell-dot" aria-hidden />
                    <span className="bell-text"><strong>{n.title}</strong><span className="muted">{n.body}</span></span>
                    <span className="muted bell-when">{n.read_at ? '' : <span className="sr">New. </span>}{ago(n.created_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <a className="bell-foot" href="/settings#alerts-h">Alert settings</a>
        </div>
      )}
    </div>
  );
}

const STATE_TEXT: Record<AlertState, string> = {
  on: 'On for this device.',
  off: 'Off on this device.',
  blocked: 'Blocked by the browser: allow notifications for this site (lock icon in the address bar → Notifications → Allow), then try again. In the phone app: Android Settings → Apps → TradeGate (or your browser) → Notifications → Allow.',
  unsupported: 'This browser cannot receive push alerts. On iPhone, add TradeGate to the Home Screen first (Share → Add to Home Screen) and open it from there.',
  'not-set-up': 'Push is not set up on the server yet.',
};

/** Settings: turn push alerts on/off for this device, send a test. */
export function AlertsPanel() {
  const [state, setState] = useState<AlertState | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void alertState().then(setState); }, []);
  const run = async (f: () => Promise<AlertState | string>) => {
    setBusy(true); setMsg('');
    const r = await f().catch((e: Error) => e.message);
    if (r in STATE_TEXT) setState(r as AlertState); else setMsg(r);
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    const r = await testAlert();
    setMsg(r ? `Test sent to ${r.devices} device${r.devices === 1 ? '' : 's'}. It also appears under the bell.` : 'Could not send the test.');
    setBusy(false);
  };
  return (
    <section className="card panel" aria-labelledby="alerts-h">
      <h2 id="alerts-h">Alerts</h2>
      <p className="muted">Get a notification when MT5 opens or closes a checklist trade (closed: mark the exit rules and log it), when a closed MT5 position lands in the Inbox, when a trade is logged on another device, and every day of the last week before a prop account reaches its inactivity limit (30 days without a trade, or the limit in its rules). Alerts also collect under the bell, and new trades show <strong>New</strong> until you open them.</p>
      <p className="mt5-status" role="status">{state == null ? 'Checking…' : <span className={state === 'on' ? 'ok' : state === 'off' ? '' : 'bad'}>{STATE_TEXT[state]}</span>}</p>
      <div className="row">
        {state === 'on'
          ? <button className="btn" disabled={busy} onClick={() => void run(disableAlerts)}><BellOff className="icon" aria-hidden />Turn off on this device</button>
          : <button className="btn btn-primary" disabled={busy || state === 'unsupported'} onClick={() => void run(enableAlerts)}><Bell className="icon" aria-hidden />Turn on alerts on this device</button>}
        <button className="btn" disabled={busy || state !== 'on'} onClick={() => void test()}><Send className="icon" aria-hidden />Send a test alert</button>
      </div>
      {msg && <p className="form-msg" role="status">{msg}</p>}
    </section>
  );
}
