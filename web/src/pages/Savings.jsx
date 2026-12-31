import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { money } from '../lib/format';
import RevealPin, { pinErrorText } from '../components/RevealPin';

const PERIODS = [1, 3, 6, 12];

export default function Savings() {
  const [data, setData] = useState(null);
  const [amounts, setAmounts] = useState(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState(3);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(null);

  // A call that failed is not an empty vault. Showing "Nothing is locked away
  // yet" over a failed read told the customer their money was gone.
  const load = useCallback(async () => {
    try {
      setData(await api.savings());
      setLoadError(null);
    } catch (err) {
      setData(null);
      setLoadError(
        err?.status === 401 || err?.status === 403
          ? 'Your session ended before your savings could be read. Sign in again.'
          : 'Your savings could not be loaded just now. Nothing on the account has changed.',
      );
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const move = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) throw new Error('Enter an amount to lock away.');
      const result = await api.depositSavings(value, months);
      setNotice(`Locked ${money(value)} until ${new Date(result.lockedUntil).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}.`);
      setAmount('');
      setAmounts(null);
      await load();
    } catch (err) {
      setError(err?.message ?? 'The money could not be moved.');
    } finally {
      setBusy(false);
    }
  };

  const release = async (id) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await api.releaseSavings(id);
      setNotice('Released: the money is back in your spendable balance.');
      setAmounts(null);
      await load();
    } catch (err) {
      setError(err?.message ?? 'The money could not be released.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="page-head">
        <div className="page-head-main">
          <div className="eyebrow">Savings</div>
          <h1 className="chic-page-title">Locked savings</h1>
          <p className="page-line">
            Money put aside until a date you choose. No interest, no profit: it is simply out of reach until the lock ends.
          </p>
        </div>
        <div className="page-head-side">
          <button className="btn btn-ghost" onClick={() => setPinOpen(true)}>{amounts ? 'Hide amounts' : 'Show amounts'}</button>
        </div>
      </header>

      <div className="page-grid">
        <aside className="page-rail order-2 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">How a lock works</div>
            <ul className="rail-list">
              <li>The money leaves your spendable balance the moment you lock it.</li>
              <li>It stays out of reach until the end date you chose.</li>
              <li>When the lock ends it can move back to your balance.</li>
            </ul>
          </section>
        </aside>

        <div className="order-1 space-y-5 lg:order-1">
      {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}
      {notice ? <p className="rounded-xl bg-success-soft px-3 py-2 text-[13px] text-success">{notice}</p> : null}
      <section className="card p-5">
        <h2 className="text-[14px] font-bold">Move money into savings</h2>
        <p className="mt-1 text-[13px] text-muted">It leaves your spendable balance and stays locked until the end date.</p>
        <div className="field-row mt-3">
          <label className="field-wide">
            <span className="eyebrow">Amount</span>
            <input className="input num mt-1 w-full" inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ''))} />
          </label>
          <label className="field-fixed">
            <span className="eyebrow">Lock for</span>
            <select className="input mt-1 w-full" value={months} onChange={(event) => setMonths(Number(event.target.value))}>
              {PERIODS.map((value) => <option key={value} value={value}>{value} month{value === 1 ? '' : 's'}</option>)}
            </select>
          </label>
          <button className="btn btn-primary" onClick={move} disabled={busy}>{busy ? 'Moving…' : 'Lock it away'}</button>
        </div>
      </section>

      <section className="card divide-y divide-line p-0 dark:divide-white/10">
        {loadError ? (
          <div className="p-5 text-[13px]">
            <p className="text-danger">{loadError}</p>
            <button className="mt-2 font-semibold underline underline-offset-4" onClick={() => load()}>
              Try again
            </button>
          </div>
        ) : data === null ? (
          <p className="p-5 text-[13px] text-muted">Reading your savings…</p>
        ) : (data.vaults ?? []).length === 0 ? (
          <p className="p-5 text-[13px] text-muted">Nothing is locked away yet.</p>
        ) : (
          data.vaults.map((vault) => (
            <div key={vault.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <div className="num text-[16px] font-bold">{amounts ? money((amounts[vault.id] ?? 0) / 100) : '•••• EGP'}</div>
                <div className="text-[13px] text-muted">
                  {vault.lockMonths} month{vault.lockMonths === 1 ? '' : 's'} · {vault.locked ? `locked until ${new Date(vault.lockedUntil).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : vault.status === 'released' ? 'released' : 'unlocked'}
                </div>
              </div>
              {vault.locked ? (
                <span className="chip bg-warn-soft text-warn">Locked</span>
              ) : vault.status === 'released' ? (
                <span className="chip bg-success-soft text-success">Released</span>
              ) : (
                <button className="btn btn-primary" onClick={() => release(vault.id)} disabled={busy}>Move back to balance</button>
              )}
            </div>
          ))
        )}
      </section>
        </div>
      </div>

      <RevealPin
        open={pinOpen}
        title="Show your savings"
        onClose={() => setPinOpen(false)}
        onRevealed={async (seconds, pin) => {
          setPinOpen(false);
          setError(null);
          try {
            const full = await api.revealSavings(pin);
            setAmounts(Object.fromEntries((full.vaults ?? []).map((vault) => [vault.id, vault.principalMinor])));
            setTimeout(() => setAmounts(null), (seconds ?? 30) * 1000);
          } catch (err) {
            setAmounts(null);
            setError(pinErrorText(err));
          }
        }}
      />
    </div>
  );
}
