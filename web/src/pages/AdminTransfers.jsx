import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api';

const egp = (minor) => `${(minor / 100).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;

const pill = (status) => {
  if (status === 'settled') return 'bg-success-soft text-success';
  if (status === 'refused' || status === 'failed') return 'bg-danger-soft text-danger';
  return 'bg-canvas text-muted';
};

export default function AdminTransfers() {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);
  const pageSize = 20;

  const load = useCallback(async () => {
    try {
      const result = await adminApi.transfers({ page, pageSize, status, q: search });
      setRows(result.transfers);
      setTotal(result.total);
    } catch (err) {
      setError(err.body?.message ?? 'Could not load transfers.');
    }
  }, [page, status, search]);

  useEffect(() => {
    load();
  }, [load]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[24px] font-bold tracking-tight">Transfers</h1>
        <p className="text-[13px] text-muted">Every transfer across all five banks, with its status and reference.</p>
      </header>

      <div className="flex flex-wrap gap-2">
        <select className="input max-w-[200px]" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">All statuses</option>
          <option value="settled">Settled</option>
          <option value="refused">Refused</option>
          <option value="failed">Failed</option>
          <option value="pending">Pending</option>
        </select>
        <input className="input max-w-[260px]" placeholder="Search reference or account" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
        <span className="ms-auto self-center text-[12px] text-muted">{total} transfers</span>
      </div>

      {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}

      <div className="overflow-x-auto rounded-2xl border border-line bg-white dark:border-white/10 dark:bg-[#0b1226]">
        <table className="w-full min-w-[760px] text-[12.5px]">
          <thead className="text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2 text-start">Reference</th>
              <th className="px-3 py-2 text-start">From</th>
              <th className="px-3 py-2 text-start">To</th>
              <th className="px-3 py-2 text-end">Amount</th>
              <th className="px-3 py-2 text-start">Status</th>
              <th className="px-3 py-2 text-end">Latency</th>
              <th className="px-3 py-2 text-start">Time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line dark:border-white/10">
                <td className="px-3 py-2 num">{row.reference}</td>
                <td className="px-3 py-2">{row.fromName}<div className="text-[11px] text-muted">{row.fromBank}</div></td>
                <td className="px-3 py-2">{row.toName}<div className="text-[11px] text-muted">{row.toBank}</div></td>
                <td className="px-3 py-2 text-end num">{egp(row.amountMinor)}</td>
                <td className="px-3 py-2"><span className={`chip ${pill(row.status)}`}>{row.status}</span>{row.failureCode ? <div className="text-[11px] text-muted">{row.failureCode}</div> : null}</td>
                <td className="px-3 py-2 text-end num">{row.latencyMs ? `${row.latencyMs} ms` : '—'}</td>
                <td className="px-3 py-2 text-muted">{new Date(row.createdAt).toLocaleString('en-GB')}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="px-3 py-6 text-center text-muted" colSpan={7}>No transfers for this filter.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between">
        <button className="btn" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
        <span className="text-[12px] text-muted">Page {page} of {pages}</span>
        <button className="btn" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Next</button>
      </div>
    </div>
  );
}
