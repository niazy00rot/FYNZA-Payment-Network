import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { registerAccount } from '../api';
import LoginShell from '../components/LoginShell';
import Select from '../components/Select';
import { Spinner } from '../components/ui';
import { STRENGTH_LABEL, passwordProblem, passwordScore } from '../lib/password';

// Same four steps as the shared meter, in this system's status colours.
const BAR_COLOR = ['var(--color-danger)', 'var(--color-danger)', 'var(--color-warn)', 'var(--color-brand)', 'var(--color-success)'];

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
      await registerAccount({ phone: form.phone, email: form.email, fullName: form.fullName, password: form.password, bankId: form.bankId });
      navigate(`/verify?phone=${encodeURIComponent(form.phone)}`, { replace: true });
    } catch (err) {
      const known = {
        PHONE_TAKEN: 'That phone number is already registered. Sign in instead.',
        EMAIL_TAKEN: 'That email address is already registered.',
        INVALID_PHONE: 'Enter a valid Egyptian mobile number, for example 01012345678.',
        INVALID_EMAIL: 'Enter a valid email address.',
        WEAK_PASSWORD: 'Use at least 8 characters with a capital letter or a number.',
        INVALID_NAME: 'Enter the account holder name.',
      };
      setError(known[err.code] ?? 'Could not create the account. Check the details and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <LoginShell
      title="Open an account"
      subtitle="A mobile number, an email, and the bank that holds the account."
      footer={
        <>
          Already have an account? <Link to="/login" className="font-semibold text-brand underline decoration-brand decoration-2 underline-offset-4">Sign in</Link>
          {' · '}
          <Link to="/forgot" className="text-muted underline decoration-line underline-offset-4 hover:text-ink">Forgot password?</Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-6" noValidate>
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
            <Select
              id="bankId"
              label="Bank"
              value={form.bankId}
              onChange={update('bankId')}
              options={[
                { value: 'bank-a', label: 'Nile Bank' },
                { value: 'bank-b', label: 'Horizon Bank' },
                { value: 'bank-c', label: 'Delta Bank' },
                { value: 'bank-d', label: 'Atlas Bank' },
                { value: 'bank-e', label: 'Suez Bank' },
              ]}
            />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="email">Email address</label>
          <input id="email" type="email" className={`input ${touched && !emailOk ? 'border-danger' : ''}`} placeholder="you@gmail.com" value={form.email} onChange={update('email')} autoComplete="email" />
          <p className="mt-2 text-[11px] text-muted">One account per email. The code goes here.</p>
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" type="password" className="input" value={form.password} onChange={update('password')} autoComplete="new-password" />
          <div className="mt-2 flex items-center gap-1.5">
            {[0, 1, 2, 3].map((step) => (
              <span key={step} className="h-1.5 flex-1 rounded-full" style={{ background: form.password && score > step ? BAR_COLOR[score] : 'var(--color-line)' }} />
            ))}
            <span className="ms-1 w-16 text-[11px]" style={{ color: form.password ? BAR_COLOR[score] : 'var(--color-muted)' }}>
              {form.password ? STRENGTH_LABEL[score] : ''}
            </span>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm password</label>
          <input id="confirm" type="password" className={`input ${form.confirm && !matches ? 'border-danger' : ''}`} value={form.confirm} onChange={update('confirm')} autoComplete="new-password" />
          {form.confirm ? (
            <p className={`mt-1 text-[13px] ${matches ? 'text-success' : 'text-danger'}`}>{matches ? 'Passwords match' : 'Passwords do not match yet'}</p>
          ) : null}
        </div>
        {error ? <p className="text-[13px] text-danger">{error}</p> : null}
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : 'Create account'}</button>
      </form>
    </LoginShell>
  );
}
