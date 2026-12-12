import './styles/tokens.css';
import './lib/theme'; // applies the saved theme before first paint
import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { refreshAlerts } from './lib/alerts';
import { purgeLocal } from './lib/backup';
import { startSync } from './lib/sync';

// Service worker: app shell works offline; new deploys activate on next load (desktop shell included).
registerSW({
  immediate: true,
  // A new version activated (maybe by another tab). Reloading the overlay would close the pop-out window and lose what
  // you typed, so it keeps running and picks up the new version the next time it opens.
  onNeedReload() { if (!location.pathname.startsWith('/overlay')) location.reload(); },
  // Open tabs check for new versions too. An update reloads the page: only after 30+ min away, never in the overlay.
  onRegisteredSW(_url, reg) {
    // Every time the app opens, ask for a new version right away (the browser's own check can lag for hours, so a
    // fresh deploy looked like "nothing changed"). Just opened = nothing typed yet, so the reload is safe; the overlay
    // installs the update but never reloads itself (onNeedReload above).
    void reg?.update().catch(() => {});
    if (!reg || location.pathname.startsWith('/overlay')) return;
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 30 * 60_000) void reg.update().catch(() => {});
    });
  },
});
startSync();
void refreshAlerts(); // re-register this device for push so alerts can't silently stop (see alerts.ts)
if (!location.pathname.startsWith('/overlay')) void purgeLocal(); // old deleted records off this device (not in the overlay: it must open fast)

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

// A page's code failed to download (a deploy replaced it, or the network dropped): reload once to fetch the new version.
addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('tg-reloaded')) return;
  sessionStorage.setItem('tg-reloaded', '1');
  location.reload();
});

/** A crash in a page shows a message with Reload instead of a blank screen (queued trades stay saved on this device). */
class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ padding: 24, maxWidth: 480 }}>
        <p><strong>Something went wrong on this page.</strong> Your saved and queued trades are safe on this device.</p>
        <p className="muted">{this.state.error.message}</p>
        <button className="btn btn-primary" onClick={() => { sessionStorage.removeItem('tg-reloaded'); location.reload(); }}>Reload</button>
      </div>
    );
  }
}

function NotFound() {
  return <p style={{ padding: 24 }}>Page not found. <a href="/dashboard">Go to the dashboard</a></p>;
}

const View: React.ComponentType = routes[location.pathname.replace(/\/$/, '') || '/'] ?? NotFound;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Crash>
      <Suspense fallback={null}>
        <View />
      </Suspense>
    </Crash>
  </StrictMode>,
);
