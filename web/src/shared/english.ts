// "Fix English": what the AI may return for your text (checked on the server before it reaches the box).
export const MAX_ENGLISH = 8_000; // characters per request

const numbers = (s: string) => (s.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).sort().join(' ');

const GAPS = /(\n(?:[^\S\n]*\n)*)/; // a line break with any blank lines after it

/** The corrected text in your own layout: the AI likes to put each sentence in a paragraph of its own. */
function keepLayout(original: string, fixed: string): string {
  const from = original.trim().replace(/\r\n?/g, '\n').split(GAPS), to = fixed.replace(/\r\n?/g, '\n').split(GAPS); // line, gap, line, gap…
  const mine = from.filter((_, i) => i % 2 === 0), lines = to.filter((_, i) => i % 2 === 0);
  // Which of your lines each corrected line came from: the same place when the counts agree, else by how far into the text it sits.
  const size = (a: string[]) => a.reduce((n, s) => n + s.length, 0);
  const ends = mine.map((_, i) => size(mine.slice(0, i + 1)) / size(mine));
  const home = (i: number) => (lines.length === mine.length ? i
    : ends.findIndex((e) => (size(lines.slice(0, i)) + lines[i].length / 2) / size(lines) <= e));
  return lines.reduce((out, line, i) => {
    if (!i) return line;
    const a = home(i - 1), b = home(i);
    if (a === b) return out + (/^(?:- |\d+\. )/.test(line) ? '\n' : ' ') + line;
    const gaps = from.slice(2 * a + 1, 2 * b).filter((_, k) => k % 2 === 0);
    return out + gaps.reduce((x, y) => (y.length > x.length ? y : x)) + line;
  }, '');
}

/** The corrected text, or an error when the AI did more than correct: prices, times and R values must survive untouched. */
export function checkFixed(original: string, reply: unknown): string {
  const out = typeof reply === 'string' ? reply.trim() : '';
  if (!out) throw new Error('The AI gave no answer. Try again.');
  if (numbers(out) !== numbers(original)) throw new Error('The AI changed a number, so your text was left as it is. Try again.');
  if (out.length < original.trim().length * 0.6 || out.length > original.trim().length * 1.6 + 40) throw new Error('The AI rewrote too much, so your text was left as it is. Try again.');
  return keepLayout(original, out);
}
