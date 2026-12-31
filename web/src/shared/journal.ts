// Weekly journal model, shared by the client and Pages Functions (validation at the trust boundary).
// Structure mirrors the user's Word journal: Sunday analysis & scenarios, Saturday review & conclusion.
import { plainText } from '../lib/richtext';
import type { Trade } from '../lib/trade';

export interface Section { text: string; images: string[] } // images = screenshot ids (UUID)
export interface Scenario { id: string; name: string; direction: 'buy' | 'sell'; text: string; images: string[] }
export interface TradeReview { tradeId: string; scenarioId: string | null; text: string; preImages: string[]; postImages: string[] }

export interface WeekDoc {
  v: 1;
  analysis: {
    intro: string; // principles, carried forward week to week
    pairs: { pair: string; weekly: Section; daily: Section; scenarios: Scenario[] }[];
    reflection: string;
  };
  review: {
    pairs: { pair: string; h4: Section }[];
    trades: TradeReview[];
    conclusion: string;
  };
  // Your description of each screenshot (image id → text), shown under it in the journal and the PDF. Optional so
  // weeks saved before 2026-12-12 stay valid.
  captions?: Record<string, string>;
  // Optional per-screenshot title (shown above it). shotDates: no longer shown (user, 2026-12-28), kept so older weeks stay valid.
  titles?: Record<string, string>;
  shotDates?: Record<string, string>;
}

const SHOT_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

export interface Week {
  id: string;
  number: number; // the user's own count ("week 26"), editable
  week_start: string; // Monday, YYYY-MM-DD (Accra = UTC)
  doc: WeekDoc;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Sunday (analysis day) belongs to the coming week; Mon–Sat to the current one. */
export function defaultWeekStart(now: Date): string {
  // `back` = days to step back to Monday. Sunday steps -1, i.e. forward to tomorrow's Monday.
  const day = now.getUTCDay(); // 0 = Sunday
  const back = day === 0 ? -1 : day - 1;
  return ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back)));
}

/** The journal week a picked day (YYYY-MM-DD) belongs to, as its Monday (Sunday = the coming week, like defaultWeekStart). */
export const weekStartOf = (day: string): string => defaultWeekStart(utc(day));

/** Default week for a new journal: the week after the latest journal; with none yet, the current week. */
export function nextWeekStart(weeks: Pick<Week, 'week_start'>[], now: Date): string {
  const latest = weeks.reduce<string | null>((m, w) => (m == null || w.week_start > m ? w.week_start : m), null);
  return latest ? ymd(new Date(utc(latest).getTime() + 7 * DAY)) : defaultWeekStart(now);
}

// Your trading week runs Sunday (market open; Sunday analysis) to Saturday (review). It is stored under its Monday
// (week_start), so weeks saved before 2026-12-15 keep their key; only the range shown and the trades counted move.
/** The Sunday a journal week starts on (YYYY-MM-DD). */
export const weekSunday = (weekStart: string): string => ymd(new Date(utc(weekStart).getTime() - DAY));

/** Journal search: "week 26", a year, a month, a date (2026-12-08, 8 Dec, 8/12/2026) or any words written in the week. */
export function weekMatches(w: Week, query: string): boolean {
  let q = query.toLowerCase();
  const no = /\bweek\s*(\d+)/.exec(q);
  if (no && Number(no[1]) !== w.number) return false;
  if (no) q = q.replace(no[0], ' ');
  // "8 dec" and "dec 8" are one date, not two separate words
  const month = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  const date = new RegExp(`\\b0?(\\d{1,2})\\s+${month}`).exec(q) ?? new RegExp(`\\b${month}\\s+0?(\\d{1,2})\\b`).exec(q);
  if (date) q = q.replace(date[0], ' ');
  const sunday = utc(weekSunday(w.week_start)).getTime();
  const dates = ` week ${w.number} ${Array.from({ length: 7 }, (_, i) => {
    const day = ymd(new Date(sunday + i * DAY)), [y, m, d] = day.split('-');
    return `${day} ${+d} ${new Date(sunday + i * DAY).toLocaleDateString('en', { month: 'long', timeZone: 'UTC' })} ${+d}/${+m}/${y} ${d}/${m}/${y} ${y}`;
  }).join(' ')} `.toLowerCase();
  const { analysis: a, review: r, captions, titles } = w.doc;
  if (date && !dates.includes(` ${/^\d/.test(date[1]) ? `${date[1]} ${date[2]}` : `${date[2]} ${date[1]}`}`)) return false;
  const text = plainText([a.intro, a.reflection, r.conclusion, ...a.pairs.flatMap((p) => [p.pair, p.weekly.text, p.daily.text, ...p.scenarios.flatMap((s) => [s.name, s.text])]),
    ...r.pairs.map((p) => p.h4.text), ...r.trades.map((t) => t.text), ...Object.values(captions ?? {}), ...Object.values(titles ?? {})].join('\n')).toLowerCase();
  // A bare 1–2 digit number is a day or week number: it must match whole, and never a "1" somewhere in your notes.
  return q.split(/[\s,]+/).filter(Boolean).every((t) => (/^\d{1,2}$/.test(t) ? dates.includes(` ${+t} `) : dates.includes(` ${t}`) || text.includes(t)));
}

