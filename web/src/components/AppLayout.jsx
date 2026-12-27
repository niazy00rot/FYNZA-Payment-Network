import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, isLoggedIn } from '../api';
import { Avatar, ThemeToggle, Wordmark } from './ui';

const NAV = [
  { to: '/', label: 'Home', icon: '⌂' },
  { to: '/transfer', label: 'Transfer', icon: '⇄' },
  { to: '/beneficiaries', label: 'Beneficiaries', icon: '☰' },
  { to: '/history', label: 'History', icon: '≡' },
  { to: '/identity', label: 'Identity', icon: '◫' },
  { to: '/limits', label: 'Limits', icon: '◎' },
  { to: '/cards', label: 'Cards', icon: '▭' },
  { to: '/sessions', label: 'Devices', icon: '⌸' },
];

export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [me, setMe] = useState(null);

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
        { to: '/admin/users', label: 'Users', icon: '☰' },
        { to: '/admin/logs', label: 'Logs', icon: '≡' },
        { to: '/admin/transfers', label: 'Transfers', icon: '⇄' },
        { to: '/admin/reconciliation', label: 'Reconciliation', icon: '⊜' },
      ]
    : NAV;

  useEffect(() => {
    if (isAdmin && location.pathname === '/') navigate('/admin/users', { replace: true });
  }, [isAdmin, location.pathname, navigate]);

  const logout = async () => {
    await api.logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-canvas dark:bg-[#070c1a]">
      <header className="sticky top-0 z-30 border-b border-line bg-white/85 backdrop-blur-xl dark:border-white/10 dark:bg-[#070c1a]/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Link to={isAdmin ? '/admin/users' : '/'}><Wordmark /></Link>
          <nav className="ms-4 hidden items-center gap-1 md:flex">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-xl px-2.5 py-2 text-[13.5px] font-medium transition ${isActive ? 'bg-brand-soft text-brand' : 'text-muted hover:text-ink dark:hover:text-white'}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-2">
            <ThemeToggle />
            <div className="hidden text-start sm:block">
              <div className="text-[13px] font-semibold">{me?.name ?? '…'}</div>
              <div className="text-[11px] text-muted">{me?.bank ?? ''}</div>
            </div>
            <Avatar name={me?.name ?? 'T'} />
            <button onClick={logout} className="rounded-xl border border-line px-3 py-2 text-[12px] text-muted transition hover:text-ink dark:border-white/10 dark:hover:text-white">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-6 md:pb-14">
        <div key={location.pathname} className="route-fade">
          <Outlet context={{ me, refresh: () => api.meAccount().then(setMe) }} />
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-line bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur md:hidden dark:border-white/10 dark:bg-[#070c1a]/95">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-0.5 rounded-xl py-2 text-[11px] font-medium transition ${isActive ? 'text-brand' : 'text-muted'}`
            }
          >
            <span className="text-[17px] leading-none">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
