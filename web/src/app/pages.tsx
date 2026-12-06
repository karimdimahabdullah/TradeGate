import { BookOpenText, LayoutDashboard, Table2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { savePairs, usePairs } from '../lib/settings';
import { setTheme, useTheme } from '../lib/theme';
import type { RuleSet } from '../shared/ruleset';
import { Placeholder, Shell } from './Shell';

export function DashboardPage() {
  return (
    <Shell title="Dashboard" subtitle="Performance, profit calendar and evaluation">
      <Placeholder icon={LayoutDashboard} title="Dashboard arrives in Phase 5" text="Stat tiles, the profit calendar with weekly totals, the evaluation panel and the R / $ / % switch, built on your logged trades." />
    </Shell>
  );
}

export function TradesPage() {
  return (
    <Shell title="Trades" subtitle="Trade log and 20-trade sample grid">
      <Placeholder icon={Table2} title="Trade log arrives in Phase 4" text="Every logged trade with edit, delete and undo, plus separate LIVE and BACKTEST 20-trade grids." />
    </Shell>
  );
}

export function JournalPage() {
  return (
    <Shell title="Weekly journal" subtitle="Sunday analysis and scenarios · Saturday review">
      <Placeholder icon={BookOpenText} title="Weekly journal arrives in Phase 6" text="Write your weekly analysis, 4hr scenarios and trade reviews with pasted screenshots, linked to the trades you took." />
    </Shell>
  );
}

export function SettingsPage() {
  const pairs = usePairs();
  const theme = useTheme();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rules, setRules] = useState<RuleSet | null>(null);
  const list = draft ?? pairs;

  useEffect(() => {
    fetch('/api/rules').then((r) => (r.ok ? r.json() : null)).then(setRules).catch(() => {});
  }, []);

  const add = () => {
    const s = input.trim().toUpperCase();
    if (!s) return;
    setDraft([...list.filter((p) => p !== s), s]);
    setInput('');
    setMsg(null);
  };
  const save = async () => {
    try {
      await savePairs(list);
      setDraft(null);
      setMsg({ ok: true, text: 'Saved. The overlay uses the new list on its next load.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message.replace(/^pairs: /, '') });
    }
  };

  return (
    <Shell title="Settings" subtitle="Pairs, appearance and your rules">
      <div className="stack">
        <section className="card panel">
          <h2>Pairs</h2>
          <p className="muted">Symbols shown in the overlay. Past trades keep their pair.</p>
          <div className="chips" aria-label="Current pairs">
            {list.map((p) => (
              <span key={p} className="chip">
                {p}
                <button aria-label={`Remove ${p}`} onClick={() => { setDraft(list.filter((x) => x !== p)); setMsg(null); }}>
                  <X className="icon" aria-hidden />
                </button>
              </span>
            ))}
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <label className="field">
              <span>Add a pair</span>
              <input value={input} placeholder="e.g. GBPUSD" onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
            </label>
            <button className="btn" onClick={add}>Add</button>
            <button className="btn btn-primary" onClick={save} disabled={!draft}>Save pairs</button>
          </div>
          {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
        </section>

        <section className="card panel">
          <h2>Appearance</h2>
          <p className="muted">Saved on this device. The overlay and the pop-out follow it.</p>
          <div className="chips" role="radiogroup" aria-label="Theme">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={theme === t} className={`btn btn-sm${theme === t ? ' btn-primary' : ''}`} onClick={() => setTheme(t)}>
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </section>

        <section className="card panel">
          <h2>Rules {rules && <span className="badge accent">version {rules.version}</span>}</h2>
          <p className="muted">Every trade stores the rules version it was checked against. Editing rules comes in a later phase.</p>
          {rules ? (
            <table className="rules-table">
              <thead><tr><th>ID</th><th>Rule</th><th>Type</th><th>Required</th></tr></thead>
              <tbody>
                {rules.rules.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{r.id}</td>
                    <td title={r.text}>{r.label}</td>
                    <td>{r.category === 'entry' ? 'Entry' : 'Exit'}</td>
                    <td>{r.required ? <span className="badge ok">Required</span> : <span className="badge">Situational</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted">Loading rules…</p>}
        </section>
      </div>
    </Shell>
  );
}
