import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { emailApi, otpApi } from '../api';
import { ThemeToggle, Wordmark } from '../components/ui';

/**
 * Verifies the email address stored on an account. The code is generated on
 * the server, stored only as a hash, and sent to the address on the account.
 */
export default function OtpChallenge() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState(null);
  const [phone, setPhone] = useState(params.get('phone') ?? '');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState('request');
  const [sentTo, setSentTo] = useState(null);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    otpApi.status().then(setStatus).catch(() => setStatus({ configured: false }));
  }, []);

  useEffect(() => {
    if (params.get('phone')) send(new Event('submit'));
  }, []);

  const send = async (event) => {
    event?.preventDefault?.();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const result = await emailApi.request(phone);
      setSentTo(result.email);
      setMessage(`Code sent to ${result.email}. It expires in ${Math.round(result.expiresInSeconds / 60)} minutes.`);
      setStage('verify');
    } catch (err) {
      const known = {
        SMTP_NOT_CONFIGURED: 'Email delivery is not configured on this server yet, so no code was sent.',
        USER_NOT_FOUND: 'No account uses that number.',
        EMAIL_MISSING: 'That account has no email address on file.',
        OTP_RATE_LIMITED: 'Too many codes requested for this account. Try again in a few minutes.',
      };
      setError(known[err.code] ?? err.body?.message ?? 'Could not send a code.');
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
      setMessage('Email verified. This account is ready to use.');
    } catch (err) {
      const known = {
        OTP_INVALID: 'That code is not correct.',
        OTP_EXPIRED: 'That code has expired. Request a new one.',
        OTP_NOT_FOUND: 'No active code for this account. Request a new one.',
        OTP_TOO_MANY_ATTEMPTS: 'Too many attempts. Request a new code.',
      };
      setError(known[err.code] ?? 'Could not verify the code.');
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
              <button className="btn btn-primary w-full" disabled={busy}>Send code</button>
            </form>
          ) : (
            <form onSubmit={verify} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="code">Six digit code</label>
                <input id="code" className="input num tracking-[.4em]" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
              </div>
              <button className="btn btn-primary w-full" disabled={busy}>Verify email</button>
              <button type="button" className="w-full text-[12.5px] text-muted" onClick={() => { setStage('request'); setCode(''); }}>
                {sentTo ? `Sent to ${sentTo}. Use a different account` : 'Use a different account'}
              </button>
            </form>
          )}

          {message && <p className="mt-4 rounded-xl bg-success-soft px-3 py-2 text-[12.5px] text-success">{message}</p>}
          {error && <p className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}

          <p className="mt-5 text-center text-[12.5px] text-muted">
            <Link to="/login" className="font-semibold text-brand">Back to sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
