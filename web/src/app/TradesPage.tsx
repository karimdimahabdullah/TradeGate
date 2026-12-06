import { ArrowDownRight, ArrowUpRight, Pencil, RotateCcw, Table2, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { db } from '../lib/db';
import { fmtR, num, toLocalInput } from '../lib/format';
import { useLive, useRules } from '../lib/live';
import { blocks, loggedInOrder, type Summary } from '../lib/metrics';
import { saveTrade } from '../lib/sync';
import { EXIT_REASONS, editTrade, enabledRules, isViolation, type ExitMark, type Mode, type Trade } from '../lib/trade';
import type { RuleSet } from '../shared/ruleset';
import { BacktestActions } from './BacktestTools';
import { Field, SampleBoxes, Seg } from './controls';
import { Placeholder, Shell } from './Shell';
import './trades.css';

const DAY = 86_400_000;
const pct = (x: number | null) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '–');

const PAGE = 50; // trade log rows shown per "Show more"

export function TradesPage() {
  const rs = useRules();
  const [mode, setMode] = useState<Mode>('LIVE');
  const all = useLive(() => db.trades.filter((t) => t.mode === mode).toArray(), [mode]) ?? [];
  const [editing, setEditing] = useState<Trade | null>(null);
  const [shown, setShown] = useState(PAGE);
  const pickMode = (m: Mode) => { setMode(m); setShown(PAGE); };
  const logged = loggedInOrder(all);
  const sample = blocks(all);
  const recentlyDeleted = all.filter((t) => t.state === 'LOGGED' && t.deleted_at && Date.now() - Date.parse(t.deleted_at) < 30 * DAY);
  // Keep the drawer on the freshest copy (sync may update it while open).
  const live = editing && all.find((t) => t.id === editing.id);

  return (
    <Shell
      title="Trades"
      subtitle={`${mode === 'LIVE' ? 'Live' : 'Backtest'} trades · 20-trade samples`}
      actions={<>{mode === 'BACKTEST' && rs && <BacktestActions rs={rs} />}<Seg label="Mode" options={['LIVE', 'BACKTEST'] as const} value={mode} onPick={pickMode} /></>}
    >
      {logged.length === 0 ? (
        <Placeholder icon={Table2} title={`No ${mode.toLowerCase()} trades logged yet`} text={mode === 'BACKTEST' ? 'Add backtest trades one by one or import a CSV file with the buttons above.' : 'Trades you log in the checklist overlay appear here, grouped into 20-trade samples.'} />
      ) : (
        <div className="stack">
          <section className="card panel" aria-labelledby="grid-h">
            <h2 id="grid-h">20-trade sample grid</h2>
            <p className="muted">Green: rules followed and won. Light green: followed, lost or breakeven. Red: a rule was broken. Click a box to edit that trade.</p>
            <div className="blocks">
              {[...sample].reverse().map((b) => (
                <article key={b.number} className="block">
                  <header>
                    <strong>Block {b.number}</strong>
                    <span className="muted num">{b.trades.length}/20 · {date(b.trades[0].logged_at)} – {date(b.trades.at(-1)!.logged_at)}</span>
                  </header>
                  <SampleBoxes trades={b.trades} onPick={setEditing} />
                  <Stats s={b.stats} />
                </article>
              ))}
            </div>
          </section>

          <section className="card panel" aria-labelledby="log-h">
            <h2 id="log-h">Trade log</h2>
            <p className="muted">{logged.length} {mode.toLowerCase()} trades, newest first.</p>
            <div className="table-wrap">
              <table className="log">
                <thead>
                  <tr><th>#</th><th>Closed</th><th>Pair</th><th className="r">Entry</th><th className="r">SL</th><th className="r">Exit</th><th className="r">Result</th><th>Rules</th><th>Exit reason</th><th><span className="sr">Edit</span></th></tr>
                </thead>
                <tbody>
                  {logged.map((t, i) => ({ t, n: i + 1 })).reverse().slice(0, shown).map(({ t, n }) => (
                    <tr key={t.id} onClick={() => setEditing(t)}>
                      <td className="num muted">{n}</td>
                      <td className="num">{date(t.closed_at)}</td>
                      <td>
                        <span className="pair">
                          {t.direction === 'long' ? <ArrowUpRight className="icon ok" aria-label="long" /> : <ArrowDownRight className="icon bad" aria-label="short" />}
                          {t.pair}
                        </span>
                      </td>
                      <td className="num r">{t.entry_price}</td>
                      <td className="num r">{t.sl}</td>
                      <td className="num r">{t.exit_price}</td>
                      <td className={`num r ${(t.result_r ?? 0) >= 0 ? 'ok' : 'bad'}`}>{fmtR(t.result_r)}</td>
                      <td>{isViolation(t) ? <span className="badge bad">Broke {t.broken_rules.join(', ')}</span> : <span className="badge ok">Followed</span>}</td>
                      <td className="muted">{t.exit_reason}</td>
                      <td><button className="btn btn-icon btn-sm" aria-label={`Edit ${t.pair} trade #${n}`} onClick={(e) => { e.stopPropagation(); setEditing(t); }}><Pencil className="icon" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {logged.length > shown && (
              <div className="log-more">
                <span className="muted num">Showing {shown} of {logged.length}</span>
                <button className="btn btn-sm" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, logged.length - shown)} more</button>
                <button className="btn btn-sm" onClick={() => setShown(logged.length)}>Show all</button>
              </div>
            )}
          </section>
        </div>
      )}

      {recentlyDeleted.length > 0 && (
        <section className="card panel" style={{ marginTop: 16 }} aria-labelledby="del-h">
          <h2 id="del-h">Recently deleted</h2>
          <p className="muted">Restore within 30 days. Deleted trades are left out of the grid and stats.</p>
          <ul className="deleted">
            {recentlyDeleted.map((t) => (
              <li key={t.id}>
                <span className="num">{t.pair} · {date(t.closed_at)} · {fmtR(t.result_r)}</span>
                <span className="muted">deleted {date(t.deleted_at)}</span>
                <button className="btn btn-sm" onClick={() => void saveTrade({ ...t, deleted_at: null })}><RotateCcw className="icon" aria-hidden />Restore</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {live && rs && <EditDrawer trade={live} rs={rs} onClose={() => setEditing(null)} />}
    </Shell>
  );
}

function Stats({ s }: { s: Summary }) {
  return (
    <dl className="stats">
      <div><dt>Win rate</dt><dd className="num">{pct(s.winRate)}</dd></div>
      <div><dt>Expectancy</dt><dd className="num">{s.expectancy == null ? '–' : fmtR(s.expectancy)}</dd></div>
      <div><dt>Net R</dt><dd className={`num ${s.netR >= 0 ? 'ok' : 'bad'}`}>{fmtR(s.netR)}</dd></div>
      <div><dt>Adherence</dt><dd className="num">{pct(s.adherence)}</dd></div>
    </dl>
  );
}

const str = (v: number | null) => (v == null ? '' : String(v));

function EditDrawer({ trade: t, rs, onClose }: { trade: Trade; rs: RuleSet; onClose: () => void }) {
  const exitRules = enabledRules(rs, 'exit');
  const entryRules = enabledRules(rs, 'entry');
  const initialMarks = (): Record<string, ExitMark> => Object.fromEntries(exitRules.map((r) => [
    r.id, t.exit_ticked.includes(r.id) ? 'followed' : t.broken_rules.includes(r.id) ? 'broken' : 'na',
  ]));
  const [f, setF] = useState({
    entry: str(t.entry_price), sl: str(t.sl), tp: str(t.tp), risk: str(t.risk_pct), exit: str(t.exit_price),
    time: t.closed_at ? toLocalInput(t.closed_at) : '', reason: t.exit_reason ?? '', pnl: str(t.pnl), notes: t.notes ?? '', url: t.screenshot_url ?? '',
  });
  const [marks, setMarks] = useState(initialMarks);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [armDelete, setArmDelete] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setSaved(false); };

  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);

  const save = async () => {
    setError('');
    try {
      const next = editTrade(t, {
        entry_price: num(f.entry, 'Entry', true), sl: num(f.sl, 'Stop loss', true), tp: num(f.tp, 'Take profit'), risk_pct: num(f.risk, 'Risk %'),
        exit_price: num(f.exit, 'Exit price', true), closed_at: f.time ? new Date(f.time).toISOString() : t.closed_at,
        exit_reason: f.reason, pnl: num(f.pnl, 'P&L'), notes: f.notes.trim() || null, screenshot_url: f.url.trim() || null, marks,
      }, rs);
      await saveTrade(next);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const remove = async () => {
    if (!armDelete) return setArmDelete(true);
    await saveTrade({ ...t, deleted_at: new Date().toISOString() });
    onClose();
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-h" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-h">
          <div>
            <h2 id="drawer-h">{t.pair} {t.direction} · <span className={(t.result_r ?? 0) >= 0 ? 'ok' : 'bad'}>{fmtR(t.result_r)}</span></h2>
            <p className="muted">{t.mode} · opened {date(t.opened_at)} · rules v{t.rules_version}</p>
          </div>
          <button className="btn btn-icon" aria-label="Close" onClick={onClose}><X className="icon" /></button>
        </header>

        <div className="drawer-b">
          <div className="grid2">
            <Field label="Entry" value={f.entry} onChange={set('entry')} inputRef={first} />
            <Field label="Stop loss" value={f.sl} onChange={set('sl')} />
            <Field label="Take profit" value={f.tp} onChange={set('tp')} />
            <Field label="Risk %" value={f.risk} onChange={set('risk')} />
            <Field label="Exit price" value={f.exit} onChange={set('exit')} />
            <Field label="P&L (optional)" value={f.pnl} onChange={set('pnl')} />
          </div>
          <label className="field"><span>Exit time</span><input type="datetime-local" value={f.time} onChange={(e) => set('time')(e.target.value)} /></label>
          <Seg label="Exit reason" options={EXIT_REASONS} value={f.reason} onPick={set('reason')} />

          <fieldset className="marks">
            <legend>Exit rules</legend>
            {exitRules.map((r) => (
              <div key={r.id} className="mark-row">
                <span title={r.text}><span className="num muted">{r.id}</span> {r.label}</span>
                <div className="tri" role="radiogroup" aria-label={r.label}>
                  {(['followed', 'broken', 'na'] as const).map((v) => (
                    <button key={v} role="radio" aria-checked={marks[r.id] === v} className={`t-${v}`} onClick={() => { setMarks({ ...marks, [r.id]: v }); setSaved(false); }}>
                      {v === 'followed' ? 'Followed' : v === 'broken' ? 'Broken' : 'N/A'}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>

          <label className="field"><span>Notes</span><textarea rows={4} value={f.notes} onChange={(e) => set('notes')(e.target.value)} /></label>
          <Field label="Screenshot URL" value={f.url} onChange={set('url')} type="url" />

          <details className="entry-record">
            <summary>Entry checklist (as recorded, not editable)</summary>
            <ul>
              {entryRules.map((r) => (
                <li key={r.id} className={t.entry_ticked.includes(r.id) ? 'ok' : t.broken_rules.includes(r.id) ? 'bad' : 'muted'}>
                  <span className="num">{r.id}</span> {r.label} · {t.entry_ticked.includes(r.id) ? 'met' : t.broken_rules.includes(r.id) ? 'broken (override)' : 'not ticked'}
                </li>
              ))}
            </ul>
          </details>

          {error && <p className="form-msg bad" role="alert">{error}</p>}
          {saved && <p className="form-msg ok" role="status">Saved. Other devices update within 15 seconds.</p>}
        </div>

        <footer className="drawer-f">
          <button className={`btn ${armDelete ? 'btn-danger' : ''}`} onClick={() => void remove()}>
            <Trash2 className="icon" aria-hidden />{armDelete ? 'Confirm delete' : 'Delete'}
          </button>
          <button className="btn btn-primary" onClick={() => void save()}>Save changes</button>
        </footer>
      </aside>
    </div>
  );
}
