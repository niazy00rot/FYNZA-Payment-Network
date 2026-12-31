import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api';
import { minorMoney } from '../lib/format';

/**
 * Demo controls. Not a customer screen and not a bank screen: the one place an
 * operator can put a savings pot at its maturity date so the release path can
 * be walked in front of people. The lock rule is untouched - a pot that has not
 * matured is still refused.
 */
export default function AdminDemo() {
  const [pots, setPots] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const [data, people] = await Promise.all([adminApi.savingsPots(), adminApi.users()]);
      setPots(data.pots);
      setAccounts((people.users ?? []).filter((row) => !row.deleted && row.role !== 'admin'));
      setError(null);
    } catch (err) {
      setError(err?.body?.message ?? 'The savings pots could not be read.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const age = async (person) => {
    setBusy(person.id);
    setNotice(null);
    try {
      await adminApi.ageAccount(person.id, 8);
      setNotice(`${person.fullName ?? person.phone} now opened more than seven days ago. The rules that only speak about young accounts can be walked on it.`);
      await load();
    } catch (err) {
      setError(err?.body?.message ?? 'That account could not be aged.');
    } finally {
      setBusy(null);
    }
  };

  const mature = async (pot) => {
    setBusy(pot.id);
    setNotice(null);
    try {
      await adminApi.maturePot(pot.id);
      setNotice(`${pot.customer}'s pot is now past its lock date. The customer can release it from Savings.`);
      await load();
    } catch (err) {
      setError(err?.body?.message ?? 'That pot could not be matured.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="chic-page-title">Demo controls</h1>
        <p className="text-[13px] text-muted">
          For walking the product in front of people. Nothing here is a customer action, and every use is recorded in the audit log as a demo action.
        </p>
      </header>

      {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p> : null}
      {notice ? <p className="rounded-xl bg-canvas px-3 py-2 text-[13px] dark:bg-white/5">{notice}</p> : null}

      <div className="card">
        <div className="border-b border-line px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted dark:border-white/10">
          Savings pots
        </div>
        <div className="overflow-x-auto">
          <table className="admin-table w-full min-w-[720px] text-[13px]">
            <thead className="text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 text-start">Customer</th>
                <th className="px-3 py-2 text-start">Amount</th>
                <th className="px-3 py-2 text-start">Lock</th>
                <th className="px-3 py-2 text-start">Locked until</th>
                <th className="px-3 py-2 text-start">Status</th>
                <th className="px-3 py-2 text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              {(pots ?? []).map((pot) => (
                <tr key={pot.id} className="border-t border-line dark:border-white/10">
                  <td className="px-3 py-2">{pot.customer}<span className="ms-2 num text-muted">{pot.phone}</span></td>
                  <td className="px-3 py-2 num">{minorMoney(pot.principalMinor, true)}</td>
                  <td className="px-3 py-2 text-muted">{pot.lockMonths} months</td>
                  <td className="px-3 py-2 num">{new Date(pot.lockedUntil).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                  <td className="px-3 py-2">
                    <span className={`chip ${pot.status === 'locked' ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>{pot.status}</span>
                    {pot.matured ? <span className="chip ms-1 bg-canvas text-muted">matured</span> : null}
                  </td>
                  <td className="px-3 py-2 text-end">
                    {pot.status === 'locked' && !pot.matured ? (
                      <button className="rounded-lg border border-line px-2 py-1 text-[13px] dark:border-white/10" disabled={busy === pot.id} onClick={() => mature(pot)}>
                        {busy === pot.id ? 'Maturing…' : 'Mature now'}
                      </button>
                    ) : (
                      <span className="text-muted">{pot.status === 'locked' ? 'past its date' : 'released'}</span>
                    )}
                  </td>
                </tr>
              ))}
              {pots && pots.length === 0 ? (
                <tr><td className="px-3 py-6 text-center text-muted" colSpan={6}>No savings pots yet.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="border-b border-line px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted dark:border-white/10">
          Account age
        </div>
        <div className="overflow-x-auto">
          <table className="admin-table w-full min-w-[720px] text-[13px]">
            <thead className="text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 text-start">Customer</th>
                <th className="px-3 py-2 text-start">Phone</th>
                <th className="px-3 py-2 text-start">Opened</th>
                <th className="px-3 py-2 text-start">Age</th>
                <th className="px-3 py-2 text-end">Demo action</th>
              </tr>
            </thead>
            <tbody>
              {(accounts ?? []).map((person) => {
                const days = Math.floor((Date.now() - new Date(person.createdAt).getTime()) / 86400000);
                return (
                  <tr key={person.id} className="border-t border-line dark:border-white/10">
                    <td className="px-3 py-2">{person.fullName ?? '-'}<span className="ms-2 num text-muted">{person.accountNumber ?? ''}</span></td>
                    <td className="px-3 py-2 num">{person.phone}</td>
                    <td className="px-3 py-2 num">{new Date(person.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                    <td className="px-3 py-2">{days < 7 ? <span className="chip bg-warning-soft text-warning">{days} days</span> : <span className="chip bg-canvas text-muted">{days} days</span>}</td>
                    <td className="px-3 py-2 text-end">
                      <button className="rounded-lg border border-line px-2 py-1 text-[13px] dark:border-white/10" disabled={busy === person.id || days >= 7} onClick={() => age(person)}>
                        {busy === person.id ? 'Aging...' : days >= 7 ? 'past seven days' : 'Age past 7 days'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {accounts && accounts.length === 0 ? (
                <tr><td className="px-3 py-6 text-center text-muted" colSpan={5}>No accounts.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
