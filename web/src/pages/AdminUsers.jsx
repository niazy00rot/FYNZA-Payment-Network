import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api';

const egp = (minor) =>
  minor === null || minor === undefined ? '—' : `${(minor / 100).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;

const emptyForm = { fullName: '', phone: '', email: '', password: '', bankId: 'bank-a', openingBalance: '' };

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [identityAlerts, setIdentityAlerts] = useState([]);
  const [overview, setOverview] = useState(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, stats, queue] = await Promise.all([adminApi.users(search), adminApi.overview(), adminApi.alerts()]);
      setUsers(list.users);
      setOverview(stats);
      setAlerts(queue.alerts ?? []);
      setIdentityAlerts(queue.identityAlerts ?? []);
    } catch (err) {
      setError(err.code === 'FORBIDDEN' ? 'This account is not an administrator.' : 'Could not load users.');
    }
  }, [search]);

  useEffect(() => {
    load();
  }, [load]);

  const create = async (event) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await adminApi.createUser({
        fullName: form.fullName,
        email: form.email,
        phone: form.phone,
        password: form.password,
        bankId: form.bankId,
        openingBalance: form.openingBalance ? Number(form.openingBalance) : 0,
      });
      setNotice(`Account created for ${form.phone}.`);
      setForm(emptyForm);
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (user, status) => {
    setError(null);
    try {
      await adminApi.setStatus(user.id, status);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not change the status.');
    }
  };

  const release = async (alert) => {
    setError(null);
    setNotice(null);
    try {
      await adminApi.releaseReview(alert.userId);
      setNotice(`Review released for ${alert.phone ?? alert.fullName ?? 'the account'}. The alert is closed.`);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not release the review.');
    }
  };

  const acknowledge = async (alert) => {
    setError(null);
    try {
      await adminApi.acknowledgeAlert(alert.id);
      setNotice(`Identity alert closed for ${alert.userName ?? alert.accountNumber}. The account lock stays until the operator clears it.`);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not close the alert.');
    }
  };

  const remove = async (user) => {
    if (!window.confirm(`Delete ${user.fullName} (${user.phone})? The row stays in the audit trail and the account can no longer sign in.`)) return;
    setError(null);
    try {
      await adminApi.deleteUser(user.id);
      setNotice(`${user.phone} deleted. The record is kept for audit.`);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not delete the user.');
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight">Users</h1>
          <p className="text-[13px] text-muted">Every account on the platform, operators included.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm((value) => !value)}>
          {showForm ? 'Close' : 'Create user'}
        </button>
      </header>

      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ['Accounts', overview.users],
            ['Transfers', overview.transfers],
            ['Open alerts', overview.openAlerts],
            ['Accounts in review', overview.openSecurityAlerts ?? 0],
            ['Audit entries', overview.auditEntries],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-line bg-white p-3 dark:border-white/10 dark:bg-[#0b1226]">
              <div className="text-[20px] font-bold">{value}</div>
              <div className="text-[11.5px] text-muted">{label}</div>
            </div>
          ))}
        </div>
      )}

      {alerts.length > 0 && (
        <section className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 dark:bg-danger/10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-semibold text-danger">Security reviews open</h2>
              <p className="text-[12px] text-muted">A second card, or a replacement, was attempted. The card was not changed and the account is paused until an operator clears it.</p>
            </div>
            <span className="chip bg-danger-soft text-danger">{alerts.length}</span>
          </div>
          <ul className="mt-3 space-y-2">
            {alerts.map((alert) => (
              <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px] dark:bg-[#0b1226]">
                <span>
                  <span className="font-semibold">{alert.fullName ?? alert.userId}</span>
                  <span className="num ms-2 text-muted">{alert.phone ?? alert.accountNumber}</span>
                  <span className="ms-2 chip bg-canvas text-muted">{alert.rule === 'CARD_REPLACED' ? 'card replacement' : 'second card'}</span>
                  {alert.detail?.attemptedLast4 ? <span className="ms-2 text-muted">tried •••• {alert.detail.attemptedLast4}</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-[11.5px] text-muted">{new Date(alert.createdAt).toLocaleString()}</span>
                  <button className="rounded-lg border border-line px-2 py-1 text-[11.5px] dark:border-white/10" onClick={() => release(alert)}>Release</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {identityAlerts.length > 0 && (
        <section className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 dark:bg-danger/10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-semibold text-danger">Identity duplicates</h2>
              <p className="text-[12px] text-muted">The same national ID number, or the same name and date of birth, on two accounts. The newer account is locked and cannot move money.</p>
            </div>
            <span className="chip bg-danger-soft text-danger">{identityAlerts.length}</span>
          </div>
          <ul className="mt-3 space-y-2">
            {identityAlerts.map((alert) => (
              <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px] dark:bg-[#0b1226]">
                <span>
                  <span className="font-semibold">{alert.userName ?? alert.userId}</span>
                  <span className="num ms-2 text-muted">{alert.userPhone ?? alert.accountNumber}</span>
                  <span className="ms-2 chip bg-canvas text-muted">{alert.kind === 'IDENTITY_DUPLICATE' ? 'duplicate identity' : 'name overlap'}</span>
                  {alert.counterpartName ? <span className="ms-2 text-muted">matches {alert.counterpartName} · {alert.counterpartAccountNumber}</span> : null}
                  {alert.matchingFields?.length ? <span className="ms-2 text-muted">({alert.matchingFields.join(', ')})</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-[11.5px] text-muted">{new Date(alert.createdAt).toLocaleString()}</span>
                  <button className="rounded-lg border border-line px-2 py-1 text-[11.5px] dark:border-white/10" onClick={() => acknowledge(alert)}>Acknowledge</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {showForm && (
        <form onSubmit={create} className="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2 dark:border-white/10 dark:bg-[#0b1226]">
          <div>
            <label className="label" htmlFor="fullName">Full name</label>
            <input id="fullName" className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="phone">Mobile number</label>
            <input id="phone" className="input num" inputMode="numeric" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="password">Initial password</label>
            <input id="password" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={8} required />
          </div>
          <div>
            <label className="label" htmlFor="bankId">Bank</label>
            <select id="bankId" className="input" value={form.bankId} onChange={(e) => setForm({ ...form, bankId: e.target.value })}>
              <option value="bank-a">Nile Bank</option>
              <option value="bank-b">Horizon Bank</option>
              <option value="bank-c">Delta Bank</option>
              <option value="bank-d">Pyramid Bank</option>
              <option value="bank-e">Sahara Bank</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="openingBalance">Opening balance (EGP)</label>
            <input id="openingBalance" className="input num" inputMode="decimal" placeholder="0" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
          </div>
          <div className="flex items-end">
            <button className="btn btn-primary w-full" disabled={busy}>Create</button>
          </div>
        </form>
      )}

      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}
      {notice && <p className="rounded-xl bg-success-soft px-3 py-2 text-[12.5px] text-success">{notice}</p>}

      <div className="rounded-2xl border border-line bg-white dark:border-white/10 dark:bg-[#0b1226]">
        <div className="flex items-center gap-2 border-b border-line p-3 dark:border-white/10">
          <input className="input" placeholder="Search name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[12.5px]">
            <thead className="text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 text-start">Name</th>
                <th className="px-3 py-2 text-start">Phone</th>
                <th className="px-3 py-2 text-start">Email</th>
                <th className="px-3 py-2 text-start">Bank</th>
                <th className="px-3 py-2 text-end">Balance</th>
                <th className="px-3 py-2 text-start">Status</th>
                <th className="px-3 py-2 text-start">Card</th>
                <th className="px-3 py-2 text-start">Role</th>
                <th className="px-3 py-2 text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-t border-line dark:border-white/10">
                  <td className="px-3 py-2 font-medium">{user.fullName}{user.deleted ? <span className="ms-2 chip bg-canvas text-muted">deleted</span> : null}</td>
                  <td className="px-3 py-2 num">{user.phone}</td>
                  <td className="px-3 py-2 text-muted">{user.email ?? <span className="opacity-50">none</span>}</td>
                  <td className="px-3 py-2 text-muted">{user.bankName}</td>
                  <td className="px-3 py-2 text-end num">{egp(user.balanceMinor)}</td>
                  <td className="px-3 py-2">
                    <span className={`chip ${user.status === 'active' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>{user.status}</span>
                    {user.reviewState && user.reviewState !== 'clear' ? (
                      <span className="chip ms-1 bg-danger-soft text-danger" title={user.reviewReason ?? ''}>in review</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 num text-muted">{user.card ? `•••• ${user.card.last4}` : <span className="opacity-50">none</span>}</td>
                  <td className="px-3 py-2 text-muted">{user.role}</td>
                  <td className="px-3 py-2 text-end">
                    {!user.deleted && user.role !== 'admin' && (
                      <span className="inline-flex gap-1">
                        {user.status === 'active' ? (
                          <button className="rounded-lg border border-line px-2 py-1 text-[11.5px] text-muted dark:border-white/10" onClick={() => changeStatus(user, 'suspended')}>Suspend</button>
                        ) : (
                          <button className="rounded-lg border border-line px-2 py-1 text-[11.5px] text-muted dark:border-white/10" onClick={() => changeStatus(user, 'active')}>Activate</button>
                        )}
                        <button className="rounded-lg border border-danger/30 px-2 py-1 text-[11.5px] text-danger" onClick={() => remove(user)}>Delete</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr><td className="px-3 py-6 text-center text-muted" colSpan={9}>No accounts match.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
