import { useCallback, useEffect, useState } from 'react';
import { adminApi, downloadCsv } from '../api';

const ACTIONS = [
  '',
  'AUTH_LOGIN',
  'AUTH_LOGIN_FAILED',
  'AUTH_REGISTER',
  'TRANSFER_SETTLED',
  'TRANSFER_REFUSED',
  'FRAUD_ALERT',
  'ADMIN_USER_CREATED',
  'ADMIN_USER_DELETED',
  'ADMIN_USER_STATUS',
  'ADMIN_USER_UNLOCKED',
  'ADMIN_ACCESS_DENIED',
  'OTP_REQUESTED',
  'OTP_VERIFIED',
  'OTP_FAILED',
];

const tone = (action) => {
  if (action.startsWith('FRAUD') || action === 'TRANSFER_REFUSED' || action === 'ADMIN_ACCESS_DENIED' || action === 'AUTH_LOGIN_FAILED') return 'bg-danger-soft text-danger';
  if (action.startsWith('ADMIN')) return 'bg-brand-soft text-brand';
  if (action === 'TRANSFER_SETTLED' || action === 'AUTH_LOGIN') return 'bg-success-soft text-success';
  return 'bg-canvas text-muted';
};

export default function AdminLogs() {
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);
  const pageSize = 20;

  const load = useCallback(async () => {
    try {
      const result = await adminApi.logs({ page, pageSize, action, q: search });
      setLogs(result.logs);
      setTotal(result.total);
    } catch (err) {
      setError(err.body?.message ?? 'Could not load the audit log.');
    }
  }, [page, action, search]);

  useEffect(() => {
    load();
  }, [load]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <header>
        <h1 className="chic-page-title">Audit log</h1>
        <p className="text-[13px] text-muted">Every sign-in, transfer, rejection, alert and admin action, stored in the database.</p>
      </header>

      <div className="flex flex-wrap gap-2">
        <select className="input max-w-[240px]" value={action} onChange={(e) => { setPage(1); setAction(e.target.value); }}>
          {ACTIONS.map((value) => (
            <option key={value || 'all'} value={value}>{value || 'All actions'}</option>
          ))}
        </select>
        <input className="input max-w-[260px]" placeholder="Search phone, subject or action" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
        <button
          className="btn"
          onClick={() =>
            downloadCsv(
              `/api/admin/logs.csv?action=${encodeURIComponent(action)}&q=${encodeURIComponent(search)}`,
              'audit-log.csv',
            ).catch((err) => setError(err.message))
          }
        >
          Export CSV
        </button>
        <span className="ms-auto self-center text-[13px] text-muted">{total} entries</span>
      </div>

      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}

      <div className="overflow-x-auto rounded-2xl border border-line bg-[var(--color-surface)]">
        <table className="admin-table w-full min-w-[720px] text-[13px]">
          <thead className="text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2 text-start">Time</th>
              <th className="px-3 py-2 text-start">Action</th>
              <th className="px-3 py-2 text-start">Actor</th>
              <th className="px-3 py-2 text-start">Subject</th>
              <th className="px-3 py-2 text-start">Outcome</th>
              <th className="px-3 py-2 text-start">Detail</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id} className="border-t border-line dark:border-white/10">
                <td data-label="Time" className="px-3 py-2 text-muted">{new Date(log.ts).toLocaleString('en-GB')}</td>
                <td data-label="Action" className="px-3 py-2"><span className={`chip ${tone(log.action)}`}>{log.action}</span></td>
                <td data-label="Actor" className="px-3 py-2 num">{log.actorPhone ?? '—'}</td>
                <td data-label="Subject" className="px-3 py-2 num">{log.subject ?? '—'}</td>
                <td data-label="Outcome" className="px-3 py-2 text-muted">{log.outcome}</td>
                <td data-label="Detail" className="px-3 py-2 text-muted">{Object.entries(log.detail ?? {}).slice(0, 3).map(([key, value]) => `${key}=${value}`).join(' · ') || '—'}</td>
              </tr>
            ))}
            {logs.length === 0 && <tr><td className="px-3 py-6 text-center text-muted" colSpan={6}>Nothing logged for this filter yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between">
        <button className="btn pager-btn" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
        <span className="text-[13px] text-muted">Page {page} of {pages}</span>
        <button className="btn pager-btn" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Next</button>
      </div>
    </div>
  );
}
