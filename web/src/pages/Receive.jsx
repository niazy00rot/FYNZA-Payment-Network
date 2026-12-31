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
    <div className="mx-auto max-w-[1040px] space-y-6">
      <header className="page-head">
        <div className="page-head-main">
          <span className="eyebrow">Receive</span>
          <h1 className="chic-page-title">Your payment code</h1>
          <p className="page-line">
            Anyone can scan this with a phone camera. It opens FYNZA with you already filled in as the recipient, so the payer
            only types the amount.
          </p>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">How it works</div>
            <ol className="rail-list rail-list-numbered">
              <li>the code holds your payment address and your bank, nothing else</li>
              <li>the payer's camera opens the link and lands on the transfer screen with you filled in</li>
              <li>the transfer then runs through the same checks as any other: balance, limit, fraud rule, confirmation</li>
            </ol>
          </section>
        </aside>

        <div className="order-1 lg:order-1">
          <section className="card p-5 sm:p-6">
            {error ? <p className="mb-4 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}

            <div className="grid items-start gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
              <div className="mx-auto grid place-items-center rounded-[18px] border border-line bg-white p-3">
                {data?.svg ? (
                  <div className="h-[220px] w-[220px] [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: data.svg }} />
                ) : (
                  <Skeleton className="h-[220px] w-[220px] rounded-xl" />
                )}
              </div>

              <div className="min-w-0 flex-1 text-center sm:text-start">
                <div className="text-[15px] font-semibold text-ink dark:text-white">{data?.name ?? '…'}</div>
                <div className="mt-0.5 text-[13px] text-muted">{data?.bankName ?? ''}</div>
                <div className="num mt-1 text-[13px] tracking-[0.14em] text-muted">{data?.accountNumber ? data.accountNumber.replace(/(\d{4})(?=\d)/g, '$1 ') : ''}</div>

                <div className="eyebrow mt-5">Payment link</div>
                <div className="num mt-1 truncate rounded-xl bg-canvas px-2.5 py-2 text-[11px] text-muted dark:bg-white/5" title={data?.payload ?? ''}>
                  {data?.payload ?? '…'}
                </div>
                <button className="btn btn-ghost mt-3 w-full sm:w-auto" onClick={copy} disabled={!data?.payload}>
                  {copied ? 'Copied' : 'Copy link'}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
