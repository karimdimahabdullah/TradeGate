// Small helpers for form fields and number display, used across the app.

/** Parses an optional numeric form field. */
export const num = (s: string, field: string, required = false): number | null => {
  if (!s.trim()) {
    if (required) throw new Error(`${field} is required`);
    return null;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`${field} must be a number`);
  return n;
};

export const fmtR = (r: number | null) => (r == null ? '–' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`);

/** ISO → value for <input type=datetime-local> in local time. */
export const toLocalInput = (iso: string) => {
  // Shift by the timezone offset so toISOString() prints local wall-clock time instead of UTC.
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
