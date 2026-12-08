// React hooks that read the local database and re-render when it changes, plus the rule-set loader.
import { isJson } from './settings';
import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { validateRuleSet, type RuleSet } from '../shared/ruleset';
import { db } from './db';

/** Re-renders when the Dexie query result changes (local writes and synced pulls). */
export function useLive<T>(query: () => Promise<T>, deps: unknown[]): T | undefined {
  const [v, setV] = useState<T>();
  const [err, setErr] = useState<unknown>();
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setV, error: (e) => { console.error(e); setErr(e); } });
    return () => sub.unsubscribe();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) throw err; // a broken local database shows the page's error message instead of a form that never appears
  return v;
}

/** Latest rule set: cached in Dexie so the checklist works offline, refreshed from the API when online. */
// shortcut: caches only the latest version; when Settings can edit rules (new versions), cache per version.
// undefined = still reading the local cache, null = nothing cached yet (lets the UI skip a false warning flash).
export function useRules(): RuleSet | null | undefined {
  const cached = useLive(() => db.meta.get('rules').then((r) => r ?? null), []);
  useEffect(() => {
    fetch('/api/rules', { redirect: 'manual' })
      .then((r) => (isJson(r) ? r.json() : null))
      .then((rs) => rs && db.meta.put({ key: 'rules', value: JSON.stringify(validateRuleSet(rs)) }))
      .catch(() => {}); // offline: keep the cached copy
  }, []);
  return cached ? (JSON.parse(cached.value) as RuleSet) : cached;
}
