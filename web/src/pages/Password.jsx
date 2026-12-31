import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Spinner } from '../components/ui';
import { STRENGTH_COLOR, STRENGTH_LABEL, passwordProblem, passwordScore } from '../lib/password';

/** Every refusal the server can name gets its own English line here. */
const TEXT = {
  PASSWORD_CURRENT_INVALID: 'That is not the current password on this account.',
  PASSWORD_UNCHANGED: 'The new password is the same as the current one. Choose a different one.',
  PASSWORD_TOO_WEAK: 'Use at least 8 characters, with a capital letter or a number.',
  PASSWORD_RULE: 'Use at least 8 characters, with a capital letter or a number.',
  UNAUTHORIZED: 'Your session ended. Sign in again.',
  SESSION_EXPIRED: 'Your session ended. Sign in again.',
};

export default function Password() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState(null);
  const [changed, setChanged] = useState(null);
  const [busy, setBusy] = useState(false);

  const score = passwordScore(next);
  const matches = repeat.length > 0 && repeat === next;

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    setChanged(null);
    const problem = passwordProblem(next);
    if (problem) { setError(problem); return; }
    if (!matches) { setError('The two new passwords do not match.'); return; }
    if (next === current) { setError(TEXT.PASSWORD_UNCHANGED); return; }
    setBusy(true);
    try {
      const result = await api.changePassword({ currentPassword: current, newPassword: next });
      setChanged(result?.sessionsEnded ?? 0);
      setCurrent(''); setNext(''); setRepeat('');
    } catch (err) {
      setError(TEXT[err.code] ?? 'The password was not changed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">
      <header className="page-head">
        <div className="page-head-main">
          <span className="eyebrow">Security</span>
          <h1 className="chic-page-title">Password</h1>
          <p className="page-line">The password this account signs in with. The current one is needed before a new one is set, and every other device is signed out when it changes.</p>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">What changing it does</div>
            <ul className="rail-list">
              <li>The current password is needed before a new one is set.</li>
              <li>Every other device is signed out when it changes.</li>
              <li>Use at least 8 characters, with a capital letter or a number.</li>
            </ul>
          </section>
        </aside>

        <div className="order-1 space-y-4 lg:order-1">
          {changed !== null ? (
            <p className="rounded-xl bg-success-soft px-3 py-2 text-[13px] text-success">
              Password changed. {changed === 0 ? 'No other device was signed in.' : `${changed} other session${changed === 1 ? '' : 's'} signed out.`} This device stays signed in.
            </p>
          ) : null}

          <form onSubmit={submit} className="card space-y-5 p-5 sm:p-6" noValidate>
            <div>
              <label className="label block" htmlFor="current">Current password</label>
              <input id="current" type="password" className="input mt-1.5 w-full" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" />
            </div>
            <div>
              <label className="label block" htmlFor="next">New password</label>
              <input id="next" type="password" className="input mt-1.5 w-full" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" />
              <div className="mt-2 flex items-center gap-1.5">
                {[0, 1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className="h-1.5 flex-1 rounded-full bg-line dark:bg-white/10"
                    style={next && score > step ? { background: STRENGTH_COLOR[score] } : undefined}
                  />
                ))}
                <span className="ms-1 w-16 text-[11px]" style={{ color: next ? STRENGTH_COLOR[score] : 'rgba(102,112,137,.7)' }}>
                  {next ? STRENGTH_LABEL[score] : ''}
                </span>
              </div>
            </div>
            <div>
              <label className="label block" htmlFor="repeat">Repeat new password</label>
              <input id="repeat" type="password" className={`input mt-1.5 w-full ${repeat && !matches ? 'border-danger' : ''}`} value={repeat} onChange={(event) => setRepeat(event.target.value)} autoComplete="new-password" />
              {repeat ? (
                <p className={`mt-1.5 text-[13px] ${matches ? 'text-success' : 'text-danger'}`}>{matches ? 'Passwords match' : 'Passwords do not match yet'}</p>
              ) : null}
            </div>
            {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : 'Change password'}</button>
              <Link to="/sessions" className="btn btn-ghost">Sessions and devices</Link>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
