// Log out: nothing unsaved is ever thrown away, and nothing readable stays behind (the app also works offline from this copy).
import { disableAlerts } from './alerts';
import { db } from './db';
import { isJson } from './settings';
import { haltSync, pendingCount, sync } from './sync';

const waiting = (n: number) => `${n} ${n === 1 ? 'change is' : 'changes are'} not saved on the server yet, so you are still logged in. Connect to the internet, wait for "Synced", then try again.`;

export async function logOut(): Promise<void> {
  await sync();
  const n = await pendingCount();
  if (n) throw new Error(waiting(n));
  // Asked for before anything is removed: without it you could not log out, only lose the offline copy.
  const res = await fetch('/api/signout', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res) throw new Error('No answer from the server. Connect to the internet and try again.');
  const url = isJson(res) ? ((await res.json()) as { url: string }).url : '/api/signin?to=/dashboard'; // the sign-in already ended: only the copy is left
  await disableAlerts().catch(() => {});
  haltSync(); // in every open tab, or one of them would download everything again
  // One step: something saved at this very moment (another tab) stops the clearing instead of being lost.
  await db.transaction('rw', db.tables, async () => {
    const late = await pendingCount();
    if (late) throw new Error(`${waiting(late)} Reload the page first.`);
    const backup = await db.meta.get('lastBackupAt');
    for (const t of db.tables) await t.clear();
    if (backup) await db.meta.put(backup); // or the backup reminder starts over
  });
  await globalThis.caches?.delete('screenshots');
  sessionStorage.removeItem('tg-promise-open');
  location.assign(url);
}
