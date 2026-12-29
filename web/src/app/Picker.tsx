// iPhone-style pickers. Every date, time and dropdown keeps its normal field; a tap or click opens this instead of the
// browser's own picker, and the choice is written back into the field as if typed, so no form knows about it.
// Phones (and the small pop-out window) get a sheet from the bottom, computers a pop-up beside the field. Dates can still be
// typed: Tab into the field.
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './picker.css';

type Control = HTMLInputElement | HTMLSelectElement;
const SEL = "select, input[type='date'], input[type='datetime-local']";

// No instanceof here: fields in the pop-out window belong to that window's own classes.
const isSelect = (el: Control): el is HTMLSelectElement => el.tagName === 'SELECT';

/** The date field or dropdown under a tap, also when its label was tapped. */
function controlAt(t: EventTarget | null): Control | null {
  const e = t as Element | null;
  if (!e?.closest) return null;
  const c = e.closest(SEL) ?? (e.closest('button, a') ? null : e.closest('label')?.control);
  return c?.matches(SEL) && !(c as Control).disabled ? (c as Control) : null;
}

function write(el: Control, value: string) {
  const w = el.ownerDocument.defaultView as Window & typeof globalThis;
  // React ignores a plain el.value = …; the browser's own setter plus an event counts as your input.
  Object.getOwnPropertyDescriptor((isSelect(el) ? w.HTMLSelectElement : w.HTMLInputElement).prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new w.Event('input', { bubbles: true })); // main.tsx also listens: a page you changed is never reloaded by an update
  if (isSelect(el)) el.dispatchEvent(new w.Event('change', { bubbles: true }));
  setTimeout(() => el.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true }))); // fields that save when you leave them
}

const labelOf = (el: Control) =>
  el.getAttribute('aria-label') ?? el.labels?.[0]?.querySelector('span')?.firstChild?.textContent?.trim() ?? 'Choose';

