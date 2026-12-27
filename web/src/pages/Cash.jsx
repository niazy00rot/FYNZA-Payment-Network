import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, REASON_TEXT } from '../api';
import { money } from '../lib/format';

export default function Cash({ mode }) {
  const deposit = mode === 'deposit';
  const [account, setAccount] = useState(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const [limit, setLimit] = useState(null);

  useEffect(() => {
    api.meAccount().then(setAccount).catch(() => {});
    api.limit().then((data) => setLimit(data?.limitMinor ?? data?.limit?.limitMinor ?? null)).catch(() => {});
  }, []);

  const value = Number(String(amount).replace(',', '.') || 0);
  const valid = value >= 1 && value <= 1000000 && (deposit || value <= (account?.balance ?? 0));
  const overLimit = !deposit && limit ? value > limit / 100 : false;

  const submit = async (event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = deposit ? await api.deposit({ amount: value, note }) : await api.withdraw({ amount: value, note });
      setResult(response);
    } catch (err) {
      if (err.code === 'ABOVE_WITHDRAWAL_LIMIT') {
        setError(`That amount is above your withdrawal limit of ${money((err.body?.limitMinor ?? 0) / 100)} EGP. Raise your limit on the Limits page, then try again.`);
      } else {
        setError(REASON_TEXT[err.code] ?? REASON_TEXT.SOMETHING_WENT_WRONG ?? 'That did not go through.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header>
        <div className="eyebrow">{deposit ? 'Deposit' : 'Withdraw'}</div>
        <h1 className="display mt-1 text-[26px]">{deposit ? 'Put money in' : 'Take money out'}</h1>
        <p className="mt-1.5 text-[13px] text-muted">
          {deposit
            ? 'Money arrives in the account immediately. No approval, no fee.'
            : 'A withdrawal clears at once. If the amount is above your limit, raise the limit on the Limits page and try again.'}
        </p>
      </header>

      {result ? (
        <section className="card p-6">
          <div className="text-[15px] font-bold">{result.status === 'pending' ? 'Waiting for approval' : deposit ? 'Deposit complete' : 'Withdrawal complete'}</div>
          <p className="mt-1 text-[12.5px] text-muted">
            {'The money has moved and the receipt is on its way to your email.'}
          </p>
          <dl className="mt-4 space-y-2 text-[13px]">
            <div className="flex justify-between"><dt className="text-muted">Reference</dt><dd className="num font-semibold">{result.reference}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Amount</dt><dd className="num font-semibold">{money(result.amountMinor / 100)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Status</dt><dd className="font-semibold capitalize">{result.status}</dd></div>
            {result.balanceMinor !== undefined ? (
              <div className="flex justify-between"><dt className="text-muted">Balance after</dt><dd className="num font-semibold">{money(result.balanceMinor / 100)}</dd></div>
            ) : null}
          </dl>
          <div className="mt-5 flex gap-2">
            <Link to="/" className="btn btn-ghost flex-1">Home</Link>
            <button className="btn btn-primary flex-1" onClick={() => { setResult(null); setAmount(''); setNote(''); }}>Another</button>
          </div>
        </section>
      ) : (
        <form onSubmit={submit} className="card space-y-4 p-5 sm:p-6">
          <label className="block">
            <span className="text-[12px] font-semibold text-muted">Amount (EGP)</span>
            <input
              className="input num mt-1.5 w-full text-[18px]"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              autoFocus
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-semibold text-muted">Note (optional)</span>
            <input className="input mt-1.5 w-full" value={note} onChange={(event) => setNote(event.target.value)} maxLength={140} />
          </label>

          <dl className="space-y-1.5 rounded-xl bg-canvas px-3 py-2.5 text-[12.5px] dark:bg-white/5">
            <div className="flex justify-between"><dt className="text-muted">Fee</dt><dd className="num font-semibold">{money(0)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">{deposit ? 'New balance' : 'Balance now'}</dt><dd className="num font-semibold">{account ? money(deposit ? (account.balance ?? 0) + value : account.balance ?? 0) : '…'}</dd></div>
            {!deposit && limit ? <div className="flex justify-between"><dt className="text-muted">Withdrawal limit</dt><dd className="num font-semibold">{money(limit / 100)}</dd></div> : null}
          </dl>

          {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}

          {overLimit ? <p className="rounded-xl bg-brand/10 px-3 py-2 text-[12.5px] text-brand">That is above your withdrawal limit. Raise it on the <a className="font-semibold underline" href="/limits">Limits</a> page, then try again.</p> : null}
          <button className="btn btn-primary w-full" disabled={!valid || busy || overLimit}>
            {busy ? 'Working…' : deposit ? 'Deposit' : 'Withdraw'}
          </button>
        </form>
      )}
    </div>
  );
}
