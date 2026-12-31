import { ArrowDownRight, ArrowUpRight, Eye, ListFilter, RotateCcw, Table2, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { db } from '../lib/db';
import { fmtR } from '../lib/format';
import { useLive, useRules } from '../lib/live';
import { applyFilters, blocks, excursion, loggedInOrder, type Filters, type Summary } from '../lib/metrics';
import { deleteTrade, saveTrade } from '../lib/sync';
import { Mt5Inbox, useMt5For } from './mt5/Mt5';
import { TagPicker, type TagPatch } from './Tags';
import { SeenMark, useUnseen } from './alerts/Alerts';
import { enabledRules, entryRulesFor, EXIT_REASONS, isTagged, isViolation, ruleText, type Mode, type Trade } from '../lib/trade';
import { ruleNo, type RuleSet } from '../shared/ruleset';
import { CLEARED_BEFORE, RESTORE_DAYS } from '../shared/settings';
import { BacktestActions } from './BacktestTools';
import { FilterDates, FilterSelects, SampleBoxes, Seg, Select, useBackCloses } from './controls';
import { Placeholder, Shell } from './Shell';
import { Formatted } from './RichText';
import './trades.css';

const DAY = 86_400_000;
const pct = (x: number | null) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '–');

const RESULTS = { win: 'win', loss: 'loss', breakeven: 'be' } as const;
const PAGE = 50; // trade log rows shown per "Show more"

