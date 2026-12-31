import { describe, expect, test } from 'vitest';
import rulesFile from './rules.json';
import { rulesUpTo, validateRuleSet } from './ruleset';

describe('rule set versions', () => {
  const rs = validateRuleSet(rulesFile);
  test('v2 adds X6 (stopped out at the initial stop) and keeps every v1 rule unchanged', () => {
    expect(rs.version).toBe(3);
    expect(rs.rules.find((r) => r.id === 'X6')).toMatchObject({ category: 'exit', required: false, version: 2 });
  });
  test('a fresh database stores every version; an upgraded one only the missing ones', () => {
    const all = rulesUpTo(rs, 1);
    expect(all.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(all[0].rules.some((r) => r.id === 'X6')).toBe(false);
    expect(all[0].rules).toHaveLength(rs.rules.length - 3);
    expect(all[2]).toEqual(rs);
    expect(all[1].rules.some((r) => r.id === 'E0' || r.id === 'X7')).toBe(false);
    expect(rulesUpTo(rs, 3).map((v) => v.version)).toEqual([3]);
    expect(rulesUpTo(rs, 4)).toEqual([]);
  });
});
