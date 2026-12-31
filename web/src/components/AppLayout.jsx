import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, isLoggedIn } from '../api';
import { Wordmark, ThemeToggle } from './ui';
import Toaster from './Toaster';

/**
 * The chrome every signed-in screen sits in. It is the ported frontend's own
 * navbar and tab switcher: .navbar / .nav-inner / .nav-brand / .nav-links /
 * .nav-link on desktop, and the same .tab-switcher / .tab-btn pair on a phone.
 * The brand is the word set as type, and names are text: no tile, no avatar.
 */
const NAV = [
  { to: '/', label: 'Home', icon: 'fa-house' },
  { to: '/transfer', label: 'Transfer', icon: 'fa-arrow-right-arrow-left' },
  { to: '/savings', label: 'Savings', icon: 'fa-vault' },
  { to: '/cards', label: 'Cards', icon: 'fa-credit-card' },
  { to: '/beneficiaries', label: 'Beneficiaries', short: 'Payees', icon: 'fa-users' },
  { to: '/history', label: 'History', icon: 'fa-clock-rotate-left' },
  { to: '/limits', label: 'Limits', icon: 'fa-gauge-high' },
  { to: '/sessions', label: 'Devices', icon: 'fa-mobile-screen' },
];

export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [me, setMe] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!isLoggedIn()) {
      navigate('/login', { replace: true });
      return;
    }
    api.meAccount().then(setMe).catch(() => navigate('/login', { replace: true }));
  }, [navigate, location.pathname]);

  const isAdmin = me?.role === 'admin';
  const nav = isAdmin
    ? [
        { to: '/admin/dashboard', label: 'Dashboard', icon: 'fa-table-columns' },
        { to: '/admin/live', label: 'Live', icon: 'fa-satellite-dish' },
        { to: '/admin/incidents', label: 'Correlation', icon: 'fa-diagram-project' },
        { to: '/admin/questions', label: 'Questions', icon: 'fa-circle-question' },
        { to: '/admin/users', label: 'Users', icon: 'fa-users' },
        { to: '/admin/logs', label: 'Logs', icon: 'fa-terminal' },
        { to: '/admin/transfers', label: 'Transfers', icon: 'fa-money-bill-transfer' },
        { to: '/admin/reconciliation', label: 'Reconciliation', short: 'Rec.', icon: 'fa-scale-balanced' },
        { to: '/admin/demo', label: 'Demo controls', short: 'Demo', icon: 'fa-flask' },
      ]
    : NAV;

  useEffect(() => {
    if (isAdmin && location.pathname === '/') navigate('/admin/dashboard', { replace: true });
  }, [isAdmin, location.pathname, navigate]);

  const logout = async () => {
    await api.logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <header className="navbar">
        <div className="nav-inner">
          <Link to={isAdmin ? '/admin/dashboard' : '/'} className="nav-brand">
            <Wordmark />
          </Link>

          <ul className="nav-links">
            {nav.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="nav-account">
            <div className="nav-who">
              <strong>{me?.name ?? '…'}</strong>
              <span>{me?.bank ?? ''}</span>
            </div>
            <ThemeToggle />
            <button type="button" className="theme-btn" onClick={logout}>
              <i className="fa-solid fa-arrow-right-from-bracket" aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div key={location.pathname} className="route-fade">
          <Outlet context={{ me, refresh: () => api.meAccount().then(setMe) }} />
        </div>
      </main>

      <nav className="tab-switcher mobile-tabs">
        {nav.slice(0, 5).map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => `tab-btn ${isActive ? 'active' : ''}`}>
            <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
            {item.short ?? item.label}
          </NavLink>
        ))}
        {nav.length > 5 ? (
          <button
            type="button"
            className={`tab-btn more-btn ${nav.slice(5).some((item) => item.to === location.pathname) ? 'active' : ''}`}
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
          >
            <i className="fa-solid fa-ellipsis" aria-hidden="true" />
            {nav.slice(5).find((item) => item.to === location.pathname)?.short
              ?? nav.slice(5).find((item) => item.to === location.pathname)?.label
              ?? 'More'}
          </button>
        ) : null}
      </nav>

      {moreOpen ? (
        <div
          className="more-backdrop"
          onClick={() => setMoreOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1003, background: 'rgba(16,22,58,.42)', display: 'flex', alignItems: 'flex-end' }}
        >
          <div
            className="more-sheet"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-label="More screens"
            style={{
              width: '100%',
              background: 'var(--color-surface, #FFFFFF)',
              borderTop: '1px solid var(--color-line, #DDE0E8)',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: '14px 14px calc(22px + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              boxShadow: '0 -10px 30px rgba(16,22,58,.16)',
            }}
          >
            <div style={{ fontSize: 11, letterSpacing: '.14em', fontWeight: 700, color: 'var(--color-muted, #5B6178)', padding: '2px 8px 8px' }}>More</div>
            {nav.slice(5).map((item) => {
              const active = item.to === location.pathname;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMoreOpen(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 10px',
                    borderRadius: 10,
                    textDecoration: 'none',
                    fontSize: 14.5,
                    fontWeight: 600,
                    color: active ? 'var(--color-brand, #3D2FC4)' : 'var(--color-ink, #10163A)',
                    background: active ? 'var(--color-brand-soft, #EDEBFB)' : 'transparent',
                  }}
                >
                  <i className={`fa-solid ${item.icon}`} aria-hidden="true" style={{ width: 18, textAlign: 'center' }} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </div>
      ) : null}
      <Toaster />
    </>
  );
}
