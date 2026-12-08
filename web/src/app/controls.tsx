import { useEffect, useRef, useSyncExternalStore, type Ref } from 'react';
import { undoDelete, undoStore } from '../lib/sync';
import { fmtR } from '../lib/format';
import { isViolation, type Trade } from '../lib/trade';
import { outcome } from '../lib/metrics';

/**
 * Phone Back button closes this panel (drawer, popover, image viewer) instead of leaving the page or closing the app.
 * While `open`, one extra history entry exists; Back pops it and we close. Closed another way (X, Escape, tap outside):
 * we remove our entry ourselves so the history stays clean.
 */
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

/** Segmented single-choice control. */
export function Seg<T extends string>({ label, options, value, onPick }: { label: string; options: readonly T[]; value: string; onPick: (v: T) => void }) {
  return (
    <div className="field" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div className="seg">
        {options.map((o) => <button key={o} role="radio" aria-checked={value === o} onClick={() => onPick(o)}>{o}</button>)}
      </div>
    </div>
  );
}

// signed: the value can be negative (P&L). Many Android number pads (inputMode decimal) have no minus key, so those
// fields get the normal keyboard.
export function Field({ label, value, onChange, type = 'text', inputRef, signed }: { label: string; value: string; onChange: (v: string) => void; type?: string; inputRef?: Ref<HTMLInputElement>; signed?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input ref={inputRef} type={type} inputMode={type === 'text' && !signed ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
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
