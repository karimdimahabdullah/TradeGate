// iPhone-style pickers on touch screens. Every date, time and dropdown keeps its normal field; a tap opens this sheet instead
// of the phone's own picker, and the choice is written back into the field as if typed, so no form knows about it.
// Mouse and keyboard computers keep the browser's own controls.
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './picker.css';

type Control = HTMLInputElement | HTMLSelectElement;
const SEL = "select, input[type='date'], input[type='datetime-local']";

/** The date field or dropdown under a tap, also when its label was tapped. */
function controlAt(t: EventTarget | null): Control | null {
  if (!(t instanceof Element)) return null;
  const c = t.closest(SEL) ?? (t.closest('button, a') ? null : t.closest('label')?.control);
  return c?.matches(SEL) && !(c as Control).disabled ? (c as Control) : null;
}

function write(el: Control, value: string) {
  const isSelect = el instanceof HTMLSelectElement;
  // React ignores a plain el.value = …; the browser's own setter plus an event counts as your input.
  Object.getOwnPropertyDescriptor(isSelect ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(isSelect ? 'change' : 'input', { bubbles: true }));
  setTimeout(() => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))); // fields that save when you leave them
}

const labelOf = (el: Control) =>
  el.getAttribute('aria-label') ?? el.labels?.[0]?.querySelector('span')?.firstChild?.textContent?.trim() ?? 'Choose';

export function PhonePicker() {
  const [el, setEl] = useState<Control | null>(null);
  useEffect(() => {
    const touch = matchMedia('(pointer: coarse)');
    let x = 0, y = 0;
    const start = (e: TouchEvent) => { x = e.touches[0].clientX; y = e.touches[0].clientY; };
    const open = (e: Event) => {
      const c = touch.matches && controlAt(e.target);
      if (!c) return;
      e.preventDefault(); // keeps the phone's own picker shut
      (document.activeElement as HTMLElement | null)?.blur(); // puts the keyboard away
      setEl(c);
    };
    const end = (e: TouchEvent) => {
      const p = e.changedTouches[0];
      if (Math.hypot(p.clientX - x, p.clientY - y) < 10) open(e); // further than that was a scroll
    };
    const down = (e: Event) => { if (touch.matches && controlAt(e.target)) e.preventDefault(); };
    const opt = { capture: true, passive: false };
    document.addEventListener('touchstart', start, { capture: true, passive: true });
    document.addEventListener('touchend', end, opt);
    document.addEventListener('mousedown', down, opt);
    document.addEventListener('click', open, opt);
    return () => {
      document.removeEventListener('touchstart', start, opt);
      document.removeEventListener('touchend', end, opt);
      document.removeEventListener('mousedown', down, opt);
      document.removeEventListener('click', open, opt);
    };
  }, []);
  return el && <Sheet el={el} onClose={() => setEl(null)} />;
}

function Sheet({ el, onClose }: { el: Control; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // A modal <dialog>: the phone's Back button, focus and screen readers are handled by the browser.
  useLayoutEffect(() => { const d = dialog.current!; if (!d.open) d.showModal(); d.focus(); /* not the X: no ring around it */ }, []);
  const done = (v: string) => { if (v !== el.value) write(el, v); onClose(); };
  const title = labelOf(el);
  return (
    <dialog ref={dialog} className="pick" tabIndex={-1} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      {el instanceof HTMLSelectElement
        ? <Options el={el} title={title} onDone={done} onClose={onClose} />
        : <DatePick el={el} title={title} onDone={done} onClose={onClose} />}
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
      <ul className="pick-opts pick-card">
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
  const [init] = useState(() => { const n = new Date(); return el.value || `${iso(n)}T${two(n.getHours())}:${two(n.getMinutes())}`; }); // empty field: now
  const [day, setDay] = useState(init.slice(0, 10));
  const [h, setH] = useState(Number(init.slice(11, 13)));
  const [min, setMin] = useState(Number(init.slice(14, 16)));
  const [y, setY] = useState(Number(init.slice(0, 4)));
  const [m, setM] = useState(Number(init.slice(5, 7)) - 1);
  const [view, setView] = useState<'day' | 'month' | 'time'>('day');
  const move = (by: number) => { const d = new Date(y, m + by, 1); setY(d.getFullYear()); setM(d.getMonth()); };
  const [years] = useState(() => { const now = new Date().getFullYear(); return Array.from({ length: 31 }, (_, i) => String(Math.min(now, y) - 20 + i)); });
  const first = el.min.slice(0, 10), last = el.max.slice(0, 10), today = iso(new Date());
  const nice = new Date(`${day}T00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <>
      <Head title={title} onClose={onClose}>
        <button type="button" className="btn btn-primary" onClick={() => onDone(withTime ? `${day}T${two(h)}:${two(min)}` : day)}>Done</button>
      </Head>
      <div className="pick-card">
        <div className="pick-row">
          {!el.required && el.value ? <button type="button" className="pick-clear" onClick={() => onDone('')}>Clear</button> : <span>{withTime ? 'When' : 'Date'}</span>}
          <button type="button" className="pick-pill" aria-pressed={view !== 'time'} onClick={() => setView('day')}>{nice}</button>
          {withTime && <button type="button" className="pick-pill" aria-pressed={view === 'time'} onClick={() => setView('time')}>{h % 12 || 12}:{two(min)} {h < 12 ? 'AM' : 'PM'}</button>}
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
              <button type="button" className="pick-title" aria-expanded={view === 'month'} onClick={() => setView(view === 'month' ? 'day' : 'month')}>
                {MONTHS[m]} {y}<ChevronRight className="icon" aria-hidden />
              </button>
              {view === 'day' && <>
                <button type="button" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft className="icon" aria-hidden /></button>
                <button type="button" onClick={() => move(1)} aria-label="Next month"><ChevronRight className="icon" aria-hidden /></button>
              </>}
            </div>
            {view === 'month' ? (
              <div className="pick-wheels">
                <Wheel label="Month" items={MONTHS} value={m} onChange={setM} />
                <Wheel label="Year" items={years} value={years.indexOf(String(y))} onChange={(i) => setY(Number(years[i]))} />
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
  useLayoutEffect(() => { box.current!.scrollTop = value * ROW; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className="pick-wheel" role="listbox" aria-label={label}
      onScroll={(e) => { const i = Math.min(items.length - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / ROW))); if (i !== value) onChange(i); }}>
      {items.map((t, i) => (
        <button key={t} type="button" role="option" aria-selected={i === value} onClick={() => box.current!.scrollTo({ top: i * ROW, behavior: 'smooth' })}>{t}</button>
      ))}
    </div>
  );
}
