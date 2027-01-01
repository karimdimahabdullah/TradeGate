import { describe, expect, test } from 'vitest';
import rulesFile from './rules.json';
import { ruleId, ruleNo, rulesUpTo, validateRuleSet } from './ruleset';

describe('rule set versions', () => {
  const rs = validateRuleSet(rulesFile);
  test('v2 adds X6 (stopped out at the initial stop) and keeps every v1 rule unchanged', () => {
    expect(rs.version).toBe(4);
    expect(rs.rules.find((r) => r.id === 'X6')).toMatchObject({ category: 'exit', required: false, version: 2 });
  });
  test('a fresh database stores every version; an upgraded one only the missing ones', () => {
    const all = rulesUpTo(rs, 1);
    expect(all.map((v) => v.version)).toEqual([1, 2, 3, 4]);
    expect(all[0].rules.some((r) => r.id === 'X6')).toBe(false);
    expect(all[0].rules).toHaveLength(rs.rules.length - 4);
    expect(all[3]).toEqual(rs);
    expect(all[1].rules.some((r) => r.id === 'E0' || r.id === 'X7')).toBe(false);
    expect(rulesUpTo(rs, 4).map((v) => v.version)).toEqual([4]);
    expect(rulesUpTo(rs, 5)).toEqual([]);
  });
  test('entry rules are numbered E1, E2, E3… in checklist order, without gaps; removed ones never share a number', () => {
    const shown = rs.rules.filter((r) => r.category === 'entry' && r.enabled).sort((a, b) => a.order - b.order);
    expect(shown.map((r) => ruleNo(r.id))).toEqual(shown.map((_, i) => `E${i + 1}`));
    expect(shown.map((r) => ruleId(ruleNo(r.id)))).toEqual(shown.map((r) => r.id));
    expect(new Set(rs.rules.map((r) => ruleNo(r.id))).size).toBe(rs.rules.length);
  });
  test('v4 takes E2 and E5 off the checklist; the versions before it still have them on', () => {
    const on = (v: number) => rulesUpTo(rs, 1)[v - 1].rules.filter((r) => r.category === 'entry' && r.enabled).map((r) => r.id);
    expect(on(3)).toEqual(['E0', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9']);
    expect(on(4)).toEqual(['E0', 'E1', 'E3', 'E4', 'E10', 'E6', 'E7', 'E8', 'E9']);
    expect(rulesUpTo(rs, 1)[2].rules.some((r) => r.removed)).toBe(false);
  });
});
