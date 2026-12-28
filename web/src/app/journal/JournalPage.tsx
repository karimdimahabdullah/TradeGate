import { CLEARED_BEFORE, RESTORE_DAYS } from '../../shared/settings';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, BookOpenText, Check, FileDown, ImagePlus, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import { db } from '../../lib/db';
import { fmtR } from '../../lib/format';
import { addScreenshot, useImageUrl } from '../../lib/images';
import { useLive } from '../../lib/live';
import { parseBlocks, toggleBullets, toggleMark, type Span } from '../../lib/richtext';
import { usePairs } from '../../lib/settings';
import { saveWeek } from '../../lib/sync';
import { downloadWeekPdf } from '../../lib/weekpdf';
import { isViolation, type Trade } from '../../lib/trade';
import {
  defaultWeekStart, fmtShotDate, imageIdsOf, weekSunday, newWeek, nextWeekStart, scenarioName, syncPairs, syncReviews, tradesInWeek, weekLabel, weekStartOf, type Scenario, type Section, type Week, type WeekDoc,
} from '../../shared/journal';
import { useBackCloses } from '../controls';
import { Placeholder, Shell } from '../Shell';
import '../trades.css'; // .deleted list, shared with the trades page
import './journal.css';

const TOUCH = matchMedia('(pointer: coarse)').matches; // phone: no Ctrl+V or drag-and-drop
// A file dropped just beside a screenshot box must not make the browser open it and leave the journal.
for (const t of ['dragover', 'drop']) window.addEventListener(t, (e) => { if ((e as globalThis.DragEvent).dataTransfer?.types.includes('Files')) e.preventDefault(); });
const selectedFromUrl = () => new URLSearchParams(location.search).get('week');
const editingFromUrl = () => new URLSearchParams(location.search).has('edit');