export function weekLabel(w: Pick<Week, 'number' | 'week_start'>): string {
  const a = utc(weekSunday(w.week_start));
  const b = new Date(a.getTime() + 6 * DAY); // Saturday
  const [da, ma, ya] = [a.getUTCDate(), MONTHS[a.getUTCMonth()], a.getUTCFullYear()];
  const [db, mb, yb] = [b.getUTCDate(), MONTHS[b.getUTCMonth()], b.getUTCFullYear()];
  const range = ya !== yb ? `${da} ${ma} ${ya} – ${db} ${mb} ${yb}` : ma !== mb ? `${da} ${ma} – ${db} ${mb} ${yb}` : `${da}–${db} ${mb} ${yb}`;
  return `Week ${w.number} · ${range}`;
}

const empty = (): Section => ({ text: '', images: [] });
const newPairA = (pair: string) => ({ pair, weekly: empty(), daily: empty(), scenarios: [] as Scenario[] });
const newPairR = (pair: string) => ({ pair, h4: empty() });

// The week number continues from the previous week and its intro (your principles) is copied; everything else starts empty.
export function newWeek(p: { id: string; weekStart: string; pairs: string[]; now: string; prev?: Week }): Week {
  return {
    id: p.id,
    number: p.prev ? p.prev.number + 1 : 1,
    week_start: p.weekStart,
    doc: {
      v: 1,
      analysis: {
        intro: p.prev?.doc.analysis.intro ?? '',
        pairs: p.pairs.map(newPairA),
        reflection: '',
      },
      review: { pairs: p.pairs.map(newPairR), trades: [], conclusion: '' },
    },
    created_at: p.now,
    updated_at: p.now,
    deleted_at: null,
  };
}

// Next free scenario name per pair and direction, e.g. "XAUUSD 4hr buy scenario 3". Renamed scenarios are ignored.
export function scenarioName(pair: string, direction: 'buy' | 'sell', existing: Scenario[]): string {
  const re = new RegExp(`^${pair} 4hr ${direction} scenario (\\d+)$`);
  const max = existing.reduce((m, s) => Math.max(m, Number(re.exec(s.name)?.[1] ?? 0)), 0);
  return `${pair} 4hr ${direction} scenario ${max + 1}`;
}

/** LIVE trades opened Sun 00:00 → next Sun 00:00 (UTC = Accra), not deleted, past the checklist stage: a trade taken
 * at Sunday's market open belongs to the coming week. */
export function tradesInWeek(trades: Trade[], weekStart: string): Trade[] {
  const from = utc(weekSunday(weekStart)).toISOString();
  const to = new Date(utc(weekSunday(weekStart)).getTime() + 7 * DAY).toISOString();
  return trades
    .filter((t) => t.mode === 'LIVE' && !t.deleted_at && t.opened_at && t.opened_at >= from && t.opened_at < to
      && (t.state === 'OPEN' || t.state === 'CLOSED' || t.state === 'LOGGED'))
    .sort((a, b) => a.opened_at!.localeCompare(b.opened_at!));
}

