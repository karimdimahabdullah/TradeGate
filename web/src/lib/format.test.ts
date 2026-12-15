import { describe, expect, test } from 'vitest';
import { num, toNumber } from './format';

describe('typed numbers', () => {
  test('commas between thousands are accepted, as charting platforms copy prices', () => {
    expect(toNumber('4,123.45')).toBe(4123.45);
    expect(toNumber(' 1,234,567 ')).toBe(1234567);
    expect(num('4123.45', 'Entry')).toBe(4123.45);
    expect(num('4,123.45', 'Entry')).toBe(4123.45);
  });
  test('empty stays optional, junk is refused', () => {
    expect(num('', 'Take profit')).toBeNull();
    expect(() => num('', 'Entry', true)).toThrow(/required/);
    expect(() => num('4.1.2', 'Entry')).toThrow(/must be a number/);
  });
});
