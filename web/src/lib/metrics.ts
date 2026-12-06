// The single home for every performance formula (spec rule 7). Pure functions, tested against
// hand-calculated fixtures in metrics.test.ts. Phase 5 adds the full dashboard metrics here.

export type Outcome = 'win' | 'loss' | 'be';

/** The fields metrics need; a full Trade satisfies this. */
export interface MetricTrade {
  id: string;
  state: string;
  result_r: number | null;
  broken_rules: string[];
  logged_at: string | null;
  deleted_at: string | null;
}

const BE_BAND = 0.1; // approved: breakeven = |R| < 0.1

export const outcome = (r: number): Outcome => (Math.abs(r) < BE_BAND ? 'be' : r > 0 ? 'win' : 'loss');

export interface Summary {
  n: number;
  wins: number;
  losses: number;
  be: number;
  followed: number; // trades with no broken rule
  winRate: number | null; // wins / n
  netR: number;
  expectancy: number | null; // mean R per trade
  adherence: number | null; // followed / n
}

export function summarize(trades: MetricTrade[]): Summary {
  const rs = trades.map((t) => t.result_r ?? 0);
  const count = (o: Outcome) => rs.filter((r) => outcome(r) === o).length;
  const n = trades.length;
  const netR = rs.reduce((a, b) => a + b, 0);
  const followed = trades.filter((t) => t.broken_rules.length === 0).length;
  return {
    n, wins: count('win'), losses: count('loss'), be: count('be'), followed,
    winRate: n ? count('win') / n : null,
    netR,
    expectancy: n ? netR / n : null,
    adherence: n ? followed / n : null,
  };
}

/** Logged, non-deleted trades in logging order. */
export const loggedInOrder = <T extends MetricTrade>(trades: T[]): T[] =>
  trades.filter((t) => t.state === 'LOGGED' && !t.deleted_at && t.logged_at)
    .sort((a, b) => a.logged_at!.localeCompare(b.logged_at!));

export interface Block<T extends MetricTrade> { number: number; trades: T[]; stats: Summary }

/** Mark Douglas 20-trade samples. Derived (not stored) so deletes re-flow the grid. Pass one mode at a time. */
export function blocks<T extends MetricTrade>(trades: T[], size = 20): Block<T>[] {
  const list = loggedInOrder(trades);
  const out: Block<T>[] = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    out.push({ number: out.length + 1, trades: chunk, stats: summarize(chunk) });
  }
  return out;
}
