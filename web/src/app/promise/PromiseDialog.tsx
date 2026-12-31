// Setting a promise: fill it in, check exactly what gets locked, then lock it. It can't be undone, so the check screen is slow on purpose.
import { BadgeCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addPledge, convertWords, fmtDay } from '../../lib/pledges';
import { usePairs } from '../../lib/settings';
import { blocksText, caution, clash, DAYS, endFor, MAX_TEXT, parsePledgeDoc, title, type Converted, type Pledge, type PledgeDoc } from '../../shared/pledge';
import { Seg } from '../controls';

const WAIT_S = 10;
const KINDS: [PledgeDoc['kind'], string][] = [
  ['own', 'In my own words'], ['pairs', 'Trade only these pairs'], ['hours', 'Enter only on these days and hours'], ['daily', 'At most a number of trades a day'],
  ['rules', 'Enter only with every rule ticked'],
];
const LENGTHS = { '1 week': '1w', '1 month': '1m', '3 months': '3m', '6 months': '6m', '12 months': '12m', 'Until a date': '' };
type LengthName = keyof typeof LENGTHS;
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export function PromiseDialog({ active, onClose, onLocked }: { active: Pledge[]; onClose: () => void; onLocked: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pairs = usePairs();
  const kinds = KINDS.filter(([k]) => k === 'own' || !active.some((p) => p.doc.kind === k)); // one of each blocking kind at a time
  const [kind, setKind] = useState(kinds[0][0]);
  const [picked, setPicked] = useState<string[]>([]);
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [from, setFrom] = useState('08:00');
  const [to, setTo] = useState('17:00');
  const [max, setMax] = useState('2');
  const [text, setText] = useState('');
  const [length, setLength] = useState<LengthName>('6 months');
  const [date, setDate] = useState('');
  const [check, setCheck] = useState<{ doc: PledgeDoc; length: string; ends: string } | null>(null);
  const [sure, setSure] = useState(false);
  const [wait, setWait] = useState(WAIT_S);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState<(Converted & { from: string }) | null>(null); // what the AI made of your words
  const [id, setId] = useState(() => crypto.randomUUID());
  useLayoutEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.focus(); }, []);
  useEffect(() => { ref.current?.scrollTo(0, 0); if (check) ref.current?.focus(); }, [check]);
  useEffect(() => {
    if (!check || !wait) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [check, wait]);

  const fill = (d: PledgeDoc) => {
    setErr('');
    setKind(d.kind);
    if (d.kind === 'pairs') setPicked(d.pairs);
    if (d.kind === 'hours') { setDays(d.days); setFrom(d.from); setTo(d.to); }
    if (d.kind === 'daily') setMax(String(d.max));
  };
  const convert = async () => {
    setAsking(true); setErr(''); setMade(null);
    try {
      const c = await convertWords(text);
      setMade({ ...c, from: text.trim() });
      const name = (Object.keys(LENGTHS) as LengthName[]).find((k) => c.length && LENGTHS[k] === c.length);
      if (name) setLength(name);
      const first = c.docs.find((d) => kinds.some(([k]) => k === d.kind));
      if (first) fill(first);
    } catch (e) { setErr((e as Error).message); } finally { setAsking(false); }
  };
  const next = () => {
    try {
      const doc = parsePledgeDoc(kind === 'pairs' ? { kind, pairs: picked } : kind === 'hours' ? { kind, days, from, to } : kind === 'daily' ? { kind, max: Number(max) } : kind === 'own' ? { kind, text } : { kind });
      const why = clash(doc, active.map((p) => p.doc), pairs);
      if (why) throw new Error(why);
      const len = LENGTHS[length] || date;
      setErr(''); setSure(false); setWait(WAIT_S);
      setCheck({ doc, length: len, ends: endFor(new Date().toISOString(), len) });
    } catch (e) { setErr((e as Error).message.replace(/^pairs: keep/, 'Pick')); }
  };
  const lock = async () => {
    if (!check || busy) return;
    setBusy(true); setErr('');
    try {
      // The end moves on while you read; send the one for now unless it is a fixed date. The shown day and minute stay true to 5 minutes.
      const ends = endFor(new Date().toISOString(), check.length);
      if (Date.parse(ends) - Date.parse(check.ends) > 4 * 60_000) { setCheck({ ...check, ends }); setSure(false); throw new Error('This screen was open for a while, so the end time moved. Check it again.'); }
      await addPledge(id, check.doc, check.length, ends);
      onLocked();
      ref.current?.close();
    } catch (e) {
      setErr((e as Error).message); setBusy(false);
      if ((e as { used?: boolean }).used) { setId(crypto.randomUUID()); setSure(false); } // the first try holds the old id
    }
  };
  const times = (extra: string, list: string[]) => (list.includes(extra) ? list : [...list, extra].sort()); // the AI may give 09:15
  const taken = made?.docs.filter((d) => !kinds.some(([k]) => k === d.kind)) ?? [];
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

  return (
    <dialog ref={ref} className="pd" tabIndex={-1} aria-labelledby="pd-h" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <header className="pd-h">
        <h2 id="pd-h">{check ? 'Check your target' : 'Set a target'}</h2>
        <button className="btn btn-icon" aria-label="Close" disabled={busy} onClick={() => ref.current?.close()}><X className="icon" aria-hidden /></button>
      </header>
      {!check ? (
        <form className="pd-b" onSubmit={(e) => { e.preventDefault(); next(); }}>
          <p className="muted">Something you do, not money or a result. Once locked, it can't be changed or removed until it ends.</p>
          <label className="field"><span>What is your target?</span>
            <select value={kind} onChange={(e) => { setKind(e.target.value as PledgeDoc['kind']); setErr(''); }}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          {made && (
            <div className="pd-made" role="status">
              <p><Sparkles className="icon" aria-hidden /><span>You wrote: <q>{made.from}</q></span></p>
              {made.docs.length > taken.length
                ? <p><strong>Is this what you meant?</strong> Check it below and change anything that is not right.</p>
                : <p><strong>{made.docs.length ? 'Nothing new to lock.' : 'The app can\'t enforce this one.'}</strong> You can still keep your words as a reminder.</p>}
              {made.docs.length - taken.length > 1 && (
                <div className="pd-picks" role="group" aria-label="Your words hold several targets">
                  {made.docs.filter((d) => !taken.includes(d)).map((d) => <button type="button" key={d.kind} className="btn btn-sm" aria-pressed={d.kind === kind} onClick={() => fill(d)}>{title(d)}</button>)}
                </div>
              )}
              {made.docs.length - taken.length > 1 && <p>These are separate targets. Lock one, then add the next.</p>}
              {taken.map((d) => <p key={d.kind}>Already locked, one of this kind at a time: {title(d)}.</p>)}
              {made.missed && <p className="pd-missed"><TriangleAlert className="icon" aria-hidden /><span><strong>Not covered:</strong> {made.missed}</span></p>}
            </div>
          )}
          {kind === 'pairs' && <Picks label="Pairs you will trade" options={[...new Set([...pairs, ...picked])]} on={(x) => picked.includes(x)} onPick={(x) => setPicked(toggle(picked, x))} />}
          {kind === 'hours' && <>
            <Picks label="Days" options={DAYS} on={(x) => days.includes(DAYS.indexOf(x))} onPick={(x) => setDays(toggle(days, DAYS.indexOf(x)))} />
            <div className="grid2">
              <label className="field"><span>From (UTC)</span><select value={from} onChange={(e) => setFrom(e.target.value)}>{times(from, TIMES).map((t) => <option key={t}>{t}</option>)}</select></label>
              <label className="field"><span>To (UTC)</span><select value={to} onChange={(e) => setTo(e.target.value)}>{times(to, [...TIMES.slice(1), '23:59']).map((t) => <option key={t}>{t}</option>)}</select></label>
            </div>
          </>}
          {kind === 'daily' && <label className="field"><span>Trades a day</span><input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} /></label>}
          {kind === 'own' && <>
            <label className="field"><span>Your target</span><textarea rows={3} maxLength={MAX_TEXT} value={text} placeholder="e.g. Only gold for 6 months, and never more than 2 trades a day" onChange={(e) => setText(e.target.value)} /></label>
            <button type="button" className="btn pd-ai" disabled={asking || !text.trim()} onClick={() => void convert()}><Sparkles className="icon" aria-hidden />{asking ? 'Reading your words…' : 'Turn into a rule the app enforces'}</button>
            <p className="muted pd-small">Free AI. It only suggests: you check and change it before anything is locked. Without this step, your words are a reminder and block nothing.</p>
          </>}
          <Seg label="For how long?" options={Object.keys(LENGTHS) as LengthName[]} value={length} onPick={setLength} />
          {length === 'Until a date' && <label className="field"><span>End date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
          {err && <p className="banner err" role="alert">{err}</p>}
          <div className="pd-a"><button type="button" className="btn" onClick={() => ref.current?.close()}>Cancel</button><button className="btn btn-primary" disabled={asking}>{kind === 'own' ? 'Keep as a reminder' : 'Check it'}</button></div>
        </form>
      ) : (
        <div className="pd-b">
          <p className="pd-promise"><BadgeCheck className="icon" aria-hidden />{title(check.doc)}</p>
          {made && check.doc.kind !== 'own' && <p className="muted">You wrote: <q>{made.from}</q></p>}
          <dl>
            <dt>Ends</dt><dd><strong>{fmtDay(check.ends)}, {check.ends.slice(11, 16)} UTC</strong></dd>
            <dt>The app will block</dt><dd>{blocksText(check.doc)}</dd>
            {check.doc.kind !== 'own' && <><dt>Never blocked</dt><dd>Backtests on any pair, closing and logging your trades, and anything MT5 sends. A trade taken in MT5 against this probabilistic target is still recorded and shows as broken.</dd></>}
            {caution(check.doc) && <><dt>Good to know</dt><dd>{caution(check.doc)}</dd></>}
            {active.length > 0 && <><dt>Already locked: does the new one fit with these?</dt><dd>{active.map((p) => <div key={p.id}>{title(p.doc)}, until {fmtDay(p.ends_at)}</div>)}</dd></>}
          </dl>
          <p className="banner warn"><TriangleAlert className="icon" aria-hidden /><span><strong>This can't be undone.</strong> You can't edit, shorten or delete it before {fmtDay(check.ends)}.</span></p>
          <label className="pd-sure"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />I have checked this and want it locked</label>
          {err && <p className="banner err" role="alert">{err}</p>}
          <div className="pd-a">
            <button className="btn btn-primary" disabled={busy} onClick={() => { setCheck(null); setErr(''); }}>Go back</button>
            <button className="btn pd-lock" disabled={!sure || wait > 0 || busy} onClick={() => void lock()}>{busy ? 'Locking…' : wait > 0 ? `Lock it (${wait})` : 'Lock it'}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** Buttons where several can be on. */
function Picks({ label, options, on, onPick }: { label: string; options: string[]; on: (o: string) => boolean; onPick: (o: string) => void }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="pd-picks">{options.map((o) => <button type="button" key={o} className="btn btn-sm" aria-pressed={on(o)} onClick={() => onPick(o)}>{o}</button>)}</div>
    </div>
  );
}
