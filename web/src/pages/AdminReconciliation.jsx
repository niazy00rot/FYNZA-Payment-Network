import { useEffect, useState } from 'react';
import { api, downloadCsv } from '../api';

import { minorMoney } from '../lib/format';
const egp = (minor) => minorMoney(minor, false);
const today = () => new Date().toISOString().slice(0, 10);

export default function AdminReconciliation() {
  const [day, setDay] = useState(today());
  const [report, setReport] = useState(null);
  const [runs, setRuns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState(null);
  const [error, setError] = useState(null);

  const loadRuns = () => api.reconciliationRuns().then((data) => setRuns(data.runs ?? [])).catch(() => setRuns([]));
  useEffect(() => { loadRuns(); }, []);

  const preview = async () => {
    setBusy(true); setError(null);
    try { setReport(await api.reconciliation(day)); } catch (err) { setError(err.body?.message ?? 'Could not run the check.'); } finally { setBusy(false); }
  };

  const store = async () => {
    setBusy(true); setError(null);
    try { setReport(await api.runReconciliation(day)); await loadRuns(); } catch (err) { setError(err.body?.message ?? 'Could not store the run.'); } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="chic-page-title">Daily reconciliation</h1>
          <p className="mt-1 text-[13px] text-muted">Each bank's own books for the day, the same day recomputed from the transfer ledger, and the difference.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <input className="input num w-[150px]" type="date" value={day} onChange={(event) => setDay(event.target.value)} />
          <button className="btn btn-ghost" onClick={preview} disabled={busy}>Run check</button>
          <button className="btn btn-primary" onClick={store} disabled={busy}>Run and store</button>
        </div>
      </header>

      {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}

      {report ? (
        <>
          <div className={`card p-5 ${report.balances ? '' : 'border-danger'}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted">Result for {report.day}</div>
                <div className={`mt-1 text-[19px] font-bold ${report.balances ? 'text-success' : 'text-danger'}`}>
                  {report.balances ? 'The books balance' : 'Out of balance — see the variances'}
                </div>
              </div>
              <div className="text-end">
                <div className="text-[11px] uppercase tracking-wide text-muted">Money created by transfers</div>
                <div className="num text-[19px] font-bold">{egp(report.system.moneyCreatedMinor)} EGP</div>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-line/60 bg-canvas-soft/40 px-4 py-3 text-[13px] dark:border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">Cash across the counter today</span>
                <span className="num font-semibold">
                  {egp(report.system.cashInMinor ?? 0)} EGP in · {egp(report.system.cashOutMinor ?? 0)} EGP out
                </span>
              </div>
              <div className="mt-1 text-muted">
                {report.system.cashDeposits ?? 0} deposit{(report.system.cashDeposits ?? 0) === 1 ? '' : 's'}, {report.system.cashWithdrawals ?? 0} withdrawal{(report.system.cashWithdrawals ?? 0) === 1 ? '' : 's'}.{' '}
                {report.system.cashExplainsGap
                  ? 'That cash is the whole difference: the money came in from outside the transfer network, and the transfers themselves created nothing.'
                  : 'That cash does not explain the difference, so there is a real gap below.'}
              </div>
            </div>
          </div>

          <div className="card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-bold">The two books, side by side</h2>
              <span className={`chip ${report.balances ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                {report.balances ? 'no gap' : 'gap found'}
              </span>
            </div>
            {report.banks.map((bank) => {
              const ledger = Number(bank.debitsMinor) + Number(bank.creditsMinor);
              const book = Number(bank.ledgerDebitsMinor) + Number(bank.ledgerCreditsMinor);
              const max = Math.max(ledger, book, 1);
              const gap = Math.abs(ledger - book);
              return (
                <div key={bank.bankId} className="mb-4 last:mb-0">
                  <div className="flex items-baseline justify-between text-[13px]">
                    <span className="font-semibold">{bank.bankName}</span>
                    <span className={`num text-[13px] ${gap === 0 ? 'text-success' : 'text-danger'}`}>{gap === 0 ? 'matches' : `gap ${egp(gap)}`}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-canvas dark:bg-white/10">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(ledger / max) * 100}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-muted">
                    <span>bank ledger, network movements</span><span className="num">{egp(ledger)}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-canvas dark:bg-white/10">
                    <div className="h-full rounded-full bg-success" style={{ width: `${(book / max) * 100}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-muted">
                    <span>transfer book, same transfers</span><span className="num">{egp(book)}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {report.banks.map((bank) => (
              <div key={bank.bankId} className="card p-4">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">{bank.bankName}</div>
                  <span className={`chip ${bank.balances ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>{bank.balances ? 'Balances' : 'Variance'}</span>
                </div>
                <table className="mt-3 w-full text-[13px]">
                  <tbody>
                    <tr><td className="py-1 text-muted">Opening balance</td><td className="num py-1 text-end">{egp(bank.openingMinor)}</td></tr>
                    <tr><td className="py-1 text-muted">Debits (bank ledger, network)</td><td className="num py-1 text-end">{egp(bank.debitsMinor)}</td></tr>
                    <tr><td className="py-1 text-muted">Credits (bank ledger, network)</td><td className="num py-1 text-end">{egp(bank.creditsMinor)}</td></tr>
                    <tr><td className="py-1 text-muted">Closing balance</td><td className="num py-1 text-end font-semibold">{egp(bank.closingMinor)}</td></tr>
                    <tr className="border-t border-line dark:border-white/10"><td className="py-1 text-muted">Transfer book debits</td><td className="num py-1 text-end">{egp(bank.ledgerDebitsMinor)}</td></tr>
                    <tr><td className="py-1 text-muted">Transfer book credits</td><td className="num py-1 text-end">{egp(bank.ledgerCreditsMinor)}</td></tr>
                    <tr><td className="py-1 text-muted">Variance</td><td className={`num py-1 text-end ${bank.varianceDebitsMinor || bank.varianceCreditsMinor ? 'text-danger' : 'text-success'}`}>{egp(bank.varianceDebitsMinor)} / {egp(bank.varianceCreditsMinor)}</td></tr>
                    <tr><td className="py-1 text-muted">Other ledger activity (funding, top-ups, demo)</td><td className="num py-1 text-end">{bank.otherMovements ?? 0} entries · {egp(bank.otherMinor ?? 0)}</td></tr>
                    <tr><td className="py-1 text-muted">Settled transfers the bank never posted</td><td className={`num py-1 text-end ${bank.missingRefs ? 'text-danger' : 'text-success'}`}>{bank.missingRefs ?? 0}</td></tr>
                    <tr><td className="py-1 text-muted">Bank movements the transfer book does not know</td><td className={`num py-1 text-end ${bank.unexplainedRefs ? 'text-danger' : 'text-success'}`}>{bank.unexplainedRefs ?? 0}</td></tr>
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          <div className="card p-4">
            <div className="text-[11px] uppercase tracking-wide text-muted">Whole system</div>
            <div className="mt-2 grid gap-4 text-[13px] sm:grid-cols-4">
              <div><div className="text-muted">Opening</div><div className="num font-semibold">{egp(report.system.openingMinor)}</div></div>
              <div><div className="text-muted">Debits</div><div className="num font-semibold">{egp(report.system.debitsMinor)}</div></div>
              <div><div className="text-muted">Credits</div><div className="num font-semibold">{egp(report.system.creditsMinor)}</div></div>
              <div><div className="text-muted">Closing</div><div className="num font-semibold">{egp(report.system.closingMinor)}</div></div>
            </div>
            <p className={`mt-3 text-[13px] ${report.system.unchanged ? 'text-success' : 'text-danger'}`}>
              {report.system.unchanged ? 'Total money in the system is unchanged by transfers.' : 'Total money changed: transfers did not only move money.'}
            </p>
          </div>
        </>
      ) : null}

      <div className="card">
        <div className="border-b border-line px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted dark:border-white/10">Stored runs</div>
        {exportError ? <div className="px-4 py-2 text-[12px] text-danger">{exportError}</div> : null}
        <div className="divide-y divide-line dark:divide-white/10">
          {runs.map((run) => (
            <div key={run.id} className="flex items-center gap-2 px-4 py-1 hover:bg-canvas dark:hover:bg-white/5">
              <button onClick={() => setReport(run.report)} className="flex flex-1 items-center justify-between gap-3 py-2 text-start text-[13px]">
                <span className="num">{run.day}</span>
                <span className="text-muted">{new Date(run.ranAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                <span className={run.balances ? 'text-success' : 'text-danger'}>{run.balances ? 'Balanced' : 'Variance'}</span>
              </button>
              <button
                className="btn btn-ghost px-2 py-1 text-[12px]"
                title={`Download this run as a CSV file`}
                onClick={() => downloadCsv(`/api/admin/reconciliation/runs/${run.id}.csv`, `reconciliation-${run.day}.csv`).catch((err) => setExportError(err.message))}
              >
                CSV
              </button>
            </div>
          ))}
          {runs.length === 0 ? <div className="px-4 py-6 text-center text-[13px] text-muted">No stored runs yet.</div> : null}
        </div>
      </div>
    </div>
  );
}