/** Follows the pair list in Settings: added pairs get empty sections, removed pairs go unless something was written in them. */
export function syncPairs(doc: WeekDoc, pairs: string[]): WeekDoc {
  const has = (s: Section) => !!(s.text.trim() || s.images.length);
  const sync = <T extends { pair: string }>(list: T[], used: (p: T) => boolean, make: (pair: string) => T) =>
    [...list.filter((p) => pairs.includes(p.pair) || used(p)), ...pairs.filter((x) => !list.some((p) => p.pair === x)).map(make)];
  return {
    ...doc,
    analysis: { ...doc.analysis, pairs: sync(doc.analysis.pairs, (p) => has(p.weekly) || has(p.daily) || p.scenarios.length > 0, newPairA) },
    review: { ...doc.review, pairs: sync(doc.review.pairs, (p) => has(p.h4), newPairR) },
  };
}

/** Adds a review entry for each of the week's trades; existing entries (and their text) are never removed. */
export function syncReviews(doc: WeekDoc, tradeIds: string[]): WeekDoc {
  const byId = new Map(doc.review.trades.map((r) => [r.tradeId, r]));
  const ordered = tradeIds.map((id) => byId.get(id) ?? { tradeId: id, scenarioId: null, text: '', preImages: [], postImages: [] });
  const leftover = doc.review.trades.filter((r) => !tradeIds.includes(r.tradeId));
  return { ...doc, review: { ...doc.review, trades: [...ordered, ...leftover] } };
}

// Every picture id used anywhere in the week, without repeats (backup uses it to collect the screenshots).
export function imageIdsOf(doc: WeekDoc): string[] {
  const ids = [
    ...doc.analysis.pairs.flatMap((p) => [...p.weekly.images, ...p.daily.images, ...p.scenarios.flatMap((s) => s.images)]),
    ...doc.review.pairs.flatMap((p) => p.h4.images),
    ...doc.review.trades.flatMap((r) => [...r.preImages, ...r.postImages]),
  ];
  return [...new Set(ids)];
}

// Validation (server trust boundary; also used before saving on the client).
// Every list and text has a cap so one bad save can't bloat D1. Error messages give the exact path, e.g. doc.review.trades[2].text.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_ID = /^[\w-]{1,64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYMBOL = /^[A-Z0-9.]{3,12}$/;
const MAX_TEXT = 50_000;

