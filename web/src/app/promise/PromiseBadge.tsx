// The promise badge: a glowing glass card at the top of every page that folds to a pill, and the seal in the overlay.
import { BadgeCheck, ChevronUp, Plus } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { db } from '../../lib/db';
import { useLive } from '../../lib/live';
import { fmtDay, pledgeFlash, usePledges } from '../../lib/pledges';
import { breaks, isActive, MAX_ACTIVE, shortTitle, title, type Pledge } from '../../shared/pledge';
import { PromiseDialog } from './PromiseDialog';
import './promise.css';

const OPEN_MS = 20_000; // how long the badge stays open when the app opens
const FLASH_MS = 6_000;
const DAY = 86_400_000;
const ENDED_SHOWN_MS = 7 * DAY; // a finished promise stays on the badge for a week
const UNTIL = 'tg-promise-open'; // sessionStorage: every page is a fresh load, so the time left carries over

/** Running promises (soonest to end first), then the ones that ended in the last week. */
function shown(all: Pledge[], now: number) {
  const iso = new Date(now).toISOString(), week = new Date(now - ENDED_SHOWN_MS).toISOString();
  const byEnd = (a: Pledge, b: Pledge) => a.ends_at.localeCompare(b.ends_at);
  return [...all.filter((p) => isActive(p, iso)).sort(byEnd), ...all.filter((p) => p.ends_at <= iso && p.ends_at > week).sort(byEnd)];
}
const daysLeft = (p: Pledge, now: number) => { const d = Math.ceil((Date.parse(p.ends_at) - Math.max(now, Date.parse(p.starts_at))) / DAY); return `${d} ${d === 1 ? 'day' : 'days'}`; };

/** The time, refreshed each minute: days left, and a promise that ends while the page is open. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

/** The latest block, for FLASH_MS after it happened. */
function useFlash() {
  const flash = useSyncExternalStore(pledgeFlash.subscribe, pledgeFlash.get);
  const [over, setOver] = useState(flash?.n ?? 0); // one from before this badge appeared is old news
  useEffect(() => {
    if (!flash || flash.n === over) return;
    const t = setTimeout(() => setOver(flash.n), FLASH_MS);
    return () => clearTimeout(t);
  }, [flash, over]);
  return flash && flash.n !== over ? flash : null;
}

export function PromiseBadge() {
  const all = usePledges();
  const now = useNow();
  const flash = useFlash();
  const [until, setUntil] = useState(() => {
    const kept = sessionStorage.getItem(UNTIL);
    return kept === null ? Date.now() + OPEN_MS : Number(kept);
  });
  const [open, setOpen] = useState(() => until > Date.now());
  const [held, setHeld] = useState(false); // pointed at, touched or focused: never folds under your hand
  const [adding, setAdding] = useState(false);
  const [byKey, setByKey] = useState(false); // opened or folded from the keyboard: the focus moves to the button that replaces this one
  const has = !!all?.length;
  useEffect(() => { if (has) sessionStorage.setItem(UNTIL, String(until)); }, [has, until]);
  useEffect(() => {
    if (!open || held || adding) return;
    const t = setTimeout(() => setOpen(false), Math.max(0, until - Date.now()));
    return () => clearTimeout(t);
  }, [open, held, adding, until]);
  if (!all) return null;
  const list = shown(all, now);
  const show = (on: boolean, key = false) => { setByKey(key); setOpen(on); setHeld(false); setUntil(on ? Date.now() + OPEN_MS : 0); };
  const dialog = adding && <PromiseDialog active={all.filter((p) => isActive(p, new Date().toISOString()))} onClose={() => setAdding(false)} onLocked={() => show(true)} />;
  if (!list.length) return <div className="pb"><button className="pb-pill" onClick={() => setAdding(true)}><BadgeCheck className="icon" aria-hidden />Set a promise</button>{dialog}</div>;
  return (
    <div className="pb">
      {open || flash ? (
        <div onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHeld(true); }} onPointerDown={(e) => { if (e.pointerType !== 'mouse') setUntil(Date.now() + OPEN_MS); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHeld(false); }}
          onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); }}>
          <Card list={list} now={now} flash={flash} focusFold={byKey} onFold={(key) => show(false, key)} onAdd={list.filter((p) => isActive(p, new Date(now).toISOString())).length < MAX_ACTIVE ? () => setAdding(true) : undefined} />
        </div>
      ) : (
        <button className="pb-pill is-set" autoFocus={byKey} aria-expanded={false} aria-label={`Your promises: ${title(list[0].doc)}${list.length > 1 ? ` and ${list.length - 1} more` : ''}`} onClick={(e) => show(true, e.detail === 0)}>
          <BadgeCheck className="icon" aria-hidden /><span className="pb-short">{shortTitle(list[0].doc)}</span>
          <span className="muted">{isActive(list[0], new Date(now).toISOString()) ? daysLeft(list[0], now) : 'completed'}</span>
          {list.length > 1 && <span className="pb-more">+{list.length - 1}</span>}
        </button>
      )}
      {dialog}
    </div>
  );
}

