import { expect, test } from 'vitest';
import { checkFixed } from './english';

const mine = 'i enter at 4,120.50 becuase price reject the 1h level, risk 0.5%';

test('a correction passes, also when it drops a thousands comma', () => {
  expect(checkFixed(mine, ' I entered at 4120.50 because price rejected the 1H level, risk 0.5%. ')).toBe('I entered at 4120.50 because price rejected the 1H level, risk 0.5%.');
});
test('your layout is kept when the AI puts sentences in separate paragraphs', () => {
  expect(checkFixed('i sell gold. price drop. i was happy', 'I sold gold.\n\nPrice dropped.\n\nI was happy.')).toBe('I sold gold. Price dropped. I was happy.');
  expect(checkFixed('i sell gold. price drop.\n\nnext day i wait. nothing come', 'I sold gold.\n\nPrice dropped.\n\nThe next day I waited.\n\nNothing came.'))
    .toBe('I sold gold. Price dropped.\n\nThe next day I waited. Nothing came.');
  expect(checkFixed('- i wait\n- i enter\ni close', '- I waited\n\n- I entered\n\nI closed')).toBe('- I waited\n- I entered\nI closed');
  // a short line between two paragraphs is not glued to its neighbour
  expect(checkFixed('i was very very patient today and wait for price. it come to the level\nBuy\nthen price go up to target and i close the trade by hand',
    'I was patient today and waited for price.\n\nIt came to the level.\n\nBuy\n\nThen price went up to the target and I closed the trade by hand.'))
    .toBe('I was patient today and waited for price. It came to the level.\nBuy\nThen price went up to the target and I closed the trade by hand.');
  expect(checkFixed('i wait\n\ni enter', 'I waited\n\nI entered')).toBe('I waited\n\nI entered');
});
test.each([
  ['a changed price', 'I entered at 4,125.50 because price rejected the 1H level, risk 0.5%.', /number/],
  ['a dropped number', 'I entered because price rejected the 1H level, risk 0.5%.', /number/],
  ['a summary', '4120.50, 1H, 0.5', /too much/],
  ['no answer', '', /no answer/],
  ['a non-text answer', { x: 1 }, /no answer/],
])('%s is refused', (_, reply, msg) => expect(() => checkFixed(mine, reply)).toThrow(msg));
