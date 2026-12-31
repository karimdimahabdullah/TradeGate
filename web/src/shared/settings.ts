// Shared (client + Pages Functions) validation for user settings stored in D1 `settings`.
// The pair list drives the overlay's pair buttons and MT5 symbol mapping (normalizeSymbol in mt5.ts).
export const DEFAULT_PAIRS = ['XAUUSD'];
const SYMBOL = /^[A-Z0-9.]{3,12}$/;

/** Validates untrusted input into a clean, de-duplicated, upper-case symbol list. */
export function parsePairs(input: unknown): string[] {
  if (!Array.isArray(input)) throw new Error('pairs: must be a list');
  const out: string[] = [];
  for (const raw of input) {
    const s = String(raw).trim().toUpperCase();
    if (!SYMBOL.test(s)) throw new Error(`pairs: "${s}" is not a valid symbol (3–12 letters, digits or dots)`);
    if (!out.includes(s)) out.push(s);
  }
  if (!out.length) throw new Error('pairs: keep at least one pair');
  if (out.length > 20) throw new Error('pairs: at most 20 pairs');
  return out;
}

/** Tag choices for trades, editable in Settings. Moods are fixed so they stay comparable over the years. */
export interface Tags { setups: string[]; mistakes: string[] }
export const MAX_TAG = 40;
export const MOODS = ['Calm', 'Confident', 'Hesitant', 'Anxious', 'Frustrated', 'Tired'];
export const DEFAULT_TAGS: Tags = {
  setups: ['1H pullback', 'Level bounce', 'Breakout'],
  mistakes: ['Early entry', 'Late entry', 'Exited early', 'Held too long', 'Moved stop', 'Too much risk', 'Revenge trade', 'FOMO'],
};
export function parseTags(input: unknown): Tags {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const list = (k: 'setups' | 'mistakes') => {
    if (!Array.isArray(o[k])) throw new Error(`${k}: must be a list`);
    const out = [...new Set((o[k] as unknown[]).map((x) => String(x).trim()).filter(Boolean))];
    if (out.length > 20 || out.some((x) => x.length > MAX_TAG)) throw new Error(`${k}: at most 20 tags of ${MAX_TAG} characters`);
    return out;
  };
  return { setups: list('setups'), mistakes: list('mistakes') };
}

/** Your profile: trading name and a small square photo (shown round), kept inside the setting itself as a data: picture. */
export interface Trader { name: string; photo: string | null }
export const MAX_NAME = 40;
const PHOTO = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/; // raster only: an SVG could carry script
export function parseTrader(input: unknown): Trader {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (name.length > MAX_NAME) throw new Error(`Trading name: at most ${MAX_NAME} characters.`);
  if (o.photo != null && (typeof o.photo !== 'string' || o.photo.length > 100_000 || !PHOTO.test(o.photo))) throw new Error('That photo could not be used. Try another picture.');
  return { name, photo: (o.photo as string | null) ?? null };
}

/** Light/dark theme, shared by every device. */
export function parseTheme(input: unknown): 'light' | 'dark' {
  if (input !== 'light' && input !== 'dark') throw new Error('theme: light or dark');
  return input;
}

// The overlay's not-yet-submitted form fields (Details before Open, Exit before Close), so another device can carry on
// where this one stopped. Tied to one trade and its stage: a draft for an earlier stage is ignored.
export interface OverlayDraft {
  trade_id: string;
  state: string;
  det: Record<'entry' | 'sl' | 'tp' | 'risk' | 'lots', string>;
  ex: { marks: Record<string, 'na' | 'followed' | 'broken'>; reason: string; price: string; time: string; pnl: string; notes: string; url: string; orig: string | null };
  updated_at: string;
}
export function parseOverlayDraft(input: unknown): OverlayDraft | null {
  if (input == null) return null;
  const o = input as Record<string, unknown>;
  const s = (v: unknown, k: string, max = 40) => {
    if (typeof v !== 'string' || v.length > max) throw new Error(`overlay_draft.${k}: text up to ${max} chars`);
    return v;
  };
  if (typeof o !== 'object' || !/^[0-9a-f-]{36}$/i.test(String(o.trade_id))) throw new Error('overlay_draft.trade_id: UUID required');
  const det = (o.det ?? {}) as Record<string, unknown>;
  const ex = (o.ex ?? {}) as Record<string, unknown>;
  const marks = (ex.marks ?? {}) as Record<string, unknown>;
  if (typeof marks !== 'object' || Object.keys(marks).length > 50) throw new Error('overlay_draft.ex.marks: at most 50');
  return {
    trade_id: String(o.trade_id),
    state: s(o.state, 'state', 20),
    det: { entry: s(det.entry, 'det.entry'), sl: s(det.sl, 'det.sl'), tp: s(det.tp, 'det.tp'), risk: s(det.risk, 'det.risk'), lots: s(det.lots, 'det.lots') },
    ex: {
      marks: Object.fromEntries(Object.entries(marks).map(([k, v]) => {
        if (!/^[\w-]{1,20}$/.test(k) || (v !== 'na' && v !== 'followed' && v !== 'broken')) throw new Error('overlay_draft.ex.marks: rule id → na|followed|broken');
        return [k, v];
      })) as OverlayDraft['ex']['marks'],
      reason: s(ex.reason, 'ex.reason'), price: s(ex.price, 'ex.price'), time: s(ex.time, 'ex.time'), pnl: s(ex.pnl, 'ex.pnl'),
      notes: s(ex.notes, 'ex.notes', 10_000), url: s(ex.url, 'ex.url', 2_000), orig: ex.orig == null ? null : s(ex.orig, 'ex.orig'),
    },
    updated_at: s(o.updated_at, 'updated_at'),
  };
}

// Retention, shared by the server's daily purge (functions/api/trades/index.ts) and each device's purge (lib/backup.ts).
// Deleted trades/weeks/challenges stay as tombstones for a year (Undo is offered for RESTORE_DAYS), so a device that was
// offline for weeks still learns of the delete instead of keeping or re-uploading the record.
export const RESTORE_DAYS = 3; // deleted trades and journal weeks can be restored this long
// The user emptied deleted trades/weeks and alerts on the server at this time; devices drop their older local copies.
export const CLEARED_BEFORE = '2026-12-21T16:55:00.000Z';
export const DELETED_KEEP_MS = 365 * 86_400_000;
export const ORPHAN_IMAGE_KEEP_MS = 30 * 86_400_000; // unused screenshots are removed after 30 days
export const SEEN_NOTE_KEEP_MS = 90 * 86_400_000; // seen alerts are kept 90 days (the bell shows the latest 30)
