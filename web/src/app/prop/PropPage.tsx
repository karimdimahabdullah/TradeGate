import { AlertTriangle, ArrowLeft, BookmarkPlus, Pencil, Play, Plus, Trash2, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from '../../lib/db';
import { band, fmtR, money, toNumber } from '../../lib/format';
import { useLive } from '../../lib/live';
import { challengeTrades, equityCurve, evaluate, lotPnl, simulate, tradeDollars, type Evaluation, type Status } from '../../lib/prop';
import { saveProfiles, useProfiles } from '../../lib/settings';
import { LineChart } from '../dashboard/charts';
import { saveChallenge } from '../../lib/sync';
import type { Trade } from '../../lib/trade';
import {
  DAY_LABEL, DD_LABEL, IDLE_LIMIT, PRESETS, presetRules, tradingDay, type Challenge, type ChallengeRules, type DayBoundary, type DrawdownType, type Profile, type Txn,
} from '../../shared/prop';
import { Placeholder, Shell } from '../Shell';
import { useMt5Account } from '../mt5/Mt5';
import { FlowBar } from '../Glow';
import { FloorChart } from './FloorChart';
import './prop.css';

const pct = (v: number | null) => (v == null ? '–' : `${v.toFixed(1)}%`);
const today = () => new Date().toISOString().slice(0, 10);
const statusCls: Record<Status, string> = { ACTIVE: 'active', PASSED: 'passed', FAILED: 'failed' };

type View = { kind: 'list' } | { kind: 'detail'; id: string } | { kind: 'edit'; id: string | null };
const readView = (): View => {
  const q = new URLSearchParams(location.search);
  if (q.get('c')) return { kind: 'detail', id: q.get('c')! };
  if (q.has('new')) return { kind: 'edit', id: null };
  if (q.get('edit')) return { kind: 'edit', id: q.get('edit')! };
  return { kind: 'list' };
};
const urlOf = (v: View) => (v.kind === 'list' ? '/prop' : v.kind === 'detail' ? `/prop?c=${v.id}` : v.id ? `/prop?edit=${v.id}` : '/prop?new');

export function PropPage() {
  const challenges = useLive(() => db.challenges.filter((c) => !c.deleted_at).toArray().then((a) => a.sort((x, y) => x.created_at.localeCompare(y.created_at))), []);
  const trades = useLive(() => db.trades.toArray(), []) ?? [];
  const [view, setView] = useState<View>(readView);
  const go = (v: View) => { history.pushState(null, '', urlOf(v)); setView(v); scrollTo(0, 0); };
  useEffect(() => {
    const back = () => setView(readView());
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  const mt5 = useLive(() => db.mt5.toArray(), []) ?? []; // evaluate() adds the MT5 P&L that is not in the journal
  const evals = useMemo(() => new Map((challenges ?? []).map((c) => [c.id, evaluate(c, trades, undefined, mt5)])), [challenges, trades, mt5]);

  if (view.kind === 'edit') {
    const existing = view.id ? challenges?.find((c) => c.id === view.id) : undefined;
    if (view.id && !existing) return <Shell title="Prop challenges"><p className="muted">Loading…</p></Shell>;
    return <ChallengeForm key={view.id ?? 'new'} existing={existing} onDone={(id) => go(id ? { kind: 'detail', id } : { kind: 'list' })} />;
  }
  if (view.kind === 'detail') {
    const c = challenges?.find((x) => x.id === view.id);
    if (!c) return <Shell title="Prop challenges"><p className="muted">{challenges ? 'This challenge was deleted.' : 'Loading…'} <a href="/prop">All challenges</a></p></Shell>;
    return <Detail c={c} e={evals.get(c.id)!} trades={trades} onBack={() => go({ kind: 'list' })} onEdit={() => go({ kind: 'edit', id: c.id })} />;
  }

  const list = challenges ?? [];
  const all = list.map((c) => ({ c, e: evals.get(c.id)! }));
  const count = (s: Status) => all.filter((x) => x.e.status === s).length;
  const total = all.reduce((a, x) => a + x.e.netPnl, 0);
  return (
    <Shell title="Prop challenges" subtitle="Drawdown, daily loss, profit target, trading days and consistency for each funded-account challenge"
      actions={<button className="btn btn-primary" onClick={() => go({ kind: 'edit', id: null })}><Plus className="icon" aria-hidden />New challenge</button>}>
      {challenges && list.length === 0 ? (
        <Placeholder icon={Trophy} title="No prop challenges yet" text="Add a challenge (FTMO, FundedNext, The5ers or your own rules). Then pick it as the Account in the overlay when you trade it." />
      ) : (
        <>
          <div className="prop-stats card" role="status">
            <span>Total P&L <strong className={`pill num ${total >= 0 ? 'ok' : 'bad'}`}>{money(total, true)}</strong></span>
            <span>Accounts <strong>{list.length}</strong></span>
            <span>Active <strong className="st-active">{count('ACTIVE')}</strong></span>
            <span>Passed <strong className="st-passed">{count('PASSED')}</strong></span>
            <span>Failed <strong className="st-failed">{count('FAILED')}</strong></span>
          </div>
          <div className="prop-cards">
            {all.map(({ c, e }) => <AccountCard key={c.id} c={c} e={e} onOpen={() => go({ kind: 'detail', id: c.id })} />)}
          </div>
          {all.length > 0 && <AccountsTable rows={all} onOpen={(id) => go({ kind: 'detail', id })} />}
        </>
      )}
      <MyProfiles />
      <Simulator trades={trades} />
    </Shell>
  );
}

/** `pop` = something was reached: stars where the bar arrives. */
export function Bar({ label, value, right, tone, pop = false }: { label: string; value: number; right: string; tone: string; pop?: boolean }) {
  return (
    <div className="pbar" role="progressbar" aria-label={label} aria-valuenow={Math.round(Math.max(0, Math.min(100, value)))} aria-valuemin={0} aria-valuemax={100} aria-valuetext={right}>
      <div className="pbar-h"><span>{label}</span><span className="num">{right}</span></div>
      <FlowBar value={value} pop={pop} tone={tone} />
    </div>
  );
}

function StatusBadge({ s }: { s: Status }) {
  return <span className={`pstatus ${statusCls[s]}`}>{s === 'ACTIVE' ? 'Active' : s === 'PASSED' ? 'Passed' : 'Failed'}</span>;
}

function AccountCard({ c, e, onOpen }: { c: Challenge; e: Evaluation; onOpen: () => void }) {
  const r = c.rules;
  // The glow says how the account is doing: the app's accent when healthy, else the buffer's own warning colour.
  const health = band(e.bufferPct);
  const tone = e.status === 'PASSED' ? 'tone-ok' : e.status === 'FAILED' ? 'tone-bad is-still' : health === 'ok' ? '' : `tone-${health}`;
  const target = e.targetPct ?? 0;
  return (
    <article className={`glow is-quiet pcard is-on ${tone}`}>
      <span className="pb-rim" aria-hidden />
      <div className="pb-glass">
      <div className="pcard-h">
        <span className="pb-mark" aria-hidden><Trophy className="icon" /></span>
        <div>
          {/* the title link covers the whole card (::after), so the card stays one click while its contents stay readable */}
          <h2><a className="pcard-link" href={`/prop?c=${c.id}`} onClick={(ev) => { ev.preventDefault(); onOpen(); }}>{c.firm} — {c.name}</a></h2>
          <p className="muted">{c.phase} · {money(r.start_balance)} · {DD_LABEL[r.dd_type]}</p>
        </div>
        <StatusBadge s={e.status} />
      </div>
      {e.reason && <p className="pcard-reason">{e.reason} · {e.failedOn}</p>}
      <dl className="pcard-kpis">
        <div><dt>Balance</dt><dd className={`pill num ${e.netPnl >= 0 ? 'ok' : 'bad'}`}>{money(e.balance)}<span className="sr"> ({e.netPnl >= 0 ? 'up' : 'down'} {money(Math.abs(e.netPnl))})</span></dd></div>
        <Mt5Kpi login={c.mt5_login} calculated={e.balance} />
        <div><dt>DD buffer</dt><dd className={`pill num ${band(e.bufferPct)}`}>{money(Math.max(0, e.buffer))}<span className="sr"> ({BAND_WORD[band(e.bufferPct)]})</span></dd></div>
        <div><dt>Trading days</dt><dd className="num">{e.tradingDays} / {r.min_days}</dd></div>
      </dl>
      <Bar label="Drawdown buffer" value={e.bufferPct} right={`${Math.round(e.bufferPct)}%`} tone={`tone-${health}`} pop={e.bufferPct > 0 && e.status !== 'FAILED'} />
      {r.profit_target != null && (
        <Bar label="Profit target" value={target} right={`${money(e.netPnl)} / ${money(r.profit_target)}`} tone={target >= 100 ? 'tone-ok' : 'tone-accent'} pop={target > 0 && e.status !== 'FAILED'} />
      )}
      </div>
    </article>
  );
}
const BAND_WORD: Record<string, string> = { ok: 'healthy', warn: 'getting low', bad: 'critical' };

function AccountsTable({ rows, onOpen }: { rows: { c: Challenge; e: Evaluation }[]; onOpen: (id: string) => void }) {
  return (
    <section className="card panel ptable-wrap" aria-labelledby="pt-h">
      <h2 id="pt-h">All accounts</h2>
      <div className="ptable-scroll">
        <table className="ptable">
          <thead><tr><th>Account</th><th>Firm</th><th>Phase</th><th>Status</th><th>Failure reason</th><th className="r">P&L</th><th className="r">Balance</th><th className="r">MT5 balance</th>
            <th className="r">DD buffer</th><th className="r">Buffer %</th><th className="r">Target</th><th className="r">Consistency</th><th className="r">Days</th></tr></thead>
          <tbody>
            {rows.map(({ c, e }) => (
              <tr key={c.id} onClick={() => onOpen(c.id)} tabIndex={0} onKeyDown={(k) => k.key === 'Enter' && onOpen(c.id)}>
                <td className="pt-name"><strong>{c.name}</strong></td><td>{c.firm}</td><td>{c.phase}</td><td className="pt-status"><StatusBadge s={e.status} /></td>
                <td className="muted">{e.reason ?? ''}</td>
                <td className={`r num ${e.netPnl >= 0 ? 'ok' : 'bad'}`} data-l="P&L">{money(e.netPnl, true)}</td>
                <td className="r num">{money(e.balance)}</td>
                <Mt5Cell login={c.mt5_login} />
                <td className="r num">{money(Math.max(0, e.buffer))}</td>
                <td className={`r num t-${band(e.bufferPct)}`} data-l="Buffer">{pct(e.bufferPct)}</td>
                <td className="r num">{c.rules.profit_target == null ? '–' : pct(e.targetPct)}</td>
                <td className="r num">{e.consistency ? pct(e.consistency.score) : '–'}</td>
                <td className="r num" data-l="Days">{e.tradingDays} / {c.rules.min_days}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Widget({ title, value, tone, children }: { title: string; value: ReactNode; tone?: string; children?: ReactNode }) {
  return (
    <article className={`glow is-quiet pw is-on ${tone?.replace('t-', 'tone-') ?? ''}`}>
      <span className="pb-rim" aria-hidden />
      <div className="pb-glass">
        <h3>{title}</h3>
        <p className={`pw-v num ${tone ?? ''}`}>{value}</p>
        <div className="pw-sub">{children}</div>
      </div>
    </article>
  );
}

/** Card KPI: MT5's live balance (red when it differs from the calculated balance). */
function Mt5Kpi({ login, calculated }: { login: string | null | undefined; calculated: number }) {
  const { live } = useMt5Account(login);
  if (!live) return null;
  const off = Math.abs(live.balance - calculated) >= 0.01;
  return <div><dt>MT5 balance</dt><dd className={`pill num ${off ? 'bad' : 'ok'}`} title={off ? `Differs by ${money(live.balance - calculated, true)}: log your MT5 Inbox trades` : 'Matches'}>{money(live.balance)}<span className="sr"> ({off ? `differs by ${money(live.balance - calculated, true)}` : 'matches'})</span></dd></div>;
}
const Mt5Cell = ({ login }: { login: string | null | undefined }) => {
  const { live } = useMt5Account(login);
  return <td className="r num">{live ? money(live.balance) : '–'}</td>;
};

/** The EA's live MT5 balance next to the calculated one; warns when they differ (usually Inbox trades not logged yet). */
function Mt5Balance({ login, calculated }: { login: string | null | undefined; calculated: number }) {
  const { live, pending } = useMt5Account(login);
  if (!live) return null;
  const off = Math.abs(live.balance - calculated) >= 0.01;
  const stale = Date.now() - Date.parse(live.at) > 10 * 60_000; // the EA reports every minute while MT5 is open
  return <>
    <span>MT5 balance {money(live.balance)}{live.equity != null ? ` · equity ${money(live.equity)}` : ''} · updated {new Date(live.at).toLocaleString(undefined, { ...(stale && { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' })}</span>
    {stale && <span className="t-warn" role="note">MT5 is not sending updates. Open MT5 with TradeGateSync running to refresh.</span>}
    {off && <span className="bad" role="note">
      Differs by {money(live.balance - calculated, true)}. {pending > 0
        ? `${pending} MT5 trade${pending > 1 ? 's' : ''} not logged yet: Trades → MT5 Inbox.`
        : 'Check fees, deposits or trades logged without this account.'}
    </span>}
  </>;
}

function Detail({ c, e, trades, onBack, onEdit }: { c: Challenge; e: Evaluation; trades: Trade[]; onBack: () => void; onEdit: () => void }) {
  const r = c.rules;
  const [arm, setArm] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 3000); return () => clearTimeout(t); }, [arm]);
  const mine = challengeTrades(c, trades).sort((a, b) => b.closed_at!.localeCompare(a.closed_at!));
  const remove = async () => {
    if (!arm) return setArm(true);
    await saveChallenge({ ...c, deleted_at: new Date().toISOString() });
    onBack();
  };
  return (
    <Shell title={c.name} subtitle={`${c.firm} · ${c.phase} · ${money(r.start_balance)} · from ${c.start_date}`}
      actions={<>
        <button className="btn" onClick={onBack}><ArrowLeft className="icon" aria-hidden />All challenges</button>
        <button className="btn" onClick={onEdit}><Pencil className="icon" aria-hidden />Edit rules</button>
        <button className={`btn ${arm ? 'btn-danger' : ''}`} onClick={() => void remove()}><Trash2 className="icon" aria-hidden />{arm ? 'Delete this challenge?' : 'Delete'}</button>
      </>}>
      <div className={`pstatus-card card ${statusCls[e.status]}`}>
        <StatusBadge s={e.status} />
        <span>{e.status === 'FAILED' ? `Failed on ${e.failedOn}` : e.status === 'PASSED' ? `Passed on ${e.passedOn}` : r.profit_target == null ? 'Funded account: protect the drawdown buffer' : 'In progress'}</span>
        <span className="muted">{e.trades} trade{e.trades === 1 ? '' : 's'} · {DD_LABEL[r.dd_type]} drawdown · day ends {DAY_LABEL[r.day_boundary]}</span>
      </div>
      {e.reason && <div className="banner-fail" role="alert"><AlertTriangle className="icon" aria-hidden /><span><strong>{e.reason}</strong> on {e.failedOn}.</span></div>}
      {e.missingDollars > 0 && <p className="banner-note" role="note">{e.missingDollars} older trade{e.missingDollars > 1 ? 's have' : ' has'} no P&L, lots or risk %, so {e.missingDollars > 1 ? 'they count' : 'it counts'} as $0. New challenge trades always get a dollar result.</p>}

      <div className="pwidgets">
        <Widget title="Drawdown buffer" value={money(Math.max(0, e.buffer))} tone={`t-${band(e.bufferPct)}`}>
          <Bar label="Room left" value={e.bufferPct} right={`${Math.round(e.bufferPct)}%`} tone={`tone-${band(e.bufferPct)}`} pop={e.bufferPct > 0 && e.status !== 'FAILED'} />
          <span>Floor {money(e.floor)} · max {money(r.max_dd)}</span>
        </Widget>
        <Widget title="Profit target" value={r.profit_target == null ? 'None' : pct(e.targetPct)} tone={(e.targetPct ?? 0) >= 100 ? 't-ok' : ''}>
          {r.profit_target != null
            ? <>
              <Bar label="Progress" value={e.targetPct ?? 0} right={`${money(e.netPnl)} / ${money(r.profit_target)}`} tone={(e.targetPct ?? 0) >= 100 ? 'tone-ok' : 'tone-accent'} pop={(e.targetPct ?? 0) > 0 && e.status !== 'FAILED'} />
              {e.netPnl < r.profit_target && <span>{money(r.profit_target - e.netPnl)} to go · pass at {money(r.start_balance + r.profit_target)}</span>}
            </>
            : <span>Funded accounts have no target.</span>}
        </Widget>
        <Widget title="Daily loss left today" value={r.daily_loss == null ? 'None' : money(Math.max(0, e.dailyLeftToday ?? 0))} tone={e.dailyBreachDays ? 't-bad' : ''}>
          {r.daily_loss != null && <>
            <span>Limit {money(r.daily_loss)} from the day's opening balance</span>
            <span>Deepest dip {money(e.dailyWorstDip)} · breach days {e.dailyBreachDays}</span>
          </>}
        </Widget>
        <Widget title="Consistency" value={e.consistency ? pct(e.consistency.score) : 'Off'} tone={e.consistency ? (e.consistency.ok ? 't-ok' : 't-warn') : ''}>
          {e.consistency
            ? <span>Best day ≤ {r.consistency_pct}% of profit.{e.consistency.needed > 0 ? ` Earn ${money(e.consistency.needed)} more on other days.` : ' Met.'}</span>
            : <span>No consistency rule set.</span>}
        </Widget>
        <Widget title="Trading days" value={`${e.tradingDays} / ${r.min_days}`} tone={e.tradingDays >= r.min_days ? 't-ok' : ''}>
          <Bar label="Minimum days" value={r.min_days ? (e.tradingDays / r.min_days) * 100 : 100} right={`${e.tradingDays} of ${r.min_days}`} tone={e.tradingDays >= r.min_days ? 'tone-ok' : 'tone-accent'} pop={e.tradingDays >= r.min_days && e.status !== 'FAILED'} />
        </Widget>
        <Widget title="Current balance" value={money(e.balance)} tone={e.netPnl >= 0 ? 't-ok' : 't-bad'}>
          <span>{money(r.start_balance)} start · {money(e.netPnl, true)} net</span>
          {e.untrackedCount > 0 && <span>Includes {money(e.untrackedPnl, true)} from {e.untrackedCount} MT5 trade{e.untrackedCount > 1 ? 's' : ''} not in your journal (dismissed or deleted)</span>}
          <Mt5Balance login={c.mt5_login} calculated={e.balance} />
        </Widget>
        <Widget title="Worst drawdown" value={money(e.worstDD)}>
          <span>Largest drop from a realized peak ({money(e.peak)})</span>
        </Widget>
        <Widget title="R performance" value={fmtR(e.rTotal)} tone={e.rTotal >= 0 ? 't-ok' : 't-bad'}>
          <span>{fmtR(e.rAvg)} per trade · {e.trades} trades</span>
        </Widget>
      </div>

      <section className="card panel" aria-labelledby="eq-h">
        <h2 id="eq-h">Balance vs drawdown floor</h2>
        <p className="muted">Closing balance per trading day, the floor you must stay above, the realized peak, and daily-loss breach days.</p>
        {e.days.length ? <FloorChart days={e.days} startBalance={r.start_balance} format={(v) => money(v)} /> : <p className="muted">No closed trades on this account yet.</p>}
      </section>

      <div className="prop-two">
        <Transactions c={c} e={e} />
        <section className="card panel" aria-labelledby="ct-h">
          <h2 id="ct-h">Trades on this account</h2>
          {mine.length === 0 ? <p className="muted">None yet. In the overlay, choose <strong>{c.name}</strong> as the Account before starting the checklist.</p> : (
            <ul className="ptrades">
              {mine.map((t) => {
                const d = tradeDollars(t, r.start_balance);
                return (
                  <li key={t.id}>
                    <span className="num muted">{tradingDay(t.closed_at!, r.day_boundary)}</span>
                    <strong>{t.pair}</strong><span className="muted">{t.direction === 'long' ? 'buy' : 'sell'}</span>
                    <span className={`num ${(t.result_r ?? 0) >= 0 ? 'ok' : 'bad'}`}>{fmtR(t.result_r)}</span>
                    <span className={`num r ${(d ?? 0) >= 0 ? 'ok' : 'bad'}`}
                      title={t.pnl != null ? 'P&L recorded at close' : lotPnl(t) != null ? 'From lots × price move' : 'Estimated: R × risk % × starting balance'}>
                      {d == null ? '–' : money(d, true)}{t.pnl == null && lotPnl(t) == null && d != null ? ' est.' : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Shell>
  );
}

function Transactions({ c, e }: { c: Challenge; e: Evaluation }) {
  const [f, setF] = useState({ kind: 'deposit' as Txn['kind'], amount: '', date: today(), note: '' });
  const [inc, setInc] = useState({ deposits: true, withdrawals: true });
  const [err, setErr] = useState('');
  const add = async () => {
    const amount = toNumber(f.amount);
    if (!(amount > 0)) return setErr('Enter an amount above 0.');
    setErr('');
    await saveChallenge({ ...c, txns: [...c.txns, { id: crypto.randomUUID(), kind: f.kind, amount, date: f.date || today(), note: f.note.trim() }] });
    setF({ ...f, amount: '', note: '' });
  };
  const sum = (k: Txn['kind']) => c.txns.filter((t) => t.kind === k).reduce((a, t) => a + t.amount, 0);
  const q = equityCurve(c, e, inc);
  return (
    <section className="card panel ptx-card" aria-labelledby="pf-h">
      <h2 id="pf-h">Deposits, withdrawals & equity</h2>
      <p className="muted">Record challenge fees and resets as <strong>deposits</strong> and payouts as <strong>withdrawals</strong>. They shape the equity curve and your return; the rules' balance is unaffected.</p>
      <div className="ptx-toggles">
        <label><input type="checkbox" checked={inc.deposits} onChange={(ev) => setInc({ ...inc, deposits: ev.target.checked })} /> Include deposits</label>
        <label><input type="checkbox" checked={inc.withdrawals} onChange={(ev) => setInc({ ...inc, withdrawals: ev.target.checked })} /> Include withdrawals</label>
      </div>
      <dl className="pnet">
        <div><dt>Start equity</dt><dd className="num">{money(q.start)}</dd></div>
        <div><dt>End equity</dt><dd className={`num ${q.end >= 0 ? 'ok' : 'bad'}`}>{money(q.end)}</dd></div>
        <div><dt>Change</dt><dd className="num">{q.changePct == null ? 'N/A' : `${q.changePct.toFixed(1)}%`}</dd></div>
        <div><dt>Max drawdown</dt><dd className="num">{q.maxDDPct == null ? 'N/A' : `${q.maxDDPct.toFixed(1)}%`}</dd></div>
        <div><dt>Deposits</dt><dd className="num">{money(sum('deposit'))}</dd></div>
        <div><dt>Withdrawals</dt><dd className="num ok">{money(sum('withdrawal'))}</dd></div>
      </dl>
      {q.points.length > 0 && (
        <LineChart title="Equity curve" summary={`From ${money(q.start)} to ${money(q.end)}`} height={200} format={(v) => money(v).replace(/\.\d\d$/, '')}
          points={[{ x: 'Start', y: 0, label: 'Before the first entry' }, ...q.points.map((p) => ({ x: p.date.slice(5), y: p.value, label: p.date }))]} />
      )}
      <div className="ptx-form">
        <label className="field"><span>Type</span>
          <select value={f.kind} onChange={(ev) => setF({ ...f, kind: ev.target.value as Txn['kind'] })}><option value="deposit">Deposit (fee / reset)</option><option value="withdrawal">Withdrawal (payout)</option></select>
        </label>
        <label className="field"><span>Amount ($)</span><input inputMode="decimal" value={f.amount} onChange={(ev) => setF({ ...f, amount: ev.target.value })} /></label>
        <label className="field"><span>Date</span><input type="date" value={f.date} onChange={(ev) => setF({ ...f, date: ev.target.value })} /></label>
        <label className="field"><span>Note</span><input value={f.note} maxLength={200} placeholder="e.g. Payout #1" onChange={(ev) => setF({ ...f, note: ev.target.value })} /></label>
        <button className="btn btn-primary" onClick={() => void add()}><Plus className="icon" aria-hidden />Add</button>
      </div>
      {err && <p className="form-msg bad" role="alert">{err}</p>}
      {c.txns.length > 0 && (
        <ul className="ptx">
          {[...c.txns].sort((a, b) => b.date.localeCompare(a.date)).map((t) => (
            <li key={t.id}>
              <span className="num muted">{t.date}</span><span>{t.kind === 'deposit' ? 'Deposit' : 'Withdrawal'}{t.note ? ` · ${t.note}` : ''}</span>
              <span className={`num ${t.kind === 'deposit' ? '' : 'ok'}`}>{t.kind === 'deposit' ? '+' : '−'}{money(t.amount)}</span>
              <button className="btn btn-icon" aria-label={`Remove ${t.kind} of ${money(t.amount)}`} onClick={() => void saveChallenge({ ...c, txns: c.txns.filter((x) => x.id !== t.id) })}><Trash2 className="icon" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ───────────── rules form (shared by the challenge editor and the simulator) ─────────────
const FIRMS = [...new Set(PRESETS.map((p) => p.firm))];
const num = (s: string) => (s.trim() === '' ? null : toNumber(s));
const DD_HINT: Record<DrawdownType, string> = {
  static: 'Floor fixed at start − max', trailing_eod: 'Floor rises with end-of-day highs', trailing_intraday: 'Floor rises with every new high', trailing_lock: 'Trails, then locks at the lock level',
};

function RulesFields({ r, set }: { r: ChallengeRules; set: (r: ChallengeRules) => void }) {
  const s = (v: number | null) => (v == null ? '' : String(v));
  const pctOf = (v: number | null) => (v == null || !r.start_balance ? '' : `${+((v / r.start_balance) * 100).toFixed(2)}% of balance`);
  const moneyField = (label: string, key: 'start_balance' | 'max_dd' | 'daily_loss' | 'profit_target' | 'lock_level', optional: boolean, hint?: string) => (
    <label className="field">
      <span>{label}{optional && <small className="muted"> (empty = none)</small>}</span>
      <input inputMode="decimal" value={s(r[key])} onChange={(e) => set({ ...r, [key]: optional ? num(e.target.value) : toNumber(e.target.value) || 0 })} />
      <small className="muted">{hint ?? pctOf(r[key])}</small>
    </label>
  );
  return (
    <div className="pform-grid">
      {moneyField('Starting balance ($)', 'start_balance', false, ' ')}
      {moneyField('Max drawdown ($)', 'max_dd', false)}
      <label className="field"><span>Drawdown type</span>
        <select value={r.dd_type} onChange={(e) => set({ ...r, dd_type: e.target.value as DrawdownType })}>
          {Object.entries(DD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <small className="muted">{DD_HINT[r.dd_type]}</small>
      </label>
      {r.dd_type === 'trailing_lock' && moneyField('Lock level ($)', 'lock_level', true, 'Empty = starting balance')}
      {moneyField('Daily loss limit ($)', 'daily_loss', true)}
      {moneyField('Profit target ($)', 'profit_target', true)}
      <label className="field"><span>Minimum trading days</span>
        <input inputMode="numeric" value={String(r.min_days)} onChange={(e) => set({ ...r, min_days: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        <small className="muted"> </small>
      </label>
      <label className="field"><span>Inactivity limit (days)</span>
        <input inputMode="numeric" value={r.inactivity_days === 0 ? '' : String(r.inactivity_days ?? IDLE_LIMIT)} onChange={(e) => set({ ...r, inactivity_days: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        <small className="muted">Days without a trade before the firm suspends the account</small>
      </label>
      <label className="field"><span>Consistency: best day ≤ % of profit <small className="muted">(empty = none)</small></span>
        <input inputMode="decimal" value={s(r.consistency_pct)} onChange={(e) => set({ ...r, consistency_pct: num(e.target.value) })} />
        <small className="muted"> </small>
      </label>
      <label className="field"><span>Trading day ends at</span>
        <select value={r.day_boundary} onChange={(e) => set({ ...r, day_boundary: e.target.value as DayBoundary })}>
          {Object.entries(DAY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <small className="muted">Used for daily loss and trading days</small>
      </label>
    </div>
  );
}

type Picked = { firm: string; phase: string; name: string; rules: ChallengeRules };
const MINE = 'My profiles';

/** Firm presets (programs × phases × sizes) plus the user's own saved profiles. */
function PresetPicker({ onApply }: { onApply: (p: Picked) => void }) {
  const profiles = useProfiles();
  const [firm, setFirm] = useState(FIRMS[0]);
  const programs = PRESETS.filter((x) => x.firm === firm);
  const [pi, setPi] = useState(0);
  const p = programs[Math.min(pi, programs.length - 1)];
  const [size, setSize] = useState(100_000);
  const sz = p?.sizes.includes(size) ? size : p?.sizes[Math.floor(p.sizes.length / 2)];
  const [prof, setProf] = useState('');
  const mine = firm === MINE;
  const chosen = profiles.find((x) => x.id === prof) ?? profiles[0];
  const apply = () => {
    if (mine) { if (chosen) onApply({ firm: chosen.firm, phase: chosen.phase, name: chosen.name, rules: chosen.rules }); return; }
    onApply({ firm: p.firm, phase: p.phase, name: `${p.firm} ${sz! / 1000}K ${p.phase}`, rules: presetRules(p, sz!) });
  };
  return (
    <div className="ppreset">
      <label className="field"><span>Firm</span>
        <select value={firm} onChange={(e) => { setFirm(e.target.value); setPi(0); }}>
          {profiles.length > 0 && <option>{MINE}</option>}
          {FIRMS.map((f) => <option key={f}>{f}</option>)}
        </select>
      </label>
      {mine ? (
        <label className="field ppreset-wide"><span>Profile</span>
          <select value={chosen?.id ?? ''} onChange={(e) => setProf(e.target.value)}>{profiles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        </label>
      ) : <>
        <label className="field"><span>Program · phase</span>
          <select value={Math.min(pi, programs.length - 1)} onChange={(e) => setPi(Number(e.target.value))}>
            {programs.map((x, i) => <option key={i} value={i}>{x.program} · {x.phase}</option>)}
          </select>
        </label>
        <label className="field"><span>Account size</span>
          <select value={sz} onChange={(e) => setSize(Number(e.target.value))}>{p.sizes.map((s) => <option key={s} value={s}>${s.toLocaleString('en-US')}</option>)}</select>
        </label>
      </>}
      <button className="btn" onClick={apply}>Apply</button>
      <p className="muted ppreset-note">{mine ? 'Your saved profile.' : 'Presets start from each firm\'s public rules. Firms change rules: check yours and edit the values.'}</p>
    </div>
  );
}

/** Saves the current rules as a named custom profile. */
function SaveProfile({ firm, phase, rules, name }: { firm: string; phase: string; rules: ChallengeRules; name: string }) {
  const profiles = useProfiles();
  const [n, setN] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    const label = (n || name).trim();
    if (!label) return setMsg({ ok: false, text: 'Name the profile.' });
    try {
      const rest = profiles.filter((x) => x.name !== label); // same name = update
      await saveProfiles([...rest, { id: crypto.randomUUID(), name: label, firm: firm || 'Custom', phase: phase || 'Phase 1', rules }]);
      setMsg({ ok: true, text: `Saved "${label}" to My profiles.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <div className="psave">
      <label className="field"><span>Save these rules as my profile</span><input value={n} placeholder={name} maxLength={80} onChange={(e) => setN(e.target.value)} /></label>
      <button className="btn" onClick={() => void save()}><BookmarkPlus className="icon" aria-hidden />Save profile</button>
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
    </div>
  );
}

function MyProfiles() {
  const profiles = useProfiles();
  const [err, setErr] = useState('');
  if (!profiles.length) return null;
  const remove = (p: Profile) => saveProfiles(profiles.filter((x) => x.id !== p.id)).then(() => setErr('')).catch((e) => setErr((e as Error).message));
  return (
    <section className="card panel" aria-labelledby="mp-h">
      <h2 id="mp-h">My profiles</h2>
      <p className="muted">Your own firm rule sets. Pick <strong>{MINE}</strong> as the firm when creating a challenge or running the simulator.</p>
      <ul className="ptx">
        {profiles.map((p) => (
          <li key={p.id}>
            <strong>{p.name}</strong>
            <span className="muted">{p.firm} · {p.phase} · {money(p.rules.start_balance)} · max DD {money(p.rules.max_dd)} {DD_LABEL[p.rules.dd_type].toLowerCase()}{p.rules.profit_target != null ? ` · target ${money(p.rules.profit_target)}` : ''}</span>
            <button className="btn btn-icon" aria-label={`Delete profile ${p.name}`} onClick={() => void remove(p)}><Trash2 className="icon" /></button>
          </li>
        ))}
      </ul>
      {err && <p className="form-msg bad" role="alert">{err}</p>}
    </section>
  );
}

const BLANK: ChallengeRules = presetRules(PRESETS[0], 100_000);

function ChallengeForm({ existing, onDone }: { existing?: Challenge; onDone: (id: string | null) => void }) {
  const [c, setC] = useState<Omit<Challenge, 'created_at' | 'updated_at' | 'deleted_at'>>(() => existing ?? {
    id: crypto.randomUUID(), name: 'FTMO 100K Phase 1', firm: 'FTMO', phase: 'Phase 1', start_date: today(), rules: BLANK, txns: [],
  });
  const [err, setErr] = useState('');
  const save = async () => {
    const r = c.rules;
    if (!c.name.trim()) return setErr('Give the challenge a name.');
    if (!(r.start_balance > 0) || !(r.max_dd > 0)) return setErr('Starting balance and max drawdown must be above 0.');
    if ([r.daily_loss, r.profit_target, r.lock_level].some((v) => v != null && !(v >= 0))) return setErr('Amounts must be numbers (or empty).');
    if (r.inactivity_days != null && !(r.inactivity_days >= 1 && r.inactivity_days <= 365)) return setErr('Inactivity limit must be between 1 and 365 days.');
    if (r.consistency_pct != null && !(r.consistency_pct > 0 && r.consistency_pct <= 100)) return setErr('Consistency must be between 1 and 100.');
    const now = new Date().toISOString();
    const saved = await saveChallenge({ ...c, name: c.name.trim(), created_at: existing?.created_at ?? now, updated_at: now, deleted_at: null });
    onDone(saved.id);
  };
  return (
    <Shell title={existing ? `Edit ${existing.name}` : 'New prop challenge'} subtitle="Rules are in dollars; the % under each is of the starting balance"
      actions={<button className="btn" onClick={() => onDone(existing?.id ?? null)}><ArrowLeft className="icon" aria-hidden />Cancel</button>}>
      <section className="card panel">
        <h2>Start from a firm</h2>
        <PresetPicker onApply={(p) => setC({ ...c, ...p })} />
      </section>
      <section className="card panel">
        <h2>Account</h2>
        <div className="pform-grid">
          <label className="field"><span>Name</span><input value={c.name} maxLength={80} onChange={(e) => setC({ ...c, name: e.target.value })} /></label>
          <label className="field"><span>Firm</span><input value={c.firm} maxLength={60} onChange={(e) => setC({ ...c, firm: e.target.value })} /></label>
          <label className="field"><span>Phase</span><input value={c.phase} maxLength={40} list="phases" onChange={(e) => setC({ ...c, phase: e.target.value })} />
            <datalist id="phases"><option>Phase 1</option><option>Phase 2</option><option>Funded</option></datalist></label>
          <label className="field"><span>Start date</span><input type="date" value={c.start_date} onChange={(e) => setC({ ...c, start_date: e.target.value || today() })} />
            <small className="muted">Trades closed before this day don't count</small></label>
          <label className="field"><span>MT5 account number <small className="muted">(optional)</small></span>
            <input inputMode="numeric" value={c.mt5_login ?? ''} maxLength={20} onChange={(e) => setC({ ...c, mt5_login: e.target.value.replace(/\D/g, '') || null })} />
            <small className="muted">Trades the MT5 EA imports from this account belong to this challenge</small></label>
        </div>
      </section>
      <section className="card panel">
        <h2>Rules</h2>
        <RulesFields r={c.rules} set={(rules) => setC({ ...c, rules })} />
        {err && <p className="form-msg bad" role="alert">{err}</p>}
        <div className="row"><button className="btn btn-primary" onClick={() => void save()}>{existing ? 'Save changes' : 'Create challenge'}</button></div>
      </section>
      <section className="card panel">
        <h2>Custom profile</h2>
        <p className="muted">Using a firm that isn't listed, or your own variant? Save these rules once and reuse them for every new challenge.</p>
        <SaveProfile firm={c.firm} phase={c.phase} rules={c.rules} name={c.name} />
      </section>
    </Shell>
  );
}

function Simulator({ trades }: { trades: Trade[] }) {
  const [rules, setRules] = useState<ChallengeRules>(BLANK);
  const [win, setWin] = useState('30');
  const [res, setRes] = useState<ReturnType<typeof simulate> | null>(null);
  const live = trades.filter((t) => t.mode === 'LIVE' && !t.deleted_at && t.closed_at).length;
  return (
    <section className="card panel psim" aria-labelledby="sim-h">
      <h2 id="sim-h">Retroactive simulator</h2>
      <p className="muted">Would these rules have passed on your past LIVE trades ({live})? Dollars = R × risk % × the account size, so trades need risk %.</p>
      <PresetPicker onApply={(p) => { setRules(p.rules); setRes(null); }} />
      <RulesFields r={rules} set={(r) => { setRules(r); setRes(null); }} />
      <div className="row psim-run">
        <label className="field"><span>Rolling window (days)</span><input inputMode="numeric" value={win} onChange={(e) => setWin(e.target.value)} /></label>
        <button className="btn btn-primary" onClick={() => setRes(simulate(rules, trades, Math.max(1, Math.floor(Number(win) || 30))))}><Play className="icon" aria-hidden />Run simulation</button>
      </div>
      {res && (
        <div className="psim-res" role="status">
          <div className={`pstatus-card ${statusCls[res.full.status]}`}>
            <StatusBadge s={res.full.status} />
            <span>{res.full.status === 'FAILED' ? `${res.full.reason} on ${res.full.failedOn}` : res.full.status === 'PASSED' ? `Passed on ${res.full.passedOn}` : 'Not failed, target not reached'}</span>
          </div>
          <dl className="pnet">
            <div><dt>Net P&L</dt><dd className={`num ${res.full.netPnl >= 0 ? 'ok' : 'bad'}`}>{money(res.full.netPnl, true)}</dd></div>
            <div><dt>Trading days</dt><dd className="num">{res.full.tradingDays}</dd></div>
            <div><dt>Worst drawdown</dt><dd className="num">{money(res.full.worstDD)}</dd></div>
            <div><dt>Consistency</dt><dd className="num">{res.full.consistency ? pct(res.full.consistency.score) : '–'}</dd></div>
            <div><dt>{win}-day windows passed</dt><dd className="num">{res.windows ? `${res.passRate.toFixed(0)}% of ${res.windows}` : '–'}</dd></div>
          </dl>
          {res.full.missingDollars > 0 && <p className="muted">{res.full.missingDollars} trade(s) without risk % counted as $0.</p>}
        </div>
      )}
    </section>
  );
}
