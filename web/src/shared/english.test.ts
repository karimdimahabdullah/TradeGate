import { expect, test } from 'vitest';
import { checkFixed } from './english';

const mine = 'i enter at 4,120.50 becuase price reject the 1h level, risk 0.5%';

test('a correction passes, also when it drops a thousands comma', () => {
  expect(checkFixed(mine, ' I entered at 4120.50 because price rejected the 1H level, risk 0.5%. ')).toBe('I entered at 4120.50 because price rejected the 1H level, risk 0.5%.');
});
test.each([
  ['a changed price', 'I entered at 4,125.50 because price rejected the 1H level, risk 0.5%.', /number/],
  ['a dropped number', 'I entered because price rejected the 1H level, risk 0.5%.', /number/],
  ['a summary', '4120.50, 1H, 0.5', /too much/],
  ['no answer', '', /no answer/],
  ['a non-text answer', { x: 1 }, /no answer/],
])('%s is refused', (_, reply, msg) => expect(() => checkFixed(mine, reply)).toThrow(msg));
