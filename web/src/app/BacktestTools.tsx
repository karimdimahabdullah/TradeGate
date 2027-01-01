import { Download, FileUp, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CSV_TEMPLATE, backtestKey, parseCsv, quickTrade, rowToInput, type QuickInput } from '../lib/backtest';
import { db } from '../lib/db';
import { readXlsx } from '../lib/xlsx';
import { fmtR, num } from '../lib/format';
import { usePairs } from '../lib/settings';
import { saveTrade } from '../lib/sync';
import { EXIT_REASONS, RR_RULE, type Direction } from '../lib/trade';
import { ruleNo, type RuleSet } from '../shared/ruleset';
import { RichText } from './RichText';
import { Field, FixEnglish, Seg, useBackCloses, useModalFocus } from './controls';

/** Buttons + drawers for adding BACKTEST trades by hand or from a CSV file. */
export function BacktestActions({ rs }: { rs: RuleSet }) {
  const [open, setOpen] = useState<'add' | 'csv' | null>(null);
  return (
    <>
      <button className="btn" onClick={() => setOpen('csv')}><FileUp className="icon" aria-hidden />Import CSV / Excel</button>
      <button className="btn btn-primary" onClick={() => setOpen('add')}><Plus className="icon" aria-hidden />Add backtest trade</button>
      {open === 'add' && <Drawer title="Add backtest trade" onClose={() => setOpen(null)}><QuickEntry rs={rs} /></Drawer>}
      {open === 'csv' && <Drawer title="Import backtest trades (CSV or Excel)" onClose={() => setOpen(null)}><CsvImport rs={rs} /></Drawer>}
    </>
  );
}

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useBackCloses(true, onClose);
  const panel = useRef<HTMLElement>(null);
  useModalFocus(panel);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside ref={panel} className="drawer drawer-wide" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-h">
          <h2>{title}</h2>
          <button className="btn btn-icon" aria-label="Close" onClick={onClose}><X className="icon" /></button>
        </header>
        <div className="drawer-b">{children}</div>
      </aside>
    </div>
  );
}

// The fields say Accra time (= UTC), like the CSV/Excel import: read the typed wall-clock time as UTC, whatever the device zone.
const iso = (local: string) => (local ? new Date(`${local.slice(0, 16)}:00Z`).toISOString() : '');

