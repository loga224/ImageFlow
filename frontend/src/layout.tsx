import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ClipboardList, GitMerge, Home, List, LogOut, Menu, MoreHorizontal, ScrollText, Settings, Share2, Users, UsersRound } from 'lucide-react';
import { useAuth } from './auth';
import { ROLE_LABEL, type Role } from './api';
import { useApi } from './ui';

type Item = { to: string; label: string; icon: ReactNode; roles: Role[]; badge?: boolean };
const NAV: { group: string; items: Item[] }[] = [
  { group: 'Workspace', items: [
    { to: '/dashboard', label: 'Home', icon: <Home className="i i-18" />, roles: ['ADMIN', 'TECHNICIAN', 'RADIOLOGIST', 'REFERRING_DOCTOR'] },
    { to: '/worklist', label: 'Worklist', icon: <List className="i i-18" />, roles: ['RADIOLOGIST', 'TECHNICIAN', 'ADMIN'] },
    { to: '/orders', label: 'Orders', icon: <ClipboardList className="i i-18" />, roles: ['ADMIN', 'TECHNICIAN', 'REFERRING_DOCTOR'] },
    { to: '/patients', label: 'Patients', icon: <UsersRound className="i i-18" />, roles: ['ADMIN', 'TECHNICIAN', 'RADIOLOGIST', 'REFERRING_DOCTOR'] }] },
  { group: 'Imaging integrity', items: [
    { to: '/reconciliation', label: 'Reconciliation', icon: <GitMerge className="i i-18" />, roles: ['ADMIN', 'TECHNICIAN'], badge: true },
    { to: '/interop', label: 'Interoperability', icon: <Share2 className="i i-18" />, roles: ['ADMIN', 'TECHNICIAN', 'RADIOLOGIST', 'REFERRING_DOCTOR'] }] },
  { group: 'Administration', items: [
    { to: '/users', label: 'Users', icon: <Users className="i i-18" />, roles: ['ADMIN'] },
    { to: '/audit', label: 'Audit log', icon: <ScrollText className="i i-18" />, roles: ['ADMIN'] },
    { to: '/settings', label: 'Settings', icon: <Settings className="i i-18" />, roles: ['ADMIN', 'TECHNICIAN', 'RADIOLOGIST', 'REFERRING_DOCTOR'] }] }
];
const TABS: Record<Role, string[]> = { ADMIN: ['/dashboard', '/patients', '/reconciliation'], TECHNICIAN: ['/dashboard', '/orders', '/worklist'],
  RADIOLOGIST: ['/dashboard', '/worklist', '/patients'], REFERRING_DOCTOR: ['/dashboard', '/orders', '/patients'] };

function label(item: Item, role: Role) {
  if (item.to === '/orders' && role === 'REFERRING_DOCTOR') return 'My orders';
  if (item.to === '/worklist' && role !== 'RADIOLOGIST') return 'Studies';
  return item.label;
}

export function Shell({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('if.nav.collapsed') === '1'; } catch { return false; } });
  const [open, setOpen] = useState(false);
  const canRecon = me?.role === 'ADMIN' || me?.role === 'TECHNICIAN';
  const queue = useApi<{ totalItems: number }>(canRecon ? '/api/v1/studies?view=reconciliation&size=1' : null, [loc.pathname]);
  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    const t = setTimeout(() => document.getElementById('page-title')?.focus({ preventScroll: true }), 50);
    window.scrollTo(0, 0);
    return () => clearTimeout(t);
  }, [loc.pathname]);
  if (!me) return null;
  const items = NAV.flatMap((g) => g.items).filter((i) => i.roles.includes(me.role));
  const toggleCollapse = () => {
    if (window.innerWidth < 1280) { setOpen((o) => !o); return; }
    setCollapsed((c) => { try { localStorage.setItem('if.nav.collapsed', c ? '0' : '1'); } catch { /* storage unavailable */ } return !c; });
  };
  const count = queue.data?.totalItems ?? 0;
  const initials = me.displayName.replace(/^Dr\.\s*/, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <>
      <div className="app-banner" role="note"><strong>IMAGEFLOW</strong><span>Non-clinical demonstration · fictional data only · not for diagnosis or patient care</span></div>
      <div className={`shell${collapsed ? ' collapsed' : ''}${open ? ' nav-open' : ''}`}>
        <aside className="sidebar" id="sidebar" aria-label="Primary">
          <div className="brand">
            <span className="brand-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8.5 4.5L12 12 3.5 7.5z" /><path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" /></svg></span>
            <span className="brand-name">ImageFlow</span><span className="brand-tag">v1.0 RC</span>
          </div>
          <nav className="nav">
            {NAV.map((g) => {
              const vis = g.items.filter((i) => i.roles.includes(me.role));
              if (!vis.length) return null;
              return (
                <div key={g.group} style={{ display: 'contents' }}>
                  <div className="nav-group">{g.group}</div>
                  {vis.map((i) => (
                    <NavLink key={i.to} to={i.to} title={label(i, me.role)}>
                      {i.icon}<span className="nav-label">{label(i, me.role)}</span>
                      {i.badge && count > 0 && <span className="count" aria-label={`${count} items`}>{count}</span>}
                    </NavLink>
                  ))}
                </div>
              );
            })}
          </nav>
          <div className="sidebar-foot">
            <button className="btn btn-ghost foot-btn collapse-btn" onClick={toggleCollapse} title="Collapse navigation" aria-label="Collapse or expand navigation">
              {collapsed ? <ChevronRight className="i i-18" /> : <ChevronLeft className="i i-18" />}<span className="nav-label">Collapse</span>
            </button>
            <button className="btn btn-ghost foot-btn" onClick={async () => { await logout(); nav('/login', { replace: true, state: null }); }} title="Sign out">
              <LogOut className="i i-18" /><span className="nav-label">Sign out</span>
            </button>
          </div>
        </aside>
        <div className="main-col">
          <header className="topbar">
            <button className="icon-btn menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Open navigation" aria-controls="sidebar" aria-expanded={open}><Menu className="i i-20" /></button>
            <div className="spacer" />
            <Link className="user-chip" to="/settings" aria-label={`Account: ${me.displayName}, ${ROLE_LABEL[me.role]}`}>
              <span className="avatar">{initials}</span>
              <span className="uc-text"><span style={{ display: 'block', fontWeight: 500, color: 'var(--n-900)', fontSize: 13, lineHeight: '16px' }}>{me.displayName}</span>
                <span className="muted" style={{ display: 'block', fontSize: 12, lineHeight: '14px' }}>{ROLE_LABEL[me.role]}</span></span>
            </Link>
          </header>
          <main className="page" id="main" tabIndex={-1}>{children}</main>
        </div>
        <nav className="tabbar" aria-label="Quick navigation">
          {TABS[me.role].map((to) => {
            const it = items.find((i) => i.to === to)!;
            return (
              <NavLink key={to} to={to} aria-current={loc.pathname.startsWith(to) ? 'page' : undefined}>
                {it.icon}{label(it, me.role)}{it.badge && count > 0 && <span className="dot" aria-hidden />}
              </NavLink>
            );
          })}
          <button type="button" onClick={() => setOpen((o) => !o)} aria-controls="sidebar" aria-expanded={open}><MoreHorizontal className="i i-20" />More</button>
        </nav>
        <div className={`backdrop${open ? ' show' : ''}`} onClick={() => setOpen(false)} />
      </div>
    </>
  );
}
