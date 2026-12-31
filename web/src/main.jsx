import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, isLoggedIn } from './api';
import './styles.css';
import './tokens.css';
import AppLayout from './components/AppLayout';
import CyberBackground from './components/CyberBackground';
import ErrorBoundary from './components/ErrorBoundary';
import Login from './pages/Login';
import Home from './pages/Home';
import Transfer from './pages/Transfer';
import Beneficiaries from './pages/Beneficiaries';
import Savings from './pages/Savings';
import History from './pages/History';
import Register from './pages/Register';
import Forgot from './pages/Forgot';
import OtpChallenge from './pages/OtpChallenge';
import Password from './pages/Password';
import AdminUsers from './pages/AdminUsers';
import AdminLive from './pages/AdminLive';
import AdminDashboard from './pages/AdminDashboard';
import AdminRuleSettings from './pages/AdminRuleSettings';
import AdminIncidents from './pages/AdminIncidents';
import AdminQuestions from './pages/AdminQuestions';
import AdminLogs from './pages/AdminLogs';
import AdminTransfers from './pages/AdminTransfers';
import Sessions from './pages/Sessions';
import Receive from './pages/Receive';
import Limits from './pages/Limits';
import AdminReconciliation from './pages/AdminReconciliation';
import AdminDemo from './pages/AdminDemo';
import Cash from './pages/Cash';
import Cards from './pages/Cards';

// The palette is a document-level choice: apply the stored theme before React
// renders, so a screen that draws its own full-bleed layout (the live board has
// no header) starts in the palette the operator chose. The header toggle then
// only has to keep the two in step.
{
  const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem('fynza.theme');
  const dark = stored ? stored === 'dark' : Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', dark);
}

// The Spark palette is the only palette; there is no second theme to offer.
// The root boundary sits above the router, because a screen that throws must
// cost that screen and not the whole app.

// A session may only see the screens that belong to it: an operator stays in
// the console, a customer stays in their own app. The server already refuses
// the data; this keeps either side from landing on the other's page at all.
const ADMIN_PATH = /^\/admin(\/|$)/;

function RoleGate({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [role, setRole] = useState(null);

  useEffect(() => {
    if (!isLoggedIn()) {
      navigate('/login', { replace: true });
      return undefined;
    }
    let alive = true;
    api
      .meAccount()
      .then((me) => alive && setRole(me?.role === 'admin' ? 'admin' : 'user'))
      .catch(() => navigate('/login', { replace: true }));
    return () => {
      alive = false;
    };
  }, [navigate]);

  const wantsAdmin = ADMIN_PATH.test(location.pathname);

  useEffect(() => {
    if (role === null) return;
    if (role === 'admin' && !wantsAdmin) navigate('/admin/dashboard', { replace: true });
    if (role !== 'admin' && wantsAdmin) navigate('/', { replace: true });
  }, [role, wantsAdmin, navigate]);

  if (role === null) return null;
  if (role === 'admin' && !wantsAdmin) return null;
  if (role !== 'admin' && wantsAdmin) return null;
  return children;
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <CyberBackground />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/verify" element={<OtpChallenge />} />
          {/* the projector screen: full-bleed, outside the console chrome */}
          <Route
            path="/admin/live"
            element={
              <RoleGate>
                <AdminLive />
              </RoleGate>
            }
          />
          <Route
            element={
              <RoleGate>
                <AppLayout />
              </RoleGate>
            }
          >
            <Route path="/" element={<Home />} />
            <Route path="/transfer" element={<Transfer />} />
            <Route path="/beneficiaries" element={<Beneficiaries />} />
            <Route path="/savings" element={<Savings />} />
            <Route path="/cards" element={<Cards />} />
            <Route path="/history" element={<History />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="/password" element={<Password />} />
            <Route path="/deposit" element={<Cash mode="deposit" />} />
            <Route path="/withdraw" element={<Cash mode="withdraw" />} />
            <Route path="/receive" element={<Receive />} />
            <Route path="/limits" element={<Limits />} />
            <Route path="/admin/reconciliation" element={<AdminReconciliation />} />
            <Route path="/admin/demo" element={<AdminDemo />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/admin/rules" element={<AdminRuleSettings />} />
            <Route path="/admin/incidents" element={<AdminIncidents />} />
            <Route path="/admin/questions" element={<AdminQuestions />} />
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/logs" element={<AdminLogs />} />
            <Route path="/admin/transfers" element={<AdminTransfers />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
);
