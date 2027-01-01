import { isJson } from '../../lib/settings';
import { Download, Inbox, Link2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { db } from '../../lib/db';
import { fmtR, money as usd, toNumber } from '../../lib/format';
import { useLive } from '../../lib/live';
import { saveMt5, saveTrade } from '../../lib/sync';
import { applyEntry, challengeFor, EA_CURRENT, eaOutdated, newestLogin, noChecklistTrade, type Mt5Doc } from '../../shared/mt5';
import type { RuleSet } from '../../shared/ruleset';
import type { Trade } from '../../lib/trade';
import { SeenMark, useUnseen } from '../alerts/Alerts';
import './mt5.css';

const money = (v: number | null) => (v == null ? '–' : usd(v, true));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '–');
const SHOW = 30;

/** The MT5 position linked to a trade (for the overlay's exit prefill). */
export const useMt5For = (tradeId: string | undefined) => {
  const d = useLive(() => (tradeId ? db.mt5.where('trade_id').equals(tradeId).first() : Promise.resolve(undefined)), [tradeId]);
  return d?.trade_id === tradeId ? d : undefined; // just switched trades: still the previous one's, whose prices must not fill this form
};

export type Mt5Live = { balance: number; equity: number | null; at: string };
/** Live MT5 balance/equity the EA last sent for an account (online only; null when unknown), and its Inbox count. */
let statusReq: { at: number; p: Promise<{ accounts?: (Mt5Live & { login: string })[] } | null> } | null = null;
const fetchStatus = () => { // one request shared by every card on the page; refreshed after 30 s
  if (!statusReq || Date.now() - statusReq.at > 30_000) {
    statusReq = { at: Date.now(), p: fetch('/api/import/status', { redirect: 'manual' })
      .then((r) => (isJson(r) ? r.json() : null)).catch(() => null) };
  }
  return statusReq.p;
};
/** MT5 accounts the EA reported (balance/equity, when): one shared poll a minute, paused while hidden; null until loaded. */
function useMt5Accounts() {
  const [accounts, setAccounts] = useState<(Mt5Live & { login: string })[] | null>(null);
  useEffect(() => {
    const load = () => { if (!document.hidden) void fetchStatus().then((s) => setAccounts(s?.accounts ?? [])); };
    load();
    const t = setInterval(load, 60_000); // the EA refreshes balances about once a minute
    return () => clearInterval(t);
  }, []);
  return accounts;
}

export function useMt5Account(login: string | null | undefined) {
  const accounts = useMt5Accounts();
  const live = (login && accounts?.find((a) => a.login === login)) || null;
  const pending = useLive(() => (login ? db.mt5.where('inbox').equals('pending').filter((d) => d.login === login).count() : Promise.resolve(0)), [login]) ?? 0;
  return { live, pending };
}

/**
 * The MT5 account you're trading on now: the one the EA reported last (null if none ever has). Remembered on this device,
 * so a trade started offline still goes to your prop account instead of Personal.
 */
export function useMt5Current() {
  const now = newestLogin(useMt5Accounts() ?? []);
  const last = useLive(() => db.meta.get('mt5Login'), [])?.value ?? null;
  useEffect(() => { if (now) void db.meta.put({ key: 'mt5Login', value: now }); }, [now]);
  return now ?? last;
}

/** Challenge id an MT5 account number belongs to (null = personal). */
async function accountFor(login: string) {
  return challengeFor(await db.challenges.toArray(), login)?.id ?? null;
}

