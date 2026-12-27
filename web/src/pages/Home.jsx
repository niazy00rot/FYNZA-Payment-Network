import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, REASON_TEXT } from '../api';
import { Avatar, StatusPill } from '../components/ui';
import CountUp from '../components/CountUp';
import { Sparkline, VolumeBars, Stat } from '../components/Charts';
import { SkeletonChart, SkeletonRows, SkeletonBalance } from '../components/Skeleton';
import { balanceSeries, dailyBuckets, todayTotals } from '../lib/series';
import { accountLabel, money, phone, time } from '../lib/format';

export default function Home() {
  const { me, refresh } = useOutletContext();
  const [account, setAccount] = useState(null);
  const [transfers, setTransfers] = useState(null);
  const [hidden, setHidden] = useState(false);

  const load = useCallback(async () => {
    try {
      const [acc, list] = await Promise.all([api.meAccount(), api.transfers()]);
      setAccount(acc);
      setTransfers(list);
    } catch {
      setTransfers([]);
    }
  }, []);

  useEffect(() => {
    load();
    const unsubscribe = api.events((event) => {
      if (event.type === 'balance') setAccount((current) => (current ? { ...current, balance: event.balance } : current));
      if (event.type === 'transfer' || event.type === 'flag') load();
    });
    return unsubscribe;
  }, [load]);

  const flagged = account?.status === 'flagged';
  const recent = (transfers ?? []).slice(0, 5);
  const series = useMemo(() => balanceSeries(transfers ?? [], account?.balance ?? 0, 7), [transfers, account?.balance]);
  const buckets = useMemo(() => dailyBuckets(transfers ?? [], 7), [transfers]);
  const today = useMemo(() => todayTotals(transfers ?? []), [transfers]);
  const week = useMemo(
    () => buckets.reduce((total, bucket) => ({ in: total.in + bucket.in, out: total.out + bucket.out, count: total.count + bucket.count }), { in: 0, out: 0, count: 0 }),
    [buckets],
  );
  const trendUp = series.length > 1 && series[series.length - 1].close >= series[0].close;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <div className="eyebrow">Welcome back</div>
          <h1 className="display mt-1 text-[26px]">{account?.name ?? me?.name ?? '…'}</h1>
        </div>
        <div className="text-end">
          <div className="text-[11.5px] text-muted">{account?.bank}</div>
          <div className="num text-[11.5px] text-muted">{account ? phone(account.accountNumber) : ''}</div>
        </div>
      </div>

      {flagged && (
        <div className="animate-fade-up flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-danger">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-danger/10 text-[15px]">!</span>
          <div>
            <strong className="block text-[13.5px]">Account flagged for security review</strong>
            <p className="mt-0.5 text-[12px] opacity-80">{REASON_TEXT.FRAUD_SUSPECTED}</p>
          </div>
        </div>
      )}

      <section className="panel-dark animate-fade-up relative overflow-hidden rounded-[26px] p-5 sm:p-6">
        <div className="relative grid gap-6 md:grid-cols-[1.15fr_0.85fr] md:items-end">
          <div>
            <div className="flex items-center gap-2 text-[12px] text-white/55">
              Available balance
              <button
                onClick={() => setHidden((value) => !value)}
                className="rounded-lg border border-white/15 px-2 py-0.5 text-[10.5px] text-white/70 transition hover:text-white"
              >
                {hidden ? 'Show' : 'Hide'}
              </button>
            </div>

            {account === null ? (
              <div className="mt-3 space-y-3">
                <div className="skeleton h-10 w-56 rounded-xl bg-white/10" />
                <div className="skeleton h-3 w-28 rounded-full bg-white/10" />
              </div>
            ) : (
              <>
                <div className="metric mt-2 min-h-[46px] text-[40px] font-bold leading-none sm:text-[46px]">
                  {hidden ? '••••••' : <CountUp value={account.balance ?? 0} format={(shown) => shown.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />}
                  <span className="ms-2 align-middle text-[15px] font-medium text-white/55">EGP</span>
                </div>
                <div className="num mt-3 text-[12.5px] tracking-[0.16em] text-white/45">{accountLabel(account.accountNumber)}</div>
              </>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link
                to="/transfer"
                aria-disabled={flagged}
                onClick={(event) => flagged && event.preventDefault()}
                className={`btn ${flagged ? 'cursor-not-allowed bg-white/10 text-white/40' : 'bg-white text-navy hover:bg-white/90'}`}
              >
                Send money
                <span aria-hidden="true">→</span>
              </Link>
              <Link to="/deposit" className="btn border border-white/20 bg-white/10 text-white hover:bg-white/15">
                Deposit
              </Link>
              <Link
                to="/withdraw"
                aria-disabled={flagged}
                onClick={(event) => flagged && event.preventDefault()}
                className="btn border border-white/20 bg-white/10 text-white hover:bg-white/15"
              >
                Withdraw
              </Link>
              <Link to="/receive" className="btn border border-white/20 bg-white/10 text-white hover:bg-white/15">
                Receive · QR
              </Link>
              <span className="chip border border-white/15 bg-white/5 text-white/70">{account?.bank ?? 'Bank'}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[11.5px] text-white/55">Last 7 days</span>
              <span className={`text-[11.5px] font-semibold ${trendUp ? 'text-success' : 'text-white/70'}`}>{trendUp ? 'up' : 'down'}</span>
            </div>
            {account === null ? (
              <div className="skeleton mt-2 h-14 w-full rounded-xl bg-white/10" />
            ) : (
              <div className="mt-1">
                <Sparkline values={series.map((point) => point.close)} tone="#19C29A" height={62} fill={false} />
              </div>
            )}
            <div className="mt-1 flex justify-between text-[10.5px] text-white/40">
              <span>{series[0]?.label ?? ''}</span>
              <span>today</span>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Sent today" value={money(today.out)} hint={`${today.count} transfer${today.count === 1 ? '' : 's'} settled`} />
        <Stat label="Received today" value={money(today.in)} hint="money in, instantly available" tone="text-success" />
        <Stat label="This week" value={`${week.count} moves`} hint={`${money(week.out)} out · ${money(week.in)} in`} />
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2">
        <section className="card self-start p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14.5px] font-bold">Volume this week</h2>
            <div className="flex items-center gap-3 text-[11px] text-muted">
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-brand" />sent</span>
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-success" />received</span>
            </div>
          </div>
          {transfers === null ? <SkeletonChart /> : <VolumeBars buckets={buckets} />}
        </section>

        <section className="card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14.5px] font-bold">Last 5 transfers</h2>
            <Link to="/history" className="text-[12.5px] font-medium text-brand">View all</Link>
          </div>

          {transfers === null && <SkeletonRows rows={4} />}

          {transfers?.length === 0 && (
            <div className="py-8 text-center">
              <div className="text-[26px] opacity-40">⇄</div>
              <strong className="mt-2 block text-[13.5px]">No transfers yet</strong>
              <p className="mt-1 text-[12px] text-muted">Your first transfer will appear here the moment it settles.</p>
            </div>
          )}

          <div className="divide-y divide-line dark:divide-white/10">
            {recent.map((tx) => (
              <div key={tx.transferId} className="flex items-center gap-3 py-2.5">
                <Avatar name={tx.counterparty} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold">{tx.counterparty}</div>
                  <div className="text-[11px] text-muted">{tx.bank} · {time(tx.createdAt)}</div>
                </div>
                <div className="text-end">
                  <div className={`num text-[13.5px] font-bold ${tx.direction === 'in' ? 'text-success' : tx.status === 'rejected' ? 'text-muted line-through' : ''}`}>
                    {tx.direction === 'in' ? '+' : '−'}{money(tx.amount)}
                  </div>
                  <div className="mt-1 flex justify-end"><StatusPill status={tx.status} /></div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <button onClick={() => { refresh?.(); load(); }} className="mx-auto block text-[11.5px] text-muted underline-offset-4 hover:underline">
        Refresh
      </button>
    </div>
  );
}