export function TradesPage() {
  const rs = useRules();
  const [mode, setMode] = useState<Mode>('LIVE');
  const all = useLive(() => db.trades.filter((t) => t.mode === mode).toArray(), [mode]) ?? [];
  const [editing, setEditing] = useState<Trade | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [f, setF] = useState<Partial<Filters>>({}); // trade log only: the sample grid always shows every trade
  const [showFilters, setShowFilters] = useState(false); // phones only: the filters fill half the screen
  const filter = (p: Partial<Filters>) => { setF((x) => ({ ...x, ...p })); setShown(PAGE); };
  const pickMode = (m: Mode) => { setMode(m); setF({}); setShown(PAGE); };
  const logged = loggedInOrder(all);
  const filtering = Object.values(f).some(Boolean);
  const match = new Set(applyFilters(all, { ...f, mode }));
  const log = logged.map((t, i) => ({ t, n: i + 1 })).filter((x) => match.has(x.t)).reverse(); // # stays the trade's own number
  const sample = blocks(all);
  const recentlyDeleted = all.filter((t) => t.state === 'LOGGED' && t.deleted_at && t.deleted_at >= CLEARED_BEFORE && Date.now() - Date.parse(t.deleted_at) < RESTORE_DAYS * DAY);
  // Keep the drawer on the freshest copy (sync may update it while open).
  const live = editing && all.find((t) => t.id === editing.id);
  const unseen = useUnseen();
  const open = (t: Trade) => { setEditing(t); unseen.seeTrade(t.id); }; // opening a trade = seen (reads the DB, no wait)
  // A trade open in the drawer is seen, including an alert for it that syncs in while it's open (e.g. right after a push tap).
  const openNew = !!editing && unseen.trade(editing.id);
  useEffect(() => { if (editing && openNew) unseen.seeTrade(editing.id); }, [editing?.id, openNew]); // eslint-disable-line react-hooks/exhaustive-deps
  // Deep link from an alert: /trades?t=<id> opens that trade (switching to Backtest if it is a backtest trade).
  const [linked, setLinked] = useState(() => new URLSearchParams(location.search).get('t'));
  useEffect(() => {
    if (!linked) return;
    void db.trades.get(linked).then((t) => {
      if (!t) return; // not synced here yet: tried again when trades change
      if (t.mode !== mode) return pickMode(t.mode);
      open(t); setLinked(null); history.replaceState(null, '', '/trades');
    });
  }, [linked, all.length, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Shell
      title="Trades"
      subtitle={`${mode === 'LIVE' ? 'Live' : 'Backtest'} trades · 20-trade samples`}
      actions={<>{mode === 'BACKTEST' && rs && <BacktestActions rs={rs} />}<Seg label="Mode" options={['LIVE', 'BACKTEST'] as const} value={mode} onPick={pickMode} /></>}
    >
      {mode === 'LIVE' && <Mt5Inbox rs={rs} />}
      {logged.length === 0 ? (
        <Placeholder icon={Table2} title={`No ${mode.toLowerCase()} trades logged yet`} text={mode === 'BACKTEST' ? 'Add backtest trades one by one or import a CSV file with the buttons above.' : 'Trades you log in the checklist overlay appear here, grouped into 20-trade samples.'} />
      ) : (
        <div className="stack">
          <section className="card panel" aria-labelledby="grid-h">
            <h2 id="grid-h">20-trade sample grid</h2>
            <p className="muted">Green: rules followed and won. Light green: followed, lost or breakeven. Red: a rule was broken. Click a box to view that trade.</p>
            <div className="blocks">
              {[...sample].reverse().map((b) => (
                <article key={b.number} className="block">
                  <header>
                    <strong>Block {b.number}</strong>
                    <span className="muted num">{b.trades.length}/20 · {date(b.trades[0].logged_at)} – {date(b.trades.at(-1)!.logged_at)}</span>
                  </header>
                  <SampleBoxes trades={b.trades} onPick={open} />
                  <Stats s={b.stats} />
                </article>
              ))}
            </div>
          </section>

          <section className="card panel" aria-labelledby="log-h">
            <h2 id="log-h">Trade log</h2>
            <p className="muted" role="status">{filtering ? `${log.length} of ${logged.length}` : logged.length} {mode.toLowerCase()} trade{logged.length === 1 ? '' : 's'}, newest first.</p>
            <button className="btn btn-sm log-filter-btn" aria-expanded={showFilters} aria-controls="log-filters" onClick={() => setShowFilters(!showFilters)}><ListFilter className="icon" aria-hidden />{filtering ? 'Filters on' : 'Filter'}</button>
            <div className={`filters log-filters${showFilters ? ' is-open' : ''}`} id="log-filters" role="group" aria-label="Filter the trade log">
              <FilterSelects f={{ ...f, mode }} set={filter} pairs={[...new Set(logged.map((t) => t.pair))].sort()} />
              <Select label="Result" value={Object.entries(RESULTS).find(([, v]) => v === f.result)?.[0] ?? ''} onChange={(v) => filter({ result: RESULTS[v as keyof typeof RESULTS] })} options={Object.keys(RESULTS)} />
              <Select label="Exit reason" value={f.reason ?? ''} onChange={(v) => filter({ reason: v || undefined })} options={[...EXIT_REASONS]} />
              <FilterDates f={{ ...f, mode }} set={filter} />
              {filtering && <button className="btn btn-sm" onClick={() => { setF({}); setShown(PAGE); }}><X className="icon" aria-hidden />Clear</button>}
            </div>
            {!log.length && <p className="muted">No trades match these filters.</p>}
            <div className="table-wrap">
              <table className="log">
                <thead>
                  <tr><th><span className="sr">Seen</span></th><th>#</th><th>Closed</th><th>Pair</th><th className="r">Entry</th><th className="r">SL</th><th className="r">Exit</th><th className="r">Result</th><th>Rules</th><th>Exit reason</th><th><span className="sr">View</span></th></tr>
                </thead>
                <tbody>
                  {log.slice(0, shown).map(({ t, n }) => (
                    <tr key={t.id} className={unseen.trade(t.id) ? 'is-new' : undefined} onClick={() => open(t)}>
                      <td><SeenMark isNew={unseen.trade(t.id)} /></td>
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
                      <td>{isViolation(t) ? <span className="badge bad">Broke {t.broken_rules.map(ruleNo).join(', ')}</span> : <span className="badge ok">Followed</span>}</td>
                      <td className="muted">{t.exit_reason}</td>
                      <td><button className="btn btn-icon btn-sm" aria-label={`View ${t.pair} trade #${n}`} onClick={(e) => { e.stopPropagation(); open(t); }}><Eye className="icon" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {log.length > shown && (
              <div className="log-more">
                <span className="muted num">Showing {shown} of {log.length}</span>
                <button className="btn btn-sm" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, log.length - shown)} more</button>
                <button className="btn btn-sm" onClick={() => setShown(log.length)}>Show all</button>
              </div>
            )}
          </section>
        </div>
      )}

      {recentlyDeleted.length > 0 && (
        <section className="card panel" style={{ marginTop: 16 }} aria-labelledby="del-h">
          <h2 id="del-h">Recently deleted</h2>
          <p className="muted">Restore within {RESTORE_DAYS} days. Deleted trades are left out of the grid and stats.</p>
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

      {live && rs && <TradeDrawer trade={live} rs={rs} onClose={() => setEditing(null)} />}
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

/** Logged trades are a record, not a draft: read-only (user decision 2026-12-06). Only Delete (restorable for RESTORE_DAYS),
 *  and tags once, for a trade logged without any (e.g. straight from the MT5 Inbox). */
function TradeDrawer({ trade: t, rs, onClose }: { trade: Trade; rs: RuleSet; onClose: () => void }) {
  const exitRules = enabledRules(rs, 'exit').filter((r) => r.version <= t.rules_version || t.exit_ticked.includes(r.id) || t.broken_rules.includes(r.id));
  const entryRules = entryRulesFor(t, rs); // rules added after this trade are not listed as missed
  const [armDelete, setArmDelete] = useState(false);
  const [tags, setTags] = useState<TagPatch>({});
  const points = excursion(t, useMt5For(t.id));
  const closeBtn = useRef<HTMLButtonElement>(null);
  useBackCloses(true, onClose);
  const account = useLive(() => (t.account_id ? db.challenges.get(t.account_id) : Promise.resolve(undefined)), [t.account_id]);

  // Focus Close once when the drawer opens, and give focus back to what opened it when it closes (not on every sync re-render).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); opener?.focus?.(); };
  }, []);

  const remove = async () => {
    if (!armDelete) return setArmDelete(true);
    await deleteTrade(t);
    onClose();
  };
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '–');
  const mark = (id: string) => (t.exit_ticked.includes(id) ? 'followed' : t.broken_rules.includes(id) ? 'broken' : 'na');
  const rows: [string, string | number | null][] = [
    ['Entry', t.entry_price], ['Stop loss', t.sl], ['Take profit', t.tp], ['Risk %', t.risk_pct],
    ['Exit price', t.exit_price], ['P&L', t.pnl], ['Opened', when(t.opened_at)], ['Closed', when(t.closed_at)], ['Exit reason', t.exit_reason],
    ...(points ? [['Best point', fmtR(points.best)], ['Worst point', fmtR(points.worst)]] as [string, string][] : []),
    ...(isTagged(t) ? [['Setup', t.setup ?? null], ['Mood', t.mood ?? null], ['Mistakes', t.mistakes?.join(', ') || 'None']] as [string, string | null][] : []),
    ...(t.mode === 'LIVE' ? [['Account', account?.name ?? (t.account_id ? 'Deleted challenge' : 'Personal')] as [string, string]] : []),
  ];

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-h" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-h">
          <div>
            <h2 id="drawer-h">{t.pair} {t.direction} · <span className={(t.result_r ?? 0) >= 0 ? 'ok' : 'bad'}>{fmtR(t.result_r)}</span></h2>
            <p className="muted">{t.mode} · opened {date(t.opened_at)} · rules v{t.rules_version} · read-only record</p>
          </div>
          <button ref={closeBtn} className="btn btn-icon" aria-label="Close" onClick={onClose}><X className="icon" /></button>
        </header>

        <div className="drawer-b">
          <dl className="trade-facts">
            {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v ?? '–'}</dd></div>)}
          </dl>

          <section className="marks" aria-label="Exit rules">
            <h3>Exit rules</h3>
            <ul>
              {exitRules.map((r) => {
                const m = mark(r.id);
                return (
                  <li key={r.id} className={m === 'broken' ? 'bad' : m === 'followed' ? 'ok' : 'muted'}>
                    <span className="num">{ruleNo(r.id)}</span> {r.label} · {m === 'followed' ? 'Followed' : m === 'broken' ? 'Broken' : 'N/A'}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="marks" aria-label="Entry checklist">
            <h3>Entry checklist</h3>
            <ul>
              {entryRules.map((r) => (
                <li key={r.id} className={t.entry_ticked.includes(r.id) ? 'ok' : t.broken_rules.includes(r.id) ? 'bad' : 'muted'}>
                  <span className="num">{ruleNo(r.id)}</span> {ruleText(r, t.direction).label} · {t.entry_ticked.includes(r.id) ? 'met' : t.broken_rules.includes(r.id) ? 'broken (override)' : 'not ticked'}
                </li>
              ))}
            </ul>
          </section>

          {!isTagged(t) && (
            <section className="marks" aria-label="Add tags">
              <h3>Add tags</h3>
              <TagPicker value={tags} onChange={(f) => setTags((x) => ({ ...x, ...f(x) }))} mistakes />
              <button className="btn btn-sm" style={{ marginTop: 12 }} disabled={!(tags.setup || tags.mood || tags.mistakes?.length)}
                onClick={() => void saveTrade({ ...t, ...tags })}>Save tags</button>
            </section>
          )}

          {t.notes && <section className="marks" aria-label="Notes"><h3>Notes</h3><Formatted text={t.notes} /></section>}
          {t.screenshot_url && <a href={t.screenshot_url} target="_blank" rel="noopener noreferrer">Open screenshot</a>}
        </div>

        <footer className="drawer-f">
          <button className={`btn ${armDelete ? 'btn-danger' : ''}`} onClick={() => void remove()}>
            <Trash2 className="icon" aria-hidden />{armDelete ? 'Delete this trade?' : 'Delete'}
          </button>
          <button className="btn" onClick={onClose}>Close</button>
        </footer>
      </aside>
    </div>
  );
}