/** Trades page: closed MT5 positions that matched no checklist trade. */
export function Mt5Inbox({ rs }: { rs: RuleSet | null | undefined }) {
  const items = useLive(() => db.mt5.where('inbox').equals('pending').toArray().then((a) => a.sort((x, y) => (y.closed_at ?? '').localeCompare(x.closed_at ?? ''))), []) ?? [];
  const open = useLive(() => db.trades.filter((t) => t.mode === 'LIVE' && !t.deleted_at && t.state !== 'LOGGED').toArray(), []) ?? [];
  const [shown, setShown] = useState(SHOW);
  const [arm, setArm] = useState<'' | 'log' | 'dismiss'>('');
  const [msg, setMsg] = useState('');
  const unseen = useUnseen();
  if (!items.length || !rs) return null;

  const log = async (d: Mt5Doc, sl?: number) => {
    unseen.seeMt5(d.id);
    const t = noChecklistTrade(d, rs, await accountFor(d.login), crypto.randomUUID(), new Date().toISOString(), sl);
    await saveTrade(t);
    await saveMt5({ ...d, inbox: 'logged', trade_id: t.id });
  };
  const bulk = async (kind: 'log' | 'dismiss') => {
    if (arm !== kind) return setArm(kind);
    setArm('');
    let done = 0, skipped = 0;
    for (const d of items) {
      if (kind === 'dismiss') { unseen.seeMt5(d.id); await saveMt5({ ...d, inbox: 'dismissed' }); done++; continue; }
      if (d.sl == null) { skipped++; continue; } // R needs a stop: these stay for one-by-one review
      await log(d); done++;
    }
    setMsg(kind === 'dismiss' ? `Dismissed ${done}.` : `Logged ${done} as "no checklist".${skipped ? ` ${skipped} without an SL in MT5 are still here: add the SL and log them one by one.` : ''}`);
  };

  return (
    <section className="card panel mt5-inbox" aria-labelledby="mt5-h">
      <div className="mt5-inbox-h">
        <div>
          <h2 id="mt5-h"><Inbox className="icon" aria-hidden /> MT5 Inbox <span className="badge warn">{items.length}</span></h2>
          <p className="muted">Closed in MT5 with no matching checklist. Attach one to an open checklist trade, log it as traded without a checklist (every entry rule counts as broken), or dismiss it.</p>
        </div>
        <div className="row">
          <button className={`btn btn-sm ${arm === 'log' ? 'btn-danger' : ''}`} onClick={() => void bulk('log')}>{arm === 'log' ? `Log all ${items.length} as no checklist?` : 'Log all'}</button>
          <button className={`btn btn-sm ${arm === 'dismiss' ? 'btn-danger' : ''}`} onClick={() => void bulk('dismiss')}>{arm === 'dismiss' ? `Dismiss all ${items.length}?` : 'Dismiss all'}</button>
        </div>
      </div>
      {msg && <p className="form-msg" role="status">{msg}</p>}
      <ul className="mt5-list">
        {items.slice(0, shown).map((d) => <InboxRow key={d.id} d={d} candidates={open.filter((t) => t.pair === d.pair && t.direction === d.direction)} rs={rs} onLog={log} isNew={unseen.mt5(d.id)} onSeen={() => unseen.seeMt5(d.id)} />)}
      </ul>
      {items.length > shown && <button className="btn btn-sm" onClick={() => setShown(shown + SHOW * 3)}>Show more ({items.length - shown})</button>}
    </section>
  );
}

