import { liveQuery } from 'dexie';
import { ArrowDownRight, ArrowUpRight, Check, ListChecks, PictureInPicture2, RotateCcw, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../lib/db';
import { usePairs } from '../lib/settings';
import { clearConflict, saveTrade, syncStatus } from '../lib/sync';
import { trackDocument } from '../lib/theme';
import { ThemeToggle } from '../app/Shell';
import { SyncPill } from './SyncPill';
import {
  EXIT_REASONS, RR_RULE, closeTrade, enabledRules, isViolation, logTrade, missingEntry, newTrade, openTrade, rr,
  toggleEntry, type Direction, type ExitMark, type Mode, type Trade,
} from '../lib/trade';
import { validateRuleSet, type RuleSet } from '../shared/ruleset';
import './overlay.css';

type Step = 'setup' | 'entry' | 'details' | 'exit' | 'log';

function useLive<T>(query: () => Promise<T>, deps: unknown[]): T | undefined {
  const [v, setV] = useState<T>();
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setV, error: console.error });
    return () => sub.unsubscribe();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

/** Latest rule set: cached in Dexie so the checklist works offline, refreshed from the API when online. */
// shortcut: caches only the latest version; when Settings can edit rules (new versions), cache per version.
function useRules(): RuleSet | undefined {
  const cached = useLive(() => db.meta.get('rules'), []);
  useEffect(() => {
    fetch('/api/rules', { redirect: 'manual' })
      .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null))
      .then((rs) => rs && db.meta.put({ key: 'rules', value: JSON.stringify(validateRuleSet(rs)) }))
      .catch(() => {}); // offline: keep the cached copy
  }, []);
  return cached && (JSON.parse(cached.value) as RuleSet);
}

