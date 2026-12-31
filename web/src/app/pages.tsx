import { RESTORE_DAYS } from '../shared/settings';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { downloadBackup, exportCsv, exportJson, restoreBackup } from '../lib/backup';
import { db } from '../lib/db';
import { useLive } from '../lib/live';
import { flashPledge, usePledges } from '../lib/pledges';
import { savePairs, saveTags, usePairs, useTags } from '../lib/settings';
import { setTheme, useTheme } from '../lib/theme';
import { blockedPair } from '../shared/pledge';
import { ruleNo, type RuleSet } from '../shared/ruleset';
import { Mt5Panel } from './mt5/Mt5';
import { AlertsPanel } from './alerts/Alerts';
import { Shell } from './Shell';

export function SettingsPage() {
  const pairs = usePairs();
  const pledges = usePledges();
  const theme = useTheme();
  // Until your saved list has arrived, usePairs() shows the built-in one: saving that would replace yours everywhere.
  const loaded = !!useLive(() => db.meta.get('settings:pairs'), []);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rules, setRules] = useState<RuleSet | null>(null);

  useEffect(() => {
    fetch('/api/rules').then((r) => (r.ok ? r.json() : null)).then(setRules).catch(() => {});
  }, []);

  const add = () => {
    const s = input.trim().toUpperCase();
    if (!s) return;
    if (pairs.includes(s)) return setMsg({ ok: false, text: `${s} is already in your list.` });
    const by = blockedPair(pledges ?? [], s, 'LIVE', new Date().toISOString());
    if (by) return setMsg({ ok: false, text: flashPledge(by) });
    void save([...pairs, s], `${s} added. It is now in the overlay and your journal.`, () => setInput(''));
  };
  const save = async (list: string[], done: string, after?: () => void) => {
    setBusy(true);
    setMsg(null);
    try {
      await savePairs(list);
      after?.();
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message.replace(/^pairs: /, '') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Settings" subtitle="Pairs, appearance and your rules">
      <div className="stack">
        <section className="card panel">
          <h2>Pairs</h2>
          <p className="muted">Shown in the overlay and in this week's and new journals. Changes save right away; past trades and journals keep their pairs.</p>
          <div className="chips" aria-label="Current pairs">
            {pairs.map((p) => (
              <span key={p} className="chip">
                {p}
                <button aria-label={`Remove ${p}`} disabled={busy || !loaded} onClick={() => void save(pairs.filter((x) => x !== p), `${p} removed.`)}>
                  <X className="icon" aria-hidden />
                </button>
              </span>
            ))}
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <label className="field">
              <span>Add a pair</span>
              <input value={input} placeholder="e.g. GBPUSD" autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && loaded && add()} />
            </label>
            <button className="btn btn-primary" onClick={add} disabled={busy || !loaded}>Add</button>
          </div>
          {!loaded && <p className="form-msg" role="status">Loading your pairs. The first time on a device this needs a connection.</p>}
          {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
        </section>

        <TagsPanel />

        <NotionPanel />

        <DataPanel />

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
                    <td className="num">{ruleNo(r.id)}</td>
                    <td title={r.text}>{r.label}</td>
                    <td>{r.category === 'entry' ? 'Entry' : 'Exit'}</td>
                    <td>{r.required ? <span className="badge ok">Required</span> : <span className="badge">Situational</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted">Loading rules…</p>}
        </section>
        <AlertsPanel />
        <Mt5Panel />
      </div>
    </Shell>
  );
}

function TagsPanel() {
  const tags = useTags();
  // Until your saved lists have arrived, useTags() shows the built-in ones: editing those would replace yours everywhere.
  const loaded = !!useLive(() => db.meta.get('settings:tags'), []);
  const [draft, setDraft] = useState<{ setups: string; mistakes: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const v = draft ?? { setups: tags.setups.join(', '), mistakes: tags.mistakes.join(', ') };
  const edit = (p: Partial<typeof v>) => { setDraft({ ...v, ...p }); setMsg(null); };
  const save = async () => {
    try {
      await saveTags({ setups: v.setups.split(','), mistakes: v.mistakes.split(',') });
      setDraft(null);
      setMsg({ ok: true, text: 'Tags saved.' });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  return (
    <section className="card panel" aria-labelledby="tags-h">
      <h2 id="tags-h">Tags</h2>
      <p className="muted">The choices you can tap on a trade, separated by commas. Past trades keep their tags.</p>
      <label className="field"><span>Setups</span><input value={loaded ? v.setups : ''} disabled={!loaded} onChange={(e) => edit({ setups: e.target.value })} /></label>
      <label className="field" style={{ marginTop: 12 }}><span>Mistakes</span><input value={loaded ? v.mistakes : ''} disabled={!loaded} onChange={(e) => edit({ mistakes: e.target.value })} /></label>
      <div className="row" style={{ marginTop: 16 }}><button className="btn btn-primary" onClick={() => void save()} disabled={!draft}>Save tags</button></div>
      {!loaded && <p className="form-msg" role="status">Loading your tags. The first time on a device this needs a connection.</p>}
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
    </section>
  );
}

// Screenshots live in the free database (500 MB limit, shared with everything else). Warn well before it fills up:
// a full database would stop every save from syncing (they'd wait safely on the device, but nothing would upload).
const STORAGE_WARN_MB = 400;

function DataPanel() {
  const last = useLive(() => db.meta.get('lastBackupAt'), []);
  const [shots, setShots] = useState<{ count: number; mb: number } | null>(null);
  useEffect(() => {
    fetch('/api/images', { redirect: 'manual' }).then((r) => (r.ok ? r.json() : null))
      .then((j: { count: number; bytes: number } | null) => j && setShots({ count: j.count, mb: j.bytes / 1_048_576 })).catch(() => {});
  }, []);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <section className="card panel" aria-labelledby="data-h">
      <h2 id="data-h">Data, export and backup</h2>
      <p className="muted">
        A full backup is one file with every trade, journal week and screenshot. Restoring only adds or updates records that are newer than
        what you have, so an old backup never overwrites recent work. Last backup: <strong>{last ? new Date(last.value).toLocaleString() : 'never'}</strong>.
      </p>
      <div className="row">
        <button className="btn btn-primary" disabled={busy} onClick={() => void run(async () => {
          const r = await downloadBackup();
          return `Backup downloaded: ${r.trades} trades, ${r.weeks} journal weeks, ${r.images} screenshots${r.missing ? ` (${r.missing} screenshots could not be fetched — connect and try again)` : ''}.`;
        })}>Download full backup</button>
        <label className="btn">
          Restore from backup…
          <input type="file" accept=".json,application/json" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void run(async () => {
              const c = await restoreBackup(f);
              return `Restored ${c.trades} trades, ${c.weeks} journal weeks and ${c.images} screenshots; ${c.skipped} records were already up to date.`;
            });
          }} />
        </label>
        <button className="btn" disabled={busy} onClick={() => void run(async () => { await exportCsv(); return 'Trades exported as CSV.'; })}>Export trades (CSV)</button>
        <button className="btn" disabled={busy} onClick={() => void run(async () => { await exportJson(); return 'Trades exported as JSON.'; })}>Export trades (JSON)</button>
      </div>
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
      <p className="muted small">Deleted trades and journal weeks can be restored for {RESTORE_DAYS} days, then they are removed for good.</p>
      {shots && (
        <p className={`small ${shots.mb >= STORAGE_WARN_MB ? 'form-msg bad' : 'muted'}`} role={shots.mb >= STORAGE_WARN_MB ? 'alert' : undefined}>
          Journal screenshots: {shots.count} · {shots.mb.toFixed(1)} MB of the free 500 MB database.
          {shots.mb >= STORAGE_WARN_MB && ' Nearly full: download a full backup, then remove old screenshots you no longer need.'}
        </p>
      )}
    </section>
  );
}

type NotionStatus = { token: boolean; configured: boolean; pending: number; synced: number; failed: number; failures: { trade_id: string; last_error: string }[] };

function NotionPanel() {
  const [st, setSt] = useState<NotionStatus | null>(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/notion/status').then((r) => (r.ok ? r.json() : null)).then(setSt).catch(() => {});
  useEffect(() => { void load(); }, []);
  const post = async (action: string, body?: unknown) => {
    setBusy(true);
    setMsg(null);
    try {
      let s: NotionStatus | null = null;
      for (let i = 0; i < 50; i++) { // keep draining (20 per call, rate-limited server-side) until the queue is empty
        const r = await fetch(`/api/notion/${i === 0 ? action : 'drain'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(i === 0 ? body ?? {} : {}) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        s = j;
        setSt(s);
        if (!s!.pending) break;
      }
      setMsg({ ok: !s?.failed, text: s?.failed ? `${s.failed} trades failed to sync — see below.`
        : s?.pending ? `${s.pending} trades still waiting: press the button again to continue.` : `Notion is up to date (${s?.synced ?? 0} trades).` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card panel" aria-labelledby="notion-h">
      <h2 id="notion-h">Notion mirror</h2>
      <p className="muted">Logged trades are copied one-way into a Notion database (new, edited and deleted → archived). TradeGate stays the source of truth.</p>
      {!st ? <p className="muted">Checking…</p> : !st.token ? (
        <p className="form-msg bad">Not connected: add the <code>NOTION_TOKEN</code> secret in Cloudflare (Workers &amp; Pages → tradegate → Settings → Variables and Secrets), then reload this page.</p>
      ) : !st.configured ? (
        <div className="row">
          <label className="field"><span>Notion page link (••• → Copy link)</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.notion.so/…" /></label>
          <button className="btn btn-primary" disabled={busy || !url} onClick={() => void post('setup', { pageUrl: url })}>{busy ? 'Connecting…' : 'Create database & sync'}</button>
        </div>
      ) : (
        <>
          <p><span className="badge ok">Connected</span> <span className="num">{st.synced}</span> synced · <span className="num">{st.pending}</span> waiting · <span className={`num ${st.failed ? 'bad' : ''}`}>{st.failed}</span> failed</p>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => void post('drain')}>Sync now / retry</button>
            <button className="btn" disabled={busy} onClick={() => void post('resync')}>Resync all</button>
          </div>
          {st.failures.length > 0 && <ul className="muted small">{st.failures.map((f) => <li key={f.trade_id}><code>{f.trade_id.slice(0, 8)}</code>: {f.last_error}</li>)}</ul>}
        </>
      )}
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
    </section>
  );
}
