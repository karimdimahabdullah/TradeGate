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