function InboxRow({ d, candidates, rs, onLog, isNew, onSeen }: { d: Mt5Doc; candidates: Trade[]; rs: RuleSet; onLog: (d: Mt5Doc, sl?: number) => Promise<void>; isNew: boolean; onSeen: () => void }) {
  const [sl, setSl] = useState('');
  const [attachTo, setAttachTo] = useState('');
  const [armDismiss, setArmDismiss] = useState(false); // dismiss needs a second tap (it can't be undone)
  const [err, setErr] = useState('');
  // R is measured from the initial stop; older EAs only send the last (trailed) one, so it can be typed here.
  const typedSl = toNumber(sl) > 0 ? toNumber(sl) : null;
  const initialSl = typedSl ?? d.sl;
  const r = initialSl != null && initialSl !== d.open_price && d.close_price != null ? (d.close_price - d.open_price) / (d.open_price - initialSl) : null;
  const attach = async () => {
    const t = candidates.find((x) => x.id === attachTo);
    if (!t) return;
    onSeen();
    // A checklist trade that's already OPEN keeps the stop you entered at the open (the initial one).
    const opened = applyEntry(t, { ...d, sl: initialSl }, rs, t.state !== 'OPEN');
    if (opened) await saveTrade(opened);
    await saveMt5({ ...d, inbox: 'linked', trade_id: t.id });
  };
  const log = async () => {
    if (sl.trim() !== '' && typedSl == null) return setErr('Initial SL must be a price above 0.');
    if (initialSl == null) return setErr('Enter your initial stop loss (needed for R).');
    try { await onLog(d, typedSl ?? undefined); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <li className="mt5-row">
      <div className="mt5-main">
        <SeenMark isNew={isNew} />
        <strong>{d.pair}</strong> <span className={d.direction === 'long' ? 'ok' : 'bad'}>{d.direction === 'long' ? 'buy' : 'sell'}</span>
        <span className="muted num">{d.lots} lots · {d.open_price} → {d.close_price}{d.sl != null && <> · MT5 SL {d.sl}</>}</span>
        <span className={`num ${(d.profit ?? 0) >= 0 ? 'ok' : 'bad'}`}>{money(d.profit)}</span>
        {r != null && <span className="num muted">{fmtR(r)}</span>}
        <span className="muted mt5-when">{when(d.closed_at)} · #{d.position_id}</span>
      </div>
      <div className="mt5-actions">
        {candidates.length > 0 && <>
          <select aria-label="Checklist trade to attach to" value={attachTo} onChange={(e) => setAttachTo(e.target.value)}>
            <option value="">Attach to checklist…</option>
            {candidates.map((t) => <option key={t.id} value={t.id}>{t.pair} {t.direction} · {t.state.toLowerCase()} · started {when(t.created_at)}</option>)}
          </select>
          <button className="btn btn-sm" disabled={!attachTo} onClick={() => void attach()}><Link2 className="icon" aria-hidden />Attach</button>
        </>}
        <input className="mt5-sl" inputMode="decimal" placeholder="Initial SL" title="Your initial stop (before trailing). Empty = MT5's last stop."
          aria-label="Initial stop loss (before trailing)" value={sl} onChange={(e) => setSl(e.target.value)} />
        <button className="btn btn-sm" onClick={() => void log()}>Log as no checklist</button>
        <button className={`btn btn-sm${armDismiss ? ' btn-danger' : ''}`} aria-label={armDismiss ? "Dismiss this position? It can't be undone" : 'Dismiss'} title="Dismiss (not a trade to journal)"
          onClick={() => { if (!armDismiss) return setArmDismiss(true); onSeen(); void saveMt5({ ...d, inbox: 'dismissed' }); }} onBlur={() => setArmDismiss(false)}>
          <Trash2 className="icon" aria-hidden />{armDismiss && 'Dismiss?'}
        </button>
      </div>
      {err && <p className="form-msg bad" role="alert">{err}</p>}
    </li>
  );
}

/** Settings: connect MT5 (setup steps, downloads, status). */
export function Mt5Panel() {
  const [status, setStatus] = useState<{ enabled: boolean; last: string | null; positions: number; accounts?: { login: string; ea?: string | null; at: string }[] } | 'failed' | null>(null);
  const inbox = useLive(() => db.mt5.where('inbox').equals('pending').count(), []) ?? 0;
  useEffect(() => {
    fetch('/api/import/status?count=1', { redirect: 'manual' })
      .then((r) => (isJson(r) ? r.json() : 'failed'))
      .then(setStatus).catch(() => setStatus('failed'));
  }, []);
  // EA older than 1.21 sends the trailed stop as the stop, so Inbox R can be wrong: ask for the update.
  const old = status && status !== 'failed' ? (status.accounts ?? []).filter((a) => eaOutdated(a.ea)) : [];
  const url = location.origin;
  return (
    <section className="card panel" aria-labelledby="mt5p-h">
      <h2 id="mt5p-h">MT5 auto-import</h2>
      <p className="muted">The TradeGateSync Expert Advisor sends your MT5 positions here: entries fill the matching checklist trade, closes fill its exit and net P&L, and anything without a checklist waits in the MT5 Inbox (Trades page).</p>
      <p className="mt5-status" role="status">
        {status == null ? 'Checking…' : status === 'failed' ? <span className="bad">Couldn't check: you may be offline or need to sign in again (reload the page).</span>
          : !status.enabled ? <span className="bad">Not switched on yet: finish steps 1–3.</span>
          : status.last ? <span className="ok">Connected · last import {when(status.last)} · {status.positions} positions · Inbox {inbox}</span>
          : <span>Switched on · waiting for the first import from MT5.</span>}
      </p>
      {old.length > 0 && (
        <p className="banner warn" role="status">
          MT5 #{old.map((a) => a.login).join(', #')} runs an older TradeGateSync (current: {EA_CURRENT}).{' '}
          {old.some((a) => !a.ea || Number(a.ea) < 1.21) ? 'Before 1.21 it can send your trailed stop instead of your initial stop, so R can be wrong. ' : ''}
          1.23 also sends the highest and lowest price of each trade (dashboard → Entries and exits). Download the EA below, replace it in
          <code>MQL5\Experts</code>, then remove it from the chart and drag it on again. Its first run fills in past trades by itself.
        </p>
      )}
      <ol className="mt5-steps">
        <li><strong>Create a service token</strong> (Cloudflare dashboard): Zero Trust → <em>Access</em> → <em>Service credentials</em> → <em>Service Tokens</em> → <em>Create Service Token</em>. Name it <code>TradeGate MT5</code>, duration <em>Non-expiring</em>. Copy the <strong>Client ID</strong> and <strong>Client Secret</strong> (the secret is shown once).</li>
        <li><strong>Allow it into TradeGate</strong>: Zero Trust → <em>Access</em> → <em>Applications</em> → TradeGate → <em>Policies</em> → <em>Add a policy</em>: Action <em>Service Auth</em>, Include <em>Service Token</em> = <code>TradeGate MT5</code> → Save.</li>
        <li><strong>Tell TradeGate the Client ID</strong>: in PowerShell in the <code>web</code> folder run <code>npx wrangler pages secret put ACCESS_SERVICE_CLIENT_ID --project-name tradegate</code> and paste the Client ID (only that token can post imports), then deploy again (<code>npm run deploy</code>) so the site picks it up.</li>
        <li><strong>MT5</strong>: Tools → Options → <em>Expert Advisors</em> → tick <em>Allow WebRequest for listed URL</em> and add <code>{url}</code>.</li>
        <li><strong>Install the EA</strong>: download it below, then in MT5 File → <em>Open Data Folder</em> → <code>MQL5\Experts</code> → paste. In the Navigator right-click <em>Expert Advisors</em> → Refresh, drag <strong>TradeGateSync</strong> onto any chart, paste the Client ID and Secret in <em>Inputs</em>, and make sure <em>Algo Trading</em> is on. The chart shows "TradeGate sync · last sync …".</li>
        <li><strong>Prop accounts are automatic</strong>: TradeGate recognises the prop firm from MT5's company and server name and creates the challenge (the firm's Phase 1 preset, sized by your first deposit); the EA panel shows "Prop · challenge name". Check its target, limits and phase once under Prop challenges → Edit rules. Accounts at ordinary brokers import as Personal.</li>
      </ol>
      <div className="row">
        <a className="btn btn-primary" href="/TradeGateSync.ex5" download><Download className="icon" aria-hidden />TradeGateSync.ex5 (ready to use)</a>
        <a className="btn" href="/TradeGateSync.mq5" download><Download className="icon" aria-hidden />Source (.mq5)</a>
      </div>
    </section>
  );
}
