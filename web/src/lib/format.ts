// Small helpers for form fields and number display, used across the app.

/** Typed number → number. Commas are dropped ("4,123.45" as charting platforms copy it → 4123.45); '' → 0, junk → NaN. */
export const toNumber = (s: string) => Number(s.trim().replace(/,/g, ''));

/** Parses an optional numeric form field. */
export const num = (s: string, field: string, required = false): number | null => {
  if (!s.trim()) {
    if (required) throw new Error(`${field} is required`);
    return null;
  }
  const n = toNumber(s);
  if (!Number.isFinite(n)) throw new Error(`${field} must be a number (commas between thousands are fine)`);
  return n;
};

/** Dollars with 2 decimals: money(-12.5) → "−$12.50"; sign=true adds "+" to gains. */
export const money = (v: number, sign = false) =>
  `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Buffer colour bands (TradesViz: green above 50% left, amber 25–50%, red below 25%) → .t-ok/.t-warn/.t-bad. */
export const band = (bufferPct: number) => (bufferPct > 50 ? 'ok' : bufferPct >= 25 ? 'warn' : 'bad');

export const fmtR = (r: number | null) => (r == null ? '–' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`);

/** ISO → value for <input type=datetime-local> in local time. */
export const toLocalInput = (iso: string) => {
  // Shift by the timezone offset so toISOString() prints local wall-clock time instead of UTC.
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
