import { ArrowDownRight, ArrowLeft, ArrowUpRight, Check, Pencil, PictureInPicture2, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../lib/db';
import { isJson, usePairs } from '../lib/settings';
import { clearConflict, deleteTrade, patchTrade, saveTrade, syncStatus } from '../lib/sync';
import { flashPledge, usePledges } from '../lib/pledges';
import { ago, useQuotes } from '../lib/prices';
import { autoPnl, evaluate, openRisk, riskDollars } from '../lib/prop';
import { useMt5Current, useMt5For } from '../app/mt5/Mt5';
import { challengeFor, entryOf, guessExitReason, runningFill } from '../shared/mt5';
import { blockedEntry, blockedPair, modeLocked } from '../shared/pledge';
import { ruleNo } from '../shared/ruleset';
import { fmtPrice } from '../shared/prices';
import { parseOverlayDraft, type OverlayDraft } from '../shared/settings';
import { trackDocument } from '../lib/theme';
import { Picker } from '../app/Picker';
import { usePromiseSeal } from '../app/promise/PromiseBadge';
import { LogoMark, ThemeToggle } from '../app/Shell';
import { SyncPill } from './SyncPill';
import {
  EXIT_REASONS, RR_RULE, closeTrade, enabledRules, entryRulesFor, isViolation, logTrade, missingEntry, newTrade, openTrade, reopen, rr,
  ruleText, toggleEntry, type Direction, type ExitMark, type Mode, type Trade,
} from '../lib/trade';
import { band, fmtR, money, num, toLocalInput, toNumber } from '../lib/format';
import { useLive, useRules } from '../lib/live';
import { blocks } from '../lib/metrics';
import { Field, FixEnglish, SampleBoxes, Seg, UndoBar } from '../app/controls';
import { TagPicker, type TagPatch } from '../app/Tags';
import { RichText } from '../app/RichText';
import './overlay.css';

type Step = 'setup' | 'entry' | 'details' | 'exit' | 'log';



const NEXT_MARK: Record<ExitMark, ExitMark> = { na: 'followed', followed: 'broken', broken: 'na' };

const emptyExit = () => ({ marks: {} as Record<string, ExitMark>, reason: '', price: '', time: '', pnl: '', notes: '', url: '', orig: null as string | null });
/** Exit form filled from a closed trade, so stepping back to edit the exit starts from what was entered. */
const exitFrom = (t: Trade) => ({
  marks: Object.fromEntries([...t.exit_ticked.map((id) => [id, 'followed']), ...t.broken_rules.filter((id) => id.startsWith('X')).map((id) => [id, 'broken'])]) as Record<string, ExitMark>,
  reason: t.exit_reason ?? '', price: t.exit_price == null ? '' : String(t.exit_price), time: t.closed_at ? toLocalInput(t.closed_at) : '',
  pnl: t.pnl == null ? '' : String(t.pnl), notes: t.notes ?? '', url: t.screenshot_url ?? '',
  orig: t.closed_at, // the time field has minute precision: an untouched field keeps the exact close time
});

// Set by the Tauri shell's start page; kept for the session so returning from the app (/overlay link) stays desktop mode.
if (new URLSearchParams(location.search).has('desktop')) sessionStorage.setItem('desktop', '1');
const IS_DESKTOP = sessionStorage.getItem('desktop') === '1';
type Pip = { requestWindow(o?: { width?: number; height?: number }): Promise<Window>; window: Window | null };
const pipApi = (window as unknown as { documentPictureInPicture?: Pip }).documentPictureInPicture;
const CAN_PIP = !IS_DESKTOP && !!pipApi;

// Copies the CSS text already loaded here instead of linking the files again: a re-download from the PiP window can be
// redirected to the Cloudflare sign-in page once the session expires, leaving the pop-out unstyled. Vite emits root-relative
// asset URLs (/assets/…), which resolve the same in the PiP document.
function copyStyles(to: Document) {
  for (const sheet of document.styleSheets) {
    let css: string | null = null;
    try { css = Array.from(sheet.cssRules, (r) => r.cssText).join('\n'); } catch { /* unreadable (cross-origin): link it */ }
    if (css == null && sheet.href) {
      const link = to.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      to.head.append(link);
      continue;
    }
    const style = to.createElement('style');
    style.textContent = css ?? '';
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
    w.document.documentElement.lang = 'en'; // screen readers pick the right voice in the pop-out window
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
        {createPortal(<><OverlayPanel win={pipWin} pip={{ label: 'Back', onClick: () => pipWin.close() }} /><Picker win={pipWin} /></>, pipWin.document.body)}
      </>
    );
  }
  return <OverlayPanel win={window} pip={CAN_PIP ? { label: 'Pop out', onClick: () => void popOut().catch(console.error) } : null} />;
}

/** Own component: sync status changes every 15 s and must not re-render (and re-evaluate) the whole panel. */
function ConflictBanner() {
  const { conflict } = useSyncExternalStore(syncStatus.subscribe, syncStatus.get);
  return conflict ? (
    <div className="banner warn" role="status">
      {conflict} <button className="btn btn-sm" onClick={clearConflict}>Dismiss</button>
    </div>
  ) : null;
}

type Det = OverlayDraft['det'];
type Ex = OverlayDraft['ex'];
const DRAFT_URL = '/api/settings/overlay_draft';

/**
 * Continue on another device: your typed Details / Exit fields go to the server (0.6 s after you stop typing), and each
 * device picks up a newer draft for the same trade and stage when the overlay opens, comes back to the front, or every
 * 30 s while visible. Ticks and stage changes already travel with the trade itself (sync.ts).
 */
