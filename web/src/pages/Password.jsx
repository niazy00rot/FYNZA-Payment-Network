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
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <div className="section-label">Security</div>
        <h1 className="mt-1 t-2xl fw-700">Password</h1>
        <p className="mt-1.5 t-sm text-muted dark:text-white/50">The password this account signs in with. The current one is needed before a new one is set, and every other device is signed out when it changes.</p>
      </header>

      {changed !== null ? (
        <p className="rounded-xl bg-success-soft px-3 py-2 text-[12.5px] text-success">
          Password changed. {changed === 0 ? 'No other device was signed in.' : `${changed} other session${changed === 1 ? '' : 's'} signed out.`} This device stays signed in.
        </p>
      ) : null}

      <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
        <div>
          <label className="label" htmlFor="current">Current password</label>
          <input id="current" type="password" className="input" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" />
        </div>
        <div>
          <label className="label" htmlFor="next">New password</label>
          <input id="next" type="password" className="input" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" />
          <div className="mt-2 flex items-center gap-1.5">
            {[0, 1, 2, 3].map((step) => (
              <span
                key={step}
                className="h-1.5 flex-1 rounded-full bg-line dark:bg-white/10"
                style={next && score > step ? { background: STRENGTH_COLOR[score] } : undefined}
              />
            ))}
            <span className="ms-1 w-16 t-2xs" style={{ color: next ? STRENGTH_COLOR[score] : 'rgba(102,112,137,.7)' }}>
              {next ? STRENGTH_LABEL[score] : ''}
            </span>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="repeat">Repeat new password</label>
          <input id="repeat" type="password" className={`input ${repeat && !matches ? 'border-danger' : ''}`} value={repeat} onChange={(event) => setRepeat(event.target.value)} autoComplete="new-password" />
          {repeat ? (
            <p className={`mt-1 text-[11.5px] ${matches ? 'text-success' : 'text-danger'}`}>{matches ? 'Passwords match' : 'Passwords do not match yet'}</p>
          ) : null}
        </div>
        {error ? <p className="t-sm text-danger">{error}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : 'Change password'}</button>
          <Link to="/sessions" className="btn btn-ghost">Sessions and devices</Link>
        </div>
      </form>
    </div>
  );
}