export function JournalPage() {
  const weeks = useLive(() => db.weeks.filter((w) => !w.deleted_at).toArray().then((a) => a.sort((x, y) => y.week_start.localeCompare(x.week_start))), []);
  const trades = useLive(() => db.trades.toArray(), []) ?? [];
  // Deleted weeks stay restorable for RESTORE_DAYS (the server purges them after that), as Settings promises.
  const deleted = useLive(() => db.weeks.filter((w) => !!w.deleted_at && w.deleted_at >= CLEARED_BEFORE && Date.now() - Date.parse(w.deleted_at) < RESTORE_DAYS * 86_400_000).toArray(), []) ?? [];
  const pairs = usePairs();
  const [selId, setSelId] = useState<string | null>(selectedFromUrl);
  const [editing, setEditing] = useState(editingFromUrl); // an opened week shows as a finished page; Edit opens the form
  const [picking, setPicking] = useState(false);
  const week = weeks?.find((w) => w.id === selId);

  // Opening a week adds a history entry, so the phone's Back button returns to the cards.
  useEffect(() => {
    const onPop = () => { setSelId(selectedFromUrl()); setEditing(editingFromUrl()); };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);
  const open = (id: string, edit = false, fromReader = false) => {
    history.pushState({ week: id, fromReader }, '', `/journal?week=${id}${edit ? '&edit=1' : ''}`);
    setSelId(id);
    setEditing(edit);
  };
  // Save & close returns to the week's finished page: the form's own history entry is dropped when it was opened from that
  // page (else the back arrow would land on the same week again); a new week's form becomes its finished page.
  const doneEditing = (id: string) => {
    if (history.state?.fromReader) history.back(); // popstate → finished page
    else { history.replaceState({ week: id }, '', `/journal?week=${id}`); setEditing(false); }
  };
  const close = () => {
    if (history.state?.week) history.back();
    else { history.replaceState(null, '', '/journal'); setSelId(null); }
  };

  const create = async (start: string) => {
    // Number and principles continue from the week just before the picked one (weeks is sorted newest first); a week
    // earlier than all others starts at 1 and still carries the latest principles forward.
    const before = weeks?.find((w) => w.week_start < start);
    const fresh = newWeek({ id: crypto.randomUUID(), weekStart: start, pairs, now: new Date().toISOString(), prev: before ?? weeks?.[0] });
    const w = await saveWeek(before ? fresh : { ...fresh, number: 1 });
    setPicking(false);
    open(w.id, true); // a new week starts in the form
  };

  if (week && editing) return (
    <Shell title="Weekly journal" subtitle="Sunday analysis and scenarios · Saturday review and conclusion">
      <WeekEditor key={week.id} stored={week} trades={trades} weeks={weeks!} pairs={pairs} onClose={() => doneEditing(week.id)} />
    </Shell>
  );
  if (week) return (
    <Shell title="Weekly journal" subtitle="Your finished week, as one page.">
      <WeekReader week={week} trades={trades} onEdit={() => open(week.id, true, true)} onClose={close} />
    </Shell>
  );
  return (
    <Shell title="Weekly journal" subtitle="Your saved weeks. Open one to complete or edit it."
      actions={<button className="btn btn-primary" onClick={() => setPicking(true)}><Plus className="icon" aria-hidden />New journal</button>}>
      {picking && weeks && <NewJournal suggested={nextWeekStart(weeks, new Date())} taken={weeks.map((w) => w.week_start)}
        onCreate={(s) => void create(s)} onCancel={() => setPicking(false)} />}
      {weeks && weeks.length === 0 ? (
        <Placeholder icon={BookOpenText} title="No journal weeks yet" text="Start a week to write your analysis and scenarios. Your principles carry forward to every new week." />
      ) : weeks && (
        <div className="week-cards">
          {weeks.map((w) => <WeekCard key={w.id} week={w} trades={trades} onOpen={() => open(w.id)} />)}
        </div>
      )}
      {deleted.length > 0 && (
        <section className="card panel" style={{ marginTop: 16 }} aria-labelledby="wdel-h">
          <h2 id="wdel-h">Recently deleted</h2>
          <p className="muted">Restore within {RESTORE_DAYS} days, then deleted weeks are removed for good.</p>
          <ul className="deleted">
            {deleted.map((w) => (
              <li key={w.id}>
                <span>{weekLabel(w)}</span>
                <span className="muted">deleted {new Date(w.deleted_at!).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                <button className="btn btn-sm" disabled={weeks?.some((x) => x.week_start === w.week_start)} title={weeks?.some((x) => x.week_start === w.week_start) ? 'Another journal now covers that week' : undefined}
                  onClick={() => void saveWeek({ ...w, deleted_at: null })}><RotateCcw className="icon" aria-hidden />Restore</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Shell>
  );
}

/** Picks the new journal's week (any day of it; stored as that week's Monday). Defaults to the week after the latest journal. */
function NewJournal({ suggested, taken, onCreate, onCancel }: { suggested: string; taken: string[]; onCreate: (start: string) => void; onCancel: () => void }) {
  const [day, setDay] = useState(weekSunday(suggested)); // shown as the week's Sunday
  const start = day && day.slice(0, 4) >= '2000' ? weekStartOf(day) : '';
  const dup = taken.includes(start);
  return (
    <form className="card panel new-journal" onSubmit={(e) => { e.preventDefault(); if (start && !dup) onCreate(start); }}>
      <label className="field">
        <span>Week of</span>
        <input type="date" value={day} required onChange={(e) => setDay(e.target.value)} />
      </label>
      <p className={dup ? 'form-msg bad' : 'muted'} role="status">
        {!start ? 'Pick a day.' : dup ? 'You already have a journal for this week: open its card instead.' : weekLabel({ number: 0, week_start: start }).split(' · ')[1]}
      </p>
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={!start || dup}><Plus className="icon" aria-hidden />Create journal</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** A saved week: number, dates, month, and one of its screenshots (picked at random, stable per week) as the thumbnail. */
function WeekCard({ week, trades, onOpen }: { week: Week; trades: Trade[]; onOpen: () => void }) {
  const ids = imageIdsOf(week.doc);
  const thumb = ids.length ? ids[hash(week.id) % ids.length] : undefined;
  const url = useImageUrl(thumb ?? '');
  const [busy, setBusy] = useState(false);
  const range = weekLabel(week).split(' · ')[1];
  const month = new Date(`${week.week_start}T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const pdf = async () => {
    setBusy(true);
    try { await downloadWeekPdf(week, trades); } finally { setBusy(false); }
  };
  return (
    <article className="card week-card">
      <button className="week-card-open" onClick={onOpen} aria-label={`Open week ${week.number}, ${range}`}>
        {thumb && url ? <img src={url} alt="" loading="lazy" /> : <span className="week-card-ph" aria-hidden><BookOpenText className="icon" /></span>}
        <span className="week-card-t">
          <strong>Week {week.number}</strong>
          <span>{range}</span>
          <span className="muted">{month}</span>
        </span>
      </button>
      <button className="btn btn-sm week-card-pdf" onClick={() => void pdf()} disabled={busy} aria-label={`Download week ${week.number} as PDF`}>
        <FileDown className="icon" aria-hidden />{busy ? '…' : 'PDF'}
      </button>
    </article>
  );
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A saved week as one readable page (same order as the PDF, without the trades list); empty parts are left out. Edit opens the form. */
function WeekReader({ week, trades, onEdit, onClose }: { week: Week; trades: Trade[]; onEdit: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const { analysis: a, review: r } = week.doc;
  const caps = week.doc.captions ?? {};
  const has = (sec: Section) => !!(sec.text.trim() || sec.images.length);
  const pairsA = a.pairs.filter((p) => has(p.weekly) || has(p.daily) || p.scenarios.some(has));
  const pairsR = r.pairs.filter((p) => has(p.h4));
  // The week's trades are left out of this page (user, 2026-12-15); their write-ups stay in the form and the PDF.
  const empty = !a.intro.trim() && !pairsA.length && !a.reflection.trim() && !pairsR.length && !r.conclusion.trim();
  const pdf = async () => { setBusy(true); try { await downloadWeekPdf(week, trades); } finally { setBusy(false); } };
  const Shots = ({ ids }: { ids: string[] }) => <>{ids.map((id) => <ReadShot key={id} id={id} caption={caps[id] ?? ''} />)}</>;
  const Part = ({ title, sec }: { title: string; sec: Section }) => (has(sec) ? (
    <section className="read-part"><h4>{title}</h4><Shots ids={sec.images} />{sec.text.trim() && <Formatted text={sec.text} />}</section>
  ) : null);
  return (
    <Captions.Provider value={{ get: (id, f = 'captions') => week.doc[f]?.[id] ?? '', set: () => {} }}>
    <article className="week-read">
      <header className="week-h card">
        <button className="btn btn-icon" onClick={onClose} aria-label="All weeks" title="Back to all weeks"><ArrowLeft className="icon" aria-hidden /></button>
        <div className="week-title">
          <strong className="week-num">Week {week.number}</strong>
          <span className="muted">{weekLabel(week).split(' · ')[1]}</span>
        </div>
        <button className="btn btn-sm btn-primary" onClick={onEdit}><Pencil className="icon" aria-hidden />Edit</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => void pdf()}><FileDown className="icon" aria-hidden />{busy ? 'Building PDF…' : 'Download PDF'}</button>
      </header>
      {empty ? (
        <p className="card read-empty">Nothing written for this week yet. Press <strong>Edit</strong> to start your analysis.</p>
      ) : (
        <div className="card read-doc">
          {(a.intro.trim() || pairsA.length > 0 || a.reflection.trim()) && <h2>Sunday · Analysis &amp; scenarios</h2>}
          {a.intro.trim() && <section className="read-part"><h3>Principles &amp; context</h3><Formatted text={a.intro} /></section>}
          {pairsA.map((p) => (
            <section key={p.pair} className="read-pair">
              <h3>{p.pair}</h3>
              <Part title="Weekly chart" sec={p.weekly} />
              <Part title="Daily chart" sec={p.daily} />
              {p.scenarios.map((sc) => <Part key={sc.id} title={`${sc.name} (${sc.direction})`} sec={sc} />)}
            </section>
          ))}
          {a.reflection.trim() && <section className="read-part"><h3>Reflection</h3><Formatted text={a.reflection} /></section>}
          {(pairsR.length > 0 || r.conclusion.trim()) && <h2>Saturday · Review &amp; conclusion</h2>}
          {pairsR.map((p) => <Part key={p.pair} title={`${p.pair} 4hr review`} sec={p.h4} />)}
          {r.conclusion.trim() && <section className="read-part"><h3>Conclusion</h3><Formatted text={r.conclusion} /></section>}
        </div>
      )}
    </article>
    </Captions.Provider>
  );
}

function ReadShot({ id, caption }: { id: string; caption: string }) {
  const url = useImageUrl(id);
  const [open, setOpen] = useState(false);
  return (
    <figure className="read-shot">
      <ShotHead id={id} />
      <button className="thumb-img" onClick={() => setOpen(true)} aria-label="Open screenshot full size"><img src={url} alt="" loading="lazy" /></button>
      {caption.trim() && <figcaption><Formatted text={caption} /></figcaption>}
      {open && <Lightbox id={id} title="Screenshot" onClose={() => setOpen(false)} />}
    </figure>
  );
}

type Tab = 'analysis' | 'review';

// Each screenshot's description, wherever the screenshot sits in the week (weekly/daily chart, scenario, 4hr review,
// pre-entry / post-trade). Provided by WeekEditor so every Thumb reads and writes the week's `captions` map.
// Also each screenshot's title and the date you took it (same map shape, keyed by field).
type ShotField = 'captions' | 'titles' | 'shotDates';
const Captions = createContext<{ get: (id: string, f?: ShotField) => string; set: (id: string, text: string, f?: ShotField) => void }>({ get: () => '', set: () => {} });

/** Title and date line shown above a screenshot (reader and full-size view); nothing when both are empty. */
function ShotHead({ id }: { id: string }) {
  const c = useContext(Captions);
  const title = c.get(id, 'titles').trim();
  const date = fmtShotDate(c.get(id, 'shotDates'));
  if (!title && !date) return null;
  return <div className="shot-head">{title && <strong className="shot-title">{title}</strong>}{date && <span className="shot-date muted">{date}</span>}</div>;
}

function WeekEditor({ stored, trades, weeks, pairs, onClose }: { stored: Week; trades: Trade[]; weeks: Week[]; pairs: string[]; onClose: () => void }) {
  const [draft, setDraft] = useState(stored);
  const [tab, setTab] = useState<Tab>(() => (new Date().getUTCDay() === 0 ? 'analysis' : 'review'));
  const [status, setStatus] = useState<'saved' | 'saving'>('saved');
  const [armDelete, setArmDelete] = useState(false);
  useEffect(() => { if (!armDelete) return; const t = setTimeout(() => setArmDelete(false), 3000); return () => clearTimeout(t); }, [armDelete]); // disarm like the other two-step deletes
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(draft);
  latest.current = draft;

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    const snap = latest.current;
    await saveWeek(snap);
    // Typing during the save changed latest: stay dirty so the re-armed timer (or unmount) saves that too.
    if (latest.current !== snap) return;
    dirty.current = false;
    setStatus('saved');
  }, []);

  // Changes from other devices replace the draft only when nothing is being typed here.
  useEffect(() => { if (!dirty.current) setDraft(stored); }, [stored]);
  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && void flush();
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); void flush(); };
  }, [flush]);

  // This week and later ones follow the pairs in Settings; past weeks keep the pairs they had. Applied to what is shown
  // and to every edit, so just opening a week saves nothing.
  const withPairs = (w: Week) => (w.week_start >= defaultWeekStart(new Date()) ? syncPairs(w.doc, pairs) : w.doc);
  const update = (fn: (doc: WeekDoc) => WeekDoc, meta: Partial<Week> = {}) => {
    setDraft((w) => ({ ...w, ...meta, doc: fn(withPairs(w)) }));
    dirty.current = true;
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };

  // Every trade taken this week gets a review slot (existing write-ups are never removed).
  const weekTrades = tradesInWeek(trades, draft.week_start);
  const ids = weekTrades.map((t) => t.id).join(',');
  useEffect(() => {
    const missing = weekTrades.some((t) => !latest.current.doc.review.trades.some((r) => r.tradeId === t.id));
    if (missing) update((d) => syncReviews(d, weekTrades.map((t) => t.id)));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const [pdfBusy, setPdfBusy] = useState(false);
  const pdf = async () => {
    setPdfBusy(true);
    try {
      await flush();
      await downloadWeekPdf(latest.current, trades);
    } finally {
      setPdfBusy(false);
    }
  };

  const remove = async () => {
    if (!armDelete) return setArmDelete(true);
    clearTimeout(timer.current);
    dirty.current = false; // the unmount flush must not re-save the week without deleted_at
    await saveWeek({ ...latest.current, deleted_at: new Date().toISOString() });
    onClose();
  };
  const saveAndClose = async () => { await flush(); onClose(); };
  // Moving the week to another date: any day of it (shown as its Sunday), stored as its Monday; refused if another journal has that week.
  const [dateMsg, setDateMsg] = useState('');
  // The field keeps what is being typed; the move happens on blur / Enter, so half-typed years never save.
  const [day, setDay] = useState(weekSunday(draft.week_start));
  useEffect(() => setDay(weekSunday(draft.week_start)), [draft.week_start]);
  const moveTo = (value: string) => {
    if (!value || value.slice(0, 4) < '2000') { setDay(weekSunday(draft.week_start)); return; }
    const start = weekStartOf(value);
    if (start === draft.week_start) { setDay(weekSunday(start)); return; }
    if (weeks.some((w) => w.id !== draft.id && w.week_start === start)) { setDay(weekSunday(draft.week_start)); return setDateMsg('Another journal already covers that week.'); }
    setDateMsg('');
    // Review slots of the old week's trades go unless you wrote something in them (or the trade is also in the new week).
    const keep = new Set(tradesInWeek(trades, start).map((t) => t.id));
    update((d) => ({
      ...d,
      review: { ...d.review, trades: d.review.trades.filter((x) => keep.has(x.tradeId) || x.text.trim() || x.scenarioId || x.preImages.length || x.postImages.length) },
    }), { week_start: start });
  };

  const { analysis: a, review: r } = withPairs(draft);
  const setPair = (i: number, fn: (p: WeekDoc['analysis']['pairs'][number]) => WeekDoc['analysis']['pairs'][number]) =>
    update((d) => ({ ...d, analysis: { ...d.analysis, pairs: d.analysis.pairs.map((p, j) => (j === i ? fn(p) : p)) } }));
  const scenarios = a.pairs.flatMap((p) => p.scenarios.map((s) => ({ ...s, pair: p.pair })));

  return (
    <Captions.Provider value={{
      get: (id, f = 'captions') => draft.doc[f]?.[id] ?? '',
      set: (id, text, f = 'captions') => update((d) => ({ ...d, [f]: { ...d[f], [id]: text } })),
    }}>
    <article className="week">
      <header className="week-h card">
        <button className="btn btn-icon" onClick={() => void saveAndClose()} aria-label="Back to the finished page" title="Save and go back"><ArrowLeft className="icon" aria-hidden /></button>
        <div className="week-title">
          <label className="week-num">Week <input type="number" min={1} value={draft.number} aria-label="Week number"
            onChange={(e) => update((d) => d, { number: Math.max(1, Number(e.target.value) || 1) })} /></label>
          <span className="muted">{weekLabel(draft).split(' · ')[1]}</span>
          <label className="week-date">
            <span className="sr">Week of</span>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} onBlur={() => moveTo(day)}
              onKeyDown={(e) => e.key === 'Enter' && moveTo(day)} />
          </label>
          {dateMsg && <span className="form-msg bad" role="alert">{dateMsg}</span>}
        </div>
        <span className={`badge ${status === 'saved' ? 'ok' : ''}`} role="status">{status === 'saved' ? 'Saved' : 'Saving…'}</span>
        <button className="btn btn-sm btn-primary" onClick={() => void saveAndClose()}><Check className="icon" aria-hidden />Save &amp; close</button>
        <button className="btn btn-sm" disabled={pdfBusy} onClick={() => void pdf()}>
          <FileDown className="icon" aria-hidden />{pdfBusy ? 'Building PDF…' : 'Download PDF'}
        </button>
        <button className={`btn btn-sm ${armDelete ? 'btn-danger' : ''}`} onClick={() => void remove()}>
          <Trash2 className="icon" aria-hidden />{armDelete ? 'Confirm delete week' : 'Delete'}
        </button>
      </header>

      <div className="tabs-row" role="tablist" aria-label="Journal part">
        <button role="tab" aria-selected={tab === 'analysis'} onClick={() => setTab('analysis')}>Sunday · Analysis & scenarios</button>
        <button role="tab" aria-selected={tab === 'review'} onClick={() => setTab('review')}>Saturday · Review & conclusion</button>
      </div>

      {tab === 'analysis' ? (
        <div className="stack" role="tabpanel">
          <Card title="Chart analysis and trade scenarios for the week" sub="Your principles and context. Carried forward from last week; edit as your approach evolves.">
            <AutoText label="Principles & context" value={a.intro} onChange={(v) => update((d) => ({ ...d, analysis: { ...d.analysis, intro: v } }))} rows={5} />
          </Card>
          {a.pairs.map((p, i) => (
            <Card key={p.pair} title={p.pair}>
              <Shots title={`${p.pair} weekly chart`} section={p.weekly} weekId={draft.id} onChange={(s) => setPair(i, (x) => ({ ...x, weekly: s }))} />
              <Shots title={`${p.pair} daily chart`} section={p.daily} weekId={draft.id} onChange={(s) => setPair(i, (x) => ({ ...x, daily: s }))} />
              <h3 className="sub-h">4hr scenarios</h3>
              {p.scenarios.length === 0 && <p className="muted">No scenarios yet. Add the buy and sell scenarios you will consider this week.</p>}
              {p.scenarios.map((s, k) => (
                <ScenarioCard key={s.id} s={s} weekId={draft.id}
                  onChange={(next) => setPair(i, (x) => ({ ...x, scenarios: x.scenarios.map((y, j) => (j === k ? next : y)) }))}
                  onRemove={() => setPair(i, (x) => ({ ...x, scenarios: x.scenarios.filter((_, j) => j !== k) }))} />
              ))}
              <div className="row">
                {(['buy', 'sell'] as const).map((dir) => (
                  <button key={dir} className="btn btn-sm" onClick={() => setPair(i, (x) => ({
                    ...x, scenarios: [...x.scenarios, { id: crypto.randomUUID(), name: scenarioName(p.pair, dir, x.scenarios), direction: dir, text: '', images: [] }],
                  }))}>
                    <Plus className="icon" aria-hidden />{dir === 'buy' ? 'Buy' : 'Sell'} scenario
                  </button>
                ))}
              </div>
            </Card>
          ))}
          <Card title="Reflection">
            <AutoText label="Reflection" value={a.reflection} onChange={(v) => update((d) => ({ ...d, analysis: { ...d.analysis, reflection: v } }))} rows={4} />
          </Card>
        </div>
      ) : (
        <div className="stack" role="tabpanel">
          {r.pairs.map((p, i) => (
            <Card key={p.pair} title={`${p.pair} 4hr chart review`} sub="Where valid pullbacks formed (or didn't) during the week, point by point.">
              <Shots title={`${p.pair} 4hr review`} section={p.h4} weekId={draft.id}
                onChange={(s) => update((d) => ({ ...d, review: { ...d.review, pairs: d.review.pairs.map((x, j) => (j === i ? { ...x, h4: s } : x)) } }))} />
            </Card>
          ))}
          <Card title="Trades this week" sub="Every LIVE trade you opened this week. Link it to the scenario it came from and add pre-entry and post-trade screenshots.">
            {r.trades.length === 0 && <p className="muted">No trades opened this week yet.</p>}
            {groupByDay(r.trades, trades).map(([day, items]) => (
              <section key={day} className="day">
                <h3 className="sub-h">{day}</h3>
                {items.map(({ review, trade, index }) => (
                  <TradeReviewCard key={review.tradeId} trade={trade} review={review} scenarios={scenarios} weekId={draft.id}
                    onChange={(next) => update((d) => ({ ...d, review: { ...d.review, trades: d.review.trades.map((x, j) => (j === index ? next : x)) } }))} />
                ))}
              </section>
            ))}
          </Card>
          <Card title="Conclusion">
            <AutoText label="Conclusion" value={r.conclusion} onChange={(v) => update((d) => ({ ...d, review: { ...d.review, conclusion: v } }))} rows={4} />
          </Card>
        </div>
      )}
    </article>
    </Captions.Provider>
  );
}

function groupByDay(reviews: WeekDoc['review']['trades'], trades: Trade[]) {
  const groups = new Map<string, { review: WeekDoc['review']['trades'][number]; trade?: Trade; index: number }[]>();
  reviews.forEach((review, index) => {
    const trade = trades.find((t) => t.id === review.tradeId);
    const day = trade?.opened_at
      ? new Date(trade.opened_at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
      : 'Trade no longer in the log';
    groups.set(day, [...(groups.get(day) ?? []), { review, trade, index }]);
  });
  return [...groups];
}

function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="card panel jcard">
      <h2>{title}</h2>
      {sub && <p className="muted">{sub}</p>}
      <div className="jcard-b">{children}</div>
    </section>
  );
}

/** Journal text: formatted view (bold, italic, lists) until clicked; then the editor with a B / I / list toolbar. */
function AutoText({ label, value, onChange, rows = 3, placeholder = 'Write here…' }: { label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  const [editing, setEditing] = useState(!value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    if (editing && focusNext.current) { ref.current?.focus(); focusNext.current = false; }
  }, [editing]);
  const startEditing = () => { focusNext.current = true; setEditing(true); };
  const apply = (fn: (v: string, s: number, e: number) => { value: string; start: number; end: number }) => {
    const el = ref.current!;
    const r = fn(el.value, el.selectionStart, el.selectionEnd);
    onChange(r.value);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(r.start, r.end); });
  };
  const tool = (lbl: string, title: string, fn: Parameters<typeof apply>[0], cls = '') => (
    <button type="button" className={`rich-btn ${cls}`} title={title} aria-label={title}
      onMouseDown={(e) => e.preventDefault() /* keep the textarea focused */} onClick={() => apply(fn)}>{lbl}</button>
  );

  if (!editing && value) {
    return (
      <div className="field jtext">
        <span className="sr">{label}</span>
        <div className="rich-view" role="button" tabIndex={0} aria-label={`${label}: click to edit`}
          onClick={startEditing} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditing())}>
          <Formatted text={value} />
        </div>
      </div>
    );
  }
  return (
    // Back to the formatted view only when focus leaves the whole box, so Shift+Tab can reach the B / I / list buttons.
    <label className="field jtext" onBlur={(e) => value && !e.currentTarget.contains(e.relatedTarget as Node | null) && setEditing(false)}>
      <span className="sr">{label}</span>
      <div className="rich-bar" role="toolbar" aria-label={`Format ${label}`}>
        {tool('B', 'Bold (Ctrl+B)', (v, s, e) => toggleMark(v, s, e, '**'), 'b')}
        {tool('I', 'Italic (Ctrl+I)', (v, s, e) => toggleMark(v, s, e, '*'), 'i')}
        {tool('•', 'Bullet list', toggleBullets)}
        <span className="rich-hint">**bold** · *italic* · - list</span>
      </div>
      <textarea ref={ref} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (!(e.ctrlKey || e.metaKey)) return;
          const k = e.key.toLowerCase();
          if (k === 'b' || k === 'i') { e.preventDefault(); apply((v, s, en) => toggleMark(v, s, en, k === 'b' ? '**' : '*')); }
        }} />
    </label>
  );
}

function Spans({ spans }: { spans: Span[] }) {
  return <>{spans.map((s, i) => {
    const t = s.italic ? <em>{s.text}</em> : s.text;
    return <span key={i}>{s.bold ? <strong>{t}</strong> : t}</span>;
  })}</>;
}

/** Renders stored text as React elements (never innerHTML). */
function Formatted({ text }: { text: string }) {
  return (
    <div className="rich-out">
      {parseBlocks(text).map((b, i) => b.type === 'ul'
        ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Spans spans={it} /></li>)}</ul>
        : <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Spans spans={l} /></span>)}</p>)}
    </div>
  );
}

function ScenarioCard({ s, weekId, onChange, onRemove }: { s: Scenario; weekId: string; onChange: (s: Scenario) => void; onRemove: () => void }) {
  const [arm, setArm] = useState(false);
  return (
    <div className={`scenario ${s.direction}`}>
      <div className="scenario-h">
        <span className={`badge ${s.direction === 'buy' ? 'ok' : 'bad'}`}>{s.direction === 'buy' ? <ArrowUpRight className="icon" aria-hidden /> : <ArrowDownRight className="icon" aria-hidden />}{s.direction}</span>
        <input className="scenario-name" value={s.name} aria-label="Scenario name" onChange={(e) => onChange({ ...s, name: e.target.value })} />
        <button className={`btn btn-sm ${arm ? 'btn-danger' : ''}`} onClick={() => (arm ? onRemove() : setArm(true))}>{arm ? 'Confirm remove' : 'Remove'}</button>
      </div>
      <Shots title="Chart &amp; notes" section={{ text: s.text, images: s.images }} weekId={weekId} onChange={(sec) => onChange({ ...s, text: sec.text, images: sec.images })} />
    </div>
  );
}

function TradeReviewCard({ trade, review, scenarios, weekId, onChange }: {
  trade?: Trade; review: WeekDoc['review']['trades'][number]; scenarios: (Scenario & { pair: string })[]; weekId: string;
  onChange: (r: WeekDoc['review']['trades'][number]) => void;
}) {
  const options = scenarios.filter((s) => !trade || s.pair === trade.pair);
  return (
    <div className="treview">
      <div className="treview-h">
        {trade ? (
          <>
            <strong className="pair">{trade.direction === 'long' ? <ArrowUpRight className="icon ok" aria-label="long" /> : <ArrowDownRight className="icon bad" aria-label="short" />}{trade.pair}</strong>
            <span className="muted num">{trade.entry_price} → {trade.exit_price ?? 'open'}</span>
            <span className={`num ${(trade.result_r ?? 0) >= 0 ? 'ok' : 'bad'}`}>{trade.result_r == null ? trade.state.toLowerCase() : fmtR(trade.result_r)}</span>
            {isViolation(trade) ? <span className="badge bad">Broke {trade.broken_rules.join(', ')}</span> : <span className="badge ok">Followed</span>}
          </>
        ) : <span className="muted">This trade was deleted from the log; your write-up is kept.</span>}
        <label className="field scen-sel">
          <span>Scenario</span>
          <select value={review.scenarioId ?? ''} onChange={(e) => onChange({ ...review, scenarioId: e.target.value || null })}>
            <option value="">Not from a planned scenario</option>
            {options.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>
      <Shots title="Pre-entry screenshot" section={{ text: '', images: review.preImages }} weekId={weekId} noText
        onChange={(s) => onChange({ ...review, preImages: s.images })} />
      <AutoText label="What happened" value={review.text} onChange={(v) => onChange({ ...review, text: v })} />
      <Shots title="Post-trade screenshot" section={{ text: '', images: review.postImages }} weekId={weekId} noText
        onChange={(s) => onChange({ ...review, postImages: s.images })} />
    </div>
  );
}

/** Text + screenshots. Paste (Ctrl+V) anywhere in the block, drop files, or pick them. */
function Shots({ title, section, weekId, onChange, noText = false }: { title: string; section: Section; weekId: string; onChange: (s: Section) => void; noText?: boolean }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null); // null = not selecting
  const [armDel, setArmDel] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const latest = useRef(section);
  latest.current = section;

  const add = async (files: Blob[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    setError('');
    setBusy(true);
    try {
      const ids: string[] = [];
      for (const f of imgs) ids.push(await addScreenshot(f, weekId));
      onChange({ ...latest.current, images: [...latest.current.images, ...ids] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); void add(files); }
  };
  const [over, setOver] = useState(false); // a file is being dragged over this block
  // Files, or a link (an image dragged off a web page). Plain text moved inside the notes box keeps its normal drag.
  const isDrop = (e: DragEvent) => ['Files', 'text/uri-list'].some((t) => e.dataTransfer.types.includes(t));
  const onDragOver = (e: DragEvent) => {
    if (!isDrop(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!over) setOver(true);
  };
  const onDragLeave = (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); };
  const onDrop = (e: DragEvent) => {
    setOver(false);
    if (!isDrop(e)) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    // An image dragged straight off a web page arrives as a link, not a file: say how to get a file instead.
    if (!files.some((f) => f.type.startsWith('image/'))) return setError('Drop an image file (PNG, JPEG or WebP), e.g. from your Screenshots folder. Images dragged from a web page cannot be added; save them first.');
    void add(files);
  };

  const removeIds = (ids: string[]) => onChange({ ...latest.current, images: latest.current.images.filter((x) => !ids.includes(x)) });
  const stopSelecting = () => { setPicked(null); setArmDel(false); };
  const deletePicked = () => {
    if (!picked?.length) return;
    if (!armDel) return setArmDel(true);
    removeIds(picked);
    stopSelecting();
  };
  const n = section.images.length;

  return (
    <div className={`shots${over ? ' is-over' : ''}`} onPaste={onPaste} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="shots-top">
        <h3 className="shots-h">{title}{n > 1 && <span className="muted"> · {n} images</span>}</h3>
        {n > 1 && (picked ? (
          <div className="row shots-sel" role="group" aria-label="Selected images">
            <button className="btn btn-sm" onClick={() => setPicked(picked.length === n ? [] : [...section.images])}>{picked.length === n ? 'Select none' : 'Select all'}</button>
            <button className={`btn btn-sm ${armDel ? 'btn-danger' : ''}`} disabled={!picked.length} onClick={deletePicked}>
              <Trash2 className="icon" aria-hidden />{armDel ? `Delete ${picked.length} image${picked.length > 1 ? 's' : ''}?` : `Delete selected (${picked.length})`}
            </button>
            <button className="btn btn-sm" onClick={stopSelecting}>Done</button>
          </div>
        ) : <button className="btn btn-sm" onClick={() => setPicked([])}>Select</button>)}
      </div>
      {n > 0 ? (
        <div className="thumbs">
          {section.images.map((id) => (
            <Thumb key={id} id={id} picked={picked ? picked.includes(id) : undefined}
              onOpen={() => (picked ? (setArmDel(false), setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])) : setOpen(id))}
              onRemove={() => removeIds([id])} />
          ))}
          {!picked && (
            <button className="thumb-add" onClick={() => fileRef.current?.click()} disabled={busy} aria-label={`Add images to ${title}`}>
              <Plus className="icon" aria-hidden />{busy ? 'Compressing…' : 'Add image'}
              <small>or paste / drop</small>
            </button>
          )}
        </div>
      ) : (
        <button className="drop" onClick={() => fileRef.current?.click()} disabled={busy}>
          <ImagePlus className="icon" aria-hidden />
          {busy ? 'Compressing…' : TOUCH ? 'Tap to choose screenshots (several at once is fine)' : 'Paste a screenshot (Ctrl+V), drop it here, or click to choose (several at once is fine)'}
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {error && <p className="form-msg bad" role="alert">{error}</p>}
      {!noText && <AutoText label={`${title} notes`} value={section.text} onChange={(text) => onChange({ ...latest.current, text })} rows={4} />}
      {open && <Lightbox id={open} title={title} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** picked: undefined = normal (click opens, X removes); boolean = selecting (click toggles). */
function Thumb({ id, picked, onOpen, onRemove }: { id: string; picked?: boolean; onOpen: () => void; onRemove: () => void }) {
  const url = useImageUrl(id);
  const caption = useContext(Captions);
  const selecting = picked !== undefined;
  // Two taps to remove (first tap arms, resets after 3 s): a stray tap on the phone must not delete a screenshot.
  const [arm, setArm] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 3000); return () => clearTimeout(t); }, [arm]);
  return (
    <figure className={`thumb${picked ? ' is-picked' : ''}`}>
      <button className={`thumb-img${selecting ? ' selecting' : ''}`} onClick={onOpen}
        {...(selecting ? { role: 'checkbox', 'aria-checked': picked, 'aria-label': 'Select screenshot' } : { 'aria-label': 'Open screenshot full size' })}>
        <img src={url} alt="" loading="lazy" />
      </button>
      {selecting
        ? <span className="thumb-check" aria-hidden>{picked && <Check className="icon" strokeWidth={3} />}</span>
        : <button className={`thumb-x${arm ? ' armed' : ''}`} onClick={() => (arm ? onRemove() : setArm(true))}
            aria-label={arm ? 'Tap again to remove this screenshot' : 'Remove screenshot'} title={arm ? 'Tap again to remove' : 'Remove'}>
            {arm ? <Trash2 className="icon" /> : <X className="icon" />}</button>}
      <figcaption className="thumb-cap">
        <div className="thumb-meta">
          <input className="thumb-title" value={caption.get(id, 'titles')} maxLength={120} placeholder="Title (optional)" aria-label="Screenshot title"
            onChange={(e) => caption.set(id, e.target.value, 'titles')} />
          <input className="thumb-date" type="datetime-local" value={caption.get(id, 'shotDates')} aria-label="When you took this screenshot" title="When you took this screenshot"
            onChange={(e) => caption.set(id, e.target.value, 'shotDates')} />
        </div>
        <AutoText label="Description of this screenshot" value={caption.get(id)} onChange={(v) => caption.set(id, v)} rows={2}
          placeholder="Describe your analysis or trade idea on this chart…" />
      </figcaption>
    </figure>
  );
}

function Lightbox({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const url = useImageUrl(id);
  const text = useContext(Captions).get(id);
  useBackCloses(true, onClose);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose; // latest callback; the effect runs once per open so focus is taken and given back once
  useEffect(() => {
    // Modal: focus moves in (the Close button), Tab stays inside, and focus returns to the thumbnail on close.
    const before = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      else if (e.key === 'Tab') { e.preventDefault(); closeBtn.current?.focus(); }
    };
    addEventListener('keydown', keys);
    return () => { removeEventListener('keydown', keys); before?.focus?.(); };
  }, []);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <ShotHead id={id} />
      <img src={url} alt={title} />
      {text.trim() && <div className="lightbox-cap card" onClick={(e) => e.stopPropagation()}><Formatted text={text} /></div>}
      <button ref={closeBtn} className="btn btn-icon lightbox-x" aria-label="Close" onClick={onClose}><X className="icon" /></button>
    </div>
  );
}
