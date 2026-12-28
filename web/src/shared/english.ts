// "Fix English": what the AI may return for your text (checked on the server before it reaches the box).
export const MAX_ENGLISH = 8_000; // characters per request

const numbers = (s: string) => (s.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).sort().join(' ');

/** The corrected text, or an error when the AI did more than correct: prices, times and R values must survive untouched. */
export function checkFixed(original: string, reply: unknown): string {
  const out = typeof reply === 'string' ? reply.trim() : '';
  if (!out) throw new Error('The AI gave no answer. Try again.');
  if (numbers(out) !== numbers(original)) throw new Error('The AI changed a number, so your text was left as it is. Try again.');
  if (out.length < original.trim().length * 0.6 || out.length > original.trim().length * 1.6 + 40) throw new Error('The AI rewrote too much, so your text was left as it is. Try again.');
  return out;
}
