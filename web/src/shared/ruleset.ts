// The checklist rules model (entry rules ticked before a trade, exit rules after it).
// The rule set is versioned: each trade stores the rules_version it was taken under, so old trades keep their meaning
// after you edit rules. Stored in D1 rule_sets; first seeded from src/shared/rules.json (see api/rules.ts).
export type RuleCategory = 'entry' | 'exit';

export interface Rule {
  id: string;
  label: string; // short checkbox text
  text: string; // full wording from the rules file
  category: RuleCategory;
  required: boolean;
  enabled: boolean;
  order: number;
  version: number; // rule-set version this rule was last changed in
  removed?: number; // rule-set version that took it off the checklist (enabled: false); kept so past trades can still name it
}

export interface RuleSet {
  version: number;
  rules: Rule[];
}

// Rule ids are stored in every trade, so they never change; the number you see is the rule's place on today's checklist, on
// old trades too. Show ids with ruleNo; read typed ones with ruleId. Keep SHOWN equal to the enabled entry rules in rules.json (tested).
const SHOWN = ['E0', 'E1', 'E3', 'E4', 'E10', 'E6', 'E7', 'E8', 'E9'];
const REMOVED: Record<string, string> = { E2: 'E3-old', E5: 'E6-old' }; // the number each had when it was taken off (rules v4)
export const ruleNo = (id: string) => (SHOWN.includes(id) ? `E${SHOWN.indexOf(id) + 1}` : REMOVED[id] ?? id);
export const ruleId = (no: string) => SHOWN.find((id) => ruleNo(id) === no) ?? no;

/** Validates untrusted input (bundled JSON, Settings edits, backup restore) and returns it typed. */
export function validateRuleSet(input: unknown): RuleSet {
  const rs = input as RuleSet;
  if (!rs || !Number.isInteger(rs.version) || rs.version < 1) throw new Error('rule set: version must be a positive integer');
  if (!Array.isArray(rs.rules)) throw new Error('rule set: rules must be an array');
  const seen = new Set<string>();
  for (const r of rs.rules) {
    if (typeof r.id !== 'string' || !r.id) throw new Error('rule: id required');
    if (seen.has(r.id)) throw new Error(`rule set: duplicate id ${r.id}`);
    seen.add(r.id);
    if (r.category !== 'entry' && r.category !== 'exit') throw new Error(`rule ${r.id}: category must be entry or exit`);
    if (typeof r.text !== 'string' || !r.text.trim()) throw new Error(`rule ${r.id}: text required`);
    if (typeof r.label !== 'string' || !r.label.trim()) throw new Error(`rule ${r.id}: label required`);
    if (typeof r.required !== 'boolean' || typeof r.enabled !== 'boolean') throw new Error(`rule ${r.id}: required/enabled must be boolean`);
    if (!Number.isInteger(r.order) || !Number.isInteger(r.version)) throw new Error(`rule ${r.id}: order/version must be integers`);
    if (r.removed !== undefined && (!Number.isInteger(r.removed) || r.enabled)) throw new Error(`rule ${r.id}: removed must be a version, on a disabled rule`);
  }
  if (!rs.rules.some((r) => r.category === 'entry' && r.enabled)) throw new Error('rule set: needs at least one enabled entry rule');
  return rs;
}

/** Rule sets from version `from` up to rs.version, each holding the rules that existed by then (one removed later is still on). */
export function rulesUpTo(rs: RuleSet, from: number): RuleSet[] {
  const out: RuleSet[] = [];
  for (let v = Math.max(1, from); v <= rs.version; v++) out.push({ ...rs, version: v, rules: rs.rules.filter((r) => r.version <= v)
    .map(({ removed, ...r }) => (removed === undefined ? r : removed > v ? { ...r, enabled: true } : { ...r, removed })) });
  return out;
}
