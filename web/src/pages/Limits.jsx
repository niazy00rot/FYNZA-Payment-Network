import { useEffect, useState } from 'react';
import { api } from '../api';

import { minorMoney } from '../lib/format';
const egp = (minor) => minorMoney(minor, false);

export default function Limits() {
  const [snapshot, setSnapshot] = useState(null);
  const [amount, setAmount] = useState('');
  const [stage, setStage] = useState('idle');
  const [code, setCode] = useState('');
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.limit().then(setSnapshot).catch(() => setSnapshot(null));
  useEffect(() => { load(); }, []);

  const request = async () => {
    const minor = Math.round(Number(amount) * 100);
    if (!Number.isFinite(minor) || minor < 10_000) { setNote('Enter a limit of at least 100 EGP.'); return; }
    setBusy(true); setNote(null);
    try {
      const sent = await api.requestLimitChange(minor);
      setStage('code');
      setNote(`A code went to ${sent.sentTo}. It expires in ${Math.round(sent.expiresInSeconds / 60)} minutes.`);
    } catch (err) {
      setNote(
        err.code === 'OTP_RATE_LIMITED'
          ? 'Too many codes asked for in a short time. Wait a few minutes and try again.'
          : err.code === 'EMAIL_MISSING'
            ? 'That account has no email address on file, so the code cannot be sent.'
            : err.code === 'INVALID_LIMIT'
              ? 'Choose a limit between 100 and 1,000,000 EGP.'
              : 'The code could not be sent. Try again in a moment.',
      );
    } finally { setBusy(false); }
  };

  const confirm = async () => {
    const minor = Math.round(Number(amount) * 100);
    setBusy(true); setNote(null);
    try {
      const result = await api.confirmLimitChange(minor, code);
      setSnapshot(result.limit);
      setStage('idle'); setCode(''); setAmount('');
      setNote('Your daily limit is updated.');
    } catch (err) {
      setNote(err.code === 'OTP_INVALID' ? 'That code is not correct.' : err.code === 'OTP_EXPIRED' ? 'That code expired. Request a new one.' : 'Could not change the limit.');
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">
      <header className="page-head">
        <div className="page-head-main">
          <span className="eyebrow">Limits</span>
          <h1 className="chic-page-title">Daily transfer limit</h1>
          <p className="page-line">How much this account can send in one day. Changing it needs a code from the email on the account.</p>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">How the limit works</div>
            <ul className="rail-list">
              <li>The limit is how much this account can send in one day.</li>
              <li>Changing it needs a code from the email on the account.</li>
            </ul>
          </section>
        </aside>

        <div className="order-1 space-y-5 lg:order-1">
          {snapshot ? (
            <div className="card p-5">
              <div className="grid gap-5 sm:grid-cols-3">
                <div>
                  <div className="label">Today's limit</div>
                  <div className="num mt-1 text-[24px] font-bold">{egp(snapshot.limitMinor)} EGP</div>
                </div>
                <div>
                  <div className="label">Sent today</div>
                  <div className="num mt-1 text-[24px] font-bold">{egp(snapshot.sentMinor)} EGP</div>
                </div>
                <div>
                  <div className="label">Remaining</div>
                  <div className="num mt-1 text-[24px] font-bold text-success">{egp(snapshot.remainingMinor)} EGP</div>
                </div>
              </div>
              <div className="chic-limit-bar" role="img" aria-label="share of today's limit used">
                <span style={{ width: `${Math.min(100, Math.max(2, (Number(snapshot.sentMinor) / Math.max(1, Number(snapshot.limitMinor))) * 100))}%` }} />
              </div>
              <p className="mt-3 text-[13px] text-muted">Resets at midnight, Cairo time. {snapshot.isCustom ? 'This account has its own limit.' : 'This account uses the platform default.'}</p>
            </div>
          ) : null}

          <div className="card space-y-3 p-5">
            <label className="label block" htmlFor="limit">New daily limit in EGP</label>
            <input id="limit" className="input num w-full" inputMode="decimal" placeholder="20000" value={amount} onChange={(event) => setAmount(event.target.value)} disabled={stage === 'code'} />
            {stage === 'idle' ? (
              <button className="btn btn-primary w-full sm:w-auto" onClick={request} disabled={busy}>Send code to my email</button>
            ) : (
              <>
                <label className="label block" htmlFor="code">Code from the email</label>
                <input id="code" className="input num w-full" inputMode="numeric" maxLength={6} placeholder="000000" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
                <div className="flex gap-2">
                  <button className="btn btn-primary" onClick={confirm} disabled={busy || code.length !== 6}>Confirm new limit</button>
                  <button className="btn btn-ghost" onClick={() => { setStage('idle'); setCode(''); }}>Cancel</button>
                </div>
              </>
            )}
            {note ? <p className="rounded-xl bg-canvas px-3 py-2 text-[13px] dark:bg-white/5">{note}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
