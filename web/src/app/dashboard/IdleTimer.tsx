import { TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { db } from '../../lib/db';
import { useLive } from '../../lib/live';
import { IDLE_LIMIT, IDLE_WARN, idleClocks, type IdleClock } from '../../lib/prop';
import './idle.css';

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const plural = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

/** Days since the last trade, one hourglass per active prop account (30 days without a trade = suspended). */
export function IdleTimers() {
  const data = useLive(async () => ({ challenges: await db.challenges.toArray(), trades: await db.trades.toArray(), docs: await db.mt5.toArray() }), []);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const minute = Math.floor(now.getTime() / 60_000); // the seconds tick on their own; the accounts are re-read once a minute
  const clocks = useMemo(() => (data ? idleClocks(data.challenges, data.trades, data.docs) : []), [data, minute]);
  return <>{clocks.map((c) => <IdleTimer key={c.challenge?.id ?? 'live'} c={c} now={now.getTime()} />)}</>;
}

function IdleTimer({ c, now }: { c: IdleClock; now: number }) {
  const s = Math.max(0, Math.floor((now - Date.parse(c.since)) / 1000)) % 86_400;
  const hms = [s / 3600, (s % 3600) / 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
  const name = c.challenge?.name ?? 'Your account';
  return (
    <section className={`card idle ${c.state}`} aria-label={`Inactivity timer: ${name}`}>
      <Hourglass left={c.left / IDLE_LIMIT} />
      <div className="idle-main">
        <h2>{c.traded ? 'Since your last trade' : 'No trade yet since the start'}</h2>
        <p className="idle-n"><strong>{c.days}</strong> <span>{c.days === 1 ? 'day' : 'days'}</span> <span className="idle-hms num" aria-hidden>{hms}</span></p>
        <p className="muted">{c.challenge && <>{name} · </>}{c.traded ? 'last trade' : 'started'} {date(c.since)}</p>
      </div>
      <div className="idle-side">
        <p className="idle-left"><strong>{c.left > 0 ? `${plural(c.left)} left` : 'Limit passed'}</strong>{c.left > 0 && <span className="muted">trade by {date(c.deadline)}</span>}</p>
        <div className="idle-bars" aria-hidden>
          {Array.from({ length: IDLE_LIMIT }, (_, i) => <i key={i} className={`${i < c.days ? 'spent' : ''} ${i >= IDLE_LIMIT - IDLE_WARN ? 'last' : ''}`} />)}
        </div>
        {c.state === 'ok' ? <p className="muted">Prop firms suspend an account after {IDLE_LIMIT} days without a trade.</p> : (
          <p className="idle-warn" role="status"><TriangleAlert className="icon" aria-hidden />{c.state === 'warn'
            ? `Place a trade on ${c.challenge ? name : 'your account'} by ${date(c.deadline)}, or the firm may suspend it for inactivity.`
            : `${IDLE_LIMIT} days have passed without a trade. ${name} may already be suspended: check with the firm.`}</p>
        )}
      </div>
    </section>
  );
}

const GLASS = 'M24 20H96C96 60 65 72 63 90C65 108 96 120 96 160H24C24 120 55 108 57 90C55 72 24 60 24 20Z';
/** Gold sand: `left` (0–1) is still in the top bulb. Square roots because the bulbs narrow to the neck, so the areas stay true. */
function Hourglass({ left }: { left: number }) {
  const id = useId();
  const top = 90 - 64 * Math.sqrt(left);
  const pile = 160 - 64 * (1 - Math.sqrt(left));
  return (
    <svg className="idle-glass" viewBox="0 0 120 180" aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="1"><stop offset="0" className="g-hi" /><stop offset="0.5" className="g-mid" /><stop offset="1" className="g-lo" /></linearGradient>
        <clipPath id={`${id}c`}><path d={GLASS} /></clipPath>
      </defs>
      <path d={GLASS} className="glass" />
      <g clipPath={`url(#${id}c)`} fill={`url(#${id}g)`}>
        {left > 0 && <path d={`M20 ${top}Q60 ${top + 7} 100 ${top}V90H20Z`} />}
        {left < 1 && <path d={`M20 ${pile + 5}Q60 ${pile - 9} 100 ${pile + 5}V162H20Z`} />}
        {left > 0 && <line x1="60" x2="60" y1="88" y2={left < 1 ? pile : 160} className="stream" />}
      </g>
      <path d={GLASS} className="rim" />
      <path d="M33 30C35 50 47 62 53 72M33 150C34 138 40 128 47 120" className="shine" />
      <rect x="14" y="8" width="92" height="12" rx="4" fill={`url(#${id}g)`} />
      <rect x="14" y="160" width="92" height="12" rx="4" fill={`url(#${id}g)`} />
    </svg>
  );
}