/** Overlay: a glowing seal among the header buttons. The card shows under the header on a click, or when a promise stops something. */
export function usePromiseSeal() {
  const all = usePledges();
  const now = useNow();
  const flash = useFlash();
  const [open, setOpen] = useState(false);
  const list = all ? shown(all, now) : [];
  if (!list.length) return { seal: null, card: null };
  return {
    seal: (
      <button className="btn btn-sm pb-seal" aria-expanded={open || !!flash} aria-label="Your promises" title={list.map((p) => title(p.doc)).join('\n')} onClick={() => setOpen(!open)}>
        <BadgeCheck className="icon" aria-hidden />
      </button>
    ),
    card: (open || flash) && <div className="pb pb-ov"><Card list={list} now={now} flash={flash} onFold={open ? () => setOpen(false) : undefined} /></div>,
  };
}

function Card({ list, now, flash, focusFold, onFold, onAdd }: { list: Pledge[]; now: number; flash: { pledge: Pledge; n: number } | null; focusFold?: boolean; onFold?: (byKey: boolean) => void; onAdd?: () => void }) {
  const [picked, setPicked] = useState(''); // '' = the first one, also when the list changes
  useEffect(() => { if (flash) setPicked(flash.pledge.id); }, [flash]);
  const p = list.find((x) => x.id === picked) ?? list[0];
  const trades = useLive(() => db.trades.toArray(), []);
  const mt5 = useLive(() => db.mt5.toArray(), []);
  const running = isActive(p, new Date(now).toISOString());
  const broken = trades && mt5 ? breaks(p, trades, mt5) : 0;
  const done = Math.min(100, Math.max(0, ((now - Date.parse(p.starts_at)) / (Date.parse(p.ends_at) - Date.parse(p.starts_at))) * 100));
  return (
    <section className={`pb-card${flash ? ' is-flash' : ''}`} aria-label="Your promises">
      <span className="pb-rim" aria-hidden />
      <div className="pb-glass">
        <span className="pb-mark" aria-hidden><BadgeCheck className="icon" /></span>
        <div className="pb-main">
          <p className="pb-t">{title(p.doc)}</p>
          <p className="pb-s">{running ? <><strong>{daysLeft(p, now)} left</strong> · until {fmtDay(p.ends_at)}</> : <><strong>Completed</strong> · {fmtDay(p.ends_at)}</>}</p>
          <div className="pb-bar" aria-hidden><span style={{ width: `${done}%` }} /></div>
          <p className="pb-s">{p.doc.kind === 'own' ? 'Reminder only' : broken ? <span className="bad">Broken {broken} {broken === 1 ? 'time' : 'times'}</span> : running ? 'Kept so far' : 'Kept all the way'}</p>
          {flash && <p className="pb-stop" role="alert">Blocked: this goes against your promise.</p>}
        </div>
        {onFold && <button className="btn btn-icon pb-fold" aria-label="Fold the badge" autoFocus={focusFold} onClick={(e) => onFold(e.detail === 0)}><ChevronUp className="icon" aria-hidden /></button>}
        {(list.length > 1 || onAdd) && (
          <div className="pb-foot">
            {list.length > 1 && (
              <div className="pb-dots" role="group" aria-label="Choose a promise">
                {list.map((x) => <button key={x.id} aria-pressed={x.id === p.id} aria-label={title(x.doc)} title={title(x.doc)} onClick={() => setPicked(x.id)}><i /></button>)}
              </div>
            )}
            {onAdd && <button className="btn btn-sm pb-add" onClick={onAdd}><Plus className="icon" aria-hidden />Add a promise</button>}
          </div>
        )}
      </div>
    </section>
  );
}