function QuickEntry({ rs }: { rs: RuleSet }) {
  const pairs = usePairs();
  const [f, setF] = useState({ pair: '', direction: 'long' as Direction, opened: '', entry: '', sl: '', tp: '', risk: '1', closed: '', exit: '', reason: '', notes: '' });
  const [broken, setBroken] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const pair = pairs.includes(f.pair) ? f.pair : pairs[0];

  const save = async () => {
    setMsg(null);
    try {
      if (!f.opened || !f.closed) throw new Error('Opened and closed times are required');
      if (!f.reason) throw new Error('Pick an exit reason');
      const q: QuickInput = {
        pair, direction: f.direction, opened_at: iso(f.opened), entry_price: num(f.entry, 'Entry', true)!, sl: num(f.sl, 'Stop loss', true)!,
        tp: num(f.tp, 'Take profit'), risk_pct: num(f.risk, 'Risk %'), closed_at: iso(f.closed), exit_price: num(f.exit, 'Exit price', true)!,
        exit_reason: f.reason, broken, notes: f.notes.trim() || null,
      };
      if (q.closed_at < q.opened_at) throw new Error('Closed time is before opened time');
      const t = await saveTrade(quickTrade(q, rs, crypto.randomUUID(), new Date().toISOString()));
      setMsg({ ok: true, text: `Saved ${t.pair} ${t.direction} ${fmtR(t.result_r)}${t.broken_rules.length ? ` · broke ${t.broken_rules.map(ruleNo).join(', ')}` : ' · rules followed'}. Add the next one.` });
      // Keep pair, direction and risk for fast entry; clear the trade-specific fields.
      setF((x) => ({ ...x, opened: '', entry: '', sl: '', tp: '', closed: '', exit: '', reason: '', notes: '' }));
      setBroken([]);
      first.current?.focus();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <div className="stack" onKeyDown={(e) => e.key === 'Enter' && e.ctrlKey && void save()}>
      <Seg label="Pair" options={pairs} value={pair} onPick={set('pair')} />
      <Seg label="Direction" options={['long', 'short'] as const} value={f.direction} onPick={(d) => setF((x) => ({ ...x, direction: d }))} />
      <div className="grid2">
        <label className="field"><span>Opened (Accra time)</span><input ref={first} type="datetime-local" data-utc value={f.opened} onChange={(e) => set('opened')(e.target.value)} /></label>
        <label className="field"><span>Closed</span><input type="datetime-local" data-utc value={f.closed} onChange={(e) => set('closed')(e.target.value)} /></label>
        <Field label="Entry" value={f.entry} onChange={set('entry')} />
        <Field label="Stop loss" value={f.sl} onChange={set('sl')} />
        <Field label="Take profit (optional)" value={f.tp} onChange={set('tp')} />
        <Field label="Exit price" value={f.exit} onChange={set('exit')} />
        <Field label="Risk %" value={f.risk} onChange={set('risk')} />
      </div>
      <Seg label="Exit reason" options={EXIT_REASONS} value={f.reason} onPick={set('reason')} />
      <fieldset className="marks">
        <legend>Rules broken (leave empty if all followed)</legend>
        <div className="chips">
          {rs.rules.filter((r) => r.enabled).map((r) => (
            <button key={r.id} type="button" className={`chip-toggle${broken.includes(r.id) ? ' on' : ''}`} aria-pressed={broken.includes(r.id)} title={r.label}
              onClick={() => setBroken((b) => (b.includes(r.id) ? b.filter((x) => x !== r.id) : [...b, r.id]))}>{ruleNo(r.id)}</button>
          ))}
        </div>
        <p className="muted small">RR below 2:1 breaks {ruleNo(RR_RULE)} and holding past Friday 22:00 UTC breaks X5 automatically, same as the overlay.</p>
      </fieldset>
      <div className="field"><span>Notes</span><RichText label="Notes" rows={2} value={f.notes} onChange={set('notes')} placeholder="Why you took it, how it went…" /></div>
      <FixEnglish value={f.notes} onChange={set('notes')} />
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
      <button className="btn btn-primary go" onClick={() => void save()}>Save backtest trade <kbd>Ctrl+Enter</kbd></button>
    </div>
  );
}

function CsvImport({ rs }: { rs: RuleSet }) {
  const [rows, setRows] = useState<{ n: number; raw: Record<string, string>; input: QuickInput | null; errors: string[]; dup?: boolean }[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [template] = useState(() => URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: 'text/csv' })));

  const [error, setError] = useState('');
  const load = async (file: File) => {
    setDone(null); setError(''); setRows(null);
    try {
      // .xlsx straight from Excel (or an AI that filled the log); result_r is the log's own formula column, not data.
      const parsed = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer(), ['result_r']) : parseCsv(await file.text());
      // Rows already in TradeGate (an earlier import of this file) are skipped, so "fix and import again" adds only the rest.
      const have = new Set((await db.trades.filter((t) => t.mode === 'BACKTEST' && !t.deleted_at).toArray())
        .map((t) => backtestKey({ ...t, entry_price: t.entry_price!, exit_price: t.exit_price!, opened_at: t.opened_at!, closed_at: t.closed_at! })));
      setRows(parsed.map((raw, i) => {
        const r = { n: Number(raw._row) || i + 2, raw, ...rowToInput(raw, rs) };
        const k = r.input && backtestKey(r.input);
        if (!k) return r;
        const dup = have.has(k);
        have.add(k); // the same trade twice in one file counts once
        return { ...r, dup };
      }));
    } catch (e) {
      setError(`Could not read ${file.name}: ${(e as Error).message}. Save it as .xlsx or CSV UTF-8 and try again.`);
    }
  };
  const valid = rows?.filter((r) => r.input && !r.dup) ?? [];
  const dups = rows?.filter((r) => r.dup).length ?? 0;
  const importValid = async () => {
    setBusy(true);
    const base = Date.now();
    for (const [i, r] of valid.entries()) {
      // logged_at in row order keeps the 20-trade blocks in the file's order
      await saveTrade(quickTrade(r.input!, rs, crypto.randomUUID(), new Date(base + i).toISOString()));
    }
    setBusy(false);
    setDone(`Imported ${valid.length} backtest trade${valid.length === 1 ? '' : 's'}.`);
    setRows(null);
  };

  return (
    <div className="stack">
      <p className="muted">One trade per row. Times are Accra time (YYYY-MM-DD HH:MM). <code>broken_rules</code> lists rule ids separated by ; (empty = all followed).</p>
      <a className="btn" href={template} download="tradegate-backtest-template.csv"><Download className="icon" aria-hidden />Download template</a>
      <label className="field"><span>CSV or Excel (.xlsx) file</span><input type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} /></label>
      {error && <p className="form-msg bad" role="alert">{error}</p>}
      {done && <p className="form-msg ok" role="status">{done}</p>}
      {rows && (
        <>
          {rows.some((r) => /E\d/i.test(r.raw.broken_rules ?? '')) && <p className="banner warn" role="note">Entry rules were renumbered on 1 Jan 2027. If this file was filled in before that, correct its E numbers first: take out E3 and E6, then E4 → E3, E5 → E4, E7 → E6, E8 → E7, E9 → E8, E10 → E9. Filled in before 31 Dec 2026? Add 1 to every E number before you do that. X numbers are the same.</p>}
          <p><strong>{valid.length}</strong> of {rows.length} rows are ready to import{dups ? ` (${dups} already imported, skipped)` : ''}{rows.length - dups > valid.length ? '; fix the others in your file and import again' : ''}.</p>
          <div className="table-wrap">
            <table className="log preview">
              <thead><tr><th>Row</th><th>Pair</th><th>Opened</th><th>Result</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  let result = '';
                  if (r.input) { try { result = fmtR(quickTrade(r.input, rs, 'p', new Date().toISOString()).result_r); } catch { /* shown in errors */ } }
                  return (
                    <tr key={r.n} className={r.input || r.dup ? '' : 'row-bad'}>
                      <td className="num">{r.n}</td>
                      <td>{r.raw.pair}</td>
                      <td className="num">{r.raw.opened_at}</td>
                      <td className="num">{result}</td>
                      <td>{r.dup ? <span className="badge">Already imported</span> : r.input ? <span className="badge ok">Ready</span> : <span className="bad small">{r.errors.join(' · ')}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button className="btn btn-primary go" disabled={!valid.length || busy} onClick={() => void importValid()}>
            {busy ? 'Importing…' : `Import ${valid.length} valid row${valid.length === 1 ? '' : 's'}`}
          </button>
        </>
      )}
    </div>
  );
}
