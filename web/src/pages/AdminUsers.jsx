import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminApi } from '../api';
import { minorMoney } from '../lib/format';

const egp = (minor) =>
  minor === null || minor === undefined ? '—' : minorMoney(minor, true);

const emptyForm = { fullName: '', phone: '', email: '', password: '', bankId: 'bank-a', openingBalance: '' };

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [heldTransfers, setHeldTransfers] = useState(null);
  const [overview, setOverview] = useState(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [keyFor, setKeyFor] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmUnlock, setConfirmUnlock] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleteTyped, setDeleteTyped] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, stats, queue] = await Promise.all([adminApi.users(search), adminApi.overview(), adminApi.alerts()]);
      setUsers(list.users);
      setOverview(stats);
      setAlerts(queue.alerts ?? []);
      setHeldTransfers(queue.heldTransfers ?? null);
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

  const unlock = async (user) => {
    setError(null);
    setNotice(null);
    try {
      await adminApi.unlockUser(user.id);
      setNotice(`Lockout cleared for ${user.phone}. The account can sign in again.`);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not clear the lockout.');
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

  const closeAlert = async (alert) => {
    setError(null);
    setNotice(null);
    try {
      await adminApi.closeAlert(alert.id);
      setNotice(`Alert ${alert.rule} closed. The customer account no longer exists, so there was nobody to release it to.`);
      await load();
    } catch (err) {
      setError(err.body?.message ?? 'Could not close the alert.');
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

  const issueKey = async (user) => {
    try {
      const data = await adminApi.issueTransferKey(user.id);
      // shown once, to the operator who asked: the image is what authorises a transfer
      const opened = window.open();
      if (opened) {
        opened.document.write(`<title>Transfer key ${data.phone}</title><body style="margin:0;background:#0b1730;display:grid;place-items:center;height:100vh;font-family:sans-serif;color:rgba(255,255,255,0.14)"><div style="text-align:center"><img src="${data.image}" style="width:320px;height:320px;background:#fff;border-radius:16px;padding:12px"/><p style="margin-top:14px">${data.phone} · account ${data.accountNumber}</p></div></body>`);
        opened.document.close();
      }
      setKeyFor({ user, phone: data.phone });
    } catch (err) {
      setKeyFor({ user, error: err?.body?.message ?? 'The key could not be issued.' });
    }
  };

  const remove = async (user) => {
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
          <h1 className="chic-page-title">Users</h1>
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
            ['Customer accounts in review', overview.flaggedAccounts ?? 0],
            ['Audit entries', overview.auditEntries],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-line bg-[var(--color-surface)] p-3 dark:border-white/10">
              <div className="text-[19px] font-bold">{value}</div>
              <div className="text-[13px] text-muted">{label}</div>
            </div>
          ))}
        </div>
      )}

      {alerts.length > 0 && (() => {
        const laneOf = (alert) => (alert.lane ?? (alert.detail?.kind === 'REVIEW_ONLY' ? 'review' : 'held'));
        const groups = [
          {
            key: 'held',
            title: 'Held, money stopped',
            blurb: 'A rule stopped these before any money moved. Release clears the alert; the customer sends again if the transfer was genuine.',
          },
          {
            key: 'review',
            title: 'Flagged, money moved',
            blurb: 'These settled and were flagged afterwards for someone here to look at. No money is waiting on the network for them.',
          },
        ];
        return groups.map((group) => {
          const items = alerts.filter((alert) => laneOf(alert) === group.key);
          if (items.length === 0) return null;
          return (
            <section key={group.key} className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 dark:bg-danger/10">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[14px] font-semibold text-danger">{group.title}</h2>
                  <p className="text-[13px] text-muted">{group.blurb}</p>
                </div>
                <span className="chip bg-danger-soft text-danger">{group.key === 'held' && heldTransfers != null ? heldTransfers : items.length}</span>
              </div>
              <ul className="mt-3 space-y-2">
                {items.map((alert) => (
                  <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-surface)] px-3 py-2 text-[13px]">
                    <span>
                      <span className="font-semibold">{alert.fullName ?? 'Account removed'}</span>
                      <span className="num ms-2 text-muted">{alert.phone ?? alert.accountNumber}</span>
                      <span className="ms-2 chip bg-canvas text-muted">{alert.rule === 'RISK_MODEL_HOLD' ? 'risk model' : alert.rule}</span>
                      {alert.detail?.score != null ? (
                        <span className="ms-2 text-muted">
                          score <strong className="num">{Number(alert.detail.score).toFixed(3)}</strong> (holds at {Number(alert.detail.threshold ?? 0.153).toFixed(3)})
                          {alert.detail.amountMinor ? ` · ${(alert.detail.amountMinor / 100).toLocaleString()} EGP` : ''}
                        </span>
                      ) : null}
                      {Array.isArray(alert.detail?.reasons) && alert.detail.reasons.length > 0 ? (
                        <span className="ms-2 block text-[13px] text-muted">{alert.detail.reasons.join(' · ')}</span>
                      ) : null}
                      {alert.customerGone ? (
                        <span className="ms-2 block text-[13px] text-muted">This customer account no longer exists, so there is nothing left to release.</span>
                      ) : null}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-[13px] text-muted">{new Date(alert.createdAt).toLocaleString()}</span>
                      {alert.customerGone ? (
                        <button className="rounded-lg border border-line px-2 py-1 text-[13px] dark:border-white/10" onClick={() => closeAlert(alert)}>Close</button>
                      ) : (
                        <button className="rounded-lg border border-line px-2 py-1 text-[13px] dark:border-white/10" onClick={() => release(alert)}>Release</button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        });
      })()}

      {showForm && (
        <form onSubmit={create} className="grid gap-3 rounded-2xl border border-line bg-[var(--color-surface)] p-4 sm:grid-cols-2 dark:border-white/10">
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

      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {notice && <p className="rounded-xl bg-success-soft px-3 py-2 text-[13px] text-success">{notice}</p>}

      <div className="rounded-2xl border border-line bg-[var(--color-surface)]">
        <div className="flex items-center gap-2 border-b border-line p-3 dark:border-white/10">
          <input className="input" placeholder="Search name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="overflow-x-auto">
          <table className="admin-table w-full min-w-[720px] text-[13px]">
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
                  <td data-label="Name" className="px-3 py-2 font-medium">{user.fullName}{user.deleted ? <span className="ms-2 chip bg-canvas text-muted">deleted</span> : null}</td>
                  <td data-label="Phone" className="px-3 py-2 num">{user.phone}</td>
                  <td data-label="Email" className="px-3 py-2 text-muted">{user.email ? <>{user.email.split("@")[0]}@<wbr />{user.email.split("@").slice(1).join("@")}</> : <span className="opacity-50">none</span>}</td>
                  <td data-label="Bank" className="px-3 py-2 text-muted">{user.bankName}</td>
                  <td data-label="Balance" className="px-3 py-2 text-end num">{egp(user.balanceMinor)}</td>
                  <td data-label="Status" className="px-3 py-2">
                    <span className={`chip ${user.status === 'active' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>{user.status}</span>
                    {user.reviewState && user.reviewState !== 'clear' ? (
                      <span className="chip ms-1 bg-danger-soft text-danger" title={user.reviewReason ?? ''}>in review</span>
                    ) : null}
                  </td>
                  <td data-label="Card" className="px-3 py-2 num text-muted">{user.card ? (<>{`•••• ${user.card.last4}`}{user.card.frozen ? <span className="chip ms-1 bg-danger-soft text-danger" title="Frozen by the customer">frozen</span> : null}</>) : <span className="opacity-50">none</span>}</td>
                  <td data-label="Role" className="px-3 py-2 text-muted">{user.role}</td>
                  <td data-label="Actions" className="px-3 py-2 text-end">
                    {!user.deleted && user.role !== 'admin' && (
                      <span className="inline-flex gap-1">
                        {user.status === 'active' ? (
                          <button className="rounded-lg border border-line px-2 py-1 text-[13px] text-muted dark:border-white/10" onClick={() => changeStatus(user, 'suspended')}>Suspend</button>
                        ) : (
                          <button className="rounded-lg border border-line px-2 py-1 text-[13px] text-muted dark:border-white/10" onClick={() => changeStatus(user, 'active')}>Activate</button>
                        )}
                        <button className="rounded-lg border border-line px-2 py-1 text-[13px] text-muted dark:border-white/10" onClick={() => issueKey(user)} title="Issue this account a fresh transfer key and show it to the operator">Key</button>
                        <button className="rounded-lg border border-danger/30 px-2 py-1 text-[13px] text-danger" onClick={() => { setDeleteTyped(''); setConfirmDelete(user); }}>Delete</button>
                        {user.lockedUntil ? <button className="rounded-lg border border-line px-2 py-1 text-[13px] text-muted dark:border-white/10" onClick={() => setConfirmUnlock(user)} title="Clear this account lockout">Unlock</button> : null}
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
      {confirmUnlock && createPortal(
        <div role="dialog" aria-modal="true" aria-labelledby="unlock-title" style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 60, display: 'grid', placeItems: 'center', background: 'rgba(8, 12, 30, 0.55)', padding: '1rem' }}>
          <div style={{ width: '100%', maxWidth: '28rem', borderRadius: '0.9rem', border: '1px solid var(--color-line)', background: 'var(--color-surface)', padding: '1.25rem' }}>
            <h2 id="unlock-title" className="text-[17px] font-semibold text-ink">Clear the lockout on {confirmUnlock.fullName}?</h2>
            <p className="mt-2 text-[13px] text-muted">
              Account {confirmUnlock.phone}.
              {confirmUnlock.reviewReason ? ` Held for: ${confirmUnlock.reviewReason}.` : ''}
              {' '}Clearing it lets the customer sign in again. Nothing else about the account changes, and any alert stays on the record.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn" onClick={() => setConfirmUnlock(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => { const target = confirmUnlock; setConfirmUnlock(null); unlock(target); }}>Clear the lockout</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {confirmDelete && createPortal(
        <div role="dialog" aria-modal="true" aria-labelledby="delete-title" style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 60, display: 'grid', placeItems: 'center', background: 'rgba(8, 12, 30, 0.55)', padding: '1rem' }}>
          <div style={{ width: '100%', maxWidth: '28rem', borderRadius: '0.9rem', border: '1px solid var(--color-line)', background: 'var(--color-surface)', padding: '1.25rem' }}>
            <h2 id="delete-title" className="text-[17px] font-semibold text-ink">Delete {confirmDelete.fullName}?</h2>
            <p className="mt-2 text-[13px] text-muted">
              Account {confirmDelete.phone}. Deleting closes it for good: it can no longer sign in, and its card and transfer key stop working.
              The row stays in the audit trail and its ledger entries stay in the books, so the day still reconciles. Anything it locked into
              savings stays locked until its own end date. This cannot be undone from here.
            </p>
            <label className="mt-4 block text-[12px] font-semibold text-muted" htmlFor="delete-confirm">Type {confirmDelete.phone} to confirm</label>
            <input id="delete-confirm" className="mt-1 w-full rounded-lg border px-3 py-2 text-[14px]" style={{ borderColor: 'var(--color-line)', background: 'var(--color-surface)', color: 'var(--color-ink)' }}
              value={deleteTyped} onChange={(event) => setDeleteTyped(event.target.value)} inputMode="numeric" autoComplete="off" placeholder={confirmDelete.phone} />
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn" onClick={() => { setConfirmDelete(null); setDeleteTyped(''); }}>Cancel</button>
              <button className="btn" disabled={deleteTyped.trim() !== confirmDelete.phone}
                style={deleteTyped.trim() === confirmDelete.phone ? { background: 'var(--color-danger, #B3261E)', borderColor: 'var(--color-danger, #B3261E)', color: '#fff' } : undefined}
                onClick={() => { const target = confirmDelete; setConfirmDelete(null); setDeleteTyped(''); remove(target); }}>Delete account</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
