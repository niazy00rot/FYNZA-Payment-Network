import { Icon } from '../components/Icon';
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
  const [keyImage, setKeyImage] = useState(null);
  const [keyName, setKeyName] = useState('');
  const [result, setResult] = useState(null);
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
    } catch (err) {
      // a missing account is not a bank outage, and the words are ours: the
      // server's sentence can arrive in Arabic and this screen speaks English
      const code = err?.code ?? '';
      setError(
        code === 'RECIPIENT_NOT_FOUND' || err?.status === 404
          ? REASON_TEXT.RECIPIENT_NOT_FOUND
          : code === 'INVALID_PHONE' || code === 'INVALID_QUERY'
            ? 'Enter a mobile number, an account number, or a name to search for.'
            : REASON_TEXT.BANK_UNAVAILABLE,
      );
    } finally {
      setSearching(false);
    }
  };

  const submit = async () => {
    if (!recipient || !valid) return;
    if (!keyImage) {
      setError('Upload your FYNZA transfer key image to send this transfer. You can download it from Home.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const outcome = await api.createTransfer({ toAccount: recipient.phone || recipient.accountNumber, amount: value, idempotencyKey: crypto.randomUUID(), keyImage: keyImage || undefined });
      setResult(outcome);
    } finally {
      setSending(false);
    }
  };


  if (result && result.status === 'held') {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <div className="card overflow-hidden">
          <div className="px-6 pt-6 text-center">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-warn-soft text-[24px] text-warn animate-pop">!</div>
            <h1 className="mt-4 text-[19px] font-bold">Held for a security check</h1>
            <div className="num mt-2 text-[42px] font-bold tracking-tight">{money(result.amount ?? value)}</div>
            <p className="mt-1 text-[13px] text-muted">
              Nothing has left your account. An operator reviews this transfer and decides whether it goes through.
            </p>
            {/* the route, frozen: the pulse stopped where the money stopped */}
            <div className="route-strip mt-5 text-start">
              <div className="route-node">
                <span className="route-dot route-dot--me" aria-hidden="true" />
                <span className="route-name">You</span>
                <span className="route-sub">{account ? phone(account.accountNumber) : ''}</span>
              </div>
              <div className="route-line route-line--stopped" aria-hidden="true"><span className="route-pulse" /></div>
              <div className="route-node route-node--end">
                <span className="route-dot" aria-hidden="true" />
                <span className="route-name">{recipient?.name ?? 'Recipient'}</span>
                <span className="route-sub">stopped here</span>
              </div>
            </div>
          </div>
          <div className="divide-y divide-line border-t border-line px-5 dark:divide-white/10 dark:border-white/10">
            <Row label="Reference" value={result.reference} mono />
            <Row label="Time" value={time(result.createdAt)} />
            {result.risk?.score != null && <Row label="Risk score" value={`${(result.risk.score * 100).toFixed(1)}% (holds above ${(result.risk.threshold * 100).toFixed(1)}%)`} mono />}
            {(result.risk?.reasons ?? []).map((reason) => <Row key={reason} label="Why" value={reason} />)}
          </div>
          <div className="flex gap-2 p-4">
            <Link to="/" className="btn btn-ghost flex-1">Home</Link>
            <Link to="/history" className="btn btn-primary flex-1">See history</Link>
          </div>
        </div>
      </div>
    );
  }

  if (result) {
    const rejected = result.status === 'rejected';
    const fraud = result.reason === REASONS.FRAUD_SUSPECTED || result.reason === REASONS.ACCOUNT_FLAGGED;
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <div className="card overflow-hidden">
          <div className={`px-6 pt-6 text-center ${rejected ? 'text-danger' : 'text-ink'}`}>
            <div className={`mx-auto grid h-16 w-16 place-items-center rounded-full text-[24px] ${rejected ? 'bg-danger-soft' : 'bg-success-soft text-success'} animate-pop`}>
              <Icon name={rejected ? 'alert' : 'check'} size={14} />
            </div>
            <h1 className="mt-4 text-[19px] font-bold">{rejected ? 'Transfer rejected' : 'Transfer complete'}</h1>
            <div className="num mt-2 text-[42px] font-bold tracking-tight">{money(result.amount ?? value)}</div>
            <p className="mt-1 text-[13px] text-muted">
              {rejected ? result.message ?? REASON_TEXT[result.reason] ?? REASON_TEXT.BANK_UNAVAILABLE : `To ${recipient?.name} — ${recipient?.bank}`}
            </p>
            {/* the route, arrived: the money finished the path it started on */}
            <div className="route-strip mt-5 text-start">
              <div className="route-node">
                <span className="route-dot route-dot--me" aria-hidden="true" />
                <span className="route-name">You</span>
                <span className="route-sub">{account ? phone(account.accountNumber) : ''}</span>
              </div>
              <div className={`route-line ${rejected ? 'route-line--stopped' : 'route-line--arrived'}`} aria-hidden="true"><span className="route-pulse" /></div>
              <div className="route-node route-node--end">
                <span className="route-dot route-dot--done" aria-hidden="true" />
                <span className="route-name">{recipient?.name ?? 'Recipient'}</span>
                <span className="route-sub">{rejected ? 'never left' : 'arrived'}</span>
              </div>
            </div>
          </div>

          <div className="route-panel mx-4 mb-4 mt-5">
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
          <div className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-[13px] text-danger">
            <strong className="block">Account flagged for review</strong>
            <p className="mt-1 opacity-80">{REASON_TEXT.ACCOUNT_FLAGGED}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="page-head">
        <div className="page-head-main">
          <div className="eyebrow">Transfer</div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="chic-page-title">Instant transfer</h1>
            <span className="chip bg-success-soft text-success">Settles in seconds</span>
          </div>
          <p className="page-line">Money leaves this account and lands in the recipient's bank. The route stays on screen the whole way, so you can see where the money is.</p>
        </div>
      </header>

      {flagged && (
        <div className="rounded-2xl border border-danger/30 bg-danger-soft p-3.5 text-[13px] text-danger">
          This account is under security review and transfers are blocked.
        </div>
      )}

      <div className="page-grid">
        {/* the route and the plain account of what happens next, kept beside the
            form on a wide screen and above it on a phone */}
        <aside className="page-rail order-1 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">The route</div>
            <div className="route-strip mt-3">
              <div className="route-node">
                <span className="route-dot route-dot--me" aria-hidden="true" />
                <span className="route-name">You</span>
                <span className="route-sub">{account ? phone(account.accountNumber) : ''}</span>
              </div>
              <div className={`route-line ${sending ? 'route-line--live' : ''}`} aria-hidden="true">
                <span className="route-pulse" />
              </div>
              <div className="route-node route-node--end">
                <span className="route-dot" aria-hidden="true" />
                <span className="route-name">{recipient?.name ?? 'Recipient'}</span>
                <span className="route-sub">{recipient?.bank ?? 'not chosen yet'}</span>
              </div>
            </div>
          </section>
          <section className="card p-4">
            <div className="rail-title">When you confirm</div>
            <p className="rail-note">
              The central server checks the balance, calls the fraud check, then carries the transfer over the FYNZA IPN until it reaches the recipient's bank.
            </p>
          </section>
        </aside>

        <div className="order-2 space-y-5 lg:order-1">
          <div className="flex gap-2">
            {STEPS.map((label, index) => (
              <div key={label} className="flex-1">
                <div className={`text-[13px] ${index === step ? 'text-brand' : 'text-muted'} ${index < step ? 'font-semibold' : ''}`}>{index + 1}. {label}</div>
                <div className={`step-bar ${index <= step ? 'step-bar--on' : ''}`} />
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

          {error && <p className="text-[13px] text-danger">{error}</p>}

          {results.length > 0 && (
            <div className="space-y-2">
              {results.map((item) => (
                <button
                  key={item.accountNumber}
                  onClick={() => setRecipient(item)}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition ${recipient?.accountNumber === item.accountNumber ? 'border-brand bg-brand-soft/60 dark:border-brand/70 dark:bg-brand/25' : 'border-line hover:border-brand/40 dark:border-white/10'}`}
                >
                  <span className="flex-1">
                    <span className="block text-[13px] font-semibold">{item.name}</span>
                    <span className="num block text-[13px] text-muted">{item.bank} · {phone(item.accountNumber)}</span>
                  </span>
                  {recipient?.accountNumber === item.accountNumber && <span className="text-brand"><Icon name="check" size={14} /></span>}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-3">
            <span className="text-[13px] text-muted">or pick a saved beneficiary</span>
            <span className="h-px flex-1 bg-line dark:bg-white/10" />
          </div>

          <div className="space-y-2">
            {beneficiaries === null && <div className="h-14 animate-pulse rounded-2xl bg-canvas dark:bg-white/5" />}
            {beneficiaries?.length === 0 && <p className="py-4 text-center text-[13px] text-muted">No saved beneficiaries yet.</p>}
            {beneficiaries?.map((item) => (
              <button
                key={item.id}
                onClick={() => setRecipient(item)}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition ${recipient?.accountNumber === item.accountNumber ? 'border-brand bg-brand-soft/60 dark:border-brand/70 dark:bg-brand/25' : 'border-line hover:border-brand/40 dark:border-white/10'}`}
              >
                <span className="flex-1">
                  <span className="block text-[13px] font-semibold">{item.name}</span>
                  <span className="num block text-[13px] text-muted">{item.bank} · {phone(item.accountNumber)}</span>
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
            <div className="flex-1">
              <div className="text-[13px] font-semibold">{recipient.name}</div>
              <div className="text-[13px] text-muted">{recipient.bank}</div>
            </div>
            <button className="text-[13px] text-brand" onClick={() => setStep(0)}>Change</button>
          </div>

          <div className="text-center">
            <div className="text-[13px] text-muted">Amount</div>
            <div className="mt-1 flex items-baseline justify-center gap-2">
              <input
                autoFocus
                className="num w-40 bg-transparent text-center text-[42px] font-bold tracking-tight outline-none"
                value={amount}
                inputMode="decimal"
                placeholder="0.00"
                onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ''))}
              />
              <span className="text-[14px] text-muted">EGP</span>
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {[100, 250, 500, 1000].map((quick) => (
                <button key={quick} onClick={() => setAmount(String(quick))} className="rounded-full border border-line px-3 py-1 text-[13px] text-muted hover:border-brand/50 hover:text-brand dark:border-white/10">
                  {quick}
                </button>
              ))}
            </div>
            <p className="num mt-3 text-[13px] text-muted">Available: {money(account?.balance ?? 0)}</p>
          </div>

          <div>
            <label className="label" htmlFor="note">Note (optional)</label>
            <input id="note" className="input" maxLength={140} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. October rent" />
          </div>

          <div className="rounded-xl border border-line p-3 dark:border-white/10">
            <span className="label">Your transfer key image</span>
            <p className="text-[13px] text-muted">The picture with the code on it, from Home. Upload it as it is: do not crop, edit or re-save it.</p>
            <input
              type="file"
              accept="image/png,image/jpeg"
              className="mt-2 block w-full text-[13px]"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => { setKeyImage(String(reader.result)); setKeyName(file.name); };
                reader.readAsDataURL(file);
              }}
            />
            {keyName ? <p className="mt-1 text-[13px] text-success">{keyName} is ready</p> : null}
          </div>

          {!valid && amount && <p className="text-[13px] text-danger">{value < 1 ? 'Minimum is EGP 1.00' : 'That is more than your available balance'}</p>}

          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={() => setStep(0)}>Back</button>
            <button className="btn btn-primary flex-1" disabled={!valid} onClick={() => setStep(2)}>Review</button>
          </div>
        </div>
      )}

      {step === 2 && recipient && (
        <div className="card space-y-4 p-5">
          <h2 className="text-[14px] font-bold">Confirm transfer</h2>
          <div className="divide-y divide-line text-[13px] dark:divide-white/10">
            <Row label="To" value={`${recipient.name} — ${recipient.bank}`} />
            <Row label="Recipient account" value={phone(recipient.accountNumber)} mono />
            <Row label="Amount" value={money(value)} />
            <Row label="Fee" value="0.00 EGP" />
            {note && <Row label="Note" value={note} />}
            <Row label="Total" value={money(value)} bold />
          </div>

          <div className="route-panel mt-1 mb-5">
            <MoneyFlow compact status={sending ? 'sending' : 'idle'} sender={account?.bank} receiver={recipient.bank} />
          </div>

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
      </div>
    </div>
  );
}

function Row({ label, value, mono, bold }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-muted">{label}</span>
      <span className={`${mono ? 'num text-[13px]' : ''} ${bold ? 'text-[14px] font-bold' : 'font-semibold'} max-w-[60%] truncate text-end`}>{value}</span>
    </div>
  );
}
