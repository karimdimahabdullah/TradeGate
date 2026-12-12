import { BookOpenText, LayoutDashboard, Moon, PanelTopOpen, Settings, Sun, Table2, Trophy } from 'lucide-react';
import type { ReactNode } from 'react';
import { db } from '../lib/db';
import { useLive } from '../lib/live';
import { setTheme, useTheme } from '../lib/theme';
import { SyncPill } from '../overlay/SyncPill';
import { AlertBell } from './alerts/Alerts';
import { UndoBar } from './controls';
import './shell.css';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/trades', label: 'Trades', icon: Table2 },
  { href: '/journal', label: 'Weekly journal', icon: BookOpenText },
  { href: '/prop', label: 'Prop challenges', icon: Trophy },
  { href: '/settings', label: 'Settings', icon: Settings },
];

const TABS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/trades', label: 'Trades', icon: Table2 },
  { href: '/overlay', label: 'Checklist', icon: PanelTopOpen },
  { href: '/journal', label: 'Journal', icon: BookOpenText },
  { href: '/prop', label: 'Prop', icon: Trophy },
];

/** The TradeGate gate-and-tick mark (same geometry as the logo masters), white on the accent tile. */
export function LogoMark() {
  return (
    <span className="logo-mark" aria-hidden>
      <svg viewBox="-24 -24 304 304" width="100%" height="100%" fill="currentColor">
        <path d="M40 48H216A8 8 0 0 1 224 56V200A8 8 0 0 1 216 208H204A8 8 0 0 1 196 200V76H60V200A8 8 0 0 1 52 208H40A8 8 0 0 1 32 200V56A8 8 0 0 1 40 48Z" />
        <path d="M80.1 149.9L107.1 176.9A14 14 0 0 0 126.9 176.9L177.9 125.9A14 14 0 0 0 158.1 106.1L117 147.2L99.9 130.1A14 14 0 0 0 80.1 149.9Z" />
      </svg>
    </span>
  );
}

export function Logo() {
  return (
    <a className="logo" href="/dashboard" aria-label="TradeGate home">
      <LogoMark />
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
          <a href="/settings" className="btn btn-icon side-settings" aria-label="Settings" title="Settings"
            aria-current={path === '/settings' ? 'page' : undefined}><Settings className="icon" aria-hidden /></a>
        </div>
      </aside>
      {/* Phone: the five main places in a bottom tab bar, one thumb-tap away (Settings sits in the top bar). */}
      <nav className="tabbar" aria-label="Main">
        {TABS.map(({ href, label, icon: Icon }) => (
          <a key={href} href={href} aria-current={path === href ? 'page' : undefined}>
            <Icon className="icon" aria-hidden />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      <main className="page">
        <header className="page-h">
          <div>
            <h1>{title}</h1>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          <div className="page-actions">{actions}<AlertBell /></div>
        </header>
        <BackupReminder />
        {children}
      </main>
      <UndoBar />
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
