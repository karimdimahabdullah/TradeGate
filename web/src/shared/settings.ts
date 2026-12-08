// Shared (client + Pages Functions) validation for user settings stored in D1 `settings`.
// The pair list drives the overlay's pair buttons and MT5 symbol mapping (normalizeSymbol in mt5.ts).
export const DEFAULT_PAIRS = ['XAUUSD', 'BTCUSD', 'EURUSD', 'USDJPY'];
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

// Retention, shared by the server's daily purge (functions/api/trades/index.ts) and each device's purge (lib/backup.ts).
// Deleted trades/weeks/challenges stay as tombstones for a year (Undo is offered for 30 days), so a device that was
// offline for weeks still learns of the delete instead of keeping or re-uploading the record.
export const DELETED_KEEP_MS = 365 * 86_400_000;
export const ORPHAN_IMAGE_KEEP_MS = 30 * 86_400_000; // unused screenshots are removed after 30 days
export const SEEN_NOTE_KEEP_MS = 90 * 86_400_000; // seen alerts are kept 90 days (the bell shows the latest 30)
