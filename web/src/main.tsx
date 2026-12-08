import './styles/tokens.css';
import './lib/theme'; // applies the saved theme before first paint
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { DashboardPage } from './app/dashboard/Dashboard';
import { JournalPage } from './app/journal/JournalPage';
import { PropPage } from './app/prop/PropPage';
import { SettingsPage } from './app/pages';
import { TradesPage } from './app/TradesPage';
import { refreshAlerts } from './lib/alerts';
import { purgeLocal } from './lib/backup';
import { startSync } from './lib/sync';
import { Overlay } from './overlay/Overlay';

// Service worker: app shell works offline; new deploys activate on next load (desktop shell included).
registerSW({ immediate: true });
startSync();
void refreshAlerts(); // re-register this device for push so alerts can't silently stop (see alerts.ts)
void purgeLocal(); // drop soft-deleted records older than 30 days from this device

const routes: Record<string, () => React.JSX.Element> = {
  '/': DashboardPage,
  '/dashboard': DashboardPage,
  '/trades': TradesPage,
  '/journal': JournalPage,
  '/prop': PropPage,
  '/settings': SettingsPage,
  '/overlay': Overlay,
};

function NotFound() {
  return <p style={{ padding: 24 }}>Page not found. <a href="/dashboard">Go to the dashboard</a></p>;
}

const View = routes[location.pathname.replace(/\/$/, '') || '/'] ?? NotFound;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <View />
  </StrictMode>,
);
