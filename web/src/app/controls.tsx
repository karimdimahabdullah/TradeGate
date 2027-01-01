import { Lock, Search, SpellCheck } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type Ref, type RefObject } from 'react';
import { isJson } from '../lib/settings';
import { undoDelete, undoStore } from '../lib/sync';
import { fmtR } from '../lib/format';
import { isViolation, type Trade } from '../lib/trade';
import { outcome, type Filters } from '../lib/metrics';

/**
 * Phone Back button closes this panel (drawer, popover, image viewer) instead of leaving the page or closing the app.
 * While `open`, one extra history entry exists; Back pops it and we close. Closed another way (X, Escape, tap outside):
 * we remove our entry ourselves so the history stays clean.
 */
/** A side panel over the page: focus moves into it, Tab stays inside, and focus goes back to what opened it. */
export function useModalFocus(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const stops = () => [...panel.current!.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [contenteditable="true"], [tabindex="0"]')]
      .filter((e) => !e.matches(':disabled') && e.checkVisibility());
    stops()[0]?.focus();
    const tab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || document.querySelector('dialog[open]')) return; // a picker on top keeps its own focus
      const all = stops(), at = document.activeElement;
      const out = !panel.current!.contains(at);
      if (e.shiftKey ? out || at === all[0] : out || at === all.at(-1)) { e.preventDefault(); all.at(e.shiftKey ? -1 : 0)?.focus(); }
    };
    addEventListener('keydown', tab);
    return () => { removeEventListener('keydown', tab); opener?.focus?.(); };
  }, []); // once per opening
}

export function useBackCloses(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose; // latest callback, without re-running the effect
  useEffect(() => {
    if (!open) return;
    history.pushState({ tgPanel: true }, '');
    let byBack = false;
    const pop = () => { byBack = true; close.current(); };
    addEventListener('popstate', pop);
    return () => {
      removeEventListener('popstate', pop);
      if (!byBack && history.state?.tgPanel) history.back();
    };
  }, [open]);
}

