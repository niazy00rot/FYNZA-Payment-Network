import { useEffect, useState } from 'react';
import { api } from '../api';
import { Skeleton } from '../components/Skeleton';

export default function Receive() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .myQr()
      .then(setData)
      .catch(() => setError('The code could not be created right now.'));
  }, []);

  const copy = async () => {
    if (!data?.payload) return;
    try {
      await navigator.clipboard.writeText(data.payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <div className="eyebrow">Receive</div>
        <h1 className="display mt-1 text-[26px]">Your payment code</h1>
        <p className="mt-1.5 text-[13px] text-muted">
          Anyone can scan this with a phone camera. It opens FYNZA with you already filled in as the recipient, so the payer
          only types the amount.
        </p>
      </header>

      <section className="card p-5 sm:p-6">
        {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}

        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          <div className="grid place-items-center rounded-[22px] border border-line bg-white p-3 shadow-[var(--elev-1)]">
            {data?.svg ? (
              <div className="h-[236px] w-[236px] [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: data.svg }} />
            ) : (
              <Skeleton className="h-[236px] w-[236px] rounded-xl" />
            )}
          </div>

          <div className="min-w-0 flex-1 text-center sm:text-start">
            <div className="text-[15px] font-bold">{data?.name ?? '…'}</div>
            <div className="mt-0.5 text-[12.5px] text-muted">{data?.bankName ?? ''}</div>
            <div className="num mt-1 text-[12.5px] tracking-[0.14em] text-muted">{data?.accountNumber ? data.accountNumber.replace(/(\d{4})(?=\d)/g, '$1 ') : ''}</div>

            <div className="eyebrow mt-4">Payment link</div>
            <div className="num mt-1 truncate rounded-xl bg-canvas px-2.5 py-2 text-[11px] text-muted dark:bg-white/5" title={data?.payload ?? ''}>
              {data?.payload ?? '…'}
            </div>
            <button className="btn btn-ghost mt-3 w-full sm:w-auto" onClick={copy} disabled={!data?.payload}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-[14.5px] font-bold">How it works</h2>
        <ol className="mt-3 space-y-2.5 text-[12.5px] text-muted">
          <li className="flex gap-2.5"><span className="num font-bold text-brand">1</span> the code holds your payment address and your bank, nothing else</li>
          <li className="flex gap-2.5"><span className="num font-bold text-brand">2</span> the payer's camera opens the link and lands on the transfer screen with you filled in</li>
          <li className="flex gap-2.5"><span className="num font-bold text-brand">3</span> the transfer then runs through the same checks as any other: balance, limit, fraud rule, confirmation</li>
        </ol>
      </section>
    </div>
  );
}
