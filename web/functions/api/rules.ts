import rulesFile from '../../src/shared/rules.json';
import { validateRuleSet } from '../../src/shared/ruleset';
import type { Env } from '../lib/env';

// GET /api/rules → latest rule set; seeds version 1 from the bundled rules.json on first call.
// After that, the database wins: editing rules.json does nothing once a row exists in rule_sets.
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const row = await env.DB.prepare('SELECT rules_json FROM rule_sets ORDER BY version DESC LIMIT 1').first<{ rules_json: string }>();
  if (row) return Response.json(JSON.parse(row.rules_json));
  const rs = validateRuleSet(rulesFile);
  await env.DB.prepare('INSERT OR IGNORE INTO rule_sets (version, created_at, rules_json) VALUES (?, ?, ?)')
    .bind(rs.version, new Date().toISOString(), JSON.stringify(rs))
    .run();
  return Response.json(rs);
};
