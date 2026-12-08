import { Cloud, CloudOff, LogIn, RefreshCw, TriangleAlert } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { syncStatus } from '../lib/sync';

/** Sync state as text + icon (never colour alone). Expired login → click to sign in (via /api/signin, which the offline copy can't intercept). */
export function SyncPill() {
  const s = useSyncExternalStore(syncStatus.subscribe, syncStatus.get);
  const q = s.pending ? ` · ${s.pending} queued` : '';
  const [label, cls, Icon] =
    s.state === 'offline' ? [`Offline${q}`, 'warn', CloudOff]
    : s.state === 'auth' ? [`Sign in again${q}`, 'warn', LogIn]
    : s.state === 'error' ? [`Sync error${q}`, 'bad', TriangleAlert]
    : s.pending || s.state === 'syncing' ? [`Saving${q}`, '', RefreshCw]
    : ['Synced', 'ok', Cloud];
  const body = <><Icon className="icon" aria-hidden />{label}</>;
  // One live region that stays mounted, so the switch to "Sign in again" (a button) is announced too.
  return (
    <span role="status">
      {s.state === 'auth'
        ? <button className={`badge pill ${cls}`} onClick={() => location.assign(`/api/signin?to=${encodeURIComponent(location.pathname + location.search)}`)} title="Login expired: sign in again. Queued trades are kept.">{body}</button>
        : <span className={`badge pill ${cls}`} title={s.message}>{body}</span>}
    </span>
  );
}
