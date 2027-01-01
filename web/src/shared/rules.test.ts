import { describe, expect, test } from 'vitest';
import rulesFile from './rules.json';
import { validateRuleSet, type RuleSet } from './ruleset';

const clone = (): RuleSet => structuredClone(rulesFile) as RuleSet;

describe('validateRuleSet', () => {
  test('accepts the rules parsed from the user file (9 entry, 7 exit incl. v4)', () => {
    const rs = validateRuleSet(rulesFile);
    expect(rs.rules.filter((r) => r.category === 'entry' && r.enabled)).toHaveLength(9);
    expect(rs.rules.filter((r) => r.category === 'exit')).toHaveLength(7);
  });

  test('rejects duplicate rule ids', () => {
    const rs = clone();
    rs.rules[1].id = rs.rules[0].id;
    expect(() => validateRuleSet(rs)).toThrow(/duplicate id E0/);
  });

  test('rejects an unknown category', () => {
    const rs = clone() as unknown as { rules: { category: string }[] };
    rs.rules[0].category = 'stop';
    expect(() => validateRuleSet(rs)).toThrow(/category/);
  });

  test('rejects empty rule text', () => {
    const rs = clone();
    rs.rules[0].text = '  ';
    expect(() => validateRuleSet(rs)).toThrow(/text/);
  });

  test('rejects a set with no enabled entry rule', () => {
    const rs = clone();
    rs.rules.forEach((r) => { if (r.category === 'entry') r.enabled = false; });
    expect(() => validateRuleSet(rs)).toThrow(/entry rule/);
  });

  test('rejects a non-positive version', () => {
    const rs = clone();
    rs.version = 0;
    expect(() => validateRuleSet(rs)).toThrow(/version/);
  });
});