const num = (s: string, field: string, required = false): number | null => {
  if (!s.trim()) {
    if (required) throw new Error(`${field} is required`);
    return null;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`${field} must be a number`);
  return n;
};
const fmtR = (r: number | null) => (r == null ? '–' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`);
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const NEXT_MARK: Record<ExitMark, ExitMark> = { na: 'followed', followed: 'broken', broken: 'na' };

const emptyExit = () => ({ marks: {} as Record<string, ExitMark>, reason: '', price: '', time: '', pnl: '', notes: '', url: '' });

const IS_DESKTOP = new URLSearchParams(location.search).has('desktop'); // set by the Tauri shell's start page
type Pip = { requestWindow(o?: { width?: number; height?: number }): Promise<Window>; window: Window | null };
const pipApi = (window as unknown as { documentPictureInPicture?: Pip }).documentPictureInPicture;
const CAN_PIP = !IS_DESKTOP && !!pipApi;

function copyStyles(to: Document) {
  for (const sheet of document.styleSheets) {
    if (sheet.href) {
      // Link (not inline) so relative font URLs resolve against the stylesheet, not the PiP document.
      const link = to.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      to.head.append(link);
      continue;
    }
    const style = to.createElement('style');
    style.textContent = Array.from(sheet.cssRules, (r) => r.cssText).join('\n');
    to.head.append(style);
  }
}

/** Overlay in the tab, or popped out into a Document Picture-in-Picture window (OS keeps it above MT5). */
export function Overlay() {
  const [pipWin, setPipWin] = useState<Window | null>(null);
  const popOut = async () => {
    const w = await pipApi!.requestWindow({ width: 340, height: 520 });
    copyStyles(w.document);
    w.document.title = 'TradeGate';
    const untrack = trackDocument(w.document);
    w.addEventListener('pagehide', () => { untrack(); setPipWin(null); });
    setPipWin(w);
  };
  if (pipWin) {
    return (
      <>
        <div className="ov ov-away">
          <PictureInPicture2 className="icon" aria-hidden />
          <p>The checklist is in the pop-out window.</p>
          <button className="btn btn-primary" onClick={() => pipWin.close()}>Bring back</button>
        </div>
        {createPortal(<OverlayPanel win={pipWin} pip={{ label: 'Back', onClick: () => pipWin.close() }} />, pipWin.document.body)}
      </>
    );
  }
  return <OverlayPanel win={window} pip={CAN_PIP ? { label: 'Pop out', onClick: () => void popOut().catch(console.error) } : null} />;
}

function OverlayPanel({ win, pip }: { win: Window; pip: { label: string; onClick: () => void } | null }) {
  const rs = useRules();
  const pairs = usePairs();
  const status = useSyncExternalStore(syncStatus.subscribe, syncStatus.get);
  const active = useLive(
    () => db.trades.filter((t) => t.state !== 'LOGGED' && !t.deleted_at).toArray()
      .then((a) => a.sort((x, y) => y.created_at.localeCompare(x.created_at))),
    [],
  ) ?? [];
  const [selId, setSelId] = useState<string | null>(null); // null = most recent active; 'new' = setup
  const trade = selId === 'new' ? undefined : active.find((t) => t.id === selId) ?? active[0];
  const [setup, setSetup] = useState<{ mode: Mode; pair: string; direction: Direction }>({ mode: 'LIVE', pair: '', direction: 'long' });
  const setupPair = pairs.includes(setup.pair) ? setup.pair : pairs[0]; // follows the editable pair list
  const mode = trade?.mode ?? setup.mode;
  const logged = useLive(
    () => db.trades.where('[mode+logged_at]').between([mode, ''], [mode, '￿']).filter((t) => !t.deleted_at).toArray(),
    [mode],
  ) ?? [];

  const [expanded, setExpanded] = useState<Step | null>(null);
  const [error, setError] = useState('');
  const [confirmOverride, setConfirmOverride] = useState<string[] | null>(null);
  const [armedReset, setArmedReset] = useState(false);
  const [det, setDet] = useState({ entry: '', sl: '', tp: '', risk: '' });
  const [ex, setEx] = useState(emptyExit);
  const entryInput = useRef<HTMLInputElement>(null);

  // Fresh forms whenever we switch to another trade.
  useEffect(() => {
    const s = (v: number | null) => (v == null ? '' : String(v));
    setDet({ entry: s(trade?.entry_price ?? null), sl: s(trade?.sl ?? null), tp: s(trade?.tp ?? null), risk: s(trade?.risk_pct ?? null) });
    setEx(emptyExit());
    setConfirmOverride(null);
    setError('');
  }, [trade?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setExpanded(null), [trade?.id, trade?.state]);
  useEffect(() => {
    if (!armedReset) return;
    const t = setTimeout(() => setArmedReset(false), 3000);
    return () => clearTimeout(t);
  }, [armedReset]);

  // Entry rules stay open until Enter, so number keys never land in a price field by surprise.
  const defaultStep: Step = !trade ? 'setup' : trade.state === 'DRAFT' || trade.state === 'TRADEABLE' ? 'entry' : trade.state === 'OPEN' ? 'exit' : 'log';
  const step = expanded ?? defaultStep;
  useEffect(() => {
    if (step === 'details') entryInput.current?.focus();
  }, [step]);
  const preOpen = trade?.state === 'DRAFT' || trade?.state === 'TRADEABLE';

  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const now = () => new Date().toISOString();

  const start = () => run(async () => {
    if (!rs) throw new Error('rules not loaded yet: connect once');
    const t = await saveTrade(newTrade({ id: crypto.randomUUID(), ...setup, pair: setupPair, now: now() }, rs));
    setSelId(t.id);
  });
  const patchSetup = (p: Partial<typeof setup>) => {
    setSetup((s) => ({ ...s, ...p }));
    if (trade && preOpen) void run(() => saveTrade({ ...trade, ...p }));
  };
  const toggle = (id: string) => trade && rs && preOpen && run(() => saveTrade(toggleEntry(trade, id, rs)));
  const doOpen = (override: boolean) => run(async () => {
    if (!trade || !rs) return;
    const d = { entry_price: num(det.entry, 'Entry', true)!, sl: num(det.sl, 'Stop loss', true)!, tp: num(det.tp, 'Take profit'), risk_pct: num(det.risk, 'Risk %') };
    try {
      await saveTrade(openTrade(trade, d, rs, now(), { override }));
      setConfirmOverride(null);
    } catch (e) {
      if (!/not tradeable/.test((e as Error).message)) throw e;
      const ratio = rr(d.entry_price, d.sl, d.tp);
      setConfirmOverride(missingEntry({ ...trade, entry_ticked: ratio != null && ratio < 2 ? trade.entry_ticked.filter((i) => i !== RR_RULE) : trade.entry_ticked }, rs));
    }
  });
  const doClose = () => run(async () => {
    if (!trade || !rs) return;
    if (!ex.reason) throw new Error('pick an exit reason');
    await saveTrade(closeTrade(trade, {
      exit_price: num(ex.price, 'Exit price', true)!, closed_at: ex.time ? new Date(ex.time).toISOString() : now(),
      exit_reason: ex.reason, marks: ex.marks,
      pnl: num(ex.pnl, 'P&L'), notes: ex.notes.trim() || null, screenshot_url: ex.url.trim() || null,
    }, rs));
  });
  const doLog = () => run(async () => {
    if (!trade) return;
    await saveTrade(logTrade(trade, now()));
    setSelId(null);
  });
  const reset = () => {
    setError('');
    setConfirmOverride(null);
    if (!trade) return setSetup({ mode: 'LIVE', pair: '', direction: 'long' });
    if (!preOpen && !armedReset) return setArmedReset(true); // an open/closed trade needs a second click
    setArmedReset(false);
    void run(async () => {
      await saveTrade({ ...trade, deleted_at: now() }); // soft delete: recoverable, synced to other clients
      setSelId(null);
    });
  };
  const cycleExit = (id: string) => setEx((x) => ({ ...x, marks: { ...x.marks, [id]: NEXT_MARK[x.marks[id] ?? 'na'] } }));
  const pickReason = (reason: string) => setEx((x) => ({
    ...x, reason,
    price: x.price || (reason === 'SL hit' && trade?.sl != null ? String(trade.sl) : reason === 'TP hit' && trade?.tp != null ? String(trade.tp) : ''),
  }));

  const entryRules = rs ? enabledRules(rs, 'entry') : [];
  const exitRules = rs ? enabledRules(rs, 'exit') : [];

  // Keyboard: 1–9 tick rules, Enter advances, Esc cancels.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const el = e.target as Partial<HTMLElement>;
    const is = (sel: string) => typeof el.matches === 'function' && el.matches(sel); // target may be the window itself
    const typing = is('input, textarea, select');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (confirmOverride) setConfirmOverride(null);
      else reset();
      return;
    }
    if (e.key === 'Enter') {
      if (is('button, a, textarea')) return; // let the focused control act
      e.preventDefault();
      if (step === 'setup') void start();
      else if (step === 'entry') setExpanded('details');
      else if (step === 'details') void doOpen(!!confirmOverride);
      else if (step === 'exit') void doClose();
      else if (step === 'log') void doLog();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
    const i = Number(e.key) - 1;
    if (preOpen && entryRules[i]) void toggle(entryRules[i].id);
    else if (trade?.state === 'OPEN' && exitRules[i]) cycleExit(exitRules[i].id);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    win.addEventListener('keydown', h); // the PiP window gets its own key events
    return () => win.removeEventListener('keydown', h);
  }, [win]);

  const sec = (id: Step, title: string, summary: ReactNode, enabled: boolean, body: ReactNode) => (
    <section className={`sec${step === id ? ' is-open' : ''}`}>
      <button className="sec-h" aria-expanded={step === id} disabled={!enabled} onClick={() => setExpanded(step === id ? null : id)}>
        <span className="sec-t">{title}</span>
        <span className="sec-s">{summary}</span>
      </button>
      {step === id && enabled && <div className="sec-b">{body}</div>}
    </section>
  );

  const ratio = det.entry && det.sl && det.tp ? rr(Number(det.entry), Number(det.sl), Number(det.tp)) : null;
  const missing = trade && rs ? missingEntry(trade, rs) : [];

  return (
    <div className="ov">
      <header className="ov-h">
        <span className="ov-brand"><span className="logo-mark" aria-hidden><ListChecks className="icon" /></span>TradeGate</span>
        <SyncPill />
        <div className="ov-actions">
          {pip && (
            <button className="btn btn-sm" onClick={pip.onClick} title={pip.label === 'Back' ? 'Return to the browser tab' : 'Pop out: floats above MT5'}>
              <PictureInPicture2 className="icon" aria-hidden />{pip.label}
            </button>
          )}
          <ThemeToggle compact />
          <button className={`btn btn-sm${armedReset ? ' btn-danger' : ''}`} onClick={reset} title="Reset (Esc)">
            <RotateCcw className="icon" aria-hidden />{armedReset ? 'Confirm reset' : 'Reset'}
          </button>
        </div>
      </header>

      {status.conflict && (
        <div className="banner warn" role="status">
          {status.conflict} <button className="btn btn-sm" onClick={clearConflict}>Dismiss</button>
        </div>
      )}

      <Strip trades={logged} mode={mode} />

      {active.length > 0 && (
        <nav className="tabs" aria-label="Active trades">
          {active.map((t) => (
            <button key={t.id} aria-pressed={t.id === trade?.id} onClick={() => setSelId(t.id)}>
              {t.direction === 'long' ? <ArrowUpRight className="icon ok" aria-label="long" /> : <ArrowDownRight className="icon bad" aria-label="short" />}{t.pair} <span className="muted">{t.state.toLowerCase()}</span>
            </button>
          ))}
          <button aria-pressed={!trade} onClick={() => setSelId('new')}>+ New</button>
        </nav>
      )}

      {!rs && <div className="banner warn">Rules not loaded. Connect to the internet once to cache them.</div>}

      <main className="ov-b">
        {sec('setup', 'Pair / Mode', trade ? `${trade.pair} · ${trade.direction} · ${trade.mode}` : `${setupPair} · ${setup.direction} · ${setup.mode}`, !trade || preOpen, (
          <>
            <Seg label="Pair" options={trade && !pairs.includes(trade.pair) ? [...pairs, trade.pair] : pairs} value={trade?.pair ?? setupPair} onPick={(pair) => patchSetup({ pair })} />
            <Seg label="Direction" options={['long', 'short'] as const} value={trade?.direction ?? setup.direction} onPick={(direction) => patchSetup({ direction })} />
            <Seg label="Mode" options={['LIVE', 'BACKTEST'] as const} value={trade?.mode ?? setup.mode} onPick={(m) => patchSetup({ mode: m })} />
            {!trade && <button className="btn btn-primary go" onClick={start} disabled={!rs}>Start checklist <kbd>Enter</kbd></button>}
          </>
        ))}

        {sec('entry', 'Entry rules', trade ? (missing.length ? `${entryRules.length - missing.length}/${entryRules.length}` : <span className="badge ok"><Check className="icon" aria-hidden />Tradeable</span>) : '', !!trade && preOpen, (
          <ul className="rules">
            {entryRules.map((r, i) => {
              const on = !!trade?.entry_ticked.includes(r.id);
              return (
                <li key={r.id}>
                  <button role="checkbox" aria-checked={on} className="rule" onClick={() => toggle(r.id)} title={r.text}>
                    <span className="box" aria-hidden>{on && <Check className="icon" strokeWidth={3} />}</span>
                    <span className="rule-l">{r.label}</span>
                    <kbd>{i + 1}</kbd>
                  </button>
                </li>
              );
            })}
          </ul>
        ))}

        {sec('details', 'Trade details', trade && !preOpen ? `${trade.entry_price} / SL ${trade.sl}${trade.tp != null ? ` / TP ${trade.tp}` : ''}` : '', !!trade && preOpen, (
          <>
            <div className="grid2">
              <Field label="Entry" value={det.entry} onChange={(entry) => setDet({ ...det, entry })} inputRef={entryInput} />
              <Field label="Stop loss" value={det.sl} onChange={(sl) => setDet({ ...det, sl })} />
              <Field label="Take profit" value={det.tp} onChange={(tp) => setDet({ ...det, tp })} />
              <Field label="Risk %" value={det.risk} onChange={(risk) => setDet({ ...det, risk })} />
            </div>
            <p className={`hint${ratio != null && ratio < 2 ? ' bad' : ''}`}>
              RR {ratio != null && Number.isFinite(ratio) ? `${ratio.toFixed(2)} : 1` : '–'}{ratio != null && ratio < 2 ? ' (below 2:1, so E7 counts as broken)' : ''}
            </p>
            {confirmOverride ? (
              <div className="override" role="alertdialog" aria-label="Override confirmation">
                <p><ShieldAlert className="icon" aria-hidden /> <strong>Not tradeable.</strong> Taking it logs a violation of:</p>
                <ul>{confirmOverride.map((id) => <li key={id}>{id}: {rs?.rules.find((r) => r.id === id)?.label}</li>)}</ul>
                <div className="row">
                  <button className="btn btn-danger go" onClick={() => doOpen(true)}>Take anyway <kbd>Enter</kbd></button>
                  <button className="btn" onClick={() => setConfirmOverride(null)}>Cancel <kbd>Esc</kbd></button>
                </div>
              </div>
            ) : (
              <button className={`btn go ${missing.length ? 'btn-warn' : 'btn-primary'}`} onClick={() => doOpen(false)}>
                Open trade <kbd>Enter</kbd>
              </button>
            )}
          </>
        ))}

        {sec('exit', 'Exit rules', trade?.state === 'CLOSED' ? `${trade.exit_reason} · ${fmtR(trade.result_r)}` : '', trade?.state === 'OPEN', (
          <>
            <ul className="rules">
              {exitRules.map((r, i) => {
                const m = ex.marks[r.id] ?? 'na';
                return (
                  <li key={r.id} className="xrule">
                    <span className="rule-l" title={r.text}><kbd>{i + 1}</kbd> {r.label}</span>
                    <div className="tri" role="radiogroup" aria-label={r.label}>
                      {(['followed', 'broken', 'na'] as const).map((v) => (
                        <button key={v} role="radio" aria-checked={m === v} className={`t-${v}`} onClick={() => setEx((x) => ({ ...x, marks: { ...x.marks, [r.id]: v } }))}>
                          {v === 'followed' ? 'Followed' : v === 'broken' ? 'Broken' : 'N/A'}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="hint">X5 is marked Broken automatically if the trade was held past Friday 21:00 UTC.</p>
            <Seg label="Exit reason" options={EXIT_REASONS} value={ex.reason} onPick={pickReason} />
            <div className="grid2">
              <Field label="Exit price" value={ex.price} onChange={(price) => setEx({ ...ex, price })} />
              <Field label="P&L (optional)" value={ex.pnl} onChange={(pnl) => setEx({ ...ex, pnl })} />
            </div>
            <label className="field">
              <span>Exit time <small className="muted">(empty = now)</small></span>
              <input type="datetime-local" value={ex.time}
                min={trade?.opened_at ? toLocalInput(trade.opened_at) : undefined}
                onChange={(e) => setEx({ ...ex, time: e.target.value })} />
            </label>
            <label className="field"><span>Notes</span><textarea rows={2} value={ex.notes} onChange={(e) => setEx({ ...ex, notes: e.target.value })} /></label>
            <Field label="Screenshot URL" value={ex.url} onChange={(url) => setEx({ ...ex, url })} type="url" />
            <button className="btn btn-primary go" onClick={doClose}>Close trade <kbd>Enter</kbd></button>
          </>
        ))}

        {sec('log', 'Log', '', trade?.state === 'CLOSED', trade && (
          <>
            <p className="result">
              <span className={(trade.result_r ?? 0) >= 0 ? 'ok' : 'bad'}>{fmtR(trade.result_r)}</span>
              {isViolation(trade)
                ? <span className="bad"> · Violation: {trade.broken_rules.join(', ')}</span>
                : <span className="ok"> · Rules followed</span>}
            </p>
            <button className="btn btn-primary go" onClick={doLog}>Log trade <kbd>Enter</kbd></button>
          </>
        ))}

        {error && <p className="banner err" role="alert">{error}</p>}
      </main>
    </div>
  );
}

function Strip({ trades, mode }: { trades: Trade[]; mode: Mode }) {
  const sorted = [...trades].sort((a, b) => (a.logged_at ?? '').localeCompare(b.logged_at ?? ''));
  const block = sorted.length ? Math.floor((sorted.length - 1) / 20) : 0;
  const items = sorted.slice(block * 20, block * 20 + 20);
  const viol = items.filter(isViolation).length;
  return (
    <div className="strip" aria-label={`${mode} sample block ${block + 1}: ${items.length} of 20 trades, ${viol} violations`}>
      <div className="strip-boxes">
        {Array.from({ length: 20 }, (_, i) => {
          const t = items[i];
          const cls = !t ? 'empty' : isViolation(t) ? 'viol' : (t.result_r ?? 0) > 0.1 ? 'win' : 'loss';
          return <span key={i} className={`sq ${cls}`} title={t ? `${t.pair} · ${t.closed_at?.slice(0, 10)} · ${fmtR(t.result_r)}${isViolation(t) ? ' · violation' : ''}` : 'empty'} />;
        })}
      </div>
      <span className="muted">{mode} · Block {block + 1} · {items.length}/20{viol ? ` · ${viol} violation${viol > 1 ? 's' : ''}` : ''}</span>
    </div>
  );
}

function Seg<T extends string>({ label, options, value, onPick }: { label: string; options: readonly T[]; value: string; onPick: (v: T) => void }) {
  return (
    <div className="field" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div className="seg">
        {options.map((o) => <button key={o} role="radio" aria-checked={value === o} onClick={() => onPick(o)}>{o}</button>)}
      </div>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', inputRef }: { label: string; value: string; onChange: (v: string) => void; type?: string; inputRef?: React.Ref<HTMLInputElement> }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input ref={inputRef} type={type} inputMode={type === 'text' ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
