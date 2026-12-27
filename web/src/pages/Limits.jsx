import { useEffect, useState } from 'react';
import { api } from '../api';

const egp = (minor) => (Number(minor) / 100).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
      setNote(err.body?.message ?? 'Could not send the code.');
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
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <h1 className="text-[21px] font-bold">Daily transfer limit</h1>
        <p className="mt-1 text-[12.5px] text-muted">How much this account can send in one day. Changing it needs a code from the email on the account.</p>
      </header>

      {snapshot ? (
        <div className="card p-5">
          <div className="flex flex-wrap gap-8">
            <div><div className="text-[11px] uppercase tracking-wide text-muted">Today's limit</div><div className="num mt-1 text-[24px] font-bold">{egp(snapshot.limitMinor)} EGP</div></div>
            <div><div className="text-[11px] uppercase tracking-wide text-muted">Sent today</div><div className="num mt-1 text-[24px] font-bold">{egp(snapshot.sentMinor)} EGP</div></div>
            <div><div className="text-[11px] uppercase tracking-wide text-muted">Remaining</div><div className="num mt-1 text-[24px] font-bold text-success">{egp(snapshot.remainingMinor)} EGP</div></div>
          </div>
          <p className="mt-3 text-[12px] text-muted">Resets at midnight, Cairo time. {snapshot.isCustom ? 'This account has its own limit.' : 'This account uses the platform default.'}</p>
        </div>
      ) : null}

      <div className="card space-y-3 p-5">
        <label className="label" htmlFor="limit">New daily limit in EGP</label>
        <input id="limit" className="input num" inputMode="decimal" placeholder="20000" value={amount} onChange={(event) => setAmount(event.target.value)} disabled={stage === 'code'} />
        {stage === 'idle' ? (
          <button className="btn btn-primary" onClick={request} disabled={busy}>Send code to my email</button>
        ) : (
          <>
            <label className="label" htmlFor="code">Code from the email</label>
            <input id="code" className="input num" inputMode="numeric" maxLength={6} placeholder="000000" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={confirm} disabled={busy || code.length !== 6}>Confirm new limit</button>
              <button className="btn btn-ghost" onClick={() => { setStage('idle'); setCode(''); }}>Cancel</button>
            </div>
          </>
        )}
        {note ? <p className="rounded-xl bg-canvas px-3 py-2 text-[12.5px] dark:bg-white/5">{note}</p> : null}
      </div>
    </div>
  );
}
