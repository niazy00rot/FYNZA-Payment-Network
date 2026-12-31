import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { emailApi } from '../api';
import LoginShell from '../components/LoginShell';
import { Spinner } from '../components/ui';

/**
 * The sign-up code step. Same shell, same field treatment and same code field as
 * the forgot-password reset step, so every code in the product behaves the same:
 * a large spaced code, a live expiry beside the resend action, and a cooldown
 * before another code can be asked for.
 *
 * The address is shown in full, with a way to correct it: a typo typed on a
 * phone keyboard is invisible behind asterisks and unfixable from this screen.
 */
export default function OtpChallenge() {
  const [params] = useSearchParams();
  const [phone, setPhone] = useState(params.get('phone') ?? '');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState('request');
  const [sentTo, setSentTo] = useState(null);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [retryIn, setRetryIn] = useState(0);
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [done, setDone] = useState(false);
  const autoSent = useRef(false);
  const redirect = useRef(null);
  const navigate = useNavigate();

  // One place decides where a confirmed account goes, so the automatic redirect
  // and the button cannot drift apart.
  const toSignIn = () =>
    navigate('/login', {
      replace: true,
      state: { phone, notice: 'Your email is verified. Sign in with the password you chose.' },
    });

  useEffect(() => () => clearTimeout(redirect.current), []);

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

  useEffect(() => {
    if (!retryIn) return undefined;
    const timer = setInterval(() => setRetryIn((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [retryIn]);

  // Arriving from sign-up with a number in the query string sends the first code
  // automatically, once, so the user does not have to press a button for it.
  useEffect(() => {
    const fromSignup = params.get('phone');
    if (!fromSignup || autoSent.current) return;
    autoSent.current = true;
    send();
  }, []);

  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const failure = (err, fallback) => {
    if (err.code === 'OTP_RATE_LIMITED') {
      const wait = Number(err.body?.retryAfterSeconds ?? 0);
      if (wait > 0) setRetryIn(wait);
      setError(
        wait > 0
          ? `This account asked for several codes in a short time. Another one can be sent in ${clock(wait)}.`
          : 'This account asked for several codes in a short time. Try again in a few minutes.',
      );
      return;
    }
    const known = {
      SMTP_NOT_CONFIGURED: 'Email delivery is not configured on this server yet, so no code was sent.',
      USER_NOT_FOUND: 'No account uses that number.',
      EMAIL_MISSING: 'That account has no email address on file.',
      EMAIL_TAKEN: 'That email address is already registered to another account.',
      EMAIL_ALREADY_VERIFIED: 'That address is already confirmed.',
      UNAUTHORIZED: 'Sign in again to change the address.',
    };
    setError(known[err.code] ?? fallback);
  };

  const send = async (event) => {
    event?.preventDefault?.();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const result = await emailApi.request(phone);
      setSentTo(result.email);
      setLeft(result.expiresInSeconds ?? 600);
      setCooldown(30);
      setRetryIn(0);
      setStage('verify');
      setMessage(result.resent ? `The same code was sent again to ${result.email}. Only that code works.` : null);
    } catch (err) {
      failure(err, 'Could not send a code.');
    } finally {
      setBusy(false);
    }
  };

  const changeAddress = async (event) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const result = await emailApi.change(newEmail.trim());
      setSentTo(result.email);
      setLeft(result.expiresInSeconds ?? 600);
      setCooldown(30);
      setRetryIn(0);
      setEditing(false);
      setNewEmail('');
      setMessage(`A new code went to ${result.email}.`);
    } catch (err) {
      failure(err, 'Could not send the code to that address.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (event) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await emailApi.verify(phone, code);
      setMessage('Email verified. Taking you to sign in…');
      setLeft(0);
      setDone(true);
      redirect.current = setTimeout(toSignIn, 1200);
    } catch (err) {
      const known = {
        OTP_INVALID: 'That code is not correct.',
        OTP_EXPIRED: 'That code has expired. Ask for a new one.',
        OTP_NOT_FOUND: 'No active code for this account. Ask for a new one.',
        OTP_TOO_MANY_ATTEMPTS: 'Too many attempts. Ask for a new code.',
      };
      setError(known[err.code] ?? 'Could not verify the code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <LoginShell
      title={stage === 'request' ? 'Confirm your email' : 'Enter the code'}
      subtitle={
        stage === 'request'
          ? 'A six digit code, valid for ten minutes and usable once, goes to the address on the account.'
          : 'The code went to the address below. It is shown in full so a typo is visible.'
      }
      footer={<Link to="/login" className="text-white/70 underline decoration-white/30 underline-offset-4 hover:text-white">Back to sign in</Link>}
    >
      {stage === 'request' ? (
        <form onSubmit={send} className="space-y-4">
          <div>
            <label className="label" htmlFor="phone">Mobile number on the account</label>
            <input id="phone" className="input num" inputMode="numeric" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required />
          </div>
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          <button className="btn btn-primary w-full" disabled={busy || retryIn > 0 || phone.replace(/\s/g, '').length < 10}>
            {busy ? <Spinner /> : retryIn > 0 ? `Try again in ${clock(retryIn)}` : 'Send the code'}
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[.14em] text-white/40">Sent to</div>
            <div className="mt-1 break-all text-[13px] text-white">{sentTo ?? 'the email on this account'}</div>
            <button
              type="button"
              className="otp-quiet-action mt-1.5 text-[13px] text-white/55 underline decoration-white/25 underline-offset-4 hover:text-white"
              onClick={() => { setEditing((open) => !open); setError(null); setMessage(null); }}
            >
              {editing ? 'Keep this address' : 'Wrong address? Edit and resend'}
            </button>
          </div>
          {editing ? (
            <div className="space-y-2">
              <label className="label" htmlFor="newEmail">Correct email address</label>
              <input
                id="newEmail"
                type="email"
                className="input"
                placeholder="you@gmail.com"
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                autoComplete="email"
              />
              <button className="btn btn-ghost w-full" onClick={changeAddress} disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(newEmail.trim())}>
                {busy ? <Spinner /> : 'Send the code to this address'}
              </button>
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="code">Code from the email</label>
            <input id="code" className="input num text-center tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} required />
          </div>
          {error || message ? (
            <p className={`text-[13px] ${error ? 'text-danger' : 'text-success'}`}>{[error, message].filter(Boolean).join(' ')}</p>
          ) : null}
          <button className="btn btn-primary w-full" disabled={busy || code.length !== 6 || done}>
            {busy ? <Spinner /> : done ? 'Verified' : 'Confirm the email'}
          </button>
          {done ? (
            <button type="button" className="btn btn-ghost w-full" onClick={toSignIn}>
              Go to sign in
            </button>
          ) : null}
          <div className="flex items-center justify-between text-[11px] text-white/45">
            <button
              type="button"
              className="text-[13px] text-white/70 underline decoration-white/25 underline-offset-4 hover:text-white disabled:opacity-50"
              onClick={send}
              disabled={busy || cooldown > 0 || retryIn > 0}
            >
              {retryIn > 0 ? `Send a new code in ${clock(retryIn)}` : cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'}
            </button>
            <span className={left ? 'otp-expiry' : 'otp-expiry otp-expiry--done'}>{left ? `Expires in ${clock(left)}` : 'Code expired'}</span>
          </div>
          <button type="button" className="otp-quiet-link text-[11px] text-white/40 underline decoration-white/20 underline-offset-4 hover:text-white" onClick={() => { setStage('request'); setCode(''); setMessage(null); setEditing(false); }}>
            Use a different number
          </button>
        </form>
      )}
    </LoginShell>
  );
}
