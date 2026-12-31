import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import LoginShell from '../components/LoginShell';
import { Spinner } from '../components/ui';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const handed = location.state ?? {};
  const [notice, setNotice] = useState(handed.notice ?? null);
  const [username, setUsername] = useState(String(handed.phone ?? ''));
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockedFor, setLockedFor] = useState(0);
  const [needsVerification, setNeedsVerification] = useState(false);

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
    setNotice(null);
    setNeedsVerification(false);
    if (!identifierOk || !passwordOk) return;
    setBusy(true);
    try {
      const result = await api.login({ username, password });
      navigate(result?.user?.role === 'admin' ? '/admin/users' : '/', { replace: true });
    } catch (err) {
      const known = {
        ACCOUNT_SUSPENDED: 'This account is suspended. Contact the bank.',
        ACCOUNT_DELETED: 'This account has been closed.',
        EMAIL_NOT_VERIFIED: 'Verify the email address on this account before signing in.',
      };
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerification(true);
        setError(known.EMAIL_NOT_VERIFIED);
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
      setError(known[err.code] ?? 'Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <LoginShell
      title="Sign in"
      subtitle="Your mobile number or email address is the account. Use the password you chose when you opened it."
      footer={<>No account yet? <Link to="/register" className="font-semibold text-white underline decoration-success decoration-2 underline-offset-4">Open one</Link></>}
    >
      <form onSubmit={submit} className="space-y-7" noValidate>
        {notice ? (
          <p className="text-[14px] leading-relaxed text-success">{notice}</p>
        ) : null}
        <div>
          <label className="mb-2 block text-[13px] font-medium text-[color:var(--text-muted)]" htmlFor="username">Mobile number or email</label>
          <input
            id="username"
            className={`field-line ${touched && !identifierOk ? 'border-b-danger' : ''}`}
            inputMode={isEmail ? 'email' : 'numeric'}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoFocus={!handed.phone}
          />
          {touched && !identifierOk ? <p className="mt-2 text-[13px] text-danger">Enter the mobile number or email address on the account.</p> : null}
        </div>
        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <label className="block text-[13px] font-medium text-[color:var(--text-muted)]" htmlFor="password">Password</label>
            <Link to="/forgot" state={{ identifier: username.trim() }} className="text-[13px] text-white/55 underline decoration-white/25 underline-offset-4 hover:text-white">Forgot password?</Link>
          </div>
          <input
            id="password"
            type="password"
            className={`field-line ${touched && !passwordOk ? 'border-b-danger' : ''}`}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            autoFocus={Boolean(handed.phone)}
          />
          {touched && !passwordOk ? <p className="mt-2 text-[13px] text-danger">Enter your password.</p> : null}
        </div>
        {error ? (
          <div className="text-[14px] leading-relaxed text-danger">
            <p>
              {error}
              {lockedFor > 0 ? <> Try again in <span className="num font-semibold">{clock(lockedFor)}</span>.</> : null}
            </p>
            {needsVerification ? (
              <p className="mt-2">
                <Link
                  to={isEmail ? '/verify' : `/verify?phone=${encodeURIComponent(username.replace(/[\s+]/g, ''))}`}
                  className="font-semibold text-white underline decoration-success decoration-2 underline-offset-4"
                >
                  Send a new code and verify this account
                </Link>
              </p>
            ) : null}
          </div>
        ) : null}
        <button className="mt-2 w-full rounded-xl bg-brand px-6 py-4 text-[16px] font-bold text-white transition hover:brightness-110 disabled:opacity-60" disabled={busy || lockedFor > 0}>
          {busy ? <Spinner /> : lockedFor > 0 ? `Locked · ${clock(lockedFor)}` : 'Sign in'}
        </button>
      </form>

    </LoginShell>
  );
}
