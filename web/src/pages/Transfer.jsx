import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { api, REASON_TEXT, REASONS } from '../api';
import MoneyFlow from '../components/MoneyFlow';
import { Avatar, Spinner } from '../components/ui';
import { money, phone, time } from '../lib/format';

const STEPS = ['Recipient', 'Amount', 'Review'];

export default function Transfer() {
  const navigate = useNavigate();
  const { me } = useOutletContext();
  const [account, setAccount] = useState(null);
  const [beneficiaries, setBeneficiaries] = useState(null);
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [recipient, setRecipient] = useState(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    api.meAccount().then(setAccount);
    api.beneficiaries().then(setBeneficiaries);
    const params = new URLSearchParams(window.location.search);
    const to = params.get('to');
    if (!to) return;
    api
      .lookup(to)
      .then((found) => {
        if (found.length === 1) {
          setRecipient(found[0]);
          setStep(1);
        } else {
          setError(REASON_TEXT.RECIPIENT_NOT_FOUND);
        }
      })
      .catch(() => setError(REASON_TEXT.BANK_UNAVAILABLE));
  }, []);

  const flagged = account?.status === 'flagged';
  const value = Number(amount.replace(',', '.') || 0);
  const valid = value >= 1 && value <= (account?.balance ?? 0);

  const search = async (event) => {
    event.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const found = await api.lookup(query);
      setResults(found);
      if (found.length === 1) setRecipient(found[0]);
      if (found.length === 0) setError(REASON_TEXT.RECIPIENT_NOT_FOUND);
    } catch {
      setError(REASON_TEXT.BANK_UNAVAILABLE);
    } finally {
      setSearching(false);
    }
  };

  const submit = async () => {
    if (!recipient || !valid) return;
    setSending(true);
    setError(null);
    try {
      const outcome = await api.createTransfer({ toAccount: recipient.accountNumber, amount: value, idempotencyKey: crypto.randomUUID(), code: confirmCode || undefined });
      setResult(outcome);
      if (outcome?.status === 'confirm') setConfirmCode('');
    } finally {
      setSending(false);
    }
  };

  if (result && result.status === 'confirm') {
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <div className="card p-6">
          <div className="text-[11px] font-semibold uppercase tracking-[.14em] text-brand">New recipient</div>
          <h1 className="mt-2 text-[21px] font-bold">Confirm with a code</h1>
          <p className="mt-2 text-[12.5px] text-muted">
            This is the first transfer from this account to {recipient?.name}. A code was sent to {result.sentTo ?? 'the email on the account'};
            enter it to send {money(result.amount ?? value)}. The recipient is remembered afterwards.
          </p>
          <label className="label mt-4" htmlFor="confirm-code">Code from the email</label>
          <input
            id="confirm-code"
            className="input num"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={confirmCode}
            onChange={(event) => setConfirmCode(event.target.value.replace(/\D/g, ''))}
          />
          <div className="mt-4 flex gap-2">
            <button className="btn btn-primary flex-1" disabled={confirmCode.length !== 6 || sending} onClick={submit}>
              {sending ? 'Sending…' : 'Confirm and send'}
            </button>
            <button className="btn btn-ghost" onClick={() => setResult(null)}>Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  if (result) {
    const rejected = result.status === 'rejected';
    const fraud = result.reason === REASONS.FRAUD_SUSPECTED || result.reason === REASONS.ACCOUNT_FLAGGED;
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <div className="card overflow-hidden">
          <div className={`px-6 pt-6 text-center ${rejected ? 'text-danger' : 'text-ink'}`}>
            <div className={`mx-auto grid h-16 w-16 place-items-center rounded-full text-[26px] ${rejected ? 'bg-danger-soft' : 'bg-success-soft text-success'} animate-pop`}>
              {rejected ? '!' : '✓'}
            </div>
            <h1 className="mt-4 text-[21px] font-bold">{rejected ? 'Transfer rejected' : 'Transfer complete'}</h1>
            <div className="num mt-2 text-[34px] font-bold tracking-tight">{money(result.amount ?? value)}</div>
            <p className="mt-1 text-[12.5px] text-muted">
              {rejected ? REASON_TEXT[result.reason] ?? REASON_TEXT.BANK_UNAVAILABLE : `To ${recipient?.name} — ${recipient?.bank}`}
            </p>
          </div>

          <div className="px-4 pb-4 pt-5">
            <MoneyFlow status={rejected ? (fraud ? 'blocked' : 'idle') : 'done'} once latencyMs={rejected ? null : result.latencyMs} sender={account?.bank} receiver={recipient?.bank} compact />
          </div>

          <div className="divide-y divide-line border-t border-line px-5 dark:divide-white/10 dark:border-white/10">
            {!rejected && (
              <>
                <Row label="Transfer ID" value={result.transferId} mono />
                <Row label="Reference" value={result.reference} mono />
                <Row label="Time" value={time(result.createdAt)} />
                <Row label="Remaining balance" value={money(result.balance ?? account?.balance ?? 0)} />
              </>
            )}
            {rejected && <Row label="Rejection code" value={result.reason} mono />}
            {rejected && <Row label="Attempted at" value={time(result.createdAt)} />}
          </div>

          <div className="flex gap-2 p-4">
            <Link to="/" className="btn btn-ghost flex-1">Home</Link>
            <button
              className="btn btn-primary flex-1"
              onClick={() => {
                setResult(null);
                setStep(0);
                setRecipient(null);
                setAmount('');
                setQuery('');
                api.meAccount().then(setAccount);
              }}
            >
              New transfer
            </button>
          </div>
        </div>

        {fraud && (
          <div className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-[12.5px] text-danger">
            <strong className="block">Account flagged for review</strong>
            <p className="mt-1 opacity-80">{REASON_TEXT.ACCOUNT_FLAGGED}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-[21px] font-bold">Instant transfer</h1>
        <span className="chip bg-success-soft text-success">Settles in seconds</span>
      </div>

      {flagged && (
        <div className="rounded-2xl border border-danger/30 bg-danger-soft p-3.5 text-[12.5px] text-danger">
          This account is under security review and transfers are blocked.
        </div>
      )}

      <div className="flex gap-2">
        {STEPS.map((label, index) => (
          <div key={label} className="flex-1">
            <div className={`h-1 rounded-full ${index <= step ? 'bg-brand' : 'bg-line dark:bg-white/10'}`} />
            <div className={`mt-1.5 text-[11px] ${index === step ? 'text-brand' : 'text-muted'}`}>{index + 1}. {label}</div>
          </div>
        ))}
      </div>

      {step === 0 && (
        <div className="card space-y-4 p-4">
          <form onSubmit={search} className="flex gap-2">
            <input
              className="input num flex-1"
              placeholder="Account number or name"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              inputMode="search"
            />
            <button className="btn btn-ghost" disabled={searching}>{searching ? <Spinner className="border-brand/30 border-t-brand" /> : 'Search'}</button>
          </form>

          {error && <p className="text-[12px] text-danger">{error}</p>}

          {results.length > 0 && (
            <div className="space-y-2">
              {results.map((item) => (
                <button
                  key={item.accountNumber}
                  onClick={() => setRecipient(item)}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition ${recipient?.accountNumber === item.accountNumber ? 'border-brand bg-brand-soft/60' : 'border-line hover:border-brand/40 dark:border-white/10'}`}
                >
                  <Avatar name={item.name} size={36} />
                  <span className="flex-1">
                    <span className="block text-[13px] font-semibold">{item.name}</span>
                    <span className="num block text-[11.5px] text-muted">{item.bank} · {phone(item.accountNumber)}</span>
                  </span>
                  {recipient?.accountNumber === item.accountNumber && <span className="text-brand">✓</span>}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-3">
            <span className="text-[12px] text-muted">or pick a saved beneficiary</span>
            <span className="h-px flex-1 bg-line dark:bg-white/10" />
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto">
            {beneficiaries === null && <div className="h-14 animate-pulse rounded-2xl bg-canvas dark:bg-white/5" />}
            {beneficiaries?.length === 0 && <p className="py-4 text-center text-[12px] text-muted">No saved beneficiaries yet.</p>}
            {beneficiaries?.map((item) => (
              <button
                key={item.id}
                onClick={() => setRecipient(item)}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition ${recipient?.accountNumber === item.accountNumber ? 'border-brand bg-brand-soft/60' : 'border-line hover:border-brand/40 dark:border-white/10'}`}
              >
                <Avatar name={item.name} size={36} />
                <span className="flex-1">
                  <span className="block text-[13px] font-semibold">{item.name}</span>
                  <span className="num block text-[11.5px] text-muted">{item.bank} · {phone(item.accountNumber)}</span>
                </span>
              </button>
            ))}
          </div>

          <button className="btn btn-primary w-full" disabled={!recipient || flagged} onClick={() => setStep(1)}>Continue</button>
        </div>
      )}

      {step === 1 && recipient && (
        <div className="card space-y-5 p-5">
          <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line p-3 dark:border-white/15">
            <Avatar name={recipient.name} size={36} />
            <div className="flex-1">
              <div className="text-[13px] font-semibold">{recipient.name}</div>
              <div className="text-[11.5px] text-muted">{recipient.bank}</div>
            </div>
            <button className="text-[12px] text-brand" onClick={() => setStep(0)}>Change</button>
          </div>

          <div className="text-center">
            <div className="text-[12px] text-muted">Amount</div>
            <div className="mt-1 flex items-baseline justify-center gap-2">
              <input
                autoFocus
                className="num w-40 bg-transparent text-center text-[42px] font-bold tracking-tight outline-none"
                value={amount}
                inputMode="decimal"
                placeholder="0.00"
                onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ''))}
              />
              <span className="text-[15px] text-muted">EGP</span>
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {[100, 250, 500, 1000].map((quick) => (
                <button key={quick} onClick={() => setAmount(String(quick))} className="rounded-full border border-line px-3 py-1 text-[12px] text-muted hover:border-brand/50 hover:text-brand dark:border-white/10">
                  {quick}
                </button>
              ))}
            </div>
            <p className="num mt-3 text-[11.5px] text-muted">Available: {money(account?.balance ?? 0)}</p>
          </div>

          <div>
            <label className="label" htmlFor="note">Note (optional)</label>
            <input id="note" className="input" maxLength={140} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. October rent" />
          </div>

          {!valid && amount && <p className="text-[12px] text-danger">{value < 1 ? 'Minimum is EGP 1.00' : 'That is more than your available balance'}</p>}

          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={() => setStep(0)}>Back</button>
            <button className="btn btn-primary flex-1" disabled={!valid} onClick={() => setStep(2)}>Review</button>
          </div>
        </div>
      )}

      {step === 2 && recipient && (
        <div className="card space-y-4 p-5">
          <h2 className="text-[14.5px] font-bold">Confirm transfer</h2>
          <div className="divide-y divide-line text-[13px] dark:divide-white/10">
            <Row label="To" value={`${recipient.name} — ${recipient.bank}`} />
            <Row label="Recipient account" value={phone(recipient.accountNumber)} mono />
            <Row label="Amount" value={money(value)} />
            <Row label="Fee" value="0.00 EGP" />
            {note && <Row label="Note" value={note} />}
            <Row label="Total" value={money(value)} bold />
          </div>

          <MoneyFlow compact status={sending ? 'sending' : 'idle'} sender={account?.bank} receiver={recipient.bank} />
          <p className="text-[11.5px] leading-relaxed text-muted">
            The central server checks the balance, calls the fraud check, then carries the transfer over the FYNZA IPN until it reaches the recipient's bank.
          </p>

          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={() => setStep(1)} disabled={sending}>Back</button>
            <button className="btn btn-primary flex-1" onClick={submit} disabled={sending || flagged}>
              {sending ? <Spinner /> : null}
              {sending ? 'Sending…' : 'Confirm transfer'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value, mono, bold }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-muted">{label}</span>
      <span className={`${mono ? 'num text-[11.5px]' : ''} ${bold ? 'text-[15px] font-bold' : 'font-semibold'} max-w-[60%] truncate text-end`}>{value}</span>
    </div>
  );
}