/** Mounted once per window: the page, and the pop-out overlay. */
export function Picker({ win = window }: { win?: Window }) {
  const [el, setEl] = useState<Control | null>(null);
  useEffect(() => {
    const doc = win.document;
    let x = 0, y = 0;
    const start = (e: TouchEvent) => { x = e.touches[0].clientX; y = e.touches[0].clientY; };
    const open = (e: Event) => {
      const c = controlAt(e.target);
      if (!c) return;
      e.preventDefault(); // keeps the browser's own picker shut
      if (e.type === 'touchend') (doc.activeElement as HTMLElement | null)?.blur(); // puts the phone's keyboard away
      else c.focus({ preventScroll: true }); // where the browser returns to when the dialog closes
      setEl(c);
    };
    const end = (e: TouchEvent) => {
      const p = e.changedTouches[0];
      if (Math.hypot(p.clientX - x, p.clientY - y) < 10) open(e); // further than that was a scroll
    };
    const down = (e: MouseEvent) => { if (e.button === 0 && controlAt(e.target)) e.preventDefault(); };
    const key = (e: KeyboardEvent) => { // the keys that open the browser's own picker
      if (e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown') || (e.key === 'Enter' && (e.target as Element).tagName === 'SELECT')) open(e);
    };
    const opt = { capture: true, passive: false };
    doc.addEventListener('touchstart', start, { capture: true, passive: true });
    doc.addEventListener('touchend', end, opt);
    doc.addEventListener('mousedown', down, opt);
    doc.addEventListener('click', open, opt);
    doc.addEventListener('keydown', key, opt);
    return () => {
      doc.removeEventListener('touchstart', start, opt);
      doc.removeEventListener('touchend', end, opt);
      doc.removeEventListener('mousedown', down, opt);
      doc.removeEventListener('click', open, opt);
      doc.removeEventListener('keydown', key, opt);
    };
  }, [win]);
  return el && <Sheet el={el} win={win} onClose={() => setEl(null)} />;
}

function Sheet({ el, win, onClose }: { el: Control; win: Window; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [beside] = useState(() => win.matchMedia('(min-width: 600px) and (pointer: fine)').matches);
  // A modal <dialog>: Escape, the phone's Back button, focus and screen readers are handled by the browser.
  useLayoutEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    (d.querySelector<HTMLElement>('.pick-opts [aria-pressed="true"]') ?? d).focus(); // not the X: no ring around it
    if (!beside) return;
    const place = () => { // under the field; above it, or as low as fits, when there is no room
      const f = el.getBoundingClientRect(), h = d.offsetHeight, below = f.bottom + 6;
      const top = below + h <= win.innerHeight - 8 ? below : f.top - 6 - h >= 8 ? f.top - 6 - h : win.innerHeight - 8 - h;
      d.style.top = `${Math.max(8, top)}px`;
      d.style.left = `${Math.max(8, Math.min(f.left, win.innerWidth - 8 - d.offsetWidth))}px`;
    };
    if (isSelect(el)) d.style.minWidth = `${el.offsetWidth}px`;
    place();
    const size = new ResizeObserver(place); // months have 4 to 6 rows
    size.observe(d);
    return () => size.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => dialog.current?.close(); // not onClose: only close() gives the focus back to the field
  const done = (v: string) => { if (v !== el.value) write(el, v); close(); };
  const outside = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  const pressedOutside = useRef(false);
  const title = labelOf(el);
  return (
    <dialog ref={dialog} className={`pick${beside ? ' pick-pop' : ''}${isSelect(el) ? ' pick-list' : ''}`} tabIndex={-1} aria-label={title} onClose={onClose}
      onPointerDown={(e) => { pressedOutside.current = outside(e); }} onClick={(e) => { if (pressedOutside.current && outside(e)) close(); }}
      onKeyDown={(e) => e.stopPropagation() /* the overlay's number keys and Enter stay out of it */}>
      {isSelect(el)
        ? <Options el={el} title={title} onDone={done} onClose={close} />
        : <DatePick el={el} title={title} onDone={done} onClose={close} />}
    </dialog>
  );
}

function Head({ title, onClose, children }: { title: string; onClose: () => void; children?: React.ReactNode }) {
  return (
    <header className="pick-h">
      <button type="button" className="pick-x" onClick={onClose} aria-label="Cancel"><X className="icon" aria-hidden /></button>
      <h2>{title}</h2>
      {children}
    </header>
  );
}

function Options({ el, title, onDone, onClose }: { el: HTMLSelectElement; title: string; onDone: (v: string) => void; onClose: () => void }) {
  return (
    <>
      <Head title={title} onClose={onClose} />
      <ul className="pick-opts pick-card" onKeyDown={(e) => {
        const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!by) return;
        e.preventDefault();
        const all = [...e.currentTarget.querySelectorAll('button')];
        all[all.indexOf(e.target as HTMLButtonElement) + by]?.focus();
      }}>
        {[...el.options].map((o) => (
          <li key={o.index}>
            <button type="button" aria-pressed={o.selected} disabled={o.disabled} onClick={() => onDone(o.value)}>
              <span>{o.text}</span>{o.selected && <Check className="icon" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

const two = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString('en-US', { month: 'long' }));
const HOURS = Array.from({ length: 12 }, (_, h) => String(h || 12)); // 12, 1, 2 … 11
const MINUTES = Array.from({ length: 60 }, (_, m) => two(m));

function DatePick({ el, title, onDone, onClose }: { el: HTMLInputElement; title: string; onDone: (v: string) => void; onClose: () => void }) {
  const withTime = el.type === 'datetime-local';
  const [now] = useState(() => { const n = new Date(); return 'utc' in el.dataset ? n.toISOString() : `${iso(n)}T${two(n.getHours())}:${two(n.getMinutes())}`; }); // data-utc: the field is read as UTC
  const [init] = useState(() => el.value || now); // empty field: now
  const [day, setDay] = useState(init.slice(0, 10));
  const [h, setH] = useState(Number(init.slice(11, 13)));
  const [min, setMin] = useState(Number(init.slice(14, 16)));
  const [y, setY] = useState(Number(init.slice(0, 4)));
  const [m, setM] = useState(Number(init.slice(5, 7)) - 1);
  const [view, setView] = useState<'day' | 'month' | 'time'>('day');
  // The month and year wheels move the date too (31 May → 28 Feb); the arrows only look around.
  const turn = (year: number, month: number) => {
    const d = `${year}-${two(month + 1)}-${two(Math.min(Number(day.slice(8)), new Date(year, month + 1, 0).getDate()))}`;
    setY(year); setM(month);
    setDay(first && d < first ? first : last && d > last ? last : d);
  };
  // Done, or another view, while a wheel still rolls: wait until it stops, or a passing row would be saved.
  const card = useRef<HTMLDivElement>(null);
  const value = useRef('');
  value.current = withTime ? `${day}T${two(h)}:${two(min)}` : day;
  const settled = async (then: () => void) => {
    const at = () => [...card.current?.querySelectorAll('.pick-wheel') ?? []].map((w) => w.scrollTop).join();
    for (let was = at(), still = 0; still < 4; ) {
      await new Promise((r) => setTimeout(r, 30));
      const is = at();
      still = is === was ? still + 1 : 0;
      was = is;
    }
    then();
  };
  const show = (v: typeof view) => (view === 'day' ? setView(v) : void settled(() => setView(v)));
  const move = (by: number) => { const d = new Date(y, m + by, 1); setY(d.getFullYear()); setM(d.getMonth()); };
  const [years] = useState(() => { const now = new Date().getFullYear(); return Array.from({ length: 31 }, (_, i) => String(Math.min(now, y) - 20 + i)); });
  const first = el.min.slice(0, 10), last = el.max.slice(0, 10), today = now.slice(0, 10);
  const nice = new Date(`${day}T00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <>
      <Head title={title} onClose={onClose}>
        <button type="button" className="btn btn-primary" onClick={() => (view === 'day' ? onDone(value.current) : void settled(() => onDone(value.current)))}>Done</button>
      </Head>
      <div className="pick-card" ref={card}>
        <div className="pick-row">
          {!el.required && el.value ? <button type="button" className="pick-clear" onClick={() => onDone('')}>Clear</button> : <span>{withTime ? 'When' : 'Date'}</span>}
          <button type="button" className="pick-pill" aria-pressed={view !== 'time'} onClick={() => show('day')}>{nice}</button>
          {withTime && <button type="button" className="pick-pill" aria-pressed={view === 'time'} onClick={() => show('time')}>{h % 12 || 12}:{two(min)} {h < 12 ? 'AM' : 'PM'}</button>}
        </div>
        {view === 'time' ? (
          <div className="pick-wheels">
            <Wheel label="Hour" items={HOURS} value={h % 12} onChange={(i) => setH((v) => i + (v < 12 ? 0 : 12))} />
            <Wheel label="Minute" items={MINUTES} value={min} onChange={setMin} />
            <Wheel label="AM or PM" items={['AM', 'PM']} value={h < 12 ? 0 : 1} onChange={(i) => setH((v) => (v % 12) + i * 12)} />
          </div>
        ) : (
          <>
            <div className="pick-month">
              <button type="button" className="pick-title" aria-expanded={view === 'month'} onClick={() => show(view === 'month' ? 'day' : 'month')}>
                {MONTHS[m]} {y}<ChevronRight className="icon" aria-hidden />
              </button>
              {view === 'day' && <>
                <button type="button" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft className="icon" aria-hidden /></button>
                <button type="button" onClick={() => move(1)} aria-label="Next month"><ChevronRight className="icon" aria-hidden /></button>
              </>}
            </div>
            {view === 'month' ? (
              <div className="pick-wheels">
                <Wheel label="Month" items={MONTHS} value={m} onChange={(i) => turn(y, i)} />
                <Wheel label="Year" items={years} value={years.indexOf(String(y))} onChange={(i) => turn(Number(years[i]), m)} />
              </div>
            ) : (
              <div className="pick-days">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d}>{d}</span>)}
                {Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
                  const d = iso(new Date(y, m, i + 1));
                  return (
                    <button key={d} type="button" aria-pressed={d === day} aria-current={d === today ? 'date' : undefined}
                      aria-label={new Date(y, m, i + 1).toLocaleDateString('en-US', { dateStyle: 'full' })}
                      disabled={(!!first && d < first) || (!!last && d > last)}
                      style={i ? undefined : { gridColumnStart: new Date(y, m, 1).getDay() + 1 }} onClick={() => setDay(d)}>{i + 1}</button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

const ROW = 40; // px, same as .pick-wheel button
/** iPhone wheel: the row that stops in the middle is the choice; tapping a row rolls to it. */
function Wheel({ label, items, value, onChange }: { label: string; items: string[]; value: number; onChange: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const goal = useRef<number | null>(null); // a tapped row counts at once; the rows rolling past on the way do not
  useLayoutEffect(() => { box.current!.scrollTop = value * ROW; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className="pick-wheel" role="listbox" aria-label={label} onPointerDown={() => { goal.current = null; }} onWheel={() => { goal.current = null; }}
      onScroll={(e) => { const i = Math.min(items.length - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / ROW))); if (goal.current === null ? i !== value : i === goal.current) { goal.current = null; if (i !== value) onChange(i); } }}>
      {items.map((t, i) => (
        <button key={t} type="button" role="option" aria-selected={i === value} onClick={() => { goal.current = i; onChange(i); box.current!.scrollTo({ top: i * ROW, behavior: 'smooth' }); }}>{t}</button>
      ))}
    </div>
  );
}