// The form a draft belongs to: DRAFT and TRADEABLE share the Details form (ticking a rule changes the state, not the form).
const draftStage =(state: string) => (state === 'DRAFT' || state === 'TRADEABLE' ? 'details' : state === 'OPEN' ? 'exit' : 'none');

// `dirty` = this device has typing the server hasn't confirmed yet (a remote draft never overwrites it). Drafts are ordered
// by the server's own stamp (`seen` = the newest one this device sent or applied), never by device clocks.
function useDraftSync(win: Window, trade: Trade | undefined, det: Det, ex: Ex, dirty: { current: boolean },
  setDet: (d: Det) => void, setEx: (e: Ex) => void) {
  const sent = useRef(''); // fields last sent or received
  const seen = useRef('');
  const tradeRef = useRef(trade);
  tradeRef.current = trade;
  const stage = trade ? draftStage(trade.state) : 'none';
  // A new stage (opened, closed) is a new form: earlier typing no longer blocks drafts from your other device.
  useEffect(() => { dirty.current = false; sent.current = ''; }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!trade || stage === 'none' || !dirty.current) return;
    const body = JSON.stringify({ det, ex });
    if (body === sent.current) return;
    const t = setTimeout(() => {
      const value: OverlayDraft = { trade_id: trade.id, state: stage, det, ex, updated_at: new Date().toISOString() };
      sent.current = body;
      fetch(DRAFT_URL, { method: 'PUT', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) })
        .then(async (r) => {
          if (!isJson(r)) throw new Error('not saved');
          const stamp = (await r.json()).value?.updated_at;
          if (stamp > seen.current) seen.current = stamp;
          if (sent.current === body) dirty.current = false; // nothing typed since: confirmed
        })
        .catch(() => { sent.current = ''; }); // offline / signed out: the fields stay here; resent after the next edit
    }, 600);
    return () => clearTimeout(t);
  }, [det, ex]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stage === 'none') return;
    const doc = win.document; // the pop-out has its own visibility (the main tab is often hidden behind MT5)
    const pull = async () => {
      try {
        const r = await fetch(DRAFT_URL, { redirect: 'manual' });
        if (!isJson(r)) return;
        const d = parseOverlayDraft((await r.json()).value);
        const t = tradeRef.current;
        if (!d || !t || d.trade_id !== t.id || d.state !== draftStage(t.state) || dirty.current || d.updated_at <= seen.current) return;
        seen.current = d.updated_at;
        sent.current = JSON.stringify({ det: d.det, ex: d.ex });
        setDet(d.det);
        setEx(d.ex);
      } catch { /* offline: keep this device's fields */ }
    };
    void pull();
    const onShow = () => { if (!doc.hidden) void pull(); };
    doc.addEventListener('visibilitychange', onShow);
    const iv = setInterval(() => { if (!doc.hidden) void pull(); }, 30_000);
    return () => { doc.removeEventListener('visibilitychange', onShow); clearInterval(iv); };
  }, [trade?.id, stage, win]); // eslint-disable-line react-hooks/exhaustive-deps
}

