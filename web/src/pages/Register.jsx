import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { registerAccount } from '../api';
import AuthShell from '../components/AuthShell';
import { Spinner } from '../components/ui';
import { STRENGTH_COLOR, STRENGTH_LABEL, passwordProblem, passwordScore } from '../lib/password';

const initial = { fullName: '', phone: '', email: '', password: '', confirm: '', bankId: 'bank-a' };

export default function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const score = passwordScore(form.password);
  const matches = form.confirm.length > 0 && form.confirm === form.password;
  const phoneOk = /^0?1\d{9}$/.test(form.phone.replace(/\s/g, ''));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email);

  const submit = async (event) => {
    event.preventDefault();
    setTouched(true);
    setError(null);
    const problem = passwordProblem(form.password);
    if (problem) { setError(problem); return; }
    if (!matches) { setError('The two passwords do not match.'); return; }
    if (!phoneOk) { setError('Enter the 11-digit mobile number.'); return; }
    if (!emailOk) { setError('Enter a valid email address.'); return; }
    setBusy(true);
    try {
      const phone = form.phone.replace(/\s/g, '');
      await registerAccount({ phone, email: form.email.trim(), fullName: form.fullName, password: form.password, bankId: form.bankId });
      // No session yet: the account confirms its email, then signs in.
      navigate(`/verify?phone=${encodeURIComponent(phone)}`, { replace: true });
    } catch (err) {
      const known = {
        PHONE_TAKEN: 'That phone number is already registered. Sign in instead.',
        EMAIL_TAKEN: 'That email address is already registered. Use another one, or sign in with the account that owns it.',
        INVALID_PHONE: 'Enter a valid Egyptian mobile number, for example 01012345678.',
        INVALID_EMAIL: 'Enter a valid email address, for example name@example.com.',
        WEAK_PASSWORD: 'Use at least 8 characters with a capital letter or a number.',
        INVALID_NAME: 'Enter the account holder name.',
        BANK_REQUIRED: 'Choose the bank that will hold the account.',
      };
      setError(known[err.code] ?? err.body?.message ?? 'Could not create the account. Check the details and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Open an account"
      title="Your number, your bank, your choice"
      subtitle="Registration takes a minute. The bank is yours to pick, and a verification code goes to your email."
      cover={{
        headline: ['One account,', 'any bank', ', verified in a minute.'],
        copy: 'Register with a phone number and an email, choose the bank that holds the account, and confirm it with a code. New accounts open at 0.00 EGP in this simulation.',
        stats: [['0.00', 'opening balance'], ['6', 'digit code'], ['2', 'banks to choose']],
      }}
      footer={<>Already registered? <Link to="/login" className="font-semibold text-brand">Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label className="label" htmlFor="fullName">Full name</label>
          <input id="fullName" className="input" value={form.fullName} onChange={update('fullName')} autoComplete="name" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="phone">Mobile number</label>
            <input id="phone" className={`input num ${touched && !phoneOk ? 'border-danger' : ''}`} inputMode="numeric" placeholder="01012345678" value={form.phone} onChange={update('phone')} autoComplete="tel" />
          </div>
          <div>
            <label className="label" htmlFor="bankId">Bank</label>
            <select id="bankId" className="input" value={form.bankId} onChange={update('bankId')}>
              <option value="bank-a">Nile Bank</option>
              <option value="bank-b">Horizon Bank</option>
              <option value="bank-c">Delta Bank</option>
              <option value="bank-d">Pyramid Bank</option>
              <option value="bank-e">Sahara Bank</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="email">Email address</label>
          <input id="email" type="email" className={`input ${touched && !emailOk ? 'border-danger' : ''}`} placeholder="you@gmail.com" value={form.email} onChange={update('email')} autoComplete="email" />
          <p className="mt-1 text-[11.5px] text-muted">One account per email. The verification code goes here.</p>
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" className="input" value={form.password} onChange={update('password')} autoComplete="new-password" />
          <div className="mt-2 flex items-center gap-1.5">
            {[0, 1, 2, 3].map((step) => (
              <span key={step} className="h-1.5 flex-1 rounded-full" style={{ background: form.password && score > step ? STRENGTH_COLOR[score] : '#E5E9F2' }} />
            ))}
            <span className="ms-1 w-16 text-[11px]" style={{ color: form.password ? STRENGTH_COLOR[score] : '#6B7280' }}>
              {form.password ? STRENGTH_LABEL[score] : ''}
            </span>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm password</label>
          <input id="confirm" type="password" className={`input ${form.confirm && !matches ? 'border-danger' : ''}`} value={form.confirm} onChange={update('confirm')} autoComplete="new-password" />
          {form.confirm ? (
            <p className={`mt-1 text-[11.5px] ${matches ? 'text-success' : 'text-danger'}`}>{matches ? 'Passwords match' : 'Passwords do not match yet'}</p>
          ) : null}
        </div>
        <p className="rounded-xl bg-canvas px-3 py-2 text-[11.5px] text-muted dark:bg-white/5">New accounts open with 0.00 EGP. This is a simulation: no real money moves.</p>
        {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : 'Create account'}</button>
      </form>
    </AuthShell>
  );
}
