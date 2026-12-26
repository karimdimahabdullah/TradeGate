import { TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/db';
import { useLive } from '../../lib/live';
import { IDLE_WARN, idleClocks, type IdleClock } from '../../lib/prop';
import './idle.css';

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Days since the last trade: one card, one slim row per active prop account, the most urgent first. */
export function IdleTimers() {
  const data = useLive(async () => ({ challenges: await db.challenges.toArray(), trades: await db.trades.toArray(), docs: await db.mt5.toArray() }), []);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const minute = Math.floor(now.getTime() / 60_000); // the seconds tick on their own; the accounts are re-read once a minute
  const clocks = useMemo(() => (data ? idleClocks(data.challenges, data.trades, data.docs) : []), [data, minute]);
  if (!clocks.length) return null;
  return (
    <section className="card idle" aria-labelledby="idle-h">
      <header><h2 id="idle-h">Since your last trade</h2><p className="muted">Warns in the last {IDLE_WARN} days of each account's limit</p></header>
      <ul>{clocks.map((c) => <Row key={c.challenge?.id ?? 'live'} c={c} now={now.getTime()} />)}</ul>
    </section>
  );
}

const MAX_BARS = 60; // one bar per day up to here; longer limits share the bars out

function Row({ c, now }: { c: IdleClock; now: number }) {
  const s = Math.max(0, Math.floor((now - Date.parse(c.since)) / 1000)) % 86_400;
  const hms = [s / 3600, (s % 3600) / 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
  const bars = Math.min(c.limit, MAX_BARS);
  return (
    <li className={`idle-row idle-${c.state}`}>
      <p className="idle-n"><strong>{c.days}</strong> {c.days === 1 ? 'day' : 'days'} <span className="idle-hms num" aria-hidden>{hms}</span></p>
      <p className="idle-who"><strong>{c.challenge?.name ?? 'All live trades'}</strong><span className="muted">{c.traded ? 'Last trade' : 'No trade yet, started'} {date(c.since)}</span></p>
      <div className="idle-bars" style={{ gridTemplateColumns: `repeat(${bars}, minmax(0, 1fr))` }} aria-hidden>
        {Array.from({ length: bars }, (_, i) => (i * c.limit) / bars).map((day) => <i key={day} className={day < c.days ? 'spent' : day >= c.limit - IDLE_WARN ? 'last' : ''} />)}
      </div>
      <p className="idle-left" role={c.state === 'ok' ? undefined : 'status'}>
        <strong>{c.state !== 'ok' && <TriangleAlert className="icon" aria-hidden />}{c.left > 0 ? `${c.left} day${c.left === 1 ? '' : 's'} left` : 'Limit passed'}</strong>
        <span className="muted">{c.left > 0 ? `of ${c.limit} · trade by ${date(c.deadline)}` : 'Check with the firm'}</span>
      </p>
    </li>
  );
}
