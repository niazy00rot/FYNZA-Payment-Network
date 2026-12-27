import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { emailApi, otpApi } from '../api';
import { ThemeToggle, Wordmark } from '../components/ui';

/**
 * Verifies the email address stored on an account. The code is generated on
 * the server, stored only as a hash, and sent to the address on the account.
 *
 * Registration ends here, not in the app: once the code is accepted the screen
 * hands the user to sign-in with the number already filled in.
 */
const SEND_GUARD_MS = 90_000;

const cleanPhone = (value) => String(value ?? '').replace(/[^\d]/g, '');

export default function OtpChallenge() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [phone, setPhone] = useState(cleanPhone(params.get('phone')));
  const [code, setCode] = useState('');
  const [stage, setStage] = useState('request');
  const [sentTo, setSentTo] = useState(null);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const autoSent = useRef(false);
  const redirect = useRef(null);

  useEffect(() => {
    otpApi.status().then(setStatus).catch(() => setStatus({ configured: false }));
  }, []);

  useEffect(() => () => clearTimeout(redirect.current), []);

  const toSignIn = (number, notice) => {
    navigate('/login', { replace: true, state: { phone: number, notice } });
  };

  const send = async (event) => {
    event?.preventDefault?.();
    const number = cleanPhone(phone);
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const result = await emailApi.request(number);
      sessionStorage.setItem(`fynza.otp.sent.${number}`, String(Date.now()));
      setSentTo(result.email);
      setMessage(`Code sent to ${result.email}. It expires in ${Math.round(result.expiresInSeconds / 60)} minutes.`);
      setStage('verify');
    } catch (err) {
      if (err.code === 'EMAIL_ALREADY_VERIFIED') {
        toSignIn(number, 'Your email is already verified. Sign in with your password.');
        return;
      }
      const known = {
        SMTP_NOT_CONFIGURED: 'Email delivery is not set up on this server, so no code can be sent. Use a demo account to sign in.',
        USER_NOT_FOUND: 'No account uses that number. Check the number, or open an account.',
        EMAIL_MISSING: 'That account has no email address on file. Ask the bank to add one.',
        OTP_RATE_LIMITED: 'Three codes were already sent to this account in the last 15 minutes. Use the last code you received, or wait a few minutes.',
      };
      setError(known[err.code] ?? err.body?.message ?? 'The code could not be sent. Check the number and try again.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const number = cleanPhone(params.get('phone'));
    if (!number || autoSent.current) return;
    autoSent.current = true;
    const last = Number(sessionStorage.getItem(`fynza.otp.sent.${number}`) ?? 0);
    if (last && Date.now() - last < SEND_GUARD_MS) {
      // The code was just requested (a reload, or a double render): do not burn another one.
      setStage('verify');
      setMessage('A code was sent a moment ago. Enter it below, or send a new one.');
      return;
    }
    send();
  }, []);

  const verify = async (event) => {
    event.preventDefault();
    const number = cleanPhone(phone);
    setError(null);
    setBusy(true);
    try {
      await emailApi.verify(number, code);
      setDone(true);
      setMessage('Email verified. Taking you to sign in…');
      redirect.current = setTimeout(() => toSignIn(number, 'Your email is verified. Sign in with the password you chose.'), 1200);
    } catch (err) {
      const known = {
        OTP_INVALID: 'That code is not correct. Check the six digits in the email, or send a new code.',
        OTP_EXPIRED: 'That code has expired. Send a new code.',
        OTP_NOT_FOUND: 'No active code for this account. Send a new code.',
        OTP_TOO_MANY_ATTEMPTS: 'Too many wrong attempts on that code. Send a new code.',
        USER_NOT_FOUND: 'No account uses that number. Check the number, or open an account.',
      };
      setError(known[err.code] ?? err.body?.message ?? 'The code could not be checked. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6 dark:bg-[#070c1a]">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-between">
          <Wordmark />
          <ThemeToggle />
        </div>
        <div className="rounded-3xl border border-line bg-white p-6 shadow-sm dark:border-white/10 dark:bg-[#0b1226]">
          <span className="chip bg-brand-soft text-brand">Email verification</span>
          <h1 className="mt-3 text-[24px] font-bold tracking-tight">Confirm your email</h1>
          <p className="mt-1 text-[13px] text-muted">
            A six digit code, valid for five minutes and usable once, sent to the address registered on the account.
          </p>

          {status && !status.configured && (
            <p className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
              Email delivery is not configured on this server (SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM are empty), so no code can be sent.
            </p>
          )}

          {stage === 'request' ? (
            <form onSubmit={send} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="phone">Mobile number on the account</label>
                <input id="phone" className="input num" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} required />
              </div>
              <button className="btn btn-primary w-full" disabled={busy || !phone}>Send code</button>
            </form>
          ) : (
            <form onSubmit={verify} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="code">Six digit code</label>
                <input
                  id="code"
                  className="input num tracking-[.4em]"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  required
                />
              </div>
              <button className="btn btn-primary w-full" disabled={busy || code.length !== 6 || done}>
                {done ? 'Verified' : 'Verify email'}
              </button>
              <div className="flex items-center justify-between text-[12.5px] text-muted">
                <button type="button" className="font-medium text-brand disabled:opacity-50" onClick={send} disabled={busy || done}>
                  Send a new code
                </button>
                <button type="button" onClick={() => { setStage('request'); setCode(''); setMessage(null); setError(null); }}>
                  {sentTo ? `Sent to ${sentTo}` : 'Use a different account'}
                </button>
              </div>
            </form>
          )}

          {message && <p className="mt-4 rounded-xl bg-success-soft px-3 py-2 text-[12.5px] text-success">{message}</p>}
          {error && <p className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}

          {done ? (
            <button type="button" className="btn btn-primary mt-3 w-full" onClick={() => toSignIn(cleanPhone(phone), 'Your email is verified. Sign in with the password you chose.')}>
              Go to sign in
            </button>
          ) : null}

          <p className="mt-5 text-center text-[12.5px] text-muted">
            <Link to="/login" className="font-semibold text-brand">Back to sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
