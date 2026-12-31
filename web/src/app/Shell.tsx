import { BookOpenText, LayoutDashboard, Moon, PanelTopOpen, Settings, Sun, Table2, Trophy } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { setTheme, useTheme } from '../lib/theme';
import { SyncPill } from '../overlay/SyncPill';
import { AlertBell, useBackupDue } from './alerts/Alerts';
import { UndoBar } from './controls';
import { MeLink } from './Profile';
import { PromiseBadge } from './promise/PromiseBadge';
import './shell.css';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/trades', label: 'Trades', icon: Table2 },
  { href: '/journal', label: 'Weekly journal', icon: BookOpenText },
  { href: '/prop', label: 'Prop challenges', icon: Trophy },
  { href: '/settings', label: 'Settings', icon: Settings },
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
  const Icon = theme === 'dark' ? Moon : Sun;
  return (
    <button className={compact ? 'btn btn-icon theme-btn' : 'nav-item theme-btn'} onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {/* <i>, not <span>: the menu hides its spans when it is closed. The inner one is the knob: it stays while its icon swaps, so it slides */}
      <i className="theme-sw" aria-hidden><i><Icon className="icon" /></i></i>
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
          <MeLink />
          <ThemeToggle />
          <SyncPill />
        </div>
      </aside>
      <main className="page">
        <header className="page-h">
          <div>
            <h1>{title}</h1>
            {subtitle && <p className="muted">{subtitle}</p>}
            <PromiseBadge />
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

// The backup reminder shows when you open the site (once per visit, 8 s), then lives in the alerts bell's dropdown.
function BackupReminder() {
  const text = useBackupDue();
  const [first] = useState(() => !sessionStorage.getItem('tg-backup-nudge'));
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!text || !first) return;
    sessionStorage.setItem('tg-backup-nudge', '1');
    const t = setTimeout(() => setGone(true), 8000);
    return () => clearTimeout(t);
  }, [text, first]);
  if (!text || !first || gone) return null;
  return (
    <p className="backup-nudge" role="note">
      {text} <a href="/settings#data-h">Download a full backup</a> <span className="backup-hint">It stays in the alerts bell.</span>
    </p>
  );
}
