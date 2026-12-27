import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import AuthShell from '../components/AuthShell';
import { Spinner } from '../components/ui';

export default function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockedFor, setLockedFor] = useState(0);

  useEffect(() => {
    if (!lockedFor) return undefined;
    const timer = setInterval(() => setLockedFor((left) => Math.max(0, left - 1)), 1000);
    return () => clearInterval(timer);
  }, [lockedFor]);

  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const phoneOk = /^0?1\d{9}$/.test(username.replace(/\s/g, ''));
  const passwordOk = password.length >= 4;

  const submit = async (event) => {
    event.preventDefault();
    setTouched(true);
    setError(null);
    if (!phoneOk || !passwordOk) return;
    setBusy(true);
    try {
      const result = await api.login({ username, password });
      navigate(result?.user?.role === 'admin' ? '/admin/users' : '/', { replace: true });
    } catch (err) {
      const known = {
        EMAIL_NOT_VERIFIED: 'Verify the email address on this account before signing in.',
        ACCOUNT_SUSPENDED: 'This account is suspended. Contact the bank.',
        ACCOUNT_DELETED: 'This account has been closed.',
      };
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
            ? `That number and password do not match an account. ${left} attempt${left === 1 ? '' : 's'} left before the account is locked.`
            : 'That number and password do not match an account.',
        );
        return;
      }
      setError(known[err.code] ?? 'Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle="Your phone number is the account. Enter it with the password you set at registration."
      footer={<>No account yet? <Link to="/register" className="font-semibold text-brand">Open one in a minute</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label className="label" htmlFor="username">Mobile number</label>
          <input
            id="username"
            className={`input num ${touched && !phoneOk ? 'border-danger' : ''}`}
            inputMode="numeric"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
          />
          {touched && !phoneOk ? <p className="mt-1 text-[11.5px] text-danger">Enter the 11-digit mobile number on the account.</p> : null}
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
          />
          {touched && !passwordOk ? <p className="mt-1 text-[11.5px] text-danger">Enter your password.</p> : null}
        </div>
        {error ? (
          <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
            {error}
            {lockedFor > 0 ? <> Try again in <span className="num font-semibold">{clock(lockedFor)}</span>.</> : null}
          </p>
        ) : null}
        <button className="btn btn-primary w-full" disabled={busy || lockedFor > 0}>
          {busy ? <Spinner /> : lockedFor > 0 ? `Locked · ${clock(lockedFor)}` : 'Sign in'}
        </button>
      </form>

    </AuthShell>
  );
}
