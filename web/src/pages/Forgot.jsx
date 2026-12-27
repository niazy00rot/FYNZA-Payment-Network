import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import LoginShell from '../components/LoginShell';
import { Spinner } from '../components/ui';

/**
 * Forgot password: the number, then the code that lands on the account's email,
 * then the new password. Same shell and same field treatment as sign-in, and the
 * code step looks like the sign-up code step on purpose.
 */
export default function Forgot() {
  const navigate = useNavigate();
  const [step, setStep] = useState('phone');
  const [accountNumber, setAccountNumber] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [notice, setNotice] = useState(null);
  const [maskedEmail, setMaskedEmail] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!left) return undefined;
    const timer = setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [left]);

  useEffect(() => {
    if (!cooldown) return undefined;
    const timer = setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const ask = async (event) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await api.forgotPassword(accountNumber);
      setStep('reset');
      setLeft(result?.expiresInSeconds ?? 300);
      setCooldown(30);
      setMaskedEmail(result?.email ?? null);
      setNotice(result?.message ?? 'If that number has an FYNZA account, a code is on its way.');
    } catch {
      setError('Something went wrong. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async (event) => {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError('The two passwords do not match yet.');
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({ identifier: accountNumber, code, password });
      navigate('/login', { replace: true, state: { notice: 'Password changed. Sign in with the new one.' } });
    } catch (err) {
      const known = {
        OTP_INVALID: 'That code is not correct.',
        OTP_EXPIRED: 'That code has expired. Ask for a new one.',
        OTP_NOT_FOUND: 'No active code for this number. Ask for a new one.',
        OTP_TOO_MANY_ATTEMPTS: 'Too many attempts on that code. Ask for a new one.',
        OTP_RATE_LIMITED: 'Too many codes requested. Wait a few minutes and try again.',
      };
      setError(known[err.code] ?? 'The password could not be changed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <LoginShell
      title={step === 'phone' ? 'Forgot password' : 'Choose a new password'}
      subtitle={
        step === 'phone'
          ? 'The code goes to the email on the account.'
          : maskedEmail
            ? `The code went to ${maskedEmail}.`
            : 'The code went to the email on this account.'
      }
      footer={<Link to="/login" className="text-white/70 underline decoration-white/30 underline-offset-4 hover:text-white">Back to sign in</Link>}
    >
      {step === 'phone' ? (
        <form onSubmit={ask} className="space-y-4">
          <div>
            <label className="label" htmlFor="accountNumber">Mobile number</label>
            <input id="accountNumber" className="input num" inputMode="numeric" autoComplete="off" placeholder="01122711313" value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\s/g, ''))} required />
          </div>
          {error ? <p className="t-sm text-danger">{error}</p> : null}
          <button className="btn btn-primary w-full" disabled={busy || accountNumber.replace(/\s/g, '').length < 6}>
            {busy ? <Spinner /> : 'Send the code'}
          </button>
          <p className="t-xs text-white/45">For your safety the answer is the same whether or not that number exists.</p>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          <div>
            <label className="label" htmlFor="code">Code from the email</label>
            <input id="code" className="input num text-center tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} required />
          </div>
          <div>
            <label className="label" htmlFor="newPassword">New password</label>
            <input id="newPassword" type="password" className="input" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
          </div>
          <div>
            <label className="label" htmlFor="confirmPassword">Confirm new password</label>
            <input id="confirmPassword" type="password" className="input" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={8} required />
          </div>
          {error ? <p className="t-sm text-danger">{error}</p> : null}
          <button className="btn btn-primary w-full" disabled={busy || code.length !== 6 || password.length < 8}>
            {busy ? <Spinner /> : 'Change the password'}
          </button>
          <div className="flex items-center justify-between t-xs text-white/45">
            <button
              type="button"
              className="link-quiet"
              onClick={ask}
              disabled={busy || cooldown > 0}
            >
              {cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'}
            </button>
            <span>{left ? `Expires in ${clock(left)}` : 'Code expired'}</span>
          </div>
          <p className="t-xs text-white/40">Every device signed in to this account is signed out once the password changes.</p>
        </form>
      )}
    </LoginShell>
  );
}
