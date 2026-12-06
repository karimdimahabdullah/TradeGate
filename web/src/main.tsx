import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { startSync } from './lib/sync';
import { Overlay } from './overlay/Overlay';

// Service worker: app shell works offline; new deploys activate on next load (desktop shell included).
registerSW({ immediate: true });
startSync();

function Home() {
  const [status, setStatus] = useState('loading rules…');
  useEffect(() => {
    fetch('/api/rules')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((rs) => setStatus(`rules v${rs.version}: ${rs.rules.length} rules loaded`))
      .catch((e) => setStatus(`API error: ${e.message}`));
  }, []);
  return <p>{status} · <a href="/overlay" style={{ color: '#22c55e' }}>Open overlay</a></p>;
}

const routes: Record<string, () => React.JSX.Element> = {
  '/': Home,
  '/dashboard': () => <p>Dashboard (phase 5)</p>,
  '/settings': () => <p>Settings (later phase)</p>,
};

function App() {
  if (location.pathname === '/overlay') return <Overlay />;
  const View = routes[location.pathname] ?? (() => <p>Not found</p>);
  return (
    <main style={{ fontFamily: 'system-ui', color: '#e6e6e6', background: '#111', minHeight: '100vh', margin: 0, padding: 16 }}>
      <h1 style={{ fontSize: 18 }}>TradeGate</h1>
      <View />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
