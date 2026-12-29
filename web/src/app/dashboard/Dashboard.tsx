import { ChevronLeft, ChevronRight, Info, LayoutDashboard, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { db } from '../../lib/db';
import { fmtR } from '../../lib/format';
import { useLive, useRules } from '../../lib/live';
import {
  applyFilters, breakdown, byMistake, dailyTotals, evaluate, excursion, excursionStats, mostBroken, rolling, sampleLabel, session, streaks, unitValue, weekday,
  type Filters, type Unit,
} from '../../lib/metrics';
import { isTagged, type Trade } from '../../lib/trade';
import { Seg } from '../controls';
import { Placeholder, Shell } from '../Shell';
import { BarList, LineChart, Ring, WinGauge } from './charts';
import { IdleTimers } from './IdleTimer';
import './dashboard.css';

const pct = (x: number | null, d = 0) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`);
const num2 = (x: number | null) => (x == null ? '–' : !Number.isFinite(x) ? '∞' : x.toFixed(2));
const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');
export function fmtUnit(v: number | null, unit: Unit): string {
  if (v == null) return '–';
  if (unit === 'R') return fmtR(v);
  if (unit === '$') return `${sign(v)}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${sign(v)}${Math.abs(v).toFixed(2)}%`;
}
/** Calendar tiles on phones: short form that fits a 7-column grid (+2.4, +$1.2k, +1.2%). */
function fmtShort(v: number, unit: Unit): string {
  const a = Math.abs(v);
  if (unit === '$') return `${sign(v)}$${a >= 1000 ? `${(a / 1000).toFixed(1)}k` : Math.round(a)}`;
  return `${sign(v)}${a.toFixed(1)}${unit === '%' ? '%' : ''}`;
}
const fmtTick = (unit: Unit) => (v: number) => (unit === 'R' ? `${v}R` : unit === '$' ? `$${v.toLocaleString()}` : `${v}%`);
const dur = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
};
const SQN_SCALE: [number, string][] = [[1.6, 'Poor'], [2, 'Below average'], [2.5, 'Average'], [3, 'Good'], [5, 'Excellent'], [7, 'Superb'], [Infinity, 'Holy grail']];
const sqnRating = (s: number) => SQN_SCALE.find(([max]) => s < max)![1];
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);

export function DashboardPage() {
  const rs = useRules();
  const all = useLive(() => db.trades.toArray(), []) ?? null;
  const [unit, setUnit] = useState<Unit>('R');
  const [f, setF] = useState<Filters>({ mode: 'LIVE' });
  const set = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }));

  const trades = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  const pairs = useMemo(() => [...new Set(applyFilters(all ?? [], { mode: f.mode }).map((t) => t.pair))].sort(), [all, f.mode]);
  const e = useMemo(() => evaluate(trades), [trades]);
  const label = rs ? (id: string) => rs.rules.find((r) => r.id === id)?.label ?? id : (id: string) => id;

  const filters = (
    <div className="filters" role="group" aria-label="Filters">
      <Seg label="Mode" options={['LIVE', 'BACKTEST', 'ALL'] as const} value={f.mode} onPick={(mode) => set({ mode })} />
      <Select label="Pair" value={f.pair ?? ''} onChange={(v) => set({ pair: v || undefined })} options={pairs} />
      <Select label="Direction" value={f.direction ?? ''} onChange={(v) => set({ direction: (v || undefined) as Filters['direction'] })} options={['long', 'short']} />
      <Select label="Rules" value={f.rules ?? ''} onChange={(v) => set({ rules: (v || undefined) as Filters['rules'] })} options={['followed', 'violated']} />
      <Select label="Session" value={f.session ?? ''} onChange={(v) => set({ session: (v || undefined) as Filters['session'] })} options={['Asia', 'London', 'New York']} />
      <div className="field" role="radiogroup" aria-label="Period">
        <span>Period</span>
        <div className="seg">
          {([['All', undefined], ['30D', 30], ['90D', 90], ['YTD', 'ytd']] as const).map(([l, v]) => {
            const from = v === undefined ? undefined : v === 'ytd' ? `${today().slice(0, 4)}-01-01` : daysAgo(v);
            const on = f.from === from && (v === undefined ? !f.to : f.to === today());
            return <button key={l} role="radio" aria-checked={on} onClick={() => set({ from, to: v === undefined ? undefined : today() })}>{l}</button>;
          })}
        </div>
      </div>
      <label className="field"><span>From</span><input type="date" value={f.from ?? ''} onChange={(ev) => set({ from: ev.target.value || undefined })} /></label>
      <label className="field"><span>To</span><input type="date" value={f.to ?? ''} onChange={(ev) => set({ to: ev.target.value || undefined })} /></label>
    </div>
  );

  return (
    <Shell title="Dashboard" subtitle="Performance, profit calendar and evaluation"
      actions={<Seg label="Unit" options={['R', '$', '%'] as const} value={unit} onPick={setUnit} />}>
      <IdleTimers />
      {filters}
      {f.mode === 'ALL' && (
        <p className="banner-combined" role="note"><TriangleAlert className="icon" aria-hidden /> Combined LIVE + BACKTEST figures. Switch Mode to see them separately.</p>
      )}
      {all && trades.length === 0 ? (
        <Placeholder icon={LayoutDashboard} title="No trades match these filters" text="Log trades in the checklist overlay, or widen the filters above." />
      ) : all && (
        <Body trades={trades} all={all} e={e} unit={unit} f={f} label={label} />
      )}
    </Shell>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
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

/** Tells the card under the mouse where the mouse is; dashboard.css draws the light there. */
function cardLight(ev: React.PointerEvent) {
  const card = (ev.target as Element).closest<HTMLElement>('.card');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', `${ev.clientX - r.left}px`);
  card.style.setProperty('--my', `${ev.clientY - r.top}px`);
}

function Body({ trades, all, e, unit, f, label }: {
  trades: Trade[]; all: Trade[]; e: ReturnType<typeof evaluate>; unit: Unit; f: Filters; label: (id: string) => string;
}) {
  const values = trades.map((t) => unitValue(t, unit));
  const missing = values.filter((v) => v == null).length;
  const net = values.reduce<number>((a, v) => a + (v ?? 0), 0);
  const days = dailyTotals(trades, unit);
  const dayVals = [...dailyTotals(trades, 'R').values()];
  const s = streaks(trades);
  const roll = rolling(trades, 20);
  const holds = trades.filter((t) => t.opened_at && t.closed_at).map((t) => Date.parse(t.closed_at!) - Date.parse(t.opened_at!));
  const label20 = sampleLabel(e.n);
  const unitNote = missing > 0 && unit !== 'R' ? `${missing} of ${e.n} trades have no ${unit === '$' ? 'P&L' : 'risk %'} and count as 0 here.` : null;

  // Equity curve in the chosen unit (trades missing the value add 0).
  let cum = 0;
  const equity = trades.map((t, i) => {
    cum += unitValue(t, unit) ?? 0;
    return { x: i + 1, y: cum, label: `Trade ${i + 1} · ${t.pair} · ${t.closed_at?.slice(0, 10)}` };
  });

  return (
    <div className="dash" onPointerMove={cardLight}>
      <p className={`sample sample-${label20}`}>
        <Info className="icon" aria-hidden /> <strong>{e.n} trades</strong> · {label20 === 'insufficient' ? 'Insufficient sample (under 30): treat every figure as noise.' : label20 === 'preliminary' ? 'Preliminary sample (30–99): trends, not conclusions.' : 'Meaningful sample (100+).'}
        {unitNote && <span className="muted"> {unitNote}</span>}
      </p>

      <section className="tiles" aria-label="Key figures">
        <Tile title="Net result" value={fmtUnit(net, unit)} tone={net >= 0 ? 'ok' : 'bad'}>
          <span className="muted">{trades.length} trades · {fmtUnit(e.n ? net / e.n : null, unit)} per trade</span>
        </Tile>
        <Tile title="Win rate" value={pct(e.winRate, 1)} aside={<WinGauge wins={Math.round((e.winRate ?? 0) * e.n)} be={Math.round((e.beRate ?? 0) * e.n)} losses={Math.round((e.lossRate ?? 0) * e.n)} />}>
          <span className="wbl"><span className="ok">{Math.round((e.winRate ?? 0) * e.n)} W</span> · <span className="muted">{Math.round((e.beRate ?? 0) * e.n)} BE</span> · <span className="bad">{Math.round((e.lossRate ?? 0) * e.n)} L</span></span>
        </Tile>
        <Tile title="Avg win / avg loss" value={e.payoff == null ? '–' : `${e.payoff.toFixed(2)} : 1`}>
          <div className="split" aria-hidden>
            <span className="pos" style={{ flex: e.avgWin ?? 0 }} />
            <span className="neg" style={{ flex: e.avgLoss ?? 0 }} />
          </div>
          <span className="wbl"><span className="ok">{e.avgWin == null ? '–' : fmtR(e.avgWin)}</span> · <span className="bad">{e.avgLoss == null ? '–' : fmtR(-e.avgLoss)}</span></span>
        </Tile>
        <Tile title="Profit factor" value={num2(e.profitFactor)}
          aside={e.profitFactor != null && <Ring share={Number.isFinite(e.profitFactor) ? e.profitFactor / (e.profitFactor + 1) : 1} />}>
          <span className="muted">gross profit ÷ gross loss</span>
        </Tile>
        <Tile title="Expectancy" value={e.expectancy == null ? '–' : fmtR(e.expectancy)} tone={(e.expectancy ?? 0) >= 0 ? 'ok' : 'bad'}>
          <span className="muted num">{e.ci95 ? `95% CI ${fmtR(e.ci95[0])} to ${fmtR(e.ci95[1])}` : '95% CI needs 2+ trades'}</span>
        </Tile>
        <Tile title="SQN (Van Tharp)" value={num2(e.sqn)}>
          <span className="muted">{e.sqn == null ? 'needs 2+ trades' : `${sqnRating(e.sqn)}${e.n < 30 ? ' · small sample' : ''}`}</span>
        </Tile>
      </section>

      <div className="row2">
        <Calendar days={days} unit={unit} />
        <section className="card panel eval" aria-labelledby="eval-h">
          <h2 id="eval-h">Evaluation</h2>
          <dl>
            <Row k="Total trades" v={String(e.n)} />
            <Row k="Winning / losing days" v={`${dayVals.filter((d) => d.value > 0).length} / ${dayVals.filter((d) => d.value < 0).length}`} />
            <Row k="Avg per trading day" v={fmtUnit(days.size ? net / days.size : null, unit)} />
            <Row k="Biggest winner" v={e.best == null ? '–' : fmtR(e.best)} tone="ok" />
            <Row k="Biggest loser" v={e.worst == null ? '–' : fmtR(e.worst)} tone="bad" />
            <Row k="Win rate without BE" v={pct(e.winRateExBE, 1)} />
            <Row k="Max drawdown" v={`${fmtR(-e.maxDD)} · ${e.maxDDPct == null ? '–' : `−${(e.maxDDPct * 100).toFixed(2)}%`}`} tone="bad" />
            <Row k="Longest drawdown" v={`${e.ddDuration} trades`} />
            <Row k="Recovery factor" v={num2(e.recoveryFactor)} />
            <Row k="Sharpe / Sortino (per trade)" v={`${num2(e.sharpe)} / ${num2(e.sortino)}`} />
            <Row k="Longest win / loss streak" v={`${s.longestWin} / ${s.longestLoss}`} />
            <Row k="Current streak" v={s.current ? `${s.current.length} ${s.current.kind === 'be' ? 'breakeven' : s.current.kind}${s.current.length > 1 && s.current.kind !== 'be' ? (s.current.kind === 'loss' ? 'es' : 's') : ''}` : '–'} />
            <Row k="Avg hold time" v={holds.length ? dur(holds.reduce((a, b) => a + b, 0) / holds.length) : '–'} />
          </dl>
        </section>
      </div>

      <section className="card panel" aria-labelledby="eq-h">
        <h2 id="eq-h">Equity curve</h2>
        <p className="muted">Cumulative {unit === 'R' ? 'R' : unit === '$' ? 'P&L' : 'return %'} after each trade · max drawdown {fmtR(-e.maxDD)}</p>
        <LineChart points={equity} format={fmtTick(unit)} title="Equity curve" summary={`Ends at ${fmtUnit(net, unit)} after ${e.n} trades.`} />
      </section>

      <section className="card panel" aria-labelledby="roll-h">
        <h2 id="roll-h">Rolling 20 trades</h2>
        {roll.length === 0 ? <p className="muted">Needs at least 20 trades ({e.n} so far).</p> : (
          <div className="multiples">
            <div><h3>Expectancy</h3><LineChart height={160} points={roll.map((p) => ({ x: p.index, y: p.expectancy, label: `Trades ${p.index - 19}–${p.index}` }))} format={(v) => `${v}R`} title="Rolling 20-trade expectancy" summary={`Latest ${fmtR(roll.at(-1)!.expectancy)}`} /></div>
            <div><h3>Win rate</h3><LineChart height={160} points={roll.map((p) => ({ x: p.index, y: p.winRate * 100, label: `Trades ${p.index - 19}–${p.index}` }))} format={(v) => `${Math.round(v)}%`} title="Rolling 20-trade win rate" summary={`Latest ${pct(roll.at(-1)!.winRate)}`} /></div>
            <div><h3>Adherence</h3><LineChart height={160} points={roll.map((p) => ({ x: p.index, y: p.adherence * 100, label: `Trades ${p.index - 19}–${p.index}` }))} format={(v) => `${Math.round(v)}%`} title="Rolling 20-trade adherence" summary={`Latest ${pct(roll.at(-1)!.adherence)}`} /></div>
          </div>
        )}
      </section>

      <div className="row2 even">
        <section className="card panel" aria-labelledby="adh-h">
          <h2 id="adh-h">Rule adherence <span className="badge accent num">{pct(e.adherence)}</span></h2>
          <p className="muted">Expectancy when rules were followed vs broken.</p>
          <BarList tone="signed" format={(v) => fmtR(v)} rows={[
            { label: `Followed (${trades.filter((t) => !t.broken_rules.length).length})`, value: e.followedExpectancy ?? 0 },
            { label: `Broken (${trades.filter((t) => t.broken_rules.length).length})`, value: e.violatedExpectancy ?? 0 },
          ]} />
          <h3 className="sub">Most broken rules</h3>
          {mostBroken(trades).length ? (
            <BarList format={(v) => `${v}×`} rows={mostBroken(trades).slice(0, 6).map((b) => ({ label: <><span className="num">{b.id}</span> {label(b.id)}</>, value: b.count, title: label(b.id) }))} />
          ) : <p className="muted">No broken rules in this selection.</p>}
        </section>
        <section className="card panel" aria-labelledby="bd-h">
          <h2 id="bd-h">Breakdowns</h2>
          <Breakdown title="Pair" groups={breakdown(trades, (t) => t.pair)} />
          <Breakdown title="Direction" groups={breakdown(trades, (t) => t.direction)} />
          <Breakdown title="Session" groups={breakdown(trades, (t) => (t.opened_at ? session(t.opened_at) : '–'))} />
          <Breakdown title="Weekday" groups={breakdown(trades, (t) => (t.opened_at ? weekday(t.opened_at) : '–'))} />
        </section>
      </div>

      <div className="row2 even">
        <EntriesExits trades={trades} />
        <section className="card panel" aria-labelledby="tag-h">
          <h2 id="tag-h">Tags</h2>
          {!trades.some(isTagged) ? <p className="muted">Pick a setup, mood and any mistakes when you log a trade. Their results show up here.</p> : <>
            <Breakdown title="Setup" groups={breakdown(trades.filter((t) => t.setup), (t) => t.setup!)} />
            <Breakdown title="Mood" groups={breakdown(trades.filter((t) => t.mood), (t) => t.mood!)} />
            {byMistake(trades).length > 0 && <Breakdown title="Mistake" groups={byMistake(trades)} sorted />}
          </>}
        </section>
      </div>

      <ModeCompare all={all} f={f} />
    </div>
  );
}

function Tile({ title, value, tone, aside, children }: { title: string; value: string; tone?: 'ok' | 'bad'; aside?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <article className="card tile">
      <div>
        <h3>{title}</h3>
        <p className={`tile-v num ${tone ?? ''}`}>{value}</p>
        <div className="tile-sub">{children}</div>
      </div>
      {aside && <div className="tile-aside">{aside}</div>}
    </article>
  );
}

const Row = ({ k, v, tone }: { k: string; v: string; tone?: 'ok' | 'bad' }) => (
  <div><dt>{k}</dt><dd className={`num ${tone ?? ''}`}>{v}</dd></div>
);

/** Best and worst point of each trade (MFE / MAE), from the prices MT5 sent for its position. */
function EntriesExits({ trades }: { trades: Trade[] }) {
  const docs = useLive(() => db.mt5.toArray(), []) ?? [];
  const x = useMemo(() => {
    const byTrade = new Map(docs.map((d) => [d.trade_id, d]));
    return excursionStats(trades.flatMap((t) => { const e = excursion(t, byTrade.get(t.id)); return e && t.result_r != null ? [{ r: t.result_r, ...e }] : []; }));
  }, [docs, trades]);
  return (
    <section className="card panel eval" aria-labelledby="ex-h">
      <h2 id="ex-h">Entries and exits</h2>
      {!x.n ? <p className="muted">Shows how far trades ran for and against you. It needs trades imported by TradeGateSync 1.23 or newer (Settings → MT5 auto-import).</p> : <>
        <p className="muted">From MT5's 1-minute prices · {x.n} of {trades.length} trades{x.n < 30 ? ' · small sample' : ''}</p>
        <dl>
          <Row k="Winners: best point → banked" v={x.avgBest == null ? '–' : `${fmtR(x.avgBest)} → ${fmtR(x.avgKept)}`} />
          <Row k="Share of the best point kept" v={pct(x.kept)} />
          <Row k="Winners: average dip first" v={fmtR(x.avgHeat)} />
          <Row k="Winners: deepest dip" v={fmtR(x.maxHeat)} />
          <Row k="Losers that were up 1R first" v={`${x.losersUp1R} of ${x.losses}`} tone={x.losersUp1R ? 'bad' : undefined} />
        </dl>
      </>}
    </section>
  );
}

function Breakdown({ title, groups, sorted = false }: { title: string; groups: ReturnType<typeof breakdown>; sorted?: boolean }) {
  return (
    <table className="bd">
      <caption>{title}</caption>
      <thead><tr><th>{title}</th><th className="r">Trades</th><th className="r">Win rate</th><th className="r">Expectancy</th><th className="r">Net R</th></tr></thead>
      <tbody>
        {(sorted ? groups : [...groups].sort((a, b) => b.stats.n - a.stats.n)).map((g) => (
          <tr key={g.key}>
            <td>{g.key}</td>
            <td className="num r">{g.stats.n}</td>
            <td className="num r">{pct(g.stats.winRate)}</td>
            <td className={`num r ${(g.stats.expectancy ?? 0) >= 0 ? 'ok' : 'bad'}`}>{g.stats.expectancy == null ? '–' : fmtR(g.stats.expectancy)}</td>
            <td className={`num r ${g.stats.netR >= 0 ? 'ok' : 'bad'}`}>{fmtR(g.stats.netR)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** LIVE and BACKTEST side by side (same non-mode filters) — never summed. */
function ModeCompare({ all, f }: { all: Trade[]; f: Filters }) {
  const live = evaluate(applyFilters(all, { ...f, mode: 'LIVE' }));
  const bt = evaluate(applyFilters(all, { ...f, mode: 'BACKTEST' }));
  const rows: [string, (x: typeof live) => string][] = [
    ['Trades', (x) => String(x.n)], ['Win rate', (x) => pct(x.winRate, 1)], ['Expectancy', (x) => (x.expectancy == null ? '–' : fmtR(x.expectancy))],
    ['Profit factor', (x) => num2(x.profitFactor)], ['Net R', (x) => fmtR(x.netR)], ['Max drawdown', (x) => fmtR(-x.maxDD)],
    ['SQN', (x) => num2(x.sqn)], ['Adherence', (x) => pct(x.adherence)],
  ];
  return (
    <section className="card panel" aria-labelledby="cmp-h">
      <h2 id="cmp-h">LIVE vs BACKTEST</h2>
      <p className="muted">Shown side by side, never added together. Uses the same filters except Mode.</p>
      <table className="bd cmp">
        <thead><tr><th>Metric</th><th className="r">LIVE</th><th className="r">BACKTEST</th></tr></thead>
        <tbody>{rows.map(([k, fn]) => <tr key={k}><td>{k}</td><td className="num r">{fn(live)}</td><td className="num r">{fn(bt)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Calendar({ days, unit }: { days: ReturnType<typeof dailyTotals>; unit: Unit }) {
  const latest = [...days.keys()].sort().at(-1) ?? today();
  const [month, setMonth] = useState(latest.slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday-first
  const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((lead + len) / 7) * 7 }, (_, i) => {
    const d = i - lead + 1;
    return d >= 1 && d <= len ? `${month}-${String(d).padStart(2, '0')}` : null;
  });
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const shift = (k: number) => setMonth(new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7));
  const monthTotal = [...days].filter(([d]) => d.startsWith(month)).reduce((a, [, v]) => a + v.value, 0);

  return (
    <section className="card panel cal" aria-labelledby="cal-h">
      <header className="cal-h">
        <div>
          <h2 id="cal-h">Profit calendar</h2>
          <p className="muted">By close date · month total <span className={`num ${monthTotal >= 0 ? 'ok' : 'bad'}`}>{fmtUnit(monthTotal, unit)}</span></p>
        </div>
        <div className="cal-nav">
          <button className="btn btn-icon" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft className="icon" /></button>
          <strong className="cal-month">{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong>
          <button className="btn btn-icon" aria-label="Next month" onClick={() => shift(1)}><ChevronRight className="icon" /></button>
          <button className="btn btn-sm" onClick={() => setMonth(today().slice(0, 7))} disabled={month === today().slice(0, 7)}>Today</button>
        </div>
      </header>
      <div className="cal-grid" role="table" aria-label="Profit by day">
        <div role="row" className="cal-row cal-head">{[...WEEKDAYS, 'Week'].map((d) => <span key={d} role="columnheader">{d}</span>)}</div>
        {weeks.map((wk, i) => {
          const wv = wk.flatMap((d) => (d && days.get(d) ? [days.get(d)!] : []));
          const wTotal = wv.reduce((a, v) => a + v.value, 0);
          const wCount = wv.reduce((a, v) => a + v.count, 0);
          return (
            <div role="row" className="cal-row" key={i}>
              {wk.map((d, j) => {
                const v = d ? days.get(d) : undefined;
                const cls = (!d ? 'out' : !v ? 'none' : v.value > 0 ? 'pos' : v.value < 0 ? 'neg' : 'flat') + (j >= 5 ? ' wkend' : '') + (d === today() ? ' today' : '');
                return (
                  <div role="cell" key={j} className={`cal-cell ${cls}`} title={v ? `${d}: ${fmtUnit(v.value, unit)} · ${v.count} trade${v.count > 1 ? 's' : ''}` : undefined}>
                    {d && <span className="cal-d num">{Number(d.slice(8))}</span>}
                    {v && <><span className="cal-v num"><span className="full">{fmtUnit(v.value, unit)}</span><span className="short">{fmtShort(v.value, unit)}</span></span><span className="cal-n">{v.count} trade{v.count > 1 ? 's' : ''}</span></>}
                  </div>
                );
              })}
              <div role="cell" className={`cal-cell week ${wCount ? (wTotal >= 0 ? 'pos-t' : 'neg-t') : ''}`}>
                <span className="cal-d">Week {i + 1}</span>
                <span className="cal-v num">{wCount ? fmtUnit(wTotal, unit) : '–'}</span>
                <span className="cal-n">{wCount ? `${wCount} trade${wCount === 1 ? '' : 's'}` : 'No trades'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
