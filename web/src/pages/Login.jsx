import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import AuthShell from '../components/AuthShell';
import { Spinner } from '../components/ui';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const handed = location.state ?? {};
  const [username, setUsername] = useState(String(handed.phone ?? ''));
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockedFor, setLockedFor] = useState(0);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [notice, setNotice] = useState(handed.notice ?? null);

  useEffect(() => {
    if (!lockedFor) return undefined;
    const timer = setInterval(() => setLockedFor((left) => Math.max(0, left - 1)), 1000);
    return () => clearInterval(timer);
  }, [lockedFor]);

  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const isEmail = username.includes('@');
  const identifierOk = isEmail
    ? /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(username.trim())
    : /^0?1\d{9}$/.test(username.replace(/[\s+]/g, ''));
  const passwordOk = password.length >= 4;

  const submit = async (event) => {
    event.preventDefault();
    setTouched(true);
    setError(null);
    setNeedsVerification(false);
    setNotice(null);
    if (!identifierOk || !passwordOk) return;
    setBusy(true);
    try {
      const result = await api.login({ username, password });
      navigate(result?.user?.role === 'admin' ? '/admin/users' : '/', { replace: true });
    } catch (err) {
      const known = {
        ACCOUNT_SUSPENDED: 'This account is suspended. Contact the bank to restore it.',
        ACCOUNT_DELETED: 'This account has been closed. Open a new account to continue.',
      };
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerification(true);
        setError('This account has not confirmed its email address yet. Confirm it, then sign in.');
        return;
      }
      if (err.code === 'ACCOUNT_LOCKED') {
        const wait = Number(err.body?.retryAfterSeconds ?? 0);
        if (wait > 0) setLockedFor(wait);
        setError('Too many failed attempts. This account is locked for a short while.');
        return;
      }
      if (err.code === 'TOO_MANY_ATTEMPTS') {
        setError('Too many failed attempts from this network. Wait a few minutes and try again.');
        return;
      }
      if (err.code === 'INVALID_CREDENTIALS') {
        const left = err.body?.attemptsRemaining;
        setError(
          typeof left === 'number'
            ? `Those sign-in details do not match an account. ${left} attempt${left === 1 ? '' : 's'} left before the account is locked.`
            : 'Those sign-in details do not match an account.',
        );
        return;
      }
      setError(known[err.code] ?? 'Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle="Your mobile number or email address is the account. Enter it with the password you set at registration."
      footer={<>No account yet? <Link to="/register" className="font-semibold text-brand">Open one in a minute</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {notice ? (
          <p className="rounded-xl bg-success-soft px-3 py-2 text-[12.5px] text-success">{notice}</p>
        ) : null}
        <div>
          <label className="label" htmlFor="username">Mobile number or email</label>
          <input
            id="username"
            className={`input ${touched && !identifierOk ? 'border-danger' : ''}`}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoFocus={!handed.phone}
          />
          {touched && !identifierOk ? <p className="mt-1 text-[11.5px] text-danger">Enter the mobile number or email address on the account.</p> : null}
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            className={`input ${touched && !passwordOk ? 'border-danger' : ''}`}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            autoFocus={Boolean(handed.phone)}
          />
          {touched && !passwordOk ? <p className="mt-1 text-[11.5px] text-danger">Enter your password.</p> : null}
        </div>
        {error ? (
          <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
            {error}
            {lockedFor > 0 ? <> Try again in <span className="num font-semibold">{clock(lockedFor)}</span>.</> : null}
          </p>
        ) : null}
        {needsVerification ? (
          <p className="text-[12.5px]">
            <Link to={isEmail ? '/verify' : `/verify?phone=${encodeURIComponent(username.replace(/[\s+]/g, ''))}`} className="font-semibold text-brand">
              Confirm the email on this account
            </Link>
          </p>
        ) : null}
        <button className="btn btn-primary w-full" disabled={busy || lockedFor > 0}>
          {busy ? <Spinner /> : lockedFor > 0 ? `Locked · ${clock(lockedFor)}` : 'Sign in'}
        </button>
      </form>

    </AuthShell>
  );
}
