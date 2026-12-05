import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

// Phase 1 skeleton: proves routing + API + auth wiring. Real views arrive in phases 2–5.
function Home() {
  const [status, setStatus] = useState('loading rules…');
  useEffect(() => {
    fetch('/api/rules')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((rs) => setStatus(`rules v${rs.version}: ${rs.rules.length} rules loaded`))
      .catch((e) => setStatus(`API error: ${e.message}`));
  }, []);
  return <p>{status}</p>;
}

const routes: Record<string, () => React.JSX.Element> = {
  '/': Home,
  '/overlay': () => <p>Overlay (phase 2)</p>,
  '/dashboard': () => <p>Dashboard (phase 5)</p>,
  '/settings': () => <p>Settings (phase 2)</p>,
};

function App() {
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
