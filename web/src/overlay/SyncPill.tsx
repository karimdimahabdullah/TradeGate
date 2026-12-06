import { Cloud, CloudOff, LogIn, RefreshCw, TriangleAlert } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { syncStatus } from '../lib/sync';

/** Sync state as text + icon (never colour alone). Expired login → click to reload and sign in. */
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
  return s.state === 'auth'
    ? <button className={`badge pill ${cls}`} onClick={() => location.reload()} title="Login expired: reload to sign in. Queued trades are kept.">{body}</button>
    : <span className={`badge pill ${cls}`} title={s.message} role="status">{body}</span>;
}
