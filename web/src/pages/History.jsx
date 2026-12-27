import { useEffect, useMemo, useState } from 'react';
import { api, REASON_TEXT } from '../api';
import { Avatar, StatusPill } from '../components/ui';
import { SkeletonRows } from '../components/Skeleton';
import { dayLabel, money, time } from '../lib/format';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'out', label: 'Sent' },
  { key: 'in', label: 'Received' },
];

export default function History() {
  const [items, setItems] = useState(null);
  const [tab, setTab] = useState('all');
  const [exporting, setExporting] = useState(false);
  const [statement, setStatement] = useState(null);
  const [exportError, setExportError] = useState(null);

  const exportPdf = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const result = await api.exportStatement(30);
      setStatement(result);
      window.open(result.url, '_blank', 'noopener');
    } catch (err) {
      setExportError(err.message ?? 'Could not build the statement.');
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    api.transfers().then(setItems);
  }, []);

  const groups = useMemo(() => {
    const filtered = (items ?? []).filter((item) => (tab === 'all' ? true : item.direction === tab));
    const map = new Map();
    for (const item of filtered) {
      const key = dayLabel(item.createdAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    }
    return [...map.entries()];
  }, [items, tab]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[21px] font-bold">History</h1>
          <p className="mt-1 text-[12.5px] text-muted">Every movement on your account, sent and received.</p>
        </div>
        <div className="flex rounded-xl border border-line p-0.5 dark:border-white/10">
          {TABS.map((item) => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition ${tab === item.key ? 'bg-brand text-white' : 'text-muted'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] text-muted">
          {statement ? `Statement ready · ${statement.rows} movements · link valid ${Math.round(statement.expiresInSeconds / 60)} min` : 'Last 30 days, built as a PDF on the server'}
        </div>
        <div className="flex items-center gap-2">
          {statement ? (
            <a className="btn btn-ghost h-9 px-3 text-[12.5px]" href={statement.url} target="_blank" rel="noreferrer">
              Open again
            </a>
          ) : null}
          <button className="btn btn-primary h-9 px-3 text-[12.5px]" onClick={exportPdf} disabled={exporting}>
            {exporting ? 'Building…' : 'Export statement (PDF)'}
          </button>
        </div>
      </div>

      {exportError ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{exportError}</p> : null}

      {items === null && (
        <div className="card p-4">
          <SkeletonRows rows={5} />
        </div>
      )}

      {items?.length === 0 && (
        <div className="card p-10 text-center">
          <div className="text-[26px] opacity-40">≡</div>
          <strong className="mt-2 block text-[13.5px]">No transactions</strong>
          <p className="mt-1 text-[12px] text-muted">They will appear here right after your first transfer.</p>
        </div>
      )}

      {groups.map(([day, list]) => (
        <div key={day}>
          <div className="mb-2 text-[11.5px] font-medium text-muted">{day}</div>
          <div className="card divide-y divide-line dark:divide-white/10">
            {list.map((tx) => (
              <div key={tx.transferId} className="p-3.5">
                <div className="flex items-center gap-3">
                  <Avatar name={tx.counterparty} size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold">{tx.counterparty}</div>
                    <div className="text-[11.5px] text-muted">{tx.bank} · {time(tx.createdAt)}</div>
                  </div>
                  <div className="text-end">
                    <div className={`num text-[14px] font-bold ${tx.direction === 'in' ? 'text-success' : tx.status === 'rejected' ? 'text-muted line-through' : ''}`}>
                      {tx.direction === 'in' ? '+' : '−'}{money(tx.amount)}
                    </div>
                    <div className="mt-1 flex justify-end"><StatusPill status={tx.status} /></div>
                  </div>
                </div>
                {tx.status === 'rejected' && (
                  <div className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-[11.5px] text-danger">
                    <strong className="ms-1">{tx.reason}</strong>
                    {REASON_TEXT[tx.reason] ? ` — ${REASON_TEXT[tx.reason]}` : ''}
                  </div>
                )}
                {tx.reference && <div className="num mt-1.5 text-[10.5px] text-muted">{tx.reference}</div>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
