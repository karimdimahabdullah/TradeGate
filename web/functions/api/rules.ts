import rulesFile from '../../src/shared/rules.json';
import { rulesUpTo, validateRuleSet } from '../../src/shared/ruleset';
import type { Env } from '../lib/env';

// GET /api/rules → latest rule set. The bundled rules.json seeds the database: on first call, and again whenever its
// version is newer than the latest stored one (every missing version is stored, so trades taken under any of them keep
// their rules_version reference). Otherwise the database wins.
// shortcut: version n is rebuilt as "rules whose own version ≤ n", which holds while versions only ADD rules; store each
// version's full JSON once a version changes the wording of an existing rule.
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const row = await env.DB.prepare('SELECT version, rules_json FROM rule_sets ORDER BY version DESC LIMIT 1').first<{ version: number; rules_json: string }>();
  const rs = validateRuleSet(rulesFile);
  if (row && row.version >= rs.version) return Response.json(JSON.parse(row.rules_json));
  const now = new Date().toISOString();
  const missing = rulesUpTo(rs, (row?.version ?? 0) + 1);
  await env.DB.batch(missing.map((v) => env.DB.prepare('INSERT OR IGNORE INTO rule_sets (version, created_at, rules_json) VALUES (?, ?, ?)')
    .bind(v.version, now, JSON.stringify(v))));
  return Response.json(rs);
};