type Obj = Record<string, unknown>;
const obj = (v: unknown, path: string): Obj => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${path}: object required`);
  return v as Obj;
};
const arr = (v: unknown, path: string, max: number): unknown[] => {
  if (!Array.isArray(v) || v.length > max) throw new Error(`${path}: list of at most ${max} required`);
  return v;
};
const text = (v: unknown, path: string, max = MAX_TEXT): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error(`${path}: text up to ${max} chars required`);
  return v;
};
const images = (v: unknown, path: string): string[] =>
  arr(v, path, 40).map((x) => {
    if (typeof x !== 'string' || !UUID.test(x)) throw new Error(`${path}: image ids must be UUIDs`);
    return x;
  });
const shortId = (v: unknown, path: string): string => {
  if (typeof v !== 'string' || !SHORT_ID.test(v)) throw new Error(`${path}: invalid id`);
  return v;
};
const pair = (v: unknown, path: string): string => {
  if (typeof v !== 'string' || !SYMBOL.test(v)) throw new Error(`${path}: invalid pair`);
  return v;
};
const section = (v: unknown, path: string): Section => {
  const o = obj(v, path);
  return { text: text(o.text, `${path}.text`), images: images(o.images, `${path}.images`) };
};

function parseDoc(v: unknown): WeekDoc {
  const d = obj(v, 'doc');
  if (d.v !== 1) throw new Error('doc.v: unsupported version');
  const a = obj(d.analysis, 'doc.analysis');
  const r = obj(d.review, 'doc.review');
  return {
    v: 1,
    analysis: {
      intro: text(a.intro, 'doc.analysis.intro'),
      pairs: arr(a.pairs, 'doc.analysis.pairs', 20).map((x, i) => {
        const p = obj(x, `doc.analysis.pairs[${i}]`);
        const at = `doc.analysis.pairs[${i}]`;
        return {
          pair: pair(p.pair, `${at}.pair`),
          weekly: section(p.weekly, `${at}.weekly`),
          daily: section(p.daily, `${at}.daily`),
          scenarios: arr(p.scenarios, `${at}.scenarios`, 30).map((y, j) => {
            const s = obj(y, `${at}.scenarios[${j}]`);
            if (s.direction !== 'buy' && s.direction !== 'sell') throw new Error(`${at}.scenarios[${j}].direction: buy or sell`);
            return {
              id: shortId(s.id, `${at}.scenarios[${j}].id`), name: text(s.name, `${at}.scenarios[${j}].name`, 120),
              direction: s.direction, text: text(s.text, `${at}.scenarios[${j}].text`), images: images(s.images, `${at}.scenarios[${j}].images`),
            } as Scenario;
          }),
        };
      }),
      reflection: text(a.reflection, 'doc.analysis.reflection'),
    },
    review: {
      pairs: arr(r.pairs, 'doc.review.pairs', 20).map((x, i) => {
        const p = obj(x, `doc.review.pairs[${i}]`);
        return { pair: pair(p.pair, `doc.review.pairs[${i}].pair`), h4: section(p.h4, `doc.review.pairs[${i}].h4`) };
      }),
      trades: arr(r.trades, 'doc.review.trades', 100).map((x, i) => {
        const t = obj(x, `doc.review.trades[${i}]`);
        const at = `doc.review.trades[${i}]`;
        return {
          tradeId: shortId(t.tradeId, `${at}.tradeId`),
          scenarioId: t.scenarioId == null ? null : shortId(t.scenarioId, `${at}.scenarioId`),
          text: text(t.text, `${at}.text`),
          preImages: images(t.preImages, `${at}.preImages`),
          postImages: images(t.postImages, `${at}.postImages`),
        };
      }),
      conclusion: text(r.conclusion, 'doc.review.conclusion'),
    },
    ...(d.captions == null ? {} : { captions: idMap(d.captions, 'captions', 10_000) }),
    ...(d.titles == null ? {} : { titles: idMap(d.titles, 'titles', 120) }),
    ...(d.shotDates == null ? {} : { shotDates: idMap(d.shotDates, 'shotDates', 16, SHOT_DATE) }),
  };
}

const MAX_CAPTIONS = 400; // more than every image slot of a week can hold
// image id → text map (captions, titles, shotDates); `format` checks non-empty values.
function idMap(v: unknown, name: string, max: number, format?: RegExp): Record<string, string> {
  const o = obj(v, `doc.${name}`);
  const entries = Object.entries(o);
  if (entries.length > MAX_CAPTIONS) throw new Error(`doc.${name}: at most ${MAX_CAPTIONS}`);
  return Object.fromEntries(entries.map(([k, t]) => {
    if (!UUID.test(k)) throw new Error(`doc.${name}: keys must be image ids (UUIDs)`);
    const s = text(t, `doc.${name}.${k}`, max);
    if (format && s && !format.test(s)) throw new Error(`doc.${name}.${k}: bad format`);
    return [k, s];
  }));
}

/** Validates an untrusted week from PUT /api/journal/:id and returns a clean copy (unknown fields dropped). */
export function parseWeek(input: unknown, urlId: string): Week {
  const w = obj(input, 'body');
  if (w.id !== urlId || !UUID.test(urlId)) throw new Error('id: must be a UUID matching the URL');
  if (!Number.isInteger(w.number) || (w.number as number) < 1 || (w.number as number) > 100_000) throw new Error('number: positive integer required');
  if (typeof w.week_start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(w.week_start) || utc(w.week_start).getUTCDay() !== 1)
    throw new Error('week_start: must be a Monday (YYYY-MM-DD)');
  for (const k of ['created_at', 'updated_at']) if (typeof w[k] !== 'string' || !ISO.test(w[k] as string)) throw new Error(`${k}: ISO UTC timestamp required`);
  if (w.deleted_at != null && (typeof w.deleted_at !== 'string' || !ISO.test(w.deleted_at))) throw new Error('deleted_at: ISO UTC timestamp or null');
  return {
    id: urlId, number: w.number as number, week_start: w.week_start, doc: parseDoc(w.doc),
    created_at: w.created_at as string, updated_at: w.updated_at as string, deleted_at: (w.deleted_at as string | null) ?? null,
  };
}