/** Corrects the English of a text box with AI (/api/english). The fix replaces the text; Undo brings yours back. */
export function FixEnglish({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [fix, setFix] = useState<{ before: string; after: string } | null>(null);
  const now = useRef({ value, onChange });
  now.current = { value, onChange }; // the box may change, or its scenario be removed, while the AI answers
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/english', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: value }) })
        .catch(() => { throw new Error('No answer: check your connection and try again.'); });
      const j = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() as { text?: string; error?: string } : null;
      if (!isJson(r) || !j?.text) throw new Error(j?.error ?? 'Could not reach the AI: sign in again and retry.');
      if (!alive.current) return;
      if (now.current.value !== value) setMsg('The text changed while it was checked. Press it again.');
      else if (j.text === value.trim()) setMsg('No mistakes found.');
      else { now.current.onChange(j.text); setFix({ before: value, after: j.text }); }
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const fixed = fix && fix.after === value; // typing after a fix ends the Undo, so it can't drop what you added
  return (
    <span className="fix-en">
      <button type="button" className="btn btn-sm" disabled={busy || !value.trim()} title="Correct grammar, spelling and wording with AI"
        onMouseDown={(e) => e.preventDefault() /* keep the text box focused */} onClick={() => void run()}><SpellCheck className="icon" aria-hidden />{busy ? 'Fixing…' : 'Fix English'}</button>
      {fixed && <button type="button" className="btn btn-sm" onClick={() => { onChange(fix.before); setFix(null); }}>Undo</button>}
      <span className="muted small" role="status">{fixed ? 'Corrected.' : msg}</span>
    </span>
  );
}

/** Segmented single-choice control. `locked` options show a lock but still answer a press, so onPick can say why. */
export function Seg<T extends string>({ label, options, value, onPick, locked }: { label: string; options: readonly T[]; value: string; onPick: (v: T) => void; locked?: (o: T) => boolean }) {
  return (
    <div className="field" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div className="seg">
        {options.map((o) => <button type="button" key={o} role="radio" aria-checked={value === o} onClick={() => onPick(o)}>{locked?.(o) && <Lock className="icon seg-lock" aria-label="Locked by your probabilistic target:" />}{o}</button>)}
      </div>
    </div>
  );
}

export function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

type FilterProps = { f: Filters; set: (p: Partial<Filters>) => void };
/** Trade filters shared by the dashboard and the trade log. */
export function FilterSelects({ f, set, pairs }: FilterProps & { pairs: string[] }) {
  return <>
    <Select label="Pair" value={f.pair ?? ''} onChange={(v) => set({ pair: v || undefined })} options={pairs} />
    <Select label="Direction" value={f.direction ?? ''} onChange={(v) => set({ direction: (v || undefined) as Filters['direction'] })} options={['long', 'short']} />
    <Select label="Rules" value={f.rules ?? ''} onChange={(v) => set({ rules: (v || undefined) as Filters['rules'] })} options={['followed', 'violated']} />
    <Select label="Session" value={f.session ?? ''} onChange={(v) => set({ session: (v || undefined) as Filters['session'] })} options={['Asia', 'London', 'New York']} />
  </>;
}
export function FilterDates({ f, set }: FilterProps) {
  return <>
    <label className="field"><span>From</span><input type="date" value={f.from ?? ''} onChange={(ev) => set({ from: ev.target.value || undefined })} /></label>
    <label className="field"><span>To</span><input type="date" value={f.to ?? ''} onChange={(ev) => set({ to: ev.target.value || undefined })} /></label>
  </>;
}

/** A search icon that opens into a text box on hover, tap or Tab, and closes again when it is left empty. */
export function SearchBox({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <label className="search" title={label}
      onMouseEnter={() => { if (!document.activeElement?.matches('input, textarea, select, [contenteditable]')) input.current?.focus(); } /* ready to type, but never takes the cursor from another field */}
      onMouseLeave={() => { if (!value) input.current?.blur(); }}>
      <Search className="icon" aria-hidden />
      <input ref={input} type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// Number fields open the phone's number pad (inputMode decimal). Gboard's pad has a minus key, so negative P&L can be
// typed there (checked on the owner's Tecno Pop 8, 2026-12-08).
export function Field({ label, value, onChange, type = 'text', inputRef }: { label: string; value: string; onChange: (v: string) => void; type?: string; inputRef?: Ref<HTMLInputElement> }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input ref={inputRef} type={type} inputMode={type === 'text' ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** 20 sample boxes: green = followed + win, light green = followed + loss/BE, red = violation, grey = empty. */
export function SampleBoxes({ trades, onPick }: { trades: Trade[]; onPick?: (t: Trade) => void }) {
  return (
    <div className="strip-boxes">
      {Array.from({ length: 20 }, (_, i) => {
        const t = trades[i];
        const cls = !t ? 'empty' : isViolation(t) ? 'viol' : outcome(t.result_r ?? 0) === 'win' ? 'win' : 'loss';
        const label = t ? `${t.pair} · ${t.closed_at?.slice(0, 10)} · ${fmtR(t.result_r)}${isViolation(t) ? ' · violation' : ''}` : 'empty';
        return onPick && t
          ? <button key={i} className={`sq ${cls}`} title={label} aria-label={label} onClick={() => onPick(t)} />
          : <span key={i} className={`sq ${cls}`} title={label} />;
      })}
    </div>
  );
}

/** "Trade deleted · Undo" for the grace window before the delete syncs. */
export function UndoBar() {
  const t = useSyncExternalStore(undoStore.subscribe, undoStore.get);
  if (!t) return null;
  return (
    <div className="undo-bar" role="status">
      <span>{t.pair} trade deleted</span>
      <button className="btn btn-sm" onClick={() => void undoDelete()}>Undo</button>
    </div>
  );
}
