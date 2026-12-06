import { BookOpenText, LayoutDashboard, ListChecks, Moon, PanelTopOpen, Settings, Sun, Table2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { db } from '../lib/db';
import { useLive } from '../lib/live';
import { setTheme, useTheme } from '../lib/theme';
import { SyncPill } from '../overlay/SyncPill';
import './shell.css';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/trades', label: 'Trades', icon: Table2 },
  { href: '/journal', label: 'Weekly journal', icon: BookOpenText },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function Logo() {
  return (
    <a className="logo" href="/dashboard" aria-label="TradeGate home">
      <span className="logo-mark" aria-hidden><ListChecks className="icon" /></span>
      <span>TradeGate</span>
    </a>
  );
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const Icon = theme === 'dark' ? Sun : Moon;
  return (
    <button className={compact ? 'btn btn-icon' : 'nav-item'} onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      <Icon className="icon" aria-hidden />
      {!compact && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  );
}

/** App frame for full pages: sidebar on desktop, top bar on narrow screens. */
export function Shell({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  const path = location.pathname === '/' ? '/dashboard' : location.pathname;
  return (
    <div className="shell">
      <aside className="side">
        <Logo />
        <nav aria-label="Main">
          <p className="nav-label">Menu</p>
          {NAV.map(({ href, label, icon: Icon }) => (
            <a key={href} href={href} className="nav-item" aria-current={path === href ? 'page' : undefined}>
              <Icon className="icon" aria-hidden />
              <span>{label}</span>
            </a>
          ))}
          <a href="/overlay" className="nav-item">
            <PanelTopOpen className="icon" aria-hidden />
            <span>Checklist overlay</span>
          </a>
        </nav>
        <div className="side-foot">
          <SyncPill />
          <ThemeToggle />
        </div>
      </aside>
      <main className="page">
        <header className="page-h">
          <div>
            <h1>{title}</h1>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          {actions && <div className="page-actions">{actions}</div>}
        </header>
        <BackupReminder />
        {children}
      </main>
    </div>
  );
}

export function Placeholder({ icon: Icon, title, text }: { icon: typeof Settings; title: string; text: string }) {
  return (
    <section className="card empty-state">
      <span className="empty-icon" aria-hidden><Icon className="icon" /></span>
      <h2>{title}</h2>
      <p className="muted">{text}</p>
    </section>
  );
}

const WEEK = 7 * 86_400_000;
/** Weekly nudge to download a full backup (only once there is something to back up). */
function BackupReminder() {
  const state = useLive(async () => ({ last: (await db.meta.get('lastBackupAt'))?.value ?? null, n: await db.trades.count() + await db.weeks.count() }), []);
  if (!state || state.n === 0 || (state.last && Date.now() - Date.parse(state.last) < WEEK)) return null;
  const days = state.last ? Math.floor((Date.now() - Date.parse(state.last)) / 86_400_000) : null;
  return (
    <p className="backup-nudge" role="note">
      {days == null ? 'You have not downloaded a backup yet.' : `Your last backup was ${days} days ago.`} <a href="/settings#data-h">Download a full backup</a>
    </p>
  );
}