function OverlayPanel({ win, pip }: { win: Window; pip: { label: string; onClick: () => void } | null }) {
  const pledges = usePledges(win); // first: this tiny read must not queue behind years of trades and MT5 positions
  const rs = useRules();
  const pairs = usePairs();
  const allTradesQ = useLive(() => db.trades.toArray(), []);
  // Trades still in progress, newest first: derived from the one full read instead of a second table scan.
  const active = useMemo(() => (allTradesQ ?? []).filter((t) => t.state !== 'LOGGED' && !t.deleted_at)
    .sort((x, y) => y.created_at.localeCompare(x.created_at)), [allTradesQ]);
  const [selId, setSelId] = useState<string | null>(null); // null = most recent active; 'new' = setup
  const trade = selId === 'new' ? undefined : active.find((t) => t.id === selId) ?? active[0];
  // account_id undefined = follow the account MT5 says you're trading; null = Personal picked; id = that challenge.
  const [setup, setSetup] = useState<{ mode: Mode; pair: string; direction: Direction; account_id?: string | null }>({ mode: 'LIVE', pair: '', direction: 'long' });
  // Prop challenges a LIVE trade can belong to (active ones; a trade already on a challenge keeps showing it).
  const challengesQ = useLive(() => db.challenges.filter((c) => !c.deleted_at).toArray(), []);
  const mt5Q = useLive(() => db.mt5.toArray(), []); // positions outside the journal still count on prop accounts
  const challenges = challengesQ ?? [];
  // One evaluation per challenge per data change (each replays the account's whole history), not several per render.
  // "Today" can end while the pop-out stays open: every firm's day ends on a full hour, so re-evaluate when the hour changes.
  const [hour, setHour] = useState(() => Math.floor(Date.now() / 3_600_000));
  useEffect(() => { const t = setInterval(() => setHour(Math.floor(Date.now() / 3_600_000)), 30_000); return () => clearInterval(t); }, []);
  const evals = useMemo(() => new Map((challengesQ ?? []).map((c) => [c.id, evaluate(c, allTradesQ ?? [], undefined, mt5Q ?? [])])),
    [challengesQ, allTradesQ, mt5Q, hour]);
  const isActive = (id: string) => evals.get(id)?.status === 'ACTIVE';
  // Promises: a LIVE checklist can't start on, or move to, a pair outside a pairs promise.
  const { seal, card: promiseCard } = usePromiseSeal(pledges);
  const lockedPair = (pair: string, m: Mode = trade?.mode ?? setup.mode) => blockedPair(pledges ?? [], pair, m, new Date().toISOString());
  const free = pairs.filter((p) => !lockedPair(p, setup.mode));
  const setupPair = free.includes(setup.pair) ? setup.pair : free[0] ?? pairs[0]; // follows the editable pair list
  const mode = trade?.mode ?? setup.mode;
  // New trades start on the account MT5 says you're trading (its prop challenge if linked and active), until you pick one.
  const mt5Login = useMt5Current();
  const mt5Challenge = mt5Login ? challengeFor(challenges, mt5Login) : undefined;
  const detectedId = mt5Challenge && isActive(mt5Challenge.id) ? mt5Challenge.id : null;
  const following = setup.account_id === undefined;
  const setupAccount = following ? detectedId : setup.account_id ?? null;
  const accountId = mode === 'LIVE' ? (trade ? trade.account_id ?? null : setupAccount) : null;
  const account = challenges.find((c) => c.id === accountId);
  const accountEval = account && evals.get(account.id);
  const pickable = challenges.filter((c) => c.id === accountId || isActive(c.id));
  const accountNames = ['Personal', ...pickable.map((c) => c.name)];
  const livePair = trade?.pair ?? setupPair;
  const quotes = useQuotes(pairs.includes(livePair) ? pairs : [...pairs, livePair].filter(Boolean));
  const quote = quotes[livePair];
  const logged = useLive(
    () => db.trades.where('[mode+logged_at]').between([mode, ''], [mode, '￿']).filter((t) => !t.deleted_at).toArray(),
    [mode],
  ) ?? [];

  const [expanded, setExpanded] = useState<Step | null>(null);
  const [error, setError] = useState('');
  const [confirmOverride, setConfirmOverride] = useState<string[] | null>(null);
  const [armedReset, setArmedReset] = useState(false);
  const [det, rawSetDet] = useState({ entry: '', sl: '', tp: '', risk: '', lots: '' });
  const [ex, rawSetEx] = useState(emptyExit);
  const entryInput = useRef<HTMLInputElement>(null);
  // Typed-but-unsubmitted fields are shared with your other devices (see useDraftSync). Only your own typing counts as an
  // edit; automatic fills (switching trade, MT5 prefill) use the raw setters so they never overwrite the other device's draft.
  const dirty = useRef(false);
  const setDet: typeof rawSetDet = (v) => { dirty.current = true; rawSetDet(v); };
  const setEx: typeof rawSetEx = (v) => { dirty.current = true; rawSetEx(v); };
  useDraftSync(win, trade, det, ex, dirty, rawSetDet, rawSetEx);

  // Switching trade: your unsent typing for the trade you leave is kept (this window only) and comes back when you return,
  // unless that trade moved on meanwhile (e.g. opened on another device); otherwise the form starts from the stored trade.
  const kept = useRef(new Map<string, { state: string; det: typeof det; ex: typeof ex }>());
  const formOf = useRef<{ id: string; state: string } | null>(null);
  useEffect(() => {
    const s = (v: number | null) => (v == null ? '' : String(v));
    if (formOf.current && dirty.current) kept.current.set(formOf.current.id, { state: formOf.current.state, det, ex }); // det/ex still hold the left trade's form here
    formOf.current = trade ? { id: trade.id, state: trade.state } : null;
    const back = trade ? kept.current.get(trade.id) : undefined;
    if (trade) kept.current.delete(trade.id);
    const restore = back && back.state === trade?.state ? back : undefined;
    dirty.current = !!restore;
    rawSetDet(restore?.det ?? { entry: s(trade?.entry_price ?? null), sl: s(trade?.sl ?? null), tp: s(trade?.tp ?? null), risk: s(trade?.risk_pct ?? null), lots: s(trade?.lots ?? null) });
    rawSetEx(restore?.ex ?? emptyExit());
    setConfirmOverride(null);
    setError('');
  }, [trade?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (trade && formOf.current?.id === trade.id) formOf.current.state = trade.state; }, [trade?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  // MT5 import: the linked position fills the details (before entry) and the exit (after MT5 closed it).
  const mt5 = useMt5For(trade?.id);
  // Not linked yet, but MT5 already runs it (an order filled while the checklist was unfinished): its numbers fill the form too.
  const fill = trade && !mt5 && (trade.state === 'DRAFT' || trade.state === 'TRADEABLE') ? runningFill(trade, mt5Q ?? [], (login) => challengeFor(challenges, login)?.id ?? null) : undefined;
  useEffect(() => {
    const from = mt5 ?? fill;
    if (!from || !trade) return;
    const s = (v: number | null) => (v == null ? '' : String(v));
    if (trade.state === 'DRAFT' || trade.state === 'TRADEABLE') {
      rawSetDet((d) => ({ ...d, entry: d.entry || s(from.open_price), sl: d.sl || s(from.sl), tp: d.tp || s(from.tp), lots: d.lots || s(from.lots) }));
    }
    if (mt5 && trade.state === 'OPEN' && mt5.closed_at) {
      rawSetEx((x) => ({
        ...x, price: x.price || s(mt5.close_price), pnl: x.pnl || s(mt5.profit), reason: x.reason || guessExitReason(mt5, trade.sl) || '',
        time: x.time || toLocalInput(mt5.closed_at!), orig: x.orig ?? mt5.closed_at, // exact MT5 close time unless edited
      }));
    }
  }, [mt5?.updated_at, fill?.id, trade?.id, trade?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setExpanded(null), [trade?.id]);
  // Moving forward (open, close) returns to the default step; stepping back sets its own step.
  const prevState = useRef(trade?.state);
  useEffect(() => {
    const order = ['DRAFT', 'TRADEABLE', 'OPEN', 'CLOSED', 'LOGGED'];
    if (prevState.current && trade && order.indexOf(trade.state) > order.indexOf(prevState.current)) setExpanded(null);
    prevState.current = trade?.state;
  }, [trade?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!armedReset) return;
    const t = setTimeout(() => setArmedReset(false), 3000);
    return () => clearTimeout(t);
  }, [armedReset]);
  const [loggedAt, setLoggedAt] = useState(0); // brief "Trade logged" confirmation after Log
  useEffect(() => {
    if (!loggedAt) return;
    const t = setTimeout(() => setLoggedAt(0), 2600);
    return () => clearTimeout(t);
  }, [loggedAt]);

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
    if (!pledges) return; // still reading this device's copy
    const by = lockedPair(setupPair, setup.mode);
    if (by) throw new Error(flashPledge(by));
    const t = await saveTrade(newTrade({ id: crypto.randomUUID(), ...setup, pair: setupPair, account_id: setup.mode === 'LIVE' ? setupAccount : null, now: now() }, rs));
    setSelId(t.id);
  });
  const patchSetup = (p: Partial<typeof setup>) => {
    setError('');
    const pair = p.pair ?? trade?.pair ?? setupPair, m = p.mode ?? mode;
    const moved = trade ? pair !== trade.pair || m !== trade.mode : !!p.pair; // before Start, switching to LIVE just picks a free pair
    const by = moved ? lockedPair(pair, m) : null;
    if (by) return setError(flashPledge(by));
    const fixed = trade && modeLocked(pledges ?? [], trade, m, now());
    if (fixed) return setError(`${flashPledge(fixed)} ${trade.opened_at ? 'A trade that was already opened keeps its mode while a target runs.' : 'This backtest is older than the target: start a new live checklist.'}`);
    setSetup((s) => ({ ...s, ...p }));
    if (trade && preOpen) void run(() => patchTrade(trade.id, () => p));
  };
  const setTags = (f: (t: TagPatch) => TagPatch) => trade && run(() => patchTrade(trade.id, f));
  // Open, Close and Log below also go through patchTrade: they build on the stored trade, so a tag tapped at the same moment is kept.
  const [tickedOn, setTickedOn] = useState(''); // the trade you are ticking now: only then does Tradeable glow, not on reopening a finished checklist
  useEffect(() => setTickedOn(''), [trade?.id]);
  const [tip, setTip] = useState(''); // trade + rule whose full wording a tap opened (touch screens only, see overlay.css)
  const [pop, setPop] = useState(''); // the rule just ticked or marked Followed: it pops and throws stars once
  const endPop = (e: { animationName: string }) => { if (e.animationName === 'star') setPop(''); };
  const tipKey = (id: string) => `${trade?.id}:${id}`;
  const toggle = (id: string) => {
    if (!trade || !rs || !preOpen) return;
    setTickedOn(trade.id);
    const on = trade.entry_ticked.includes(id);
    setTip(on ? '' : tipKey(id));
    setPop(on ? '' : tipKey(id));
    // Build on the stored trade (a tap just before this one is kept), but only towards what you saw: already changed elsewhere stays.
    return run(() => patchTrade(trade.id, (t) => (t.entry_ticked.includes(id) === on ? toggleEntry(t, id, rs) : {})));
  };
  const doOpen = (override: boolean) => run(async () => {
    if (!trade || !rs) return;
    const d = { entry_price: entryOf(num(det.entry, 'Entry', true)!, fill), sl: num(det.sl, 'Stop loss', true)!, tp: num(det.tp, 'Take profit'), risk_pct: num(det.risk, 'Risk %'), lots: num(det.lots, 'Lots') };
    if (d.lots != null && d.lots <= 0) throw new Error('Lots must be above 0');
    // Challenge trades always get a dollar result: from lots (exact) or, failing that, R × risk %.
    if (account && d.lots == null && d.risk_pct == null) throw new Error('Enter Lots or Risk % for a challenge trade (used for its dollar result)');
    const ratio = rr(d.entry_price, d.sl, d.tp);
    const missing = missingEntry({ ...trade, entry_ticked: ratio != null && ratio < 2 ? trade.entry_ticked.filter((i) => i !== RR_RULE) : trade.entry_ticked }, rs);
    if (!pledges || !allTradesQ || !mt5Q) return; // still reading this device's copy
    const by = blockedEntry(pledges, trade, { missing, linked: !!mt5, trades: allTradesQ, mt5: mt5Q }, now());
    if (by) {
      setConfirmOverride(null);
      // Say which rule: a reward below 2:1 unticks the RR rule by itself, so the list above can look complete.
      throw new Error(flashPledge(by) + (by.doc.kind === 'rules' ? ` Not ticked: ${missing.map(ruleNo).join(', ')}${missing.includes(RR_RULE) && ratio != null && ratio < 2 ? ' (reward below 2:1)' : ''}.` : ''));
    }
    try {
      await patchTrade(trade.id, (t) => openTrade(t, d, rs, now(), { override }));
      setConfirmOverride(null);
    } catch (e) {
      if (!/not tradeable/.test((e as Error).message)) throw e;
      setConfirmOverride(missing);
    }
  });
  const doClose = () => run(async () => {
    if (!trade || !rs) return;
    if (!ex.reason) throw new Error('pick an exit reason');
    const exitPrice = num(ex.price, 'Exit price', true)!;
    const exit = {
      exit_price: exitPrice, closed_at: ex.orig && ex.time === toLocalInput(ex.orig) ? ex.orig : ex.time ? new Date(ex.time).toISOString() : now(),
      exit_reason: ex.reason, marks: ex.marks,
      pnl: num(ex.pnl, 'P&L'), notes: ex.notes.trim() || null, screenshot_url: ex.url.trim() || null,
    };
    await patchTrade(trade.id, (t) => {
      const closed = closeTrade(t, exit, rs);
      // Challenge trade without a typed P&L: fill it in (lots × price move, else R × risk % × balance before this trade).
      if (account && accountEval && closed.pnl == null) closed.pnl = autoPnl(closed, accountEval.balance);
      return closed;
    });
  });
  const doLog = () => run(async () => {
    if (!trade || !rs) return;
    await patchTrade(trade.id, (t) => {
      if (!needsMarks) return logTrade(t, now());
      // Re-apply the MT5 close with your exit-rule marks (closeTrade validates them and re-adds X5 if due).
      const reason = ex.reason || t.exit_reason;
      if (!reason) throw new Error('pick an exit reason');
      return logTrade(closeTrade(reopen(t, 'exit', rs), {
        exit_price: t.exit_price!, closed_at: t.closed_at!, exit_reason: reason, marks: ex.marks,
        pnl: t.pnl, notes: t.notes, screenshot_url: t.screenshot_url,
      }, rs), now());
    });
    setSelId(null);
    setLoggedAt(Date.now());
  });
  const stepBack = (to: 'entry' | 'exit') => run(async () => {
    if (!trade || !rs) return;
    if (to === 'exit') setEx(exitFrom(trade));
    await saveTrade(reopen(trade, to, rs));
    setExpanded(to === 'exit' ? 'exit' : 'details');
  });
  const reset = () => {
    setError('');
    setConfirmOverride(null);
    if (!trade) return setSetup({ mode: 'LIVE', pair: '', direction: 'long' });
    if (!armedReset) return setArmedReset(true); // delete needs a second click / Esc
    setArmedReset(false);
    void run(async () => {
      await deleteTrade(trade); // soft delete with an Undo window, then synced (and archived in Notion)
      setSelId(null);
    });
  };
  const markExit = (id: string, next: (m: ExitMark) => ExitMark) => {
    setTip(tipKey(id));
    const was = ex.marks[id] ?? 'na';
    setPop(was !== 'followed' && next(was) === 'followed' ? tipKey(id) : ''); // no stars for Broken or N/A
    setEx((x) => ({ ...x, marks: { ...x.marks, [id]: next(x.marks[id] ?? 'na') } }));
  };
  const pickReason = (reason: string) => setEx((x) => ({
    ...x, reason,
    price: x.price || (reason === 'SL hit' && trade?.sl != null ? String(trade.sl) : reason === 'TP hit' && trade?.tp != null ? String(trade.tp) : ''),
  }));

  const entryRules = rs ? (trade ? entryRulesFor(trade, rs) : enabledRules(rs, 'entry')) : [];
  const exitRules = rs ? enabledRules(rs, 'exit') : [];
  // MT5 closed this trade for you: exit rules still need your marks before it is logged.
  const needsMarks = !!mt5 && trade?.state === 'CLOSED' && trade.exit_ticked.length === 0
    && !trade.broken_rules.some((id) => id !== 'X5' && exitRules.some((r) => r.id === id));
  const exitMarks = (
    <ul className="rules">
      {exitRules.map((r, i) => {
        const m = ex.marks[r.id] ?? 'na';
        return (
          <li key={r.id} className={`xrule${tip === tipKey(r.id) ? ' tip-open' : ''}`}>
            <span className="rule-l"><kbd>{i + 1}</kbd> {r.label}</span>
            <RuleTip id={r.id} text={r.text} />
            <div className="tri" role="radiogroup" aria-label={r.label} aria-describedby={`tip-${r.id}`}>
              {(['followed', 'broken', 'na'] as const).map((v) => (
                <button key={v} role="radio" aria-checked={m === v} className={`t-${v}${v === 'followed' && pop === tipKey(r.id) ? ' pop' : ''}`} onClick={() => markExit(r.id, () => v)} onAnimationEnd={endPop}>
                  {v === 'followed' && pop === tipKey(r.id) && <Stars />}{v === 'followed' ? 'Followed' : v === 'broken' ? 'Broken' : 'N/A'}
                </button>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );

  // Keyboard: 1–9 and 0 (the tenth) tick rules, Enter advances, Esc cancels.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const el = e.target as Partial<HTMLElement>;
    const is = (sel: string) => typeof el.matches === 'function' && el.matches(sel); // target may be the window itself
    const typing = is('input, textarea, select, [contenteditable]');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) return void el.blur?.(); // Esc in a field only leaves the field: never arms/deletes the trade
      // Esc on a rule (its full-wording card is showing) only dismisses the card: leave the rule, never arm the delete.
      if (is('.rules button')) { setTip(''); return void el.blur?.(); }
      if (confirmOverride) setConfirmOverride(null);
      else if (win.document.querySelector('.tip-open .rule-tip')?.checkVisibility({ visibilityProperty: true })) setTip(''); // open on a touch screen: Esc closes it first
      else reset();
      return;
    }
    if (e.key === 'Enter') {
      if (is('button, a, textarea, [contenteditable]')) return; // let the focused control act
      e.preventDefault();
      const done = trade && ((step !== 'exit' && step !== 'log' && !preOpen) || (step === 'exit' && trade.state === 'CLOSED'));
      if (done) return; // a finished step shows only its Edit button
      if (step === 'setup') void start();
      else if (step === 'entry') setExpanded('details');
      else if (step === 'details') void doOpen(!!confirmOverride);
      else if (step === 'exit') void doClose();
      else if (step === 'log') void doLog();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || !/^[0-9]$/.test(e.key)) return;
    const i = (Number(e.key) + 9) % 10;
    const rule = entryRules.find((r) => ruleNo(r.id) === `E${i + 1}`); // by number, not place: an older checklist can lack one
    if (preOpen) { if (rule) void toggle(rule.id); }
    else if ((trade?.state === 'OPEN' || needsMarks) && exitRules[i]) markExit(exitRules[i].id, (m) => NEXT_MARK[m]);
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

  const dir = trade?.direction ?? setup.direction;
  const editable = !!trade && trade.state !== 'LOGGED';
  const backTo = (to: 'entry' | 'exit', what: string) => (
    <div className="stepback">
      <p className="hint">This step is done. Editing moves the trade back to it{to === 'entry' && trade?.state === 'CLOSED' ? ' and clears the exit' : ''}; the open time is kept.</p>
      <button className="btn btn-sm" onClick={() => void stepBack(to)}><Pencil className="icon" aria-hidden />Edit {what}</button>
    </div>
  );
  const marketLine = mode === 'LIVE' && (
    <p className="hint market">
      {quote ? <>Market {livePair} <strong className="num">{fmtPrice(quote.price)}</strong> · {ago(quote.fetched)} · for reference (stop orders can be anywhere)</> : `No market price for ${livePair} yet`}
    </p>
  );
  const ratio = det.entry && det.sl && det.tp ? rr(toNumber(det.entry), toNumber(det.sl), toNumber(det.tp)) : null;
  const missing = trade && rs ? missingEntry(trade, rs) : [];
  // Before you open: what a stop-out costs, against what the account can still lose. Warns, never blocks.
  const typed = (s: string) => { const n = toNumber(s); return s.trim() && Number.isFinite(n) ? n : null; };
  const riskCheck = (() => {
    if (!trade || !preOpen || !account || accountEval?.status !== 'ACTIVE') return null;
    const risk = riskDollars({ ...trade, entry_price: typed(det.entry), sl: typed(det.sl), lots: typed(det.lots), risk_pct: typed(det.risk) }, accountEval.balance);
    if (!risk) return null;
    const { risk: open, noStop } = openRisk(account, active, mt5Q ?? [], accountEval.balance, trade.id);
    const day = accountEval.dailyLeftToday ?? Infinity;
    const left = Math.max(0, Math.min(day, accountEval.buffer));
    return { risk, open, noStop, left, over: risk + open >= left, limit: day <= accountEval.buffer ? "today's loss limit" : 'the max drawdown' };
  })();

  return (
    <div className="ov">
      <h1 className="sr">Trade checklist</h1>
      <header className="ov-h">
        <a className="ov-brand" href="/dashboard" title="Performance dashboard"
          onClick={(e) => { e.preventDefault(); if (win !== window) win.close(); location.assign('/dashboard'); }}><LogoMark />TradeGate</a>
        {seal}
        <SyncPill />
        <div className="ov-actions">
          {/* From the pop-out: close it and send the main tab to the app. */}
          <button className="btn btn-sm" onClick={() => { if (win !== window) win.close(); location.assign('/'); }} title="Back to the TradeGate app">
            <ArrowLeft className="icon" aria-hidden />App
          </button>
          {pip && (
            <button className="btn btn-sm" onClick={pip.onClick} title={pip.label === 'Back' ? 'Return to the browser tab' : 'Pop out: floats above MT5'}>
              <PictureInPicture2 className="icon" aria-hidden />{pip.label}
            </button>
          )}
          <ThemeToggle compact />
          {trade ? (
            <button className={`btn btn-sm${armedReset ? ' btn-danger' : ''}`} onClick={reset} title="Delete this trade (Esc)">
              <Trash2 className="icon" aria-hidden />{armedReset ? 'Delete this trade?' : 'Delete'}
            </button>
          ) : (
            <button className="btn btn-sm" onClick={reset} title="Reset (Esc)"><RotateCcw className="icon" aria-hidden />Reset</button>
          )}
        </div>
      </header>

      <ConflictBanner />
      {promiseCard}
      {loggedAt > 0 && (
        <p className="undo-bar logged-flash" role="status" key={loggedAt}>
          <Check className="icon" strokeWidth={3} aria-hidden />Trade logged
        </p>
      )}

      <Strip trades={logged} mode={mode} />
      {account && accountEval && (
        <a className={`ov-prop ${accountEval.status.toLowerCase()}`} href={`/prop?c=${account.id}`} title="Open this challenge"
          onClick={(e) => { e.preventDefault(); if (win !== window) win.close(); location.assign(`/prop?c=${account.id}`); }}>
          <strong>{account.name}</strong>
          {accountEval.status === 'FAILED' ? <span className="bad">Failed: {accountEval.reason}</span> : <>
            <span>Buffer <b className={`num t-${band(accountEval.bufferPct)}`}>{money(Math.max(0, accountEval.buffer))}</b> ({Math.round(accountEval.bufferPct)}%)</span>
            {accountEval.dailyLeftToday != null && <span>Day left <b className="num">{money(Math.max(0, accountEval.dailyLeftToday))}</b></span>}
            {accountEval.targetPct != null && <span>Target <b className="num">{Math.round(accountEval.targetPct)}%</b></span>}
            {accountEval.status === 'PASSED' && <span className="ok">Passed</span>}
          </>}
        </a>
      )}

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

      {rs === null && <div className="banner warn">Rules not loaded. Connect to the internet once to cache them.</div>}

      {/* hidden until local trades load, so it never paints the empty form and then jumps to the open trade */}
      <main className="ov-b" hidden={allTradesQ === undefined || pledges === undefined}>
        {sec('setup', 'Pair / Mode', trade ? `${trade.pair} · ${trade.direction} · ${trade.mode}${account ? ` · ${account.name}` : ''}` : `${setupPair} · ${setup.direction} · ${setup.mode}${account ? ` · ${account.name}` : ''}`, !trade || editable, trade && !preOpen ? backTo('entry', 'setup') : (
          <>
            <Seg label="Pair" options={trade && !pairs.includes(trade.pair) ? [...pairs, trade.pair] : pairs} value={trade?.pair ?? setupPair} onPick={(pair) => patchSetup({ pair })} locked={(p) => !!lockedPair(p)} />
            <Seg label="Direction" options={['long', 'short'] as const} value={trade?.direction ?? setup.direction} onPick={(direction) => patchSetup({ direction })} />
            <Seg label="Mode" options={['LIVE', 'BACKTEST'] as const} value={mode} onPick={(m) => patchSetup({ mode: m, ...(m === 'BACKTEST' && trade ? { account_id: null } : {}) })} />
            {mode === 'LIVE' && accountNames.length > 1 && (
              <Seg label="Account" options={accountNames} value={account?.name ?? 'Personal'}
                onPick={(n) => patchSetup({ account_id: pickable.find((c) => c.name === n)?.id ?? null })} />
            )}
            {mode === 'LIVE' && !trade && following && mt5Login && challengesQ && (
              <p className="ov-mt5" role="status">From MT5 #{mt5Login}: {account ? account.name : 'personal account'}. Not right? Pick the account above.</p>
            )}
            {!trade && <button className="btn btn-primary go" onClick={start} disabled={!rs}>Start checklist <kbd>Enter</kbd></button>}
          </>
        ))}

        {sec('entry', 'Entry rules', trade ? (missing.length ? `${entryRules.length - missing.length}/${entryRules.length}` : <span className={`badge ok${tickedOn === trade.id ? ' just-met' : ''}`}><Check className="icon" aria-hidden />Tradeable</span>) : '', editable, !preOpen ? backTo('entry', 'entry rules') : (
          <ul className="rules">
            {entryRules.map((r) => {
              const on = !!trade?.entry_ticked.includes(r.id);
              return (
                <li key={r.id} className={tip === tipKey(r.id) ? 'tip-open' : undefined}>
                  <button role="checkbox" aria-checked={on} className={`rule${pop === tipKey(r.id) ? ' pop' : ''}`} onClick={() => toggle(r.id)} onAnimationEnd={endPop} aria-describedby={`tip-${r.id}`}>
                    <span className="box" aria-hidden><Check className="icon" strokeWidth={3} />{pop === tipKey(r.id) && <Stars />}</span>
                    <span className="rule-l">{ruleText(r, dir).label}</span>
                    <kbd>{ruleNo(r.id).slice(1)}</kbd>
                  </button>
                  <RuleTip id={r.id} text={ruleText(r, dir).text} />
                </li>
              );
            })}
          </ul>
        ))}

        {sec('details', 'Trade details', trade && !preOpen ? `${trade.entry_price} / SL ${trade.sl}${trade.tp != null ? ` / TP ${trade.tp}` : ''}` : '', editable, !preOpen ? backTo('entry', 'details') : (
          <>
            {mt5 && <p className="ov-mt5" role="status">MT5 position #{mt5.position_id} · {mt5.lots} lots at {mt5.open_price}{mt5.sl == null ? ' · add the SL you used' : ''}</p>}
            {fill && <p className="ov-mt5" role="status">MT5 filled this at <strong className="num">{fill.open_price}</strong> ({fill.lots} lots). {!det.entry.trim() || entryOf(toNumber(det.entry), fill) === fill.open_price ? 'That exact price is saved as your entry.' : 'Your entry is far from it: check the price.'}</p>}
            {marketLine}
            <div className="grid2">
              <Field label="Entry" value={det.entry} onChange={(entry) => setDet({ ...det, entry })} inputRef={entryInput} />
              <Field label="Stop loss" value={det.sl} onChange={(sl) => setDet({ ...det, sl })} />
              <Field label="Take profit (optional)" value={det.tp} onChange={(tp) => setDet({ ...det, tp })} />
              <Field label="Risk %" value={det.risk} onChange={(risk) => setDet({ ...det, risk })} />
              {account && <Field label="Lots" value={det.lots} onChange={(lots) => setDet({ ...det, lots })} />}
            </div>
            <p className={`hint${ratio != null && ratio < 2 ? ' bad' : ''}`}>
              RR {ratio != null && Number.isFinite(ratio) ? `${ratio.toFixed(2)} : 1` : '–'}{ratio != null && ratio < 2 ? ` (below 2:1, so ${ruleNo(RR_RULE)} counts as broken)` : ''}
            </p>
            {riskCheck && (riskCheck.over
              ? <p className="banner err" role="alert">Too much risk: a stop-out costs {money(riskCheck.risk)}{riskCheck.open > 0 && ` plus ${money(riskCheck.open)} on open trades`}, but only {money(riskCheck.left)} is left before {riskCheck.limit}. It would fail {account!.name}.</p>
              : <p className="hint">Risk <strong className="num">{money(riskCheck.risk)}</strong>{riskCheck.open > 0 && ` + ${money(riskCheck.open)} open`} · <span className="num">{money(riskCheck.left)}</span> left before {riskCheck.limit}</p>)}
            {riskCheck && riskCheck.noStop > 0 && <p className="banner warn" role="note">{riskCheck.noStop} open MT5 trade{riskCheck.noStop > 1 ? 's have' : ' has'} no stop loss, so its risk is not counted here.</p>}
            {trade && <TagPicker value={trade} onChange={setTags} />}
            {confirmOverride ? (
              <div className="override" role="alertdialog" aria-label="Override confirmation">
                <p><ShieldAlert className="icon" aria-hidden /> <strong>Not tradeable.</strong> Taking it logs a violation of:</p>
                <ul>{confirmOverride.map((id) => <li key={id}>{ruleNo(id)}: {ruleText(rs!.rules.find((r) => r.id === id)!, dir).label}</li>)}</ul>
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

        {sec('exit', 'Exit rules', trade?.state === 'CLOSED' ? `${trade.exit_reason ?? 'closed in MT5'} · ${fmtR(trade.result_r)}` : '', trade?.state === 'OPEN' || trade?.state === 'CLOSED', trade?.state === 'CLOSED' ? backTo('exit', 'exit') : (
          <>
            {mt5?.closed_at && <p className="ov-mt5" role="status">Closed in MT5 at <strong className="num">{mt5.close_price}</strong>{mt5.profit != null && <> · <strong className="num">{money(mt5.profit, true)}</strong> net</>}. Exit filled in: mark the exit rules and close.</p>}
            {marketLine}
            {exitMarks}
            <p className="hint">X5 is marked Broken automatically if the trade was held past Friday 22:00 UTC.</p>
            <Seg label="Exit reason" options={EXIT_REASONS} value={ex.reason} onPick={pickReason} />
            <div className="grid2">
              <Field label="Exit price" value={ex.price} onChange={(price) => setEx({ ...ex, price })} />
              <Field label={account ? 'P&L (auto if empty)' : 'P&L (optional)'} value={ex.pnl} onChange={(pnl) => setEx({ ...ex, pnl })} />
            </div>
            {account && accountEval && trade?.entry_price != null && trade.sl != null && ex.price !== '' && !ex.pnl && (() => {
              const exit = toNumber(ex.price);
              const est = Number.isFinite(exit) ? autoPnl({ ...trade, exit_price: exit, result_r: (exit - trade.entry_price) / (trade.entry_price - trade.sl) }, accountEval.balance) : null;
              return est != null && <p className="hint">Auto P&L <strong className={`num ${est >= 0 ? 'ok' : 'bad'}`}>{money(est, true)}</strong> ({trade.lots != null ? `${trade.lots} lots × price move` : `R × ${trade.risk_pct}% of ${money(accountEval.balance)}`})</p>;
            })()}
            <label className="field">
              <span>Exit time <small className="muted">(empty = now)</small></span>
              <input type="datetime-local" value={ex.time}
                min={trade?.opened_at ? toLocalInput(trade.opened_at) : undefined}
                onChange={(e) => setEx({ ...ex, time: e.target.value })} />
            </label>
            <div className="field"><span>Notes</span><RichText label="Notes" rows={2} value={ex.notes} onChange={(notes) => setEx({ ...ex, notes })} placeholder="Why you took it, how it went…" /></div>
            <FixEnglish value={ex.notes} onChange={(notes) => setEx({ ...ex, notes })} />
            <Field label="Screenshot URL" value={ex.url} onChange={(url) => setEx({ ...ex, url })} type="url" />
            <button className="btn btn-primary go" onClick={doClose}>Close trade <kbd>Enter</kbd></button>
          </>
        ))}

        {sec('log', 'Log', '', trade?.state === 'CLOSED', trade && (
          <>
            {needsMarks && <>
              <p className="ov-mt5" role="status">Closed in MT5 at <strong className="num">{trade.exit_price}</strong>{trade.pnl != null && <> · <strong className="num">{money(trade.pnl, true)}</strong> net</>}. Mark the exit rules, then log.</p>
              {exitMarks}
              {!trade.exit_reason && <Seg label="Exit reason" options={EXIT_REASONS} value={ex.reason} onPick={(reason) => setEx((x) => ({ ...x, reason }))} />}
            </>}
            <p className="result">
              <span className={(trade.result_r ?? 0) >= 0 ? 'ok' : 'bad'}>{fmtR(trade.result_r)}</span>
              {isViolation(trade)
                ? <span className="bad"> · Violation: {trade.broken_rules.map(ruleNo).join(', ')}</span>
                : <span className="ok"> · Rules followed</span>}
            </p>
            <TagPicker value={trade} onChange={setTags} mistakes />
            <button className="btn btn-primary go" onClick={doLog}>Log trade <kbd>Enter</kbd></button>
          </>
        ))}

        {error && <p className="banner err" role="alert">{error}</p>}
      </main>
      <UndoBar />
    </div>
  );
}

function Strip({ trades, mode }: { trades: Trade[]; mode: Mode }) {
  const current = useMemo(() => blocks(trades).at(-1), [trades]); // sorts + summarizes every block: once per change
  const items = current?.trades ?? [];
  const n = current?.number ?? 1;
  const viol = items.filter(isViolation).length;
  return (
    <div className="strip" aria-label={`${mode} sample block ${n}: ${items.length} of 20 trades, ${viol} violations`}>
      <SampleBoxes trades={items} />
      <span className="muted">{mode} · Block {n} · {items.length}/20{viol ? ` · ${viol} violation${viol > 1 ? 's' : ''}` : ''}</span>
    </div>
  );
}

/** Eight stars, one every 45°, flying out once (overlay.css). */
const Stars = () => <>{[0, 1, 2, 3, 4, 5, 6, 7].map((n) => <i key={n} className="star" aria-hidden style={{ rotate: `${n * 45}deg` }} />)}</>;

/** The rule's full original wording, shown as a card on hover / keyboard focus, or under the rule you tap on a touch screen (CSS in overlay.css). */
function RuleTip({ id, text }: { id: string; text: string }) {
  return <span className="rule-tip" role="tooltip" id={`tip-${id}`}><span className="rule-tip-h">{ruleNo(id)} · full rule</span>{text}</span>;
}
