import './styles/tokens.css';
import './lib/theme'; // applies the saved theme before first paint
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { refreshAlerts } from './lib/alerts';
import { purgeLocal } from './lib/backup';
import { startSync } from './lib/sync';

// Service worker: app shell works offline; new deploys activate on next load (desktop shell included).
registerSW({
  immediate: true,
  // A tab kept open for days only checked for a new version when a page loaded, so fixes didn't arrive. Check again
  // each time you come back to the app (not on a timer: the update reloads the page, never mid-typing).
  onRegisteredSW(_url, reg) {
    if (reg) document.addEventListener('visibilitychange', () => { if (!document.hidden) void reg.update().catch(() => {}); });
  },
});
startSync();
void refreshAlerts(); // re-register this device for push so alerts can't silently stop (see alerts.ts)
void purgeLocal(); // drop soft-deleted records older than 30 days from this device

// Each page loads on demand (the overlay/PiP window doesn't pull in the dashboard, journal PDF code, etc.).
const routes: Record<string, React.LazyExoticComponent<() => React.JSX.Element>> = {
  '/': lazy(() => import('./app/dashboard/Dashboard').then((m) => ({ default: m.DashboardPage }))),
  '/trades': lazy(() => import('./app/TradesPage').then((m) => ({ default: m.TradesPage }))),
  '/journal': lazy(() => import('./app/journal/JournalPage').then((m) => ({ default: m.JournalPage }))),
  '/prop': lazy(() => import('./app/prop/PropPage').then((m) => ({ default: m.PropPage }))),
  '/settings': lazy(() => import('./app/pages').then((m) => ({ default: m.SettingsPage }))),
  '/overlay': lazy(() => import('./overlay/Overlay').then((m) => ({ default: m.Overlay }))),
};
routes['/dashboard'] = routes['/'];

function NotFound() {
  return <p style={{ padding: 24 }}>Page not found. <a href="/dashboard">Go to the dashboard</a></p>;
}

const View: React.ComponentType = routes[location.pathname.replace(/\/$/, '') || '/'] ?? NotFound;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <View />
    </Suspense>
  </StrictMode>,
);
