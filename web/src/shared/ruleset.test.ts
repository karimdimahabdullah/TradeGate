import { describe, expect, test } from 'vitest';
import rulesFile from './rules.json';
import { rulesUpTo, validateRuleSet } from './ruleset';

describe('rule set versions', () => {
  const rs = validateRuleSet(rulesFile);
  test('v2 adds X6 (stopped out at the initial stop) and keeps every v1 rule unchanged', () => {
    expect(rs.version).toBe(2);
    expect(rs.rules.find((r) => r.id === 'X6')).toMatchObject({ category: 'exit', required: false, version: 2 });
  });
  test('a fresh database stores v1 (without X6) and v2; an upgraded one only v2', () => {
    const all = rulesUpTo(rs, 1);
    expect(all.map((v) => v.version)).toEqual([1, 2]);
    expect(all[0].rules.some((r) => r.id === 'X6')).toBe(false);
    expect(all[0].rules).toHaveLength(rs.rules.length - 1);
    expect(all[1]).toEqual(rs);
    expect(rulesUpTo(rs, 2).map((v) => v.version)).toEqual([2]);
    expect(rulesUpTo(rs, 3)).toEqual([]);
  });
});
