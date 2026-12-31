import { Icon } from '../components/Icon';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, getMode, REASON_TEXT } from '../api';
import { StatusPill } from '../components/ui';
import CountUp from '../components/CountUp';
import { Sparkline, VolumeBars, Stat } from '../components/Charts';
import { SkeletonChart, SkeletonRows, SkeletonBalance } from '../components/Skeleton';
import { balanceSeries, dailyBuckets, todayTotals } from '../lib/series';
import { accountLabel, money, phone, time } from '../lib/format';
import RevealPin from '../components/RevealPin';

export default function Home() {
  const { me, refresh } = useOutletContext();
  const [account, setAccount] = useState(null);
  const [transfers, setTransfers] = useState(null);
  const [hidden, setHidden] = useState(() => getMode() !== 'mock');
  const [pinOpen, setPinOpen] = useState(false);
  const [savings, setSavings] = useState(null);
  const [historyLocked, setHistoryLocked] = useState(false);
  const [keyInfo, setKeyInfo] = useState(null);
  const [keyImage, setKeyImage] = useState(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyStep, setKeyStep] = useState('idle');
  const [keyCode, setKeyCode] = useState('');
  const [keyNotice, setKeyNotice] = useState(null);
  const [keyError, setKeyError] = useState(null);

  // The balance and the history load apart on purpose: one failing call must
  // not blank the other, and the wallet is the screen's whole point.
  const load = useCallback(async () => {
    try {
      setAccount(await api.meAccount());
    } catch {
      setAccount((current) => current);
    }
    try {
      setTransfers(await api.transfers());
      setHistoryLocked(false);
    } catch (err) {
      // The history is behind the PIN. That is a state, not an empty account:
      // showing zeros here tells the customer their money never moved.
      const code = err?.code ?? err?.data?.code ?? '';
      setHistoryLocked(code === 'PIN_REQUIRED' || /PIN/i.test(String(err?.message ?? '')));
      setTransfers([]);
    }
  }, []);

  const loadKey = useCallback(async () => {
    try {
      setKeyInfo(await api.transferKey());
    } catch {
      setKeyInfo(null);
    }
  }, []);

  // A new key can move money, so it costs a code by email first. The old key
  // keeps working until the code is confirmed and the new image is issued.
  const requestKey = useCallback(async () => {
    setKeyBusy(true);
    setKeyError(null);
    try {
      const sent = await api.requestKeyCode();
      setKeyNotice(sent);
      setKeyStep('code');
    } catch (err) {
      setKeyError(err?.message ?? 'The code could not be sent right now.');
    } finally {
      setKeyBusy(false);
    }
  }, []);

  const confirmKey = useCallback(async () => {
    setKeyBusy(true);
    setKeyError(null);
    try {
      const issued = await api.issueTransferKey(keyCode.trim());
      setKeyInfo(issued);
      setKeyImage(issued?.image ?? null);
      setKeyStep('idle');
      setKeyCode('');
      setKeyNotice(null);
    } catch (err) {
      setKeyError(err?.message ?? 'That code did not work.');
    } finally {
      setKeyBusy(false);
    }
  }, [keyCode]);

  useEffect(() => {
    loadKey();
    api.savings().then(setSavings).catch(() => setSavings(null));
  }, [loadKey]);

  // The amount hides itself: 30 seconds after the PIN is accepted, and again
  // the moment this screen is left (the component unmounts).
  useEffect(() => {
    if (hidden) return undefined;
    const timer = setTimeout(() => setHidden(true), 30_000);
    return () => clearTimeout(timer);
  }, [hidden]);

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
          <h1 className="chic-page-title">{account?.name ?? me?.name ?? '…'}</h1>
        </div>
        <div className="text-end">
          <div className="text-[13px] text-muted">{account?.bank}</div>
          <div className="num text-[13px] text-muted">{account ? phone(account.accountNumber) : ''}</div>
        </div>
      </div>

      {flagged && (
        <div className="animate-fade-up flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-danger">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-danger/10 text-[14px]">!</span>
          <div>
            <strong className="block text-[13px]">Account flagged for security review</strong>
            <p className="mt-0.5 text-[13px] opacity-80">{REASON_TEXT.FRAUD_SUSPECTED}</p>
          </div>
        </div>
      )}

      <RevealPin
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        onRevealed={() => { setPinOpen(false); setHidden(false); load(); }}
      />

      <section className="chic-hero animate-fade-up">
        <div className="chic-hero-body">
          <div className="chic-eyebrow">
            <span>Available balance</span>
            <button
              onClick={() => (hidden ? setPinOpen(true) : setHidden(true))}
              className="chic-eye"
              aria-label={hidden ? 'Show balance' : 'Hide balance'}
            >
              {hidden ? 'Show' : 'Hide'}
            </button>
          </div>

          {account === null ? (
            <div className="mt-4 space-y-3">
              <div className="skeleton h-12 w-64 rounded-xl bg-ink/10" />
              <div className="skeleton h-3 w-28 rounded-full bg-ink/10" />
            </div>
          ) : (
            <>
              <div className="chic-amount">
                {hidden ? (
                  <button type="button" onClick={() => setPinOpen(true)} className="vault-seal" aria-label="Show balance">
                    <span className="vault-mask" aria-hidden="true">••••••</span>
                    <span className="vault-hint">Tap to show</span>
                  </button>
                ) : (
                  <span className="pop"><CountUp value={account.balance ?? 0} format={(shown) => shown.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /></span>
                )}
                <span className="chic-currency">EGP</span>
              </div>
              <div className="chic-acct num">{accountLabel(account.accountNumber)}</div>
              <Link to="/savings" className="chic-quiet">
                Locked savings · amount hidden
                {savings?.nextUnlock ? ` · unlocks ${new Date(savings.nextUnlock).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
              </Link>
            </>
          )}

          <div className="chic-actions">
            <Link
              to="/transfer"
              aria-disabled={flagged}
              onClick={(event) => flagged && event.preventDefault()}
              className={`chic-action chic-action--primary ${flagged ? 'is-off' : ''}`}
            >
              <span className="chic-glyph" aria-hidden="true"><Icon name="send" size={17} /></span>
              Send
            </Link>
            <Link to="/deposit" className="chic-action">
              <span className="chic-glyph" aria-hidden="true"><Icon name="plus" size={17} /></span>
              Deposit
            </Link>
            <Link
              to="/withdraw"
              aria-disabled={flagged}
              onClick={(event) => flagged && event.preventDefault()}
              className={`chic-action ${flagged ? 'is-off' : ''}`}
            >
              <span className="chic-glyph" aria-hidden="true"><Icon name="withdraw" size={17} /></span>
              Withdraw
            </Link>
            <Link to="/receive" className="chic-action">
              <span className="chic-glyph" aria-hidden="true"><Icon name="receive" size={17} /></span>
              Receive
            </Link>
          </div>
        </div>

        <aside className="chic-side">
          <div className="chic-side-head">
            <span>Last 7 days</span>
            <span className={historyLocked ? 'chic-sealed' : trendUp ? 'chic-up' : 'chic-down'}>
              {historyLocked ? 'sealed' : trendUp ? 'up' : 'down'}
            </span>
          </div>
          {historyLocked ? (
            <div className="chic-withheld">
              <div className="chic-withheld-redact" aria-hidden="true">
                <span className="chic-redact" style={{ width: '58%' }} />
                <span className="chic-redact" style={{ width: '86%' }} />
                <span className="chic-redact" style={{ width: '44%' }} />
                <span className="chic-redact" style={{ width: '70%' }} />
                <span className="chic-redact" style={{ width: '36%' }} />
              </div>
              <button type="button" onClick={() => setPinOpen(true)} className="chic-withheld-btn">
                <span className="chic-lock-glyph" aria-hidden="true"><Icon name="lock" size={14} /></span>
                <span>
                  <strong>Sealed for your eyes</strong>
                  <em>Open with a 4-digit PIN</em>
                </span>
              </button>
            </div>
          ) : (
            <>
              {account === null ? (
                <div className="skeleton mt-3 h-16 w-full rounded-xl bg-white/20" />
              ) : (
                <Sparkline values={series.map((point) => point.close)} tone="var(--color-brand)" height={72} fill={false} />
              )}
              <div className="chic-side-foot">
                <span>{series[0]?.label ?? ''}</span>
                <span>today</span>
              </div>
              <div className="chic-week">
                <div className="chic-week-labels">
                  <span>out {money(week.out)}</span>
                  <span>in {money(week.in)}</span>
                </div>
                <div className="chic-week">
                  <span
                    className="chic-week-out"
                    style={{ flexBasis: `${week.out + week.in === 0 ? 50 : Math.max(6, Math.round((week.out / (week.out + week.in)) * 100))}%` }}
                  />
                  <span className="chic-week-in" />
                </div>
              </div>
            </>
          )}
        </aside>
      </section>

      <section className="chic-key animate-fade-up">
        <div className="chic-key-rail" aria-hidden="true" />
        <div className="chic-key-body">
          <div className="chic-key-head">
            <div>
              <span className="chic-key-eyebrow">Transfer key</span>
              <h2 className="chic-key-title">{keyInfo?.exists ? 'Your key is live' : 'No key issued yet'}</h2>
              <p className="chic-key-line">
                The picture that sends money. Upload it when you transfer. Keep it to yourself: anyone holding it can send from this account.
              </p>
            </div>
            <span className={`chic-key-state ${keyInfo?.exists ? 'is-live' : ''}`}>
              {keyInfo?.exists ? 'active' : 'not issued'}
            </span>
          </div>

          {keyStep === 'idle' ? (
            <div className="flex flex-wrap items-center gap-4">
              <button className="chic-key-cta" onClick={requestKey} disabled={keyBusy}>
                <span aria-hidden="true">◈</span>
                {keyBusy ? 'Working…' : keyInfo?.exists ? 'Get a new key' : 'Get my key'}
              </button>
              {keyInfo?.exists && !keyImage ? (
                <span className="chic-key-note">
                  Issued {new Date(keyInfo.issuedAt).toLocaleString()}. A new key replaces it and the old picture stops working.
                </span>
              ) : null}
            </div>
          ) : null}

          {keyStep === 'code' ? (
            <div className="chic-key-code">
              <p className="chic-key-note">
                We emailed a 6-digit code to {keyNotice?.to ?? 'your account email'}. Enter it to get your new key. Your current picture keeps working until you do.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="input num w-[150px] tracking-[0.34em]"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={keyCode}
                  onChange={(event) => setKeyCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <button className="chic-key-cta" onClick={confirmKey} disabled={keyBusy || keyCode.length !== 6}>
                  {keyBusy ? 'Checking…' : 'Confirm and get my key'}
                </button>
                <button className="chic-signout" onClick={requestKey} disabled={keyBusy}>Send again</button>
              </div>
              {keyError ? <p className="text-[13px] text-danger">{keyError}</p> : null}
            </div>
          ) : null}

          {keyError && keyStep === 'idle' ? <p className="text-[13px] text-danger">{keyError}</p> : null}

          {keyImage ? (
            <div className="flex flex-wrap items-center gap-5">
              <img src={keyImage} alt="Your FYNZA transfer key" className="chic-key-img" />
              <div className="space-y-2">
                <p className="text-[13px] font-semibold text-success">This is your key now. Every earlier picture stopped working.</p>
                <a className="chic-key-cta" href={keyImage} download="fynza-transfer-key.png">Download the image</a>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {historyLocked ? (
        <section className="chic-locked-card">
          <div className="chic-locked-glyph" aria-hidden="true"><Icon name="lock" size={22} /></div>
          <div>
            <h2 className="chic-locked-title">Your history is sealed</h2>
            <p className="chic-locked-line">
              A 4-digit PIN opens what moved this week and the last five transfers. The balance above stays visible; the list stays shut until you unlock it.
            </p>
          </div>
          <button className="chic-key-cta" onClick={() => setPinOpen(true)}>Unlock history</button>
        </section>
      ) : null}

      <div className={`grid gap-3 sm:grid-cols-3 ${historyLocked ? 'hidden' : ''}`}>
        <Stat label="Sent today" value={money(today.out)} hint={`${today.count} transfer${today.count === 1 ? '' : 's'} settled`} />
        <Stat label="Received today" value={money(today.in)} hint="money in, instantly available" tone="text-success" />
        <Stat label="This week" value={`${week.count} moves`} hint={`${money(week.out)} out · ${money(week.in)} in`} />
      </div>

      <div className={`grid items-start gap-4 md:grid-cols-2 ${historyLocked ? 'hidden' : ''}`}>
        <section className="card card-raise self-start p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-bold">Volume this week</h2>
            <div className="flex items-center gap-3 text-[11px] text-muted">
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-brand" />sent</span>
              <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-success" />received</span>
            </div>
          </div>
          {transfers === null ? <SkeletonChart /> : <VolumeBars buckets={buckets} />}
        </section>

        <section className="card card-raise p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-bold">Last 5 transfers</h2>
            <Link to="/history" className="text-[13px] font-medium text-brand">View all</Link>
          </div>

          {transfers === null && <SkeletonRows rows={4} />}

          {transfers?.length === 0 && (
            <div className="py-8 text-center">
              <div className="text-[24px] opacity-40">⇄</div>
              <strong className="mt-2 block text-[13px]">No transfers yet</strong>
              <p className="mt-1 text-[13px] text-muted">Your first transfer will appear here the moment it settles.</p>
            </div>
          )}

          <div className="divide-y divide-line dark:divide-white/10">
            {recent.map((tx) => (
              <div key={tx.transferId} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold">{tx.counterparty}</div>
                  <div className="text-[11px] text-muted">{tx.bank} · {time(tx.createdAt)}</div>
                </div>
                <div className="text-end">
                  <div className={`num text-[13px] font-bold ${tx.direction === 'in' ? 'text-success' : tx.status === 'rejected' ? 'text-muted line-through' : ''}`}>
                    {tx.direction === 'in' ? '+' : '−'}{money(tx.amount)}
                  </div>
                  <div className="mt-1 flex justify-end"><StatusPill status={tx.status} /></div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <button onClick={() => { refresh?.(); load(); }} className="mx-auto block text-[13px] text-muted underline-offset-4 hover:underline">
        Refresh
      </button>
    </div>
  );
}
