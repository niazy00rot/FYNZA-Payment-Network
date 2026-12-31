import { Icon } from '../components/Icon';
import { useEffect, useMemo, useState } from 'react';
import { api, REASON_TEXT } from '../api';
import { StatusPill } from '../components/ui';
import { SkeletonRows } from '../components/Skeleton';
import { dayLabel, money, time } from '../lib/format';
import RevealPin from '../components/RevealPin';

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
  // The history is behind the PIN: locked on arrival, and locked again the
  // moment this screen is left, because the unlock lives in this component.
  const [locked, setLocked] = useState(true);
  const [pinOpen, setPinOpen] = useState(false);
  const [loadError, setLoadError] = useState(null);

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

  const loadHistory = () => {
    setLoadError(null);
    api.transfers()
      .then((rows) => { setItems(rows); setLocked(false); })
      .catch((err) => {
        setItems(null);
        setLocked(true);
        setLoadError(err?.status === 401 || err?.status === 403
          ? 'Your PIN was accepted, but the movements did not come back. Enter it once more.'
          : 'We could not open your history just now. Try again in a moment.');
      });
  };

  useEffect(() => {
    // Nothing is fetched until the PIN is accepted.
    setItems(null);
    setLocked(true);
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

  if (locked) {
    return (
      <div className="space-y-5">
        <RevealPin
          open={pinOpen}
          title="Show your history"
          onClose={() => setPinOpen(false)}
          onRevealed={() => { setPinOpen(false); loadHistory(); }}
        />
        <header className="page-head">
          <div className="page-head-main">
            <div className="eyebrow">History</div>
            <h1 className="chic-page-title">Your movements</h1>
            <p className="page-line">Every movement in and out of this account, sent and received. The list sits behind your PIN and locks again when you leave.</p>
          </div>
        </header>
        {loadError ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{loadError}</p> : null}
        <section className="card flex w-full max-w-2xl flex-col items-center gap-4 p-8 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-canvas text-[19px] dark:bg-white/5" aria-hidden="true"><Icon name="lock" size={22} /></div>
          <div>
            <h2 className="text-[14px] font-bold">Your history is locked</h2>
            <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">
              Every movement in and out of this account is behind your 4-digit PIN. It locks again when you leave this screen.
            </p>
          </div>
          <button className="btn btn-primary" onClick={() => setPinOpen(true)}>Enter PIN</button>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="page-head">
        <div className="page-head-main">
          <div className="eyebrow">History</div>
          <h1 className="chic-page-title">Your movements</h1>
          <p className="page-line">Every movement in and out of this account, newest first. It locks again when you leave this screen.</p>
        </div>
        <div className="page-head-side">
          <div className="flex rounded-xl border border-line p-0.5 dark:border-white/10">
            {TABS.map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${tab === item.key ? 'bg-brand text-white' : 'text-muted'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {exportError ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">{exportError}</p> : null}

      <div className="page-grid">
        <aside className="page-rail order-1 lg:order-2">
          <section className="card p-4">
            <div className="rail-title">Statement</div>
            <p className="rail-note">
              {statement ? `Statement ready · ${statement.rows} movements · link valid ${Math.round(statement.expiresInSeconds / 60)} min` : 'Last 30 days, built as a PDF on the server'}
            </p>
            <div className="mt-3 grid gap-2">
              <button className="btn btn-primary" onClick={exportPdf} disabled={exporting}>
                {exporting ? 'Building…' : 'Export statement (PDF)'}
              </button>
              {statement ? (
                <a className="btn btn-ghost" href={statement.url} target="_blank" rel="noreferrer">
                  Open again
                </a>
              ) : null}
            </div>
          </section>
        </aside>

        <div className="order-2 space-y-5 lg:order-1">
      {items === null && (
        <div className="card p-4">
          <SkeletonRows rows={5} />
        </div>
      )}

      {items?.length === 0 && (
        <div className="card p-10 text-center">
          <div className="text-[24px] opacity-40">≡</div>
          <strong className="mt-2 block text-[13px]">No transactions</strong>
          <p className="mt-1 text-[13px] text-muted">They will appear here right after your first transfer.</p>
        </div>
      )}

      {groups.map(([day, list]) => (
        <div key={day}>
          <div className="mb-2 text-[13px] font-medium text-muted">{day}</div>
          <div className="card divide-y divide-line dark:divide-white/10">
            {list.map((tx) => (
              <div key={tx.transferId} className="p-4">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold">{tx.counterparty}</div>
                    <div className="text-[13px] text-muted">{tx.bank} · {time(tx.createdAt)}</div>
                  </div>
                  <div className="text-end">
                    <div className={`num text-[15px] font-bold ${tx.direction === 'in' ? 'text-success' : tx.status === 'rejected' ? 'text-muted line-through' : ''}`}>
                      {tx.direction === 'in' ? '+' : '−'}{money(tx.amount)}
                    </div>
                    <div className="mt-1 flex justify-end"><StatusPill status={tx.status} /></div>
                  </div>
                </div>
                {tx.status === 'rejected' && (
                  <div className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">
                    <strong className="ms-1">{tx.reason}</strong>
                    {REASON_TEXT[tx.reason] ? ` — ${REASON_TEXT[tx.reason]}` : ''}
                  </div>
                )}
                {tx.reference && <div className="num mt-1.5 text-[13px] text-muted">{tx.reference}</div>}
              </div>
            ))}
          </div>
        </div>
      ))}
        </div>
      </div>
    </div>
  );
}
